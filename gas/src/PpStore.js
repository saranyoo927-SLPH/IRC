// IRC-PP spreadsheet helpers: settings, prices, active result slot, source reader, nightly triggers.

function ppSettings_(svc) {
  const out = {};
  svc.store('pp').read('SETTINGS').forEach(function (r) { out[r.key] = r.value; });
  return out;
}

// Updates existing keys or appends new ones; one lock for the whole map.
function ppSetSettings_(svc, map, username) {
  const store = svc.store('pp');
  const now = svc.clock.nowIso();
  svc.lock.withLock(function () {
    Object.keys(map).forEach(function (key) {
      const row = { key: key, value: String(map[key] === null || map[key] === undefined ? '' : map[key]), updated_at: now, updated_by: username };
      if (!store.update('SETTINGS', 'key', key, row)) store.append('SETTINGS', [row]);
    });
  });
}

// PriceRow[] for one fiscal year; rate is a number.
function ppPricesOf_(svc, fy) {
  return svc.store('pp').read('PRICES')
    .filter(function (r) { return String(r.fy) === String(fy); })
    .map(function (r) {
      return { code: r.code, category: r.category, name: r.name, rate: Number(r.rate), unit: r.unit, source: r.source, evidence: r.evidence };
    });
}

// { slot, runId, syncedAt } of the live result slot for a fiscal year, or null before the first sync.
// The pointer is one SETTINGS row, fy.<fy>.active = {"slot","run_id","synced_at"}, so a sync flips it in one write.
function ppActiveOf_(settings, fy) {
  let v = null;
  try { v = JSON.parse(settings['fy.' + fy + '.active'] || 'null'); } catch (e) { v = null; }
  if (!v || (v.slot !== 'A' && v.slot !== 'B')) return null;
  return { slot: v.slot, runId: String(v.run_id || ''), syncedAt: String(v.synced_at || '') };
}

function ppActiveSlot_(svc, fy) {
  return ppActiveOf_(ppSettings_(svc), fy);
}

function ppSourceOpen_(id) {
  try {
    return SpreadsheetApp.openById(id);
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED', 'เปิดไฟล์ต้นทางไม่ได้ ตรวจ ID และสิทธิ์การอ่าน');
  }
}

// Every tab as display strings over A1:endCol up to the last used row.
function ppReadSourceTabs_(id, endCol) {
  const width = endCol === 'AP' ? 42 : 52;
  const ss = ppSourceOpen_(id);
  try {
    return {
      title: ss.getName(),
      tabs: ss.getSheets().map(function (sh) {
        const lastRow = sh.getLastRow();
        const cols = Math.min(width, sh.getMaxColumns());
        return {
          title: sh.getName(),
          values: lastRow >= 1 && cols >= 1 ? sh.getRange(1, 1, lastRow, cols).getDisplayValues() : [],
          rowCount: sh.getMaxRows(),
          colCount: sh.getMaxColumns(),
        };
      }),
    };
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED', 'เปิดไฟล์ต้นทางไม่ได้ ตรวจ ID และสิทธิ์การอ่าน');
  }
}

function ppReadSourceMeta_(id) {
  const ss = ppSourceOpen_(id);
  try {
    return {
      title: ss.getName(),
      tabs: ss.getSheets().map(function (sh) {
        return { title: sh.getName(), rowCount: sh.getMaxRows(), colCount: sh.getMaxColumns() };
      }),
    };
  } catch (e) {
    throw apiError_('UPSTREAM_FAILED', 'เปิดไฟล์ต้นทางไม่ได้ ตรวจ ID และสิทธิ์การอ่าน');
  }
}

// Daily triggers of ppNightlySync at CONFIG.PP_NIGHTLY_HOURS, one per hour. A trigger does not expose its hour,
// so the installed hours are kept in a script property; if the trigger count disagrees, all are rebuilt.
function ppEnsureNightlyTriggers_(log) {
  const props = PropertiesService.getScriptProperties();
  const existing = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'ppNightlySync'; });
  let done = [];
  try { done = JSON.parse(props.getProperty('PP_NIGHTLY_HOURS_INSTALLED') || '[]'); } catch (e) { done = []; }
  if (existing.length !== done.length) {
    existing.forEach(function (t) { ScriptApp.deleteTrigger(t); });
    done = [];
  }
  CONFIG.PP_NIGHTLY_HOURS.forEach(function (h) {
    if (done.indexOf(h) !== -1) return;
    ScriptApp.newTrigger('ppNightlySync').timeBased().everyDays(1).atHour(h).create();
    done.push(h);
    log.push('ติดตั้งตัวตั้งเวลาซิงก์ PP ตอน ' + h + ':00');
  });
  props.setProperty('PP_NIGHTLY_HOURS_INSTALLED', JSON.stringify(done));
}
