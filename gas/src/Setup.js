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

// Creates every missing sheet of a schema group. Returns the names created.
function createSchemaSheets_(ss, schema, log) {
  const made = [];
  Object.keys(schema).forEach(function (name) {
    if (ss.getSheetByName(name)) return;
    createSheetWithHeader_(ss, name, schema[name]);
    log.push('สร้างชีต ' + name);
    made.push(name);
  });
  return made;
}

// Fills a sheet with seed rows when it has no data rows yet (a rerun after a partial setup still seeds).
function seedIfEmpty_(ss, name, rows, log, schema) {
  const sh = ss.getSheetByName(name);
  if (!sh || !rows.length || sh.getLastRow() >= 2) return;
  const cols = (schema || SCHEMA.dmis)[name];
  const data = rowsToValues_(cols, rows);
  sh.getRange(2, 1, data.length, cols.length).setValues(data);
  log.push('ใส่ค่าตั้งต้นในชีต ' + name);
}

// Script property set once the codes taken out of the official table have been removed from PRICES.
const PP_PRICES_MIGRATED_PROP_ = 'PP_PRICES_MIGRATED_2569';
// Script property set by the run that makes KTB_MAP and removed once its seed rows are in: a rerun after a run that
// stopped in between still seeds it.
const PP_KTB_MAP_SEED_PROP_ = 'PP_KTB_MAP_SEED_PENDING';

// Brings the PRICES sheet of every fiscal year in line with the current official table: untouched seed text is fixed
// on every run (a clean sheet is not written), the removed codes are dropped once per installation. An admin may add
// such a code back (pp.prices.addOfficial, e.g. BRCA), and a later run keeps that row.
function ppMigratePrices_(props, ppId, log) {
  const st = makeSheetStore_(ppId);
  const removeCodes = !props.getProperty(PP_PRICES_MIGRATED_PROP_);
  const m = ppMigratePriceRows_(st.read('PRICES'), { keepRemoved: !removeCodes });
  if (m.removed + m.fixed > 0) {
    st.writeAll('PRICES', m.rows);
    log.push('PP PRICES: removed ' + m.removed + ', fixed ' + m.fixed);
  }
  if (removeCodes) props.setProperty(PP_PRICES_MIGRATED_PROP_, '1');
}

// Opens the spreadsheet saved under propKey, or creates it: a new file gets its schema sheets and loses its
// default sheet (through the handle it came from) before the property is saved, so a failed run starts clean.
function provisionSpreadsheet_(props, propKey, title, schema, log) {
  const id = props.getProperty(propKey);
  if (id) {
    log.push('ใช้สเปรดชีต ' + title + ' เดิม');
    const ss = SpreadsheetApp.openById(id);
    return { ss: ss, made: createSchemaSheets_(ss, schema, log) };
  }
  const fresh = SpreadsheetApp.create(title);
  const stray = fresh.getSheets()[0];
  log.push('สร้างสเปรดชีต ' + title + ' ใหม่');
  const made = createSchemaSheets_(fresh, schema, log);
  fresh.deleteSheet(stray);
  props.setProperty(propKey, fresh.getId());
  return { ss: fresh, made: made };
}

function setup() {
  const props = PropertiesService.getScriptProperties();
  const coreId = props.getProperty('CORE_SPREADSHEET_ID');
  const adminUser = props.getProperty('ADMIN_USERNAME');
  const adminPin = props.getProperty('ADMIN_PIN');
  const adminDone = !!coreId && !adminPin;
  if (!adminDone && (!adminUser || !adminPin)) {
    throw new Error('กรุณาตั้ง Script Properties ชื่อ ADMIN_USERNAME และ ADMIN_PIN (ตัวเลข 6-12 หลัก) ก่อนรัน setup');
  }
  const log = [];
  provisionSpreadsheet_(props, 'CORE_SPREADSHEET_ID', 'IRC-Core', SCHEMA.core, log);
  const dmis = provisionSpreadsheet_(props, 'DMIS_SPREADSHEET_ID', 'IRC-DMIS', SCHEMA.dmis, log);
  const seed = dmisSeedRows_();
  seedIfEmpty_(dmis.ss, 'FUNDS', seed.FUNDS, log);
  seedIfEmpty_(dmis.ss, 'DENY_CODES', seed.DENY_CODES, log);
  Object.keys(AR_REGISTERS).forEach(function (reg) {
    const r = AR_REGISTERS[reg];
    const ar = provisionSpreadsheet_(props, r.prop, r.title, SCHEMA.ar, log);
    const arSeed = arSetupRows_(reg);
    seedIfEmpty_(ar.ss, 'SETTINGS', arSeed.SETTINGS, log, SCHEMA.ar);
    seedIfEmpty_(ar.ss, 'TEMPLATES', arSeed.TEMPLATES, log, SCHEMA.ar);
  });

  const pp = provisionSpreadsheet_(props, 'PP_SPREADSHEET_ID', 'IRC-PP', SCHEMA.pp, log);
  // KTB_MAP is seeded by the run that makes it (or the rerun after that run stopped first), never later: an admin may
  // empty the map on purpose.
  if (pp.made.indexOf('KTB_MAP') >= 0) props.setProperty(PP_KTB_MAP_SEED_PROP_, '1');
  // Under the script lock, which the settings page's price and map saves take too, so neither overwrites the other.
  makeReentrantLock_(LockService.getScriptLock(), 30000).withLock(function () {
    if (props.getProperty(PP_KTB_MAP_SEED_PROP_)) {
      seedIfEmpty_(pp.ss, 'KTB_MAP', ppKtbSeedRows_(), log, SCHEMA.pp);
      props.deleteProperty(PP_KTB_MAP_SEED_PROP_);
    }
    seedIfEmpty_(pp.ss, 'PRICES', ppSeedPriceRows_(2569), log, SCHEMA.pp);
    ppMigratePrices_(props, props.getProperty('PP_SPREADSHEET_ID'), log);
  });
  provisionSpreadsheet_(props, 'PP_DATA_SPREADSHEET_ID', 'IRC-PP-DATA', SCHEMA.ppdata, log);
  ppEnsureNightlyTriggers_(log);

  provisionSpreadsheet_(props, 'CT_SPREADSHEET_ID', 'IRC-CT', SCHEMA.ct, log);
  ctEnsureNightlyTriggers_(log);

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

function makeUpstreamKeyInst() {
  const secret = newUpstreamKey_(makeServices_(), 'INST');
  Logger.log('คัดลอกรหัสบรรทัดล่างนี้ไปใส่ HUB_KEY ในระบบเดิม (ห้ามส่งในกลุ่มแชต)\n' + secret);
}

function clearUpstreamCacheInst() {
  const svc = makeServices_();
  clearUpstreamCache_(svc, 'INST:dash');
  clearUpstreamCache_(svc, 'INST:table');
  Logger.log('ล้างแคชของ INST แล้ว');
}

function makeUpstreamKeyBill() {
  const secret = newUpstreamKey_(makeServices_(), 'BILL');
  Logger.log('คัดลอกรหัสบรรทัดล่างนี้ไปใส่ HUB_KEY ในระบบเดิม (ห้ามส่งในกลุ่มแชต)\n' + secret);
}

// With no fiscal year, clears the current and the previous one.
function clearUpstreamCacheBill(fy) {
  const svc = makeServices_();
  const years = fy ? [fy] : [fyOfYmd_(svc.clock.today()), fyOfYmd_(svc.clock.today()) - 1];
  years.forEach(function (y) { clearUpstreamCache_(svc, 'BILL:' + y); });
  Logger.log('ล้างแคชของ BILL แล้ว ปีงบ ' + years.join(', '));
}

function makeUpstreamKeyD70() {
  const secret = newUpstreamKey_(makeServices_(), 'D70');
  Logger.log('คัดลอกรหัสบรรทัดล่างนี้ไปใส่ HUB_KEY ในระบบเดิม (ห้ามส่งในกลุ่มแชต)\n' + secret);
}

// DATA70 lives in the same Apps Script project as the billing system, so one HUB_KEY serves both. Never logs the key.
function shareUpstreamKeyD70WithBill() {
  const svc = makeServices_();
  const key = svc.props.get('UPSTREAM_KEY_BILL');
  if (!key) {
    Logger.log('ยังไม่มีรหัสของระบบเรียกเก็บ ให้รัน makeUpstreamKeyBill ก่อน');
    return;
  }
  svc.props.set('UPSTREAM_KEY_D70', key);
  clearUpstreamCache_(svc, 'D70');
  Logger.log('ตั้งรหัส D70 ให้ตรงกับรหัสของระบบเรียกเก็บแล้ว');
}

function clearUpstreamCacheD70() {
  clearUpstreamCache_(makeServices_(), 'D70');
  Logger.log('ล้างแคชของ D70 แล้ว');
}

// Sends a fixed one-word prompt; logs only the model name or the Thai error text, never the key.
function testGeminiConnection() {
  const svc = makeServices_();
  try {
    geminiGenerate_(svc, 'ตอบว่า OK เท่านั้น');
    Logger.log('AI ใช้งานได้ (รุ่น ' + geminiModel_(svc) + ')');
  } catch (e) {
    Logger.log(isApiError_(e) ? e.apiMessage : 'AI ตอบไม่สำเร็จ');
  }
}

function makeUpstreamKeyKpi() {
  const secret = newUpstreamKey_(makeServices_(), 'KPI');
  Logger.log('คัดลอกรหัสบรรทัดล่างนี้ไปใส่ HUB_KEY ในระบบเดิม (ห้ามส่งในกลุ่มแชต)\n' + secret);
}

// With no fiscal year, clears the current and the previous one.
function clearUpstreamCacheKpi(fy) {
  const svc = makeServices_();
  const years = fy ? [fy] : [fyOfYmd_(svc.clock.today()), fyOfYmd_(svc.clock.today()) - 1];
  years.forEach(function (y) { clearUpstreamCache_(svc, 'KPI:' + y); });
  Logger.log('ล้างแคชของ KPI แล้ว ปีงบ ' + years.join(', '));
}

// KPI70 lives in the same Apps Script project as the billing system, so one HUB_KEY serves both. Never logs the key.
function shareUpstreamKeyKpiWithBill() {
  const svc = makeServices_();
  const key = svc.props.get('UPSTREAM_KEY_BILL');
  if (!key) {
    Logger.log('ยังไม่มีรหัสของระบบเรียกเก็บ ให้รัน makeUpstreamKeyBill ก่อน');
    return;
  }
  svc.props.set('UPSTREAM_KEY_KPI', key);
  const svcYears = [fyOfYmd_(svc.clock.today()), fyOfYmd_(svc.clock.today()) - 1];
  svcYears.forEach(function (y) { clearUpstreamCache_(svc, 'KPI:' + y); });
  Logger.log('ตั้งรหัส KPI ให้ตรงกับรหัสของระบบเรียกเก็บแล้ว');
}

// Daily triggers of `handler` at `hours`, one per hour. A trigger does not expose its hour, so the installed hours are
// kept in script property `propKey`; if the trigger count disagrees, all of the handler's triggers are rebuilt.
function ensureDailyTriggers_(handler, hours, propKey, label, log) {
  const props = PropertiesService.getScriptProperties();
  const existing = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === handler; });
  let done = [];
  try { done = JSON.parse(props.getProperty(propKey) || '[]'); } catch (e) { done = []; }
  if (existing.length !== done.length) {
    existing.forEach(function (t) { ScriptApp.deleteTrigger(t); });
    done = [];
  }
  hours.forEach(function (h) {
    if (done.indexOf(h) !== -1) return;
    ScriptApp.newTrigger(handler).timeBased().everyDays(1).atHour(h).create();
    done.push(h);
    log.push('ติดตั้งตัวตั้งเวลา' + label + ' ตอน ' + h + ':00');
  });
  props.setProperty(propKey, JSON.stringify(done));
}
