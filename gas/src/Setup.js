// One-time installation routine. Safe to run again.

// Creates the first ADMIN when USERS has none. Returns 'created' | 'exists'.
function ensureAdmin_(svc, username, pin) {
  const users = svc.store('core').read('USERS');
  for (let i = 0; i < users.length; i++) if (users[i].role === 'ADMIN') return 'exists';
  createUser_(svc, { username: username, displayName: username, role: 'ADMIN', pin: pin });
  return 'created';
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
  if (!coreId) {
    coreId = SpreadsheetApp.create('IRC-Core').getId();
    props.setProperty('CORE_SPREADSHEET_ID', coreId);
    created = true;
  }
  log.push(created ? 'สร้างสเปรดชีต IRC-Core ใหม่' : 'ใช้สเปรดชีต IRC-Core เดิม');
  const ss = SpreadsheetApp.openById(coreId);
  Object.keys(SCHEMA.core).forEach(function (name) {
    if (ss.getSheetByName(name)) return;
    const cols = SCHEMA.core[name];
    const sh = ss.insertSheet(name);
    sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getMaxColumns(), cols.length)).setNumberFormat('@');
    sh.getRange(1, 1, 1, cols.length).setValues([cols]);
    sh.setFrozenRows(1);
    log.push('สร้างชีต ' + name);
  });
  const sheet1 = ss.getSheetByName('Sheet1');
  if (sheet1 && ss.getSheets().length > 1) ss.deleteSheet(sheet1);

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
