import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { seedAr, assertNoPii, AR_PII } from '../helpers/ar.js';

const { ctx: G, ev } = loadGas();

const T0 = '2026-12-15T10:00:00+07:00';
const AR_UNMAPPED = ev('AR_UNMAPPED');
const CR_RIGHT = 'กองทุนย่อยCENTRAL REIMBURSE';
const PRB_RIGHT = '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)';
const BUSY = 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่';
const ONCE = 'ทะเบียนมีข้อมูลแล้ว ย้ายทะเบียนเดิมได้ครั้งเดียว';
const GUARD = 'AR_IMPORT_IPD';
// The synthetic ANs below join AR_PII: no error message or AUDIT row may carry any of them.
const PII = [...AR_PII, '9900001', '9900002', '9900003', '9900004', '9900005'];

const MAPPING = [
  { right_name: 'UC ใน จังหวัด', group: 'UC', ar_account: '1102', rev_account: '4101' },
  { right_name: 'ประกันสังคม', group: 'SSS', ar_account: '1103', rev_account: '4102' },
];
const ROWS = [
  { an: '9900001', hn: '990100201', name: 'สมชาย ทดสอบ', admit_date: '2026-11-01', disch_date: '2026-11-05', right_name: 'UC ใน จังหวัด', gross: 12000, cr: 5280 },
  { an: '9900002', hn: '990100202', name: 'สมหญิง ตัวอย่าง', admit_date: '2026-11-02', disch_date: '2026-11-06', right_name: 'ประกันสังคม', gross: 700, cr: 0 },
  { an: '9900003', hn: '990100203', name: 'วิชัย สมมติ', admit_date: '2026-11-03', disch_date: '2026-11-07', right_name: 'สิทธิลึกลับ', gross: 0, cr: 0 },
];
const MIG_BASE = { admit_date: '2026-10-01', disch_date: '2026-10-05', gross_amount: '', adj_amount: 0, comp: 0, refs: '', received_date: '', receipt_no: '' };
const MIG = [
  { ...MIG_BASE, key: '9900004', an: '9900004', hn: '990100201', name: 'สมชาย ทดสอบ', right_name: 'UC ใน จังหวัด', origin_right: 'UC ใน จังหวัด', kind: 'MAIN', setup_amount: 10000, gross_amount: 15000, adj_amount: -500, comp: 9000, refs: 'R1', received_date: '2026-11-20', receipt_no: 'Q1' },
  { ...MIG_BASE, key: '9900004:CR', an: '9900004', hn: '990100201', name: 'สมชาย ทดสอบ', right_name: CR_RIGHT, origin_right: 'UC ใน จังหวัด', kind: 'CR', setup_amount: 5000 },
  { ...MIG_BASE, key: '9900005:PRB', an: '9900005', hn: '990100202', name: 'สมหญิง ตัวอย่าง', right_name: PRB_RIGHT, origin_right: 'ประกันสังคม', kind: 'PRB', setup_amount: 3000 },
  { ...MIG_BASE, key: '9900005:2', an: '9900005', hn: '990100202', name: 'สมหญิง ตัวอย่าง', right_name: 'ประกันสังคม', origin_right: 'ประกันสังคม', kind: 'EXTRA', setup_amount: 2000 },
];
const MIG_BEGIN = { kind: 'MIGRATE', fileNames: ['ทะเบียนเดิม.xlsx'] };

function fake(opts = {}) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, ...opts });
  seedAr(f, { mapping: MAPPING });
  return f;
}
const db = (f) => f.sheets['ar:IPD'];
const caseOf = (f, key) => db(f).CASES.find((c) => c.case_key === key);
const noId = ({ case_id, ...rest }) => rest;
const guard = (f) => { const g = f.svc.props.get(GUARD); return g ? JSON.parse(g) : null; };
const auditOf = (f) => f.sheets.core.AUDIT.filter((a) => a.action === 'import');

function assertNoIds(rows) {
  assertNoPii(rows);
  const json = JSON.stringify(rows);
  PII.forEach((p) => assert.ok(!json.includes(p), 'test identifier found: ' + p.slice(0, 2) + '***'));
}

// Every action runs on register IPD; a failed call's message must not carry an AN, HN or name.
function api(f, tok, action, params = {}) {
  const r = call(f, G, tok, action, { reg: 'IPD', ...params });
  if (!r.ok) PII.forEach((p) => assert.ok(!r.error.message.includes(p), action + ' error message carries a test identifier'));
  return r;
}
const begin = (f, tok, rows, extra = {}) => api(f, tok, 'ar.import.begin', { kind: 'SETUP', fileNames: ['C:\\fakepath\\setup-1.xlsx'], rowCount: rows.length, meta: {}, ...extra });
const chunk = (f, tok, importId, seq, rows) => api(f, tok, 'ar.import.chunk', { importId, seq, rows });
const preview = (f, tok, importId) => api(f, tok, 'ar.import.preview', { importId });
const commit = (f, tok, importId, extra = {}) => api(f, tok, 'ar.import.commit', { importId, ...extra });
const cancel = (f, tok, importId) => api(f, tok, 'ar.import.cancel', { importId });
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };

// begin + one chunk (seq 0) + preview.
function stage(f, tok, rows, beginExtra) {
  const importId = ok(begin(f, tok, rows, beginExtra)).importId;
  ok(chunk(f, tok, importId, 0, rows));
  return { importId, preview: ok(preview(f, tok, importId)) };
}
function importAll(f, tok, rows, commitExtra = {}, beginExtra = {}) {
  const s = stage(f, tok, rows, beginExtra);
  return { ...s, result: ok(commit(f, tok, s.importId, commitExtra)) };
}

test('SETUP: staged rows count nowhere; preview by account; commit writes MAIN + CR in the lock', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const importId = ok(begin(f, claim, ROWS)).importId;
  assert.match(importId, /^[0-9a-f-]{36}$/);
  assert.deepEqual({ ...db(f).IMPORTS[0] }, {
    import_id: importId, kind: 'SETUP', username: 'claim1', started_at: T0, finished_at: '', file_names: 'setup-1.xlsx',
    row_count: '3', rows_received: '0', chunks_done: '', state: 'staging', meta: '{"files":1}', result: '',
  });
  assert.deepEqual(guard(f), { importId, username: 'claim1', ms: Date.parse(T0) });

  assert.deepEqual(ok(chunk(f, claim, importId, 0, ROWS)), { received: 3, duplicate: false });
  assert.deepEqual(db(f).STAGE.map((r) => [r.import_id, r.seq, r.i]), [[importId, '0', '0'], [importId, '0', '1'], [importId, '0', '2']]);
  assert.deepEqual(JSON.parse(db(f).STAGE[0].data), ROWS[0]);
  assert.equal(ok(api(f, claim, 'ar.cases.list')).total, 0);

  const mark = f.appendLog.length;
  assert.deepEqual(ok(preview(f, claim, importId)), {
    kind: 'SETUP', total: 3, counts: { new: 3, same: 0, conflict: 0 },
    byAccount: [
      { ar_account: '', group: AR_UNMAPPED, n: 1, gross: 0, main: 0, cr: 0 },
      { ar_account: '1102', group: 'UC', n: 1, gross: 12000, main: 6720, cr: 5280 },
      { ar_account: '1103', group: 'SSS', n: 1, gross: 700, main: 700, cr: 0 },
    ],
    unmapped: [{ right_name: 'สิทธิลึกลับ', n: 1 }], zero: 1, negative: 0, conflicts: [], conflictTotal: 0,
  });
  assert.equal(f.appendLog.length, mark, 'preview writes nothing');
  assert.equal(db(f).CASES.length, 0);

  const r = ok(commit(f, claim, importId));
  assert.deepEqual(r, { created: 3, crCreated: 1, same: 0, conflicts: 0, applied: 0, capacityWarn: false });
  const writes = f.appendLog.slice(mark);
  assert.ok(writes.length > 0);
  assert.ok(writes.every((w) => w.held && w.depth >= 2), 'every write runs inside the action lock');

  const cases = db(f).CASES;
  assert.equal(cases.length, 4);
  assert.ok(cases.every((c) => /^[0-9a-f]{12}$/.test(c.case_id)));
  assert.equal(new Set(cases.map((c) => c.case_id)).size, 4);
  const base = { hn: '990100201', name: 'สมชาย ทดสอบ', admit_date: '2026-11-01', disch_date: '2026-11-05', adj_amount: '0', comp: '0', refs: '', received_date: '', receipt_no: '', source: 'SETUP', import_id: importId, note: '', created_at: T0, updated_at: T0 };
  assert.deepEqual(noId(caseOf(f, '9900001')), { ...base, case_key: '9900001', an: '9900001', right_name: 'UC ใน จังหวัด', origin_right: 'UC ใน จังหวัด', kind: 'MAIN', setup_amount: '6720', gross_amount: '12000' });
  assert.deepEqual(noId(caseOf(f, '9900001:CR')), { ...base, case_key: '9900001:CR', an: '9900001', right_name: CR_RIGHT, origin_right: 'UC ใน จังหวัด', kind: 'CR', setup_amount: '5280', gross_amount: '' });
  assert.equal(caseOf(f, '9900002').setup_amount, '700');
  assert.equal(caseOf(f, '9900003').setup_amount, '0');
  assert.equal(caseOf(f, '9900002:CR'), undefined);

  assert.equal(db(f).STAGE.length, 0);
  const imp = db(f).IMPORTS[0];
  assert.deepEqual([imp.state, imp.finished_at, imp.rows_received, imp.chunks_done], ['done', T0, '3', '0']);
  assert.deepEqual(JSON.parse(imp.result), { created: 3, crCreated: 1, same: 0, conflicts: 0, applied: 0 });
  assert.equal(guard(f), null);
  assert.equal(f.svc.props.get('AR_IPD_VER'), '1');

  const audit = auditOf(f);
  assert.equal(audit.length, 1);
  assert.deepEqual([audit[0].username, audit[0].module, audit[0].target], ['claim1', 'ar', 'IPD']);
  assert.deepEqual(JSON.parse(audit[0].detail), { kind: 'SETUP', rows: 3, files: 1, created: 3, crCreated: 1, same: 0, conflicts: 0, applied: 0, setupTotal: 12700 });
  assertNoIds(f.sheets.core.AUDIT);
  assert.equal(ok(api(f, claim, 'ar.cases.list')).total, 4);
});

test('SETUP: the same file again is skipped as same and adds nothing', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  importAll(f, claim, ROWS);
  const again = importAll(f, claim, ROWS);
  assert.deepEqual(again.preview.counts, { new: 0, same: 3, conflict: 0 });
  assert.deepEqual(again.preview.byAccount, []);
  assert.deepEqual(again.result, { created: 0, crCreated: 0, same: 3, conflicts: 0, applied: 0, capacityWarn: false });
  assert.equal(db(f).CASES.length, 4);
  assert.equal(db(f).LOG.length, 0);
  assert.equal(f.svc.props.get('AR_IPD_VER'), '2');
});

test('SETUP: a changed amount is a conflict, applied only when chosen; adj kept; LOG resetup; then same', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const first = importAll(f, claim, ROWS);
  caseOf(f, '9900001').adj_amount = '-500';
  const changed = [{ ...ROWS[0], gross: 13000 }];

  const skip = importAll(f, claim, changed);
  assert.deepEqual(skip.preview.counts, { new: 0, same: 0, conflict: 1 });
  assert.deepEqual(skip.preview.conflicts, [{
    i: 0, an: '9900001', name: G.maskName_('สมชาย ทดสอบ'),
    old: { right: 'UC ใน จังหวัด', setup: 6720, cr: 5280 }, new: { right: 'UC ใน จังหวัด', setup: 7720, cr: 5280 }, crSplit: 0,
  }]);
  assert.equal(skip.preview.conflictTotal, 1);
  assert.deepEqual(skip.preview.byAccount, []);
  assert.deepEqual(skip.result, { created: 0, crCreated: 0, same: 0, conflicts: 1, applied: 0, capacityWarn: false });
  assert.equal(caseOf(f, '9900001').setup_amount, '6720');
  assert.equal(db(f).LOG.length, 0);

  const T1 = '2026-12-15T13:00:00+07:00';
  f.setNow(T1);
  const applied = importAll(f, claim, changed, { applyRows: [0] });
  assert.equal(applied.result.applied, 1);
  const main = caseOf(f, '9900001');
  assert.deepEqual([main.setup_amount, main.gross_amount, main.adj_amount, main.right_name, main.origin_right, main.import_id, main.created_at, main.updated_at],
    ['7720', '13000', '-500', 'UC ใน จังหวัด', 'UC ใน จังหวัด', first.importId, T0, T1]);
  assert.equal(caseOf(f, '9900001:CR').setup_amount, '5280');
  assert.equal(caseOf(f, '9900001:CR').updated_at, T0);
  assert.deepEqual(db(f).LOG.map((r) => ({ ...r })), [{
    ts: T1, username: 'claim1', case_key: '9900001', action: 'resetup', field: 'setup_amount', before: '6720', after: '7720',
    amount: '1000', right: 'UC ใน จังหวัด', ref: '', reason: 'ตั้งหนี้ใหม่ยอดเปลี่ยน',
  }]);

  const third = importAll(f, claim, changed);
  assert.deepEqual(third.preview.counts, { new: 0, same: 1, conflict: 0 });
  assert.equal(db(f).LOG.length, 1);
  assert.equal(db(f).CASES.length, 4);
  assertNoIds(f.sheets.core.AUDIT);
});

test('SETUP: applyAll — right change logs −due old / +due new, CR set to 0, CR created; non-conflict indexes ignored', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  importAll(f, claim, ROWS);
  caseOf(f, '9900001').adj_amount = '-500';
  const rows = [
    { ...ROWS[0], right_name: 'ประกันสังคม', gross: 13000, cr: 0 },
    { ...ROWS[1], cr: 100 },
    ROWS[2],
  ];
  const s = importAll(f, claim, rows, { applyAll: true, applyRows: [2] });
  assert.deepEqual(s.preview.counts, { new: 0, same: 1, conflict: 2 });
  assert.deepEqual(s.result, { created: 0, crCreated: 1, same: 1, conflicts: 2, applied: 2, capacityWarn: false });

  const m1 = caseOf(f, '9900001');
  assert.deepEqual([m1.right_name, m1.origin_right, m1.setup_amount, m1.gross_amount, m1.adj_amount], ['ประกันสังคม', 'ประกันสังคม', '13000', '13000', '-500']);
  const c1 = caseOf(f, '9900001:CR');
  assert.deepEqual([c1.right_name, c1.origin_right, c1.setup_amount], [CR_RIGHT, 'ประกันสังคม', '0']);
  assert.equal(caseOf(f, '9900002').setup_amount, '600');
  assert.deepEqual(noId(caseOf(f, '9900002:CR')), {
    case_key: '9900002:CR', an: '9900002', hn: '990100202', name: 'สมหญิง ตัวอย่าง', admit_date: '2026-11-02', disch_date: '2026-11-06',
    right_name: CR_RIGHT, origin_right: 'ประกันสังคม', kind: 'CR', setup_amount: '100', gross_amount: '', adj_amount: '0', comp: '0',
    refs: '', received_date: '', receipt_no: '', source: 'SETUP', import_id: s.importId, note: '', created_at: T0, updated_at: T0,
  });
  assert.deepEqual(db(f).LOG.map((r) => [r.case_key, r.right, r.amount, r.before, r.after, r.action, r.reason]), [
    ['9900001', 'UC ใน จังหวัด', '-6220', '6720', '13000', 'resetup', 'ตั้งหนี้ใหม่ยอดเปลี่ยน'],
    ['9900001', 'ประกันสังคม', '12500', '6720', '13000', 'resetup', 'ตั้งหนี้ใหม่ยอดเปลี่ยน'],
    ['9900001:CR', CR_RIGHT, '-5280', '5280', '0', 'resetup', 'ตั้งหนี้ใหม่ยอดเปลี่ยน'],
    ['9900002', 'ประกันสังคม', '-100', '700', '600', 'resetup', 'ตั้งหนี้ใหม่ยอดเปลี่ยน'],
    ['9900002:CR', CR_RIGHT, '100', '0', '100', 'resetup', 'ตั้งหนี้ใหม่ยอดเปลี่ยน'],
  ]);
  assert.deepEqual(JSON.parse(auditOf(f).pop().detail), { kind: 'SETUP', rows: 3, files: 1, created: 0, crCreated: 1, same: 1, conflicts: 2, applied: 2, setupTotal: 0 });
  assert.deepEqual(importAll(f, claim, rows).preview.counts, { new: 0, same: 3, conflict: 0 });
});

test('SETUP conflicts with only AN:CR on file, or with only the CR moved, log only what moved', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  seedAr(f, { cases: [{ case_key: '9900004:CR', case_id: 'c4', an: '9900004', kind: 'CR', right_name: CR_RIGHT, origin_right: 'UC ใน จังหวัด', setup_amount: '300', adj_amount: '0' }] });
  importAll(f, claim, [ROWS[0]]);
  const rows = [
    { ...ROWS[0], an: '9900004', gross: 1000, cr: 200 },
    { ...ROWS[0], gross: 13000, cr: 6280 },
  ];
  const s = importAll(f, claim, rows, { applyAll: true });
  assert.deepEqual(s.preview.conflicts.map((c) => c.old), [{ right: '', setup: 0, cr: 300 }, { right: 'UC ใน จังหวัด', setup: 6720, cr: 5280 }]);
  assert.deepEqual(s.result, { created: 0, crCreated: 0, same: 0, conflicts: 2, applied: 2, capacityWarn: false });
  const m4 = caseOf(f, '9900004');
  assert.deepEqual([m4.kind, m4.setup_amount, m4.gross_amount, m4.right_name, m4.source, m4.import_id], ['MAIN', '800', '1000', 'UC ใน จังหวัด', 'SETUP', s.importId]);
  assert.equal(caseOf(f, '9900004:CR').setup_amount, '200');
  assert.deepEqual([caseOf(f, '9900001').setup_amount, caseOf(f, '9900001').gross_amount], ['6720', '13000']);
  assert.equal(caseOf(f, '9900001:CR').setup_amount, '6280');
  assert.deepEqual(db(f).LOG.map((r) => [r.case_key, r.right, r.amount, r.before, r.after]), [
    ['9900004', 'UC ใน จังหวัด', '800', '0', '800'],
    ['9900004:CR', CR_RIGHT, '-100', '300', '200'],
    ['9900001:CR', CR_RIGHT, '1000', '5280', '6280'],
  ]);
  assert.deepEqual(importAll(f, claim, rows).preview.counts, { new: 0, same: 2, conflict: 0 });
});

test('SETUP (R5): a staff right change stands — compared on origin_right; right_name follows only a HOSxP right change', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  importAll(f, claim, ROWS);
  const main = caseOf(f, '9900001');
  main.right_name = 'ประกันสังคม';
  main.adj_amount = '-500';

  // (a) same amount, same HOSxP right → same, nothing written
  const same = importAll(f, claim, [ROWS[0]]);
  assert.deepEqual(same.preview.counts, { new: 0, same: 1, conflict: 0 });
  assert.deepEqual([caseOf(f, '9900001').right_name, caseOf(f, '9900001').origin_right], ['ประกันสังคม', 'UC ใน จังหวัด']);

  // (b) different amount → conflict; old.right is the old origin_right; apply keeps right_name, logs under it
  const changed = [{ ...ROWS[0], gross: 13000 }];
  const b = importAll(f, claim, changed, { applyAll: true });
  assert.deepEqual(b.preview.conflicts.map((c) => [c.old, c.new]), [[
    { right: 'UC ใน จังหวัด', setup: 6720, cr: 5280 }, { right: 'UC ใน จังหวัด', setup: 7720, cr: 5280 },
  ]]);
  const m = caseOf(f, '9900001');
  assert.deepEqual([m.right_name, m.origin_right, m.setup_amount, m.gross_amount, m.adj_amount], ['ประกันสังคม', 'UC ใน จังหวัด', '7720', '13000', '-500']);
  assert.deepEqual(db(f).LOG.map((r) => [r.case_key, r.right, r.amount, r.before, r.after]), [['9900001', 'ประกันสังคม', '1000', '6720', '7720']]);
  assert.deepEqual(importAll(f, claim, changed).preview.counts, { new: 0, same: 1, conflict: 0 });

  // (c) the HOSxP right itself changed → right_name follows the file; −due old under the staff right, +due new under the new one
  const moved = [{ ...ROWS[0], right_name: 'สิทธิลึกลับ', gross: 13000 }];
  const c = importAll(f, claim, moved, { applyRows: [0] });
  assert.deepEqual(c.preview.conflicts[0].old.right, 'UC ใน จังหวัด');
  const m2 = caseOf(f, '9900001');
  assert.deepEqual([m2.right_name, m2.origin_right, m2.setup_amount], ['สิทธิลึกลับ', 'สิทธิลึกลับ', '7720']);
  assert.deepEqual(db(f).LOG.slice(1).map((r) => [r.case_key, r.right, r.amount, r.before, r.after]), [
    ['9900001', 'ประกันสังคม', '-7220', '7720', '7720'],
    ['9900001', 'สิทธิลึกลับ', '7220', '7720', '7720'],
  ]);
});

test('SETUP (R6): setup-time cr = gross − setup of the MAIN; splits stay same without a file cr; a file cr replaces a CR split', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const at = (an, right) => ({ an, right_name: right, origin_right: right, disch_date: '2026-11-05' });
  seedAr(f, { cases: [
    // (a) MAIN 12000 with a staff splitCr of 1000 (adj −1000, AN:CR 1000 source SPLIT)
    { ...at('9900001', 'UC ใน จังหวัด'), case_key: '9900001', case_id: 'a1', kind: 'MAIN', setup_amount: '12000', gross_amount: '12000', adj_amount: '-1000', source: 'SETUP' },
    { ...at('9900001', 'UC ใน จังหวัด'), case_key: '9900001:CR', case_id: 'a2', kind: 'CR', right_name: CR_RIGHT, setup_amount: '1000', adj_amount: '0', source: 'SPLIT' },
    // (b) migrated: MAIN gross 45280 setup 40000 adj −30000, AN:CR 5280, AN:PRB 30000
    { ...at('9900002', 'ประกันสังคม'), case_key: '9900002', case_id: 'b1', kind: 'MAIN', setup_amount: '40000', gross_amount: '45280', adj_amount: '-30000', source: 'MIGRATE' },
    { ...at('9900002', 'ประกันสังคม'), case_key: '9900002:CR', case_id: 'b2', kind: 'CR', right_name: CR_RIGHT, setup_amount: '5280', adj_amount: '0', source: 'MIGRATE' },
    { ...at('9900002', 'ประกันสังคม'), case_key: '9900002:PRB', case_id: 'b3', kind: 'PRB', right_name: PRB_RIGHT, setup_amount: '30000', adj_amount: '0', source: 'MIGRATE' },
    // (c) MAIN gross 12000 setup 6720; AN:CR 6280 = 5280 at setup + 1000 split
    { ...at('9900003', 'สิทธิลึกลับ'), case_key: '9900003', case_id: 'c1', kind: 'MAIN', setup_amount: '6720', gross_amount: '12000', adj_amount: '-1000', source: 'SETUP' },
    { ...at('9900003', 'สิทธิลึกลับ'), case_key: '9900003:CR', case_id: 'c2', kind: 'CR', right_name: CR_RIGHT, setup_amount: '6280', adj_amount: '0', source: 'SETUP' },
    // legacy MAIN without gross_amount: the CR row's setup is still compared
    { ...at('9900004', 'UC ใน จังหวัด'), case_key: '9900004', case_id: 'd1', kind: 'MAIN', setup_amount: '6720', gross_amount: '', adj_amount: '0', source: 'MIGRATE' },
    { ...at('9900004', 'UC ใน จังหวัด'), case_key: '9900004:CR', case_id: 'd2', kind: 'CR', right_name: CR_RIGHT, setup_amount: '5280', adj_amount: '0', source: 'MIGRATE' },
  ] });
  const rows = [
    { ...ROWS[0], gross: 12000, cr: 0 },
    { ...ROWS[1], gross: 45280, cr: 5280 },
    { ...ROWS[2], gross: 12000, cr: 5780 },
    { ...ROWS[0], an: '9900004', gross: 12000, cr: 5280 },
  ];
  const s = importAll(f, claim, rows, { applyRows: [2] });
  assert.deepEqual(s.preview.counts, { new: 0, same: 3, conflict: 1 });
  assert.deepEqual(s.preview.conflicts.map((c) => [c.i, c.old, c.new, c.crSplit]), [[2,
    { right: 'สิทธิลึกลับ', setup: 6720, cr: 5280 }, { right: 'สิทธิลึกลับ', setup: 6220, cr: 5780 }, 1000]]);
  assert.deepEqual(s.result, { created: 0, crCreated: 0, same: 3, conflicts: 1, applied: 1, capacityWarn: false });

  const amounts = (key) => [caseOf(f, key).setup_amount, caseOf(f, key).gross_amount, caseOf(f, key).adj_amount];
  assert.deepEqual(amounts('9900001'), ['12000', '12000', '-1000']);
  assert.deepEqual(amounts('9900001:CR'), ['1000', '', '0']);
  assert.deepEqual(amounts('9900002:CR'), ['5280', '', '0']);
  // (c) the file's cr 5780 replaces the 1000 split: MAIN adj gets it back, the CR row ends at 5780
  assert.deepEqual(amounts('9900003'), ['6220', '12000', '0']);
  assert.deepEqual(amounts('9900003:CR'), ['5780', '', '0']);
  assert.deepEqual(db(f).LOG.map((r) => [r.case_key, r.right, r.field, r.amount, r.before, r.after]), [
    ['9900003', 'สิทธิลึกลับ', 'setup_amount', '-500', '6720', '6220'],
    ['9900003', 'สิทธิลึกลับ', 'adj_amount', '1000', '-1000', '0'],
    ['9900003:CR', CR_RIGHT, 'setup_amount', '-500', '6280', '5780'],
  ]);
  assert.deepEqual(importAll(f, claim, rows).preview.counts, { new: 0, same: 4, conflict: 0 });

  // legacy MAIN without gross: the CR row's setup is its setup-time cr, so it carries no split to replace
  const legacy = stage(f, claim, [{ ...ROWS[0], an: '9900004', gross: 12000, cr: 4280 }]).preview;
  assert.deepEqual(legacy.conflicts.map((c) => [c.old, c.crSplit]), [[{ right: 'UC ใน จังหวัด', setup: 6720, cr: 5280 }, 0]]);
});

test('SETUP: a CR split handed back while the HOSxP right changes — −due under the old right, the new due and the split under the new one', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const at = { an: '9900001', origin_right: 'UC ใน จังหวัด', disch_date: '2026-11-05' };
  seedAr(f, { cases: [
    { ...at, case_key: '9900001', case_id: 'a1', kind: 'MAIN', right_name: 'UC ใน จังหวัด', setup_amount: '12000', gross_amount: '12000', adj_amount: '-1000', source: 'SETUP' },
    { ...at, case_key: '9900001:CR', case_id: 'a2', kind: 'CR', right_name: CR_RIGHT, setup_amount: '1000', adj_amount: '0', source: 'SPLIT' },
  ] });
  const s = importAll(f, claim, [{ ...ROWS[0], right_name: 'ประกันสังคม' }], { applyAll: true });
  assert.deepEqual(s.preview.conflicts.map((c) => [c.old, c.new, c.crSplit]), [[
    { right: 'UC ใน จังหวัด', setup: 12000, cr: 0 }, { right: 'ประกันสังคม', setup: 6720, cr: 5280 }, 1000,
  ]]);
  const m = caseOf(f, '9900001');
  assert.deepEqual([m.right_name, m.setup_amount, m.adj_amount, caseOf(f, '9900001:CR').setup_amount], ['ประกันสังคม', '6720', '0', '5280']);
  assert.deepEqual(db(f).LOG.map((r) => [r.case_key, r.right, r.field, r.amount, r.before, r.after]), [
    ['9900001', 'UC ใน จังหวัด', 'setup_amount', '-11000', '12000', '6720'],
    ['9900001', 'ประกันสังคม', 'setup_amount', '5720', '12000', '6720'],
    ['9900001', 'ประกันสังคม', 'adj_amount', '1000', '-1000', '0'],
    ['9900001:CR', CR_RIGHT, 'setup_amount', '4280', '1000', '5280'],
  ]);
});

test('SETUP conflicts: AN masked without view.hn; name shown only when unmasked', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  importAll(f, claim, ROWS);
  const s = stage(f, claim, [{ ...ROWS[0], gross: 13000 }]);
  assert.equal(s.preview.conflicts[0].an, '9900001');
  assert.equal(s.preview.conflicts[0].name, G.maskName_('สมชาย ทดสอบ'));
  ok(api(f, claim, 'auth.unmask', { reason: 'ตรวจนำเข้า' }));
  assert.equal(ok(preview(f, claim, s.importId)).conflicts[0].name, 'สมชาย ทดสอบ');
  const exec = plain(G.arImportPreview_({ reg: 'IPD', importId: s.importId }, { role: 'EXECUTIVE', user: { username: 'claim1' }, unmasked: false }, f.svc));
  assert.equal(exec.conflicts[0].an, G.maskHn_('9900001'));
  assert.equal(exec.conflicts[0].name, G.maskName_('สมชาย ทดสอบ'));
});

test('SETUP rows: bad values name the row only; a failed chunk stages nothing; rows are normalized', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const id = ok(begin(f, claim, ROWS.slice(0, 2))).importId;
  const bad = (rows, n) => {
    const r = chunk(f, claim, id, 0, rows);
    assert.equal(r.ok, false, JSON.stringify(rows));
    assert.equal(r.error.code, 'INVALID_INPUT');
    assert.match(r.error.message, new RegExp('แถวที่ ' + n + '$'));
  };
  bad([{ ...ROWS[0], cr: 12000.01 }], 1);
  bad([{ ...ROWS[0], cr: -1 }], 1);
  [{ an: '99 01' }, { an: '' }, { an: 9900001 }, { an: 'x'.repeat(21) }, { hn: 'x'.repeat(21) }, { hn: 990100201 }, { name: 'ก'.repeat(121) },
    { disch_date: '2026-02-30' }, { admit_date: '15/11/2569' }, { right_name: 'x'.repeat(121) }, { gross: '12000' }, { gross: NaN },
    { gross: Infinity }, { cr: undefined }].forEach((p) => bad([{ ...ROWS[0], ...p }], 1));
  bad([null], 1);
  bad([ROWS[0], { ...ROWS[1], gross: '7,00' }], 2);
  assert.equal(db(f).STAGE.length, 0);

  const loose = [
    { ...ROWS[0], an: ' 9900001 ', name: ' สมชาย ทดสอบ ', right_name: '  UC  ใน จังหวัด ', gross: 12000.004, cr: 5280 },
    { ...ROWS[1], hn: undefined, name: null, admit_date: '', right_name: '' },
  ];
  ok(chunk(f, claim, id, 0, loose));
  assert.deepEqual(db(f).STAGE.map((r) => JSON.parse(r.data)), [
    { ...ROWS[0], gross: 12000 },
    { ...ROWS[1], hn: '', name: '', admit_date: '', right_name: '' },
  ]);
  const p = ok(preview(f, claim, id));
  assert.deepEqual(p.unmapped, [{ right_name: '', n: 1 }]);
  assert.deepEqual(p.byAccount.map((a) => [a.ar_account, a.group, a.n]), [['', AR_UNMAPPED, 1], ['1102', 'UC', 1]]);
  assert.equal(caseOf(f, '9900001'), undefined);
});

test('SETUP: zero and negative gross are counted', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const p = stage(f, claim, [{ ...ROWS[0], gross: -50, cr: 0 }, ROWS[1], ROWS[2]]).preview;
  assert.deepEqual([p.zero, p.negative, p.counts.new], [1, 1, 3]);
  assert.deepEqual(p.byAccount.find((a) => a.group === 'UC'), { ar_account: '1102', group: 'UC', n: 1, gross: -50, main: -50, cr: 0 });
});

test('chunk/preview protocol: rows past row_count, duplicate seq, incomplete preview, AN repeated', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const many = Array.from({ length: 501 }, (_, k) => ({ ...ROWS[1], an: '99' + String(k).padStart(6, '0') }));
  const id = ok(begin(f, claim, many)).importId;
  assert.deepEqual(ok(chunk(f, claim, id, 0, many.slice(0, 500))), { received: 500, duplicate: false });
  const early = preview(f, claim, id);
  assert.equal(early.error.code, 'INVALID_INPUT');
  assert.equal(early.error.message, 'ข้อมูลยังไม่ครบ ได้ 500 จาก 501 แถว');
  assert.equal(commit(f, claim, id).error.code, 'INVALID_INPUT');
  assert.deepEqual(ok(chunk(f, claim, id, 0, many.slice(0, 500))), { received: 500, duplicate: true });
  assert.equal(db(f).STAGE.length, 500);
  assert.equal(chunk(f, claim, id, 1, many.slice(499, 501)).error.code, 'INVALID_INPUT');
  assert.equal(chunk(f, claim, id, 2, [many[500]]).error.code, 'INVALID_INPUT');
  assert.equal(chunk(f, claim, id, -1, [many[500]]).error.code, 'INVALID_INPUT');
  assert.equal(chunk(f, claim, id, 0.5, [many[500]]).error.code, 'INVALID_INPUT');
  assert.equal(chunk(f, claim, id, 1, []).error.code, 'INVALID_INPUT');
  assert.equal(chunk(f, claim, id, 1, many.slice(0, 501)).error.code, 'INVALID_INPUT');
  assert.equal(chunk(f, claim, 'nope', 1, [many[500]]).error.code, 'INVALID_INPUT');
  assert.deepEqual(ok(chunk(f, claim, id, 1, [many[500]])), { received: 501, duplicate: false });
  assert.equal(db(f).IMPORTS[0].chunks_done, '0,1');
  const p = ok(preview(f, claim, id));
  assert.deepEqual([p.total, p.counts.new], [501, 501]);
  assert.deepEqual(db(f).STAGE.slice(-2).map((r) => [r.seq, r.i]), [['0', '499'], ['1', '500']]);

  const g = fake();
  const t = loginAs(g, G, 'CLAIM_STAFF');
  const over = ok(begin(g, t, ROWS.slice(0, 2))).importId;
  assert.equal(chunk(g, t, over, 0, ROWS).error.code, 'INVALID_INPUT');
  const dup = ok(begin(g, t, ROWS)).importId;
  ok(chunk(g, t, dup, 0, [ROWS[0], ROWS[1], { ...ROWS[2], an: '9900001' }]));
  assert.deepEqual(preview(g, t, dup).error, { code: 'INVALID_INPUT', message: 'AN ซ้ำ แถวที่ 3' });
  assert.deepEqual(commit(g, t, dup).error, { code: 'INVALID_INPUT', message: 'AN ซ้ำ แถวที่ 3' });
  assert.equal(db(g).CASES.length, 0);
});

test('commit: applyRows / applyAll are checked; a refused commit leaves the import open', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const { importId } = stage(f, claim, ROWS);
  [{ applyRows: [3] }, { applyRows: [-1] }, { applyRows: [0.5] }, { applyRows: ['0'] }, { applyRows: 'x' }, { applyRows: null },
    { applyRows: [0, 0, 0, 0] }, { applyAll: 'yes' }, { applyAll: 1 }].forEach((p) => {
    assert.equal(commit(f, claim, importId, p).error.code, 'INVALID_INPUT', JSON.stringify(p));
  });
  assert.equal(db(f).CASES.length, 0);
  assert.equal(db(f).IMPORTS[0].state, 'staging');
  assert.equal(ok(commit(f, claim, importId, { applyRows: [0, 2], applyAll: false })).created, 3);
  assert.equal(commit(f, claim, importId).error.code, 'INVALID_INPUT');
});

test('guard: another live importer → CONFLICT; stale after 601 s taken over and the old import cancelled', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const admin = loginAs(f, G, 'ADMIN');
  const a = ok(begin(f, claim, ROWS)).importId;
  ok(chunk(f, claim, a, 0, ROWS));
  assert.deepEqual(begin(f, admin, ROWS).error, { code: 'CONFLICT', message: BUSY });
  assert.equal(preview(f, admin, a).error.code, 'INVALID_INPUT');
  assert.equal(commit(f, admin, a).error.code, 'INVALID_INPUT');
  assert.equal(cancel(f, admin, a).error.code, 'INVALID_INPUT');
  f.setNow('2026-12-15T10:09:59+07:00');
  assert.deepEqual(begin(f, admin, ROWS).error, { code: 'CONFLICT', message: BUSY });
  f.setNow('2026-12-15T10:10:01+07:00');
  const b = ok(begin(f, admin, ROWS)).importId;
  assert.deepEqual(guard(f), { importId: b, username: 'admin1', ms: Date.parse('2026-12-15T10:10:01+07:00') });
  const old = db(f).IMPORTS.find((r) => r.import_id === a);
  assert.deepEqual([old.state, old.finished_at], ['cancelled', '2026-12-15T10:10:01+07:00']);
  assert.equal(db(f).STAGE.length, 0);
  assert.equal(chunk(f, claim, a, 0, ROWS).error.message, 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่');
  assert.deepEqual(begin(f, claim, ROWS).error, { code: 'CONFLICT', message: BUSY });
  ok(chunk(f, admin, b, 0, ROWS));
  assert.equal(ok(commit(f, admin, b)).created, 3);
  assert.equal(guard(f), null);
});

test('guard: own restart cancels the old import and empties STAGE', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const a = ok(begin(f, claim, ROWS)).importId;
  ok(chunk(f, claim, a, 0, ROWS));
  assert.equal(db(f).STAGE.length, 3);
  const b = ok(begin(f, claim, ROWS)).importId;
  assert.notEqual(a, b);
  assert.deepEqual(db(f).IMPORTS.map((r) => r.state), ['cancelled', 'staging']);
  assert.equal(db(f).STAGE.length, 0);
  assert.equal(guard(f).importId, b);
  assert.equal(commit(f, claim, a).error.code, 'INVALID_INPUT');
});

test('cancel: drops STAGE, marks cancelled, frees the guard at once', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const admin = loginAs(f, G, 'ADMIN');
  const a = ok(begin(f, claim, ROWS)).importId;
  ok(chunk(f, claim, a, 0, ROWS));
  const mark = f.appendLog.length;
  assert.deepEqual(ok(cancel(f, claim, a)), { cancelled: true });
  assert.ok(f.appendLog.slice(mark).every((w) => w.held && w.depth >= 2));
  assert.equal(db(f).STAGE.length, 0);
  assert.deepEqual([db(f).IMPORTS[0].state, db(f).IMPORTS[0].finished_at], ['cancelled', T0]);
  assert.equal(guard(f), null);
  assert.equal(cancel(f, claim, a).error.code, 'INVALID_INPUT');
  ok(begin(f, admin, ROWS));
  assert.equal(db(f).CASES.length, 0);
  assert.equal(f.svc.props.get('AR_IPD_VER'), null);
});

test('capacity: a full register refuses begin; a nearly full one warns on commit', () => {
  const full = fake({ cellCountOverride: 10000000 });
  assert.deepEqual(begin(full, loginAs(full, G, 'CLAIM_STAFF'), ROWS).error, { code: 'CONFLICT', message: 'พื้นที่เก็บข้อมูลเต็ม' });
  assert.equal(db(full).IMPORTS.length, 0);
  assert.equal(full.svc.props.get(GUARD), null);
  const near = fake({ cellCountOverride: 8000000 });
  assert.equal(importAll(near, loginAs(near, G, 'CLAIM_STAFF'), ROWS).result.capacityWarn, true);
});

test('begin: kind, file names, rowCount, meta and caps are checked', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const bad = (extra) => assert.equal(begin(f, claim, ROWS, extra).error.code, 'INVALID_INPUT', JSON.stringify(extra).slice(0, 80));
  [{ kind: 'REP', meta: { template: '' } }, { kind: 'X' }, { kind: undefined }, { kind: 'toString' },
    { fileNames: [] }, { fileNames: Array(201).fill('a.xlsx') }, { fileNames: ['x'.repeat(121)] }, { fileNames: ['C:\\dir\\'] },
    { fileNames: ['   '] }, { fileNames: [5] }, { fileNames: 'a.xlsx' },
    { rowCount: 0 }, { rowCount: 30001 }, { rowCount: 1.5 }, { rowCount: '3' },
    { meta: { a: 1 } }, { meta: [] }, { meta: 'x' }, { reg: 'OPD' }].forEach(bad);
  assert.equal(db(f).IMPORTS.length, 0);
  ['VIEWER', 'EXECUTIVE', 'AUDITOR'].forEach((role) => {
    assert.equal(begin(f, loginAs(f, G, role), ROWS).error.code, 'FORBIDDEN', role);
  });

  ok(begin(f, claim, ROWS, { fileNames: ['C:\\fakepath\\a.xlsx', '/tmp/b.xlsx', '  c.xls  ', 'x'.repeat(120)], meta: undefined }));
  const imp = db(f).IMPORTS[0];
  assert.equal(imp.file_names, 'a.xlsx, b.xlsx, c.xls, ' + 'x'.repeat(120));
  assert.equal(imp.meta, '{"files":4}');
  ok(begin(f, claim, ROWS, { fileNames: Array(10).fill('y'.repeat(100)) }));
  assert.equal(db(f).IMPORTS[1].file_names.length, 500);
});

test('arImportMeta_: REP takes payer and template; other kinds take nothing', () => {
  assert.deepEqual(plain(G.arImportMeta_('REP', { payer: 'UC', template: ' UC IP Statement ' })), { payer: 'UC', template: 'UC IP Statement' });
  assert.deepEqual(plain(G.arImportMeta_('REP', { payer: 'จ่ายตรง' })), { payer: 'จ่ายตรง', template: '' });
  [{ payer: 'X' }, {}, { payer: 'UC', template: 'x'.repeat(61) }, { payer: 'UC', template: 5 }, null].forEach((m) => {
    assert.throws(() => G.arImportMeta_('REP', m), (e) => e.apiCode === 'INVALID_INPUT', JSON.stringify(m));
  });
  assert.deepEqual(plain(G.arImportMeta_('SETUP', undefined)), {});
  assert.deepEqual(plain(G.arImportMeta_('MIGRATE', {})), {});
  assert.throws(() => G.arImportMeta_('SETUP', { payer: 'UC' }), (e) => e.apiCode === 'INVALID_INPUT');
});

test('MIGRATE: admin only, once; preview byGroup by hand; commit writes CASES, RESULTS, REFS and no LOG', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const admin = loginAs(f, G, 'ADMIN');
  assert.equal(begin(f, claim, MIG, MIG_BEGIN).error.code, 'FORBIDDEN');
  const s = importAll(f, admin, MIG, {}, MIG_BEGIN);
  assert.deepEqual(s.preview, {
    kind: 'MIGRATE', total: 4,
    byGroup: [
      { group: 'SSS', n: 1, due: 2000, comp: 0, net: 2000, received: 0, outstanding: 2000 },
      { group: 'UC', n: 1, due: 9500, comp: 9000, net: 9000, received: 9000, outstanding: 0 },
      { group: AR_UNMAPPED, n: 2, due: 8000, comp: 0, net: 8000, received: 0, outstanding: 8000 },
    ],
    unmapped: [{ right_name: PRB_RIGHT, n: 1 }, { right_name: CR_RIGHT, n: 1 }],
  });
  assert.deepEqual(s.result, { cases: 4, results: 1, refs: 1, capacityWarn: false });

  const cases = db(f).CASES;
  assert.deepEqual(cases.map((c) => [c.case_key, c.kind, c.source, c.import_id]), [
    ['9900004', 'MAIN', 'MIGRATE', s.importId], ['9900004:CR', 'CR', 'MIGRATE', s.importId],
    ['9900005:PRB', 'PRB', 'MIGRATE', s.importId], ['9900005:2', 'EXTRA', 'MIGRATE', s.importId],
  ]);
  assert.deepEqual(noId(cases[0]), {
    case_key: '9900004', an: '9900004', hn: '990100201', name: 'สมชาย ทดสอบ', admit_date: '2026-10-01', disch_date: '2026-10-05',
    right_name: 'UC ใน จังหวัด', origin_right: 'UC ใน จังหวัด', kind: 'MAIN', setup_amount: '10000', gross_amount: '15000', adj_amount: '-500',
    comp: '9000', refs: 'R1', received_date: '2026-11-20', receipt_no: 'Q1', source: 'MIGRATE', import_id: s.importId, note: '',
    created_at: T0, updated_at: T0,
  });
  assert.equal(cases[1].gross_amount, '');
  assert.deepEqual(db(f).RESULTS.map((r) => ({ ...r })), [{ case_key: '9900004', ref: 'R1', payer: '', comp: '9000', import_id: s.importId, created_at: T0, void: '' }]);
  assert.deepEqual(db(f).REFS.map((r) => ({ ...r })), [{
    ref: 'R1', payer: '', n_cases: '1', total_comp: '9000', received_date: '2026-11-20', receipt_no: 'Q1', voucher_no: '', note: '', updated_at: T0, updated_by: 'admin1',
  }]);
  assert.equal(db(f).LOG.length, 0);
  assert.deepEqual(JSON.parse(auditOf(f).pop().detail), { kind: 'MIGRATE', rows: 4, files: 1, cases: 4, results: 1, refs: 1, setupTotal: 20000, compTotal: 9000 });
  assertNoIds(f.sheets.core.AUDIT);
  assert.deepEqual(begin(f, admin, MIG, MIG_BEGIN).error, { code: 'CONFLICT', message: ONCE });
  const list = ok(api(f, admin, 'ar.cases.list'));
  assert.deepEqual([list.total, list.totals.received, list.totals.outstanding], [4, 9000, 10000]);
});

test('MIGRATE: a register that has cases refuses begin and commit', () => {
  const f = fake();
  seedAr(f, { cases: [{ case_key: '9900009', case_id: 'c9', an: '9900009', kind: 'MAIN', setup_amount: '1' }] });
  const admin = loginAs(f, G, 'ADMIN');
  assert.deepEqual(begin(f, admin, MIG, MIG_BEGIN).error, { code: 'CONFLICT', message: ONCE });

  const g = fake();
  const t = loginAs(g, G, 'ADMIN');
  const { importId } = stage(g, t, MIG, MIG_BEGIN);
  seedAr(g, { cases: [{ case_key: '9900009', case_id: 'c9', an: '9900009', kind: 'MAIN', setup_amount: '1' }] });
  assert.deepEqual(commit(g, t, importId).error, { code: 'CONFLICT', message: ONCE });
  assert.equal(db(g).CASES.length, 1);
});

test('MIGRATE: a ref shared by rows counts each and takes the first non-blank receipt and date', () => {
  const f = fake();
  const admin = loginAs(f, G, 'ADMIN');
  const rows = [
    { ...MIG[0], refs: 'R2', comp: 100, received_date: '', receipt_no: '' },
    { ...MIG[3], refs: 'R2', comp: 200.5, received_date: '2026-11-21', receipt_no: 'Q2' },
    { ...MIG[2], key: '9900005:PRB', refs: 'R2', comp: 1, received_date: '2026-11-30', receipt_no: 'Q3' },
  ];
  importAll(f, admin, rows, {}, MIG_BEGIN);
  assert.equal(db(f).RESULTS.length, 3);
  const ref = db(f).REFS[0];
  assert.deepEqual([db(f).REFS.length, ref.n_cases, ref.total_comp, ref.received_date, ref.receipt_no], [1, '3', '301.5', '2026-11-21', 'Q2']);
});

test('MIGRATE rows: key form, kind, refs and duplicates are checked by row number', () => {
  const f = fake();
  const admin = loginAs(f, G, 'ADMIN');
  const id = ok(begin(f, admin, MIG, MIG_BEGIN)).importId;
  const bad = (p) => {
    const r = chunk(f, admin, id, 0, [{ ...MIG[0], ...p }]);
    assert.equal(r.ok, false, JSON.stringify(p));
    assert.equal(r.error.code, 'INVALID_INPUT');
    assert.match(r.error.message, /แถวที่ 1$/);
  };
  [{ key: '9900099' }, { key: '9900004:X' }, { key: '9900004:CR' }, { key: '9900004:PRB' }, { key: '9900004:' }, { key: '99000041' },
    { kind: 'OTHER' }, { refs: 'R1|R2' }, { refs: 'R\u0001' }, { refs: 'x'.repeat(65) }, { receipt_no: 'x'.repeat(41) }, { gross_amount: 'abc' },
    { gross_amount: null }, { setup_amount: '1' }, { adj_amount: undefined }, { refs: '', comp: 100 }, { an: '99/04', key: '99/04' },
    { right_name: 'x'.repeat(121) }, { origin_right: 'x'.repeat(121) }, { received_date: '20/11/2026' }].forEach(bad);
  assert.equal(db(f).STAGE.length, 0);

  const loose = [
    { ...MIG[0], key: '9900004:12', kind: 'MAIN', right_name: ' UC  ใน จังหวัด ', setup_amount: 10000.006 },
    { ...MIG[1], key: '9900004:12' },
    MIG[2],
    MIG[3],
  ];
  ok(chunk(f, admin, id, 0, loose));
  assert.deepEqual(JSON.parse(db(f).STAGE[0].data), { ...MIG[0], key: '9900004:12', kind: 'MAIN', setup_amount: 10000.01 });
  assert.deepEqual(preview(f, admin, id).error, { code: 'INVALID_INPUT', message: 'คีย์ซ้ำ แถวที่ 2' });
});

test('imports.list: newest first, 50 at most, parsed result; cap ar.import', () => {
  const f = fake();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const done = importAll(f, claim, ROWS).importId;
  const gone = ok(begin(f, claim, ROWS)).importId;
  ok(cancel(f, claim, gone));
  const open = ok(begin(f, claim, ROWS.slice(0, 1), { fileNames: ['b.xlsx', 'c.xlsx'] })).importId;
  const list = ok(api(f, claim, 'ar.imports.list')).imports;
  assert.deepEqual(list.map((r) => [r.import_id, r.state]), [[open, 'staging'], [gone, 'cancelled'], [done, 'done']]);
  assert.deepEqual(list[0], { import_id: open, kind: 'SETUP', username: 'claim1', started_at: T0, finished_at: '', file_names: 'b.xlsx, c.xlsx', row_count: 1, state: 'staging', result: null });
  assert.deepEqual(list[2].result, { created: 3, crCreated: 1, same: 0, conflicts: 0, applied: 0 });
  assert.equal(api(f, loginAs(f, G, 'EXECUTIVE'), 'ar.imports.list').error.code, 'FORBIDDEN');
  assert.equal(api(f, claim, 'ar.imports.list', { reg: 'X' }).error.code, 'INVALID_INPUT');

  for (let k = 0; k < 55; k++) db(f).IMPORTS.push({ ...db(f).IMPORTS[0], import_id: 'old' + k });
  const capped = ok(api(f, claim, 'ar.imports.list')).imports;
  assert.equal(capped.length, 50);
  assert.equal(capped[0].import_id, 'old54');
});
