import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { loginAs, call } from '../helpers/dmis.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { BH } from '../helpers/pp-data.js';
import { ppDevRows, seedPpDev } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
// Job types the dev visits cannot raise, one line each.
const NEVER_EMITTED = {
  'data-error': 'emitted only for a paid, partial or rep-confirmed row with no Statement evidence, and each of those states is set from evidence',
  'price-mismatch': 'the registry gives every counted item its PPFS price and no registered charge; an item without a price is excluded and raises no job',
  'ktb-missing': 'comes from the Krungthai step (Task 9), which the dev data does not feed yet',
};
const TYPES = Object.keys(plain(ev('ppEngineBuild_')({ fy: 2569, nowMs: 0, prices: [] }).EXCEPTION_META)).filter((t) => !(t in NEVER_EMITTED));
const LABELS = new Set(Object.values(BH));

test('dev pp: the exclusion list keeps the job types visits always raise', () => {
  ['unpaid', 'partial', 'statement-unmatched', 'ambiguous', 'residual', 'pp-candidate'].forEach((t) => assert.ok(TYPES.includes(t), t));
});

test('dev pp: HN 99…, no 13-digit numbers in the visits, fake names only, HOSxP BH labels', () => {
  const r = ppDevRows();
  assert.deepEqual(Object.keys(r), ['visits69', 'stm69', 'visits70', 'stm70']);
  const visits = [...r.visits69, ...r.visits70], stm = [...r.stm69, ...r.stm70];
  assert.ok(visits.length > 20 && stm.length > 10);
  assert.doesNotMatch(JSON.stringify(visits), /\d{13}/);
  visits.forEach((v) => {
    assert.match(v.hn, /^99\d{7}$/);
    assert.ok(v.cid.length <= 9, 'ID numbers of at most 9 digits');
    assert.match(v.name, /^(ทดสอบ|สมมติ) /);
    plain(G.ppSplitBh_(v.bh)).forEach((l) => assert.ok(LABELS.has(l), l));
  });
  stm.forEach((x) => {
    assert.match(x.hn, /^99\d{7}$/);
    assert.ok(x.cid.replace(/^0+/, '').length <= 9, 'the padded ID number came from at most 9 digits');
    assert.match(x.name, /^(ทดสอบ|สมมติ) /);
  });
  r.visits69.forEach((v) => assert.equal(v.fy, 2569));
  r.visits70.forEach((v) => assert.equal(v.fy, 2570));
  r.stm69.forEach((x) => assert.equal(x.fy, 2569));
  r.stm70.forEach((x) => assert.equal(x.fy, 2570));
});

test('dev pp: syncing both FYs gives non-empty AGG, open cases of every type, and no baht counted twice', () => {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'dev' } });
  const out = seedPpDev(f, G);
  assert.deepEqual(Object.keys(out).map(Number), [2569, 2570]);
  const token = loginAs(f, G, 'ADMIN');
  const api = (action, p) => call(f, G, token, action, p);
  const open = new Set();
  let paid = 0;
  for (const fy of [2569, 2570]) {
    assert.equal(out[fy].status, 'ok', 'FY ' + fy);
    assert.ok(out[fy].svcRows > 0 && out[fy].stmRows > 0);
    const d = api('pp.dashboard', { fy });
    assert.equal(d.ok, true, JSON.stringify(d.error));
    assert.ok(d.data.cards, 'cards ' + fy);
    assert.ok(d.data.criteria.total > 0, 'items not counted ' + fy);
    paid += d.data.cards.paid;
    const sheets = Object.keys(f.sheets.pp).filter((n) => n.startsWith('AGG_' + fy));
    assert.ok(sheets.some((n) => f.sheets.pp[n].length > 0), 'AGG ' + fy);
    const w = api('pp.work.list', { fy });
    assert.equal(w.ok, true, JSON.stringify(w.error));
    assert.ok(w.data.total > 0, 'open cases ' + fy);
    w.data.facets.types.forEach((t) => open.add(t));
  }
  assert.deepEqual(TYPES.filter((t) => !open.has(t)), [], 'job types with no open case');
  // Every stored Statement row is counted once, in the FY of its date.
  const r = ppDevRows();
  const total = [...r.stm69, ...r.stm70].reduce((a, x) => a + Number(x.pp_paid), 0);
  assert.ok(total > 0);
  assert.equal(paid, total);
  // The data went in through the store, as an import would put it.
  assert.deepEqual([2569, 2570].map((fy) => plain(G.ppReadData_(f.svc, 'VISITS', fy)).length), [r.visits69.length, r.visits70.length]);
});
