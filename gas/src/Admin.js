function adminUsersList_(params, ctx, svc) {
  const nowMs = svc.clock.nowMs();
  const users = svc.store('core').read('USERS').map(function (u) {
    return { username: u.username, displayName: u.display_name, role: u.role, active: u.active === 'TRUE', locked: isLocked_(u, nowMs) };
  });
  return { users: users };
}

function adminUsersSave_(params, ctx, svc) {
  const p = params || {};
  const username = typeof p.username === 'string' ? p.username : '';
  if (p.active !== undefined && typeof p.active !== 'boolean') throw apiError_('INVALID_INPUT');
  return svc.lock.withLock(function () {
    const existing = CONFIG.USERNAME_RE.test(username) ? findUser_(svc, username) : null;
    if (!existing) {
      const active = p.active !== false;
      if (!p.pin) throw apiError_('INVALID_INPUT', 'ผู้ใช้ใหม่ต้องระบุ PIN');
      createUser_(svc, { username: username, displayName: p.displayName, role: p.role, pin: p.pin });
      if (!active) svc.store('core').update('USERS', 'username', username, { active: 'FALSE' });
      audit_(svc, ctx, 'user.save', 'admin', username, { role: p.role, active: active });
      return {};
    }
    if (ROLES.indexOf(p.role) === -1) throw apiError_('INVALID_INPUT', 'บทบาทไม่ถูกต้อง');
    const active = p.active === undefined ? existing.active === 'TRUE' : p.active;
    const roleChanged = p.role !== existing.role;
    const deactivated = !active && existing.active === 'TRUE';
    if (ctx.user && ctx.user.username === username && (roleChanged || !active)) {
      throw apiError_('INVALID_INPUT', 'ไม่สามารถลดสิทธิ์หรือปิดบัญชีของตัวเองได้');
    }
    const displayName = p.displayName === undefined ? existing.display_name : String(p.displayName || username);
    svc.store('core').update('USERS', 'username', username, { display_name: displayName, role: p.role, active: active ? 'TRUE' : 'FALSE' });
    if (roleChanged || deactivated) revokeUserSessions_(svc, username);
    audit_(svc, ctx, 'user.save', 'admin', username, { role: p.role, active: active });
    return {};
  });
}

function adminUsersResetPin_(params, ctx, svc) {
  const username = params && typeof params.username === 'string' ? params.username : '';
  const newPin = String((params && params.newPin) || '');
  if (!CONFIG.PIN_RE.test(newPin)) throw apiError_('INVALID_INPUT', 'PIN ต้องเป็นตัวเลข 6-12 หลัก');
  return svc.lock.withLock(function () {
    const user = CONFIG.USERNAME_RE.test(username) ? findUser_(svc, username) : null;
    if (!user) throw apiError_('INVALID_INPUT', 'ไม่พบผู้ใช้');
    const salt = newSalt_(svc);
    svc.store('core').update('USERS', 'username', username, { salt: salt, pin_hash: hashPin_(svc, salt, newPin), failed_count: '0', locked_until: '' });
    audit_(svc, ctx, 'user.resetPin', 'admin', username, {});
    return {};
  });
}

function adminAuditList_(params, ctx, svc) {
  const p = params || {};
  const ymd = /^\d{4}-\d{2}-\d{2}$/;
  if (p.from !== undefined && p.from !== '' && !ymd.test(String(p.from))) throw apiError_('INVALID_INPUT');
  if (p.to !== undefined && p.to !== '' && !ymd.test(String(p.to))) throw apiError_('INVALID_INPUT');
  const pageNum = Math.floor(Number(p.page));
  const page = pageNum >= 1 ? pageNum : 1;
  const pageSize = 50;
  // On the wire the request's own "action" is the route, so the action filter arrives as "auditAction".
  const actionFilter = p.auditAction !== undefined ? p.auditAction : p.action;
  const rows = svc.store('core').read('AUDIT').filter(function (r) {
    const day = String(r.ts).slice(0, 10);
    if (p.username && r.username !== p.username) return false;
    if (actionFilter && r.action !== actionFilter) return false;
    if (p.from && day < p.from) return false;
    if (p.to && day > p.to) return false;
    return true;
  });
  rows.sort(function (a, b) { return a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0; });
  return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page: page, pageSize: pageSize };
}
