import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr, assertNoPii, AR_PII } from '../helpers/ar.js';

const { ctx: G } = loadGas();
const PII = [...AR_PII, '9900001', '9900002'];
const MAPPING = [{ right_name: 'UC ใน จังหวัด', group: 'UC', ar_account: '1101', rev_account: '4101' }];
const base = { hn: '990100201', name: 'สมชาย ทดสอบ', disch_date: '2026-10-05', right_name: 'UC ใน จังหวัด', kind: 'MAIN', adj_amount: 0 };
const A = { ...base, case_key: '9900001', case_id: 'aaaaaaaaaaaa', an: '9900001', setup_amount: 1000, comp: 1000, refs: 'R1' };
const B = { ...base, case_key: '9900002', case_id: 'bbbbbbbbbbbb', an: '9900002', setup_amount: 2000, comp: 1900, refs: 'R1|R2' };
const RESULTS = [
  { case_key: '9900001', ref: 'R1', payer: 'UC', comp: 1000 },
  { case_key: '9900002', ref: 'R1', payer: 'UC', comp: 900 },
  { case_key: '9900002', ref: 'R2', payer: 'UC', comp: 1000 },
];
const REFS = [
  { ref: 'R1', payer: 'UC', n_cases: 2, total_comp: 1900 },
  { ref: 'R2', payer: 'UC', n_cases: 1, total_comp: 1000 },
];

function fake() {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: MAPPING, cases: [A, B], results: RESULTS, refs: REFS });
  return f;
}
const db = (f) => f.sheets['ar:IPD'];
const caseOf = (f, k) => db(f).CASES.find((c) => c.case_key === k);
const api = (f, tok, action, params = {}) => {
  const r = call(f, G, tok, action, { reg: 'IPD', ...params });
  if (!r.ok) PII.forEach((p) => assert.ok(!r.error.message.includes(p), 'error carries identifier'));
  return r;
};
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const code = (r) => { assert.equal(r.ok, false); return r.error.code; };
const rcv = (f, t, ref, extra = {}) => api(f, t, 'ar.refs.receive', { ref, received_date: '2026-12-01', receipt_no: 'RC1', voucher_no: 'V1', note: '', ...extra });

test('receive: single-ref case paid, two-ref case waits for R2; unreceive returns it', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  assert.deepEqual({ ...ok(rcv(f, t, 'R1')) }, { ref: 'R1', cases: 2, paid: 1 });
  assert.equal(caseOf(f, '9900001').receipt_no, 'RC1');
  assert.equal(caseOf(f, '9900001').received_date, '2026-12-01');
  assert.equal(caseOf(f, '9900002').receipt_no, '');
  assert.equal(caseOf(f, '9900002').comp, '1900');
  const ref = db(f).REFS[0];
  assert.deepEqual([ref.received_date, ref.receipt_no, ref.voucher_no, ref.updated_by], ['2026-12-01', 'RC1', 'V1', 'claim1']);
  assert.deepEqual(db(f).LOG.map((x) => [x.case_key, x.action, x.field, x.before, x.after, x.ref]), [
    ['9900001', 'receive', 'receipt_no', '', 'RC1', 'R1'], ['9900002', 'receive', 'receipt_no', '', '', 'R1'],
  ]);
  assert.equal(code(rcv(f, t, 'R1')), 'CONFLICT');
  assert.deepEqual({ ...ok(rcv(f, t, 'R2', { receipt_no: 'RC2', received_date: '2026-12-10' })) }, { ref: 'R2', cases: 1, paid: 1 });
  assert.equal(caseOf(f, '9900002').receipt_no, 'RC2');
  assert.equal(caseOf(f, '9900002').received_date, '2026-12-10');
  const a = f.sheets.core.AUDIT.filter((x) => x.action === 'receive');
  assert.deepEqual(JSON.parse(a[0].detail), { receipt_no: 'RC1', n: 2 });
  assert.equal(a[0].target, 'R1');
  assert.equal(f.svc.props.get('AR_IPD_VER'), '2');

  const ad = loginAs(f, G, 'ADMIN');
  assert.equal(code(api(f, t, 'ar.refs.unreceive', { ref: 'R2', reason: 'ผิด' })), 'FORBIDDEN');
  assert.equal(code(api(f, ad, 'ar.refs.unreceive', { ref: 'R2', reason: '' })), 'INVALID_INPUT');
  ok(api(f, ad, 'ar.refs.unreceive', { ref: 'R2', reason: 'ลงผิดงวด' }));
  assert.equal(caseOf(f, '9900002').receipt_no, '');
  assert.equal(db(f).REFS[1].receipt_no, '');
  assert.equal(db(f).REFS[1].received_date, '');
  assert.equal(db(f).LOG.at(-1).action, 'unreceive');
  assert.equal(db(f).LOG.at(-1).reason, 'ลงผิดงวด');
  assert.equal(code(api(f, ad, 'ar.refs.unreceive', { ref: 'R2', reason: 'อีก' })), 'INVALID_INPUT');
  assert.equal(f.sheets.core.AUDIT.filter((x) => x.action === 'unreceive').length, 1);
  assertNoPii(f.sheets.core.AUDIT);
});

test('receive validation', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(code(rcv(f, t, 'NOPE')), 'INVALID_INPUT');
  assert.equal(code(rcv(f, t, 'R1', { received_date: '01/12/2569' })), 'INVALID_INPUT');
  assert.equal(code(rcv(f, t, 'R1', { receipt_no: '' })), 'INVALID_INPUT');
  assert.equal(code(rcv(f, t, 'R1', { receipt_no: 'x'.repeat(41) })), 'INVALID_INPUT');
  assert.equal(code(rcv(f, t, 'R1', { note: 'x'.repeat(201) })), 'INVALID_INPUT');
  assert.equal(code(rcv(f, loginAs(f, G, 'AUDITOR'), 'R1')), 'FORBIDDEN');
  assert.equal(db(f).REFS[0].receipt_no, '');
});

test('refs.list: net, accrued, order and open filter', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  ok(rcv(f, t, 'R1'));
  const all = ok(api(f, t, 'ar.refs.list')).rows;
  assert.deepEqual(all.map((r) => [r.ref, r.status]), [['R2', 'รอรับเงิน'], ['R1', 'ลงรับแล้ว']]);
  const r1 = all[1];
  assert.deepEqual([r1.n_cases, r1.total_comp, r1.net, r1.accrued, r1.receipt_no, r1.received_date], [2, 1900, 2900, 0, 'RC1', '2026-12-01']);
  assert.deepEqual(ok(api(f, t, 'ar.refs.list', { open: true })).rows.map((r) => r.ref), ['R2']);
  assert.equal(code(api(f, t, 'ar.refs.list', { open: 'yes' })), 'INVALID_INPUT');
  assert.equal(ok(api(f, loginAs(f, G, 'EXECUTIVE'), 'ar.refs.list')).rows.length, 2);
  assert.equal(ok(api(f, loginAs(f, G, 'VIEWER'), 'ar.refs.list')).rows.length, 2);
});

test('a new result after receipt returns the case to unpaid', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  ok(rcv(f, t, 'R1'));
  assert.equal(caseOf(f, '9900001').receipt_no, 'RC1');
  ok(api(f, t, 'ar.cases.adjust', { id: 'aaaaaaaaaaaa', op: 'result', ref: 'R3', payer: 'UC', amount: 10, reason: 'งวดใหม่' }));
  assert.equal(caseOf(f, '9900001').receipt_no, '');
});

test('receive: a voided ref (no cases left) is refused and nothing changes (M1)', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  ok(api(f, loginAs(f, G, 'ADMIN'), 'ar.refs.void', { ref: 'R2', reason: 'ผิดไฟล์' }));
  assert.equal(db(f).REFS.find((x) => x.ref === 'R2').n_cases, '0');
  const ver = f.svc.props.get('AR_IPD_VER');
  const r = rcv(f, t, 'R2');
  assert.deepEqual([r.error.code, r.error.message], ['CONFLICT', 'งวดนี้ไม่มีรายที่ลงผลไว้ (ยกเลิกผลแล้ว) ลงรับเงินไม่ได้']);
  assert.equal(db(f).REFS.find((x) => x.ref === 'R2').receipt_no, '');
  assert.equal(f.svc.props.get('AR_IPD_VER'), ver);
  assert.equal(f.sheets.core.AUDIT.filter((x) => x.action === 'receive').length, 0);
});
