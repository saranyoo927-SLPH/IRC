// One-time installation routine. Safe to run again.

// Creates the first ADMIN when USERS has none. Returns 'created' | 'exists'.
function ensureAdmin_(svc, username, pin) {
  const users = svc.store('core').read('USERS');
  for (let i = 0; i < users.length; i++) if (users[i].role === 'ADMIN') return 'exists';
  createUser_(svc, { username: username, displayName: username, role: 'ADMIN', pin: pin });
  return 'created';
}

// Default FUNDS and DENY_CODES rows for a fresh IRC-DMIS (pure: no Google calls).
function dmisSeedRows_() {
  return {
    FUNDS: DMIS_FUND_SEED.map(function (f) {
      return { code: f[0], name_th: f[1], description: f[2], icon: f[3], deadline_days: String(f[4]), assignee: '', sort: String(f[5]), active: 'Y' };
    }),
    DENY_CODES: DMIS_UNFIXABLE_DEFAULT.map(function (c) {
      return { code: c, fund: '', description: '', fixable: 'N', first_seen_rep: '', updated_by: 'setup' };
    }),
  };
}

// Creates every missing sheet of a schema group (header, '@' format, frozen row 1). Returns the names created.
function createSchemaSheets_(ss, schema, log) {
  const made = [];
  Object.keys(schema).forEach(function (name) {
    if (ss.getSheetByName(name)) return;
    const cols = schema[name];
    const sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getMaxColumns(), cols.length)).setNumberFormat('@');
    sh.getRange(1, 1, 1, cols.length).setValues([cols]);
    sh.setFrozenRows(1);
    log.push('สร้างชีต ' + name);
    made.push(name);
  });
  return made;
}

function setup() {
  const props = PropertiesService.getScriptProperties();
  let coreId = props.getProperty('CORE_SPREADSHEET_ID');
  const adminUser = props.getProperty('ADMIN_USERNAME');
  const adminPin = props.getProperty('ADMIN_PIN');
  const adminDone = !!coreId && !adminPin;
  if (!adminDone && (!adminUser || !adminPin)) {
    throw new Error('กรุณาตั้ง Script Properties ชื่อ ADMIN_USERNAME และ ADMIN_PIN (ตัวเลข 6-12 หลัก) ก่อนรัน setup');
  }
  const log = [];
  let created = false;
  let strayCore = null;
  if (!coreId) {
    const fresh = SpreadsheetApp.create('IRC-Core');
    strayCore = fresh.getSheets()[0];
    coreId = fresh.getId();
    props.setProperty('CORE_SPREADSHEET_ID', coreId);
    created = true;
  }
  log.push(created ? 'สร้างสเปรดชีต IRC-Core ใหม่' : 'ใช้สเปรดชีต IRC-Core เดิม');
  const ss = SpreadsheetApp.openById(coreId);
  createSchemaSheets_(ss, SCHEMA.core, log);
  if (strayCore) ss.deleteSheet(strayCore);

  let dmisId = props.getProperty('DMIS_SPREADSHEET_ID');
  let strayDmis = null;
  if (!dmisId) {
    const fresh = SpreadsheetApp.create('IRC-DMIS');
    strayDmis = fresh.getSheets()[0];
    dmisId = fresh.getId();
    props.setProperty('DMIS_SPREADSHEET_ID', dmisId);
    log.push('สร้างสเปรดชีต IRC-DMIS ใหม่');
  } else {
    log.push('ใช้สเปรดชีต IRC-DMIS เดิม');
  }
  const dss = SpreadsheetApp.openById(dmisId);
  const madeDmis = createSchemaSheets_(dss, SCHEMA.dmis, log);
  const seed = dmisSeedRows_();
  ['FUNDS', 'DENY_CODES'].forEach(function (name) {
    if (madeDmis.indexOf(name) === -1) return;
    const cols = SCHEMA.dmis[name];
    const data = rowsToValues_(cols, seed[name]);
    dss.getSheetByName(name).getRange(2, 1, data.length, cols.length).setValues(data);
    log.push('ใส่ค่าตั้งต้นในชีต ' + name);
  });
  if (strayDmis) dss.deleteSheet(strayDmis);

  if (!props.getProperty('PIN_PEPPER')) {
    props.setProperty('PIN_PEPPER', Utilities.getUuid() + Utilities.getUuid());
    log.push('สร้าง PIN_PEPPER');
  }
  if (adminPin) {
    const svc = makeServices_();
    log.push('ผู้ดูแลระบบ: ' + ensureAdmin_(svc, adminUser, adminPin));
    props.deleteProperty('ADMIN_PIN');
    log.push('ลบ ADMIN_PIN ออกจาก Script Properties แล้ว');
  }
  Logger.log(log.join('\n'));
}

// Editor entry points (the Run button passes no arguments, so key defaults to TLM).
function makeUpstreamKey(key) {
  const secret = newUpstreamKey_(makeServices_(), key || 'TLM');
  Logger.log('คัดลอกรหัสบรรทัดล่างนี้ไปใส่ HUB_KEY ในระบบเดิม (ห้ามส่งในกลุ่มแชต)\n' + secret);
}

function clearUpstreamCache(key) {
  const name = key || 'TLM';
  clearUpstreamCache_(makeServices_(), name);
  Logger.log('ล้างแคชของ ' + name + ' แล้ว');
}
