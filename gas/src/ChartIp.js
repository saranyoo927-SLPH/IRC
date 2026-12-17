// IP Dashboard (CHART) service session: one login as a service user, token cached, one re-login on expiry.

function chartToken_(svc) {
  const cached = svc.cache.get('chart:tok');
  if (cached) return cached;
  const username = svc.props.get('CHART_SVC_USER');
  const pin = svc.props.get('CHART_SVC_PIN');
  if (!username || !pin) throw apiError_('UPSTREAM_FAILED', 'ยังไม่ได้ตั้งผู้ใช้บริการของ IP Dashboard');
  const res = postUpstream_(svc, 'CHART', { action: 'login', username: username, pin: pin });
  if (res && res.error) throw apiError_('UPSTREAM_FAILED', 'ระบบต้นทางปฏิเสธการเข้าถึง');
  if (res.status !== 'ok' || !res.token) throw apiError_('UPSTREAM_FAILED', 'ผู้ใช้บริการของ IP Dashboard เข้าสู่ระบบไม่ได้');
  svc.cache.put('chart:tok', String(res.token), 3000);
  return String(res.token);
}

function chartPost_(svc, body) {
  let res = postUpstream_(svc, 'CHART', Object.assign({}, body, { token: chartToken_(svc) }));
  if (res.status === 'unauthorized') {
    svc.cache.remove('chart:tok');
    res = postUpstream_(svc, 'CHART', Object.assign({}, body, { token: chartToken_(svc) }));
  }
  if (res.status !== 'ok') throw apiError_('UPSTREAM_FAILED');
  return res;
}

// CHART actions: IP Dashboard summary (public stats GET), masked patient list and overdue report (service-user POST).

const CHART_PAGE_SIZE = 100;
const CHART_PATIENTS_KEY = 'up:CHART:patients';
const CHART_STATUS_FILTERS = ['all', 'overdue', 'sent', 'waiting'];

function chartNum_(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function chartBool_(v) {
  return v === true || (typeof v === 'string' && v.trim().toLowerCase() === 'true');
}

function chartStat_(s) {
  const src = s && typeof s === 'object' ? s : {};
  const dist = {};
  const raw = src.lateDaysDist && typeof src.lateDaysDist === 'object' ? src.lateDaysDist : {};
  Object.keys(raw).forEach(function (k) { dist[k] = chartNum_(raw[k]); });
  return {
    patients: chartNum_(src.patients !== undefined && src.patients !== null ? src.patients : src.total),
    due: chartNum_(src.due), notDue: chartNum_(src.notDue), insSent: chartNum_(src.insSent),
    dueNotSent: chartNum_(src.dueNotSent), onTime: chartNum_(src.onTime), late: chartNum_(src.late),
    lateDaysDist: dist,
  };
}

// Legacy stats GET; an {status:'error'} body is a failed upstream, never an empty year.
function chartLoadStats_(svc) {
  const up = fetchUpstream_(svc, 'CHART');
  const body = up.body;
  if (!body || body.status === 'error' || Array.isArray(body)) {
    clearUpstreamCache_(svc, 'CHART'); // fetchUpstream_ cached it; do not keep serving a failure after the source recovers
    throw apiError_('UPSTREAM_FAILED');
  }
  return { body: body, fetchedAt: up.fetchedAt };
}

function chartSummary_(params, ctx, svc) {
  const fy = tlmParseFy_(params && params.fy);
  const loaded = chartLoadStats_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  const b = loaded.body;
  const monthFY = b.monthFY && typeof b.monthFY === 'object' ? b.monthFY : {};
  const details = b.monthlyDetails && typeof b.monthlyDetails === 'object' ? b.monthlyDetails : {};
  const months = (Array.isArray(b.months) ? b.months : []).map(String).filter(function (m) {
    return fy === 'all' || String(monthFY[m]) === String(fy);
  });
  const monthly = {};
  months.forEach(function (m) {
    if (Object.prototype.hasOwnProperty.call(details, m)) monthly[m] = chartStat_(details[m]);
  });
  const byFy = b.overallByFY && typeof b.overallByFY === 'object' ? b.overallByFY : {};
  const src = fy === 'all' ? b.overall : (Object.prototype.hasOwnProperty.call(byFy, String(fy)) ? byFy[String(fy)] : null);
  return { fy: fy, months: months, overall: src && typeof src === 'object' ? chartStat_(src) : null, monthly: monthly };
}

// Dates leave as dd/mm/yyyy in the Buddhist era; a value that is not a date passes through unchanged.
function chartDate_(v) {
  const raw = v === null || v === undefined ? '' : String(v).trim();
  const p = parseDateLoose_(raw);
  return p ? pad2_(p.d) + '/' + pad2_(p.m) + '/' + (p.y + 543) : raw;
}

function chartTrimRow_(r) {
  const s = function (v) { return v === null || v === undefined ? '' : String(v); };
  return {
    an: s(r.an), hn: s(r.hn), name: s(r.name), cid: s(r.cid),
    admitDate: chartDate_(r.admitDate), dcDate: chartDate_(r.dcDate), dueDate: chartDate_(r.dueDate), status: s(r.status),
    isSent: chartBool_(r.isSent), isOverdue: chartBool_(r.isOverdue), lateDays: chartNum_(r.lateDays),
    month: s(r.month), fy: chartNum_(r.fy),
  };
}

// Raw patient rows trimmed to 13 fields, cached for the upstream TTL. Callers must mask before replying.
function chartPatientsRaw_(svc) {
  const hit = cacheGetJson_(svc, CHART_PATIENTS_KEY);
  if (hit && Array.isArray(hit.rows) && hit.fetchedAt) return hit;
  const res = chartPost_(svc, { action: 'patients' });
  if (!Array.isArray(res.rawData)) throw apiError_('UPSTREAM_FAILED');
  const out = {
    rows: res.rawData.filter(function (r) { return r && typeof r === 'object'; }).map(chartTrimRow_),
    fetchedAt: svc.clock.nowIso(),
  };
  try { cachePutJson_(svc, CHART_PATIENTS_KEY, out, CONFIG.UPSTREAM_TTL_SEC); } catch (e) { /* caching is best effort */ }
  return out;
}

function chartParseMonth_(v) {
  const m = v === undefined ? 'all' : v;
  if (typeof m !== 'string' || m === '' || m.length > 60) throw apiError_('INVALID_INPUT');
  return m;
}

// A month is 'all' or a value present in the data; anything else is "unknown" so caller text never reaches AUDIT.
function chartKnownMonth_(rows, month) {
  if (month === 'all') return 'all';
  return rows.some(function (r) { return r.month === month; }) ? month : 'unknown';
}

function chartState_(r) {
  return r.isSent ? 'sent' : r.isOverdue ? 'overdue' : 'waiting';
}

function chartStatusText_(r) {
  if (r.isSent) return 'ชาร์ทส่งแล้ว';
  if (r.isOverdue) return 'ค้างส่ง';
  return cleanVal_(r.status) !== '-' ? cleanVal_(r.status) : 'รอส่ง';
}

function chartInScope_(r, fy, month) {
  return (fy === 'all' || r.fy === fy) && (month === 'all' || r.month === month);
}

// Search is HN/AN only (never name or CID). Both are shown in full on these pages, so both match by substring.
function chartMatchRow_(r, needle) {
  return String(r.an).toLowerCase().indexOf(needle) !== -1 || String(r.hn).toLowerCase().indexOf(needle) !== -1;
}

function chartPatients_(params, ctx, svc) {
  const p = params || {};
  const fy = tlmParseFy_(p.fy);
  const month = chartParseMonth_(p.month);
  const status = p.status === undefined ? 'all' : p.status;
  if (CHART_STATUS_FILTERS.indexOf(status) === -1) throw apiError_('INVALID_INPUT');
  const q = p.q === undefined ? '' : p.q;
  if (typeof q !== 'string' || q.length > 40) throw apiError_('INVALID_INPUT');
  const page = p.page === undefined ? 1 : p.page;
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) throw apiError_('INVALID_INPUT');

  const loaded = chartPatientsRaw_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  const needle = q.trim().toLowerCase();
  const knownMonth = chartKnownMonth_(loaded.rows, month);
  const rows = knownMonth === 'unknown' ? [] : loaded.rows.filter(function (r) {
    if (!chartInScope_(r, fy, month)) return false;
    if (status === 'overdue' && !r.isOverdue) return false;
    if (status === 'sent' && !r.isSent) return false;
    if (status === 'waiting' && (r.isOverdue || r.isSent)) return false;
    return !needle || chartMatchRow_(r, needle);
  });
  const start = (page - 1) * CHART_PAGE_SIZE;
  // HN and AN are shown in full to every role that may open this page; only name and CID are masked.
  const out = rows.slice(start, start + CHART_PAGE_SIZE).map(function (r) {
    return maskPerson_({
      an: r.an, hn: r.hn, name: r.name, cid: r.cid, admitDate: r.admitDate, dcDate: r.dcDate, dueDate: r.dueDate,
      statusText: chartStatusText_(r), state: chartState_(r), lateDays: r.lateDays,
    }, { name: 'name', cid: 'cid' }, ctx);
  });
  audit_(svc, ctx, 'view.individual', 'chart', '-', { fy: fy, month: knownMonth, status: status, page: page, hasQuery: q !== '', unmasked: !!ctx.unmasked });
  return { rows: out, total: rows.length, page: page, pageSize: CHART_PAGE_SIZE };
}

function chartOverdue_(params, ctx, svc) {
  const p = params || {};
  const fy = tlmParseFy_(p.fy);
  const month = chartParseMonth_(p.month);
  const loaded = chartPatientsRaw_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  const knownMonth = chartKnownMonth_(loaded.rows, month);
  const rows = knownMonth === 'unknown' ? [] : loaded.rows.filter(function (r) { return r.isOverdue && chartInScope_(r, fy, month); });
  rows.sort(function (a, b) { return b.lateDays - a.lateDays; });
  // The report is pasted into an external LINE group: name and CID are masked even during an active unmask.
  // HN and AN are in full so the ward can find the chart.
  const maskCtx = Object.assign({}, ctx, { unmasked: false });
  const out = rows.map(function (r) {
    return maskPerson_({
      hn: r.hn, an: r.an, name: r.name, cid: r.cid, admitDate: r.admitDate, dcDate: r.dcDate, dueDate: r.dueDate, lateDays: r.lateDays,
    }, { name: 'name', cid: 'cid' }, maskCtx);
  });
  audit_(svc, ctx, 'view.individual', 'chart', '-', { fy: fy, month: knownMonth, report: 'line' });
  return { rows: out };
}

// Lets api errors propagate; the home summary catches them per card.
function chartHomeCard_(svc, fy) {
  const b = chartLoadStats_(svc).body;
  const byFy = b.overallByFY && typeof b.overallByFY === 'object' ? b.overallByFY : {};
  const src = fy === 'all' ? b.overall : (Object.prototype.hasOwnProperty.call(byFy, String(fy)) ? byFy[String(fy)] : null);
  if (!src || typeof src !== 'object') return { state: 'nodata' };
  const s = chartStat_(src);
  if (s.patients === 0) return { state: 'nodata' };
  const sentTotal = s.onTime + s.late;
  return {
    state: 'ok',
    badge: sentTotal > 0 ? { label: 'ส่งทันเวลา', value: (s.onTime / sentTotal) * 100, unit: '%' } : null,
    metrics: [
      { label: 'ค้างส่ง', value: s.dueNotSent, unit: 'ราย' },
      { label: 'ส่งช้า', value: s.late, unit: 'ราย' },
    ],
  };
}
