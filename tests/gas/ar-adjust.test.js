import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr, assertNoPii, AR_PII } from '../helpers/ar.js';

const { ctx: G } = loadGas();
const PII = [...AR_PII, '9900001'];
const PRB = '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)';
const CRR = 'กองทุนย่อยCENTRAL REIMBURSE';
const MAPPING = [
  { right_name: 'UC ใน จังหวัด', group: 'UC', ar_account: '1101', rev_account: '4101' },
  { right_name: 'ประกันสังคม', group: 'SSO', ar_account: '1102', rev_account: '4102' },
  { right_name: PRB, group: 'พรบ', ar_account: '1103', rev_account: '4103' },
  { right_name: CRR, group: 'CR', ar_account: '1104', rev_account: '4104' },
];
const MAIN = { case_key: '9900001', case_id: 'aaaaaaaaaaaa', an: '9900001', hn: '990100201', name: 'สมชาย ทดสอบ', admit_date: '2026-10-01', disch_date: '2026-10-05', right_name: 'UC ใน จังหวัด', origin_right: 'UC ใน จังหวัด', kind: 'MAIN', setup_amount: 40000, gross_amount: 40000, adj_amount: 0, comp: 0 };
const CR = { ...MAIN, case_key: '9900001:CR', case_id: 'bbbbbbbbbbbb', kind: 'CR', right_name: CRR, setup_amount: 5000 };

function fake(cases = [MAIN]) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: MAPPING, cases });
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
const adj = (f, tok, id, action, extra = {}) => api(f, tok, 'ar.cases.adjust', { id, op: action, reason: 'ทดสอบ', ...extra });

test('splitPrb: new PRB row, MAIN due drops, two LOG rows, repeat is CONFLICT', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const d = ok(adj(f, t, 'aaaaaaaaaaaa', 'splitPrb', { amount: 30000 }));
  assert.equal(d.case.due, 10000);
  assert.equal(d.created.due, 30000);
  assert.equal(d.created.kind, 'PRB');
  const n = caseOf(f, '9900001:PRB');
  assert.deepEqual([n.setup_amount, n.right_name, n.origin_right, n.source, n.import_id, n.an, n.disch_date, n.adj_amount],
    ['30000', PRB, 'UC ใน จังหวัด', 'SPLIT', '', '9900001', '2026-10-05', '0']);
  assert.equal(caseOf(f, '9900001').adj_amount, '-30000');
  assert.deepEqual(db(f).LOG.map((x) => [x.case_key, x.action, x.field, x.before, x.after, x.amount, x.right, x.reason]), [
    ['9900001', 'splitPrb', 'adj_amount', '0', '-30000', '-30000', 'UC ใน จังหวัด', 'ทดสอบ'],
    ['9900001:PRB', 'splitPrb', 'setup_amount', '', '30000', '30000', PRB, 'ทดสอบ'],
  ]);
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'splitPrb', { amount: 100 })), 'CONFLICT');
  const a = f.sheets.core.AUDIT.find((x) => x.action === 'adjust');
  assert.deepEqual(JSON.parse(a.detail), { action: 'splitPrb', amount: 30000 });
  assert.equal(a.target, 'aaaaaaaaaaaa');
  assertNoPii(f.sheets.core.AUDIT);
  assert.equal(f.svc.props.get('AR_IPD_VER'), '1');
});

test('splitCr and split validation', () => {
  const f = fake([MAIN, CR]);
  const t = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(code(adj(f, t, 'bbbbbbbbbbbb', 'splitPrb', { amount: 100 })), 'INVALID_INPUT');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'splitPrb', { amount: 40001 })), 'INVALID_INPUT');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'splitPrb', { amount: 0 })), 'INVALID_INPUT');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'splitCr', { amount: 100 })), 'CONFLICT');
  assert.equal(code(adj(f, t, 'zzzz', 'splitPrb', { amount: 100 })), 'INVALID_INPUT');
  assert.equal(db(f).LOG.length, 0);
  const g = fake();
  const t2 = loginAs(g, G, 'CLAIM_STAFF');
  ok(adj(g, t2, 'aaaaaaaaaaaa', 'splitCr', { amount: 5000 }));
  assert.equal(caseOf(g, '9900001:CR').right_name, CRR);
  assert.equal(caseOf(g, '9900001:CR').kind, 'CR');
});

test('right + amount: adj follows, two LOG rows; unknown right rejected', () => {
  const f = fake([{ ...MAIN, setup_amount: 10000 }]);
  const t = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'right', { right_name: 'สิทธิลึกลับ' })), 'INVALID_INPUT');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'right', { right_name: 'UC  ใน จังหวัด' })), 'INVALID_INPUT');
  const d = ok(adj(f, t, 'aaaaaaaaaaaa', 'right', { right_name: 'ประกันสังคม', amount: 9000 }));
  assert.equal(d.case.right_name, 'ประกันสังคม');
  assert.equal(d.case.due, 9000);
  assert.equal(caseOf(f, '9900001').adj_amount, '-1000');
  assert.deepEqual(db(f).LOG.map((x) => [x.action, x.field, x.before, x.after, x.amount, x.right]), [
    ['right', 'right_name', 'UC ใน จังหวัด', 'ประกันสังคม', '-10000', 'UC ใน จังหวัด'],
    ['right', 'right_name', 'UC ใน จังหวัด', 'ประกันสังคม', '9000', 'ประกันสังคม'],
  ]);
  assert.equal(db(f).LOG[0].reason, 'ทดสอบ');
});

test('right without amount keeps due', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const d = ok(adj(f, t, 'aaaaaaaaaaaa', 'right', { right_name: 'ประกันสังคม' }));
  assert.equal(d.case.due, 40000);
  assert.deepEqual(db(f).LOG.map((x) => x.amount), ['-40000', '40000']);
  const a = f.sheets.core.AUDIT.find((x) => x.action === 'adjust');
  assert.deepEqual(JSON.parse(a.detail), { action: 'right', amount: 0 });
});

test('amount and note', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'amount', { amount: 0 })), 'INVALID_INPUT');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'amount', { amount: '5' })), 'INVALID_INPUT');
  const d = ok(adj(f, t, 'aaaaaaaaaaaa', 'amount', { amount: -2500.5 }));
  assert.equal(d.case.due, 37499.5);
  assert.deepEqual(db(f).LOG.map((x) => [x.field, x.before, x.after, x.amount, x.right]), [['adj_amount', '0', '-2500.5', '-2500.5', 'UC ใน จังหวัด']]);
  const n = ok(api(f, t, 'ar.cases.adjust', { id: 'aaaaaaaaaaaa', op: 'note', note: 'โทรตามแล้ว' }));
  assert.equal(n.case.note, 'โทรตามแล้ว');
  const l = db(f).LOG[1];
  assert.deepEqual([l.action, l.field, l.before, l.after, l.amount, l.reason], ['note', 'note', '', 'โทรตามแล้ว', '', '']);
  assert.equal(code(api(f, t, 'ar.cases.adjust', { id: 'aaaaaaaaaaaa', op: 'note', note: 'x'.repeat(501) })), 'INVALID_INPUT');
});

test('result: adds comp and refs; same ref again is CONFLICT', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'result', { ref: 'R1', payer: 'X', amount: 100 })), 'INVALID_INPUT');
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'result', { ref: 'R1', payer: 'UC', amount: 0 })), 'INVALID_INPUT');
  const d = ok(adj(f, t, 'aaaaaaaaaaaa', 'result', { ref: 'R1', payer: 'UC', amount: 38000 }));
  assert.equal(d.case.comp, 38000);
  assert.deepEqual(d.case.refs, ['R1']);
  assert.deepEqual(db(f).RESULTS.map((x) => [x.case_key, x.ref, x.payer, x.comp, x.import_id, x.void]), [['9900001', 'R1', 'UC', '38000', '', '']]);
  assert.deepEqual([db(f).REFS[0].ref, db(f).REFS[0].n_cases, db(f).REFS[0].total_comp, db(f).REFS[0].payer], ['R1', '1', '38000', 'UC']);
  const l = db(f).LOG[0];
  assert.deepEqual([l.action, l.field, l.before, l.after, l.amount, l.ref, l.right], ['result', 'comp', '0', '38000', '', 'R1', '']);
  assert.equal(code(adj(f, t, 'aaaaaaaaaaaa', 'result', { ref: 'R1', payer: 'UC', amount: 5 })), 'CONFLICT');
  ok(adj(f, t, 'aaaaaaaaaaaa', 'result', { ref: 'R2', payer: 'UC', amount: 1000 }));
  assert.equal(caseOf(f, '9900001').comp, '39000');
  assert.equal(caseOf(f, '9900001').refs, 'R1|R2');
});

test('reason required except note; roles', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(code(api(f, t, 'ar.cases.adjust', { id: 'aaaaaaaaaaaa', op: 'amount', amount: 5, reason: '  ' })), 'INVALID_INPUT');
  assert.equal(code(api(f, t, 'ar.cases.adjust', { id: 'aaaaaaaaaaaa', op: 'amount', amount: 5, reason: 'x'.repeat(201) })), 'INVALID_INPUT');
  assert.equal(code(api(f, t, 'ar.cases.adjust', { id: 'aaaaaaaaaaaa', op: 'bogus', reason: 'a' })), 'INVALID_INPUT');
  const au = loginAs(f, G, 'AUDITOR');
  assert.equal(code(adj(f, au, 'aaaaaaaaaaaa', 'amount', { amount: 5 })), 'FORBIDDEN');
  assert.equal(db(f).LOG.length, 0);
  assertNoPii(f.sheets.core.AUDIT);
});

const OPD_MAIN = { ...MAIN, case_key: '990100201|2026-10-05|0830', case_id: 'dddddddddddd', setup_amount: 1000, gross_amount: 1000 };
test('OPD_UC: splitPrb refused, splitCr creates the :CR row', () => {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { mapping: MAPPING, cases: [OPD_MAIN] }, 'OPD_UC');
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const r = call(f, G, t, 'ar.cases.adjust', { reg: 'OPD_UC', id: 'dddddddddddd', op: 'splitPrb', reason: 'ทดสอบ', amount: 100 });
  assert.equal(code(r), 'INVALID_INPUT');
  assert.equal(r.error.message, 'ทะเบียนนี้ไม่มีส่วน พ.ร.บ.');
  const s = call(f, G, t, 'ar.cases.adjust', { reg: 'OPD_UC', id: 'dddddddddddd', op: 'splitCr', reason: 'ทดสอบ', amount: 100 });
  ok(s);
  assert.ok(f.sheets['ar:OPD_UC'].CASES.some((c) => c.case_key === OPD_MAIN.case_key + ':CR' && c.kind === 'CR'));
});
