import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO, assertNoPpPii } from '../helpers/pp.js';
import { ppSnapshot } from '../helpers/pp-snapshot.js';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';

// exceptionDaysOpen reads dates as local midnight, as golden.mjs did; Apps Script runs in the hospital's time zone.
process.env.TZ = 'Asia/Bangkok';

const EXPECTED_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/pp/expected');
const EXPECTED = Object.fromEntries(PP_SCENARIOS.map((sc) => [sc.id, JSON.parse(fs.readFileSync(path.join(EXPECTED_DIR, sc.id + '.json'), 'utf8'))]));
const { ev } = loadGas();
const G = Object.fromEntries(['ppRunEngine_', 'ppEngineBuild_', 'ppExceptionAnchor_'].map((n) => [n, ev(n)]));
const PPFS = plain(ev('PP_PPFS_2569_'));
const NOW = Date.parse(PP_FIXED_NOW_ISO);
const clone = (x) => JSON.parse(JSON.stringify(x));
const SC = Object.fromEntries(PP_SCENARIOS.map((sc) => [sc.id, sc]));

// Task 9's ppAssignServiceKeys_ rule, applied here so the parity run keys rows the way production will:
// patient, date, time, claim reference, service, item detail and tab, plus '#n' for the n-th repeat in read order.
function withKeys(rows) {
  const seen = new Map();
  return rows.map((r) => {
    const base = [r.hn || 'C' + r.cid, r.date, r.time, r.claim_reference, r.service_type, r.item_detail, r.source_sheet].join('|');
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    return { ...r, _key: n > 1 ? base + '#' + n : base };
  });
}

// The human-verified ledger is keyed by legacy hashes. Legacy humanServiceKey hashed its serviceId, which is the
// port's serviceId of the row without _key plus '|' + row; legacy humanStatementId is the same as the port's.
function ledgerToVerifications(sc, services) {
  if (!sc.ledger) return [];
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices: PPFS });
  E.state.prices = PPFS;
  const legacySvcKey = (s) => 'SVC-' + E.stableHash53(E.serviceId(s) + '|' + s.row);
  return Object.entries(sc.ledger).map(([stmId, d]) => {
    const stm = sc.stm.find((x) => E.humanStatementId(x) === stmId);
    assert.ok(stm, 'ledger statement ' + stmId + ' is not in the scenario');
    return {
      stmKey: E.statementNaturalKey(stm),
      note: d.note,
      alloc: d.allocations.map((a) => {
        const i = sc.services.findIndex((s) => legacySvcKey(s) === a.serviceKey);
        assert.ok(i >= 0, 'ledger service ' + a.serviceKey + ' is not in the scenario');
        const ruleId = E.serviceDeterministicRuleId(services[i]);
        const rate = ruleId ? E.aliasRuleById(ruleId).rate : 0;
        return { svcKey: services[i]._key, qty: rate > 0 ? Math.round(a.amount / rate) : 1, amount: a.amount };
      }),
    };
  });
}

const run = (sc, over = {}) => {
  const services = withKeys(clone(sc.services));
  return G.ppRunEngine_({
    fy: 2569, nowMs: NOW, services, statements: clone(sc.stm), prices: clone(PPFS),
    verifications: ledgerToVerifications(sc, services), patterns: [], ...over,
  });
};

for (const sc of PP_SCENARIOS) {
  test(`pp parity: ${sc.id}`, () => {
    const out = run(sc);
    assert.deepEqual(ppSnapshot(out.E, out.exceptions), EXPECTED[sc.id]);
  });
}

test('pp parity: ledgerToVerifications maps the legacy ledger to service keys and quantities', () => {
  const sc = SC['human-verified'];
  const services = withKeys(clone(sc.services));
  const v = ledgerToVerifications(sc, services);
  assert.equal(v.length, 1);
  const byFx = Object.fromEntries(services.map((s) => [s._fx, s._key]));
  assert.deepEqual(v[0].alloc, [{ svcKey: byFx['am-pnc'], qty: 1, amount: 150 }, { svcKey: byFx['am-pill'], qty: 3, amount: 240 }]);
});

test('pp engine: no source-conflict jobs and deterministic ids', () => {
  for (const sc of PP_SCENARIOS) {
    const a = run(sc), b = run(sc);
    const ids = (out) => out.exceptions.map((e) => e.id);
    assert.deepEqual(ids(a), ids(b), sc.id);
    a.exceptions.forEach((e) => {
      assert.notEqual(e.type, 'source-conflict');
      assert.equal(e.id, e.type + '|' + (e.source._id || e.source.rep || e.source.tran || ''));
    });
  }
  // A source conflict left in state never becomes a job.
  const out = run(SC['paid-single']);
  out.E.state.sourceConflicts = [{ ...out.E.state.recon[0], _conflictStatement: out.E.state.stm[0] }];
  assert.ok(out.E.buildExceptionItems().every((e) => e.type !== 'source-conflict'));
});

test('pp engine: FY 2570 uses 2025→2026 boundary', () => {
  // A paid Statement row with no registry candidate, dated the last day of FY 2569.
  const sc = { ...SC['statement-unmatched'], stm: SC['statement-unmatched'].stm.map((x) => ({ ...x, date: '2026-09-30' })) };
  const prior = run(sc, { fy: 2570 });
  assert.equal(prior.E.state.unmatchedSTM[0].fiscalStatus, 'prior-fiscal-year');
  assert.equal(prior.E.state.unmatchedSTM[0].analysisNote, 'บริการในงบประมาณก่อนหน้านี้แล้ว');
  assert.equal(prior.E.state.claimAnalyses[0].analysisStatus, 'prior-fiscal-year');
  assert.deepEqual(plain(prior.exceptions.map((e) => e.type)), []);
  const current = run(sc, { fy: 2569 });
  assert.equal(current.E.state.unmatchedSTM[0].fiscalStatus, 'current-fiscal-year');
  assert.deepEqual(plain(current.exceptions.map((e) => e.type)), ['statement-unmatched']);
  // The first day of FY 2570 is current for FY 2570.
  const next = run({ ...sc, stm: sc.stm.map((x) => ({ ...x, date: '2026-10-01' })) }, { fy: 2570 });
  assert.equal(next.E.state.unmatchedSTM[0].fiscalStatus, 'current-fiscal-year');
  // An unpaid service of the previous FY does not age.
  const up = SC.unpaid;
  assert.equal(run(up, { fy: 2569 }).exceptions.find((e) => e.type === 'unpaid').days > 0, true);
  assert.equal(run(up, { fy: 2570 }).exceptions.find((e) => e.type === 'unpaid').days, 0);
});

test('pp engine: anchors are SVC for service jobs and STM for statement jobs', () => {
  const check = (id, fx, type, kind, svcFx) => {
    const sc = SC[id];
    const out = run(sc);
    const keyOf = Object.fromEntries(out.E.state.services.map((s) => [s._fx, s._key]));
    const item = out.exceptions.find((e) => e.type === type);
    assert.ok(item, id + ' has no ' + type + ' job');
    // residual and statement-unmatched jobs anchor to legacy's grouping (REP, tran, patient, date); the rest to the row.
    const want = typeof fx === 'object' ? fx.key
      : kind === 'STM' ? out.E.statementNaturalKey(sc.stm.find((x) => x._fx === fx))
      : keyOf[fx];
    assert.deepEqual(plain(item.anchor), { kind, key: want, svcKeys: svcFx.map((f) => keyOf[f]) }, id);
    assert.deepEqual(plain(G.ppExceptionAnchor_(out.E, item)), plain(item.anchor));
  };
  check('unpaid', 'up-ferro', 'unpaid', 'SVC', ['up-ferro']);
  check('partial', 'pa-anc', 'partial', 'SVC', ['pa-anc']);
  check('price-mismatch', 'pm-hbs', 'price-mismatch', 'SVC', ['pm-hbs']);
  check('rep-first', 'rf-stm2', 'rep-confirmed', 'STM', ['rf-anc2', 'rf-ferro2']);
  check('ambiguous', 'am-stm', 'ambiguous', 'STM', ['am-pnc', 'am-pill']);
  check('residual', { key: '690000014|710014|HN:990000303|2026-07-08' }, 'residual', 'STM', ['rs-ferro']);
  check('statement-unmatched', { key: '690000013|710013|HN:990000303|2026-06-15' }, 'statement-unmatched', 'STM', []);
});

// Legacy raises one residual job per 'res-' + rep, tran, hn, cid and date, and one statement-unmatched job per
// 'stm-' + the same fields (PP and SEQ left out). Two rows of one group merge into the job of whichever comes first,
// so the anchor must come from the group, not from the surviving row.
const groupAnchorRuns = (sc, extraRows, services) => [false, true].map((swap) => {
  const rows = [...clone(sc.stm), ...extraRows];
  return G.ppRunEngine_({
    fy: 2569, nowMs: NOW, services: withKeys(clone(services || sc.services)), statements: swap ? rows.reverse() : rows,
    prices: clone(PPFS), verifications: [], patterns: [],
  });
});

test('pp engine: two residual rows of one legacy group give one job with the same anchor in either order', () => {
  // Each Statement row finds its own Ferrofolic by SEQ (the registry REPs are other periods): 80 of 100 and 80 of 120.
  const sc = SC.residual;
  const ferro = sc.services[0];
  const services = [{ ...ferro, rep_ref: '690000099', seq: '9001' }, { ...ferro, _fx: 'rs-ferro2', row: 21, rep_ref: '690000098', seq: '9002' }];
  const second = { ...clone(sc.stm[0]), _fx: 'rs-stm2', pp_paid: 120, total_paid: 120, seq: '9002' };
  const first = { ...clone(sc.stm[0]), seq: '9001' };
  const outs = [false, true].map((swap) => G.ppRunEngine_({
    fy: 2569, nowMs: NOW, services: withKeys(clone(services)), statements: swap ? [second, first] : [first, second],
    prices: clone(PPFS), verifications: [], patterns: [],
  }));
  const anchors = outs.map((out) => {
    assert.equal(out.E.state.residualSTM.length, 2, 'both rows are residual');
    const jobs = out.exceptions.filter((e) => e.type === 'residual');
    assert.equal(jobs.length, 1, 'legacy merges them into one job');
    return plain(jobs[0].anchor);
  });
  assert.notEqual(outs[0].exceptions.find((e) => e.type === 'residual').source._fx, outs[1].exceptions.find((e) => e.type === 'residual').source._fx);
  assert.deepEqual(anchors[0], anchors[1]);
  assert.equal(anchors[0].kind, 'STM');
  assert.equal(anchors[0].key, '690000014|710014|HN:990000303|2026-07-08');
});

test('pp engine: two statement-unmatched rows of one legacy group give one job with the same anchor in either order', () => {
  const sc = SC['statement-unmatched'];
  const outs = groupAnchorRuns(sc, [{ ...clone(sc.stm[0]), _fx: 'su-stm2', pp_paid: 150, total_paid: 150, seq: '9' }]);
  const anchors = outs.map((out) => {
    assert.equal(out.E.state.unmatchedSTM.length, 2);
    const jobs = out.exceptions.filter((e) => e.type === 'statement-unmatched');
    assert.equal(jobs.length, 1);
    return plain(jobs[0].anchor);
  });
  assert.deepEqual(anchors[0], anchors[1]);
  assert.deepEqual(anchors[0], { kind: 'STM', key: '690000013|710013|HN:990000303|2026-06-15', svcKeys: [] });
});

test('pp engine: jobs of different legacy groups never share an anchor', () => {
  // A residual row and an unmatched row with the same REP, tran, patient and date are two legacy jobs.
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices: PPFS });
  const row = clone(SC.residual.stm[0]);
  E.state.residualSTM = [{ ...row, residual: 20, explained: 80 }];
  E.state.unmatchedSTM = [{ ...row, _fx: 'rs-stm2', pp_paid: 120, total_paid: 120 }];
  const jobs = E.buildExceptionItems();
  assert.deepEqual(plain(jobs.map((e) => e.type).sort()), ['residual', 'statement-unmatched']);
  const keys = jobs.map((e) => G.ppExceptionAnchor_(E, e).key);
  assert.equal(new Set(keys).size, 2);
  keys.forEach((k) => assert.ok(k.startsWith('690000014|710014|HN:990000303|2026-07-08#'), 'group key plus the legacy job id'));
});

test('pp engine: a verification that names derived rows is not a missing service', () => {
  // The registry row splits into FP002 2,150 and FP002_2 350; the verification names both halves.
  const sc = SC['basket-implant-2500'];
  const parentKey = withKeys(clone(sc.services))[0]._key;
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices: PPFS });
  const stmKey = E.statementNaturalKey(sc.stm[0]);
  const verify = (alloc) => run(sc, { verifications: [{ stmKey, alloc, note: '' }] });
  const out = verify([{ svcKey: parentKey + '>FP002', qty: 1, amount: 2150 }, { svcKey: parentKey + '>FP002_2', qty: 1, amount: 350 }]);
  assert.deepEqual(plain(out.warnings), []);
  assert.deepEqual(plain(out.E.state.humanDecisionIssues), []);
  const halves = out.recon.filter((r) => r._fx === 'bi-fp');
  assert.deepEqual(plain(halves.map((r) => r.claims.map((c) => c.allocationStatus))), [['human-verified'], ['human-verified']]);
  // A key that names no row at all is still reported.
  const missing = verify([{ svcKey: 'no-such-service', qty: 1, amount: 2500 }]);
  assert.ok(missing.warnings.includes('การยืนยันอ้างถึงบริการที่ไม่พบ 1 รายการ'), JSON.stringify(missing.warnings));
  assertNoPpPii(missing.warnings);
});

test('pp engine: output carries recon, statements, rule health and reference sources', () => {
  const out = run(SC['claimref-backfill']);
  assert.equal(out.recon, out.E.state.recon);
  assert.equal(out.statements, out.E.state.stm);
  assert.equal(out.ruleHealth, out.E.RULE_HEALTH);
  // cb-anc has REP/SEQ in the registry; cb-ferro borrows them from cb-anc on the same visit.
  assert.deepEqual(plain(out.refSummary), { raw: 1, sameDay: 1, backfill: 0, none: 0 });
  // am-pnc / am-pill have no REP/SEQ; the Statement of that patient and day gives them its REP.
  assert.deepEqual(plain(run(SC.ambiguous).refSummary), { raw: 0, sameDay: 0, backfill: 2, none: 0 });
  // A service with no reference anywhere.
  const lone = { ...SC['statement-unmatched'], services: [{ ...SC.unpaid.services[0], rep_ref: '', date: '2026-06-20' }] };
  assert.deepEqual(plain(run(lone).refSummary), { raw: 0, sameDay: 0, backfill: 0, none: 1 });
  assert.deepEqual(plain(out.warnings), []);
});

test('pp engine: a verification that cannot be used is a warning without patient data', () => {
  const sc = SC['human-verified'];
  const services = withKeys(clone(sc.services));
  const good = ledgerToVerifications(sc, services);
  const out = run(sc, {
    verifications: [
      ...good,
      { stmKey: 'missing|stm', alloc: [{ svcKey: services[0]._key, qty: 1, amount: 1 }], note: '' },
      { stmKey: good[0].stmKey, alloc: [{ svcKey: 'no-such-service', qty: 1, amount: 390 }], note: '' },
    ],
  });
  assert.ok(out.warnings.length >= 2);
  assertNoPpPii(out.warnings);
});

test('pp engine: a promoted pattern becomes a validated basket', () => {
  // ambiguous: PNC 150 + pills 240 (3 packs) = 390, the pattern a reviewer confirmed three times.
  const sc = SC.ambiguous;
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices: PPFS });
  const services = withKeys(clone(sc.services));
  const rule = (fx) => E.serviceDeterministicRuleId(services.find((s) => s._fx === fx));
  const pattern = { patternId: 'PAT-test', total: 390, components: [{ rule: rule('am-pnc'), qty: 1 }, { rule: rule('am-pill'), qty: 3 }] };
  const out = run(sc, { patterns: [pattern] });
  const st = Object.fromEntries(out.recon.map((r) => [r._fx, [r.matchStatus, r.paid, r.claims.map((c) => c.allocationStatus)]]));
  assert.deepEqual(plain(st), { 'am-pnc': ['paid', 150, ['human-validated-basket']], 'am-pill': ['paid', 240, ['human-validated-basket']] });
  // A pattern whose total the current prices do not reproduce never applies.
  const off = run(sc, { patterns: [{ ...pattern, components: [{ rule: rule('am-pnc'), qty: 1 }, { rule: rule('am-pill'), qty: 2 }] }] });
  assert.ok(off.recon.every((r) => r.matchStatus === 'ambiguous'));
});

// Rows the engine derives from one keyed registry row get keys of their own: parent key + '>' + what tells them apart.
const keyedAnc = () => ({ ...SC['paid-single'].services[0], _key: 'K-ANC' });
const ancStm = (pp) => ({ ...SC['paid-single'].stm[0], pp_paid: pp, total_paid: pp, seq: '' });
const runRows = (services, statements) => G.ppRunEngine_({ fy: 2569, nowMs: NOW, services, statements, prices: clone(PPFS), verifications: [], patterns: [] });
const distinctKeys = (E, rows) => {
  assert.equal(new Set(rows.map((r) => r._key)).size, rows.length);
  assert.equal(new Set(rows.map((r) => E.humanServiceKey(r))).size, rows.length);
};

test('pp engine: derived rows get their own key: family-planning split halves', () => {
  const out = run(SC['basket-implant-2500']);
  const halves = out.recon.filter((r) => r._fx === 'bi-fp');
  const parentKey = withKeys(clone(SC['basket-implant-2500'].services))[0]._key;
  assert.deepEqual(plain(halves.map((r) => r._key)), [parentKey + '>FP002', parentKey + '>FP002_2']);
  distinctKeys(out.E, halves);
  // A parent without a key gives halves without one.
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices: PPFS });
  const bare = clone(SC['basket-implant-2500'].services[0]);
  assert.equal(E.familyPlanningSplitRow(bare, 'insert', 2500, 0)._key, undefined);
});

test('pp engine: derived rows get their own key: validated-basket logical rows', () => {
  // ANC care with REP; the Statement pays 1,360 = care 360 + ultrasound 400 + lab 600: two logical rows from the ANC row.
  const out = runRows([keyedAnc()], [ancStm(1360)]);
  const logical = out.recon.filter((r) => r._derivedFromValidatedBasket);
  assert.equal(logical.length, 2);
  assert.deepEqual(plain(logical.map((r) => r._key)), ['K-ANC>BASKET-BASKET_ANC_CARE_US_LAB1_1360-2', 'K-ANC>BASKET-BASKET_ANC_CARE_US_LAB1_1360-3']);
  distinctKeys(out.E, logical);
  const bare = runRows([{ ...keyedAnc(), _key: undefined }], [ancStm(1360)]);
  assert.ok(bare.recon.filter((r) => r._derivedFromValidatedBasket).every((r) => r._key === undefined));
});

test('pp engine: derived rows get their own key: composite virtual components', () => {
  // End to end: ANC care with REP; the Statement pays 960 = lab 600 + care 360, lab materialized from the ANC row.
  const out = runRows([keyedAnc()], [ancStm(960)]);
  assert.deepEqual(plain(out.recon.filter((r) => r._derivedFromCompositeClaim).map((r) => r._key)), ['K-ANC>DERIVED-ANC_LAB1_CARE_960-30012']);
  // Two virtual components from one anchor.
  const E = out.E;
  const bundle = { rule: { id: 'TOP_5510' }, allocations: [{ service: keyedAnc(), amount: 3000 }], virtual: [{ label: 'ฝากครรภ์', amount: 360 }, { label: 'ค่าบริการฝังยาคุมกำเนิด', amount: 2150 }] };
  const derived = E.materializeKnownCompositeVirtualServices(bundle, ancStm(5510)).derivedServices;
  assert.deepEqual(plain(derived.map((r) => r._key)), ['K-ANC>DERIVED-TOP_5510-30011', 'K-ANC>DERIVED-TOP_5510-FP002_1']);
  distinctKeys(E, derived);
  const bareBundle = { ...bundle, allocations: [{ service: { ...keyedAnc(), _key: undefined }, amount: 3000 }] };
  assert.ok(E.materializeKnownCompositeVirtualServices(bareBundle, ancStm(5510)).derivedServices.every((r) => r._key === undefined));
});

test('pp engine: EXCEPTION_META has no source-conflict type', () => {
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: NOW, prices: PPFS });
  assert.equal(E.EXCEPTION_META['source-conflict'], undefined);
  assert.ok(E.exceptionQueueSummary([]).every((r) => r.type !== 'source-conflict'));
});
