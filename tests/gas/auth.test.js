import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G, ev } = loadGas();

let svc, sheets, setNow, fake;
const MSG = 'ชื่อผู้ใช้หรือ PIN ไม่ถูกต้อง';
const login = (u, p) => G.authLogin_({ username: u, pin: p }, G.publicCtx_(), svc);
const throwsCode = (fn, code, msg) => assert.throws(fn, (e) => e.apiCode === code && (!msg || e.apiMessage === msg));

beforeEach(() => {
  fake = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  ({ svc, sheets, setNow } = fake);
  G.createUser_(svc, { username: 'claim1', displayName: 'Claim One', role: 'CLAIM_STAFF', pin: '123456' });
  G.createUser_(svc, { username: 'viewer1', displayName: 'Viewer One', role: 'VIEWER', pin: '123456' });
});

test('publicCtx_ shape', () => {
  const c = plain(G.publicCtx_());
  assert.deepEqual(c, { user: null, role: 'PUBLIC', caps: ['view.summary'], token: null, unmasked: false, unmaskUntil: null, cachedAt: null });
});
test('createUser_ validation and duplicates', () => {
  throwsCode(() => G.createUser_(svc, { username: 'claim1', role: 'VIEWER', pin: '123456' }), 'CONFLICT');
  throwsCode(() => G.createUser_(svc, { username: 'Bad Name', role: 'VIEWER', pin: '123456' }), 'INVALID_INPUT');
  throwsCode(() => G.createUser_(svc, { username: 'okname', role: 'NOPE', pin: '123456' }), 'INVALID_INPUT');
  throwsCode(() => G.createUser_(svc, { username: 'okname', role: 'VIEWER', pin: '12345' }), 'INVALID_INPUT');
});
test('hashPin_ without pepper is INTERNAL', () => {
  const f = makeFakeSvc();
  throwsCode(() => G.hashPin_(f.svc, 's', '123456'), 'INTERNAL');
});
test('login ok: token, caps, audit without pin', () => {
  const r = login('claim1', '123456');
  assert.ok(r.token.length >= 32); assert.equal(r.user.role, 'CLAIM_STAFF');
  assert.ok(r.caps.includes('unmask'));
  const c = G.resolveSession_(svc, r.token);
  assert.equal(c.user.username, 'claim1');
  assert.equal(c.token, r.token); assert.equal(c.cachedAt, null);
  const a = sheets.core.AUDIT.at(-1); assert.equal(a.action, 'login.ok'); assert.ok(!a.detail.includes('123456'));
  assert.equal(a.target, 'claim1');
});
test('stored hash never contains pin; salts differ', () => {
  const [a, b] = sheets.core.USERS;
  for (const u of [a, b]) { assert.notEqual(u.pin_hash, '123456'); assert.ok(!u.pin_hash.includes('123456')); assert.ok(!u.salt.includes('123456')); }
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.pin_hash, b.pin_hash);
  assert.equal(a.active, 'TRUE'); assert.equal(a.failed_count, '0');
});
test('wrong pin, unknown user, inactive user → same INVALID_INPUT message', () => {
  sheets.core.USERS.find((u) => u.username === 'viewer1').active = 'FALSE';
  throwsCode(() => login('claim1', '000000'), 'INVALID_INPUT', MSG);
  throwsCode(() => login('nobody', '123456'), 'INVALID_INPUT', MSG);
  throwsCode(() => login('viewer1', '123456'), 'INVALID_INPUT', MSG);
});
test('5 failures lock 15 minutes, then reset', () => {
  for (let i = 0; i < 4; i++) throwsCode(() => login('claim1', '000000'), 'INVALID_INPUT');
  throwsCode(() => login('claim1', '000000'), 'LOCKED');
  const u = sheets.core.USERS[0];
  assert.equal(u.failed_count, '0');
  assert.equal(u.locked_until, '2026-12-15T10:15:00+07:00');
  throwsCode(() => login('claim1', '123456'), 'LOCKED');
  assert.equal(u.failed_count, '0');
  setNow('2026-12-15T10:16:00+07:00');
  assert.ok(login('claim1', '123456').token);
  assert.equal(u.failed_count, '0'); assert.equal(u.locked_until, '');
  const fails = sheets.core.AUDIT.filter((a) => a.action === 'login.fail');
  assert.equal(fails.length, 5);
  for (const a of sheets.core.AUDIT) { assert.ok(!a.detail.includes('000000')); assert.ok(!a.detail.includes('123456')); }
});
test('after lock expires a wrong pin starts a fresh count', () => {
  for (let i = 0; i < 5; i++) try { login('claim1', '000000'); } catch (e) { /* expected */ }
  setNow('2026-12-15T10:16:00+07:00');
  throwsCode(() => login('claim1', '000000'), 'INVALID_INPUT', MSG);
  assert.equal(sheets.core.USERS[0].failed_count, '1');
});
test('session slides and expires', () => {
  const { token } = login('claim1', '123456');
  setNow('2026-12-15T15:59:00+07:00'); assert.equal(G.resolveSession_(svc, token).user.username, 'claim1');
  setNow('2026-12-15T21:58:00+07:00'); assert.equal(G.resolveSession_(svc, token).user.username, 'claim1');
  setNow('2026-12-16T03:59:00+07:00'); assert.equal(G.resolveSession_(svc, token).role, 'PUBLIC');
});
test('unknown or empty token is PUBLIC', () => {
  assert.equal(G.resolveSession_(svc, null).role, 'PUBLIC');
  assert.equal(G.resolveSession_(svc, 'nope').role, 'PUBLIC');
});
test('logout removes session and unmask grant; me', () => {
  const r = login('claim1', '123456');
  let c = G.resolveSession_(svc, r.token);
  assert.deepEqual(plain(G.authMe_({}, c, svc)), { user: plain(c.user), caps: plain(c.caps), unmaskUntil: null });
  G.authUnmask_({ reason: 'ตรวจสอบเคลม' }, c, svc);
  G.authLogout_({}, c, svc);
  assert.equal(G.resolveSession_(svc, r.token).role, 'PUBLIC');
  assert.equal(svc.cache.get('unmask:' + r.token), null);
});
test('changePin', () => {
  const r = login('claim1', '123456');
  const c = G.resolveSession_(svc, r.token);
  throwsCode(() => G.authChangePin_({ oldPin: '999999', newPin: '654321' }, c, svc), 'INVALID_INPUT');
  throwsCode(() => G.authChangePin_({ oldPin: '123456', newPin: '12345' }, c, svc), 'INVALID_INPUT');
  G.authChangePin_({ oldPin: '123456', newPin: '654321' }, c, svc);
  throwsCode(() => login('claim1', '123456'), 'INVALID_INPUT');
  assert.ok(login('claim1', '654321').token);
  assert.ok(sheets.core.AUDIT.some((a) => a.action === 'pin.change'));
  for (const a of sheets.core.AUDIT) assert.ok(!a.detail.includes('654321'));
});
test('unmask 15 minutes with reason', () => {
  const r = login('claim1', '123456');
  const c = G.resolveSession_(svc, r.token);
  for (const bad of ['', '  ab ', undefined]) {
    throwsCode(() => G.authUnmask_({ reason: bad }, c, svc), 'INVALID_INPUT', 'กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร');
  }
  const out = G.authUnmask_({ reason: 'ตรวจสอบเคลม' }, c, svc);
  assert.equal(out.unmaskUntil, '2026-12-15T10:15:00+07:00');
  const c2 = G.resolveSession_(svc, r.token);
  assert.equal(c2.unmasked, true); assert.equal(c2.unmaskUntil, '2026-12-15T10:15:00+07:00');
  setNow('2026-12-15T10:16:00+07:00');
  const c3 = G.resolveSession_(svc, r.token);
  assert.equal(c3.unmasked, false); assert.equal(c3.unmaskUntil, null);
  const a = sheets.core.AUDIT.find((x) => x.action === 'unmask');
  assert.equal(JSON.parse(a.detail).reason, 'ตรวจสอบเคลม');
});
test('unmask requires login', () => {
  throwsCode(() => G.authUnmask_({ reason: 'ตรวจสอบเคลม' }, G.publicCtx_(), svc), 'AUTH_REQUIRED');
});
test('revokeUserSessions_ kills all tokens of a user', () => {
  const a = login('claim1', '123456'), b = login('claim1', '123456');
  const o = login('viewer1', '123456');
  G.revokeUserSessions_(svc, 'claim1');
  assert.equal(G.resolveSession_(svc, a.token).role, 'PUBLIC');
  assert.equal(G.resolveSession_(svc, b.token).role, 'PUBLIC');
  assert.equal(G.resolveSession_(svc, o.token).role, 'VIEWER');
});
test('fake store stringifies values', () => {
  svc.store('core').append('AUDIT', [{ ts: 1, username: 'x', role: 'r', action: 'a', module: 'm', target: 't', detail: 5 }]);
  assert.equal(sheets.core.AUDIT.at(-1).ts, '1');
});
test('unmask: audit failure leaves no grant', () => {
  const r = login('claim1', '123456');
  const c = G.resolveSession_(svc, r.token);
  fake.failAppend.add('AUDIT');
  assert.throws(() => G.authUnmask_({ reason: 'ตรวจสอบเคลม' }, c, svc));
  fake.failAppend.clear();
  assert.equal(G.resolveSession_(svc, r.token).unmasked, false);
});
test('unmask: reason length cap and national id masking', () => {
  const r = login('claim1', '123456');
  const c = G.resolveSession_(svc, r.token);
  throwsCode(() => G.authUnmask_({ reason: 'ก'.repeat(201) }, c, svc), 'INVALID_INPUT', 'เหตุผลต้องไม่เกิน 200 ตัวอักษร');
  G.authUnmask_({ reason: 'ตรวจ 1103700012345 เคลม' }, c, svc);
  const a = sheets.core.AUDIT.find((x) => x.action === 'unmask');
  assert.ok(a.detail.includes('110******2345')); assert.ok(!a.detail.includes('1103700012345'));
});
test('login audit never records raw unknown username', () => {
  throwsCode(() => login('1103700012345', '123456'), 'INVALID_INPUT', MSG);
  throwsCode(() => login('=cmd()', '123456'), 'INVALID_INPUT', MSG);
  throwsCode(() => login('nobody', '123456'), 'INVALID_INPUT', MSG);
  const rows = sheets.core.AUDIT.filter((a) => a.action === 'login.fail');
  assert.equal(rows.length, 3);
  for (const a of rows) { assert.equal(a.target, '-'); assert.equal(a.detail, '{"reason":"unknown_user"}'); assert.ok(!JSON.stringify(a).includes('1103700012345')); }
});
test('login and changePin run under the lock', () => {
  const before = fake.lockCalls;
  const r = login('claim1', '123456');
  assert.equal(fake.lockCalls, before + 1);
  G.authChangePin_({ oldPin: '123456', newPin: '654321' }, G.resolveSession_(svc, r.token), svc);
  assert.equal(fake.lockCalls, before + 2);
});
test('changePin wrong oldPin is throttled, audited, and locks login too', () => {
  const r = login('claim1', '123456');
  const c = G.resolveSession_(svc, r.token);
  for (let i = 0; i < 4; i++) throwsCode(() => G.authChangePin_({ oldPin: '000000', newPin: '654321' }, c, svc), 'INVALID_INPUT');
  throwsCode(() => G.authChangePin_({ oldPin: '000000', newPin: '654321' }, c, svc), 'LOCKED');
  throwsCode(() => G.authChangePin_({ oldPin: '123456', newPin: '654321' }, c, svc), 'LOCKED');
  throwsCode(() => login('claim1', '123456'), 'LOCKED');
  const fails = sheets.core.AUDIT.filter((a) => a.action === 'pin.change.fail');
  assert.equal(fails.length, 5);
  for (const a of sheets.core.AUDIT) assert.ok(!a.detail.includes('000000') && !a.detail.includes('654321'));
  setNow('2026-12-15T10:16:00+07:00');
  assert.ok(login('claim1', '123456').token);
});
test('I3 USERNAME_RE must start with a-z or 0-9', () => {
  const re = ev('CONFIG.USERNAME_RE');
  ['-x', '-xy', '.ab', '_ab', 'ab', 'A.b', 'a'.repeat(33)].forEach((u) => assert.equal(re.test(u), false, u));
  ['a.b', '0ab', 'admin', 'a-b_c.d', 'a'.repeat(32)].forEach((u) => assert.equal(re.test(u), true, u));
  throwsCode(() => G.createUser_(svc, { username: '-xy', role: 'VIEWER', pin: '123456' }), 'INVALID_INPUT');
});
test('I3 a USERS update that hits no row is INTERNAL (changePin, login, wrong PIN)', () => {
  const r = login('claim1', '123456');
  const c = G.resolveSession_(svc, r.token);
  fake.failUpdate.add('USERS');
  throwsCode(() => G.authChangePin_({ oldPin: '123456', newPin: '654321' }, c, svc), 'INTERNAL');
  throwsCode(() => login('claim1', '123456'), 'INTERNAL');
  throwsCode(() => login('claim1', '000000'), 'INTERNAL');
  fake.failUpdate.clear();
  assert.ok(login('claim1', '123456').token);
});
test('I2 login stores stamp and checkedAt; the 300 s recheck refreshes checkedAt', () => {
  assert.equal(ev('CONFIG.SESSION_RECHECK_SEC'), 300);
  const r = login('claim1', '123456');
  const u = sheets.core.USERS.find((x) => x.username === 'claim1');
  const s = JSON.parse(svc.cache.get('sess:' + r.token));
  assert.equal(s.checkedAt, Date.parse('2026-12-15T10:00:00+07:00'));
  assert.equal(s.stamp, svc.crypto.sha256Hex(u.salt + '|' + u.role + '|' + u.active).slice(0, 16));
  setNow('2026-12-15T10:05:00+07:00');
  assert.equal(G.resolveSession_(svc, r.token).role, 'CLAIM_STAFF');
  assert.equal(JSON.parse(svc.cache.get('sess:' + r.token)).checkedAt, Date.parse('2026-12-15T10:00:00+07:00'));
  setNow('2026-12-15T10:05:01+07:00');
  assert.equal(G.resolveSession_(svc, r.token).role, 'CLAIM_STAFF');
  assert.equal(JSON.parse(svc.cache.get('sess:' + r.token)).checkedAt, Date.parse('2026-12-15T10:05:01+07:00'));
});
test('I2 recheck: a user removed from USERS loses the session and its unmask grant', () => {
  const r = login('claim1', '123456');
  G.authUnmask_({ reason: 'ตรวจสอบเคลม' }, G.resolveSession_(svc, r.token), svc);
  sheets.core.USERS.splice(sheets.core.USERS.findIndex((x) => x.username === 'claim1'), 1);
  assert.equal(G.resolveSession_(svc, r.token).role, 'CLAIM_STAFF');
  setNow('2026-12-15T10:05:01+07:00');
  assert.equal(G.resolveSession_(svc, r.token).role, 'PUBLIC');
  assert.equal(svc.cache.get('sess:' + r.token), null);
  assert.equal(svc.cache.get('unmask:' + r.token), null);
});
test('I2 a session without stamp/checkedAt is rechecked at once and dropped', () => {
  svc.cache.put('sess:legacy', JSON.stringify({ username: 'claim1', displayName: 'Claim One', role: 'CLAIM_STAFF' }), 600);
  assert.equal(G.resolveSession_(svc, 'legacy').role, 'PUBLIC');
  svc.cache.put('sess:junk', 'null', 600);
  assert.equal(G.resolveSession_(svc, 'junk').role, 'PUBLIC');
});
test('I2 changePin ends the other sessions, keeps the current one past the recheck', () => {
  const a = login('claim1', '123456'), b = login('claim1', '123456');
  const o = login('viewer1', '123456');
  G.authUnmask_({ reason: 'ตรวจสอบเคลม' }, G.resolveSession_(svc, b.token), svc);
  const ca = G.resolveSession_(svc, a.token);
  G.authChangePin_({ oldPin: '123456', newPin: '654321' }, ca, svc);
  assert.equal(G.resolveSession_(svc, b.token).role, 'PUBLIC');
  assert.equal(svc.cache.get('unmask:' + b.token), null);
  assert.deepEqual(JSON.parse(svc.cache.get('sessidx:claim1')), [a.token]);
  assert.equal(G.resolveSession_(svc, a.token).user.username, 'claim1');
  assert.equal(G.resolveSession_(svc, o.token).role, 'VIEWER');
  setNow('2026-12-15T10:05:01+07:00');
  assert.equal(G.resolveSession_(svc, a.token).user.username, 'claim1');
  assert.equal(G.resolveSession_(svc, b.token).role, 'PUBLIC');
});
test('M1 unmask reason masks 13-digit IDs written with dashes or single spaces', () => {
  const r = login('claim1', '123456');
  const c = G.resolveSession_(svc, r.token);
  G.authUnmask_({ reason: 'ตรวจ 1-1037-00000-01-1 เคลม' }, c, svc);
  G.authUnmask_({ reason: 'ตรวจ 1 1037 00000 01 1 เคลม' }, c, svc);
  G.authUnmask_({ reason: 'ตรวจ 1103700000011 เคลม' }, c, svc);
  const rows = sheets.core.AUDIT.filter((x) => x.action === 'unmask');
  assert.equal(rows.length, 3);
  for (const a of rows) {
    assert.equal(JSON.parse(a.detail).reason, 'ตรวจ 110******0011 เคลม');
    assert.ok(!/\d(?:[ -]?\d){12}/.test(a.detail));
  }
});
test('unmask reason uses maskIdsInText_ (Thai digits, other separators)', () => {
  const r = login('claim1', '123456');
  const c = G.resolveSession_(svc, r.token);
  G.authUnmask_({ reason: 'ตรวจ ๑๑๐๓๗๐๐๐๑๒๓๔๕' }, c, svc);
  G.authUnmask_({ reason: 'ตรวจ 1.1037.00012.34.5 และ 1/1037/00012/34/5' }, c, svc);
  const rows = sheets.core.AUDIT.filter((x) => x.action === 'unmask');
  assert.equal(rows.length, 2);
  for (const a of rows) {
    assert.ok(!a.detail.includes('1037'));
    assert.ok(a.detail.includes('110******2345'));
  }
});
