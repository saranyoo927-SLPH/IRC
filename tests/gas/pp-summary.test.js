import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO, assertNoPpPii, withKeys, ledgerToVerifications } from '../helpers/pp.js';
import { pickLegacyFundFields } from '../helpers/pp-snapshot.js';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';

process.env.TZ = 'Asia/Bangkok';

const EXPECTED_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/pp/expected');
const EXPECTED = Object.fromEntries(PP_SCENARIOS.map((sc) => [sc.id, JSON.parse(fs.readFileSync(path.join(EXPECTED_DIR, sc.id + '.json'), 'utf8'))]));
const { ev } = loadGas();
const G = Object.fromEntries(['ppRunEngine_', 'ppEngineBuild_', 'ppSummarize_', 'ppRefSummary_', 'ppAssignServiceKeys_'].map((n) => [n, ev(n)]));
const PPFS = plain(ev('PP_PPFS_2569_'));
const NOW = Date.parse(PP_FIXED_NOW_ISO);
const clone = (x) => JSON.parse(JSON.stringify(x));
const SC = Object.fromEntries(PP_SCENARIOS.map((sc) => [sc.id, sc]));

const run = (sc) => {
  const services = withKeys(G, clone(sc.services));
  return G.ppRunEngine_({
    fy: 2569, nowMs: NOW, services, statements: clone(sc.stm), prices: clone(PPFS),
    verifications: ledgerToVerifications(G, PPFS, NOW, sc, services), patterns: [],
  });
};

for (const sc of PP_SCENARIOS) {
  test(`pp summary parity: ${sc.id}`, () => {
    const out = run(sc);
    const s = plain(G.ppSummarize_(out.E, out.exceptions, 2569));
    assert.deepEqual(s.funds.map(pickLegacyFundFields), EXPECTED[sc.id].summary.funds);
    assert.deepEqual(s.funds.map((f) => f.alert), EXPECTED[sc.id].summary.alerts);
    assertNoPpPii(s);
  });
}

test('pp summary: cards follow renderOverview formulas', () => {
  // A paid row and an unpaid row in one run.
  const paid = SC['paid-single'], unpaid = SC.unpaid;
  const out = run({ ...paid, services: [...paid.services, ...unpaid.services], stm: paid.stm, ledger: undefined });
  const rows = out.recon;
  assert.ok(rows.some((r) => r.matchStatus === 'paid') && rows.some((r) => r.matchStatus === 'unpaid'));
  const s = plain(G.ppSummarize_(out.E, out.exceptions, 2569));
  const E = out.E;
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  assert.equal(s.cards.expected, sum(rows.filter((r) => r.expected != null).map((r) => r.expected)));
  assert.equal(s.cards.paid, sum(out.statements.map((x) => Number(x.pp_paid))));
  assert.equal(s.cards.matchRate, rows.filter((r) => E.isMatchedStatus(r.matchStatus)).length / rows.length * 100);
  assert.equal(s.cards.atRisk, sum(out.exceptions.map((e) => e.financialRisk)));
  assert.equal(s.cards.critical, out.exceptions.filter((e) => e.priority === 'critical').length);
  assert.equal(s.months.reduce((a, m) => a + m.expected, 0), s.cards.expected);
  assert.ok(s.cards.paid > 0 && s.cards.atRisk > 0 && s.cards.matchRate > 0 && s.cards.matchRate < 100);
  // The other blocks add up to the same rows.
  assert.equal(sum(s.months.map((m) => m.count)), rows.length);
    assert.equal(sum(s.funds.map((f) => f.count)), rows.length);
  assert.equal(sum(s.services.map((v) => v.count)), rows.length);
  assert.deepEqual(s.refs, plain(G.ppRefSummary_(E, rows)));
  assert.deepEqual(plain([...new Set(s.services.map((v) => v.topStatus))].sort()), ['paid', 'unpaid']);
  assertNoPpPii(s);
});

test('pp summary: rows outside the FY are left out and E.state.recon is restored', () => {
  const paid = SC['paid-single'], unpaid = SC.unpaid;
  const out = run({ ...paid, services: [...paid.services, ...unpaid.services], stm: paid.stm, ledger: undefined });
  const all = out.E.state.recon;
  const before = all.slice();
  // Move one unpaid row (and its job) to the day before FY 2569.
  const old = all.find((r) => r.matchStatus === 'unpaid');
  old.date = '2025-09-30';
  const oldJob = out.exceptions.find((e) => e.type === 'unpaid' && e.source === old);
  assert.ok(oldJob);
  oldJob.date = '2025-09-30';
  const s = plain(G.ppSummarize_(out.E, out.exceptions, 2569));
  assert.equal(s.funds.reduce((a, f) => a + f.count, 0), all.length - 1);
  assert.ok(s.months.every((m) => m.month >= '2025-10'));
  assert.equal(s.cards.atRisk, out.exceptions.filter((e) => e !== oldJob).reduce((a, e) => a + e.financialRisk, 0));
  assert.equal(s.cards.matchRate, 50); // the paid row and the other unpaid row remain
  assert.equal(out.E.state.recon, all);
  assert.deepEqual(out.E.state.recon, before);
  // The last day before the year belongs to FY 2569's neighbour.
  const prev = plain(G.ppSummarize_(out.E, out.exceptions, 2568));
  assert.equal(prev.funds.reduce((a, f) => a + f.count, 0), 1);
  assert.equal(prev.cards.matchRate, 0);
  // A year with no rows is empty, not an error.
  const none = plain(G.ppSummarize_(out.E, out.exceptions, 2575));
  assert.deepEqual(none.funds, []);
  assert.deepEqual(none.cards, { expected: 0, paid: 0, atRisk: 0, matchRate: 0, critical: 0 });
  // E.state.recon comes back even when a part of the summary throws.
  const E2 = { ...out.E, aggregateServices() { throw new Error('boom'); } };
  assert.throws(() => G.ppSummarize_(E2, out.exceptions, 2569), /boom/);
  assert.equal(out.E.state.recon, all);
});

test('pp summary: Statement PP(AI) with no matching service counts in cards.paid, and E.state.stm is filtered and restored', () => {
  const paid = SC['paid-single'], orphan = SC['statement-unmatched'];
  const out = run({ ...paid, stm: [...paid.stm, ...orphan.stm], ledger: undefined });
  const stm = out.E.state.stm, before = stm.slice();
  const orphanPaid = orphan.stm.reduce((a, x) => a + Number(x.pp_paid), 0);
  assert.ok(orphanPaid > 0);
  const total = stm.reduce((a, x) => a + Number(x.pp_paid), 0);
  const s = plain(G.ppSummarize_(out.E, out.exceptions, 2569));
  assert.equal(s.cards.paid, total);
  assert.ok(s.cards.paid > out.recon.reduce((a, r) => a + Number(r.paid), 0));
  // A Statement row dated before the year is left out of paid.
  const old = stm.find((x) => x._fx === orphan.stm[0]._fx);
  old.date = '2025-09-30';
  assert.equal(plain(G.ppSummarize_(out.E, out.exceptions, 2569)).cards.paid, total - orphanPaid);
  assert.equal(out.E.state.stm, stm);
  assert.deepEqual(out.E.state.stm, before);
  const E2 = { ...out.E, aggregateServices() { throw new Error('boom'); } };
  assert.throws(() => G.ppSummarize_(E2, out.exceptions, 2569), /boom/);
  assert.equal(out.E.state.stm, stm);
  assert.equal(stm.length, before.length);
});

test('pp summary: each service carries the PPFS price its rows bind to; null when they bind to several prices or none', () => {
  const services = [...new Set(PP_SCENARIOS.flatMap((sc) => sc.services))];
  const stm = [...new Set(PP_SCENARIOS.flatMap((sc) => sc.stm))];
  const out = run({ services, stm, ledger: undefined });
  const s = plain(G.ppSummarize_(out.E, out.exceptions, 2569));
  const price = Object.fromEntries(s.services.map((v) => [v.service, v.price]));
  // One rule price for every row of the label.
  assert.equal(price['ยาเม็ดเสริมธาตุเหล็ก'], 80);
  assert.equal(price['ตรวจหลังคลอด'], 150);
  // ANC rows bind to 360 and to the 600 visit; no rule binds a dental row.
  assert.equal(price['ฝากครรภ์'], null);
  assert.equal(price['ทันตกรรมในเขต'], null);
  // The same answer the engine gives row by row.
  for (const v of s.services) {
    const rows = out.recon.filter((r) => (r.service_type || r.source_sheet || r.fund_sub || (r.items && r.items[0]) || 'ไม่ระบุรายการ') === v.service);
    const rates = new Set(rows.map((r) => { const p = out.E.deterministicOfficialPriceForService(r); return p ? p.rate : null; }));
    assert.equal(v.price, rates.size === 1 && !rates.has(null) ? [...rates][0] : null, v.service);
  }
  assertNoPpPii(s);
});
