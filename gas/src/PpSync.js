// PP Claim sync (spec 7.3, PP doc 9): build the PP registry from the visits and Statement rows staff imported into
// IRC-PP-DATA, run the engine on the items and Statement rows around the fiscal year, cut the result to the FY, write
// the inactive A/B result slot, update CASES, mark stale verifications, then flip the slot pointer.
// - Service keys, Statement keys and the job anchors built from them hold HN/CID. They stay in backend data sheets;
//   CASES and CASE_LOG name a case by case_key = 'PPC-' + a hash of its anchor. SYNC_LOG, CASE_LOG notes, AUDIT and
//   error messages carry only counts, run ids, the FY and generic Thai text.
// - Result sheets go through the unlocked 'pp:raw' store: the PP_SYNC_LEASE script property keeps two syncs from
//   writing at once. CASES, VERIFY, SETTINGS and SYNC_LOG are written under the script lock, which other actions wait
//   on for at most 10 s: CASES and VERIFY are read and their changes worked out before it is taken.

// The engine's type ranking (typeRank in buildExceptionItems, PpEngineExceptions.js, local there): the type a case
// takes when several jobs fold into it. pp-sync.test.js checks this copy against the engine's.
const PP_SYNC_TYPE_RANK = { 'residual': 95, 'statement-unmatched': 90, 'rep-confirmed': 85, 'ambiguous': 80, 'partial': 75, 'unpaid': 72, 'ktb-missing': 70, 'data-error': 65, 'price-mismatch': 50, 'pp-candidate': 40 };

// Longest JSON kept in the patternCandidates AGG cell (a cell holds 50,000 characters).
const PP_SYNC_CANDIDATES_MAX_CHARS = 45000;

function ppSyncNewId_(svc) {
  return svc.crypto.uuid().replace(/-/g, '').slice(0, 16);
}

// Stable across syncs and independent of the job type (spec 7.2); the raw anchor key never leaves the backend.
function ppSyncCaseKey_(svc, anchor) {
  return 'PPC-' + svc.crypto.sha256Hex(anchor.kind + ':' + anchor.key).slice(0, 32);
}

function ppSyncLease_(svc) {
  try {
    const v = svc.props.get('PP_SYNC_LEASE');
    return v ? JSON.parse(v) : null;
  } catch (e) {
    return null;
  }
}

// true when this run now holds the lease; false while another run's lease has not expired.
function ppSyncTakeLease_(svc, fy, runId) {
  return svc.lock.withLock(function () {
    const now = svc.clock.nowMs();
    const cur = ppSyncLease_(svc);
    if (cur && Number(cur.exp) > now) return false;
    svc.props.set('PP_SYNC_LEASE', JSON.stringify({ fy: fy, runId: runId, exp: now + CONFIG.PP_SYNC_LEASE_MS }));
    return true;
  });
}

// Removes the lease only while it is still this run's. A failed release leaves it to expire.
function ppSyncReleaseLease_(svc, runId) {
  try {
    svc.lock.withLock(function () {
      const cur = ppSyncLease_(svc);
      if (cur && cur.runId === runId) svc.props.remove('PP_SYNC_LEASE');
    });
  } catch (e) { /* expires on its own */ }
}

// opts: { trigger: 'manual'|'nightly', username, budgetMs? }.
// Returns { runId, status: 'ok'|'failed'|'timeout'|'busy', svcRows, stmRows, ms, message? }. Every outcome is logged
// in SYNC_LOG. 'busy': another run holds the lease, so this one never started; a manual run throws CONFLICT
// (flagged ppSyncBusy). On an error a manual run throws it on; a nightly run returns status 'failed'.
function ppSync_(svc, fy, opts) {
  const o = opts || {};
  const run = {
    runId: ppSyncNewId_(svc), fy: fy, trigger: o.trigger === 'nightly' ? 'nightly' : 'manual', by: o.username || 'system',
    startedAt: svc.clock.nowIso(), t0: svc.clock.nowMs(),
    budgetMs: typeof o.budgetMs === 'number' ? o.budgetMs : CONFIG.PP_SYNC_BUDGET_MS,
    slot: '', svcRows: 0, stmRows: 0, fysRead: 0, warnings: [],
  };
  let leased;
  try {
    leased = ppSyncTakeLease_(svc, fy, run.runId);
  } catch (e) {
    return ppSyncFailed_(svc, run, e);
  }
  if (!leased) {
    const res = ppSyncFinishQuiet_(svc, run, 'busy', 'กำลังซิงก์อยู่');
    if (run.trigger === 'nightly') return res;
    const busy = apiError_('CONFLICT', 'กำลังซิงก์อยู่');
    busy.ppSyncBusy = true;
    throw busy;
  }
  try {
    return ppSyncRun_(svc, run);
  } catch (e) {
    return ppSyncFailed_(svc, run, e);
  } finally {
    ppSyncReleaseLease_(svc, run.runId);
  }
}

// Logs a failed run with a generic message; throws the error on for a manual run, returns the result for a nightly one.
// A nightly run has no Router to log an unexpected error: its name (never its message) goes to the console here.
function ppSyncFailed_(svc, run, e) {
  const res = ppSyncFinishQuiet_(svc, run, 'failed', isApiError_(e) ? e.apiMessage : 'เกิดข้อผิดพลาดระหว่างซิงก์');
  if (run.trigger !== 'nightly') throw e;
  res.transient = ppNightlyTransient_(e);
  if (!isApiError_(e)) console.error('INTERNAL', 'pp.nightly', e && e.name);
  return res;
}

// ppSyncFinish_ for runs that already went wrong: a log row that cannot be written does not hide the outcome.
function ppSyncFinishQuiet_(svc, run, status, message) {
  try {
    return ppSyncFinish_(svc, run, status, message);
  } catch (logError) {
    return ppSyncResult_(svc, run, status, message);
  }
}

function ppSyncRun_(svc, run) {
  const fy = run.fy;
  const settings = ppSettings_(svc);
  run.settings = settings;
  // 1. Nothing is read before the FY is known to hold visits and prices.
  if (!ppDataOf_(settings, fy).visitsN) throw apiError_('INVALID_INPUT', 'ยังไม่มีข้อมูลนำเข้าของปีงบ ' + fy);
  run.pricesByFy = ppPricesByFy_(svc);
  const prices = run.pricesByFy[fy] || [];
  if (!prices.length) throw apiError_('INVALID_INPUT', 'ยังไม่มีตารางราคาของปีงบนี้');

  // 2–3. The registry of every stored FY; the engine gets the items and Statement rows within PP_WINDOW_DAYS of the
  // FY, so matching across the FY boundary works as it does mid-year.
  const P = ppEngineBuild_({ fy: fy, nowMs: run.t0, prices: [] });
  const data = ppSyncInputs_(svc, run, P);
  const inputs = ppSyncEngineInputs_(svc, run);
  const out = ppRunEngine_({
    fy: fy, nowMs: run.t0, services: data.services, statements: data.statements, prices: prices,
    verifications: inputs.verifications, patterns: inputs.patterns, labelByPrice: true,
  });
  out.warnings.forEach(function (w) { run.warnings.push(w); });
  const E = out.E;
  ppSyncKtbNoteUnmatched_(E, out.exceptions, data.ktbRows);

  // 4–5. The FY cut: services by service date, Statement rows by their date, jobs by the row they anchor to (a
  // ktb-missing job by its service date); the candidates for staff review join the engine's jobs.
  const inFy = function (d) { return ppInFy_(String(d || ''), fy); };
  const svcRows = out.recon.filter(function (r) { return inFy(r.date); });
  const stmRows = out.statements.filter(function (x) { return inFy(x.date); });
  const jobs = out.exceptions.concat(data.extraJobs).filter(function (j) { return inFy(ppSyncAnchorDate_(j)); })
    .concat(ppSyncCandidateJobs_(E, data.candidates));
  const cases = ppSyncFoldJobs_(svc, E, jobs);
  const summary = ppSummarize_(E, cases.map(function (c) {
    return Object.assign({}, c.top, { date: c.date, financialRisk: c.risk });
  }), fy);
  ppSyncAddExcluded_(summary.services, data.extraSvc);
  ppSyncAddKtb_(E, summary, data.extraSvc);
  run.svcRows = svcRows.length + data.extraSvc.length;
  run.stmRows = stmRows.length;

  // Case ids for the EXC rows. Only a sync adds CASES rows or changes their sync-owned columns, and the lease keeps
  // syncs apart, so this read still holds when the lock is taken; staff edits touch only the staff columns.
  const caseRows = svc.store('pp').read('CASES');
  const known = Object.create(null);
  caseRows.forEach(function (c) { if (!(c.case_key in known)) known[c.case_key] = c.case_id; });
  cases.forEach(function (c) { c.caseId = known[c.caseKey] || ppSyncNewId_(svc); });
  const rows = ppSyncSlotRows_(svc, E, run, svcRows, stmRows, cases, summary, out.ruleHealth, data.extraSvc);
  rows.AGG.push({ run_id: run.runId, kind: 'patternCandidates', key: '', value_json: ppSyncCandidatesJson_(ppSyncPatternCandidates_(E), run) });
  rows.AGG.push({ run_id: run.runId, kind: 'criteria', key: '', value_json: JSON.stringify(data.criteria) });
  rows.AGG.push({ run_id: run.runId, kind: 'ktb', key: '', value_json: JSON.stringify(data.ktb) });

  // Nothing has been written yet.
  if (svc.clock.nowMs() - run.t0 >= run.budgetMs) return ppSyncFinish_(svc, run, 'timeout', 'ข้อมูลใหญ่เกินเวลาที่ Apps Script อนุญาต');

  // The slot the pointer does not name (A before the first sync). Every FY keeps its two slots (none is ever
  // deleted), so a slot the file has no room for is refused here and the live slot stays. A slot sheet made with older
  // columns (e.g. SVC before reason and route) is made again with the current ones: writeAll keeps a sheet's header.
  const live = ppActiveOf_(settings, fy);
  run.slot = live && live.slot === 'A' ? 'B' : 'A';
  const raw = svc.store('pp:raw');
  ppSyncCheckRoom_(raw, rows);
  ['SVC', 'STM', 'EXC', 'AGG'].forEach(function (kind) {
    const name = kind + '_' + fy + '_' + run.slot;
    raw.ensureSheet(name, PP_RESULT_COLUMNS[kind], { exactHeader: true });
    raw.writeAll(name, rows[kind]);
  });

  // Stale verifications are judged only when both sides gave rows: an empty read says nothing about a verification,
  // and stale is final.
  // Service keys are the engine's after recompute, so a verification may name a derived row (a split half).
  const judgeStale = data.services.length > 0 && data.statements.length > 0;
  if (!judgeStale) run.warnings.push('ไม่พบแถว Statement จึงไม่ตรวจการยืนยัน ' + inputs.active + ' รายการว่าหมดผล');
  const stmKeys = new Set(out.statements.map(function (x) { return E.statementNaturalKey(x); }));
  const svcKeys = new Set(E.state.services.map(function (s) { return s._key; }).filter(Boolean));

  // Worked out before the lock: the CASES rows to add, the rows whose sync-owned values change, the log lines, and
  // the verifications this run makes stale. A run whose KTB read was skipped leaves the open ktb-missing cases alone.
  const plan = ppSyncCasePlan_(svc, run, cases, caseRows, live ? live.runId : '', data.ktbSkipped);
  const stale = judgeStale ? ppSyncStaleIds_(svc, fy, stmKeys, svcKeys) : [];

  // Under one lock: CASES, stale verifications, then the pointer (one SETTINGS row) and the log.
  return svc.lock.withLock(function () {
    ppSyncApplyCases_(svc, plan);
    ppSyncMarkStale_(svc, stale);
    ppSetSettings_(svc, {
      ['fy.' + fy + '.active']: JSON.stringify({ slot: run.slot, run_id: run.runId, synced_at: svc.clock.nowIso() }),
    }, run.by);
    // The home card's cache key (ppVersion_). The slot has flipped: a property that cannot be set only delays the card.
    try { svc.props.set('PP_VER', run.runId); } catch (e) { /* the home cache expires on its own */ }
    return ppSyncFinish_(svc, run, 'ok');
  });
}

// The fund of a registry item outside the engine (an excluded item, one of the Krungthai route): the category of its price
// row (registry spec: the price category stands where the source tab's name stood), 'ไม่ระบุ' when it has none.
function ppItemFund_(E, item) {
  return E.normText(item.category) || 'ไม่ระบุ';
}

// A registry item as the engine reads a service row. E = ppEngineBuild_(...), for its normalisers.
function ppItemToService_(E, item) {
  return {
    row: 0, date: item.date, time: item.time, hn: E.normHN(item.hn), cid: E.normCID(item.cid), name: item.name,
    fund_sub: item.category, right_main: item.right, right_sub: '', rep_ref: E.normREP(item.rep), seq: item.seq,
    ppfs: item.priceName, items: [item.priceName], service_type: item.priceName, source_sheet: item.category,
    claim_expected: null, claim_reference: item.vn, item_detail: item.label, aux_service_text: '', price_code: item.code,
    qty: item.qty, ineligible: item.status === 'ineligible', ineligible_reason: item.reason, _key: item.key,
  };
}

// Zero-based column index of the letters a PP column name starts with ('AI' → 34); -1 without letters.
function ppSyncColIndex_(col) {
  const m = /^[A-Z]+/.exec(String(col || '').toUpperCase());
  if (!m) return -1;
  let n = 0;
  for (let i = 0; i < m[0].length; i++) n = n * 26 + (m[0].charCodeAt(i) - 64);
  return n - 1;
}

// A stored Statement row (PP_STMROW_COLUMNS, written by ppStmIn_) as the engine reads it (the engine's Statement row
// shape). Its natural key is the row's stm_key.
function ppStmRowToEngine_(row) {
  const col = String(row.pp_col || '');
  return {
    file: row.file, sheet: row.sheet, type: 'normal', rep: row.rep, tran: row.tran, hn: row.hn, cid: row.cid, name: row.name, date: row.date,
    maininscl: row.maininscl, pp_paid: ppNum_(row.pp_paid), pp_col_index: ppSyncColIndex_(col), pp_col_excel: col, pp_source: col,
    total_paid: ppNum_(row.total_paid), source: row.source, seq: row.seq,
  };
}

// A "not counted" reason without the date it names, so the criteria summary groups the reasons of one limit.
function ppReasonGroup_(reason) {
  return String(reason || '').replace(/^นับไปแล้วเมื่อ [^(]* \(/, 'นับไปแล้ว (');
}

// Most unknown BH labels the criteria AGG keeps (a cell holds 50,000 characters).
const PP_SYNC_UNKNOWN_MAX = 50;
// Most unmapped KTB items the ktb AGG keeps, the ones with the most rows (a cell holds 50,000 characters).
const PP_SYNC_KTB_UNMAPPED_MAX = 50;

// What the engine and the slot get from IRC-PP-DATA and the DKTP evidence of DMIS (PP doc 9.1). Reads the visits of
// every stored FY (the limits count across years) and the Statement rows of the FY and its neighbours, and the KTB
// groups once (ppSyncKtbRead_); builds the registry with the groups and keeps the items and Statement rows dated
// within PP_WINDOW_DAYS of the FY. Neither excluded items nor KTB-code items reach the engine: excluded ones in the
// FY become SVC rows of their own (route 'none'); KTB-code items get their status from ppKtbResolve_ at the run
// clock, and those in the FY become SVC rows (route 'ktb') and, past the wait, ktb-missing jobs. run.settings and
// run.pricesByFy are the run's reads; run.fysRead = how many FYs of IRC-PP-DATA it read (SYNC_LOG tabs_read, a column
// named when the source was Sheets tabs); a KTB warning joins run.warnings.
// Returns { services, statements, extraSvc:[{item, status, reason, paid, route}], extraJobs, criteria,
// registryMonths:Set<yyyy-mm>, candidates, ktb, ktbRows, ktbSkipped } (candidates: the FY's visits for staff review;
// ktb: the AGG of ppKtbAgg_; ktbRows: the ppKtbResolve_ rows of the window; ktbSkipped: the KTB read's `skipped`,
// 'not-installed', 'no-rep' or 'unreadable' when this run could not judge KTB items, else '').
function ppSyncInputs_(svc, run, E) {
  const fy = run.fy, settings = run.settings;
  const visits = [], stm = [], pricesByFy = {}, countedByFy = {}, read = {};
  ppDataFys_(settings).forEach(function (y) {
    const d = ppDataOf_(settings, y);
    if (d.visitsN > 0) {
      ppReadData_(svc, 'VISITS', y, settings).forEach(function (v) { visits.push(v); });
      read[y] = true;
    }
    if (d.stmN > 0 && Math.abs(y - fy) <= 1) {
      ppReadData_(svc, 'STMROWS', y, settings).forEach(function (x) { stm.push(x); });
      read[y] = true;
    }
    pricesByFy[y] = run.pricesByFy[y] || [];
    countedByFy[y] = ppCountedOf_(settings, y);
  });
  // A KTB group of an FY without stored visits still counts against the limits (PP doc 9.1, e.g. TC/HDL every 5
  // years), so every FY with prices gives the registry its prices and switches.
  Object.keys(run.pricesByFy).forEach(function (y) {
    pricesByFy[y] = run.pricesByFy[y];
    if (!countedByFy[y]) countedByFy[y] = ppCountedOf_(settings, Number(y));
  });
  run.fysRead = Object.keys(read).length;
  const k = ppSyncKtbRead_(svc, run);
  const reg = ppBuildRegistry_({ visits: visits, ktbGroups: k.read.groups, pricesByFy: pricesByFy, countedByFy: countedByFy });
  if (reg.badDrugs) run.warnings.push('ครั้งบริการ ' + reg.badDrugs + ' ครั้งมีรายการยา / เวชภัณฑ์ที่อ่านไม่ได้ จึงไม่นับยาคุมกำเนิดของครั้งนั้น');
  // Visits imported before charges were read (or from a file without the charges column): their labels stood alone.
  const billUnknown = (reg.billUnknownByFy || {})[fy];
  if (billUnknown) {
    run.warnings.push('ครั้งบริการ ' + billUnknown + ' ครั้งในปีงบนี้ยังไม่มีรายการคิดเงินจาก HOSxP จึงนับฝากครรภ์ ทดสอบการตั้งครรภ์ และยาเสริมธาตุเหล็กจาก PP Fee shedule อย่างเดียว ให้นำเข้าไฟล์ HOSxP ช่วงนั้นใหม่ที่ศูนย์นำเข้าไฟล์');
  }

  const range = ppFyRange_(fy);
  const lo = ppRegDay_(range.start) - CONFIG.PP_WINDOW_DAYS, hi = ppRegDay_(range.end) + CONFIG.PP_WINDOW_DAYS;
  const inWindow = function (d) { const n = ppRegDay_(d); return n !== null && n >= lo && n <= hi; };
  const inFy = function (d) { return ppInFy_(String(d || ''), fy); };
  // The codes claimed through KTB in an item's FY: active KTB_MAP pairs whose code has a price that year.
  const ktbCodes = {};
  const isKtb = function (it) {
    if (it.src === 'KTB') return true;
    if (!ktbCodes[it.fy]) ktbCodes[it.fy] = ppKtbCodesFor_(k.mapRows, pricesByFy[it.fy] || []);
    return ktbCodes[it.fy].has(it.code);
  };
  const services = [], extraSvc = [], ktbItems = [], months = new Set(), reasons = new Map();
  let total = 0;
  reg.items.forEach(function (it) {
    if (!inWindow(it.date)) return;
    const mine = inFy(it.date);
    if (mine && it.src !== 'KTB') months.add(String(it.date).slice(0, 7));
    if (mine && (it.status === 'ineligible' || it.status === 'excluded')) {
      total++;
      const g = ppReasonGroup_(it.reason);
      reasons.set(g, (reasons.get(g) || 0) + 1);
    }
    if (it.status === 'excluded') {
      if (mine) extraSvc.push({ item: it, status: 'ineligible', reason: it.reason, paid: 0, route: 'none' });
      return;
    }
    if (isKtb(it)) { ktbItems.push(it); return; }
    services.push(ppItemToService_(E, it));
  });
  const res = ppKtbResolve_(ktbItems, { nowMs: run.t0, skipped: k.read.skipped });
  res.rows.forEach(function (r) {
    if (inFy(r.item.date)) extraSvc.push({ item: r.item, status: r.status, reason: r.reason, paid: r.paid, route: 'ktb' });
  });
  const extraJobs = res.jobs.filter(function (j) { return inFy(j.item.date); }).map(function (j) { return ppSyncKtbJob_(E, j); });
  if (k.read.warning) run.warnings.push(k.read.warning);
  const ktb = ppKtbAgg_(res.rows, fy, months, k.read);
  ktb.unmapped = ppSyncKtbUnmapped_(k.read.unmapped);

  const byReason = [];
  reasons.forEach(function (count, reason) { byReason.push({ reason: reason, count: count }); });
  byReason.sort(function (a, b) { return b.count - a.count || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0); });
  return {
    services: services,
    statements: stm.filter(function (x) { return inWindow(x.date); }).map(ppStmRowToEngine_),
    extraSvc: extraSvc, extraJobs: extraJobs,
    criteria: { total: total, byReason: byReason, unknown: (reg.unknownByFy[fy] || []).slice(0, PP_SYNC_UNKNOWN_MAX) },
    registryMonths: months,
    candidates: reg.candidates.filter(function (c) { return inFy(c.date); }),
    ktb: ktb, ktbRows: res.rows, ktbSkipped: k.read.skipped || '',
  };
}

// The run's one read of KTB_MAP and of the DKTP evidence, at the run clock: { read (ppKtbRead_), mapRows }.
// - A KTB_MAP that cannot be read (IRC-PP before setup() adds the sheet) counts as an unreadable DMIS read, and the
//   seed pairs decide which codes go through KTB, so those items wait instead of raising Statement jobs.
// - DMIS not installed warns like an unreadable read when the FY has a KTB code: either way the run makes no
//   ktb-missing job (KTB doc 5.2). With no KTB code nothing goes through KTB and there is nothing to warn about.
// - DMIS with no active DKTP REP yet is skipped the same way (no job, KTB doc 5.2's "no false set of jobs") and keeps
//   its own warning 'ยังไม่มี REP DKTP ใน Seamless For DMIS'.
function ppSyncKtbRead_(svc, run) {
  let mapRows = null;
  try { mapRows = svc.store('pp').read('KTB_MAP'); } catch (e) { mapRows = null; }
  const read = mapRows ? ppKtbRead_(svc, run.t0, mapRows)
    : { groups: [], unmapped: [], latestRepDate: '', stale: false, skipped: 'unreadable', warning: PP_KTB_WARN_UNREADABLE_ };
  const rows = mapRows || ppKtbSeedRows_();
  if (read.skipped && !read.warning && ppKtbCodesFor_(rows, run.pricesByFy[run.fy] || []).size) read.warning = PP_KTB_WARN_UNREADABLE_;
  return { read: read, mapRows: rows };
}

// The unmapped KTB items the AGG keeps: the PP_SYNC_KTB_UNMAPPED_MAX with the most rows, ties by item text.
function ppSyncKtbUnmapped_(list) {
  return (list || []).slice().sort(function (a, b) {
    return b.rows - a.rows || (a.item < b.item ? -1 : a.item > b.item ? 1 : 0);
  }).slice(0, PP_SYNC_KTB_UNMAPPED_MAX);
}

// A ktb-missing item (ppKtbResolve_ job) in the shape addException gives the engine's jobs. The risk is the item's
// PPFS money; the days open and the score run from anchorDate (the day after the 180-day wait), while `date` stays
// the service date, so the FY cut and the case month follow the service. The case is anchored to the item.
function ppSyncKtbJob_(E, j) {
  const it = j.item, s = ppItemToService_(E, it), meta = E.EXCEPTION_META['ktb-missing'];
  const p = E.exceptionPriority('ktb-missing', j.risk, 0, j.anchorDate);
  return {
    type: 'ktb-missing', serviceId: it.key, fund: E.exceptionFundKey(s), service: s.item_detail || s.service_type || '-',
    hn: s.hn, cid: s.cid, name: s.name || '', date: it.date, rep: s.rep_ref, seq: s.seq || '', expected: j.risk, paid: 0,
    financialRisk: j.risk, reviewAmount: 0, reason: 'ยังไม่พบใน KTB เกิน 180 วัน', recommendation: meta.action,
    priority: p.level, score: p.score, days: p.days, source: s,
    anchor: { kind: 'SVC', key: it.key, svcKeys: [it.key] },
  };
}

// A statement-unmatched job whose patient and date match a KTB-code item names that item and its KTB status (KTB doc
// 5.3: the money may be a wrong map pair or a double payment). An item outside the criteria with no group is named
// with the not-counted label.
function ppSyncKtbNoteUnmatched_(E, jobs, ktbRows) {
  if (!ktbRows.length) return;
  const byDate = new Map();
  ktbRows.forEach(function (r) {
    if (!byDate.has(r.item.date)) byDate.set(r.item.date, []);
    byDate.get(r.item.date).push(r);
  });
  jobs.forEach(function (j) {
    if (j.type !== 'statement-unmatched') return;
    const x = j.source || {};
    const notes = [];
    (byDate.get(x.date) || []).forEach(function (r) {
      if (!E.sameStatementPatient(ppItemToService_(E, r.item), x)) return;
      const n = ' · รายการเดียวกันเบิกทาง KTB: ' + r.item.priceName + ' (' + (PP_KTB_STATUS_TEXT_[r.status] || 'ไม่ผ่านเกณฑ์') + ')';
      if (notes.indexOf(n) === -1) notes.push(n);
    });
    if (notes.length) j.reason = String(j.reason || '') + notes.join('');
  });
}

// The FY's candidates for staff review as pp-candidate jobs, in the shape addException gives the engine's jobs. No
// money is at stake; the case is anchored to the visit.
function ppSyncCandidateJobs_(E, candidates) {
  const meta = E.EXCEPTION_META['pp-candidate'];
  return candidates.map(function (c) {
    const p = E.exceptionPriority('pp-candidate', 0, 0, c.date);
    return {
      type: 'pp-candidate', serviceId: '', fund: E.exceptionFundKey({}), service: '-', hn: E.normHN(c.hn), cid: E.normCID(c.cid), name: c.name || '',
      date: c.date, rep: '', seq: '', expected: 0, paid: 0, financialRisk: 0, reviewAmount: 0, reason: c.reasons.join(' · '),
      recommendation: meta.action, priority: p.level, score: p.score, days: p.days, source: c,
      anchor: { kind: 'VIS', key: c.visit_key, svcKeys: [] },
    };
  });
}

// The service label of an SVC row the engine never saw: the price name, else the kind's label.
function ppSyncExtraService_(item) {
  const k = ppKindOf_(item.kind);
  return item.priceName || (k ? k.label : '') || 'ไม่ระบุรายการ';
}

// The months, funds and services AGG rows count the FY's KTB-route items with a KTB status in `ktb` (KTB doc 5.5: a
// status of their own, not "ได้รับ"); the expected and paid amounts of the engine's rows stay as they are. A KTB-code
// item without a KTB status (outside the criteria, no group) counts as not counted on its service, like an excluded
// one. A month, fund or service the engine has no row for gets one of zeros; a new service row counts its KTB items,
// takes their most common ktb-* status (first seen wins a tie) and the item's PPFS rate as its price.
function ppSyncAddKtb_(E, summary, extraSvc) {
  const months = new Map(), funds = new Map(), services = new Map(), added = new Map();
  summary.months.forEach(function (m) { m.ktb = 0; months.set(m.month, m); });
  summary.funds.forEach(function (o) { o.ktb = 0; funds.set(o.fund, o); });
  summary.services.forEach(function (s) { s.ktb = 0; services.set(s.service, s); });
  extraSvc.forEach(function (x) {
    if (x.route !== 'ktb') return;
    const it = x.item, key = ppSyncExtraService_(it);
    let s = services.get(key);
    if (!s) {
      s = { service: key, rate: 0, count: 0, expected: 0, paid: 0, topStatus: 'ineligible', price: Math.round(E.num(it.rate) * 100) / 100, ineligible: 0, paidIneligible: 0, ktb: 0 };
      services.set(key, s);
      summary.services.push(s);
      added.set(s, new Map());
    }
    if (!PP_KTB_STATUS_TEXT_[x.status]) { s.ineligible = (s.ineligible || 0) + 1; return; }
    s.ktb++;
    const tally = added.get(s);
    if (tally) { s.count++; tally.set(x.status, (tally.get(x.status) || 0) + 1); }
    const mk = E.monthKey(it.date);
    if (!months.has(mk)) {
      const m = { month: mk, expected: 0, paid: 0, count: 0, matched: 0, paidIneligible: 0, ktb: 0 };
      months.set(mk, m);
      summary.months.push(m);
    }
    months.get(mk).ktb++;
    const fk = ppItemFund_(E, it);
    if (!funds.has(fk)) {
      const o = { fund: fk, count: 0, people: 0, registered: 0, expected: 0, paid: 0, outstanding: 0, recovery: null, alert: null, ktb: 0 };
      funds.set(fk, o);
      summary.funds.push(o);
    }
    funds.get(fk).ktb++;
  });
  added.forEach(function (tally, s) {
    let n = 0;
    tally.forEach(function (v, status) { if (v > n) { n = v; s.topStatus = status; } });
  });
  summary.months.sort(function (a, b) { return a.month < b.month ? -1 : a.month > b.month ? 1 : 0; });
}

// The services AGG counts excluded items as not counted, on their service's row (a row of their own if none).
function ppSyncAddExcluded_(services, extraSvc) {
  const byKey = new Map();
  services.forEach(function (s) { byKey.set(s.service, s); });
  extraSvc.forEach(function (x) {
    if (x.item.status !== 'excluded') return;
    const key = ppSyncExtraService_(x.item);
    let s = byKey.get(key);
    if (!s) {
      s = { service: key, rate: 0, count: 0, expected: 0, paid: 0, topStatus: 'ineligible', price: null, ineligible: 0, paidIneligible: 0 };
      services.push(s);
      byKey.set(key, s);
    }
    s.ineligible = (s.ineligible || 0) + 1;
  });
}

// Refuses a slot that would take IRC-PP past CONFIG.PP_CELL_LIMIT. Its sheets are sized to their rows and columns
// ('pp:raw' fits them); the inactive slot they replace is not read, so the cells are counted as if all were added.
function ppSyncCheckRoom_(raw, rows) {
  let need = 0;
  Object.keys(PP_RESULT_COLUMNS).forEach(function (kind) {
    need += (Math.max(1, rows[kind].length) + 1) * PP_RESULT_COLUMNS[kind].length;
  });
  if (raw.cellCount() + need > CONFIG.PP_CELL_LIMIT) {
    throw apiError_('CONFLICT', 'ไฟล์ IRC-PP ใกล้เต็ม ไม่มีที่พอสำหรับผลซิงก์รอบนี้ (ราว ' + need + ' เซลล์) จึงยังแสดงผลรอบก่อน แจ้งผู้ดูแลระบบ');
  }
}

function ppSyncJson_(text) {
  try { return JSON.parse(text); } catch (e) { return null; }
}

// This FY's active verifications and active patterns, as the engine takes them. Rows that do not parse are counted;
// active = every active verification of the FY, readable or not.
function ppSyncEngineInputs_(svc, run) {
  const store = svc.store('pp'), fy = String(run.fy);
  const verifications = [], patterns = [];
  let badV = 0, badP = 0, active = 0;
  store.read('VERIFY').forEach(function (r) {
    if (String(r.fy) !== fy || r.status !== 'active') return;
    active++;
    const alloc = ppSyncJson_(r.alloc_json);
    if (!Array.isArray(alloc)) { badV++; return; }
    verifications.push({ stmKey: r.stm_key, alloc: alloc, note: r.note || '' });
  });
  store.read('PATTERNS').forEach(function (r) {
    if (String(r.fy) !== fy || r.active !== 'TRUE') return;
    const components = ppSyncJson_(r.components_json);
    if (!Array.isArray(components)) { badP++; return; }
    patterns.push({ patternId: r.pattern_id, components: components, total: Number(r.total) });
  });
  if (badV) run.warnings.push('การยืนยัน ' + badV + ' รายการอ่านไม่ได้');
  if (badP) run.warnings.push('ตะกร้า ' + badP + ' รายการอ่านไม่ได้');
  return { verifications: verifications, patterns: patterns, active: active };
}

// The Statement row a job anchors to (the same choice ppExceptionAnchor_ makes), or null for a service job.
function ppSyncAnchorStatement_(j) {
  const src = j.source || {};
  if (String(src._id || '').indexOf('REP-GROUP|') === 0) return src._repGroupStatement || null;
  if (j.type === 'ambiguous' && src._ambiguityStatement) return src._ambiguityStatement;
  if (j.type === 'statement-unmatched' || j.type === 'residual') return src;
  return null;
}

function ppSyncAnchorDate_(j) {
  const stm = ppSyncAnchorStatement_(j);
  return (stm ? stm.date : j.date) || '';
}

// Statement keys a job names: its anchor row, or the Statement rows paid to the service it is about.
function ppSyncJobStmKeys_(E, j) {
  const stm = ppSyncAnchorStatement_(j);
  if (stm) return [E.statementNaturalKey(stm)];
  return ((j.source || {}).claims || []).map(function (c) { return E.statementNaturalKey(c); });
}

function ppSyncOutranks_(a, b) {
  const ra = PP_SYNC_TYPE_RANK[a.type] || 0, rb = PP_SYNC_TYPE_RANK[b.type] || 0;
  return ra > rb || (ra === rb && Number(a.score) > Number(b.score));
}

function ppSyncAddUnique_(list, values) {
  (values || []).forEach(function (v) { if (v && list.indexOf(v) === -1) list.push(v); });
}

// One case per case_key: the top-ranked job gives type, fund, service and score; services and Statement rows are the
// union; the risk is the largest (as the engine merges two jobs of one service). Highest score first.
function ppSyncFoldJobs_(svc, E, jobs) {
  const byKey = new Map(), out = [];
  jobs.forEach(function (j) {
    const caseKey = ppSyncCaseKey_(svc, j.anchor);
    let c = byKey.get(caseKey);
    if (!c) {
      c = { caseKey: caseKey, kind: j.anchor.kind, anchorKey: j.anchor.key, date: ppSyncAnchorDate_(j), top: j, risk: 0, svcKeys: [], stmKeys: [] };
      byKey.set(caseKey, c);
      out.push(c);
    } else if (ppSyncOutranks_(j, c.top)) {
      c.top = j;
    }
    c.risk = Math.max(c.risk, E.num(j.financialRisk));
    ppSyncAddUnique_(c.svcKeys, j.anchor.svcKeys);
    ppSyncAddUnique_(c.stmKeys, ppSyncJobStmKeys_(E, j));
  });
  out.forEach(function (c) {
    c.fund = c.top.fund || '';
    c.service = c.top.service || '';
    c.month = E.monthKey(c.date);
  });
  return out.sort(function (a, b) { return E.num(b.top.score) - E.num(a.top.score); });
}

// Verified decisions grouped by their pattern (legacy humanPatternId, 2437–2493): [{ patternId, components, total, count }],
// highest count first. A decision the engine could not use (humanDecisionIssues) does not count, and neither does one
// whose service has no deterministic rule: legacy promoteHumanPattern refuses it, so it can never become a basket.
// A pattern confirmed once is left out (promotion needs PP_PATTERN_MIN_CASES). Components are [{ rule, qty, amount }]:
// no label and no service key, so the value holds no HN or CID and stays short.
function ppSyncPatternCandidates_(E) {
  const state = E.state;
  const bad = new Set((state.humanDecisionIssues || []).map(function (i) { return i.statementId; }));
  const byId = new Map();
  Object.keys(state.humanAllocationLedger || {}).forEach(function (id) {
    const d = state.humanAllocationLedger[id];
    if (!d || d.status !== 'verified' || bad.has(d.statementId)) return;
    const comps = E.humanDecisionComponents(d.allocations);
    if (!comps.length || comps.length !== (d.allocations || []).length || comps.some(function (c) { return !c.rule; })) return;
    const patternId = E.humanPatternId(d.ppPaid, comps);
    let g = byId.get(patternId);
    if (!g) {
      g = {
        patternId: patternId, total: E.num(d.ppPaid), count: 0,
        components: comps.map(function (c) { return { rule: c.rule, qty: c.qty, amount: c.amount }; }),
      };
      byId.set(patternId, g);
    }
    g.count++;
  });
  return Array.from(byId.values()).filter(function (g) { return g.count >= 2; })
    .sort(function (a, b) { return b.count - a.count || (a.patternId < b.patternId ? -1 : 1); });
}

// The AGG cell of the candidates: a cell holds 50,000 characters, so the JSON keeps the highest counts that fit in
// PP_SYNC_CANDIDATES_MAX_CHARS and SYNC_LOG counts the rest.
function ppSyncCandidatesJson_(list, run) {
  const parts = [];
  let len = 2;
  for (let i = 0; i < list.length; i++) {
    const s = JSON.stringify(list[i]);
    if (len + s.length + (parts.length ? 1 : 0) > PP_SYNC_CANDIDATES_MAX_CHARS) break;
    len += s.length + (parts.length ? 1 : 0);
    parts.push(s);
  }
  if (parts.length < list.length) run.warnings.push('เก็บรูปแบบที่ยืนยันซ้ำได้ ' + parts.length + ' จาก ' + list.length + ' รูปแบบ เพราะเกินขนาดช่องเก็บ');
  return '[' + parts.join(',') + ']';
}

// Where a service's REP/SEQ came from, as ppRefSummary_ counts it.
function ppSyncRefSource_(E, s) {
  if (E.serviceRegistryREP(s) || E.serviceRegistrySEQ(s)) return 'raw';
  if (String(s.claim_ref_source || '').indexOf('ทะเบียนบริการวันเดียวกัน') === 0) return 'sameDay';
  if (s.claim_rep_ref || s.claim_seq) return 'backfill';
  return 'none';
}

// How the service was paid: each allocation's method, plus '/<rule>' when a basket or package drove it.
function ppSyncRulePath_(r) {
  const out = [];
  (r.claims || []).forEach(function (c) {
    const rule = c.basketRule || c.bundleRule || '';
    ppSyncAddUnique_(out, [String(c.allocationStatus || '') + (rule ? '/' + rule : '')]);
  });
  return out.join(', ');
}

// SVC/STM/EXC/AGG rows of this run. svc_id/stm_id are random; the rows link to each other only through them.
// extraSvc = the FY's items the engine never saw (ppSyncInputs_): SVC rows after the engine's. An excluded item has no
// entitlement; a KTB-route item's expected is its PPFS money (rate × the qty the criteria count, 0 outside them; it
// stays out of the Statement totals by its route), its paid the KTB amount and its REP the group's (else the visit's).
function ppSyncSlotRows_(svc, E, run, svcRows, stmRows, cases, summary, ruleHealth, extraSvc) {
  const runId = run.runId;
  const money = function (n) { return Math.round(E.num(n) * 100) / 100; };
  const ids = function (keys, idOf) {
    const out = [];
    keys.forEach(function (k) { ppSyncAddUnique_(out, [idOf.get(k)]); });
    return out.join(',');
  };
  const svcKeyOf = function (r) { return r._key || r._id || ''; };

  const extras = (extraSvc || []).map(function (x) { return { x: x, s: ppItemToService_(E, x.item) }; });
  const svcIdOf = new Map(), stmIdOf = new Map();
  const newSvcId = function (k) {
    const id = ppSyncNewId_(svc);
    if (!svcIdOf.has(k)) svcIdOf.set(k, id);
    return id;
  };
  const svcIds = svcRows.map(function (r) { return newSvcId(svcKeyOf(r)); });
  const extraIds = extras.map(function (e) { return newSvcId(e.s._key); });
  const stmKeys = stmRows.map(function (x) { return E.statementNaturalKey(x); });
  const stmIds = stmKeys.map(function (k) {
    const id = ppSyncNewId_(svc);
    if (!stmIdOf.has(k)) stmIdOf.set(k, id);
    return id;
  });

  // A service's case: the one anchored to it, else the highest-scored case naming it.
  const ownCase = new Map(), namingCase = new Map(), stmJob = new Map();
  cases.forEach(function (c) {
    if (c.kind === 'SVC' && !ownCase.has(c.anchorKey)) ownCase.set(c.anchorKey, c.caseId);
    c.svcKeys.forEach(function (k) { if (!namingCase.has(k)) namingCase.set(k, c.caseId); });
    if (c.kind === 'STM') c.stmKeys.forEach(function (k) { if (!stmJob.has(k)) stmJob.set(k, c.top.type); });
  });

  const SVC = svcRows.map(function (r, i) {
    const k = svcKeyOf(r);
    return {
      run_id: runId, svc_id: svcIds[i], svc_key: k, case_id: ownCase.get(k) || namingCase.get(k) || '',
      date: r.date || '', month: E.monthKey(r.date), fund: E.fundAuditKey(r),
      service: r.service_type || r.source_sheet || r.fund_sub || (r.items && r.items[0]) || 'ไม่ระบุรายการ',
      hn: r.hn || '', cid: r.cid || '', name: r.name || '',
      rep: E.effectiveClaimREP(r) || '', seq: E.effectiveClaimSEQ(r) || '', ref_source: ppSyncRefSource_(E, r),
      expected: r.expected === null || r.expected === undefined ? '' : money(r.expected), paid: money(r.paid),
      status: r.matchStatus || '', rule: ppSyncRulePath_(r),
      stm_ids: ids((r.claims || []).map(function (c) { return E.statementNaturalKey(c); }), stmIdOf),
      reason: r.ineligible_reason || '', route: 'stm',
    };
  });
  extras.forEach(function (e, i) {
    const s = e.s, k = s._key, it = e.x.item, viaKtb = e.x.route === 'ktb';
    SVC.push({
      run_id: runId, svc_id: extraIds[i], svc_key: k, case_id: ownCase.get(k) || namingCase.get(k) || '',
      date: s.date || '', month: E.monthKey(s.date), fund: ppItemFund_(E, it), service: ppSyncExtraService_(it),
      hn: s.hn || '', cid: s.cid || '', name: s.name || '',
      rep: (viaKtb && it.ktb ? String(it.ktb.rep || '') : s.rep_ref) || '', seq: s.seq || '', ref_source: ppSyncRefSource_(E, s),
      // an ineligible KTB item (no 13-digit ID, out of criteria) cannot be claimed: it expects nothing
      expected: viaKtb && e.x.status !== 'ineligible' ? money(E.num(it.rate) * E.num(it.qty)) : 0,
      paid: money(e.x.paid), status: e.x.status, rule: '', stm_ids: '',
      reason: e.x.reason || '', route: e.x.route,
    });
  });

  const EXC = cases.map(function (c) {
    const t = c.top;
    return {
      run_id: runId, case_id: c.caseId, type: t.type, score: t.score, level: t.priority, risk: money(c.risk), days: t.days,
      reason: t.reason || '', recommendation: t.recommendation || '', fund: c.fund, month: c.month, service: c.service,
      hn: t.hn || '', cid: t.cid || '', name: t.name || '', svc_ids: ids(c.svcKeys, svcIdOf), stm_ids: ids(c.stmKeys, stmIdOf),
    };
  });

  // A Statement row with PP(AI) 0 that no service or case names adds nothing to any total: it stays out of the slot.
  const named = new Set();
  SVC.concat(EXC).forEach(function (r) { r.stm_ids.split(',').forEach(function (id) { if (id) named.add(id); }); });
  let zeroLeft = 0;
  E.rebuildStatementAllocationIndex();
  const STM = [];
  stmRows.forEach(function (x, i) {
    const a = E.statementAllocationForRow(x), pp = E.num(x.pp_paid);
    let status;
    if (pp === 0) status = 'zero';
    else if (pp > 0 && a.allocated + 0.009 >= pp) status = 'allocated';
    else status = stmJob.get(stmKeys[i]) || (a.allocated > 0 ? 'partial' : 'unallocated');
    if (money(pp) === 0 && !named.has(stmIds[i])) { zeroLeft++; return; }
    STM.push({
      run_id: runId, stm_id: stmIds[i], stm_key: stmKeys[i], hn: x.hn || '', cid: x.cid || '', rep: x.rep || '', date: x.date || '', month: E.monthKey(x.date),
      pp: money(pp), status: status, svc_ids: ids(Array.from(a.serviceIds), svcIdOf),
    });
  });
  if (zeroLeft) run.warnings.push('ไม่เก็บแถว Statement ที่ PP(AI) เป็น 0 และไม่มีบริการหรืองานอ้างถึง ' + zeroLeft + ' แถว');

  const AGG = ['cards', 'months', 'funds', 'services', 'refs'].map(function (kind) {
    return { run_id: runId, kind: kind, key: '', value_json: JSON.stringify(summary[kind]) };
  });
  AGG.push({ run_id: runId, kind: 'ruleHealth', key: '', value_json: JSON.stringify(ruleHealth) });
  return { SVC: SVC, STM: STM, EXC: EXC, AGG: AGG };
}

// The CASES changes of this run, from the rows read before the lock: { adds, patches, logs }. Only the columns the
// sync owns are patched, and only on rows where one of them changes: manual_state, assignee, note, updated_at and
// updated_by belong to the staff (set once when the sync adds a case). last_seen_run is written with any change; an
// open case is seen by every run until one closes it, which sets the last run that saw it (the live run before this).
// ktbSkipped (the run's KTB read `skipped`: DMIS not installed, without a DKTP REP, or unreadable): such a run makes no
// ktb-missing job by design, so it leaves the open ktb-missing cases it did not make as they are, unpatched and
// unlogged; every other case type closes as usual. A KTB read that worked (a stale one included) closes them as usual.
function ppSyncCasePlan_(svc, run, cases, rows, lastRunId, ktbSkipped) {
  const now = svc.clock.nowIso();
  const fy = String(run.fy);
  const byKey = Object.create(null);
  rows.forEach(function (c) { if (!(c.case_key in byKey)) byKey[c.case_key] = c; });
  const seen = Object.create(null), patches = Object.create(null);
  const adds = [], logs = [];
  const log = function (c, note) {
    logs.push({ ts: now, case_key: c.case_key, case_id: c.case_id, username: run.by, from_state: '', to_state: '', note: note, source: 'sync' });
  };
  cases.forEach(function (c) {
    seen[c.caseKey] = true;
    const next = { exc_type: c.top.type, fund: c.fund, month: c.month, service_label: c.service, svc_keys: JSON.stringify(c.svcKeys) };
    const prev = byKey[c.caseKey];
    if (!prev) {
      adds.push(Object.assign({ case_key: c.caseKey, case_id: c.caseId, fy: fy, anchor_kind: c.kind }, next, {
        manual_state: 'TODO', assignee: '', note: '', open: 'TRUE', first_seen_run: run.runId, last_seen_run: run.runId,
        updated_at: now, updated_by: run.by,
      }));
      return;
    }
    const p = {};
    Object.keys(next).forEach(function (k) { if (String(prev[k] === undefined ? '' : prev[k]) !== next[k]) p[k] = next[k]; });
    if (prev.open !== 'TRUE') { p.open = 'TRUE'; log(prev, 'เปิดใหม่จากข้อมูลต้นทาง'); }
    if (p.exc_type !== undefined) log(prev, 'ประเภทงาน ' + (prev.exc_type || '-') + ' → ' + next.exc_type);
    if (Object.keys(p).length) {
      p.last_seen_run = run.runId;
      patches[c.caseKey] = p;
    }
  });
  rows.forEach(function (c) {
    if (seen[c.case_key] || String(c.fy) !== fy || c.open !== 'TRUE' || patches[c.case_key]) return;
    if (ktbSkipped && c.exc_type === 'ktb-missing') return;
    patches[c.case_key] = lastRunId ? { open: 'FALSE', last_seen_run: lastRunId } : { open: 'FALSE' };
    log(c, 'ปิดจากข้อมูลต้นทาง');
  });
  return { adds: adds, patches: patches, logs: logs };
}

// Called under the lock: writes a ppSyncCasePlan_. Nothing is written when nothing changed.
function ppSyncApplyCases_(svc, plan) {
  const store = svc.store('pp');
  if (Object.keys(plan.patches).length) store.patchMany('CASES', 'case_key', plan.patches);
  if (plan.adds.length) store.append('CASES', plan.adds);
  if (plan.logs.length) store.append('CASE_LOG', plan.logs);
}

// Before the lock: ids of the active verifications of this FY that become stale ('หมดผล'), i.e. whose Statement row
// was not read this run, or one of whose services is not among the engine's service keys after recompute.
function ppSyncStaleIds_(svc, fy, stmKeys, svcKeys) {
  const out = [];
  svc.store('pp').read('VERIFY').forEach(function (v) {
    if (String(v.fy) !== String(fy) || v.status !== 'active' || out.indexOf(v.verify_id) !== -1) return;
    if (stmKeys.has(v.stm_key) && ppSyncAllocServicesPresent_(v.alloc_json, svcKeys)) return;
    out.push(v.verify_id);
  });
  return out;
}

// Called under the lock: marks those verifications stale. Staff may revoke or replace a verification while the sync
// runs, so VERIFY (a short sheet) is read again here, only when there is one to mark, and a row no longer active is
// left as the staff left it.
function ppSyncMarkStale_(svc, ids) {
  if (!ids.length) return 0;
  const store = svc.store('pp');
  const want = new Set(ids), patches = Object.create(null);
  let n = 0;
  store.read('VERIFY').forEach(function (v) {
    if (!want.has(v.verify_id) || v.status !== 'active' || patches[v.verify_id]) return;
    patches[v.verify_id] = { status: 'stale' };
    n++;
  });
  if (n) store.patchMany('VERIFY', 'verify_id', patches);
  return n;
}

// Every alloc[].svcKey is a service of this run. An alloc that does not parse is judged by its Statement row alone
// (the run already counts it as unreadable).
function ppSyncAllocServicesPresent_(allocJson, svcKeys) {
  const alloc = ppSyncJson_(allocJson);
  if (!Array.isArray(alloc)) return true;
  return alloc.every(function (a) { return !!a && svcKeys.has(String(a.svcKey)); });
}

function ppSyncResult_(svc, run, status, message) {
  const r = { runId: run.runId, status: status, svcRows: run.svcRows, stmRows: run.stmRows, ms: svc.clock.nowMs() - run.t0 };
  if (message) r.message = message;
  return r;
}

// Logs the run in SYNC_LOG (the message first among the warnings) and returns its result.
function ppSyncFinish_(svc, run, status, message) {
  const res = ppSyncResult_(svc, run, status, message);
  const warnings = (message ? [message] : []).concat(run.warnings).slice(0, 50);
  svc.store('pp').append('SYNC_LOG', [{
    run_id: run.runId, fy: run.fy, trigger: run.trigger, by: run.by, started_at: run.startedAt, finished_at: svc.clock.nowIso(),
    status: status, slot: status === 'ok' ? run.slot : '', svc_rows: run.svcRows, stm_rows: run.stmRows,
    tabs_read: run.fysRead, warnings: JSON.stringify(warnings), ms: res.ms,
  }]);
  return res;
}

// pp.sync.run {fy} (pp.import): one manual sync; AUDIT holds the FY, the outcome and the row counts.
function ppSyncRunAction_(params, ctx, svc) {
  const fy = ppSetFy_(params && params.fy);
  let r;
  try {
    r = ppSync_(svc, fy, { trigger: 'manual', username: ctx.user.username });
  } catch (e) {
    const status = e && e.ppSyncBusy ? 'busy' : 'failed';
    try { audit_(svc, ctx, 'pp.sync', 'pp', String(fy), { fy: fy, status: status, svcRows: 0, stmRows: 0 }); } catch (auditError) { /* the sync error matters more */ }
    throw e;
  }
  audit_(svc, ctx, 'pp.sync', 'pp', String(fy), { fy: fy, status: r.status, svcRows: r.svcRows, stmRows: r.stmRows });
  return r;
}

// pp.sync.log {fy} (admin): the FY's last 10 SYNC_LOG rows, newest first.
function ppSyncLogAction_(params, ctx, svc) {
  const fy = ppSetFy_(params && params.fy);
  const rows = svc.store('pp').read('SYNC_LOG').filter(function (r) { return String(r.fy) === String(fy); });
  return { fy: fy, rows: rows.slice(-10).reverse() };
}

// [current FY, previous FY] among the ones that hold imported visits. The previous FY stays until PP_PREV_FY_UNTIL_MMDD of the
// year after it ended (spec 7.3: six months after its end), i.e. of the year the current FY ends in.
function ppNightlyFys_(today, configured) {
  const cur = fyOfYmd_(today), prev = cur - 1;
  const has = function (fy) { return (configured || []).some(function (c) { return Number(c) === fy; }); };
  const out = [];
  if (has(cur)) out.push(cur);
  if (has(prev) && today <= (cur - 543) + '-' + CONFIG.PP_PREV_FY_UNTIL_MMDD) out.push(prev);
  return out;
}

// One FY per trigger run: the first of ppNightlyFys_ not yet synced today. FYs without imported visits are skipped.
// nightly_on is set after a run that started, whatever its outcome, so a failing FY does not hold up the next one.
// A busy run (another sync holds the lease) leaves it unset, so the next trigger hour tries that FY again; so does a
// run that failed for a passing reason, unless another FY waits for that hour.
// Each step is tried again within the run (Sheets now and then fails for a moment at night); the tries of the sync
// share one PP_SYNC_BUDGET_MS, counted from the start of the run.
function ppNightly_(svc) {
  const t0 = svc.clock.nowMs();
  const today = svc.clock.today();
  const settings = ppNightlyTry_(svc, 'settings', function () { return ppSettings_(svc); });
  const configured = ppDataFys_(settings).filter(function (y) { return ppDataOf_(settings, y).visitsN > 0; });
  const due = ppNightlyFys_(today, configured).filter(function (y) { return settings['fy.' + y + '.nightly_on'] !== today; });
  const fy = due[0];
  if (!fy) return null;
  const sync = function () {
    return ppSync_(svc, fy, { trigger: 'nightly', username: 'system', budgetMs: CONFIG.PP_SYNC_BUDGET_MS - (svc.clock.nowMs() - t0) });
  };
  let res = sync();
  if (res.transient && svc.clock.nowMs() - t0 + CONFIG.PP_NIGHTLY_RESYNC_WAIT_MS <= CONFIG.PP_NIGHTLY_RESYNC_UNTIL_MS) {
    svc.clock.sleep(CONFIG.PP_NIGHTLY_RESYNC_WAIT_MS);
    res = sync();
  }
  if (res.status !== 'busy' && !(res.transient && due.length === 1)) {
    ppNightlyTry_(svc, 'nightly_on', function () { ppSetSettings_(svc, { ['fy.' + fy + '.nightly_on']: today }, 'system'); });
  }
  return Object.assign({ fy: fy }, res);
}

// Whether a later try may succeed: an unexpected error (Sheets) or a lock another action held. Any other API error
// (no visits, no prices, no room) stays until someone changes the data.
function ppNightlyTransient_(e) {
  return !isApiError_(e) || e.apiCode === 'CONFLICT';
}

// Runs a small step, again after each of PP_NIGHTLY_WAITS_MS while it fails for a passing reason; the last error is
// thrown on, so Apps Script lists the run as failed. Only the error's name goes to the console, never its message.
function ppNightlyTry_(svc, step, fn) {
  for (let i = 0; ; i++) {
    try {
      return fn();
    } catch (e) {
      if (i >= CONFIG.PP_NIGHTLY_WAITS_MS.length || !ppNightlyTransient_(e)) throw e;
      console.warn('RETRY', 'pp.nightly', step, e && e.name);
      svc.clock.sleep(CONFIG.PP_NIGHTLY_WAITS_MS[i]);
    }
  }
}

// Handler of the daily triggers setup() installs (PP_NIGHTLY_HOURS).
function ppNightlySync() {
  ppNightly_(makeServices_());
}
