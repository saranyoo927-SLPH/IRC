import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { ctFake, seedCt, ctOrder } from '../helpers/ct.js';
import { loginAs, call } from '../helpers/dmis.js';
import { assertNoPii } from '../helpers/ar.js';
const { ctx: G, ev } = loadGas();

const RIGHTS = [
  { right_name: 'สิทธิ ก', main_right: 'UC ในCUP', billing: 'เรียกเก็บได้' },
  { right_name: 'สิทธิ ข', main_right: 'จ่ายตรง', billing: 'เรียกเก็บได้' },
  { right_name: 'สิทธิ ค', main_right: 'ชำระเงินเอง', billing: 'เรียกเก็บได้' },
];
const COSTS = [{ ct_order: 'CT Brain', cost: '1000', from_date: '' }, { ct_order: 'CT Chest', cost: '800', from_date: '' }];

// 4 episodes: IP 990000001 (2 CT Brain rows, paid), IP 990000002 (waiting, zero price), OP 690105103000 (self pay, Chest), IP 990000004 (FY 2570, no cost row).
const orders = () => [
  ctOrder({ ep_key: '990000001', ct_date: '2026-10-05', ct_time: '10:00' }),
  ctOrder({ ep_key: '990000001', ct_date: '2026-10-06', ct_time: '09:00' }),
  ctOrder({ ep_key: '990000002', hn: '99002', ct_date: '2026-11-02', price: '0', billed: '0', right_name: 'สิทธิ ข' }),
  ctOrder({ type: 'OP', ep_key: '690105103000', hn: '99003', ct_date: '2026-01-05', ct_order: 'CT Chest', right_name: 'สิทธิ ค', price: '2000', billed: '2000' }),
  ctOrder({ ep_key: '990000004', hn: '99004', ct_date: '2026-05-05', ct_order: 'CT Knee', right_name: 'สิทธิ ก' }),
];
const eps = () => [{ ep_key: '990000001', type: 'IP', ar_reg: 'IPD', ar_found: 'Y', has_rep: 'Y', comp: '5000', total: '6000', match: 'an' }];

function setup(role = 'VIEWER', seed = {}) {
  const f = ctFake();
  seedCt(f, { orders: orders(), rights: RIGHTS, costs: COSTS, episodes: eps(), ...seed });
  return { f, token: loginAs(f, G, role) };
}
const sum = (f, token, p = {}) => call(f, G, token, 'ct.summary', { fy: 'all', ...p });

test('PUBLIC cannot call ct.summary (AUTH_REQUIRED or FORBIDDEN); VIEWER can', () => {
  const { f, token } = setup();
  const r = call(f, G, undefined, 'ct.summary', { fy: 'all' });
  assert.equal(r.ok, false);
  assert.ok(['AUTH_REQUIRED', 'FORBIDDEN'].includes(r.error.code), r.error.code);
  assert.equal(sum(f, token).ok, true);
  assert.equal(call(f, G, token, 'ct.items', { fy: 'all' }).error.code, 'FORBIDDEN');
});

test('summary filters fy / month / type / main_right and counts money once per admission', () => {
  const { f, token } = setup();
  const all = sum(f, token).data;
  assert.equal(all.kpi.ep_n, 4);
  assert.equal(all.kpi.ct_n, 5);
  assert.equal(all.kpi.comp, 5000); // once for the admission, not per CT row
  assert.equal(all.kpi.comp_n, 1);
  assert.equal(sum(f, token, { fy: 2570 }).data.kpi.ep_n, 2);
  assert.equal(sum(f, token, { fy: 2569 }).data.kpi.ep_n, 2);
  assert.equal(sum(f, token, { fy: 2570, month: '2026-10' }).data.kpi.ct_n, 2);
  assert.equal(sum(f, token, { fy: 2569, month: '2026-10' }).data.kpi.ct_n, 0);
  assert.equal(sum(f, token, { type: 'OP' }).data.kpi.ep_n, 1);
  assert.equal(sum(f, token, { main_right: 'จ่ายตรง' }).data.kpi.ep_n, 1);
  assert.equal(sum(f, token, { type: 'XX' }).error.code, 'INVALID_INPUT');
  assert.equal(sum(f, token, { month: '2026-13' }).error.code, 'INVALID_INPUT');
  assert.equal(sum(f, token, { fy: 'abc' }).error.code, 'INVALID_INPUT');
});

test('unknown main_right -> INVALID_INPUT on summary and items; ไม่ระบุ selects the unmapped episodes', () => {
  const { f, token } = setup('AUDITOR', { orders: [...orders(), ctOrder({ ep_key: '990000005', hn: '99005', right_name: 'สิทธิ ไม่มี' })] });
  assert.equal(sum(f, token, { main_right: 'x'.repeat(300) }).error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, token, 'ct.items', { fy: 'all', main_right: 'อื่นๆ' }).error.code, 'INVALID_INPUT');
  assert.equal(sum(f, token, { main_right: 'ไม่ระบุ' }).data.kpi.ep_n, 1);
  assert.deepEqual(call(f, G, token, 'ct.items', { fy: 'all', main_right: 'ไม่ระบุ' }).data.rows.map((r) => r.ep), ['990000005']);
  assert.equal(sum(f, token, { main_right: 'UC  ในCUP' }).data.kpi.ep_n, 2);
});

test('summary fy all; filters list FYs desc, months and main rights present in data', () => {
  const { f, token } = setup();
  const d = sum(f, token).data;
  assert.equal(d.fy, 'all');
  assert.deepEqual(d.filters.fys, [2570, 2569]);
  assert.deepEqual(d.filters.months, ['2026-01', '2026-05', '2026-10', '2026-11']);
  assert.deepEqual(d.filters.main_rights, ['UC ในCUP', 'จ่ายตรง', 'ชำระเงินเอง']);
  const one = sum(f, token, { fy: 2569 }).data;
  assert.deepEqual(one.filters.months, ['2026-01', '2026-05']);
  assert.deepEqual(one.filters.fys, [2570, 2569]);
});

test('summary last_sync_at blank and ar_changed false before any sync', () => {
  const { f, token } = setup('VIEWER', { sync: [] });
  const d = sum(f, token).data;
  assert.equal(d.last_sync_at, '');
  assert.equal(d.ar_changed, false);
});

test('ar_changed true once an AR register version moves past the value in SYNC', () => {
  const { f, token } = setup('VIEWER', { sync: [{ key: 'last_sync_at', value: '2026-12-01T04:00:00+07:00' }, { key: 'AR_IPD_VER', value: '3' }] });
  f.svc.props.set('AR_IPD_VER', '3');
  const a = sum(f, token).data;
  assert.equal(a.ar_changed, false);
  assert.equal(a.last_sync_at, '2026-12-01T04:00:00+07:00');
  f.svc.props.set('AR_IPD_VER', '4'); // no CT_VER bump: the flag is computed outside the cache
  assert.equal(sum(f, token).data.ar_changed, true);
  // A register the sync never read is ignored.
  f.svc.props.set('AR_IPD_VER', '3'); f.svc.props.set('AR_OPD_UC_VER', '9');
  assert.equal(sum(f, token).data.ar_changed, false);
});

test('summary is cached per CT_VER: a second call reads the cache; a bump recomputes', () => {
  const { f, token } = setup();
  assert.equal(sum(f, token).data.kpi.ep_n, 4);
  f.sheets.ct.ORDERS.length = 0;
  assert.equal(sum(f, token).data.kpi.ep_n, 4); // cached
  f.svc.props.set('CT_VER', '7');
  assert.equal(sum(f, token).data.kpi.ep_n, 0);
});

test('items: EXECUTIVE sees masked HN and AN/VN; AUDITOR sees them in full', () => {
  const a = setup('EXECUTIVE');
  const m = call(a.f, G, a.token, 'ct.items', { fy: 'all' }).data.rows.find((r) => r.type === 'IP' && r.first_date === '2026-10-05');
  assert.notEqual(m.hn, '99001'); assert.notEqual(m.ep, '990000001');
  assert.match(m.hn, /\*/); assert.match(m.ep, /\*/);
  const b = setup('AUDITOR');
  const u = call(b.f, G, b.token, 'ct.items', { fy: 'all' }).data.rows.find((r) => r.first_date === '2026-10-05');
  assert.equal(u.hn, '99001'); assert.equal(u.ep, '990000001');
  assert.equal(call(a.f, G, a.token, 'ct.items', { fy: 'all' }).data.rows.some((r) => JSON.stringify(r).includes('990000001')), false);
});

test('items: status, below_cost, zero_price, no_cost filters; q matches AN/VN or HN (leading zeros ignored)', () => {
  const { f, token } = setup('AUDITOR');
  const it = (p) => call(f, G, token, 'ct.items', { fy: 'all', ...p });
  assert.deepEqual(it({ status: 'AR_PAID' }).data.rows.map((r) => r.ep), ['990000001']);
  assert.equal(it({ status: 'NOPE' }).error.code, 'INVALID_INPUT');
  assert.equal(it({ status: 'WAITING ' }).error.code, 'INVALID_INPUT');
  assert.equal(it({ status: 'waiting' }).error.code, 'INVALID_INPUT');
  assert.deepEqual(it({ zero_price: true }).data.rows.map((r) => r.ep), ['990000002']);
  assert.deepEqual(it({ no_cost: true }).data.rows.map((r) => r.ep), ['990000004']);
  assert.equal(it({ below_cost: true }).data.total, 0); // comp 5000 >= cost 2000
  f.sheets.ct.COSTS[0].cost = '9000'; f.svc.props.set('CT_VER', '2');
  assert.deepEqual(it({ below_cost: true }).data.rows.map((r) => r.ep), ['990000001']);
  assert.deepEqual(it({ q: '990000002' }).data.rows.map((r) => r.ep), ['990000002']);
  assert.deepEqual(it({ q: '0099002' }).data.rows.map((r) => r.ep), ['990000002']);
  assert.deepEqual(it({ q: '690105103000' }).data.rows.map((r) => r.ep), ['690105103000']);
  assert.equal(it({ q: '12' }).data.total, 0);
  // newest first
  assert.deepEqual(it({}).data.rows.map((r) => r.first_date), ['2026-11-02', '2026-10-05', '2026-05-05', '2026-01-05']);
});

test('items: 100 per page, page 2 holds the rest; all:true returns every row', () => {
  const many = Array.from({ length: 130 }, (_, i) => ctOrder({ ep_key: String(990001000 + i), hn: '99' + (100 + i), ct_date: '2026-10-05' }));
  const { f, token } = setup('AUDITOR', { orders: many });
  const p1 = call(f, G, token, 'ct.items', { fy: 'all', page: 1 }).data;
  assert.deepEqual([p1.total, p1.page, p1.pageSize, p1.rows.length], [130, 1, 100, 100]);
  const p2 = call(f, G, token, 'ct.items', { fy: 'all', page: 2 }).data;
  assert.equal(p2.rows.length, 30);
  assert.equal(call(f, G, token, 'ct.items', { fy: 'all', all: true }).data.rows.length, 130);
  assert.equal(call(f, G, token, 'ct.items', { fy: 'all', page: 0 }).error.code, 'INVALID_INPUT');
});

const save = (f, token, p) => call(f, G, token, 'ct.settings.save', p);
const R = (right_name, main_right = 'UC ในCUP', billing = 'เรียกเก็บได้') => ({ right_name, main_right, billing });

test('settings save: validates lists, rejects duplicates after whitespace normalisation, writes AUDIT per changed row without patient data, bumps CT_VER', () => {
  const { f, token } = setup('ADMIN');
  const costs = [{ ct_order: 'CT Brain', cost: 1000, from_date: '' }];
  const bad = (p) => assert.equal(save(f, token, p).error.code, 'INVALID_INPUT', JSON.stringify(p));
  bad({ rights: [R('สิทธิ ก'), R('สิทธิ  ก ')], costs });
  bad({ rights: [R('สิทธิ ก', 'อื่นๆ')], costs });
  bad({ rights: [R('สิทธิ ก', 'UC ในCUP', 'x')], costs });
  bad({ rights: [R('สิทธิ ก', '')], costs });
  bad({ rights: [R('')], costs });
  bad({ rights: [R('x'.repeat(201))], costs });
  bad({ rights: [], costs: [{ ct_order: 'CT Brain', cost: '', from_date: '' }, { ct_order: 'CT Brain', cost: '', from_date: '' }] });
  bad({ rights: [], costs: [{ ct_order: 'CT Brain', cost: 1, from_date: '' }, { ct_order: 'CT  Brain', cost: 2, from_date: '' }] });
  bad({ rights: [], costs: [{ ct_order: 'CT Brain', cost: '', from_date: '' }] });
  bad({ rights: [], costs: [{ ct_order: 'CT Brain', cost: 'abc', from_date: '' }] });
  bad({ rights: [], costs: [{ ct_order: 'CT Brain', cost: -1, from_date: '' }] });
  bad({ rights: [], costs: [{ ct_order: 'CT Brain', cost: 1, from_date: '2026-02-30' }] });
  bad({ rights: 'x', costs });
  assert.equal(f.sheets.ct.RIGHTS.length, 3);

  const before = f.svc.props.get('CT_VER');
  const auditBefore = f.sheets.core.AUDIT.length;
  const r = save(f, token, {
    rights: [R('สิทธิ ก', 'UC นอกCUP'), R('สิทธิ ข', 'จ่ายตรง'), R('สิทธิ ใหม่', 'พรบ.')],
    costs: [{ ct_order: 'CT Brain', cost: 1200, from_date: '' }, { ct_order: 'CT Chest', cost: '800', from_date: '' }, { ct_order: 'CT Knee', cost: 500, from_date: '2026-04-01' }],
  });
  assert.deepEqual(r.data, { rights: 3, costs: 3 });
  assert.notEqual(f.svc.props.get('CT_VER'), before);
  const rows = f.sheets.ct.RIGHTS;
  assert.equal(rows.length, 3);
  assert.equal(rows.find((x) => x.right_name === 'สิทธิ ข').updated_at, ''); // unchanged row keeps its stamp
  assert.notEqual(rows.find((x) => x.right_name === 'สิทธิ ก').updated_at, '');
  const audit = f.sheets.core.AUDIT.slice(auditBefore);
  assert.deepEqual(audit.map((a) => [a.action, a.target]).sort(), [['ct.cost', 'CT Brain'], ['ct.cost', 'CT Knee'], ['ct.right', 'สิทธิ ก'], ['ct.right', 'สิทธิ ค'], ['ct.right', 'สิทธิ ใหม่']].sort());
  assert.deepEqual(JSON.parse(audit.find((a) => a.target === 'CT Brain').detail).cost, [1000, 1200]);
  assert.deepEqual(JSON.parse(audit.find((a) => a.target === 'สิทธิ ก').detail).main_right, ['UC ในCUP', 'UC นอกCUP']);
  assert.ok(audit.find((a) => a.target === 'สิทธิ ค')); // removed row
  const json = JSON.stringify(audit);
  ['99001', '99002', '990000001', '690105103000'].forEach((s) => assert.ok(!json.includes(s), s));
  assertNoPii(audit);
});

test('settings get lists missing rights / costs with item counts and right_mixed_n', () => {
  const { f, token } = setup('ADMIN', { rights: [], costs: [] });
  f.sheets.ct.RIGHTS.length = 0; f.sheets.ct.COSTS.length = 0;
  seedCt(f, { rights: [RIGHTS[0]], costs: [COSTS[0]], orders: [ctOrder({ ep_key: '990000001', right_name: 'สิทธิ  ง', ct_date: '2026-10-07' })] });
  const d = call(f, G, token, 'ct.settings.get', {}).data;
  assert.deepEqual(d.rights, [RIGHTS[0]]);
  assert.deepEqual(d.costs, [{ ct_order: 'CT Brain', cost: 1000, from_date: '' }]);
  assert.deepEqual(d.missing_rights, [{ right_name: 'สิทธิ ข', n: 1 }, { right_name: 'สิทธิ ค', n: 1 }, { right_name: 'สิทธิ ง', n: 1 }]);
  assert.deepEqual(d.missing_costs, [{ ct_order: 'CT Chest', n: 1 }, { ct_order: 'CT Knee', n: 1 }]);
  assert.ok(d.right_mixed_n >= 1);
  assert.deepEqual(Array.from(d.main_rights), Array.from(ev('CT_MAIN_RIGHTS')));
  assert.deepEqual(Array.from(d.billings), Array.from(ev('CT_BILLINGS')));
});

test('non-admin gets FORBIDDEN on ct.settings.*', () => {
  ['CLAIM_STAFF', 'AUDITOR'].forEach((role) => {
    const { f, token } = setup(role);
    assert.equal(call(f, G, token, 'ct.settings.get', {}).error.code, 'FORBIDDEN');
    assert.equal(call(f, G, token, 'ct.settings.save', { rights: [], costs: [] }).error.code, 'FORBIDDEN');
  });
});

// Only the CT provider runs: the other cards need upstream data this fake does not have.
function onlyCt(fn) {
  const orig = G.homeProviders_;
  G.homeProviders_ = () => ({ CT: G.ctHomeCard_ });
  try { fn(); } finally { G.homeProviders_ = orig; }
}

test('home card: not installed -> nodata (home still cached); no episodes -> nodata; else CT count + waiting count, no money', () => {
  const bare = ctFake({ props: { CT_SPREADSHEET_ID: '' } });
  assert.equal(G.ctInstalled_(bare.svc), false);
  assert.deepEqual(JSON.parse(JSON.stringify(G.ctHomeCard_(bare.svc, 2569))), { state: 'nodata' });
  const tok = loginAs(bare, G, 'VIEWER');
  onlyCt(() => {
    const h = call(bare, G, tok, 'home.summary', { fy: 2569 });
    assert.equal(h.data.cards.CT.state, 'nodata');
    assert.ok([...bare.cacheMap.keys()].some((k) => k.startsWith('home:2569:')), 'home result is cached');
  });

  const { f, token } = setup();
  assert.deepEqual(JSON.parse(JSON.stringify(G.ctHomeCard_(f.svc, 2575))), { state: 'nodata' });
  let c;
  onlyCt(() => { c = call(f, G, token, 'home.summary', { fy: 2570 }).data.cards.CT; });
  assert.equal(c.state, 'ok');
  assert.equal(c.badge, null);
  assert.deepEqual(c.metrics.map((m) => m.label), ['รายการ CT', 'ยังรอเงิน']);
  assert.deepEqual(c.metrics.map((m) => m.value), [3, 1]);
  const json = JSON.stringify(c);
  ['5000', '6000', '1000'].forEach((s) => assert.ok(!json.includes(s), s));
});

test('home cache key changes when CT_VER changes', () => {
  const { f, token } = setup();
  onlyCt(() => {
    const home = () => call(f, G, token, 'home.summary', { fy: 2570 }).data.cards.CT;
    const a = home().metrics[0].value;
    f.sheets.ct.ORDERS.length = 0;
    assert.equal(home().metrics[0].value, a); // cached
    f.svc.props.set('CT_VER', '5');
    assert.equal(home().state, 'nodata');
  });
});

test('items: status WAITING returns exactly WAIT_REP + AMBIGUOUS + NOT_FOUND; the summary accepts it without a new cache key', () => {
  const { f, token } = setup('AUDITOR');
  const it = (p) => call(f, G, token, 'ct.items', { fy: 'all', ...p });
  // 990000002 has no episode row -> NOT_FOUND (waiting); 990000001 AR_PAID; OP is SELF_PAY; 990000004 has no AR match either.
  const all = it({}).data.rows;
  const waiting = it({ status: 'WAITING' }).data.rows;
  assert.ok(waiting.length > 0);
  assert.deepEqual(waiting.map((r) => r.ep).sort(), all.filter((r) => ['WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND'].includes(r.status)).map((r) => r.ep).sort());
  assert.ok(waiting.every((r) => ['WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND'].includes(r.status)));
  assert.ok(!waiting.some((r) => r.status === 'AR_PAID' || r.status === 'SELF_PAY'));
  assert.equal(sum(f, token, { status: 'WAITING' }).ok, true);
});

test('settings save names the table and row (or the CT / right) in each failure, never an ID', () => {
  const { f, token } = setup('ADMIN');
  const costs = [{ ct_order: 'CT Brain', cost: 1000, from_date: '' }];
  const msg = (p, code = 'INVALID_INPUT') => {
    const r = save(f, token, p);
    assert.equal(r.error.code, code);
    assertNoPii(r.error.message);
    return r.error.message;
  };
  assert.match(msg({ rights: [R('สิทธิ ก'), R('สิทธิ  ก ')], costs }), /ชื่อสิทธิซ้ำ.*สิทธิ ก/);
  assert.match(msg({ rights: [R('สิทธิ ก'), R('')], costs }), /ชื่อสิทธิว่าง.*แถวที่ 2/);
  assert.match(msg({ rights: [R('สิทธิ ก'), R('x'.repeat(201))], costs }), /ชื่อสิทธิ.*แถวที่ 2/);
  assert.match(msg({ rights: [R('สิทธิ ก'), R('สิทธิ ข', 'อื่นๆ')], costs }), /สิทธิหลัก.*แถวที่ 2/);
  assert.match(msg({ rights: [R('สิทธิ ก', 'UC ในCUP', 'x')], costs }), /การเรียกเก็บ.*แถวที่ 1/);
  assert.match(msg({ rights: [], costs: [costs[0], { ct_order: 'CT Chest', cost: 'abc', from_date: '' }] }), /ต้นทุนแถวที่ 2 ไม่ถูกต้อง/);
  assert.match(msg({ rights: [], costs: [costs[0], { ct_order: 'CT Chest', cost: -1, from_date: '' }] }), /ต้นทุนแถวที่ 2 ไม่ถูกต้อง/);
  assert.match(msg({ rights: [], costs: [{ ct_order: ' ', cost: 1, from_date: '' }] }), /ชนิด CT ว่าง.*แถวที่ 1/);
  assert.match(msg({ rights: [], costs: [costs[0], { ct_order: 'CT Chest', cost: 1, from_date: '2026-02-30' }] }), /วันที่แถวที่ 2 ไม่ถูกต้อง/);
  assert.match(msg({ rights: [], costs: [{ ct_order: 'CT Brain', cost: 1, from_date: '2026-10-01' }, { ct_order: 'CT  Brain', cost: 2, from_date: '2026-10-01' }] }), /ชนิด CT ซ้ำ: CT Brain \(ใช้ตั้งแต่ 2026-10-01\)/);
  assert.match(msg({ rights: 'x', costs }), /ข้อมูลที่ส่งมาไม่ถูกต้อง/);
});
