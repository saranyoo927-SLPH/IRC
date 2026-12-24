import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { assertNoPpPii } from '../helpers/pp.js';

const { ctx: G, ev } = loadGas();
const KINDS = plain(ev('PP_BH_KINDS_'));
const PPFS = plain(ev('PP_PPFS_2569_'));
const REMOVED = plain(ev('PP_PRICE_REMOVED_CODES_'));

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

const withData = (f, fy, extra = {}) => G.ppSetSettings_(f.svc, {
  ['data.' + fy]: JSON.stringify({ visits: 'A', stm: 'A', visitsN: 7, stmN: 3, months: { [(fy - 544) + '-10']: 4, [(fy - 544) + '-12']: 3 }, at: '2026-12-01T00:00:00Z', ...extra }),
}, 'u');

test('pp settings: get returns data months, missing months, last imports, counted switches, limits, officialMissing and ktbMap', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  withData(f, 2569);
  f.sheets.pp.IMPORTS.push({ import_id: 'i1', state: 'committed', kind: 'pp-visits', fys: '2569', file_names: 'a.xls', rows_added: '7', committed_at: '2026-12-01T00:00:00Z', by: 'u' });
  G.ppSetSettings_(f.svc, { 'fy.2569.active': JSON.stringify({ slot: 'A', run_id: 'r1', synced_at: '' }) }, 'u');
  f.sheets.pp.AGG_2569_A = [
    { run_id: 'r1', kind: 'criteria', key: '', value_json: JSON.stringify({ total: 1, byReason: [], unknown: ['ป้ายแปลก'] }) },
    { run_id: 'r1', kind: 'ktb', key: '', value_json: JSON.stringify({ unmapped: [{ item: 'x', rows: 1, amount: 5 }] }) },
  ];
  f.sheets.pp.KTB_MAP.push({ item: 'a', ppfs_code: 'PPFS-001', active: 'Y' }, { item: 'b', ppfs_code: 'PPFS-064', active: 'N' });
  const r = call(f, G, admin, 'pp.settings.get', { fy: 2569 });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const d = r.data;
  assert.equal(d.data.visitsN, 7);
  assert.equal(d.data.stmN, 3);
  assert.deepEqual(d.data.months, [{ month: '2025-10', visits: 4 }, { month: '2025-12', visits: 3 }]);
  assert.ok(Array.isArray(d.data.missingMonths));
  assert.equal(d.data.imports.length, 1);
  assert.deepEqual(d.counted.map((c) => c.kind), KINDS.map((k) => k.kind));
  assert.ok(d.counted.every((c) => typeof c.on === 'boolean' && typeof c.hasPrice === 'boolean' && c.label));
  assert.ok(d.prices.every((p) => typeof p.limit === 'string'));
  assert.deepEqual(d.unknownLabels, ['ป้ายแปลก']);
  assert.equal(d.ktbMap.unmapped.length, 1);
  assert.deepEqual(d.ktbMap.rows.map((x) => [x.item, x.code, x.active, x.inPrices]), [['a', 'PPFS-001', true, true], ['b', 'PPFS-064', false, false]]);
  assert.deepEqual(d.officialMissing.map((x) => x.code), PPFS.filter((x) => REMOVED.includes(x.code)).map((x) => x.code));
  assert.deepEqual(Object.keys(d.officialMissing[0]).sort(), ['code', 'name', 'rate']);
  ['canCopyFrom', 'ruleHealth', 'basketTotals', 'compositeTotals', 'sync', 'refSummary', 'patterns', 'promotable', 'staleVerifications'].forEach((k) => assert.ok(k in d, k));
});

test('pp settings: before any data or sync the new keys are empty', () => {
  const { f, admin } = setup();
  const d = call(f, G, admin, 'pp.settings.get', { fy: 2570 }).data;
  assert.deepEqual([d.data.visitsN, d.data.months, d.data.missingMonths, d.data.imports], [0, [], [], []]);
  assert.deepEqual([d.unknownLabels, d.ktbMap.rows, d.ktbMap.unmapped, d.prices, d.officialMissing.length], [[], [], [], [], 81]);
});

test('pp settings: counted inherits the previous FY; save writes every kind and audits on/off; unknown kind refused', () => {
  const { f, admin } = setup();
  const kinds = KINDS.map((k) => k.kind);
  const first = kinds[0];
  const flipped = !KINDS[0].defaultOn;
  G.ppSetSettings_(f.svc, { 'fy.2569.counted': JSON.stringify({ [first]: flipped }) }, 'u');
  let c = call(f, G, admin, 'pp.settings.get', { fy: 2570 }).data.counted;
  assert.equal(c.find((x) => x.kind === first).on, flipped);
  const bad = call(f, G, admin, 'pp.counted.save', { fy: 2570, counted: { nope: true } });
  assert.equal(bad.error.code, 'INVALID_INPUT');
  assert.equal(bad.error.message, 'ไม่รู้จักชนิดรายการ');
  assert.equal(call(f, G, admin, 'pp.counted.save', { fy: 2570, counted: [] }).error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, admin, 'pp.counted.save', { fy: 2570, counted: { [first]: 'yes' } }).error.code, 'INVALID_INPUT');
  const r = call(f, G, admin, 'pp.counted.save', { fy: 2570, counted: { [first]: !flipped } });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(Object.keys(r.data.counted), kinds);
  assert.equal(r.data.counted[first], !flipped);
  const saved = JSON.parse(f.sheets.pp.SETTINGS.find((s) => s.key === 'fy.2570.counted').value);
  assert.deepEqual(Object.keys(saved), kinds);
  // 2569 is untouched
  assert.equal(JSON.parse(f.sheets.pp.SETTINGS.find((s) => s.key === 'fy.2569.counted').value)[first], flipped);
  const au = f.sheets.core.AUDIT.filter((a) => a.action === 'pp.counted');
  assert.equal(au.length, 1);
  const det = JSON.parse(au[0].detail);
  assert.equal(det.fy, 2570);
  assert.equal(det.on.length + det.off.length, kinds.length);
  assert.ok((!flipped ? det.on : det.off).includes(first));
  assertNoPpPii(au);
});

test('pp settings: BRCA on without PPFS-064 shows hasPrice false; addOfficial adds the row; a second add is refused', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  const brca = KINDS.find((k) => k.code === 'PPFS-064');
  assert.ok(brca);
  call(f, G, admin, 'pp.counted.save', { fy: 2569, counted: { [brca.kind]: true } });
  let d = call(f, G, admin, 'pp.settings.get', { fy: 2569 }).data;
  const row = d.counted.find((c) => c.kind === brca.kind);
  assert.deepEqual([row.on, row.hasPrice], [true, false]);
  assert.ok(d.officialMissing.some((x) => x.code === 'PPFS-064'));
  const r = call(f, G, admin, 'pp.prices.addOfficial', { fy: 2569, codes: ['PPFS-064'] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const added = f.sheets.pp.PRICES.filter((p) => p.fy === '2569' && p.code === 'PPFS-064');
  assert.equal(added.length, 1);
  assert.equal(added[0].updated_by, 'admin1');
  assert.ok(added[0].updated_at);
  assert.ok(r.data.prices.some((p) => p.code === 'PPFS-064'));
  d = call(f, G, admin, 'pp.settings.get', { fy: 2569 }).data;
  assert.equal(d.counted.find((c) => c.kind === brca.kind).hasPrice, true);
  assert.ok(!d.officialMissing.some((x) => x.code === 'PPFS-064'));
  const again = call(f, G, admin, 'pp.prices.addOfficial', { fy: 2569, codes: ['PPFS-064'] });
  assert.equal(again.error.code, 'INVALID_INPUT');
  assert.equal(again.error.message, 'มีรหัสนี้ในปีงบนี้แล้ว');
  assert.equal(f.sheets.pp.PRICES.filter((p) => p.fy === '2569' && p.code === 'PPFS-064').length, 1);
  const au = f.sheets.core.AUDIT.filter((a) => a.action === 'pp.prices');
  assert.deepEqual(JSON.parse(au[0].detail), { fy: 2569, added: ['PPFS-064'] });
});

test('pp settings: addOfficial refuses bad lists and writes nothing', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  const n = f.sheets.pp.PRICES.length;
  const add = (codes) => call(f, G, admin, 'pp.prices.addOfficial', { fy: 2569, codes });
  [undefined, [], 'PPFS-064', ['PPFS-064', 'PPFS-064'], ['PPFS-999'], [5], ['PPFS-064', 'PPFS-001'],
    Array.from({ length: 21 }, (_, i) => 'PPFS-' + String(i + 1).padStart(3, '0'))].forEach((codes) => {
    assert.equal(add(codes).error.code, 'INVALID_INPUT', JSON.stringify(codes));
  });
  assert.equal(f.sheets.pp.PRICES.length, n);
  assert.equal(add(['PPFS-064', 'PPFS-065']).ok, true);
  assert.equal(f.sheets.pp.PRICES.length, n + 2);
});

test('pp settings: ktbMap.inPrices is false for a pair whose code the FY does not price', () => {
  const { f, admin } = setup();
  seed(f, 2569);
  f.sheets.pp.KTB_MAP.push({ item: 'a', ppfs_code: 'PPFS-001', active: 'Y' }, { item: 'b', ppfs_code: 'PPFS-064', active: 'Y' });
  const rows = call(f, G, admin, 'pp.settings.get', { fy: 2569 }).data.ktbMap.rows;
  assert.deepEqual(rows.map((x) => x.inPrices), [true, false]);
});

test('pp settings: the new actions are admin only; no PII in payloads or AUDIT', () => {
  const { f, admin } = setup();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(call(f, G, claim, 'pp.counted.save', { fy: 2569, counted: {} }).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, claim, 'pp.prices.addOfficial', { fy: 2569, codes: ['PPFS-064'] }).error.code, 'FORBIDDEN');
  seed(f, 2569);
  const a = call(f, G, admin, 'pp.counted.save', { fy: 2569, counted: {} });
  const b = call(f, G, admin, 'pp.prices.addOfficial', { fy: 2569, codes: ['PPFS-064'] });
  const g = call(f, G, admin, 'pp.settings.get', { fy: 2569 });
  assertNoPpPii([a.data, b.data, g.data]);
  assertNoPpPii(f.sheets.core.AUDIT);
});

test('pp settings: before setup() has made IMPORTS and KTB_MAP the page still opens and says setup is needed', () => {
  const { f, admin } = setup();
  assert.equal(call(f, G, admin, 'pp.settings.get', { fy: 2570 }).data.setupNeeded, false);
  delete f.sheets.pp.IMPORTS;
  delete f.sheets.pp.KTB_MAP;
  const r = call(f, G, admin, 'pp.settings.get', { fy: 2570 });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.setupNeeded, true);
  assert.deepEqual([r.data.data.imports, r.data.ktbMap.rows], [[], []]);
  assert.deepEqual(call(f, G, admin, 'pp.imports.list', {}).data, { rows: [] });
});

test('pp settings: a sheet that fails for another reason is not taken for a missing one', () => {
  const { f, admin } = setup();
  const store = f.svc.store;
  f.svc.store = (db) => {
    const s = store.call(f.svc, db);
    return db === 'pp' ? { ...s, read: (n) => { if (n === 'KTB_MAP') throw new Error('Service unavailable'); return s.read(n); } } : s;
  };
  const r = call(f, G, admin, 'pp.settings.get', { fy: 2570 });
  f.svc.store = store;
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'INTERNAL');
});

test('pp counted save reads the switches it changes under the lock', () => {
  const { f, admin } = setup();
  const store = f.svc.store;
  const held = [];
  f.svc.store = (db) => {
    const s = store.call(f.svc, db);
    return db === 'pp' ? { ...s, read: (n) => { if (n === 'SETTINGS') held.push(f.lockHeld); return s.read(n); } } : s;
  };
  const r = call(f, G, admin, 'pp.counted.save', { fy: 2570, counted: { [KINDS[0].kind]: true } });
  f.svc.store = store;
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.ok(held.length > 0);
  assert.ok(held.every(Boolean), JSON.stringify(held));
});

test('pp prices: codes named like object members (constructor, toString, __proto__) are ordinary codes', () => {
  const { f, admin } = setup();
  const rows = ['constructor', 'toString', '__proto__'].map((code) => ({ code, name: 'รายการ ' + code, rate: 10 }));
  const r = call(f, G, admin, 'pp.prices.save', { fy: 2570, rows });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(r.data.prices.map((p) => p.code).sort(), ['__proto__', 'constructor', 'toString']);
  const dup = call(f, G, admin, 'pp.prices.save', { fy: 2570, rows: [rows[0], rows[0]] });
  assert.equal(dup.error.message, 'รหัสราคาซ้ำ');
});
