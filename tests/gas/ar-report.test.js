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

// Reviewer scenario (R18): A holds R1 (net 1000, accrued 200); B holds R1|R2 (net 1900).
const RC_CASES = [
  { ...base, case_key: '9900001', case_id: 'aaaaaaaaaaaa', an: '9900001', disch_date: '2026-11-05', setup_amount: 1000, comp: 1200, refs: 'R1' },
  { ...base, case_key: '9900002', case_id: 'bbbbbbbbbbbb', an: '9900002', hn: '990100202', name: 'สมหญิง ตัวอย่าง', disch_date: '2026-11-20', setup_amount: 1900, comp: 1900, refs: 'R1|R2' },
];
const RC_RESULTS = [
  { case_key: '9900001', ref: 'R1', payer: 'UC', comp: 1200 },
  { case_key: '9900002', ref: 'R1', payer: 'UC', comp: 1000 },
  { case_key: '9900002', ref: 'R2', payer: 'UC', comp: 900 },
];
function rcFake() {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: MAPPING, cases: RC_CASES, results: RC_RESULTS, refs: [
    { ref: 'R1', payer: 'UC', n_cases: 2, total_comp: 2200 }, { ref: 'R2', payer: 'UC', n_cases: 1, total_comp: 900 },
  ] });
  return f;
}
const receive = (f, tok, ref, receipt_no, received_date) => ok(call(f, G, tok, 'ar.refs.receive', { reg: 'IPD', ref, receipt_no, received_date }));
const ids = (d) => (d.rows || []).map((r) => r.id);

test('receipt report (R18): a case is listed only under the receipt that paid it', () => {
  const f = rcFake();
  const staff = loginAs(f, G, 'CLAIM_STAFF');
  const t = loginAs(f, G, 'EXECUTIVE');
  receive(f, staff, 'R1', 'X', '2026-12-01');
  const r2Pending = ok(rep(f, t, 'receipt', { ref: 'R2' }));
  assert.equal(r2Pending.pending, true);
  assert.deepEqual(ids(r2Pending), ['bbbbbbbbbbbb']);
  assert.deepEqual(r2Pending.totals, [{ ar_account: '1101', group: 'UC', n: 1, net: 1900, accrued: 0, received: 0, accruedReceived: 0 }]);
  const r1 = ok(rep(f, t, 'receipt', { ref: 'R1' }));
  assert.deepEqual([r1.pending, r1.receipt_no, ids(r1)], [false, 'X', ['aaaaaaaaaaaa']]);
  assert.deepEqual(r1.totals, [{ ar_account: '1101', group: 'UC', n: 1, net: 1000, accrued: 200, received: 1000, accruedReceived: 200 }]);
  receive(f, staff, 'R2', 'Y', '2026-12-05');
  const r1b = ok(rep(f, t, 'receipt', { ref: 'R1' }));
  assert.deepEqual([ids(r1b), r1b.totals[0].received], [['aaaaaaaaaaaa'], 1000]);
  const r2 = ok(rep(f, t, 'receipt', { ref: 'R2' }));
  assert.deepEqual([r2.pending, r2.receipt_no, ids(r2), r2.totals[0].received], [false, 'Y', ['bbbbbbbbbbbb'], 1900]);
  const x = ok(rep(f, t, 'receipt', { receipt: 'X' }));
  assert.deepEqual([x.pending, x.refs, ids(x), x.totals[0].received, x.totals[0].accruedReceived], [false, ['R1'], ['aaaaaaaaaaaa'], 1000, 200]);
  const y = ok(rep(f, t, 'receipt', { receipt: 'Y' }));
  assert.deepEqual([y.refs, ids(y), y.totals[0].received], [['R2'], ['bbbbbbbbbbbb'], 1900]);
  const none = ok(rep(f, t, 'receipt', { receipt: 'ZZ' }));
  assert.deepEqual([none.totals, none.rows], [[], []]);
});

test('receipt report: VIEWER totals only; EXECUTIVE masked rows and audit; one of ref/receipt', () => {
  const f = rcFake();
  receive(f, loginAs(f, G, 'CLAIM_STAFF'), 'R1', 'X', '2026-12-01');
  const v = ok(rep(f, loginAs(f, G, 'VIEWER'), 'receipt', { ref: 'R1' }));
  assert.deepEqual(v.totals, [{ ar_account: '1101', group: 'UC', n: 1, net: 1000, accrued: 200, received: 1000, accruedReceived: 200 }]);
  assert.equal('rows' in v, false);
  assert.equal(f.sheets.core.AUDIT.filter((x) => x.action === 'view.individual').length, 0);
  const e = ok(rep(f, loginAs(f, G, 'EXECUTIVE'), 'receipt', { ref: 'R1' }));
  assert.equal(e.rows.length, 1);
  assertNoPii(e.rows);
  ok(rep(f, loginAs(f, G, 'EXECUTIVE'), 'receipt', { receipt: 'X' }));
  const a = f.sheets.core.AUDIT.filter((x) => x.action === 'view.individual');
  assert.deepEqual(a.map((x) => [x.target, JSON.parse(x.detail)]), [['R1', { report: 'receipt', ref: 'R1' }], ['X', { report: 'receipt', receipt: 'X' }]]);
  assertNoPii(f.sheets.core.AUDIT);
  const V = loginAs(f, G, 'VIEWER');
  for (const bad of [{}, { ref: 'R1', receipt: 'X' }, { ref: '' }, { receipt: '' }]) {
    const r = rep(f, V, 'receipt', bad);
    assert.deepEqual([r.error.code, r.error.message], ['INVALID_INPUT', 'เลือกงวดหรือเลขที่ใบเสร็จอย่างใดอย่างหนึ่ง']);
  }
  assert.equal(rep(f, V, 'receipt', { ref: 'x'.repeat(65) }).error.message, 'เลขงวดไม่ถูกต้อง');
  assert.equal(rep(f, V, 'receipt', { receipt: 'x'.repeat(41) }).error.message, 'เลขที่ใบเสร็จไม่ถูกต้อง');
  assert.equal(rep(f, V, 'receipt', { receipt: 5 }).error.code, 'INVALID_INPUT');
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

const OPD_K = '990100201|2026-11-05|0830';
function fakeOpd() {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  const o = { ...base, an: '990000101', disch_date: '2026-11-05' };
  seedAr(f, {
    mapping: MAPPING,
    cases: [
      { ...o, case_key: OPD_K, case_id: 'o1o1o1o1o1o1', setup_amount: 1000, gross_amount: 1500, comp: 1300, refs: 'R1' },
      { ...o, case_key: OPD_K + ':CR', case_id: 'o2o2o2o2o2o2', kind: 'CR', right_name: CRR, setup_amount: 500, gross_amount: '' },
      { ...o, case_key: '990100202|2026-11-06|1405', case_id: 'o3o3o3o3o3o3', hn: '990100202', disch_date: '2026-11-06', setup_amount: 700, gross_amount: 700, comp: 600, refs: 'R1' },
      { ...o, case_key: '990100203|2026-11-07|0900', case_id: 'o4o4o4o4o4o4', hn: '990100203', disch_date: '2026-11-07', setup_amount: 1000, gross_amount: 1000, comp: 1200, refs: 'R1', receipt_no: 'RC9', received_date: '2026-12-01' },
    ],
  }, 'OPD_UC');
  return f;
}
test('OPD_UC outstanding: accrued and accruedLeft are zero on every row', () => {
  const f = fakeOpd();
  const d = ok(call(f, G, loginAs(f, G, 'VIEWER'), 'ar.report', { reg: 'OPD_UC', kind: 'outstanding' }));
  assert.ok(d.rows.length > 0);
  d.rows.forEach((r) => assert.deepEqual([r.accrued, r.accruedLeft], [0, 0]));
  assert.equal(d.rows.reduce((s, r) => s + r.low, 0), 500);
  d.rows.forEach((r) => assert.equal(r.accruedReceived, 0));
});
test('OPD_UC setup report: MAIN + CR of one visit is one case', () => {
  const f = fakeOpd();
  const d = ok(call(f, G, loginAs(f, G, 'VIEWER'), 'ar.report', { reg: 'OPD_UC', kind: 'setup', from: '2026-11-01', to: '2026-11-30' }));
  assert.equal(d.totals.n, 3);
  assert.equal(d.totals.cr, 500);
  assert.equal(d.totals.gross, 3200);
});
