import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr, assertNoPii } from '../helpers/ar.js';

const { ctx: G } = loadGas();
const PRB = '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)';
const CRR = 'กองทุนย่อยCENTRAL REIMBURSE';
const MAPPING = [
  { right_name: 'UC ใน จังหวัด', group: 'UC', ar_account: '1101', rev_account: '4101' },
  { right_name: 'ประกันสังคม', group: 'SSO', ar_account: '1102', rev_account: '4102' },
  { right_name: PRB, group: 'พรบ', ar_account: '1103', rev_account: '4103' },
  { right_name: CRR, group: 'CR', ar_account: '1104', rev_account: '4104' },
];
const base = { hn: '990100201', name: 'สมชาย ทดสอบ', admit_date: '2026-10-01', origin_right: 'UC ใน จังหวัด', right_name: 'UC ใน จังหวัด', kind: 'MAIN', adj_amount: 0, comp: 0 };
const CASES = [
  { ...base, case_key: '9900001', case_id: 'aaaaaaaaaaaa', an: '9900001', disch_date: '2026-11-05', setup_amount: 10000, gross_amount: 40000, comp: 8000, refs: 'R1' },
  { ...base, case_key: '9900001:CR', case_id: 'a1a1a1a1a1a1', an: '9900001', kind: 'CR', right_name: CRR, disch_date: '2026-11-05', setup_amount: 5000, gross_amount: '' },
  { ...base, case_key: '9900001:PRB', case_id: 'a2a2a2a2a2a2', an: '9900001', kind: 'PRB', right_name: PRB, disch_date: '2026-11-05', setup_amount: 30000, gross_amount: '' },
  { ...base, case_key: '9900002', case_id: 'bbbbbbbbbbbb', an: '9900002', hn: '990100202', name: 'สมหญิง ตัวอย่าง', disch_date: '2026-11-20', setup_amount: 5000, gross_amount: '', comp: 7000, refs: 'R1', receipt_no: 'RC1', received_date: '2026-12-01' },
  { ...base, case_key: '9900003', case_id: 'cccccccccccc', an: '9900003', hn: '990100203', name: 'วิชัย สมมติ', origin_right: 'ประกันสังคม', right_name: 'ประกันสังคม', disch_date: '2026-05-01', setup_amount: 3000, gross_amount: 3000 },
];

function fake() {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: MAPPING, cases: CASES });
  return f;
}
const rep = (f, tok, kind, extra = {}) => call(f, G, tok, 'ar.report', { reg: 'IPD', kind, ...extra });
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };

test('setup report: per AN, gross/main/cr/prb by origin right; range limits', () => {
  const f = fake();
  const t = loginAs(f, G, 'VIEWER');
  const d = ok(rep(f, t, 'setup', { from: '2026-11-01', to: '2026-11-30' }));
  assert.deepEqual(d.rows, [
    { ar_account: '1101', group: 'UC', right: 'UC ใน จังหวัด', n: 2, gross: 45000, main: 10000, cr: 5000, prb: 30000 },
  ]);
  assert.deepEqual(d.totals, { n: 2, gross: 45000, main: 10000, cr: 5000, prb: 30000 });
  const wide = ok(rep(f, t, 'setup', { from: '2026-01-01', to: '2026-12-31' }));
  assert.equal(wide.totals.n, 3);
  assert.equal(rep(f, t, 'setup', { from: '2026-01-01', to: '2027-02-05' }).error.code, 'INVALID_INPUT');
  assert.equal(rep(f, t, 'setup', { from: '2026-11-30', to: '2026-11-01' }).error.code, 'INVALID_INPUT');
  assert.equal(rep(f, t, 'setup', { from: '2026-1-1', to: '2026-11-01' }).error.code, 'INVALID_INPUT');
  assert.equal(rep(f, t, 'nope').error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, undefined, 'ar.report', { reg: 'IPD', kind: 'aging' }).error.code, 'AUTH_REQUIRED');
});

test('outstanding and aging match hand sums; aging skips zero outstanding', () => {
  const f = fake();
  const t = loginAs(f, G, 'VIEWER');
  const o = ok(rep(f, t, 'outstanding')).rows;
  assert.deepEqual(o.find((r) => r.group === 'SSO'), { group: 'SSO', month: '2026-05', n: 1, due: 3000, comp: 0, high: 0, low: 0, net: 3000, accrued: 0, received: 0, accruedReceived: 0, outstanding: 3000, accruedLeft: 0 });
  assert.deepEqual(o.find((r) => r.group === 'UC'), { group: 'UC', month: '2026-11', n: 2, due: 15000, comp: 15000, high: 2000, low: 2000, net: 13000, accrued: 2000, received: 5000, accruedReceived: 2000, outstanding: 8000, accruedLeft: 0 });
  const a = ok(rep(f, t, 'aging')).rows;
  assert.equal(a.length, 4);
  const uc = a.find((r) => r.group === 'UC');
  assert.deepEqual(Object.keys(uc.buckets), ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี', 'ไม่ระบุ']);
  assert.deepEqual(uc.buckets['90 วัน'], { n: 1, amount: 8000 });
  assert.deepEqual(a.find((r) => r.group === 'SSO').buckets['ไม่เกิน 1 ปี'], { n: 1, amount: 3000 });
  assert.equal(a.find((r) => r.group === 'CR').buckets['90 วัน'].amount, 5000);
  assert.equal(a.find((r) => r.group === 'พรบ').buckets['90 วัน'].amount, 30000);
});

test('report is cached per version and recomputed after a bump', () => {
  const f = fake();
  const t = loginAs(f, G, 'VIEWER');
  ok(rep(f, t, 'outstanding'));
  f.sheets['ar:IPD'].CASES.pop();
  assert.equal(ok(rep(f, t, 'outstanding')).rows.length, 4);
  f.svc.props.set('AR_IPD_VER', '9');
  assert.equal(ok(rep(f, t, 'outstanding')).rows.length, 3);
});

test('receipt report: VIEWER totals only; EXECUTIVE masked rows and audit', () => {
  const f = fake();
  const v = ok(rep(f, loginAs(f, G, 'VIEWER'), 'receipt', { ref: 'R1' }));
  assert.deepEqual(v.totals, [{ ar_account: '1101', group: 'UC', n: 2, net: 13000, accrued: 2000 }]);
  assert.equal('rows' in v, false);
  assert.equal(f.sheets.core.AUDIT.filter((x) => x.action === 'view.individual').length, 0);
  const e = ok(rep(f, loginAs(f, G, 'EXECUTIVE'), 'receipt', { ref: 'R1' }));
  assert.equal(e.rows.length, 2);
  assertNoPii(e.rows);
  const a = f.sheets.core.AUDIT.filter((x) => x.action === 'view.individual');
  assert.equal(a.length, 1);
  assert.equal(a[0].target, 'R1');
  assert.deepEqual(JSON.parse(a[0].detail), { report: 'receipt' });
  assert.equal(rep(f, loginAs(f, G, 'VIEWER'), 'receipt').error.code, 'INVALID_INPUT');
  assert.equal(rep(f, loginAs(f, G, 'VIEWER'), 'receipt', { ref: 'x'.repeat(65) }).error.code, 'INVALID_INPUT');
});

test('adjust report: splitPrb moves the amount from the MAIN account to the PRB account', () => {
  const f = fake();
  const staff = loginAs(f, G, 'CLAIM_STAFF');
  const r = call(f, G, staff, 'ar.cases.adjust', { reg: 'IPD', id: 'cccccccccccc', op: 'splitPrb', amount: 1000, reason: 'ทดสอบ' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const d = ok(rep(f, loginAs(f, G, 'VIEWER'), 'adjust', { month: '2026-12' }));
  assert.deepEqual(d.rows, [
    { ar_account: '1102', group: 'SSO', increase: 0, decrease: 1000, net: -1000 },
    { ar_account: '1103', group: 'พรบ', increase: 1000, decrease: 0, net: 1000 },
  ]);
  assert.deepEqual(ok(rep(f, loginAs(f, G, 'VIEWER'), 'adjust', { month: '2026-11' })).rows, []);
  assert.equal(rep(f, loginAs(f, G, 'VIEWER'), 'adjust', { month: '2026-1' }).error.code, 'INVALID_INPUT');
});
