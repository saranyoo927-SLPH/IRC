import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call, seedDmis, importRep } from '../helpers/dmis.js';
import { PEOPLE, REPS } from '../fixtures/dmis/reps.js';

const { ctx: G } = loadGas();

const T0 = '2026-12-15T10:00:00+07:00';
const BUSY = { code: 'CONFLICT', message: 'มีการนำเข้าไฟล์อยู่ กรุณารอสักครู่แล้วลองใหม่' };

// A fresh fake with the setup seed (8 FUNDS, 8 unfixable DENY_CODES) and no REP.
function fake(opts = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, ...opts });
  seedDmis(f, G, []);
  return f;
}
const repNo = (k) => REPS[k].rep.rep_no;
const auditRows = (f, action) => f.sheets.core.AUDIT.filter((a) => a.action === action);
const caseOf = (f, person, item) => f.sheets.dmis.CASES.find((c) => c.pid === PEOPLE[person].pid && c.item === item);
const repRows = (f, k) => f.sheets.dmis.REPS.filter((r) => r.rep_no === repNo(k));
const itemsOf = (f, fund, k) => (f.sheets.dmis['ITEMS_' + fund] || []).filter((r) => r.rep_no === repNo(k));
const aggOf = (f, k) => f.sheets.dmis.AGG.filter((r) => r.rep_no === repNo(k));
const guard = (f) => { const g = f.svc.props.get('DMIS_IMPORT_ACTIVE'); return g ? JSON.parse(g) : null; };
const beginParams = (def, extra = {}) => ({
  rep: def.rep, denyCodes: def.denyCodes, fileName: def.rep.rep_no + '.xls', rowCount: def.items.length, ...extra,
});
const begin = (f, tok, def, extra) => call(f, G, tok, 'dmis.importBegin', beginParams(def, extra));
const chunk = (f, tok, importId, seq, rows) => call(f, G, tok, 'dmis.importChunk', { importId, seq, rows });
const commit = (f, tok, importId) => call(f, G, tok, 'dmis.importCommit', { importId });
const importOk = (f, tok, k) => {
  const r = importRep(f, G, tok, REPS[k]);
  assert.equal(r.ok, true, 'import ' + k + ': ' + JSON.stringify(r.error));
  return r.data;
};
const normCases = (rows) => plain(rows).map(({ case_id, ...rest }) => rest).sort((a, b) => (a.case_key < b.case_key ? -1 : 1));

// Task 5's reference state: A, B, C, D seeded straight into the sheets and recomputed.
function referenceCases() {
  const r = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedDmis(r, G, ['A', 'B', 'C', 'D']);
  ['DMTB', 'DNAP'].forEach((fund) => {
    const keys = [...new Set(r.sheets.dmis['ITEMS_' + fund].map((x) => x.case_key))];
    r.svc.lock.withLock(() => G.dmisRecomputeCases_(r.svc, fund, keys, 'import', 'tester'));
  });
  return r.sheets.dmis.CASES;
}

test('happy path A, B, C, D in chunks of 2', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const mark = f.appendLog.length;
  const res = ['A', 'B', 'C', 'D'].map((k) => importOk(f, claim, k));
  assert.deepEqual(res, [
    { repNo: repNo('A'), fund: 'DMTB', rowCount: 4, cases: { total: 2, opened: 2, paid: 0, changed: 2 }, capacityWarn: false },
    { repNo: repNo('B'), fund: 'DMTB', rowCount: 3, cases: { total: 3, opened: 1, paid: 1, changed: 2 }, capacityWarn: false },
    { repNo: repNo('C'), fund: 'DMTB', rowCount: 3, cases: { total: 2, opened: 1, paid: 1, changed: 2 }, capacityWarn: false },
    { repNo: repNo('D'), fund: 'DNAP', rowCount: 2, cases: { total: 1, opened: 1, paid: 0, changed: 1 }, capacityWarn: false },
  ]);
  // Every sheet write ran inside the action's own svc.lock.withLock (the store's lock nests in it).
  const writes = f.appendLog.slice(mark);
  assert.ok(writes.length > 0);
  assert.ok(writes.every((w) => w.held && w.depth >= 2), JSON.stringify(writes.filter((w) => w.depth < 2)));

  const db = f.sheets.dmis;
  assert.equal(db.REPS.length, 4);
  assert.ok(db.REPS.every((r) => r.state === 'active'));
  assert.equal(db.ITEMS_DMTB.length, 10);
  assert.equal(db.ITEMS_DNAP.length, 2);

  const c = repRows(f, 'C')[0];
  assert.match(c.import_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(plain(c), {
    rep_no: repNo('C'), fund: 'DMTB', period: 'งวดทดสอบ 1', rep_date: '2026-10-31', fy: '2570', rep_month: '2026-10', hcode: '11069',
    normal_claim_n: '3', normal_claim: '420', normal_pay_n: '2', normal_pay: '320', normal_deny_n: '1', normal_deny: '100',
    appeal_orig_claim_n: '0', appeal_orig_claim: '0', appeal_orig_pay_n: '0', appeal_orig_pay: '0',
    appeal_new_claim_n: '0', appeal_new_claim: '0', appeal_new_pay_n: '0', appeal_new_pay: '0',
    appeal_add_n: '0', appeal_add: '0', appeal_recall_n: '0', appeal_recall: '0',
    row_count: '3', file_name: 'DMTB69103100902.xls', state: 'active', import_id: c.import_id,
    imported_at: T0, imported_by: 'claim1', chunks_done: '0,1', rows_received: '3',
  });
  const cItems = itemsOf(f, 'DMTB', 'C');
  assert.equal(cItems.length, 3);
  assert.ok(cItems.every((r) => r.import_id === c.import_id));
  assert.deepEqual(cItems.map((r) => r.case_key), REPS.C.items.map((it) => G.dmisCaseKey_('DMTB', it.pid, it.service_date, it.item)));
  assert.equal(cItems[0].claim, '300');
  assert.equal(cItems[0].trans_id, REPS.C.items[0].trans_id);

  // CASES equal Task 5's first test (A, B, C, D seeded and recomputed at once).
  assert.deepEqual(normCases(db.CASES), normCases(referenceCases()));
  const p2 = caseOf(f, 'P2', 'ค่ายา');
  assert.equal(p2.state, 'PAID'); assert.equal(p2.resubmit_count, '1'); assert.equal(p2.recovered_amount, '300');
  assert.equal(p2.paid_rep, repNo('C')); assert.equal(p2.deny_rep_dates, '2026-08-31,2026-09-15');
  assert.equal(caseOf(f, 'P3', 'ค่าบริการ').state, 'PAID');
  assert.equal(caseOf(f, 'P4', 'ค่ายา').state, 'NO_ACTION');
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');
  assert.equal(p1.state, 'TODO'); assert.equal(p1.deadline_date, '2027-09-27');
  assert.equal(db.CASES.filter((x) => x.fund === 'DNAP').length, 1);
  assert.equal(db.CASES.length, 5);
  assert.ok(db.CASE_LOG.every((l) => l.source === 'import' && l.username === 'claim1'));

  // AGG of C, dimension status: ชดเชย n2 claim 320 pay 320 / ไม่ชดเชย n1 claim 100 deny 100.
  const agg = aggOf(f, 'C');
  assert.equal(agg.length, 8);
  const base = { rep_no: repNo('C'), fund: 'DMTB', fy: '2570', rep_month: '2026-10', dimension: 'status' };
  assert.deepEqual(plain(agg.filter((r) => r.dimension === 'status')), [
    { ...base, key: 'ชดเชย', n: '2', claim: '320', pay: '320', deny: '0' },
    { ...base, key: 'ไม่ชดเชย', n: '1', claim: '100', pay: '0', deny: '100' },
  ]);
  assert.equal(db.AGG.length, aggOf(f, 'A').length + aggOf(f, 'B').length + 8 + aggOf(f, 'D').length);

  const audits = auditRows(f, 'import');
  assert.equal(audits.length, 4);
  assert.deepEqual(audits.map((a) => [a.username, a.module, a.target, JSON.parse(a.detail)]), [
    ['claim1', 'dmis', repNo('A'), { fund: 'DMTB', rows: 4 }],
    ['claim1', 'dmis', repNo('B'), { fund: 'DMTB', rows: 3 }],
    ['claim1', 'dmis', repNo('C'), { fund: 'DMTB', rows: 3 }],
    ['claim1', 'dmis', repNo('D'), { fund: 'DNAP', rows: 2 }],
  ]);
  assert.equal(f.svc.props.get('DMIS_VER'), '4');
  assert.equal(db.FUNDS.length, 8);
  assert.equal(guard(f), null);
  assert.equal(db.IMPORTS.length, 4);
  assert.ok(db.IMPORTS.every((r) => r.result === 'ok' && r.finished_at === T0 && r.username === 'claim1'));
});

test('precheck: new / duplicate / stale', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const viewer = loginAs(f, G, 'VIEWER');
  importOk(f, claim, 'A');
  assert.equal(begin(f, claim, REPS.B).ok, true);
  const pre = (tok, repNos) => call(f, G, tok, 'dmis.precheck', { repNos });
  const r = pre(claim, [repNo('A'), repNo('B'), repNo('C')]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, {
    results: { [repNo('A')]: 'duplicate', [repNo('B')]: 'stale', [repNo('C')]: 'new' },
    hcode: '11069',
  });
  const many = (n) => Array.from({ length: n }, (_, i) => 'DMTB690831' + String(i).padStart(5, '0'));
  assert.equal(pre(claim, many(101)).error.code, 'INVALID_INPUT');
  assert.equal(Object.keys(pre(claim, many(100)).data.results).length, 100);
  [[], 'DMTB69083100901', ['DMTB6908310090'], ['DMTB69023000901'], [5], undefined]
    .forEach((x) => assert.equal(pre(claim, x).error.code, 'INVALID_INPUT', JSON.stringify(x)));
  assert.equal(pre(viewer, [repNo('A')]).error.code, 'FORBIDDEN');

  // The hospital code comes from SETTINGS dmis.hcode when that row exists.
  f.sheets.core.SETTINGS.push({ key: 'dmis.hcode', value: '10999', updated_at: T0, updated_by: 'admin1' });
  assert.equal(pre(claim, [repNo('C')]).data.hcode, '10999');
  assert.equal(G.dmisHcode_(f.svc), '10999');
});

test('chunk resend is idempotent; out-of-range rows rejected', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const items = REPS.C.items;
  const id = begin(f, claim, REPS.C).data.importId;
  assert.deepEqual(chunk(f, claim, id, 0, items.slice(0, 2)).data, { received: 2, duplicate: false });
  const mark = f.appendLog.length;
  assert.deepEqual(chunk(f, claim, id, 0, items.slice(0, 2)).data, { received: 2, duplicate: true });
  assert.equal(f.appendLog.length, mark);
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 2);

  // More rows than row_count: refused, nothing written.
  assert.equal(chunk(f, claim, id, 1, [items[2], items[0]]).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 2);
  assert.deepEqual([repRows(f, 'C')[0].chunks_done, repRows(f, 'C')[0].rows_received], ['0', '2']);

  // A bad row is named by its number in the file only (seq × 500 + i + 1), never by PID or name.
  const bad = chunk(f, claim, id, 1, [{ ...items[2], status: 'x' }]);
  assert.deepEqual(bad.error, { code: 'INVALID_INPUT', message: 'แถวที่ 501: สถานะต้องเป็น ชดเชย หรือ ไม่ชดเชย' });
  const wrongRep = chunk(f, claim, id, 1, [{ ...items[2], rep_no: repNo('A') }]);
  assert.deepEqual(wrongRep.error, { code: 'INVALID_INPUT', message: 'แถวที่ 501: เลข REP ไม่ตรงกับชุดที่ส่ง' });
  [bad, wrongRep].forEach((x) => {
    const s = JSON.stringify(x);
    [PEOPLE.P4.pid, PEOPLE.P4.name, items[2].trans_id].forEach((p) => assert.equal(s.includes(p), false));
  });

  [[-1, [items[2]]], [1000, [items[2]]], [1.5, [items[2]]], ['1', [items[2]]], [1, []], [1, items[2]],
    [1, Array(501).fill(items[2])]]
    .forEach(([seq, rows]) => assert.equal(chunk(f, claim, id, seq, rows).error.code, 'INVALID_INPUT', String(seq)));
  assert.equal(chunk(f, claim, 'nope', 1, [items[2]]).error.code, 'INVALID_INPUT');
  assert.equal(chunk(f, claim, 5, 1, [items[2]]).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 2);

  assert.deepEqual(chunk(f, claim, id, 1, [items[2]]).data, { received: 3, duplicate: false });
  assert.deepEqual(chunk(f, claim, id, 1, [items[2]]).data, { received: 3, duplicate: true });
  assert.equal(commit(f, claim, id).ok, true);
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 3);
  // Once committed the import is closed: late chunks and a second commit find nothing to add to.
  assert.equal(chunk(f, claim, id, 2, [items[2]]).error.code, 'INVALID_INPUT');
  assert.equal(commit(f, claim, id).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 3);
  assert.equal(f.svc.props.get('DMIS_VER'), '1');
});

test('dead import never shows and re-import starts clean', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  importOk(f, claim, 'A');
  importOk(f, claim, 'B');
  const casesBefore = plain(f.sheets.dmis.CASES);
  const logBefore = f.sheets.dmis.CASE_LOG.length;
  // The browser closes after the first chunk; chunk 0 holds C's payment for P2 ค่ายา.
  const dead = begin(f, claim, REPS.C).data.importId;
  assert.equal(chunk(f, claim, dead, 0, REPS.C.items.slice(0, 2)).ok, true);
  assert.equal(call(f, G, claim, 'dmis.precheck', { repNos: [repNo('C')] }).data.results[repNo('C')], 'stale');
  assert.deepEqual(plain(f.sheets.dmis.CASES), casesBefore);
  assert.equal(f.sheets.dmis.CASE_LOG.length, logBefore);
  assert.equal(caseOf(f, 'P2', 'ค่ายา').state, 'TODO');
  assert.equal(aggOf(f, 'C').length, 0);
  assert.equal(f.svc.props.get('DMIS_VER'), '2');

  importOk(f, claim, 'C');
  const reps = repRows(f, 'C');
  assert.equal(reps.length, 1);
  assert.equal(reps[0].state, 'active');
  assert.notEqual(reps[0].import_id, dead);
  const cItems = itemsOf(f, 'DMTB', 'C');
  assert.equal(cItems.length, 3);
  assert.ok(cItems.every((r) => r.import_id === reps[0].import_id));
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 10);
  assert.equal(f.sheets.dmis.ITEMS_DMTB.filter((r) => r.import_id === dead).length, 0);
  assert.equal(aggOf(f, 'C').length, 8);
  assert.equal(caseOf(f, 'P2', 'ค่ายา').state, 'PAID');
  assert.equal(f.svc.props.get('DMIS_VER'), '3');
});

test('duplicate active REP → CONFLICT; concurrent importer → CONFLICT; stale guard taken over', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const admin = loginAs(f, G, 'ADMIN');
  const a = begin(f, claim, REPS.A).data.importId;
  assert.deepEqual(guard(f), { importId: a, username: 'claim1', at: T0 });
  assert.deepEqual(begin(f, admin, REPS.B).error, BUSY);
  assert.equal(repRows(f, 'B').length, 0);
  assert.equal(f.sheets.dmis.IMPORTS.length, 1);

  // A chunk renews the guard; it goes stale only after 600 seconds without activity.
  f.setNow('2026-12-15T10:09:00+07:00');
  assert.equal(chunk(f, claim, a, 0, REPS.A.items.slice(0, 2)).ok, true);
  assert.deepEqual(guard(f), { importId: a, username: 'claim1', at: '2026-12-15T10:09:00+07:00' });
  f.setNow('2026-12-15T10:19:00+07:00');
  assert.deepEqual(begin(f, admin, REPS.B).error, BUSY);
  f.setNow('2026-12-15T10:20:00+07:00');
  const b = begin(f, admin, REPS.B);
  assert.equal(b.ok, true);
  assert.deepEqual(guard(f), { importId: b.data.importId, username: 'admin1', at: '2026-12-15T10:20:00+07:00' });

  // The overtaken import cannot write while the new one is live.
  assert.deepEqual(chunk(f, claim, a, 1, REPS.A.items.slice(2)).error, BUSY);
  assert.deepEqual(commit(f, claim, a).error, BUSY);
  assert.equal(itemsOf(f, 'DMTB', 'A').length, 2);
  assert.equal(repRows(f, 'A')[0].state, 'importing');

  REPS.B.items.forEach((it, i) => assert.equal(chunk(f, admin, b.data.importId, i, [it]).ok, true));
  assert.equal(commit(f, admin, b.data.importId).ok, true);
  assert.equal(guard(f), null);

  // An active REP is never imported twice.
  const dup = { code: 'CONFLICT', message: 'REP DMTB69091500901 นำเข้าแล้ว' };
  assert.deepEqual(begin(f, admin, REPS.B).error, dup);
  assert.deepEqual(begin(f, claim, REPS.B).error, dup);
  assert.equal(repRows(f, 'B').length, 1);
  assert.equal(itemsOf(f, 'DMTB', 'B').length, 3);
  assert.equal(guard(f), null);

  // The same user may begin again over a live guard of their own; the stale A is cleaned first.
  const a2 = begin(f, claim, REPS.A).data.importId;
  assert.equal(begin(f, claim, REPS.C).ok, true);
  assert.equal(guard(f).username, 'claim1');
  assert.equal(itemsOf(f, 'DMTB', 'A').length, 0);
  assert.equal(repRows(f, 'A')[0].import_id, a2);
  importOk(f, claim, 'A');
  assert.equal(repRows(f, 'A').length, 1);
  assert.equal(itemsOf(f, 'DMTB', 'A').length, 4);
  assert.deepEqual(f.sheets.dmis.REPS.map((r) => [r.rep_no, r.state]),
    [[repNo('B'), 'active'], [repNo('C'), 'importing'], [repNo('A'), 'active']]);
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 7);
});

test('commit with missing rows → INVALID_INPUT and stays importing', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  importOk(f, claim, 'A');
  importOk(f, claim, 'B');
  const before = plain(f.sheets.dmis.CASES);
  const id = begin(f, claim, REPS.C).data.importId;
  assert.equal(chunk(f, claim, id, 0, REPS.C.items.slice(0, 2)).ok, true);
  const missing = { code: 'INVALID_INPUT', message: 'ข้อมูลไม่ครบ ได้ 2 จาก 3 แถว กรุณานำเข้าใหม่' };
  assert.deepEqual(commit(f, claim, id).error, missing);
  const check = () => {
    assert.equal(repRows(f, 'C')[0].state, 'importing');
    assert.deepEqual(plain(f.sheets.dmis.CASES), before);
    assert.equal(aggOf(f, 'C').length, 0);
    assert.equal(auditRows(f, 'import').length, 2);
    assert.equal(f.svc.props.get('DMIS_VER'), '2');
    assert.equal(guard(f).importId, id);
    assert.equal(f.sheets.dmis.IMPORTS.find((r) => r.import_id === id).result, '');
  };
  check();
  // rows_received says complete but ITEMS holds fewer rows (an append that was lost): still refused.
  f.sheets.dmis.REPS.find((r) => r.rep_no === repNo('C')).rows_received = '3';
  assert.deepEqual(commit(f, claim, id).error, missing);
  check();
  assert.equal(commit(f, claim, '').error.code, 'INVALID_INPUT');
});

test('new fund code from file: FUNDS row and ITEMS sheet created', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const clone = (k, no) => {
    const def = structuredClone(REPS[k]);
    def.rep.rep_no = no;
    def.rep.fund = 'DXYZ';
    def.items.forEach((it) => { it.rep_no = no; });
    return def;
  };
  const r = importRep(f, G, claim, clone('C', 'DXYZ69103100906'));
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.fund, 'DXYZ');
  const db = f.sheets.dmis;
  assert.deepEqual(plain(db.FUNDS.filter((x) => x.code === 'DXYZ')), [
    { code: 'DXYZ', name_th: 'DXYZ', description: '', icon: 'folder', deadline_days: '', assignee: '', sort: '999', active: 'Y' },
  ]);
  assert.equal(db.FUNDS.length, 9);
  assert.ok(Array.isArray(db.ITEMS_DXYZ));
  assert.equal(db.ITEMS_DXYZ.length, 3);
  assert.ok(db.ITEMS_DXYZ.every((x) => x.case_key.startsWith('DXYZ|')));
  const cases = db.CASES.filter((c) => c.fund === 'DXYZ');
  assert.deepEqual(cases.map((c) => [c.item, c.state, c.deadline_date]), [['ค่าบริการ', 'TODO', '']]);

  assert.equal(importRep(f, G, claim, clone('F', 'DXYZ69121000907')).ok, true);
  assert.equal(db.FUNDS.length, 9);
  assert.equal(db.ITEMS_DXYZ.length, 4);
});

test('deny codes are unique by code across funds; an existing row only gets an empty description filled', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const codes = () => f.sheets.dmis.DENY_CODES;
  const rowsOf = (code) => codes().filter((x) => x.code === code);
  importOk(f, claim, 'A');
  assert.equal(codes().length, 12);
  assert.deepEqual(plain(rowsOf('TB301')), [
    { code: 'TB301', fund: 'DMTB', description: 'ข้อมูลไม่ครบ', fixable: 'Y', first_seen_rep: repNo('A'), updated_by: 'import' },
  ]);
  assert.deepEqual(plain(rowsOf('KT099')), [
    { code: 'KT099', fund: '', description: 'กองทุนอื่นจ่าย', fixable: 'N', first_seen_rep: '', updated_by: 'setup' },
  ]);
  assert.deepEqual(plain(rowsOf('TB104')).map((x) => [x.description, x.fixable]), [['เคยจ่ายแล้ว', 'N']]);

  // A REP whose codes contain KT099 adds no row, and KT099 stays unfixable: P4's case is NO_ACTION.
  rowsOf('TB301')[0].description = 'แก้โดยผู้ดูแล';
  importOk(f, claim, 'B');
  assert.equal(rowsOf('KT099').length, 1);
  assert.equal(rowsOf('KT099')[0].fixable, 'N');
  assert.equal(caseOf(f, 'P4', 'ค่ายา').state, 'NO_ACTION');
  assert.equal(rowsOf('TB301')[0].description, 'แก้โดยผู้ดูแล');
  // A REP of another fund with the same codes adds nothing either.
  importOk(f, claim, 'D');
  assert.equal(codes().length, 12);
  assert.equal(rowsOf('NA040')[0].fund, 'DMTB');

  // With no seed rows, a new code from the unfixable default list starts as 'N'; repeats in one file count once.
  const g = fake();
  g.sheets.dmis.DENY_CODES.length = 0;
  const tok = loginAs(g, G, 'CLAIM_STAFF');
  const def = structuredClone(REPS.A);
  def.denyCodes.push({ code: 'TB301', description: 'ซ้ำ' });
  assert.equal(importRep(g, G, tok, def).ok, true);
  assert.deepEqual(g.sheets.dmis.DENY_CODES.map((x) => [x.code, x.fixable, x.description]), [
    ['TB104', 'N', 'เคยจ่ายแล้ว'], ['TB301', 'Y', 'ข้อมูลไม่ครบ'], ['TB305', 'Y', 'ไม่พบผลตรวจ'],
    ['TB332', 'Y', 'ส่งข้อมูลซ้ำซ้อน'], ['KT099', 'N', 'กองทุนอื่นจ่าย'], ['NA040', 'Y', 'ไม่พบการลงทะเบียน'],
  ]);
});

test('deleteRep (admin only) recomputes cases', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const admin = loginAs(f, G, 'ADMIN');
  ['A', 'B', 'C'].forEach((k) => importOk(f, claim, k));
  const tb = caseOf(f, 'P1', 'ค่าบริการ');
  assert.equal(tb.last_code, 'TB332');
  const del = (tok, no) => call(f, G, tok, 'dmis.deleteRep', { repNo: no });
  assert.equal(del(claim, repNo('C')).error.code, 'FORBIDDEN');
  assert.equal(repRows(f, 'C').length, 1);

  const r = del(admin, repNo('C'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, { repNo: repNo('C'), removedRows: 3, cases: { total: 1, opened: 1, paid: 0, changed: 1, removed: 1 } });
  const p2 = caseOf(f, 'P2', 'ค่ายา');
  assert.equal(p2.state, 'TODO'); assert.equal(p2.failed_n, '1'); assert.equal(p2.paid_rep, '');
  assert.equal(f.sheets.dmis.CASES.find((c) => c.case_id === tb.case_id), undefined);
  assert.deepEqual(f.sheets.dmis.CASE_LOG.slice(-2).map((l) => [l.source, l.username]).sort(),
    [['delete', 'admin1'], ['delete', 'admin1']]);
  assert.equal(repRows(f, 'C').length, 0);
  assert.equal(itemsOf(f, 'DMTB', 'C').length, 0);
  assert.equal(f.sheets.dmis.ITEMS_DMTB.length, 7);
  assert.equal(aggOf(f, 'C').length, 0);
  assert.ok(aggOf(f, 'A').length > 0);
  const audits = auditRows(f, 'delete');
  assert.equal(audits.length, 1);
  assert.deepEqual([audits[0].username, audits[0].module, audits[0].target, JSON.parse(audits[0].detail)],
    ['admin1', 'dmis', repNo('C'), { fund: 'DMTB', rows: 3 }]);
  assert.equal(f.svc.props.get('DMIS_VER'), '4');

  assert.deepEqual(del(admin, repNo('C')).error, { code: 'INVALID_INPUT', message: 'ไม่พบ REP นี้' });
  ['DMTB123', '', 5, undefined].forEach((x) => assert.equal(del(admin, x).error.code, 'INVALID_INPUT', String(x)));
  assert.equal(f.svc.props.get('DMIS_VER'), '4');

  // A deleted REP can be imported again.
  importOk(f, claim, 'C');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').state, 'PAID');

  // An importing REP whose import is live cannot be deleted; once its guard is stale it can, and the guard goes.
  const d = begin(f, claim, REPS.D).data.importId;
  assert.equal(chunk(f, claim, d, 0, REPS.D.items).ok, true);
  assert.deepEqual(del(admin, repNo('D')).error, { code: 'CONFLICT', message: 'REP นี้กำลังนำเข้าอยู่ กรุณารอสักครู่แล้วลองใหม่' });
  assert.equal(f.sheets.dmis.ITEMS_DNAP.length, 2);
  f.setNow('2026-12-15T10:11:00+07:00');
  const s = del(admin, repNo('D'));
  assert.deepEqual(s.data, { repNo: repNo('D'), removedRows: 2, cases: { total: 0, opened: 0, paid: 0, changed: 0, removed: 0 } });
  assert.equal(guard(f), null);
  assert.equal(repRows(f, 'D').length, 0);
  assert.equal(f.sheets.dmis.ITEMS_DNAP.length, 0);
  assert.equal(auditRows(f, 'delete').length, 2);
  assert.equal(f.svc.props.get('DMIS_VER'), '6');
});

test('wrong hcode and REP number/date mismatch rejected at begin', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const rep = (patch) => ({ ...REPS.C.rep, ...patch });
  const err = (extra) => begin(f, claim, REPS.C, extra).error;
  const invalid = (message) => ({ code: 'INVALID_INPUT', message });
  assert.deepEqual(err({ rep: rep({ hcode: '10999' }) }), invalid('รหัสหน่วยบริการในไฟล์ไม่ตรงกับที่ตั้งไว้'));
  assert.deepEqual(err({ rep: rep({ rep_date: '2026-10-30' }) }), invalid('วันที่ REP ไม่ตรงกับเลข REP'));
  assert.deepEqual(err({ rowCount: 2 }), invalid('จำนวนแถวไม่ตรงกับข้อมูล REP'));
  assert.deepEqual(err({ rowCount: '3' }), invalid('จำนวนแถวไม่ตรงกับข้อมูล REP'));
  const badCodes = invalid('รหัสไม่ชดเชยในไฟล์ไม่ถูกต้อง');
  [[{ code: 'tb104', description: '' }], [{ code: 'TB104', description: 'x'.repeat(301) }], [{ code: 'TB1040000000X' }],
    [null], Array(501).fill({ code: 'TB104', description: '' }), 'TB104', undefined]
    .forEach((dc) => assert.deepEqual(err({ denyCodes: dc }), badCodes, JSON.stringify(dc)));
  [{ rep: rep({ rep_no: 'XX' }) }, { rep: undefined }, { rep: [] }, { fileName: 5 }, { rep: rep({ normal_pay: 'x' }) }]
    .forEach((x) => assert.equal(err(x).code, 'INVALID_INPUT', JSON.stringify(x)));
  // Nothing was written by any refused begin.
  assert.equal(f.sheets.dmis.REPS.length, 0);
  assert.equal(f.sheets.dmis.IMPORTS.length, 0);
  assert.equal(f.sheets.dmis.ITEMS_DMTB, undefined);
  assert.equal(f.sheets.dmis.DENY_CODES.length, 8);
  assert.equal(guard(f), null);

  // The expected hospital code is the SETTINGS row when there is one.
  f.sheets.core.SETTINGS.push({ key: 'dmis.hcode', value: '10999', updated_at: T0, updated_by: 'admin1' });
  assert.deepEqual(err({}), invalid('รหัสหน่วยบริการในไฟล์ไม่ตรงกับที่ตั้งไว้'));
  // The file name keeps its base name only, at most 200 characters.
  const long = 'C:\\fakepath\\' + 'ก'.repeat(300) + '.xls';
  assert.equal(begin(f, claim, REPS.C, { rep: rep({ hcode: '10999' }), fileName: long }).ok, true);
  const row = repRows(f, 'C')[0];
  assert.equal(row.hcode, '10999');
  assert.equal(row.file_name, 'ก'.repeat(200));
  assert.equal(f.sheets.dmis.IMPORTS[0].files, 'ก'.repeat(200));
  assert.equal(begin(f, claim, REPS.C, { rep: rep({ hcode: '10999' }), fileName: '/tmp/x/DMTB69103100902.xlsx' }).ok, true);
  assert.equal(repRows(f, 'C')[0].file_name, 'DMTB69103100902.xlsx');
});

test('imports.list shows imports of active REPs only, and stale REPs', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const exec = loginAs(f, G, 'EXECUTIVE');
  importOk(f, claim, 'A');
  const aId = repRows(f, 'A')[0].import_id;
  f.setNow('2026-12-15T10:05:00+07:00');
  begin(f, claim, REPS.B);
  const list = () => call(f, G, claim, 'dmis.imports.list', {}).data;
  assert.deepEqual(list().imports, [
    { import_id: aId, username: 'claim1', rep_no: repNo('A'), fund: 'DMTB', files: 'DMTB69083100901.xls',
      started_at: T0, finished_at: T0, result: 'ok', row_count: 4 },
  ]);
  const stale = { rep_no: repNo('B'), fund: 'DMTB', imported_at: '2026-12-15T10:05:00+07:00', imported_by: 'claim1' };
  assert.deepEqual(list().stale, [{ ...stale, live: true }]);
  // No activity for more than 600 seconds: it stopped.
  f.setNow('2026-12-15T10:15:01+07:00');
  assert.deepEqual(list().stale, [{ ...stale, live: false }]);
  assert.equal(call(f, G, exec, 'dmis.imports.list', {}).error.code, 'FORBIDDEN');

  // Newest 200 of the active ones: rows of unknown (deleted) imports do not use up the limit.
  const active = repRows(f, 'A')[0];
  for (let i = 0; i < 250; i++) {
    f.sheets.dmis.REPS.push({ ...active, rep_no: 'r' + i, import_id: 'x' + i });
    f.sheets.dmis.IMPORTS.push({ import_id: 'x' + i, username: 'claim1', started_at: T0, finished_at: T0, files: 'f.xls',
      result: 'ok', rep_no: 'r' + i, fund: 'DMTB', row_count: '4' });
  }
  for (let i = 0; i < 250; i++) f.sheets.dmis.IMPORTS.push({ import_id: 'gone' + i, rep_no: repNo('C'), result: 'ok' });
  const many = list().imports;
  assert.equal(many.length, 200);
  assert.equal(many[0].import_id, 'x249');
  assert.equal(many[199].import_id, 'x50');
});

test('imports.list drops a deleted REP; after a new import it is listed once', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const admin = loginAs(f, G, 'ADMIN');
  const list = () => call(f, G, claim, 'dmis.imports.list', {}).data.imports;
  importOk(f, claim, 'A');
  assert.equal(call(f, G, admin, 'dmis.deleteRep', { repNo: repNo('A') }).ok, true);
  assert.deepEqual(list(), []);
  importOk(f, claim, 'A');
  assert.deepEqual(list().map((r) => r.import_id), [repRows(f, 'A')[0].import_id]);
});

test('capacityWarn follows cellCount', () => {
  const f = fake({ cellCountOverride: 8000000 });
  assert.equal(importOk(f, loginAs(f, G, 'CLAIM_STAFF'), 'C').capacityWarn, true);
  const g = fake({ cellCountOverride: 7999999 });
  assert.equal(importOk(g, loginAs(g, G, 'CLAIM_STAFF'), 'C').capacityWarn, false);
});

test('permissions: import actions need dmis.import, deleteRep needs admin', () => {
  const f = fake();
  const toks = { VIEWER: loginAs(f, G, 'VIEWER'), EXECUTIVE: loginAs(f, G, 'EXECUTIVE'), AUDITOR: loginAs(f, G, 'AUDITOR') };
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const p = { repNos: [repNo('A')], ...beginParams(REPS.A), importId: 'x', seq: 0, rows: [REPS.A.items[0]], repNo: repNo('A') };
  const actions = ['dmis.precheck', 'dmis.importBegin', 'dmis.importChunk', 'dmis.importCommit', 'dmis.imports.list', 'dmis.deleteRep'];
  actions.forEach((a) => {
    assert.equal(call(f, G, undefined, a, p).error.code, 'AUTH_REQUIRED', a);
    Object.entries(toks).forEach(([role, tok]) => assert.equal(call(f, G, tok, a, p).error.code, 'FORBIDDEN', a + ' ' + role));
  });
  assert.equal(call(f, G, claim, 'dmis.deleteRep', p).error.code, 'FORBIDDEN');
  assert.equal(f.sheets.dmis.REPS.length, 0);
});
