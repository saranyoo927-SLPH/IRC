// Seamless For DMIS — admin settings: funds, deny codes and the hospital code (dmis.settings.*).
// Every save holds the lock, restates the cases of the saved fund or code, audits, and bumps the DMIS version once.
// The restate runs even when the rule did not change: the rule is stored first, so if a save stops midway, saving
// again finishes the cases. With nothing left to change it writes nothing.

// A string param, or INVALID_INPUT; numbers are accepted for numeric fields and turned into text.
function dmisSetText_(v, numeric) {
  if (typeof v === 'string') return v.trim();
  if (numeric && typeof v === 'number' && Number.isFinite(v)) return String(v);
  throw apiError_('INVALID_INPUT');
}

function dmisSetInt_(v, min, max, label) {
  const s = dmisSetText_(v, true);
  const n = /^\d{1,5}$/.test(s) ? Number(s) : -1;
  if (n < min || n > max) throw apiError_('INVALID_INPUT', label + ' ต้องเป็นจำนวนเต็ม ' + min + '–' + max);
  return String(n);
}

function dmisSettingsParseFund_(svc, p) {
  const code = dmisSetText_(p.code);
  if (!/^[A-Z]{2,8}$/.test(code)) throw apiError_('INVALID_INPUT', 'รหัสกองทุนต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์ใหญ่ 2–8 ตัว');
  const name = dmisSetText_(p.name_th);
  if (!name || name.length > 80) throw apiError_('INVALID_INPUT', 'ชื่อกองทุนต้องมี 1–80 ตัวอักษร');
  const description = dmisSetText_(p.description);
  if (description.length > 200) throw apiError_('INVALID_INPUT', 'คำอธิบายต้องไม่เกิน 200 ตัวอักษร');
  const icon = dmisSetText_(p.icon);
  if (!/^[a-z0-9-]{1,40}$/.test(icon)) throw apiError_('INVALID_INPUT', 'ชื่อไอคอนไม่ถูกต้อง');
  const days = dmisSetText_(p.deadline_days, true);
  if (typeof p.assignee !== 'string') throw apiError_('INVALID_INPUT', 'ผู้รับผิดชอบไม่ถูกต้อง');
  const active = p.active === true ? 'Y' : p.active === false ? 'N' : p.active;
  if (active !== 'Y' && active !== 'N') throw apiError_('INVALID_INPUT', 'สถานะการใช้งานไม่ถูกต้อง');
  return {
    code: code, name_th: name, description: description, icon: icon,
    deadline_days: days === '' ? '' : dmisSetInt_(days, 1, 3650, 'จำนวนวันส่งแก้'),
    assignee: dmisValidAssignee_(svc, p.assignee),
    sort: dmisSetInt_(p.sort, 0, 9999, 'ลำดับ'),
    active: active,
  };
}

function dmisSettingsGet_(params, ctx, svc) {
  const store = svc.store('dmis');
  const cells = store.cellCount();
  return {
    hcode: dmisHcode_(svc),
    funds: store.read('FUNDS'),
    codes: store.read('DENY_CODES'),
    cellCount: cells,
    cellWarn: cells >= CONFIG.DMIS_CELL_WARN,
    cellLimit: CONFIG.DMIS_CELL_LIMIT,
  };
}

function dmisSettingsSaveFund_(params, ctx, svc) {
  const row = dmisSettingsParseFund_(svc, params || {});
  const username = ctx.user.username;
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const old = store.read('FUNDS').filter(function (r) { return r.code === row.code; })[0];
    const changed = old ? SCHEMA.dmis.FUNDS.filter(function (k) { return k !== 'code' && String(old[k]) !== row[k]; }) : SCHEMA.dmis.FUNDS.slice();
    if (old) {
      if (!store.update('FUNDS', 'code', row.code, row)) throw apiError_('INTERNAL');
    } else {
      store.append('FUNDS', [row]);
    }
    if (old) dmisRestateCases_(svc, function (c) { return c.fund === row.code; }, 'settings', username);
    audit_(svc, ctx, 'settings', 'dmis', row.code, { field: changed });
    dmisBumpVersion_(svc);
    return row;
  });
}

function dmisSettingsSaveCode_(params, ctx, svc) {
  const p = params || {};
  const code = dmisSetText_(p.code);
  if (!/^[A-Z0-9]{1,12}$/.test(code)) throw apiError_('INVALID_INPUT', 'รหัสไม่ถูกต้อง');
  const description = dmisSetText_(p.description);
  if (description.length > 300) throw apiError_('INVALID_INPUT', 'คำอธิบายต้องไม่เกิน 300 ตัวอักษร');
  if (p.fixable !== 'Y' && p.fixable !== 'N') throw apiError_('INVALID_INPUT', 'ค่า "แก้ไขได้" ไม่ถูกต้อง');
  const username = ctx.user.username;
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const old = store.read('DENY_CODES').filter(function (r) { return r.code === code; })[0];
    const row = old
      ? { code: code, fund: old.fund, description: description, fixable: p.fixable, first_seen_rep: old.first_seen_rep, updated_by: username }
      : { code: code, fund: '', description: description, fixable: p.fixable, first_seen_rep: '', updated_by: username };
    if (old) {
      if (!store.update('DENY_CODES', 'code', code, row)) throw apiError_('INTERNAL');
    } else {
      store.append('DENY_CODES', [row]);
    }
    const wasFixable = !old || old.fixable !== 'N';
    const changed = [];
    if (!old || old.description !== description) changed.push('description');
    if (wasFixable !== (p.fixable === 'Y') || (old && old.fixable !== p.fixable)) changed.push('fixable');
    dmisRestateCases_(svc, function (c) { return c.last_code === code; }, 'settings', username);
    audit_(svc, ctx, 'settings', 'dmis', code, { field: changed });
    dmisBumpVersion_(svc);
    return row;
  });
}

function dmisSettingsSaveHcode_(params, ctx, svc) {
  const hcode = dmisSetText_((params || {}).hcode);
  if (!/^\d{5}$/.test(hcode)) throw apiError_('INVALID_INPUT', 'รหัสหน่วยบริการต้องเป็นตัวเลข 5 หลัก');
  return svc.lock.withLock(function () {
    const store = svc.store('core');
    const row = { key: 'dmis.hcode', value: hcode, updated_at: svc.clock.nowIso(), updated_by: ctx.user.username };
    if (!store.update('SETTINGS', 'key', 'dmis.hcode', row)) store.append('SETTINGS', [row]);
    audit_(svc, ctx, 'settings', 'dmis', 'hcode', { field: ['hcode'] });
    dmisBumpVersion_(svc);
    return { hcode: hcode };
  });
}
