// Receivable register settings (spec 6.11): right mapping, CR/PRB right names and the dashboard source switch.

const AR_MAPPING_MAX_ROWS = 500;
const AR_SOURCES = ['legacy', 'irc'];

// 'irc' only when IRC-Core SETTINGS says so; anything else reads the legacy page.
function arSource_(svc, reg) {
  const key = 'ar.' + reg + '.source';
  let v = 'legacy';
  svc.store('core').read('SETTINGS').forEach(function (r) { if (r.key === key) v = r.value; });
  return v === 'irc' ? 'irc' : 'legacy';
}

function arSettingText_(v, min, max, why) {
  const s = typeof v === 'string' ? v.trim() : null;
  if (s === null || s.length < min || s.length > max) throw apiError_('INVALID_INPUT', why);
  return s;
}

function arMappingParse_(rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > AR_MAPPING_MAX_ROWS) {
    throw apiError_('INVALID_INPUT', 'การจับคู่สิทธิต้องมี 1–' + AR_MAPPING_MAX_ROWS + ' แถว');
  }
  const seen = Object.create(null);
  return rows.map(function (r, i) {
    const n = i + 1;
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw apiError_('INVALID_INPUT', 'ข้อมูลไม่ถูกต้อง แถวที่ ' + n);
    const out = {
      right_name: arNormRight_(arSettingText_(r.right_name, 1, 120, 'ชื่อสิทธิต้องมี 1–120 ตัวอักษร แถวที่ ' + n)),
      group: arSettingText_(r.group, 1, 80, 'กลุ่มต้องมี 1–80 ตัวอักษร แถวที่ ' + n),
      ar_account: arSettingText_(r.ar_account, 0, 40, 'บัญชีลูกหนี้ต้องไม่เกิน 40 ตัวอักษร แถวที่ ' + n),
      rev_account: arSettingText_(r.rev_account, 0, 40, 'บัญชีรายได้ต้องไม่เกิน 40 ตัวอักษร แถวที่ ' + n),
    };
    if (seen[out.right_name]) throw apiError_('INVALID_INPUT', 'สิทธิซ้ำ แถวที่ ' + n);
    seen[out.right_name] = true;
    return out;
  });
}

// OPD registers that have run setup (own Script Property); the fake services create every store, so the property decides.
function arInstalledOpdRegs_(svc) {
  return Object.keys(AR_REGISTERS).filter(function (reg) {
    return AR_REGISTERS[reg].rule === 'OPD' && !!svc.props.get(AR_REGISTERS[reg].prop);
  });
}

// Normalised right name -> owning OPD register (MAPPING only), leaving out each owner's own cr_right.
function arOpdRightOwners_(svc, exceptReg) {
  const owners = Object.create(null);
  arInstalledOpdRegs_(svc).forEach(function (reg) {
    if (reg === exceptReg) return;
    const store = arStore_(svc, reg);
    const cr = arNormRight_(arRegSettings_(store).cr_right);
    store.read('MAPPING').forEach(function (r) {
      const n = arNormRight_(r.right_name);
      if (n !== cr && !owners[n]) owners[n] = reg;
    });
  });
  return owners;
}

function arMappingsList_(params, ctx, svc) {
  const regs = {};
  arInstalledOpdRegs_(svc).forEach(function (reg) {
    regs[reg] = arStore_(svc, reg).read('MAPPING').map(function (r) { return r.right_name; });
  });
  return { regs: regs };
}

function arMappingClash_(svc, reg, rows) {
  const owners = arOpdRightOwners_(svc, reg);
  const own = arNormRight_(arRegSettings_(arStore_(svc, reg)).cr_right);
  const hits = [];
  rows.forEach(function (r) {
    if (r.right_name !== own && owners[r.right_name]) hits.push(r.right_name + ' (' + AR_REGISTERS[owners[r.right_name]].label + ')');
  });
  if (hits.length === 0) return;
  let msg = 'สิทธินี้อยู่ในทะเบียน OPD อื่นแล้ว: ' + hits.slice(0, 10).join(', ');
  if (hits.length > 10) msg += ' และอีก ' + (hits.length - 10) + ' สิทธิ';
  throw apiError_('CONFLICT', msg);
}

function arMappingSave_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const rows = arMappingParse_(p.rows);
  return svc.lock.withLock(function () {
    if (arRule_(reg) === 'OPD') arMappingClash_(svc, reg, rows);
    arStore_(svc, reg).writeAll('MAPPING', rows);
    audit_(svc, ctx, 'mapping.save', 'ar', reg, { rows: rows.length });
    arBumpVersion_(svc, reg);
    return { rows: rows.length };
  });
}

function arSettingsUpsert_(store, key, value, now, username) {
  const row = { key: key, value: value, updated_at: now, updated_by: username };
  if (!store.update('SETTINGS', 'key', key, row)) store.append('SETTINGS', [row]);
}

function arSettingsSave_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const has = function (k) { return p[k] !== undefined; };
  if (!has('source') && !has('cr_right') && !has('prb_right')) throw apiError_('INVALID_INPUT', 'ไม่มีค่าที่จะบันทึก');
  if (has('source') && AR_SOURCES.indexOf(p.source) === -1) throw apiError_('INVALID_INPUT', 'แหล่งข้อมูลไม่ถูกต้อง');
  const reg_ = {};
  ['cr_right', 'prb_right'].forEach(function (k) {
    if (has(k)) reg_[k] = arSettingText_(p[k], 1, 120, 'ชื่อสิทธิต้องมี 1–120 ตัวอักษร');
  });
  return svc.lock.withLock(function () {
    const now = svc.clock.nowIso();
    const username = ctx.user.username;
    const changed = {};
    if (has('source')) {
      arSettingsUpsert_(svc.store('core'), 'ar.' + reg + '.source', p.source, now, username);
      changed.source = p.source;
    }
    const store = arStore_(svc, reg);
    Object.keys(reg_).forEach(function (k) {
      arSettingsUpsert_(store, k, reg_[k], now, username);
      changed[k] = reg_[k];
    });
    audit_(svc, ctx, 'settings.save', 'ar', reg, changed);
    arBumpVersion_(svc, reg);
    return { settings: changed };
  });
}
