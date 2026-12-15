function publicCtx_() {
  return { user: null, role: 'PUBLIC', caps: capsOf_('PUBLIC'), token: null, unmasked: false, unmaskUntil: null, cachedAt: null };
}

function hashPin_(svc, salt, pin) {
  const pepper = svc.props.get('PIN_PEPPER');
  if (!pepper) throw apiError_('INTERNAL');
  return svc.crypto.sha256Hex(salt + ':' + pepper + ':' + pin);
}

function newSalt_(svc) {
  return svc.crypto.uuid().replace(/-/g, '');
}

function findUser_(svc, username) {
  const rows = svc.store('core').read('USERS');
  for (let i = 0; i < rows.length; i++) if (rows[i].username === username) return rows[i];
  return null;
}

function createUser_(svc, p) {
  const username = String((p && p.username) || '');
  const role = p && p.role;
  const pin = String((p && p.pin) || '');
  if (!CONFIG.USERNAME_RE.test(username)) throw apiError_('INVALID_INPUT', 'ชื่อผู้ใช้ไม่ถูกต้อง');
  if (ROLES.indexOf(role) === -1) throw apiError_('INVALID_INPUT', 'บทบาทไม่ถูกต้อง');
  if (!CONFIG.PIN_RE.test(pin)) throw apiError_('INVALID_INPUT', 'PIN ต้องเป็นตัวเลข 6-12 หลัก');
  if (findUser_(svc, username)) throw apiError_('CONFLICT', 'มีชื่อผู้ใช้นี้แล้ว');
  const salt = newSalt_(svc);
  svc.store('core').append('USERS', [{
    username: username,
    display_name: String((p && p.displayName) || username),
    role: role,
    pin_hash: hashPin_(svc, salt, pin),
    salt: salt,
    active: 'TRUE',
    failed_count: '0',
    locked_until: '',
    created_at: svc.clock.nowIso(),
  }]);
}

// A USERS update must hit the user's row; a miss means the sheet and the caller disagree, so nothing may report success.
function updateUserRow_(svc, username, patch) {
  if (!svc.store('core').update('USERS', 'username', username, patch)) throw apiError_('INTERNAL');
}

function readIdx_(svc, username) {
  const raw = svc.cache.get('sessidx:' + username);
  if (!raw) return [];
  try { const a = JSON.parse(raw); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}

// Fingerprint of what a session depends on. The salt changes on every PIN set, so a PIN reset or change alters it too.
function sessionStamp_(svc, user) {
  return svc.crypto.sha256Hex(user.salt + '|' + user.role + '|' + user.active).slice(0, 16);
}

// Stores sess:<token> (with stamp and checkedAt) for a USERS row and adds the token to the user's index.
function writeSession_(svc, token, user, nowMs) {
  const sess = { username: user.username, displayName: user.display_name, role: user.role, stamp: sessionStamp_(svc, user), checkedAt: nowMs };
  svc.cache.put('sess:' + token, JSON.stringify(sess), CONFIG.SESSION_TTL_SEC);
  const idx = readIdx_(svc, user.username);
  if (idx.indexOf(token) === -1) idx.push(token);
  svc.cache.put('sessidx:' + user.username, JSON.stringify(idx), CONFIG.SESSION_TTL_SEC);
}

function resolveSession_(svc, token) {
  if (!token) return publicCtx_();
  let raw = svc.cache.get('sess:' + token);
  if (!raw) return publicCtx_();
  let s;
  try { s = JSON.parse(raw); } catch (e) { return publicCtx_(); }
  if (!s || typeof s !== 'object') return publicCtx_();
  const nowMs = svc.clock.nowMs();
  // sessidx lives only in the cache and can be lost, so every session re-reads its USERS row now and then.
  if (nowMs - (Number(s.checkedAt) || 0) > CONFIG.SESSION_RECHECK_SEC * 1000) {
    const user = findUser_(svc, s.username);
    if (!user || user.active !== 'TRUE' || sessionStamp_(svc, user) !== s.stamp) {
      svc.cache.removeAll(['sess:' + token, 'unmask:' + token]);
      return publicCtx_();
    }
    s.checkedAt = nowMs;
    raw = JSON.stringify(s);
  }
  svc.cache.put('sess:' + token, raw, CONFIG.SESSION_TTL_SEC);
  const idx = readIdx_(svc, s.username);
  if (idx.indexOf(token) === -1) idx.push(token);
  svc.cache.put('sessidx:' + s.username, JSON.stringify(idx), CONFIG.SESSION_TTL_SEC);
  const until = svc.cache.get('unmask:' + token);
  const unmasked = !!until && Date.parse(until) > nowMs;
  return {
    user: { username: s.username, displayName: s.displayName, role: s.role },
    role: s.role,
    caps: capsOf_(s.role),
    token: token,
    unmasked: unmasked,
    unmaskUntil: unmasked ? until : null,
    cachedAt: null,
  };
}

function revokeUserSessions_(svc, username) {
  const idx = readIdx_(svc, username);
  const keys = [];
  idx.forEach(function (t) { keys.push('sess:' + t); keys.push('unmask:' + t); });
  if (keys.length) svc.cache.removeAll(keys);
  svc.cache.remove('sessidx:' + username);
}

function isLocked_(user, nowMs) {
  return !!user.locked_until && Date.parse(user.locked_until) > nowMs;
}

// Counts one wrong PIN; the Nth consecutive failure sets the lock and resets the counter. Returns true if locked now.
function recordPinFailure_(svc, user, nowMs) {
  const count = (Number(user.failed_count) || 0) + 1;
  const patch = { failed_count: String(count) };
  const locked = count >= CONFIG.LOCK_AFTER_FAILS;
  if (locked) { patch.failed_count = '0'; patch.locked_until = toBangkokIso_(nowMs + CONFIG.LOCK_MINUTES * 60000); }
  updateUserRow_(svc, user.username, patch);
  return locked;
}

function authLogin_(params, ctx, svc) {
  const rawName = params && typeof params.username === 'string' ? params.username : '';
  const pin = String((params && params.pin) || '');
  const bad = apiError_('INVALID_INPUT', 'ชื่อผู้ใช้หรือ PIN ไม่ถูกต้อง');
  return svc.lock.withLock(function () {
    const user = CONFIG.USERNAME_RE.test(rawName) ? findUser_(svc, rawName) : null;
    if (!user) {
      audit_(svc, ctx, 'login.fail', 'auth', '-', { reason: 'unknown_user' });
      throw bad;
    }
    const username = user.username;
    const nowMs = svc.clock.nowMs();
    if (user.active !== 'TRUE') {
      audit_(svc, ctx, 'login.fail', 'auth', username, {});
      throw bad;
    }
    if (isLocked_(user, nowMs)) {
      audit_(svc, ctx, 'login.locked', 'auth', username, {});
      throw apiError_('LOCKED');
    }
    if (hashPin_(svc, user.salt, pin) !== user.pin_hash) {
      const locked = recordPinFailure_(svc, user, nowMs);
      audit_(svc, ctx, 'login.fail', 'auth', username, { failed_count: (Number(user.failed_count) || 0) + 1 });
      throw locked ? apiError_('LOCKED') : bad;
    }
    updateUserRow_(svc, username, { failed_count: '0', locked_until: '' });
    const token = (svc.crypto.uuid() + svc.crypto.uuid()).replace(/-/g, '');
    writeSession_(svc, token, user, nowMs);
    const loggedIn = resolveSession_(svc, token);
    audit_(svc, loggedIn, 'login.ok', 'auth', username, {});
    return { token: token, user: loggedIn.user, caps: loggedIn.caps };
  });
}

function authLogout_(params, ctx, svc) {
  if (ctx.token) svc.cache.removeAll(['sess:' + ctx.token, 'unmask:' + ctx.token]);
  ctx.unmasked = false;
  ctx.unmaskUntil = null;
  return {};
}

function authMe_(params, ctx) {
  return { user: ctx.user, caps: ctx.caps, unmaskUntil: ctx.unmaskUntil };
}

function authChangePin_(params, ctx, svc) {
  if (!ctx.user) throw apiError_('AUTH_REQUIRED');
  const oldPin = String((params && params.oldPin) || '');
  const newPin = String((params && params.newPin) || '');
  return svc.lock.withLock(function () {
    const user = findUser_(svc, ctx.user.username);
    if (!user) throw apiError_('AUTH_REQUIRED');
    const nowMs = svc.clock.nowMs();
    if (isLocked_(user, nowMs)) {
      audit_(svc, ctx, 'pin.change.locked', 'auth', user.username, {});
      throw apiError_('LOCKED');
    }
    if (hashPin_(svc, user.salt, oldPin) !== user.pin_hash) {
      const locked = recordPinFailure_(svc, user, nowMs);
      audit_(svc, ctx, 'pin.change.fail', 'auth', user.username, {});
      throw locked ? apiError_('LOCKED') : apiError_('INVALID_INPUT', 'PIN เดิมไม่ถูกต้อง');
    }
    if (!CONFIG.PIN_RE.test(newPin)) throw apiError_('INVALID_INPUT', 'PIN ต้องเป็นตัวเลข 6-12 หลัก');
    audit_(svc, ctx, 'pin.change', 'auth', user.username, {});
    const salt = newSalt_(svc);
    updateUserRow_(svc, user.username, { salt: salt, pin_hash: hashPin_(svc, salt, newPin), failed_count: '0' });
    // End every session of this user (and their unmask grants), then keep only the caller's token, with a fresh stamp.
    revokeUserSessions_(svc, user.username);
    if (ctx.token) {
      writeSession_(svc, ctx.token, {
        username: user.username, display_name: user.display_name, role: user.role, active: user.active, salt: salt,
      }, nowMs);
    }
    ctx.unmasked = false;
    ctx.unmaskUntil = null;
    return {};
  });
}

function authUnmask_(params, ctx, svc) {
  if (!ctx.user || !ctx.token) throw apiError_('AUTH_REQUIRED');
  const reason = String((params && params.reason) || '').trim();
  if (reason.length < 3) throw apiError_('INVALID_INPUT', 'กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร');
  if (reason.length > 200) throw apiError_('INVALID_INPUT', 'เหตุผลต้องไม่เกิน 200 ตัวอักษร');
  // 13 digits, optionally split by single spaces or dashes (1-1037-00000-01-1), never reach AUDIT in full.
  const safeReason = reason.replace(/\d(?:[ -]?\d){12}/g, function (m) { return maskCid_(m); });
  const until = toBangkokIso_(svc.clock.nowMs() + CONFIG.UNMASK_TTL_SEC * 1000);
  audit_(svc, ctx, 'unmask', 'auth', ctx.user.username, { reason: safeReason });
  svc.cache.put('unmask:' + ctx.token, until, CONFIG.UNMASK_TTL_SEC);
  ctx.unmasked = true;
  ctx.unmaskUntil = until;
  return { unmaskUntil: until };
}
