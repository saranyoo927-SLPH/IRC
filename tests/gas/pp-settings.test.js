import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { assertNoPpPii } from '../helpers/pp.js';

const { ctx: G } = loadGas();
const ID_A = 'A1b2C3d4E5f6G7h8I9j0K1l2';
const ID_B = 'B1b2C3d4E5f6G7h8I9j0K1l2';
const ID_C = 'C1b2C3d4E5f6G7h8I9j0K1l2';
const url = (id) => 'https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=0';

const SVC_HEAD = ['VN', 'HN', 'CID', 'ชื่อผู้ป่วย', 'วันที่ตรวจ', 'เวลา', 'เลขที่หนังสือ', 'SEQ', 'เรียกเก็บ', 'ชื่อรายการ'];
const SVC_TAB = { title: 'ฝากครรภ์ 69', values: [SVC_HEAD, ['V1', '990000301', '99003011', 'สมปอง ทดสอบ', '01/10/2025', '08:05', '', '7', '300', 'ANC']], rowCount: 2, colCount: 10 };
const STM_HEAD = ['REP', 'TRAN_ID', 'x', 'HN', 'x', 'PID', 'ชื่อ-สกุล', 'วันเข้ารักษา', 'x', 'MAININSCL'];
const STM_TAB = { title: 'รายละเอียด', values: [STM_HEAD, ['R1', 'T1', '', '990000302', '', '99003012', 'มาลี ตัวอย่าง', '01/10/2025', '', 'UCS']], rowCount: 2, colCount: 40 };
const JUNK_TAB = { title: 'สรุป', values: [['a'], ['b']], rowCount: 2, colCount: 2 };

function setup(opts = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, gas: G, sources: { [ID_A]: { title: 'ไฟล์ทดสอบ', tabs: [SVC_TAB, STM_TAB, JUNK_TAB] } }, ...opts });
  return { f, admin: loginAs(f, G, 'ADMIN') };
}
const setting = (f, key) => (f.sheets.pp.SETTINGS.find((r) => r.key === key) || {}).value;
const seed = (f, fy) => f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(fy));

test('pp settings: saveFiles accepts a full sheet URL', () => {
  const { f, admin } = setup();
  const r = call(f, G, admin, 'pp.settings.saveFiles', { fy: 2570, service: [url(ID_A)], statement: [ID_B] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(JSON.parse(setting(f, 'fy.2570.service_ids')), [ID_A]);
  assert.deepEqual(JSON.parse(setting(f, 'fy.2570.statement_ids')), [ID_B]);
});

test('pp settings: duplicates collapse', () => {
  const { f, admin } = setup();
  call(f, G, admin, 'pp.settings.saveFiles', { fy: 2570, service: [ID_A, url(ID_A)], statement: [] });
  assert.deepEqual(JSON.parse(setting(f, 'fy.2570.service_ids')), [ID_A]);
});

test('pp settings: a bad id is INVALID_INPUT', () => {
  const { f, admin } = setup();
  const r = call(f, G, admin, 'pp.settings.saveFiles', { fy: 2570, service: ['short'], statement: [] });
  assert.equal(r.error.code, 'INVALID_INPUT');
  assert.equal(r.error.message, 'ID ไฟล์ไม่ถูกต้อง');
  assert.equal(call(f, G, admin, 'pp.settings.saveFiles', { fy: 2570, service: ['https://x/d/ab'], statement: [] }).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.pp.SETTINGS.length, 0);
});

test('pp settings: first saveFiles of an empty FY copies the previous FY prices with codes', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  const r = call(f, G, admin, 'pp.settings.saveFiles', { fy: 2570, service: [ID_A], statement: [] });
  assert.equal(r.ok, true);
  const a = f.sheets.pp.PRICES.filter((p) => p.fy === '2569'), b = f.sheets.pp.PRICES.filter((p) => p.fy === '2570');
  assert.equal(b.length, a.length);
  assert.deepEqual(b.map((p) => p.code), a.map((p) => p.code));
  call(f, G, admin, 'pp.settings.saveFiles', { fy: 2570, service: [ID_A, ID_B], statement: [] });
  assert.equal(f.sheets.pp.PRICES.filter((p) => p.fy === '2570').length, a.length);
});

test('pp settings: neighbor hint when FY 2569 files are missing from FY 2570', () => {
  const { f, admin } = setup();
  call(f, G, admin, 'pp.settings.saveFiles', { fy: 2569, service: [ID_A], statement: [ID_B] });
  call(f, G, admin, 'pp.settings.saveFiles', { fy: 2570, service: [ID_C], statement: [ID_B] });
  const r = call(f, G, admin, 'pp.settings.get', { fy: 2570 });
  assert.deepEqual(r.data.neighborHints, [{ fy: 2569, side: 'service', id: ID_A }]);
  assert.deepEqual(r.data.files, { service: [ID_C], statement: [ID_B] });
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
  assert.equal(f.sheets.pp.PRICES.filter((p) => p.fy === '2569').length, 81);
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
  assert.equal(f.sheets.pp.PRICES.filter((p) => p.fy === '2570').length, 81);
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

test('pp settings: sources.check reports tab kinds and no cell values', () => {
  const { f, admin } = setup();
  const r = call(f, G, admin, 'pp.sources.check', { id: url(ID_A) });
  assert.equal(f.sourceCalls.length, 1);
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(r.data, { title: 'ไฟล์ทดสอบ', tabs: [
    { title: 'ฝากครรภ์ 69', rows: 1, kind: 'service' },
    { title: 'รายละเอียด', rows: 1, kind: 'statement' },
    { title: 'สรุป', rows: 0, kind: 'skip' },
  ] });
  assertNoPpPii(r);
  assert.equal(call(f, G, admin, 'pp.sources.check', { id: 'nope' }).error.code, 'INVALID_INPUT');
  f.failSource.add(ID_A);
  assert.equal(call(f, G, admin, 'pp.sources.check', { id: ID_A }).error.code, 'UPSTREAM_FAILED');
});

test('pp settings: CLAIM_STAFF is FORBIDDEN; AUDIT rows carry no sheet ids', () => {
  const { f, admin } = setup();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  ['pp.settings.get', 'pp.settings.saveFiles', 'pp.sources.check', 'pp.prices.save', 'pp.prices.copyFrom'].forEach((a) => {
    assert.equal(call(f, G, claim, a, { fy: 2570 }).error.code, 'FORBIDDEN', a);
  });
  seed(f, 2569);
  call(f, G, admin, 'pp.settings.saveFiles', { fy: 2570, service: [url(ID_A)], statement: [ID_B] });
  call(f, G, admin, 'pp.prices.copyFrom', { fy: 2571, fromFy: 2569 });
  const au = f.sheets.core.AUDIT.filter((a) => a.action.startsWith('pp.'));
  assert.ok(au.length >= 2);
  const json = JSON.stringify(au);
  [ID_A, ID_B].forEach((id) => assert.ok(!json.includes(id)));
  assert.deepEqual(JSON.parse(au.find((a) => a.action === 'pp.files.save').detail), { fy: 2570, service: 1, statement: 1 });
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
