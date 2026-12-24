// IRC-PP spreadsheet helpers: settings, prices, counted kinds, active result slot, nightly triggers.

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

// Rows of an IRC-PP sheet that a later setup() adds, with missing: true and no rows while setup() has not made it yet.
// Any other failure is thrown.
function ppSheetRowsOrNone_(svc, name) {
  try {
    return { rows: svc.store('pp').read(name), missing: false };
  } catch (e) {
    if (String(e && e.message) === 'missing sheet: ' + name) return { rows: [], missing: true };
    throw e;
  }
}

function ppPriceOut_(r) {
  return { code: r.code, category: r.category, name: r.name, rate: Number(r.rate), unit: r.unit, source: r.source, evidence: r.evidence };
}

// PriceRow[] for one fiscal year; rate is a number.
function ppPricesOf_(svc, fy) {
  return svc.store('pp').read('PRICES')
    .filter(function (r) { return String(r.fy) === String(fy); })
    .map(ppPriceOut_);
}

// { [fy]: PriceRow[] } of every fiscal year in PRICES, from one read.
function ppPricesByFy_(svc) {
  const out = {};
  svc.store('pp').read('PRICES').forEach(function (r) {
    const fy = Number(r.fy);
    if (!fy) return;
    (out[fy] = out[fy] || []).push(ppPriceOut_(r));
  });
  return out;
}

// { [kind]: boolean } of every PP_BH_KINDS_ kind for a fiscal year: the map saved under fy.<fy>.counted, else the
// nearest earlier FY's (not before CONFIG.FIRST_FY), else each kind's defaultOn. A kind missing from a saved map, or a
// value that does not parse, takes its default.
function ppCountedOf_(settings, fy) {
  let saved = null;
  for (let y = Number(fy); y >= CONFIG.FIRST_FY && !saved; y--) {
    const text = settings['fy.' + y + '.counted'];
    if (!text) continue;
    try { saved = JSON.parse(text); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = null;
  }
  const out = {};
  PP_BH_KINDS_.forEach(function (k) {
    out[k.kind] = saved && typeof saved[k.kind] === 'boolean' ? saved[k.kind] : !!k.defaultOn;
  });
  return out;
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
