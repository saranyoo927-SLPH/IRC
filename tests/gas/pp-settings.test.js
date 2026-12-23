import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { assertNoPpPii } from '../helpers/pp.js';

const { ctx: G } = loadGas();

function setup(opts = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, ...opts });
  return { f, admin: loginAs(f, G, 'ADMIN') };
}
const seed = (f, fy) => f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(fy));

test('pp settings: get carries no source file lists (the sync reads IRC-PP-DATA)', () => {
  const { f, admin } = setup();
  const r = call(f, G, admin, 'pp.settings.get', { fy: 2570 });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.ok(!('files' in r.data) && !('neighborHints' in r.data));
  assert.equal(r.data.refSummary, null);
  assert.deepEqual(r.data.promotable, []);
  assert.equal(r.data.canCopyFrom, null);
});

test('pp settings: get shows canCopyFrom, refSummary of the active slot, last syncs and stale verifications', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  assert.equal(call(f, G, admin, 'pp.settings.get', { fy: 2570 }).data.canCopyFrom, 2569);
  G.ppSetSettings_(f.svc, { 'fy.2569.active': JSON.stringify({ slot: 'B', run_id: 'r1', synced_at: '' }), 'fy.2569.nightly_on': '2026-12-15' }, 'u');
  f.sheets.pp.AGG_2569_B = [{ run_id: 'r1', kind: 'refs', key: '', value_json: '{"n":3}' }];
  for (let i = 0; i < 12; i++) f.sheets.pp.SYNC_LOG.push({ run_id: 'r' + i, fy: '2569', status: 'ok' });
  f.sheets.pp.VERIFY.push({ verify_id: 'v1', fy: '2569', status: 'stale' }, { verify_id: 'v2', fy: '2569', status: 'active' });
  const r = call(f, G, admin, 'pp.settings.get', { fy: 2569 });
  assert.deepEqual(r.data.refSummary, { n: 3 });
  assert.equal(r.data.sync.lastNightlyOn, '2026-12-15');
  assert.equal(r.data.sync.last.length, 10);
  assert.equal(r.data.sync.last[0].run_id, 'r11');
  assert.deepEqual(r.data.staleVerifications.map((v) => v.verifyId), ['v1']);
  assert.ok(r.data.basketTotals.length > 0);
  // Package totals sit next to the basket totals (spec 6.4.3): each is the sum of its components' prices.
  assert.ok(r.data.compositeTotals.length > 0);
  assert.ok(r.data.compositeTotals.every((c) => Object.keys(c).sort().join() === 'id,label,total' && c.total > 0));
  assert.equal(r.data.compositeTotals.find((c) => c.id === 'ANC_LAB_TERM_CARE_550').total, 550);
  assert.deepEqual(r.data.ruleHealth, []);
});

test('pp settings: prices.save keeps codes, gives new rows P- codes, rejects duplicate codes and negative rates', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  f.svc.store('pp').append('PRICES', [{ fy: 2570, code: 'K-1', name: 'เดิม', rate: '10' }]);
  const r = call(f, G, admin, 'pp.prices.save', { fy: 2570, rows: [{ code: 'K-1', name: 'เดิม', rate: 12.5 }, { name: 'ใหม่', rate: '0' }] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const rows = f.sheets.pp.PRICES.filter((p) => p.fy === '2570');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].code, 'K-1');
  assert.match(rows[1].code, /^P-[0-9a-f]{8}$/);
  assert.equal(f.sheets.pp.PRICES.filter((p) => p.fy === '2569').length, 30);
  const bad = (rows_) => call(f, G, admin, 'pp.prices.save', { fy: 2570, rows: rows_ });
  assert.equal(bad([{ code: 'D', name: 'a', rate: 1 }, { code: 'D', name: 'b', rate: 1 }]).error.code, 'INVALID_INPUT');
  assert.equal(bad([{ name: 'a', rate: -1 }]).error.code, 'INVALID_INPUT');
  assert.equal(bad([{ name: 'a', rate: 'x' }]).error.code, 'INVALID_INPUT');
  assert.equal(bad([{ name: ' ', rate: 1 }]).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.pp.PRICES.filter((p) => p.fy === '2570').length, 2);
  const au = f.sheets.core.AUDIT.filter((a) => a.action === 'pp.prices.save');
  assert.equal(au.length, 1);
  assert.deepEqual(JSON.parse(au[0].detail), { fy: 2570, rows: 2 });
});

test('pp settings: prices.copyFrom conflicts when the target has prices', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  assert.equal(call(f, G, admin, 'pp.prices.copyFrom', { fy: 2570, fromFy: 2569 }).ok, true);
  assert.equal(f.sheets.pp.PRICES.filter((p) => p.fy === '2570').length, 30);
  assert.equal(call(f, G, admin, 'pp.prices.copyFrom', { fy: 2570, fromFy: 2569 }).error.code, 'CONFLICT');
  assert.equal(call(f, G, admin, 'pp.prices.copyFrom', { fy: 2571, fromFy: 2568 }).error.code, 'INVALID_INPUT');
});

test('pp settings: ruleHealth lists a rule whose price row was deleted', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  const code = G.ppBindRules_(G.ppPricesOf_(f.svc, 2569)).alias[0];
  const row = f.sheets.pp.PRICES.findIndex((p) => p.code === code.priceCode);
  f.sheets.pp.PRICES.splice(row, 1);
  const r = call(f, G, admin, 'pp.settings.get', { fy: 2569 });
  assert.ok(r.data.ruleHealth.some((d) => d.id === code.id && d.reason === 'missing-price'));
});

test('pp settings: CLAIM_STAFF is FORBIDDEN; AUDIT holds counts only', () => {
  const { f, admin } = setup();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  ['pp.settings.get', 'pp.prices.save', 'pp.prices.copyFrom'].forEach((a) => {
    assert.equal(call(f, G, claim, a, { fy: 2570 }).error.code, 'FORBIDDEN', a);
  });
  seed(f, 2569);
  call(f, G, admin, 'pp.prices.copyFrom', { fy: 2571, fromFy: 2569 });
  const au = f.sheets.core.AUDIT.filter((a) => a.action.startsWith('pp.'));
  assert.deepEqual(au.map((a) => a.action), ['pp.prices.copy']);
  assert.deepEqual(JSON.parse(au[0].detail), { fy: 2571, fromFy: 2569, rows: 30 });
  assertNoPpPii(au);
});

test('pp settings: get never sends svc_key, stm_key, alloc_json or an HN/CID to the browser', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  f.sheets.pp.VERIFY.push({ verify_id: 'v1', fy: '2569', status: 'stale', stm_key: 'S|990000302|99003012|R1', note: 'ตรวจแล้ว', by: 'u', at: '2026-12-01T00:00:00Z',
    alloc_json: JSON.stringify([{ svcKey: 'K|990000301|99003011', qty: 1, amount: 300 }, { svcKey: 'K|990000301|99003011b', qty: 1, amount: 50 }]) });
  f.sheets.pp.PATTERNS.push({ pattern_id: 'pt1', fy: '2569', components_json: '[{"rule":"r1","qty":1}]', total: '300', cases_n: '3', active: 'TRUE' });
  const r = call(f, G, admin, 'pp.settings.get', { fy: 2569 });
  assert.deepEqual(r.data.staleVerifications, [{ verifyId: 'v1', at: '2026-12-01T00:00:00Z', by: 'u', note: 'ตรวจแล้ว', lines: 2 }]);
  const json = JSON.stringify(r.data);
  ['stm_key', 'alloc_json', 'svcKey', 'svc_key', '990000301', '990000302', '99003011', '99003012'].forEach((t) => assert.ok(!json.includes(t), t));
  assert.equal(r.data.patterns.length, 1);
});
