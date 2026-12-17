import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G } = loadGas();

let svc, sheets, setNow, fake, adminToken, execToken, claimToken;
const call = (action, token, p) => G.handle_({ action, token, ...(p || {}) }, svc);
const login = (u, pin = '123456') => G.authLogin_({ username: u, pin }, G.publicCtx_(), svc).token;
beforeEach(() => {
  fake = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  ({ svc, sheets, setNow } = fake);
  G.createUser_(svc, { username: 'admin1', displayName: 'Admin One', role: 'ADMIN', pin: '123456' });
  G.createUser_(svc, { username: 'exec1', displayName: 'Exec One', role: 'EXECUTIVE', pin: '123456' });
  G.createUser_(svc, { username: 'claim1', displayName: 'Claim One', role: 'CLAIM_STAFF', pin: '123456' });
  adminToken = login('admin1'); execToken = login('exec1'); claimToken = login('claim1');
});

test('cap enforcement on every admin action', () => {
  ['admin.users.list', 'admin.users.save', 'admin.users.resetPin', 'admin.audit.list'].forEach((a) => {
    assert.equal(call(a, execToken).error.code, 'FORBIDDEN', a);
    assert.equal(call(a, undefined).error.code, 'AUTH_REQUIRED', a);
  });
  assert.equal(call('audit.export', undefined, { module: 'tlm', rowCount: 1 }).error.code, 'AUTH_REQUIRED');
  assert.equal(call('audit.export', login('exec1'), { module: 'tlm', rowCount: 1 }).ok, true);
  G.createUser_(svc, { username: 'viewer1', displayName: 'Viewer One', role: 'VIEWER', pin: '123456' });
  assert.equal(call('audit.export', login('viewer1'), { module: 'dmis.rep', rowCount: 1 }).ok, true);
  assert.equal(sheets.core.AUDIT.filter((a) => a.username === 'viewer1' && a.action === 'export').length, 1);
});

test('users.list has no secrets and shows locked/active', () => {
  sheets.core.USERS.find((u) => u.username === 'exec1').locked_until = '2026-12-15T10:10:00+07:00';
  sheets.core.USERS.find((u) => u.username === 'claim1').active = 'FALSE';
  const r = call('admin.users.list', adminToken);
  assert.equal(r.ok, true);
  const users = plain(r.data.users);
  assert.equal(users.length, 3);
  users.forEach((u) => assert.deepEqual(Object.keys(u).sort(), ['active', 'displayName', 'locked', 'role', 'username']));
  assert.ok(!JSON.stringify(r).includes('pin_hash') && !JSON.stringify(r).includes('salt'));
  assert.equal(users.find((u) => u.username === 'exec1').locked, true);
  assert.equal(users.find((u) => u.username === 'admin1').locked, false);
  assert.equal(users.find((u) => u.username === 'claim1').active, false);
  assert.equal(users.find((u) => u.username === 'admin1').active, true);
});

test('save new user then login works; new user needs pin', () => {
  assert.equal(call('admin.users.save', adminToken, { username: 'new1', displayName: 'N', role: 'VIEWER', active: true }).error.code, 'INVALID_INPUT');
  const r = call('admin.users.save', adminToken, { username: 'new1', displayName: 'N', role: 'VIEWER', active: true, pin: '654321' });
  assert.equal(r.ok, true);
  const l = G.handle_({ action: 'auth.login', username: 'new1', pin: '654321' }, svc);
  assert.equal(l.ok, true);
  const row = sheets.core.AUDIT.filter((a) => a.action === 'user.save').pop();
  assert.equal(row.target, 'new1'); assert.deepEqual(JSON.parse(row.detail), { role: 'VIEWER', active: true });
  assert.ok(!JSON.stringify(sheets.core.AUDIT).includes('654321'));
  assert.equal(call('admin.users.save', adminToken, { username: 'new1', role: 'BAD', pin: '654321' }).error.code, 'INVALID_INPUT');
  assert.equal(call('admin.users.save', adminToken, { username: 'x', role: 'VIEWER', pin: '654321' }).error.code, 'INVALID_INPUT');
});

test('cannot demote or deactivate self', () => {
  const a = call('admin.users.save', adminToken, { username: 'admin1', displayName: 'A', role: 'VIEWER', active: true });
  assert.equal(a.error.code, 'INVALID_INPUT'); assert.equal(a.error.message, 'ไม่สามารถลดสิทธิ์หรือปิดบัญชีของตัวเองได้');
  const b = call('admin.users.save', adminToken, { username: 'admin1', displayName: 'A', role: 'ADMIN', active: false });
  assert.equal(b.error.code, 'INVALID_INPUT');
  assert.equal(call('admin.users.save', adminToken, { username: 'admin1', displayName: 'Renamed', role: 'ADMIN', active: true }).ok, true);
  assert.equal(call('auth.me', adminToken).data.user.role, 'ADMIN');
});

test('role change or deactivate revokes sessions; displayName change does not', () => {
  assert.equal(call('admin.users.save', adminToken, { username: 'claim1', displayName: 'Renamed', role: 'CLAIM_STAFF', active: true }).ok, true);
  assert.equal(call('auth.me', claimToken).ok, true);
  assert.equal(call('auth.me', claimToken).data.user.role, 'CLAIM_STAFF');
  assert.equal(sheets.core.USERS.find((u) => u.username === 'claim1').display_name, 'Renamed');
  assert.equal(call('admin.users.save', adminToken, { username: 'claim1', displayName: 'Renamed', role: 'VIEWER', active: true }).ok, true);
  assert.equal(call('auth.me', claimToken).data.user, null);
  const t2 = login('exec1');
  assert.equal(call('admin.users.save', adminToken, { username: 'exec1', displayName: 'E', role: 'EXECUTIVE', active: false }).ok, true);
  assert.equal(call('auth.me', t2).data.user, null);
  assert.equal(sheets.core.USERS.find((u) => u.username === 'exec1').active, 'FALSE');
  assert.equal(call('admin.users.save', adminToken, { username: 'ghost', role: 'VIEWER', active: true }).error.code, 'INVALID_INPUT');
});

test('resetPin works, clears lock, audited without pin', () => {
  const u = sheets.core.USERS.find((x) => x.username === 'exec1');
  u.failed_count = '3'; u.locked_until = '2026-12-15T10:10:00+07:00';
  assert.equal(call('admin.users.resetPin', adminToken, { username: 'exec1', newPin: '12ab' }).error.code, 'INVALID_INPUT');
  assert.equal(call('admin.users.resetPin', adminToken, { username: 'nobody', newPin: '777777' }).error.code, 'INVALID_INPUT');
  assert.equal(call('admin.users.resetPin', adminToken, { username: 'exec1', newPin: '777777' }).ok, true);
  assert.equal(u.failed_count, '0'); assert.equal(u.locked_until, '');
  assert.equal(G.handle_({ action: 'auth.login', username: 'exec1', pin: '777777' }, svc).ok, true);
  assert.equal(G.handle_({ action: 'auth.login', username: 'exec1', pin: '123456' }, svc).ok, false);
  const row = sheets.core.AUDIT.find((a) => a.action === 'user.resetPin');
  assert.equal(row.target, 'exec1'); assert.ok(!row.detail.includes('777777'));
});

test('audit.list filters, newest first, pageSize 100', () => {
  sheets.core.AUDIT.length = 0;
  const mk = (ts, username, action) => ({ ts, username, role: 'ADMIN', action, module: 'm', target: '-', detail: '{}' });
  sheets.core.AUDIT.push(mk('2026-12-10T09:00:00+07:00', 'u1', 'a'), mk('2026-12-12T09:00:00+07:00', 'u1', 'a'),
    mk('2026-12-14T09:00:00+07:00', 'u1', 'b'), mk('2026-12-12T11:00:00+07:00', 'u2', 'a'), mk('2026-12-15T08:00:00+07:00', 'u1', 'a'));
  const r = call('admin.audit.list', adminToken, { username: 'u1', from: '2026-12-11', to: '2026-12-14' });
  assert.equal(r.ok, true); assert.equal(r.data.pageSize, 100); assert.equal(r.data.page, 1); assert.equal(r.data.total, 2);
  assert.deepEqual(plain(r.data.rows).map((x) => x.ts), ['2026-12-14T09:00:00+07:00', '2026-12-12T09:00:00+07:00']);
  assert.equal(call('admin.audit.list', adminToken, { auditAction: 'b' }).data.total, 1);
  assert.equal(G.adminAuditList_({ action: 'b' }, null, svc).total, 1);
  const all = call('admin.audit.list', adminToken, {});
  assert.equal(all.data.rows[0].ts.slice(0, 10) >= all.data.rows[all.data.rows.length - 1].ts.slice(0, 10), true);
  for (let i = 0; i < 110; i++) sheets.core.AUDIT.push(mk('2026-12-01T00:' + String(Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0') + '+07:00', 'u3', 'z'));
  const p1 = call('admin.audit.list', adminToken, { username: 'u3' }); const p2 = call('admin.audit.list', adminToken, { username: 'u3', page: 2 });
  assert.equal(p1.data.rows.length, 100); assert.equal(p2.data.rows.length, 10); assert.equal(p2.data.page, 2); assert.equal(p1.data.total, 110);
  assert.equal(call('admin.audit.list', adminToken, { from: 'bad' }).error.code, 'INVALID_INPUT');
});

test('audit.export logs export / export.unmasked and validates', () => {
  const t = login('exec1');
  assert.equal(call('audit.export', t, { module: 'tlm', rowCount: 12, masked: true }).ok, true);
  assert.equal(call('audit.export', t, { module: 'tlm', rowCount: 3, masked: false }).ok, true);
  const rows = sheets.core.AUDIT.filter((a) => a.action.indexOf('export') === 0);
  assert.deepEqual(rows.map((r) => r.action), ['export', 'export.unmasked']);
  assert.equal(rows[0].module, 'tlm'); assert.deepEqual(JSON.parse(rows[0].detail), { rowCount: 12 });
  ['', 'x'.repeat(33), 5, null].forEach((m) => assert.equal(call('audit.export', t, { module: m, rowCount: 1 }).error.code, 'INVALID_INPUT'));
  [-1, 1.5, '3', null].forEach((n) => assert.equal(call('audit.export', t, { module: 'tlm', rowCount: n }).error.code, 'INVALID_INPUT'));
});

test('handle_ params cannot be polluted via __proto__', () => {
  let seen;
  const table = { 'test.p': { cap: 'view.summary', fn: (p) => { seen = p; return {}; } } };
  const req = JSON.parse('{"action":"test.p","__proto__":{"role":"ADMIN"},"a":1}');
  assert.equal(G.handle_(req, svc, table).ok, true);
  assert.equal(seen.role, undefined); assert.equal(seen.a, 1);
});

test('unmask / logout update the same response meta', () => {
  const r = call('auth.unmask', claimToken, { reason: 'ตรวจเคลม' });
  assert.equal(r.meta.masked, false); assert.equal(r.meta.unmaskUntil, '2026-12-15T10:15:00+07:00');
  const o = call('auth.logout', claimToken);
  assert.equal(o.meta.masked, true); assert.equal(o.meta.unmaskUntil, null);
});

test('I3 resetPin and save throw INTERNAL when the USERS update hits no row', () => {
  fake.failUpdate.add('USERS');
  assert.equal(call('admin.users.resetPin', adminToken, { username: 'exec1', newPin: '777777' }).error.code, 'INTERNAL');
  assert.equal(call('admin.users.save', adminToken, { username: 'exec1', displayName: 'E', role: 'VIEWER', active: true }).error.code, 'INTERNAL');
  assert.equal(call('admin.users.save', adminToken, { username: 'new2', displayName: 'N', role: 'VIEWER', active: false, pin: '654321' }).error.code, 'INTERNAL');
});

test('I2 resetPin ends the user\'s sessions at once, with their unmask grant', () => {
  assert.equal(call('auth.unmask', claimToken, { reason: 'ตรวจเคลม' }).ok, true);
  assert.equal(call('admin.users.resetPin', adminToken, { username: 'claim1', newPin: '777777' }).ok, true);
  assert.equal(G.resolveSession_(svc, claimToken).role, 'PUBLIC');
  assert.equal(svc.cache.get('unmask:' + claimToken), null);
  assert.equal(G.resolveSession_(svc, execToken).role, 'EXECUTIVE');
});

const loseIdx = (u) => fake.cacheMap.delete('sessidx:' + u);
const at300 = '2026-12-15T10:05:00+07:00';
const at301 = '2026-12-15T10:05:01+07:00';

test('I2 lost sessidx: a role change is caught by the recheck after 300 s, not before', () => {
  loseIdx('claim1');
  assert.equal(call('admin.users.save', adminToken, { username: 'claim1', displayName: 'Claim One', role: 'VIEWER', active: true }).ok, true);
  assert.equal(G.resolveSession_(svc, claimToken).role, 'CLAIM_STAFF');
  setNow(at300);
  assert.equal(G.resolveSession_(svc, claimToken).role, 'CLAIM_STAFF');
  setNow(at301);
  assert.equal(G.resolveSession_(svc, claimToken).role, 'PUBLIC');
  assert.equal(svc.cache.get('sess:' + claimToken), null);
});

test('I2 lost sessidx: a deactivation is caught by the recheck after 300 s, not before', () => {
  loseIdx('exec1');
  assert.equal(call('admin.users.save', adminToken, { username: 'exec1', displayName: 'Exec One', role: 'EXECUTIVE', active: false }).ok, true);
  assert.equal(G.resolveSession_(svc, execToken).role, 'EXECUTIVE');
  setNow(at300);
  assert.equal(G.resolveSession_(svc, execToken).role, 'EXECUTIVE');
  setNow(at301);
  assert.equal(G.resolveSession_(svc, execToken).role, 'PUBLIC');
});

test('I2 lost sessidx: a PIN reset is caught by the recheck after 300 s, not before; unmask grant dropped', () => {
  assert.equal(call('auth.unmask', claimToken, { reason: 'ตรวจเคลม' }).ok, true);
  loseIdx('claim1');
  assert.equal(call('admin.users.resetPin', adminToken, { username: 'claim1', newPin: '777777' }).ok, true);
  assert.equal(G.resolveSession_(svc, claimToken).role, 'CLAIM_STAFF');
  setNow(at300);
  assert.equal(G.resolveSession_(svc, claimToken).unmasked, true);
  setNow(at301);
  assert.equal(G.resolveSession_(svc, claimToken).role, 'PUBLIC');
  assert.equal(svc.cache.get('unmask:' + claimToken), null);
  assert.equal(G.resolveSession_(svc, adminToken).role, 'ADMIN');
});

test('M2 audit.export: module must be a short code; an unmasked session always logs export.unmasked', () => {
  ['1103700000011', 'TLM', '-tlm', 'tlm mod', 'นาย ก', 'a'.repeat(33)].forEach((m) =>
    assert.equal(call('audit.export', execToken, { module: m, rowCount: 1 }).error.code, 'INVALID_INPUT', m));
  ['tlm', 'dmis.rep', 'a', 'a'.repeat(32)].forEach((m) =>
    assert.equal(call('audit.export', execToken, { module: m, rowCount: 1 }).ok, true, m));
  assert.ok(!JSON.stringify(sheets.core.AUDIT).includes('1103700000011'));
  assert.equal(call('auth.unmask', claimToken, { reason: 'ตรวจเคลม' }).ok, true);
  assert.equal(call('audit.export', claimToken, { module: 'tlm', rowCount: 4, masked: true }).ok, true);
  assert.equal(call('audit.export', claimToken, { module: 'tlm', rowCount: 4 }).ok, true);
  const rows = sheets.core.AUDIT.filter((a) => a.username === 'claim1' && a.action.indexOf('export') === 0);
  assert.deepEqual(rows.map((r) => r.action), ['export.unmasked', 'export.unmasked']);
});
