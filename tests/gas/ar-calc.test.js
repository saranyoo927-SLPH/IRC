import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G, ev } = loadGas();
const TODAY = '2026-12-15';
const map = () => G.arMappingIndex_([{ right_name: 'UC ใน จังหวัด', group: 'UC', ar_account: '1102', rev_account: '4101' }]);
const base = { right_name: 'UC ใน จังหวัด', setup_amount: '', adj_amount: '', comp: '', refs: '', received_date: '', receipt_no: '', disch_date: '2026-11-01' };
const calc = (o) => plain(G.arCaseCalc_({ ...base, ...o }, map(), TODAY));

test('A: adjusted down, REP in, not received', () => {
  const r = calc({ setup_amount: '10000', adj_amount: '-500', comp: '9000', refs: 'R1' });
  assert.deepEqual([r.due, r.high, r.low, r.net, r.paid, r.received, r.outstanding], [9500, 500, 0, 9000, false, 0, 9000]);
});
test('B: received, accrued revenue', () => {
  const r = calc({ setup_amount: '8000', comp: '8500', refs: 'R2', receipt_no: 'RC-1', received_date: '2026-11-20' });
  assert.deepEqual([r.high, r.low, r.net, r.paid, r.received, r.outstanding, r.accrued, r.accruedLeft, r.paidMonth, r.setupMonth],
    [0, 500, 8000, true, 8000, 0, 500, 0, '2026-11', '2026-11']);
});
test('C: no REP', () => {
  const r = calc({ setup_amount: '5000' });
  assert.deepEqual([r.hasRep, r.high, r.low, r.net, r.outstanding, r.paidMonth], [false, 0, 0, 5000, 5000, '']);
});
test('money is rounded to 2 decimals', () => {
  assert.equal(calc({ setup_amount: '100.126', adj_amount: '0', comp: '50.333', refs: 'R1' }).due, 100.13);
});
test('age buckets by discharge date', () => {
  const b = (d) => { const r = calc({ disch_date: d }); return [r.ageDays, r.ageBucket]; };
  assert.deepEqual(b('2026-11-15'), [30, '30 วัน']);
  assert.deepEqual(b('2026-11-14'), [31, '90 วัน']);
  assert.deepEqual(b('2025-12-15'), [365, 'ไม่เกิน 1 ปี']);
  assert.deepEqual(b('2025-12-14'), [366, 'เกิน 1 ปี']);
  assert.deepEqual(b(''), [null, 'ไม่ระบุ']);
  assert.equal(G.arAgeBucket_(-3), '30 วัน');
  assert.equal(G.arAgeBucket_(null), 'ไม่ระบุ');
});
test('mapping: unmapped right and right with extra spaces', () => {
  const u = calc({ right_name: 'สิทธิอื่น' });
  assert.deepEqual([u.group, u.mapped, u.arAccount], ['ยังไม่จับคู่สิทธิ', false, '']);
  const m = calc({ right_name: ' UC  ใน   จังหวัด ' });
  assert.deepEqual([m.group, m.mapped, m.arAccount, m.revAccount], ['UC', true, '1102', '4101']);
});
test('arReceiptOf_', () => {
  const of = (refs, m) => plain(G.arReceiptOf_(refs, m));
  const none = { received_date: '', receipt_no: '' };
  assert.deepEqual(of(['R1', 'R2'], { R1: { receipt_no: 'A1', received_date: '2026-11-01' }, R2: { receipt_no: '' } }), none);
  assert.deepEqual(of(['R1', 'R2'], { R1: { receipt_no: 'A1', received_date: '2026-11-01' }, R2: { receipt_no: 'A2', received_date: '2026-11-10' } }),
    { received_date: '2026-11-10', receipt_no: 'A2' });
  assert.deepEqual(of(['R1', 'R2'], { R1: { receipt_no: 'A1', received_date: '2026-11-10' }, R2: { receipt_no: 'A2', received_date: '2026-11-10' } }),
    { received_date: '2026-11-10', receipt_no: 'A2' });
  assert.deepEqual(of(['R1'], {}), none);
  assert.deepEqual(of([], {}), none);
});
test('arRefList_ and arMonthBE_', () => {
  assert.deepEqual(plain(G.arRefList_('R1|R2')), ['R1', 'R2']);
  assert.deepEqual(plain(G.arRefList_('')), []);
  assert.equal(G.arMonthBE_('2026-11'), '11/2569');
  assert.equal(G.arMonthBE_(''), 'ไม่ระบุ');
});

const opd = (o) => plain(G.arCaseCalc_({ ...base, ...o }, map(), TODAY, 'OPD'));

test('OPD A: REP below due lowers the receivable', () => {
  const r = opd({ setup_amount: '1000', refs: 'R1', comp: '800' });
  assert.deepEqual([r.high, r.low, r.net, r.accrued, r.accruedLeft], [200, 0, 800, 0, 0]);
});
test('OPD B: REP above due adds revenue and receivable, received in full', () => {
  const r = opd({ setup_amount: '1000', refs: 'R1', comp: '1300', receipt_no: 'RC1', received_date: '2026-11-20' });
  assert.deepEqual([r.high, r.low, r.net, r.accrued, r.accruedLeft, r.received, r.outstanding], [0, 300, 1300, 0, 0, 1300, 0]);
});
test('OPD C: no REP keeps the due', () => {
  const r = opd({ setup_amount: '1000', refs: '' });
  assert.deepEqual([r.high, r.low, r.net], [0, 0, 1000]);
});
test('IPD rule given explicitly equals the default', () => {
  const o = { setup_amount: '8000', comp: '8500', refs: 'R2' };
  assert.deepEqual(plain(G.arCaseCalc_({ ...base, ...o }, map(), TODAY, 'IPD')), calc(o));
});
test('visit key helpers', () => {
  assert.equal(G.arVisitKey_('990001', '2026-11-05', '0830'), '990001|2026-11-05|0830');
  assert.equal(ev('AR_VISIT_RE').test('990001|2026-11-05|0830'), true);
  ['990001|2026-11-05|2400', '990001|2026-11-05|0860', '990001|2026-11-05|08:30'].forEach((k) => assert.equal(ev('AR_VISIT_RE').test(k), false));
  assert.equal(G.arBaseOf_('990001|2026-11-05|0830:CR'), '990001|2026-11-05|0830');
  assert.equal(G.arBaseOf_('AN99:2'), 'AN99');
  assert.equal(G.arBaseOf_('AN99'), 'AN99');
});
