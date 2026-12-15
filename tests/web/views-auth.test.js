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
  assert.ok(out.includes('ใช้งาน') && out.includes('ปิดใช้งาน') && out.includes('ล็อกชั่วคราว'));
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
