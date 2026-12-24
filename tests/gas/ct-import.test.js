import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { ctFake, seedCt, ctOrder } from '../helpers/ct.js';
import { loginAs, call } from '../helpers/dmis.js';
import { assertNoPii } from '../helpers/ar.js';
const { ctx: G, ev } = loadGas();

// Synthetic fixture identifiers: nothing of these may reach AUDIT, IMPORTS or an error message.
const IDS = ['99001', '99002', '99003', '990000001', '990000002', '990000003', '690105103000'];
const row = (o = {}) => ({
  n: 2, type: 'IP', ep: '990000001', hn: '99001', date: '2026-10-05', time: '10:00', order: 'CT Brain',
  qty: 1, price: 3100, billed: 3100, right: 'สิทธิ ก', ...o,
});
const file = (rows) => ({ fileName: 'a.xlsx', sheet: 'S', rows });
const setup = (role = 'CLAIM_STAFF', opts) => {
  const f = ctFake(opts);
  return { f, token: loginAs(f, G, role) };
};
const noIds = (v) => { const j = JSON.stringify(v); IDS.forEach((id) => assert.ok(!j.includes(id), 'id leaked: ' + id.slice(0, 3) + '***')); };

test('rejects a row with a key outside CT_ROW_KEYS (pid / name / cid) and names only the row number', () => {
  const { f, token } = setup();
  for (const k of ['pid', 'name', 'cid', 'age']) {
    const r = call(f, G, token, 'ct.import.preview', file([{ ...row(), [k]: 'x' }]));
    assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT');
    assert.match(r.error.message, /แถวที่ 2/);
    assert.doesNotMatch(r.error.message, /99\d{3,}/);
    const c = call(f, G, token, 'ct.import.commit', file([{ ...row(), [k]: 'x' }]));
    assert.equal(c.error.code, 'INVALID_INPUT');
  }
  assert.equal(f.sheets.ct.ORDERS.length, 0);
});

test('rejects bad values: type, date, ep, numbers; over CONFIG.CT_MAX_ROWS; zero rows -> ไม่พบแถวข้อมูลที่นำเข้าได้', () => {
  const { f, token } = setup();
  const bad = (o, re) => {
    const r = call(f, G, token, 'ct.import.preview', file([row({ n: 5, ...o })]));
    assert.equal(r.ok, false, JSON.stringify(o));
    assert.equal(r.error.code, 'INVALID_INPUT');
    assert.match(r.error.message, /^แถวที่ 5: /);
    if (re) assert.match(r.error.message, re);
    assert.doesNotMatch(r.error.message, /99\d{3,}|xx/);
  };
  bad({ type: 'XX' }, /ประเภท/);
  bad({ date: '2026-02-30' }, /วันที่/);
  bad({ date: '05/10/2026' }, /วันที่/);
  bad({ date: 20261005 }, /วันที่/);
  bad({ time: '25:00' }, /เวลา/);
  bad({ ep: 'a b' }, /AN|VN/);
  bad({ ep: '' });
  bad({ hn: 'x'.repeat(21) }, /HN/);
  bad({ order: '' }, /CT/);
  bad({ right: ' ' }, /สิทธิ/);
  bad({ order: 'x'.repeat(201) });
  bad({ qty: -1 }, /จำนวน/);
  bad({ qty: '1' }, /จำนวน/);
  bad({ price: Infinity }, /ราคา/);
  bad({ billed: NaN }, /เรียกเก็บ/);
  bad({ cost: 'abc' }, /ต้นทุน/);
  bad({ comp: 'รอ STM' }, /ชดเชย/);
  bad({ total: null }, /ค่าใช้จ่ายรวม/);
  assert.match(call(f, G, token, 'ct.import.preview', file([row({ n: 0 })])).error.message, /^แถวที่ 1: /);
  bad({ main_right: 5 });
  const e0 = call(f, G, token, 'ct.import.commit', file([]));
  assert.equal(e0.error.code, 'INVALID_INPUT'); assert.equal(e0.error.message, 'ไม่พบแถวข้อมูลที่นำเข้าได้');
  const e1 = call(f, G, token, 'ct.import.preview', { fileName: 'a.xlsx', sheet: 'S' });
  assert.equal(e1.error.code, 'INVALID_INPUT');
  const max = ev('CONFIG.CT_MAX_ROWS');
  const many = Array.from({ length: max + 1 }, (_, i) => row({ n: i + 2 }));
  const e2 = call(f, G, token, 'ct.import.commit', file(many));
  assert.equal(e2.error.code, 'INVALID_INPUT'); assert.match(e2.error.message, /มากกว่า 20,000 แถว/);
  assert.equal(call(f, G, token, 'ct.import.preview', { ...file([row()]), fileName: 'x'.repeat(201) }).ok, false);
  assert.equal(call(f, G, token, 'ct.import.preview', { ...file([row()]), sheet: 5 }).ok, false);
  assert.equal(f.sheets.ct.ORDERS.length, 0);
  assert.equal(f.sheets.ct.IMPORTS.length, 0);
  assert.equal(f.sheets.core.AUDIT.filter((a) => a.action === 'ct.import').length, 0);
});

const ordersOf = (f) => f.sheets.ct.ORDERS.map((r) => r.type + ' ' + r.ct_date + ' ' + r.ep_key);

test('replace: the same file twice keeps the same rows and totals', () => {
  const { f, token } = setup();
  const rows = [row({ n: 2 }), row({ n: 3, ep: '990000002', hn: '99002', date: '2026-10-09' }), row({ n: 4, type: 'OP', ep: '690105103000', date: '2026-10-07' })];
  assert.equal(call(f, G, token, 'ct.import.commit', file(rows)).ok, true);
  const first = JSON.stringify(f.sheets.ct.ORDERS.map((r) => ({ ...r, import_id: '' })));
  const second = call(f, G, token, 'ct.import.commit', file(rows));
  assert.equal(second.ok, true);
  assert.equal(f.sheets.ct.ORDERS.length, 3);
  assert.equal(JSON.stringify(f.sheets.ct.ORDERS.map((r) => ({ ...r, import_id: '' }))), first);
  assert.equal(second.data.byType.IP.replaced, 2);
  assert.equal(second.data.byType.OP.replaced, 1);
});

test('replace: an IP-only file does not touch OP rows', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [ctOrder({ type: 'OP', ep_key: '690105103000', ct_date: '2026-10-07' }), ctOrder({ ct_date: '2026-10-06' })] });
  const r = call(f, G, token, 'ct.import.commit', file([row({ date: '2026-10-05' }), row({ n: 3, date: '2026-10-10' })]));
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.data.byType), ['IP']);
  assert.deepEqual(ordersOf(f), ['OP 2026-10-07 690105103000', 'IP 2026-10-05 990000001', 'IP 2026-10-10 990000001']);
});

test('replace: a new full-month file drops rows missing from it in that range only', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [
    ctOrder({ ct_date: '2026-10-31', ep_key: '990000003' }),
    ctOrder({ ct_date: '2026-11-01', ep_key: '990000001' }),
    ctOrder({ ct_date: '2026-11-15', ep_key: '990000002' }),
    ctOrder({ ct_date: '2026-11-30', ep_key: '990000002' }),
  ] });
  const r = call(f, G, token, 'ct.import.commit', file([row({ date: '2026-11-01' }), row({ n: 3, date: '2026-11-30', ep: '990000002' })]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.byType.IP, { n: 2, min: '2026-11-01', max: '2026-11-30', replaced: 3 });
  assert.deepEqual(ordersOf(f), ['IP 2026-10-31 990000003', 'IP 2026-11-01 990000001', 'IP 2026-11-30 990000002']);
});

test('replace: an admission with CTs across months keeps the earlier month row', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [ctOrder({ ct_date: '2026-10-28', ep_key: '990000001' }), ctOrder({ ct_date: '2026-11-03', ep_key: '990000001' })] });
  const r = call(f, G, token, 'ct.import.commit', file([row({ date: '2026-11-03' }), row({ n: 3, date: '2026-11-20', ep: '990000002' })]));
  assert.equal(r.ok, true);
  assert.deepEqual(ordersOf(f), ['IP 2026-10-28 990000001', 'IP 2026-11-03 990000001', 'IP 2026-11-20 990000002']);
});

test('preview reports replaced counts and ranges per type and writes nothing', () => {
  const { f, token } = setup();
  seedCt(f, { orders: [ctOrder({ ct_date: '2026-10-06' }), ctOrder({ ct_date: '2026-10-07' }), ctOrder({ type: 'OP', ep_key: '690105103000', ct_date: '2026-10-07' })] });
  const before = JSON.stringify(f.sheets.ct);
  const auditBefore = f.sheets.core.AUDIT.length;
  const r = call(f, G, token, 'ct.import.preview', file([row({ date: '2026-10-05' }), row({ n: 3, date: '2026-10-31' }), row({ n: 4, type: 'OP', ep: '690105103000', date: '2026-10-08' })]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.byType, {
    IP: { n: 2, min: '2026-10-05', max: '2026-10-31', replaced: 2 },
    OP: { n: 1, min: '2026-10-08', max: '2026-10-08', replaced: 0 },
  });
  assert.deepEqual(r.data.legacy, { n: 0 });
  assert.equal(JSON.stringify(f.sheets.ct), before);
  assert.equal(f.sheets.core.AUDIT.length, auditBefore);
  assert.equal(ev('ctVersion_')(f.svc), '0');
});

test('LEGACY: one row per ep from the first numeric comp; blank / missing comp skipped; re-import overwrites', () => {
  const { f, token } = setup();
  seedCt(f, { legacy: [{ ep_key: '990000003', comp: '1', total: '2', import_id: 'old' }] });
  const mk = (comp) => [
    row({ n: 2, ep: '990000001', comp, total: 20000 }),
    row({ n: 3, ep: '990000001', comp, total: 20000, date: '2026-10-06' }),
    row({ n: 4, ep: '990000002', hn: '99002', comp: '', total: '' }),
  ];
  const r = call(f, G, token, 'ct.import.commit', file(mk(9000)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.legacy, { n: 1 });
  const L = f.sheets.ct.LEGACY;
  assert.deepEqual(L.map((x) => [x.ep_key, x.comp, x.total]), [['990000003', '1', '2'], ['990000001', '9000', '20000']]);
  call(f, G, token, 'ct.import.commit', file(mk(9500)));
  assert.deepEqual(f.sheets.ct.LEGACY.map((x) => [x.ep_key, x.comp]), [['990000003', '1'], ['990000001', '9500']]);
  // a file without the comp key leaves LEGACY alone
  call(f, G, token, 'ct.import.commit', file([row({ ep: '990000002', hn: '99002' })]));
  assert.equal(f.sheets.ct.LEGACY.length, 2);
  // first numeric comp wins: row 1 blank, row 2 numeric
  call(f, G, token, 'ct.import.commit', file([row({ n: 2, ep: '990000002', comp: '', total: '' }), row({ n: 3, ep: '990000002', comp: 7, total: 8 })]));
  assert.deepEqual(f.sheets.ct.LEGACY.find((x) => x.ep_key === '990000002').comp, '7');
});

test('RIGHTS filled from (right, main_right, billing): new names added, existing kept, conflicting pairs and unknown values not added', () => {
  const { f, token } = setup();
  seedCt(f, { rights: [{ right_name: 'สิทธิ ก', main_right: 'จ่ายตรง', billing: 'เรียกเก็บได้' }] });
  const MR = ev('CT_MAIN_RIGHTS'); const BL = ev('CT_BILLINGS');
  const rows = [
    row({ n: 2, right: 'สิทธิ ก', main_right: MR[0], billing: BL[0] }),
    row({ n: 3, right: 'สิทธิ  ข', main_right: MR[1], billing: BL[1] }),
    row({ n: 4, right: 'สิทธิ ข', main_right: MR[2], billing: BL[1] }),
    row({ n: 5, right: 'สิทธิ ค', main_right: 'อื่นๆ', billing: BL[2] }),
    row({ n: 6, right: 'สิทธิ ค', main_right: 'อื่นๆ', billing: BL[2] }),
    row({ n: 7, right: ' สิทธิ  ง ', main_right: ' ' + MR[3] + '  ', billing: BL[2] + ' ' }),
    row({ n: 8, right: 'สิทธิ จ', main_right: '', billing: '' }),
  ];
  const r = call(f, G, token, 'ct.import.commit', file(rows));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.rights.conflicts, ['สิทธิ ข']);
  assert.deepEqual(r.data.rights.unknown.map((u) => [u.right_name, u.n]), [['สิทธิ ข', 2], ['สิทธิ ค', 2], ['สิทธิ จ', 1]]);
  assert.equal(r.data.rights.add, 1);
  const R = f.sheets.ct.RIGHTS;
  assert.deepEqual(R.map((x) => [x.right_name, x.main_right, x.billing]), [['สิทธิ ก', 'จ่ายตรง', 'เรียกเก็บได้'], ['สิทธิ ง', MR[3], BL[2]]]);
  assert.equal(R[1].updated_by, 'claim1');
  assert.ok(R[1].updated_at);
});

test('COSTS filled per order only when every row has the same numeric cost and the order has no COSTS row yet', () => {
  const { f, token } = setup();
  seedCt(f, { costs: [{ ct_order: 'CT Hand', cost: '500', from_date: '2026-01-01' }] });
  const rows = [
    row({ n: 2, order: 'CT Brain', cost: 1980 }), row({ n: 3, order: 'CT  Brain ', cost: 1980 }),
    row({ n: 4, order: 'CT Chest', cost: 3240 }), row({ n: 5, order: 'CT Chest', cost: 3300 }),
    row({ n: 6, order: 'CT Knee', cost: '' }),
    row({ n: 7, order: 'CT Hand', cost: 999 }),
    row({ n: 8, order: 'CT Mix', cost: 100 }), row({ n: 9, order: 'CT Mix', cost: '' }),
  ];
  const r = call(f, G, token, 'ct.import.commit', file(rows));
  assert.equal(r.ok, true);
  assert.deepEqual(f.sheets.ct.COSTS.map((c) => [c.ct_order, c.cost, c.from_date]), [['CT Hand', '500', '2026-01-01'], ['CT Brain', '1980', '']]);
  assert.equal(f.sheets.ct.COSTS[1].updated_by, 'claim1');
  assert.equal(r.data.costs.add, 1);
  assert.deepEqual(r.data.costs.conflicts, ['CT Chest']);
  assert.deepEqual(r.data.costs.missing.map((m) => [m.ct_order, m.n]), [['CT Chest', 2], ['CT Knee', 1], ['CT Mix', 2]]);
  // a file without the cost key adds nothing but still reports what is missing
  const p = call(f, G, token, 'ct.import.preview', file([row({ order: 'CT Skull' })]));
  assert.equal(p.data.costs.add, 0);
  assert.deepEqual(p.data.costs.missing, [{ ct_order: 'CT Skull', n: 1 }]);
});

test('commit writes IMPORTS + AUDIT with counts and dates only, bumps CT_VER, then syncs', () => {
  const { f, token } = setup();
  const MR = ev('CT_MAIN_RIGHTS'); const BL = ev('CT_BILLINGS');
  const rows = [
    row({ n: 2, date: '2026-10-01', main_right: MR[0], billing: BL[0], cost: 1980, comp: 9000, total: 20000 }),
    row({ n: 3, date: '2026-10-31', ep: '990000002', hn: '99002', main_right: MR[0], billing: BL[0], cost: 1980, comp: '', total: '' }),
    row({ n: 4, type: 'OP', ep: '690105103000', hn: '99003', date: '2026-11-02', main_right: MR[0], billing: BL[0], cost: 1980, comp: '', total: '' }),
  ];
  const r = call(f, G, token, 'ct.import.commit', file(rows));
  assert.equal(r.ok, true);
  assert.ok(r.data.importId);
  assert.equal(r.data.sync.ok, true);
  assert.equal(ev('ctVersion_')(f.svc), '2');
  const im = f.sheets.ct.IMPORTS;
  assert.equal(im.length, 1);
  assert.equal(im[0].import_id, r.data.importId);
  assert.equal(im[0].kind, 'LEGACY');
  assert.equal(im[0].username, 'claim1');
  assert.equal(im[0].row_count, '3');
  assert.equal(im[0].file_names, 'a.xlsx');
  assert.match(im[0].range, /IP 2026-10-01\.\.2026-10-31/);
  assert.match(im[0].range, /OP 2026-11-02\.\.2026-11-02/);
  assert.ok(f.sheets.ct.ORDERS.every((o) => o.import_id === r.data.importId));
  const a = f.sheets.core.AUDIT.filter((x) => x.action === 'ct.import');
  assert.equal(a.length, 1);
  assert.equal(a[0].module, 'ct'); assert.equal(a[0].target, 'a.xlsx');
  assert.deepEqual(JSON.parse(a[0].detail), { rows: 3, range: im[0].range, legacy: 1, rightsAdded: 1, costsAdded: 1 });
  assertNoPii(a); assertNoPii(im); noIds(a); noIds(im);
  // stored values: norm'd names, numbers as text, ep/hn as sent
  const o = f.sheets.ct.ORDERS[0];
  assert.equal(o.qty, '1'); assert.equal(o.price, '3100'); assert.equal(o.ep_key, '990000001'); assert.equal(o.hn, '99001');
  // a raw HOSxP file (no comp key) is kind HOSXP
  call(f, G, token, 'ct.import.commit', file([row()]));
  assert.equal(f.sheets.ct.IMPORTS[1].kind, 'HOSXP');
  assert.equal(ev('ctVersion_')(f.svc), '4');
});

test('commit still succeeds when the sync fails (busy flag set) and reports sync.ok false', () => {
  const { f, token } = setup();
  f.svc.cache.put('ct:sync:busy', '1', 360);
  const r = call(f, G, token, 'ct.import.commit', file([row()]));
  assert.equal(r.ok, true);
  assert.equal(r.data.sync.ok, false);
  assert.ok(r.data.sync.message);
  assert.equal(f.sheets.ct.ORDERS.length, 1);
  noIds(f.sheets.ct.IMPORTS);
});

test('VIEWER and EXECUTIVE get FORBIDDEN', () => {
  for (const role of ['VIEWER', 'EXECUTIVE']) {
    const { f, token } = setup(role);
    for (const a of ['ct.import.preview', 'ct.import.commit']) {
      const r = call(f, G, token, a, file([row()]));
      assert.equal(r.ok, false); assert.equal(r.error.code, 'FORBIDDEN');
    }
    assert.equal(f.sheets.ct.ORDERS.length, 0);
  }
});

test('not installed: both actions answer INTERNAL with the setup message', () => {
  const { f, token } = setup('CLAIM_STAFF', { props: { CT_SPREADSHEET_ID: '' } });
  for (const a of ['ct.import.preview', 'ct.import.commit']) {
    const r = call(f, G, token, a, file([row()]));
    assert.equal(r.error.code, 'INTERNAL'); assert.match(r.error.message, /รัน setup/);
  }
});
