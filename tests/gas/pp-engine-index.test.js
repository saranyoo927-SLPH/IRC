import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO } from '../helpers/pp.js';
import { ppSnapshot } from '../helpers/pp-snapshot.js';
import { ppBenchData } from '../../scripts/pp-bench-data.mjs';

// exceptionDaysOpen reads dates as local midnight, as golden.mjs did.
process.env.TZ = 'Asia/Bangkok';
const NOW = Date.parse(PP_FIXED_NOW_ISO);
const clone = (x) => JSON.parse(JSON.stringify(x));

// The legacy bodies of the per-row scans (legacy 4727, 5080, 4502 and 3404), plus the score without its memo.
// They live only here, to prove the indexed versions in gas/src return the same rows in the same order.
const LEGACY_SCANS = {
  validatedCrossDateComponentCandidates: (X) => function (x, br, comp) {
    let stmtDay = X.isoDayNumber(x?.date || ''), span = Math.max(1, X.num(br?.maxSpanDays) || 60), rep = X.normREP(x?.rep || '');
    if (stmtDay == null) return [];
    return X.uniqServices(X.state.services || []).filter((s) => {
      if (!s || s._supersededByCompositeClaim || X.num(s.paid) > 0.009 || !s.date) return false;
      if (!X.statementPatientMatchesService(x, s)) return false;
      if (X.serviceDeterministicRuleId(s) !== comp.rule) return false;
      if (X.serviceHasConflictingRawREP(s, rep)) return false;
      let sd = X.isoDayNumber(s.date); if (sd == null) return false;
      let age = stmtDay - sd; if (age < 0 || age > span) return false;
      if (s.date !== x.date && X.serviceDateHasOtherPaidStatement(s, x)) return false;
      return X.num(X.remainingExpectedForService(s)) > 0;
    });
  },
  servicePriceScore: (X) => function (s, p) { return X.servicePriceScoreRaw(s, p); },
  exactStatementReconciliationGuard: (X) => function () {
    const state = X.state;
    let idx = X.buildPaidStatementPatientIndex(), count = 0, amountCorrected = 0, rowsFixed = [];
    let services = (state.services || []).filter((s) => !s._supersededByCompositeClaim);
    let allocIdx = X.buildStatementAllocationIndexMap(services);
    for (const s of services) {
      let ei = X.expectedInfoForService(s), p = ei?.price, expected = X.num(ei?.amount);
      if (!p?._deterministicRule || expected <= 0) continue;
      if (X.num(s.paid) + 0.009 >= expected) continue;
      let exact = X.statementRowsForExactService(s, idx).filter((x) => Math.abs(X.num(x.pp_paid) - expected) < 0.001);
      if (exact.length !== 1) continue;
      let x = exact[0], key = X.statementNaturalKey(x), a0 = allocIdx.get(key);
      if (a0 && [...a0.serviceIds].some((id) => id !== s._id)) continue;
      let before = X.num(s.paid), same = (s.claims || []).filter((c) => X.statementNaturalKey(c) === key), claim;
      if (same.length) {
        claim = same[0];
        claim.allocatedPP = expected; claim.stmPP = X.num(x.pp_paid); claim.pp_paid = X.num(x.pp_paid);
        claim.allocationFormula = `${X.allocationServiceLabel(s)} ${X.moneyFmt.format(expected)}`;
        claim.allocationStatus = 'official-exact-reconciled';
        claim.matchMethod = (claim.matchMethod ? claim.matchMethod + ' + ' : '') + 'Exact Statement Reconciliation Guard';
        let keep = claim;
        s.claims = (s.claims || []).filter((c) => X.statementNaturalKey(c) !== key || c === keep);
      } else {
        claim = { ...x, matchMethod: 'REP+CID/HN + Exact Statement Reconciliation Guard', allocatedPP: expected, stmPP: X.num(x.pp_paid), allocationFormula: `${X.allocationServiceLabel(s)} ${X.moneyFmt.format(expected)}`, allocationStatus: 'official-exact-reconciled' };
        s.claims.push(claim);
      }
      s.paid = Math.round((s.claims || []).reduce((sum, c) => sum + X.num(c.allocatedPP), 0) * 100) / 100;
      amountCorrected += Math.max(0, s.paid - before); count++; rowsFixed.push({ serviceId: s._id, statementKey: key, expected, before, after: s.paid, rep: x.rep, tran: x.tran });
      let ai = allocIdx.get(key) || { allocated: 0, serviceIds: new Set() }; ai.allocated = Math.max(ai.allocated, expected); if (s._id) ai.serviceIds.add(s._id); allocIdx.set(key, ai);
      state.residualSTM = (state.residualSTM || []).filter((z) => X.statementNaturalKey(z) !== key);
      state.ambiguousSTM = (state.ambiguousSTM || []).filter((z) => X.statementNaturalKey(z) !== key);
      state.unmatchedSTM = (state.unmatchedSTM || []).filter((z) => X.statementNaturalKey(z) !== key);
      state.priceSuggestions = (state.priceSuggestions || []).filter((z) => X.statementNaturalKey(z) !== key);
    }
    state.exactStatementCorrections = { count, amountCorrected: Math.round(amountCorrected * 100) / 100, rows: rowsFixed };
    return state.exactStatementCorrections;
  },
  repEvidenceClusterForStatement: (X) => function (s, x) {
    let rep = X.normREP(x?.rep || ''), seq = X.normText(x?.seq || '').replace(/\.0$/, ''), date = s?.date || x?.date || '';
    let pool = (X.state.services || []).filter((z) => {
      if (!z || z._supersededByCompositeClaim || X.num(z.paid) > 0.009) return false;
      if (date && z.date && z.date !== date) return false;
      if (!X.sameStatementPatient(z, s || x)) return false;
      let zReps = X.serviceMatchREPs(z), zSeq = X.serviceMatchSEQ(z);
      if (rep && (zReps.includes(rep) || X.normREP(z.claim_rep_ref || '') === rep)) return true;
      if (seq && zSeq && String(zSeq) === String(seq)) return true;
      return false;
    });
    return X.uniqServices(pool);
  },
  humanCandidateServicesForStatement: (X) => function (x) {
    let key = X.statementNaturalKey(x), direct = [];
    for (const r of X.state.recon || []) {
      if (!r || r._supersededByCompositeClaim || X.num(r.paid) > 0.009) continue;
      if (!X.sameStatementPatient(r, x)) continue;
      let linked = X.serviceHasStatementKey(r, key);
      let sameDate = !!(x.date && r.date && x.date === r.date);
      let repMatch = !!(x.rep && X.serviceMatchREPs(r).includes(X.normREP(x.rep)));
      let seqMatch = !!(x.seq && X.serviceMatchSEQ(r) && String(X.serviceMatchSEQ(r)) === String(X.normText(x.seq).replace(/\.0$/, '')));
      if (linked || (sameDate && (repMatch || seqMatch || r.matchStatus === 'ambiguous'))) direct.push(r);
    }
    if (!direct.length) {
      direct = (X.state.recon || []).filter((r) => r && X.num(r.paid) <= 0.009 && X.sameStatementPatient(r, x) && x.date && r.date === x.date && ['ambiguous', 'rep-confirmed', 'unpaid'].includes(r.matchStatus));
    }
    return X.uniqServices(direct).filter((r) => X.num(X.exceptionExpectedAmount(r)) > 0).sort((a, b) => X.num(X.exceptionExpectedAmount(b)) - X.num(X.exceptionExpectedAmount(a)));
  },
};

// One run of the engine; with legacy=true the two scans are swapped back onto X before the run.
function runEngine(data, legacy) {
  const { ctx, ev } = loadGas();
  const calls = {};
  if (legacy) {
    const build = ev('ppEngineBuild_');
    ctx.ppEngineBuild_ = (opts) => {
      const X = build(opts);
      for (const [name, make] of Object.entries(LEGACY_SCANS)) {
        const f = make(X);
        X[name] = function () {
          calls[name] = (calls[name] || 0) + 1;
          const r = f.apply(this, arguments);
          if (Array.isArray(r) && r.length) calls[name + ':hits'] = (calls[name + ':hits'] || 0) + 1;
          return r;
        };
      }
      return X;
    };
  }
  const out = ev('ppRunEngine_')({
    fy: 2569, nowMs: NOW, services: clone(data.services), statements: clone(data.statements),
    prices: plain(ev('PP_PPFS_2569_')), verifications: [], patterns: [],
  });
  return { out, calls };
}

// Everything that depends on which rows the scans return and in what order.
function detail(out) {
  const E = out.E, st = E.state, keys = (rows) => (rows || []).map((x) => E.statementNaturalKey(x));
  return plain({
    recon: out.recon.map((r) => [r._key || r._id, r.matchStatus, r.paid, (r.repPaymentEvidence || []).map((x) => E.statementNaturalKey(x))]),
    jobs: out.exceptions.map((e) => [e.id, e.type, e.fund, e.service, e.score, e.financialRisk, e.reviewAmount, e.anchor]),
    corrections: st.exactStatementCorrections,
    lists: [keys(st.residualSTM), keys(st.ambiguousSTM), keys(st.unmatchedSTM), keys(st.priceSuggestions)],
  });
}

test('pp index: indexed scans give the same engine result as the legacy full scans', (t) => {
  const data = ppBenchData({ patients: 300, services: 3000, statements: 6000, seed: 7 });
  // The bench rows carry no _fx; name each by its key so ppSnapshot can line them up.
  data.services.forEach((s) => { s._fx = s._key; });
  data.statements.forEach((x, i) => { x._fx = 'stm-' + i; });
  const indexed = runEngine(data, false), legacy = runEngine(data, true);
  // The swap took effect, and the data reaches both scans.
  assert.ok(legacy.calls.repEvidenceClusterForStatement > 100, 'cluster scan calls: ' + legacy.calls.repEvidenceClusterForStatement);
  assert.ok(legacy.calls.humanCandidateServicesForStatement > 10, 'candidate scan calls: ' + legacy.calls.humanCandidateServicesForStatement);
  assert.ok(legacy.calls.servicePriceScore > 1000, 'price score calls: ' + legacy.calls.servicePriceScore);
  assert.equal(legacy.calls.exactStatementReconciliationGuard, 1);
  assert.ok(legacy.calls['validatedCrossDateComponentCandidates:hits'] > 0, 'cross-date candidate calls with rows: ' + legacy.calls['validatedCrossDateComponentCandidates:hits']);
  assert.ok(indexed.out.E.state.exactStatementCorrections.count > 0, 'the guard corrected nothing in the data');
  t.diagnostic('legacy calls ' + JSON.stringify(legacy.calls) + ', guard corrections ' + indexed.out.E.state.exactStatementCorrections.count);
  const types = new Set(indexed.out.exceptions.map((e) => e.type));
  ['rep-confirmed', 'ambiguous', 'unpaid', 'statement-unmatched'].forEach((t) => assert.ok(types.has(t), 'no ' + t + ' job in the data'));
  assert.deepEqual(ppSnapshot(indexed.out.E, indexed.out.exceptions), ppSnapshot(legacy.out.E, legacy.out.exceptions));
  assert.deepEqual(detail(indexed.out), detail(legacy.out));
});
