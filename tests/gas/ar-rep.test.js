import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr, assertNoPii, AR_PII } from '../helpers/ar.js';
import { TEMPLATE_NAME_TAKEN } from '../../web/js/ar/borrow.js';

const { ctx: G } = loadGas();
const T0 = '2026-12-15T10:00:00+07:00';
const PII = [...AR_PII, '9900001', '9900009'];
const SPEC = { an: 'AN', ref: { col: 'REP' }, comp: ['ชดเชย'], cr: ['CR'] };

const MAIN = { case_key: '9900001', case_id: 'aaaaaaaaaaaa', an: '9900001', hn: '990100201', name: 'สมชาย ทดสอบ', right_name: 'UC ใน จังหวัด', origin_right: 'UC ใน จังหวัด', kind: 'MAIN', setup_amount: 7720, gross_amount: 13000, adj_amount: 0, comp: 0 };
const CR = { ...MAIN, case_key: '9900001:CR', case_id: 'bbbbbbbbbbbb', kind: 'CR', setup_amount: 5280, gross_amount: '' };

function fake({ cases = [MAIN, CR], refs = [] } = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedAr(f, { cases, refs });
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
const R = (an, ref, comp, cr = null) => ({ an, ref, comp, cr });
// Router logs an unexpected failure with console.error('INTERNAL', action, name); keep it out of the suite output
// and check it was logged.
const quietly = (action, fn) => {
  const orig = console.error;
  const calls = [];
  console.error = (...a) => { calls.push(a); };
  try { fn(); } finally { console.error = orig; }
  assert.ok(calls.some((a) => a[0] === 'INTERNAL' && a[1] === action), `logged INTERNAL ${action}`);
};

function stage(f, tok, rows, meta = { payer: 'UC', template: '' }) {
  const importId = ok(api(f, tok, 'ar.import.begin', { kind: 'REP', fileNames: ['rep.xlsx'], rowCount: rows.length, meta })).importId;
  ok(api(f, tok, 'ar.import.chunk', { importId, seq: 0, rows }));
  return { importId, preview: ok(api(f, tok, 'ar.import.preview', { importId })) };
}
function run(f, tok, rows, meta) {
  const s = stage(f, tok, rows, meta);
  return { ...s, result: ok(api(f, tok, 'ar.import.commit', { importId: s.importId })) };
}
const ROWS = [R('9900001', 'R1', 6000, 5000), R('9900001', 'R1', 100, null), R('9900009', 'R1', 50, null)];

test('REP: preview, commit writes MAIN + CR, refs and logs', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = stage(f, t, ROWS);
  assert.deepEqual(s.preview, {
    kind: 'REP', total: 3, merged: 1, refs: [{ ref: 'R1', rows: 3, comp: 6150 }],
    matched: { n: 1, comp: 6100, cr: 5000 }, notFound: [{ i: 2, an: '9900009' }], notFoundTotal: 1,
    dup: { n: 0, comp: 0 }, crMissing: { n: 0, amount: 0 }, crDup: { n: 0, amount: 0 }, received: { refs: 0, cases: 0 },
  });
  assert.equal(db(f).RESULTS.length, 0);
  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.deepEqual({ ...r }, { results: 2, cases: 2, notFound: 1, dup: 0, crMissing: 0, capacityWarn: false });
  assert.equal(caseOf(f, '9900001').comp, '6100');
  assert.equal(caseOf(f, '9900001').refs, 'R1');
  assert.equal(caseOf(f, '9900001:CR').comp, '5000');
  assert.deepEqual(db(f).RESULTS.map((x) => [x.case_key, x.ref, x.payer, x.comp, x.void, x.created_at]),
    [['9900001', 'R1', 'UC', '6100', '', T0], ['9900001:CR', 'R1', 'UC', '5000', '', T0]]);
  const ref = db(f).REFS[0];
  assert.deepEqual([ref.ref, ref.payer, ref.n_cases, ref.total_comp, ref.receipt_no], ['R1', 'UC', '2', '11100', '']);
  assert.deepEqual(db(f).LOG.map((x) => [x.case_key, x.action, x.field, x.before, x.after, x.amount, x.ref]),
    [['9900001', 'result', 'comp', '0', '6100', '', 'R1'], ['9900001:CR', 'result', 'comp', '0', '5000', '', 'R1']]);
  const a = f.sheets.core.AUDIT.find((x) => x.action === 'import');
  assert.deepEqual(JSON.parse(a.detail), { kind: 'REP', rows: 3, files: 1, results: 2, comp: 11100 });
  assertNoPii(f.sheets.core.AUDIT);
  assert.equal(f.svc.props.get('AR_IPD_VER'), '1');
});

test('REP: notFound lists the AN in full for a view.hn role, and no match when nothing is found', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = stage(f, t, [R('9900009', 'R1', 50)]);
  assert.equal(s.preview.notFound[0].an, '9900009');
  assert.equal(s.preview.matched.n, 0);
});

test('REP: the same file again is dup and changes nothing', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  run(f, t, ROWS);
  const s = stage(f, t, ROWS);
  assert.deepEqual(s.preview.dup, { n: 1, comp: 6100 });
  assert.deepEqual(s.preview.crDup, { n: 0, amount: 0 });
  assert.equal(s.preview.matched.n, 0);
  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.equal(r.results, 0);
  assert.equal(r.cases, 0);
  assert.equal(caseOf(f, '9900001').comp, '6100');
  assert.equal(db(f).RESULTS.length, 2);
  assert.equal(db(f).REFS.length, 1);
  assert.equal(db(f).REFS[0].total_comp, '11100');
  assert.equal(db(f).LOG.length, 2);
});

test('REP: CR already holding the ref is skipped as crDup', () => {
  const f = fake();
  seedAr(f, { results: [{ case_key: '9900001:CR', ref: 'R1', payer: 'UC', comp: 5000 }] });
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = stage(f, t, [R('9900001', 'R1', 10, 5000)]);
  assert.deepEqual(s.preview.crDup, { n: 1, amount: 5000 });
  assert.equal(s.preview.matched.cr, 0);
  assert.equal(s.preview.matched.n, 1);
});

test('REP: new ref after receipt returns the case to unpaid', () => {
  const f = fake({ refs: [{ ref: 'R1', payer: 'UC', n_cases: 1, total_comp: 6100, receipt_no: 'Q1', received_date: '2026-12-01' }] });
  seedAr(f, { results: [{ case_key: '9900001', ref: 'R1', payer: 'UC', comp: 6100 }] });
  db(f).CASES[0].comp = '6100'; db(f).CASES[0].refs = 'R1'; db(f).CASES[0].receipt_no = 'Q1'; db(f).CASES[0].received_date = '2026-12-01';
  const t = loginAs(f, G, 'CLAIM_STAFF');
  run(f, t, [R('9900001', 'R2', 40)]);
  const c = caseOf(f, '9900001');
  assert.deepEqual([c.comp, c.refs, c.receipt_no, c.received_date], ['6140', 'R1|R2', '', '']);
  assert.equal(db(f).REFS.find((x) => x.ref === 'R1').receipt_no, 'Q1');
});

test('REP: missing CR row is crMissing and MAIN still gets comp', () => {
  const f = fake({ cases: [MAIN] });
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = stage(f, t, [R('9900001', 'R1', 6000, 5000)]);
  assert.deepEqual(s.preview.crMissing, { n: 1, amount: 5000 });
  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.equal(r.crMissing, 1);
  assert.equal(caseOf(f, '9900001').comp, '6000');
  assert.equal(db(f).REFS[0].n_cases, '1');
});

test('REP: row validation names the row only', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const importId = ok(api(f, t, 'ar.import.begin', { kind: 'REP', fileNames: ['r.xlsx'], rowCount: 1, meta: { payer: 'UC' } })).importId;
  for (const bad of [R('9900001', 'a|b', 1), R('9900001', '', 1), R('9900001', 'R1', NaN), R('9900001', 'R1', 1, 'x'), R('', 'R1', 1)]) {
    const r = api(f, t, 'ar.import.chunk', { importId, seq: 0, rows: [bad] });
    assert.equal(r.ok, false);
    assert.match(r.error.message, /แถวที่ 1$/);
  }
  assert.equal(api(f, t, 'ar.import.begin', { kind: 'REP', fileNames: ['r.xlsx'], rowCount: 1, meta: { payer: 'ไม่มี' } }).ok, false);
});

test('templates: save, list, signature, validation, delete needs admin', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(ok(api(f, t, 'ar.templates.list')).templates.length, 0);
  const saved = ok(api(f, t, 'ar.templates.save', { name: 'แบบ ก', payer: 'UC', spec: SPEC }));
  assert.equal(saved.signature, 'AN|CR|REP|ชดเชย');
  ok(api(f, t, 'ar.templates.save', { name: 'แบบ ก', payer: 'จ่ายตรง', spec: { ...SPEC, ref: { fixed: true } } }));
  const list = ok(api(f, t, 'ar.templates.list')).templates;
  assert.equal(list.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(list[0])), { name: 'แบบ ก', payer: 'จ่ายตรง', spec: { ...SPEC, ref: { fixed: true } }, updated_at: T0, updated_by: 'claim1' });
  assert.equal(db(f).TEMPLATES[0].signature, 'AN|CR|ชดเชย');
  const bad = (p) => assert.equal(api(f, t, 'ar.templates.save', { name: 'x', payer: 'UC', spec: SPEC, ...p }).error.code, 'INVALID_INPUT');
  bad({ spec: { ...SPEC, comp: [] } });
  bad({ spec: { ...SPEC, ref: { other: 1 } } });
  bad({ spec: { ...SPEC, ref: { col: 'a', fixed: true } } });
  bad({ spec: { ...SPEC, comp: Array(11).fill('c') } });
  bad({ spec: { ...SPEC, an: 'x'.repeat(81) } });
  bad({ payer: 'ไม่มี' });
  bad({ name: '' });
  assert.equal(api(f, t, 'ar.templates.delete', { name: 'แบบ ก' }).error.code, 'FORBIDDEN');
  const adm = loginAs(f, G, 'ADMIN');
  ok(api(f, adm, 'ar.templates.delete', { name: 'แบบ ก' }));
  assert.equal(db(f).TEMPLATES.length, 0);
  assert.deepEqual(f.sheets.core.AUDIT.filter((a) => a.module === 'ar').map((a) => [a.action, a.target]),
    [['template.save', 'แบบ ก'], ['template.save', 'แบบ ก'], ['template.delete', 'แบบ ก']]);
});

const save = (f, t, p) => api(f, t, 'ar.templates.save', { name: 'แบบ ก', payer: 'UC', spec: SPEC, ...p });
const audits = (f) => f.sheets.core.AUDIT.filter((a) => a.module === 'ar').length;

test('templates.save with createOnly: a free name is saved', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const r = ok(save(f, t, { createOnly: true }));
  assert.equal(r.name, 'แบบ ก');
  assert.equal(db(f).TEMPLATES.length, 1);
  assert.equal(db(f).TEMPLATES[0].name, 'แบบ ก');
  assert.equal(audits(f), 1);
});

test('templates.save with createOnly: a taken name is CONFLICT and nothing changes', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  ok(save(f, t));
  const row = JSON.stringify(db(f).TEMPLATES);
  const ver = f.svc.props.get('AR_IPD_VER');
  const nAudit = audits(f);
  const r = save(f, t, { payer: 'จ่ายตรง', spec: { ...SPEC, ref: { fixed: true } }, createOnly: true });
  assert.equal(r.error.code, 'CONFLICT');
  assert.equal(r.error.message, TEMPLATE_NAME_TAKEN); // the web side tells this CONFLICT from a busy lock by this text
  assert.equal(JSON.stringify(db(f).TEMPLATES), row);
  assert.equal(audits(f), nAudit);
  assert.equal(f.svc.props.get('AR_IPD_VER'), ver);
});

test('templates.save with createOnly: a row whose spec does not parse still holds its name', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  db(f).TEMPLATES.push({ name: 'แบบ ก', payer: 'UC', signature: '', spec: '{bad', updated_at: T0, updated_by: 'x' });
  const row = JSON.stringify(db(f).TEMPLATES);
  assert.equal(save(f, t, { createOnly: true }).error.code, 'CONFLICT');
  assert.equal(JSON.stringify(db(f).TEMPLATES), row);
});

test('templates.save without createOnly still replaces a template of that name', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  ok(save(f, t));
  ok(save(f, t, { payer: 'จ่ายตรง' }));
  assert.equal(db(f).TEMPLATES.length, 1);
  assert.equal(db(f).TEMPLATES[0].payer, 'จ่ายตรง');
});

test('void: results voided, cases recomputed, receipt blocks', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const adm = loginAs(f, G, 'ADMIN');
  run(f, t, ROWS);
  run(f, t, [R('9900001', 'R2', 7)]);
  assert.equal(api(f, t, 'ar.refs.void', { ref: 'R1', reason: 'ผิดไฟล์' }).error.code, 'FORBIDDEN');
  assert.equal(api(f, adm, 'ar.refs.void', { ref: 'RX', reason: 'x' }).error.message, 'ไม่พบงวดนี้');
  const v = ok(api(f, adm, 'ar.refs.void', { ref: 'R1', reason: 'ผิดไฟล์' }));
  assert.equal(v.cases, 2);
  assert.deepEqual([caseOf(f, '9900001').comp, caseOf(f, '9900001').refs], ['7', 'R2']);
  assert.deepEqual([caseOf(f, '9900001:CR').comp, caseOf(f, '9900001:CR').refs], ['0', '']);
  const r1 = db(f).REFS.find((x) => x.ref === 'R1');
  assert.deepEqual([r1.n_cases, r1.total_comp, r1.note], ['0', '0', 'ยกเลิกผล']);
  assert.ok(db(f).RESULTS.filter((x) => x.ref === 'R1').every((x) => x.void === 'Y'));
  const lg = db(f).LOG.filter((x) => x.action === 'void');
  assert.deepEqual(lg.map((x) => [x.case_key, x.before, x.after, x.ref, x.reason]),
    [['9900001', '6107', '7', 'R1', 'ผิดไฟล์'], ['9900001:CR', '5000', '0', 'R1', 'ผิดไฟล์']]);
  const a = f.sheets.core.AUDIT.find((x) => x.action === 'void');
  assert.deepEqual([a.module, a.target, a.detail], ['ar', 'R1', '{"cases":2}']);
  // re-import after void is not a dup
  const s = stage(f, t, [R('9900001', 'R1', 1)]);
  assert.equal(s.preview.matched.n, 1);
  assertNoPii(f.sheets.core.AUDIT);
});

test('void: a received ref is a CONFLICT', () => {
  const f = fake({ refs: [{ ref: 'R1', payer: 'UC', n_cases: 1, total_comp: 10, receipt_no: 'Q1', received_date: '2026-12-01' }] });
  const adm = loginAs(f, G, 'ADMIN');
  const r = api(f, adm, 'ar.refs.void', { ref: 'R1', reason: 'x' });
  assert.deepEqual([r.error.code, r.error.message], ['CONFLICT', 'ยกเลิกการลงรับเงินของงวดนี้ก่อน']);
});

test('REP: a commit that fails after RESULTS is repaired by the retry (I1)', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = stage(f, t, [R('9900001', 'R1', 6000, 5000)]);
  f.failAppend.add('REFS');
  let first;
  quietly('ar.import.commit', () => { first = api(f, t, 'ar.import.commit', { importId: s.importId }); });
  assert.equal(first.ok, false);
  f.failAppend.delete('REFS');
  assert.equal(db(f).RESULTS.length, 2);
  assert.equal(db(f).REFS.length, 0);
  assert.equal(caseOf(f, '9900001').comp, '0');
  assert.equal(db(f).IMPORTS[0].state, 'staging');
  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.equal(r.results, 0);
  assert.equal(r.cases, 2);
  assert.deepEqual(db(f).RESULTS.map((x) => [x.case_key, x.ref, x.comp]), [['9900001', 'R1', '6000'], ['9900001:CR', 'R1', '5000']]);
  const ref = db(f).REFS[0];
  assert.deepEqual([db(f).REFS.length, ref.ref, ref.payer, ref.n_cases, ref.total_comp], [1, 'R1', 'UC', '2', '11000']);
  assert.deepEqual([caseOf(f, '9900001').comp, caseOf(f, '9900001').refs], ['6000', 'R1']);
  assert.deepEqual([caseOf(f, '9900001:CR').comp, caseOf(f, '9900001:CR').refs], ['5000', 'R1']);
  assert.deepEqual(db(f).LOG.map((x) => [x.case_key, x.action, x.before, x.after, x.ref]),
    [['9900001', 'result', '0', '6000', 'R1'], ['9900001:CR', 'result', '0', '5000', 'R1']]);
  assert.equal(db(f).IMPORTS[0].state, 'done');
});

test('REP: a refused CASES write is repaired by the retry too (I1)', () => {
  const f = fake();
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = stage(f, t, [R('9900001', 'R1', 6000)]);
  const store = f.svc.store;
  f.svc.store = (name) => {
    const st = store(name);
    return { ...st, patchMany: (sheet, ...a) => { if (sheet === 'CASES') throw new Error('patch failed'); return st.patchMany(sheet, ...a); } };
  };
  quietly('ar.import.commit', () => { assert.equal(api(f, t, 'ar.import.commit', { importId: s.importId }).ok, false); });
  f.svc.store = store;
  assert.equal(db(f).REFS[0].n_cases, '1');
  ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.equal(db(f).RESULTS.length, 1);
  assert.deepEqual([caseOf(f, '9900001').comp, caseOf(f, '9900001').refs], ['6000', 'R1']);
  assert.equal(db(f).REFS.length, 1);
});

test('REP preview warns (counts only) when a ref in the file is already received (M10)', () => {
  const f = fake({ refs: [{ ref: 'R1', payer: 'UC', n_cases: 1, total_comp: 10, receipt_no: 'Q1', received_date: '2026-12-01' }] });
  seedAr(f, { cases: [{ ...MAIN, case_key: '9900002', case_id: 'cccccccccccc', an: '9900002' }] });
  const t = loginAs(f, G, 'CLAIM_STAFF');
  const s = stage(f, t, [R('9900001', 'R1', 100), R('9900002', 'R1', 50), R('9900001', 'R2', 7), R('9900009', 'R1', 1)]);
  assert.deepEqual(s.preview.received, { refs: 1, cases: 2 });
  assertNoPii(s.preview.received);
  const r = ok(api(f, t, 'ar.import.commit', { importId: s.importId }));
  assert.equal(r.results, 3);
  assert.equal(caseOf(f, '9900002').receipt_no, 'Q1');
});
