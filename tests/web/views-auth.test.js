import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePinInput, safeReturnTo } from '../../web/js/views/login.js';
import { renderUsersTable } from '../../web/js/views/admin-users.js';
import { auditQueryFromForm } from '../../web/js/views/admin-audit.js';

const PIN_MSG = 'PIN ต้องเป็นตัวเลข 6–12 หลัก';

test('validatePinInput', () => {
  assert.equal(validatePinInput('12345'), PIN_MSG);
  assert.equal(validatePinInput('123456'), null);
  assert.equal(validatePinInput('12a456'), PIN_MSG);
  assert.equal(validatePinInput('1234567890123'), PIN_MSG);
  assert.equal(validatePinInput(''), PIN_MSG);
  assert.equal(validatePinInput('123456789012'), null);
});

test('safeReturnTo only allows in-app hashes', () => {
  assert.equal(safeReturnTo('#/tlm/patients'), '#/tlm/patients');
  assert.equal(safeReturnTo('#/login?x'), '#/');
  assert.equal(safeReturnTo('https://evil'), '#/');
  assert.equal(safeReturnTo('javascript:alert(1)'), '#/');
  assert.equal(safeReturnTo(undefined), '#/');
});

test('renderUsersTable escapes and labels', () => {
  const out = String(renderUsersTable([
    { username: 'a"<script>', displayName: '<script>alert(1)</script>', role: 'ADMIN', active: true, locked: false },
    { username: 'u2', displayName: 'B', role: 'VIEWER', active: false, locked: false },
    { username: 'u3', displayName: 'C', role: 'AUDITOR', active: true, locked: true },
  ]));
  assert.ok(!out.includes('<script>'));
  assert.ok(out.includes('&lt;script&gt;'));
  assert.ok(out.includes('ผู้ดูแลระบบ'));
  assert.ok(out.includes('data-username="u2"'));
});

test('renderUsersTable empty', () => {
  assert.ok(String(renderUsersTable([])).includes('ยังไม่มีข้อมูล'));
});

test('auditQueryFromForm drops empties, numeric page, auditAction not action', () => {
  const o = auditQueryFromForm({ from: ' 2026-12-01 ', to: '', username: ' ', action: 'login.fail', page: '3' });
  assert.deepEqual(o, { from: '2026-12-01', auditAction: 'login.fail', page: 3 });
  assert.ok(!('action' in o));
  const fd = new FormData();
  fd.set('auditAction', 'x.y'); fd.set('username', 'bob'); fd.set('page', 'abc');
  const o2 = auditQueryFromForm(fd);
  assert.deepEqual(o2, { username: 'bob', auditAction: 'x.y', page: 1 });
  assert.ok(!('action' in o2));
  assert.equal(auditQueryFromForm({}).page, 1);
});

test('renderUsersTable status badge per row', () => {
  const out = String(renderUsersTable([
    { username: 'u1', displayName: 'A', role: 'VIEWER', active: true, locked: false },
    { username: 'u2', displayName: 'B', role: 'VIEWER', active: false, locked: false },
    { username: 'u3', displayName: 'C', role: 'VIEWER', active: true, locked: true },
  ]));
  const rows = out.split('<tr>').slice(2);
  assert.equal(rows.length, 3);
  assert.ok(rows[0].includes('badge-ok') && rows[0].includes('>ใช้งาน<'));
  assert.ok(rows[1].includes('badge-muted') && rows[1].includes('>ปิดใช้งาน<'));
  assert.ok(rows[2].includes('badge-warn') && rows[2].includes('>ล็อกชั่วคราว<'));
});

test('renderUsersTable escapes username in attribute and text', () => {
  const out = String(renderUsersTable([
    { username: 'a"<script>', displayName: 'x', role: 'VIEWER', active: true, locked: false },
  ]));
  assert.ok(out.includes('data-username="a&quot;&lt;script&gt;"'));
  assert.ok(out.includes('<td>a&quot;&lt;script&gt;</td>'));
  assert.ok(!out.includes('<script>'));
});

test('auditQueryFromForm maps FormData field named action to auditAction', () => {
  const fd = new FormData();
  fd.set('action', 'login.fail'); fd.set('page', '2');
  const o = auditQueryFromForm(fd);
  assert.deepEqual(o, { auditAction: 'login.fail', page: 2 });
  assert.ok(!('action' in o));
});

test('I3 username rule mirrors the server: admin-users validation and login normalising', async () => {
  const { validateUsernameInput, USERNAME_MESSAGE } = await import('../../web/js/views/admin-users.js');
  const { USERNAME_RE, normalizeUsername } = await import('../../web/js/views/login.js');
  assert.equal(USERNAME_MESSAGE, 'ชื่อผู้ใช้ต้องขึ้นต้นด้วย a-z หรือ 0-9 และมีได้เฉพาะ a-z 0-9 . _ - ยาว 3–32 ตัว');
  ['-x', '-xy', '.ab', '_ab', 'ab', 'Abc', 'a'.repeat(33)].forEach((u) => {
    assert.equal(USERNAME_RE.test(u), false, u);
    assert.equal(validateUsernameInput(u), USERNAME_MESSAGE, u);
  });
  ['a.b', '0ab', 'admin', 'a-b_c.d', 'a'.repeat(32)].forEach((u) => {
    assert.equal(USERNAME_RE.test(u), true, u);
    assert.equal(validateUsernameInput(u), null, u);
  });
  assert.equal(normalizeUsername('  Admin.1 '), 'admin.1');
  assert.equal(normalizeUsername(undefined), '');
});

test('userSaveParams: a new username is lowercased like the login box, so capitals do not block saving', async () => {
  const { userSaveParams, USERNAME_MESSAGE } = await import('../../web/js/views/admin-users.js');
  const f = { username: ' Buakaew ', displayName: ' Buakaew ', role: 'INSURANCE', active: true, pin: '123456' };
  assert.deepEqual(userSaveParams(f, null), {
    params: { username: 'buakaew', displayName: 'Buakaew', role: 'INSURANCE', active: true, pin: '123456' },
  });
  assert.deepEqual(userSaveParams({ ...f, username: 'Bua kaew' }, null), { error: USERNAME_MESSAGE });
  assert.deepEqual(userSaveParams({ ...f, displayName: '  ' }, null), { error: 'กรุณากรอกชื่อที่แสดง' });
  assert.deepEqual(userSaveParams({ ...f, pin: '12' }, null), { error: 'PIN ต้องเป็นตัวเลข 6–12 หลัก' });
  // Editing keeps the stored username and sends no PIN.
  const existing = { username: 'buakaew', displayName: 'B', role: 'VIEWER', active: true };
  assert.deepEqual(userSaveParams({ ...f, username: 'IGNORED', pin: undefined, active: false }, existing), {
    params: { username: 'buakaew', displayName: 'Buakaew', role: 'INSURANCE', active: false },
  });
});
