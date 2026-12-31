import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { billBody } from '../fixtures/bill.js';
import { smtPull, smtOf, smtRow, misPull } from '../fixtures/bill-nhso.js';
const { ctx: G } = loadGas();
const ROLES = ['ADMIN', 'EXECUTIVE', 'AUDITOR', 'CLAIM_STAFF', 'VIEWER'];
let f, tokens, reply;
const call = (action, p = {}, role = 'ADMIN') => plain(G.handle_({ action, token: tokens[role], fy: 2570, ...p }, f.svc));
const ok = (r) => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const save = (p) => call('bill.nhso.save', p);
const bill = (fy = 2570) => call('erp.billing', { fy });
const login = () => ROLES.forEach((role) => { tokens[role] = ok(call('auth.login', { username: role.toLowerCase(), pin: '482913', token: undefined })).token; });
const at = (iso) => { f.setNow(iso); login(); }; // a session does not outlive the jump
const rowsOf = (name) => f.sheets.bill[name];
beforeEach(() => {
  reply = () => ({ status: 200, text: JSON.stringify(billBody) });
  f = makeFakeSvc({ props: { PIN_PEPPER: 'pep', BILL_SPREADSHEET_ID: 'x' }, fetch: () => reply() });
  tokens = {};
  for (const role of ROLES) {
    G.createUser_(f.svc, { username: role.toLowerCase(), role, pin: '482913', displayName: role });
  }
  login();
});

test('only an admin may call the actions', () => {
  for (const a of ['get', 'preview', 'save', 'activate', 'source']) {
    for (const role of ['EXECUTIVE', 'AUDITOR', 'CLAIM_STAFF', 'VIEWER']) assert.equal(call('bill.nhso.' + a, {}, role).error.code, 'FORBIDDEN', a + role);
  }
});

test('not set up yet: the actions say so and Claim Center still reads the sheet', () => {
  f.propsMap.delete('BILL_SPREADSHEET_ID');
  assert.match(call('bill.nhso.get').error.message, /รัน setup/);
  assert.equal(ok(bill()).data.smt.summary.totalNet, 3000);
});

test('preview stores nothing and compares with the sheet', () => {
  const p = ok(call('bill.nhso.preview', { smt: smtPull(), mis: misPull() }));
  assert.ok(Object.values(f.sheets.bill).every((x) => x.length === 0));
  assert.deepEqual(p.compare.find((r) => r.key === 'smt.net'), { key: 'smt.net', label: 'เงินโอน SMT: คงเหลือ', unit: 'บาท', prev: null, now: 1520, sheet: 3000 });
  assert.equal(p.compare.find((r) => r.key === 'other.totalBkk').now, 80);
  assert.deepEqual(p.warnings, []);
});

test('saving does not change what Claim Center shows until the source is switched; switching back is at once', () => {
  const before = ok(bill());
  ok(save({ smt: smtPull(), mis: misPull() }));
  assert.deepEqual(ok(bill()), before);
  ok(call('bill.nhso.source', { source: 'nhso' }));
  const d = ok(bill()).data;
  assert.equal(d.smt.summary.totalNet, 1520); assert.equal(d.nhso.sheetOk, true); assert.ok(d.timestamp);
  ok(call('bill.nhso.source', { source: 'sheet' }));
  assert.deepEqual(ok(bill()), before);
});

test('the source needs both parts, and FY 2569 is refused', () => {
  ok(save({ smt: smtPull() }));
  assert.match(call('bill.nhso.source', { source: 'nhso' }).error.message, /MIS/);
  assert.match(save({ fy: 2569, smt: smtPull() }).error.message, /ชีทเท่านั้น/);
  assert.equal(ok(call('bill.nhso.get', { fy: 2569 })).allowed, false);
});

test('a new fund needs a code, which is then remembered; a code may be changed', () => {
  const smt = smtOf([smtRow({ fundDescr: 'กองทุนใหม่ทดสอบ', efundDesc: 'ย่อย' })]);
  assert.match(save({ smt }).error.message, /ยังไม่ได้เลือกรหัส 1/);
  assert.equal(save({ smt, codes: [{ fund: 'กองทุนใหม่ทดสอบ', sub: 'ย่อย', code: 'nope' }] }).error.code, 'INVALID_INPUT');
  assert.equal(rowsOf('SMT').length, 0);
  ok(save({ smt, codes: [{ fund: 'กองทุนใหม่ทดสอบ', sub: 'ย่อย', code: 'CR' }] }));
  assert.equal(rowsOf('FUNDMAP').length, 1); assert.equal(rowsOf('SMT')[0].code, 'CR');
  ok(save({ smt }));
  assert.equal(rowsOf('FUNDMAP').length, 1);
  ok(save({ smt, codes: [{ fund: 'กองทุนใหม่ทดสอบ', sub: 'ย่อย', code: 'PP' }] }));
  assert.deepEqual(rowsOf('SMT').map((r) => r.code), ['CR', 'CR', 'PP']); // the code is part of the saved row
});

test('warnings need a tick: fewer rows, a lower balance, the same row twice, an ended month that moved', () => {
  ok(save({ smt: smtPull(), mis: misPull() }));
  at('2027-01-05T10:00:00+07:00');
  const less = { smt: smtOf(smtPull().rows.slice(0, 3)), mis: misPull({ 'op.opae.10': [2, 700] }) };
  const w = ok(call('bill.nhso.preview', less)).warnings.join('\n');
  assert.match(w, /จำนวนรายการ SMT ลดลงจาก 5 เป็น 3/); assert.match(w, /ยอดคงเหลือ SMT ลดลง/); assert.match(w, /OP เดือน ต\.ค\. 69 เปลี่ยนเกิน 5%/);
  assert.equal(save(less).error.code, 'CONFLICT');
  assert.equal(rowsOf('IMPORTS').length, 2);
  ok(save({ ...less, ack: true }));
  assert.match(ok(call('bill.nhso.preview', { smt: smtOf([smtRow(), smtRow()]) })).warnings.join(), /เหมือนกันทุกช่อง 1 แถว/);
});

test('the month still running at the last save may move without a warning', () => {
  ok(save({ mis: misPull({ 'telemed.telemed.12': [1, 100] }) })); // saved on 15 December
  assert.deepEqual(ok(call('bill.nhso.preview', { mis: misPull({ 'telemed.telemed.12': [9, 900] }) })).warnings, []);
});

for (const sheet of ['SMT', 'FIG', 'FUNDMAP']) {
  test('a save that stops at ' + sheet + ' leaves the version before in use, and the next save clears it', () => {
    ok(save({ smt: smtPull(), mis: misPull() }));
    ok(call('bill.nhso.source', { source: 'nhso' }));
    const before = ok(bill());
    const next = { smt: smtOf([...smtPull().rows, smtRow({ postingDate: '25691201', fundDescr: 'ใหม่', efundDesc: 'ใหม่' })]), mis: misPull({ 'telemed.telemed.12': [1, 1] }), codes: [{ fund: 'ใหม่', sub: 'ใหม่', code: 'CR' }] };
    f.failAppend.add(sheet);
    assert.equal(save(next).ok, false);
    f.failAppend.clear(); f.cacheMap.clear();
    login();
    const after = ok(bill());
    assert.deepEqual(after.data.smt, before.data.smt); assert.deepEqual(after.data.telemed, before.data.telemed);
    ok(save(next));
    assert.ok(rowsOf('IMPORTS').every((r) => r.state !== 'WRITING'));
    assert.equal(ok(bill()).data.smt.summary.totalNet, 1620);
  });
}

test('rows removed by hand are an error, never a smaller total; a new pull repairs it', () => {
  ok(save({ smt: smtPull(), mis: misPull() }));
  ok(call('bill.nhso.source', { source: 'nhso' }));
  rowsOf('SMT').pop(); f.propsMap.set('BILL_VER', '99');
  assert.match(bill().error.message, /ไม่ครบ/);
  assert.deepEqual(ok(call('bill.nhso.get')).broken, ['SMT']);
  assert.equal(save({ smt: smtPull() }).error.code, 'CONFLICT');
  ok(save({ smt: smtPull(), ack: true }));
  assert.equal(ok(bill()).data.smt.summary.totalNet, 1520);
});

test('three versions of a part are kept; going back changes that part only', () => {
  for (let i = 1; i <= 4; i++) {
    at(`2026-12-1${i}T10:00:00+07:00`);
    ok(save({ smt: smtOf([...smtPull().rows, smtRow({ postingDate: '25691201', amount: i, total: i })]), ...(i === 1 ? { mis: misPull() } : {}) }));
  }
  const g = ok(call('bill.nhso.get'));
  assert.deepEqual(g.history.smt.map((h) => [h.total, h.active]), [[1524, true], [1523, false], [1522, false]]);
  assert.equal(g.history.mis.length, 1); assert.equal(rowsOf('SMT').length, 18);
  ok(call('bill.nhso.source', { source: 'nhso' }));
  ok(call('bill.nhso.activate', { id: g.history.smt[2].id }));
  const d = ok(bill()).data;
  assert.equal(d.smt.summary.totalNet, 1522); assert.equal(d.telemed.summary.totalComp, 250);
  assert.equal(call('bill.nhso.activate', { id: 'nope' }).error.code, 'INVALID_INPUT');
  ok(save({ smt: smtPull(), ack: true }));
  assert.equal(ok(call('bill.nhso.get')).history.smt.filter((h) => h.active).length, 1);
});

test('the audit holds counts and totals, never a row', () => {
  ok(save({ smt: smtPull(), mis: misPull() })); ok(call('bill.nhso.source', { source: 'nhso' }));
  const a = JSON.stringify(f.sheets.core.AUDIT.filter((r) => /^bill\./.test(r.action)));
  assert.match(a, /bill\.nhso\.save/); assert.match(a, /bill\.nhso\.source/);
  assert.ok(!/LOT-|กองทุน|B1/.test(a));
});

test('claim counts that vanish and lists that shrink are warned about too', () => {
  ok(save({ mis: misPull() }));
  at('2027-02-05T10:00:00+07:00');
  const w = ok(call('bill.nhso.preview', { mis: misPull({ 'op.sent.10': [0, 0], 'ip.failed.10': [0, 0] }).filter((r) => r.s !== 'kidney') })).warnings.join('\n');
  assert.match(w, /OP จำนวนส่ง เดือน ต\.ค\. 69/); assert.match(w, /IP จำนวนไม่ผ่าน เดือน ต\.ค\. 69/); assert.match(w, /ยอด ไตวาย ลดลง/);
});

test('a prune that stops before the old tail is cleared: the newest rows stand twice, and still count once', () => {
  ok(save({ smt: smtPull(), mis: misPull() })); ok(call('bill.nhso.source', { source: 'nhso' }));
  for (const n of ['SMT', 'FIG', 'IMPORTS']) rowsOf(n).push(...rowsOf(n).slice(-2).map((r) => ({ ...r })));
  f.propsMap.set('BILL_VER', '50');
  const d = ok(bill()).data;
  assert.equal(d.smt.summary.totalNet, 1520); assert.equal(d.telemed.summary.totalComp, 250);
  ok(save({ smt: smtPull(), mis: misPull() }));
  assert.equal(ok(bill()).data.smt.summary.totalNet, 1520); assert.equal(rowsOf('IMPORTS').length, 4);
  assert.equal(ok(call('bill.nhso.get')).history.mis.filter((h) => h.active).length, 1);
});
