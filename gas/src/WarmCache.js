// Cache warming: a time trigger opens the dashboards' data in office hours, so no visitor waits for a cold cache.
//
// Every step runs the same action a page calls, against a svc whose cache (warmSvc_) reports a miss for anything this run
// has not written, and keeps what the run writes for WARM_TTL_SEC. The entries a visitor's request writes keep their short life:
// the script cache holds about 1,000 entries and drops the ones nearest to expiry, sessions included, so nothing else
// may be kept longer. Person data is never kept longer either: the raw TLM rows keep their own life and only the
// summary is warmed.
//
// Trigger time is limited per account and day (90 minutes for a Gmail account) and shared with the nightly syncs, so
// the time used is counted in the script property WARM_STATE and warming stops for the day at WARM_DAY_MS.

const WARM_EVERY_MIN = 30;
const WARM_TTL_SEC = 2700; // the trigger interval, its jitter and the run itself
const WARM_FROM = '07:00';
const WARM_TO = '16:30';
const WARM_RUN_MS = 200000; // no step starts after this; Apps Script stops a run at 6 minutes
const WARM_DAY_MS = 50 * 60000;
const WARM_KEEP_MS = 2 * 3600000; // an unchanged register is not read again before this
const WARM_PROP = 'WARM_STATE';
// Entries that may live longer. Not here on purpose: up:TLM (raw rows with person data), chart:tok, sessions.
const WARM_KEY_RE = /^(up:(AR|CHART|D70|BILL:\d{4}|INST:dash|TLM:sum:\d{4}):(n|\d+)$|ar:\w+:(rows|cube):|dmis:|pp:AGG:|ct:sum:|bill:nhso:|home:)/;

function warmTtl_(key, ttl) {
  return WARM_KEY_RE.test(key) ? Math.max(ttl, WARM_TTL_SEC) : ttl;
}

function warmSvc_(svc) {
  const c = svc.cache;
  const written = Object.create(null);
  const has = function (k) { return written[k] === true; };
  return Object.assign({}, svc, {
    cache: {
      get: function (k) { return has(k) ? c.get(k) : null; },
      getAll: function (keys) { return c.getAll(keys.filter(has)); },
      put: function (k, v, ttl) { c.put(k, v, warmTtl_(k, ttl)); written[k] = true; },
      putAll: function (map, ttl) {
        const keys = Object.keys(map);
        if (!keys.length) return;
        c.putAll(map, warmTtl_(keys[0], ttl)); // the chunks of one entry
        keys.forEach(function (k) { written[k] = true; });
      },
      remove: function (k) { c.remove(k); },
      removeAll: function (keys) { c.removeAll(keys); },
    },
  });
}

// A register entry { builtAt, … }: its key holds the register version, so while it stands and is not old its life is
// extended instead of reading the whole register again.
function warmRegister_(svc, warm, key, build) {
  const hit = cacheGetJson_(svc, key);
  const age = hit && hit.builtAt ? svc.clock.nowMs() - Date.parse(hit.builtAt) : NaN;
  if (age >= 0 && age < WARM_KEEP_MS) cachePutJson_(warm, key, hit, WARM_TTL_SEC);
  else build();
}

// [name, fn] in the order they run: sources first (the home page and EXEC reuse them), the slowest pages before the rest.
function warmSteps_(svc, warm) {
  const fy = fyOfYmd_(svc.clock.today());
  const p = { fy: fy };
  const ctx = publicCtx_;
  const steps = [
    ['CHART', function () { chartSummary_(p, ctx(), warm); }],
    ['TLM', function () { tlmWarmSummary_(warm, fy); }],
    ['D70', function () { finErp_(p, ctx(), warm); }],
    ['BILL', function () { billErp_(p, ctx(), warm); }],
    ['DMIS', function () { dmisFunds_(p, ctx(), warm); }],
  ];
  if (arSource_(svc, 'IPD') !== 'irc') {
    steps.push(['AR IPD', function () { arData_({}, ctx(), warm); }]);
  } else if (arRegInstalled_(svc, 'IPD')) {
    steps.push(['AR IPD', function () { warmRegister_(svc, warm, arRowsKey_(svc, 'IPD'), function () { arIrcRows_(warm, 'IPD'); }); }]);
  }
  arOpdRegs_().forEach(function (reg) {
    if (!arRegInstalled_(svc, reg)) return;
    steps.push(['AR ' + reg, function () { warmRegister_(svc, warm, arOpdCubeKey_(svc, reg), function () { arOpdCube_(warm, reg); }); }]);
  });
  steps.push(['PP', function () { ppDashboard_(p, ctx(), warm); }]);
  steps.push(['INST', function () { instDashboard_({}, ctx(), warm); }]);
  if (ctInstalled_(svc)) steps.push(['CT', function () { ctSummary_({ fy: fy, month: '', type: '', main_right: '' }, ctx(), warm); }]);
  steps.push(['HOME', function () { homeSummary_(p, ctx(), warm); }]);
  steps.push(['DMIS OVERVIEW', function () { dmisDashboard_({ fy: fy, fund: 'OVERVIEW' }, ctx(), warm); }]);
  return steps;
}

function warmState_(svc) {
  let s = null;
  try { s = JSON.parse(svc.props.get(WARM_PROP) || 'null'); } catch (e) { s = null; }
  return s && s.day === svc.clock.today() && s.usedMs >= 0 ? s : { day: svc.clock.today(), usedMs: 0 };
}

// Monday to Friday, WARM_FROM up to WARM_TO (Bangkok time).
function warmDue_(svc) {
  const iso = svc.clock.nowIso();
  const wd = new Date(iso.slice(0, 10) + 'T00:00:00Z').getUTCDay();
  const hm = iso.slice(11, 16);
  return wd >= 1 && wd <= 5 && hm >= WARM_FROM && hm < WARM_TO;
}

// Runs the steps; one that fails never stops the others and leaves the entry it would have replaced. Returns, and keeps
// in WARM_STATE, step names and times only.
function warmRun_(svc, steps) {
  const state = warmState_(svc);
  if (state.usedMs >= WARM_DAY_MS) return null;
  const start = svc.clock.nowMs();
  const out = { day: state.day, usedMs: state.usedMs, at: svc.clock.nowIso(), runMs: 0, ok: {}, failed: [], skipped: [] };
  (steps || warmSteps_(svc, warmSvc_(svc))).forEach(function (s) {
    const t = svc.clock.nowMs();
    if (t - start >= WARM_RUN_MS) { out.skipped.push(s[0]); return; }
    try {
      s[1]();
      out.ok[s[0]] = svc.clock.nowMs() - t;
    } catch (e) {
      out.failed.push(s[0]);
      if (!isApiError_(e)) console.error('INTERNAL', 'warm ' + s[0], e && e.name);
    }
  });
  out.runMs = svc.clock.nowMs() - start;
  out.usedMs += out.runMs;
  svc.props.set(WARM_PROP, JSON.stringify(out));
  return out;
}

// Trigger handler.
function warmCaches() {
  const svc = makeServices_();
  if (warmDue_(svc)) warmRun_(svc);
}

// Editor: one run at any hour, with its result in the log.
function warmCachesNow() {
  const out = warmRun_(makeServices_());
  Logger.log(out ? JSON.stringify(out, null, 1) : 'วันนี้ใช้เวลาอุ่นแคชครบเพดานแล้ว');
}

function warmDeleteTriggers_() {
  ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'warmCaches'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

// Editor: turns warming on. Safe to run again (one trigger is left).
function installWarmCache() {
  warmDeleteTriggers_();
  ScriptApp.newTrigger('warmCaches').timeBased().everyMinutes(WARM_EVERY_MIN).create();
  Logger.log('เปิดการอุ่นแคชแล้ว: ทุก ' + WARM_EVERY_MIN + ' นาที จันทร์–ศุกร์ ' + WARM_FROM + '–' + WARM_TO + ' น.');
}

// Editor: turns warming off; the entries it wrote are gone within WARM_TTL_SEC.
function removeWarmCache() {
  warmDeleteTriggers_();
  Logger.log('ปิดการอุ่นแคชแล้ว');
}
