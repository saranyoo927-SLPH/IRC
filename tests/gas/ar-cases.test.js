import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr, assertNoPii } from '../helpers/ar.js';

const { ctx: G } = loadGas();
const MAPPING = [
  { right_name: 'UC ใน จังหวัด', group: 'UC', ar_account: '1102', rev_account: '4101' },
  { right_name: 'ประกันสังคม', group: 'SSS', ar_account: '1103', rev_account: '4102' },
];
const CASES = [
  { case_key: '990000101', case_id: 'c1', an: '990000101', hn: '990100201', name: 'สมชาย ทดสอบ', disch_date: '2026-11-01', right_name: 'UC ใน จังหวัด', kind: 'MAIN', setup_amount: '10000', adj_amount: '-500', comp: '9000', refs: 'R1' },
  { case_key: '990000102', case_id: 'c2', an: '990000102', hn: '990100202', name: 'สมหญิง ตัวอย่าง', disch_date: '2026-11-20', right_name: 'ประกันสังคม', kind: 'MAIN', setup_amount: '8000', comp: '8500', refs: 'R2', receipt_no: 'RC-1', received_date: '2026-11-25' },
  { case_key: '990000103:CR', case_id: 'c3', an: '990000103', hn: '990100203', name: 'วิชัย สมมติ', disch_date: '2026-10-05', right_name: 'สิทธิลึกลับ', kind: 'CR', setup_amount: '5000' },
];
const RESULTS = [
  { case_key: '990000101', ref: 'R1', payer: 'UC', comp: '9000', created_at: '2026-12-01T10:00:00+07:00' },
  { case_key: '990000101', ref: 'R0', payer: 'UC', comp: '1', created_at: '2026-11-30T10:00:00+07:00', void: 'TRUE' },
];
const LOG = [
  { ts: '2026-12-01T10:00:00+07:00', username: 'claim1', case_key: '990000101', action: 'adjust', field: 'adj_amount', before: '0', after: '-500', amount: '-500', reason: 'ทดสอบ' },
  { ts: '2026-12-02T10:00:00+07:00', username: 'claim1', case_key: '990000102', action: 'adjust', field: 'adj_amount', before: '0', after: '1' },
];

function setup(extra = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: MAPPING, cases: CASES, results: RESULTS, log: LOG, ...extra });
  return f;
}
const list = (f, role, p = {}) => call(f, G, loginAs(f, G, role), 'ar.cases.list', { reg: 'IPD', ...p });

test('list: EXECUTIVE sees masked AN/HN/name and no case_key', () => {
  const f = setup();
  const r = list(f, 'EXECUTIVE');
  assert.equal(r.ok, true);
  assert.equal(r.data.total, 3);
  assert.deepEqual(r.data.rows.map((x) => x.id), ['c2', 'c1', 'c3']);
  const row = r.data.rows[1];
  assert.equal(row.an, G.maskHn_('990000101'));
  assert.equal(row.hn, G.maskHn_('990100201'));
  assert.equal(row.name, G.maskName_('สมชาย ทดสอบ'));
  assert.equal('case_key' in row, false);
  assert.equal(r.data.rows[2].part, 'CR');
  assert.equal(row.part, '');
  assertNoPii(r.data.rows);
});
test('list: CLAIM_STAFF sees full AN, masked name; unmasked sees the name', () => {
  const f = setup();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const r = call(f, G, t, 'ar.cases.list', { reg: 'IPD' });
  assert.equal(r.data.rows[1].an, '990000101');
  assert.equal(r.data.rows[1].name, G.maskName_('สมชาย ทดสอบ'));
  assert.equal(call(f, G, t, 'auth.unmask', { reason: 'ตรวจทะเบียน' }).ok, true);
  assert.equal(call(f, G, t, 'ar.cases.list', { reg: 'IPD' }).data.rows[1].name, 'สมชาย ทดสอบ');
});
test('list: totals, status, paid row figures', () => {
  const f = setup();
  const r = list(f, 'CLAIM_STAFF');
  assert.deepEqual(r.data.totals, { due: 22500, comp: 17500, net: 22000, received: 8000, outstanding: 14000 });
  const paid = list(f, 'CLAIM_STAFF', { status: 'paid' }).data;
  assert.equal(paid.total, 1);
  assert.equal(paid.rows[0].status, 'ชำระแล้ว');
  assert.equal(paid.rows[0].received, 8000);
  assert.equal(list(f, 'CLAIM_STAFF', { status: 'unpaid' }).data.total, 2);
});
test('list: search by AN/HN depends on view.hn; name only when unmasked', () => {
  const f = setup();
  assert.equal(list(f, 'EXECUTIVE', { q: '990000101' }).data.total, 1);
  assert.equal(list(f, 'EXECUTIVE', { q: '9900001' }).data.total, 0);
  assert.equal(list(f, 'CLAIM_STAFF', { q: '9900001' }).data.total, 3);
  assert.equal(list(f, 'CLAIM_STAFF', { q: 'สมชาย' }).data.total, 0);
  const t = loginAs(f, G, 'CLAIM_STAFF');
  call(f, G, t, 'auth.unmask', { reason: 'ตรวจทะเบียน' });
  assert.equal(call(f, G, t, 'ar.cases.list', { reg: 'IPD', q: 'สมชาย' }).data.total, 1);
});
test('list: filters rep, month, group, right, kind, age, ref', () => {
  const f = setup();
  const n = (p) => list(f, 'CLAIM_STAFF', p).data.total;
  assert.equal(n({ rep: 'norep' }), 1);
  assert.equal(n({ rep: 'rep' }), 2);
  assert.equal(n({ month: '2026-11' }), 2);
  assert.equal(n({ group: 'UC' }), 1);
  assert.equal(n({ group: 'ยังไม่จับคู่สิทธิ' }), 1);
  assert.equal(n({ right: ' ประกันสังคม ' }), 1);
  assert.equal(n({ kind: 'CR' }), 1);
  assert.equal(n({ age: '30 วัน' }), 1);
  assert.equal(n({ age: '90 วัน' }), 2);
  assert.equal(n({ ref: 'R2' }), 1);
});
test('list: page 2 of 150 has 50 rows', () => {
  const cases = Array.from({ length: 150 }, (_, i) => ({ case_key: '99' + String(i).padStart(7, '0'), case_id: 'x' + i, an: '99' + String(i).padStart(7, '0'), disch_date: '2026-11-01', setup_amount: '1' }));
  const g = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(g, { cases });
  const r2 = list(g, 'CLAIM_STAFF', { page: 2 }).data;
  assert.deepEqual([r2.rows.length, r2.total, r2.page, r2.pageSize], [50, 150, 2, 100]);
});
test('list: validation, VIEWER forbidden', () => {
  const f = setup();
  const bad = [{ kind: 'X' }, { status: 'x' }, { rep: 'x' }, { month: '2026-1' }, { age: 'x' }, { page: 0 }, { page: 1.5 }, { page: '1' }, { q: 'x'.repeat(101) }, { group: 5 }, { ref: 'x'.repeat(121) }, { reg: 'OPD' }];
  bad.forEach((p) => assert.equal(list(f, 'CLAIM_STAFF', p).error.code, 'INVALID_INPUT', JSON.stringify(p)));
  assert.equal(list(f, 'VIEWER').error.code, 'FORBIDDEN');
});
test('list: audit carries page and hasQuery only', () => {
  const f = setup();
  list(f, 'CLAIM_STAFF', { q: '990000101' });
  const a = f.sheets.core.AUDIT.filter((x) => x.action === 'view.individual').pop();
  assert.equal(a.module, 'ar');
  assert.equal(a.target, 'IPD');
  assert.deepEqual(JSON.parse(a.detail), { page: 1, hasQuery: true });
  assertNoPii(f.sheets.core.AUDIT);
});
test('get: results (with void) and log, newest first', () => {
  const f = setup();
  const t = loginAs(f, G, 'EXECUTIVE');
  const r = call(f, G, t, 'ar.cases.get', { reg: 'IPD', id: 'c1' });
  assert.equal(r.ok, true);
  assert.equal(r.data.case.id, 'c1');
  assert.equal(r.data.results.length, 2);
  assert.deepEqual(r.data.results.map((x) => x.void), ['', 'TRUE']);
  assert.equal(r.data.log.length, 1);
  assert.equal(r.data.log[0].action, 'adjust');
  assert.equal('case_key' in r.data.case, false);
  assertNoPii(r.data);
  assert.equal(call(f, G, t, 'ar.cases.get', { reg: 'IPD', id: 'nope' }).error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, t, 'ar.cases.get', { reg: 'IPD', id: 5 }).error.code, 'INVALID_INPUT');
  const a = f.sheets.core.AUDIT.filter((x) => x.action === 'view.individual').pop();
  assert.equal(a.target, 'c1');
  assertNoPii(f.sheets.core.AUDIT);
});
test('meta: groups, counts, mapping; anonymous refused', () => {
  const f = setup();
  const r = call(f, G, loginAs(f, G, 'EXECUTIVE'), 'ar.meta', { reg: 'IPD' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.groups, ['SSS', 'UC']);
  assert.deepEqual(r.data.counts, { cases: 3, unmapped: 1 });
  assert.equal(r.data.label, 'ผู้ป่วยใน');
  assert.equal(r.data.source, 'legacy');
  assert.equal(r.data.mapping.length, 2);
  assert.equal(call(f, G, loginAs(f, G, 'VIEWER'), 'ar.meta', { reg: 'IPD' }).ok, true);
  assert.equal(call(f, G, '', 'ar.meta', { reg: 'IPD' }).error.code, 'AUTH_REQUIRED');
});

test('OPD_UC list: service_time, OPD rule figures, masked VN and HN', () => {
  const k1 = '990100201|2026-11-05|0830';
  const k2 = '990100202|2026-11-06|1405';
  const k3 = '990100203|2026-11-07|0000';
  const mk = (k, id, hn, o) => ({ case_key: k, case_id: id, an: '990000101', hn, name: 'สมชาย ทดสอบ', disch_date: '2026-11-05', right_name: 'UC ใน จังหวัด', kind: 'MAIN', ...o });
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, {
    mapping: MAPPING,
    cases: [
      mk(k1, 'o1', '990100201', { setup_amount: '1000', comp: '800', refs: 'R1' }),
      mk(k2, 'o2', '990100202', { setup_amount: '1000', comp: '1300', refs: 'R1' }),
      mk(k3 + ':CR', 'o3', '990100203', { kind: 'CR', setup_amount: '500' }),
    ],
  }, 'OPD_UC');
  const r = call(f, G, loginAs(f, G, 'EXECUTIVE'), 'ar.cases.list', { reg: 'OPD_UC' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const by = Object.fromEntries(r.data.rows.map((x) => [x.id, x]));
  assert.deepEqual([by.o1.service_time, by.o2.service_time, by.o3.service_time], ['08:30', '14:05', '00:00']);
  assert.deepEqual([by.o1.high, by.o1.low, by.o1.net, by.o1.accrued], [200, 0, 800, 0]);
  assert.deepEqual([by.o2.high, by.o2.low, by.o2.net, by.o2.accrued], [0, 300, 1300, 0]);
  assert.equal(by.o1.an, G.maskHn_('990000101'));
  assert.equal(by.o1.hn, G.maskHn_('990100201'));
  assertNoPii(r.data.rows);
  const s = call(f, G, loginAs(f, G, 'CLAIM_STAFF'), 'ar.cases.list', { reg: 'OPD_UC' });
  assert.equal(s.data.rows[0].an, '990000101');
});
test('IPD list: service_time is blank', () => {
  const r = list(setup(), 'CLAIM_STAFF');
  r.data.rows.forEach((x) => assert.equal(x.service_time, ''));
});
