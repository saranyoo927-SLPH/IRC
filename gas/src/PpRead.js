// PP Claim read side: the live result slot (cached), the dashboard, the per-person service list and the home card.
// Result sheets are written by PpSync.js; rows here are display strings or numbers, so every amount goes through Number().
// Per-person fields (name, cid, hn) leave only through maskPerson_; the dashboard never carries them.

const PP_MATCHED_STATUSES = ['paid', 'partial', 'rep-confirmed', 'evidence-only'];
// Every status an SVC row can hold: the engine's match statuses, the two of an item outside the criteria, and those of
// the Krungthai route.
const PP_SVC_STATUSES = ['paid', 'partial', 'rep-confirmed', 'evidence-only', 'ambiguous', 'unpaid', 'ineligible', 'paid-ineligible', 'ktb-paid', 'ktb-denied', 'ktb-sso', 'ktb-waiting', 'ktb-missing'];
// Statuses of an item outside the criteria: no entitlement, so it leaves the expected amount and the match rate.
const PP_NOT_COUNTED_STATUSES = ['ineligible', 'paid-ineligible'];
const PP_READ_TTL_SEC = 600;
const PP_NO_MONTH = 'ไม่ทราบเดือน';

// The run id of the last slot flip of any FY (the PP_VER script property), so a cache key changes after any sync.
// A property read never opens IRC-PP, so the home page works while that file is unavailable; '0' when unset or unreadable.
function ppVersion_(svc) {
  try {
    return svc.props.get('PP_VER') || '0';
  } catch (e) {
    return '0';
  }
}

// Rows as the cache keeps them, { c: [column], r: [[value]] }: the column names once instead of on every row, so a
// result sheet with many rows (SVC also lists the items outside the criteria and the Krungthai route) still fits.
function ppPackRows_(rows) {
  const cols = [], seen = {};
  rows.forEach(function (r) {
    Object.keys(r).forEach(function (k) { if (!seen[k]) { seen[k] = true; cols.push(k); } });
  });
  return { c: cols, r: rows.map(function (r) { return cols.map(function (k) { return r[k] === undefined ? null : r[k]; }); }) };
}

function ppUnpackRows_(p) {
  return p.r.map(function (v) {
    const o = {};
    p.c.forEach(function (k, i) { if (v[i] !== null && v[i] !== undefined) o[k] = v[i]; });
    return o;
  });
}

// Rows of one result sheet kind ('SVC' | 'STM' | 'EXC' | 'AGG') of the live slot of a FY, cached under the run id.
// The script cache is shared with every module: a sheet whose packed JSON (ppPackRows_) is over
// CONFIG.PP_CACHE_MAX_CHARS is read from the sheet on each request instead, and a put that fails only costs the next
// request a read.
function ppReadSlot_(svc, fy, kind) {
  const active = ppActiveSlot_(svc, fy);
  if (!active) return [];
  const key = 'pp:' + kind + ':' + fy + ':' + active.runId;
  const hit = cacheGetJson_(svc, key);
  if (hit && Array.isArray(hit.c) && Array.isArray(hit.r)) return ppUnpackRows_(hit);
  const rows = svc.store('pp:raw').read(kind + '_' + fy + '_' + active.slot);
  try {
    const packed = ppPackRows_(rows);
    if (JSON.stringify(packed).length <= CONFIG.PP_CACHE_MAX_CHARS) cachePutJson_(svc, key, packed, PP_READ_TTL_SEC);
  } catch (e) { /* caching is best effort */ }
  return rows;
}

function ppNum_(v) {
  const n = Number(v);
  return v === '' || v === null || v === undefined || !isFinite(n) ? 0 : n;
}

function ppRound2_(n) {
  return Math.round(n * 100) / 100;
}

// The AGG row of a kind parsed, or `fallback`.
function ppAggOf_(agg, kind, fallback) {
  const row = agg.filter(function (r) { return r.kind === kind; })[0];
  if (!row) return fallback;
  try { return JSON.parse(row.value_json); } catch (e) { return fallback; }
}

// Same rule as the engine's normHN (digits, left-padded to 9); rows hold HNs already normalised that way.
function ppNormHn_(v) {
  const d = String(v === null || v === undefined ? '' : v).replace(/\D/g, '');
  return d ? ('000000000' + d).slice(-Math.max(9, d.length)) : '';
}

function ppParseMonth_(v) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || !(/^\d{4}-\d{2}$/.test(v) || v === PP_NO_MONTH)) throw apiError_('INVALID_INPUT', 'เดือนไม่ถูกต้อง');
  return v;
}

function ppParseText_(v, max) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > max) throw apiError_('INVALID_INPUT');
  return v;
}

// { status, finished_at } of the FY's latest SYNC_LOG row that is not 'busy' (a refused run is not a run).
function ppLastRun_(svc, fy) {
  const rows = svc.store('pp').read('SYNC_LOG').filter(function (r) { return String(r.fy) === String(fy) && r.status !== 'busy'; });
  const last = rows[rows.length - 1];
  return last ? { status: last.status, finished_at: last.finished_at } : { status: '', finished_at: '' };
}

// Trigger ('nightly' | 'manual') of the run that produced the live data; '' when its log row is gone.
function ppSyncedBy_(svc, runId) {
  if (!runId) return '';
  const row = svc.store('pp').read('SYNC_LOG').filter(function (r) { return r.run_id === runId; })[0];
  return row ? String(row.trigger || '') : '';
}

// Dashboard numbers of one month from the slot's rows. Same fields as the FY summary; fund alerts exist only per FY.
// The expected amount, the match rate and the funds count only the rows the engine judged (route 'stm'; a slot written
// before routes existed has none) that are within the criteria; the services count the engine's rows and, like the
// FY summary, every row outside the criteria as `ineligible`, and a service's rate is over its engine rows within
// the criteria. A service's PPFS price is the one the FY summary gives
// its label (fyServices = AGG services; null when absent). Rows of route 'ktb' with a KTB status count in the funds'
// and services' `ktb`, as ppSyncAddKtb_ counts them for the FY (a service with no engine row counts its KTB rows and
// shows their most common status), and make the month's own ktb block (ppMonthKtb_).
function ppMonthDashboard_(svcRows, stmRows, excRows, fyServices) {
  const engine = svcRows.filter(function (r) { return (r.route || 'stm') === 'stm'; });
  const counted = engine.filter(function (r) { return PP_NOT_COUNTED_STATUSES.indexOf(r.status) === -1; });
  const matched = counted.filter(function (r) { return PP_MATCHED_STATUSES.indexOf(r.status) !== -1; }).length;
  const viaKtb = function (r) { return r.route === 'ktb' && !!PP_KTB_STATUS_TEXT_[r.status]; };
  const cards = {
    expected: ppRound2_(counted.reduce(function (a, r) { return a + (r.expected === '' ? 0 : ppNum_(r.expected)); }, 0)),
    paid: ppRound2_(stmRows.reduce(function (a, r) { return a + ppNum_(r.pp); }, 0)),
    atRisk: ppRound2_(excRows.reduce(function (a, r) { return a + ppNum_(r.risk); }, 0)),
    matchRate: counted.length ? matched / counted.length * 100 : 0,
    critical: excRows.filter(function (r) { return r.level === 'critical'; }).length,
  };

  const funds = new Map();
  const fundOf = function (r) {
    const key = r.fund || 'ไม่ระบุ';
    if (!funds.has(key)) funds.set(key, { fund: key, count: 0, people: new Set(), registered: 0, expected: 0, expectedN: 0, paid: 0, ktb: 0 });
    return funds.get(key);
  };
  counted.forEach(function (r) {
    if (r.status === 'evidence-only') return;
    const o = fundOf(r);
    o.count++;
    if (r.cid || r.hn) o.people.add(r.cid || r.hn);
    const exp = r.expected === '' ? null : ppNum_(r.expected);
    if (exp !== null && exp > 0) { o.registered += exp; o.expected += exp; o.expectedN++; }
    o.paid += ppNum_(r.paid);
  });
  svcRows.forEach(function (r) { if (viaKtb(r)) fundOf(r).ktb++; });
  const fundOut = [];
  funds.forEach(function (o) {
    fundOut.push({
      fund: o.fund, count: o.count, people: o.people.size, registered: ppRound2_(o.registered), expected: ppRound2_(o.expected),
      paid: ppRound2_(o.paid), outstanding: o.expectedN ? ppRound2_(Math.max(0, o.expected - o.paid)) : 0,
      recovery: o.expectedN && o.expected > 0 ? o.paid / o.expected * 100 : null, alert: null, ktb: o.ktb,
    });
  });

  const services = new Map();
  const tally = function (m, s) { m.set(s || '', (m.get(s || '') || 0) + 1); };
  const topOf = function (m) {
    let top = '', n = 0;
    m.forEach(function (v, s) { if (v > n) { n = v; top = s; } });
    return top;
  };
  svcRows.forEach(function (r) {
    const key = r.service || 'ไม่ระบุรายการ';
    if (!services.has(key)) services.set(key, { service: key, count: 0, counted: 0, matched: 0, expected: 0, paid: 0, paidIneligible: 0, ineligible: 0, ktb: 0, status: new Map(), ktbStatus: new Map() });
    const o = services.get(key);
    const notCounted = PP_NOT_COUNTED_STATUSES.indexOf(r.status) !== -1;
    if (notCounted) o.ineligible++;
    if (viaKtb(r)) { o.ktb++; tally(o.ktbStatus, r.status); }
    if ((r.route || 'stm') !== 'stm') return;
    o.count++;
    if (!notCounted) o.counted++;
    if (PP_MATCHED_STATUSES.indexOf(r.status) !== -1) o.matched++;
    if (r.expected !== '') o.expected += ppNum_(r.expected);
    // paid for an item outside the criteria: shown apart, as the FY's services AGG does (ppSummarize_)
    if (r.status === 'paid-ineligible') o.paidIneligible += ppNum_(r.paid); else o.paid += ppNum_(r.paid);
    tally(o.status, r.status);
  });
  const priceOf = new Map();
  (fyServices || []).forEach(function (s) { if (s && s.service !== undefined) priceOf.set(s.service, s.price === undefined ? null : s.price); });
  const serviceOut = [];
  services.forEach(function (o) {
    serviceOut.push({
      service: o.service, rate: o.counted ? o.matched / o.counted * 100 : 0, count: o.count || o.ktb, expected: ppRound2_(o.expected), paid: ppRound2_(o.paid),
      topStatus: o.count ? topOf(o.status) : o.ktb ? topOf(o.ktbStatus) : 'ineligible', price: priceOf.has(o.service) ? priceOf.get(o.service) : null,
      ineligible: o.ineligible, ktb: o.ktb, paidIneligible: ppRound2_(o.paidIneligible),
    });
  });
  return { cards: cards, funds: fundOut, services: serviceOut, ktb: ppMonthKtb_(svcRows) };
}

// The registry key of a KTB-only item (a Krungthai group with no visit item): 'C<ID>|<date>||KTB|<code>' (the key
// ppBuildRegistry_ gives src 'KTB' items; a visit item's key always has its time in the third place).
const PP_KTB_ONLY_KEY_RE_ = /^C\d{13}\|\d{4}-\d{2}-\d{2}\|\|KTB\|/;

// The "through KTB" counts of one month from its route 'ktb' rows, in the shape ppKtbAgg_ gives the FY: the waiting
// and missing amounts are the rows' PPFS money (expected). A KTB-only row counts as missed by HOSxP when the month
// holds a registry row, else as a month without a registry (the FY's registryMonths, seen from one month).
function ppMonthKtb_(svcRows) {
  const a = ppKtbBlank_();
  const ktbOnly = function (r) { return r.route === 'ktb' && PP_KTB_ONLY_KEY_RE_.test(String(r.svc_key || '')); };
  const registry = svcRows.some(function (r) { return !ktbOnly(r); });
  svcRows.forEach(function (r) {
    if (r.route !== 'ktb') return;
    ppKtbCount_(a, r.status, ppNum_(r.paid), r.expected === '' ? 0 : ppNum_(r.expected), ktbOnly(r), registry);
  });
  return ppKtbRoundAgg_(a);
}

// Why an FY without a live slot shows nothing: 'not-synced' when it holds imported visits, else 'no-data'.
function ppEmptyOf_(settings, fy) {
  return ppDataOf_(settings, fy).visitsN > 0 ? 'not-synced' : 'no-data';
}

// The other FYs an empty page can send the user to: those of the year filter (fyOptions_) holding imported visits,
// newest first.
function ppOtherDataFys_(svc, settings, fy) {
  const offered = fyOptions_(fyOfYmd_(svc.clock.today()));
  return ppDataFys_(settings).filter(function (y) {
    return y !== fy && offered.indexOf(y) !== -1 && ppDataOf_(settings, y).visitsN > 0;
  }).sort(function (a, b) { return b - a; });
}

// The data-time line every list page shows: when the active slot was synced and by whom, the page size, and
// why there is nothing to show when no slot is active (decided as in ppDashboard_), with the FYs that do hold data.
function ppListMeta_(svc, fy) {
  const settings = ppSettings_(svc);
  const active = ppActiveOf_(settings, fy);
  if (!active) return { pageSize: CONFIG.PP_PAGE_SIZE, empty: ppEmptyOf_(settings, fy), dataFys: ppOtherDataFys_(svc, settings, fy) };
  return { syncedAt: active.syncedAt, syncedBy: ppSyncedBy_(svc, active.runId), pageSize: CONFIG.PP_PAGE_SIZE };
}

// pp.dashboard {fy, month?} (view.summary): totals only. A month recomputes cards, funds, services and the ktb counts
// from that month's rows (the ktb read facts stay the run's). A live slot of an FY whose imported visits are gone still
// shows, flagged staleSource. missingMonths: the FY's months so far without imported visits (ppDataMissingMonths_).
// ktb: the "through KTB" AGG (zeros for a slot written before it existed); warnings: the KTB warning of the run that
// wrote the live slot. stmN: the Statement rows the FY holds now (0: PP(AI) cannot be paid). An FY with no live slot
// says why (empty) and which other FYs hold data (dataFys, ppOtherDataFys_).
function ppDashboard_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  const month = ppParseMonth_(p.month);
  const settings = ppSettings_(svc);
  const active = ppActiveOf_(settings, fy);
  if (!active) return { fy: fy, empty: ppEmptyOf_(settings, fy), dataFys: ppOtherDataFys_(svc, settings, fy) };
  const data = ppDataOf_(settings, fy);
  const agg = ppReadSlot_(svc, fy, 'AGG');
  const out = {
    fy: fy, syncedAt: active.syncedAt, syncedBy: ppSyncedBy_(svc, active.runId), lastRun: ppLastRun_(svc, fy),
    cards: ppAggOf_(agg, 'cards', {}), months: ppAggOf_(agg, 'months', []),
    funds: ppAggOf_(agg, 'funds', []), services: ppAggOf_(agg, 'services', []),
    criteria: ppAggOf_(agg, 'criteria', { total: 0, byReason: [], unknown: [] }),
    missingMonths: ppDataMissingMonths_(data, fy, svc.clock.today()),
    ktb: ppAggOf_(agg, 'ktb', null) || ppKtbAgg_([], fy, null, null),
    stmN: data.stmN,
  };
  out.warnings = out.ktb.warning ? [out.ktb.warning] : [];
  if (!data.visitsN) out.staleSource = true;
  if (month) {
    const inMonth = function (r) { return r.month === month; };
    const part = ppMonthDashboard_(ppReadSlot_(svc, fy, 'SVC').filter(inMonth), ppReadSlot_(svc, fy, 'STM').filter(inMonth), ppReadSlot_(svc, fy, 'EXC').filter(inMonth), out.services);
    out.cards = part.cards;
    out.funds = part.funds;
    out.services = part.services;
    out.ktb = Object.assign({}, out.ktb, part.ktb);
  }
  return out;
}

const PP_PERSON_FIELDS = { name: 'name', cid: 'cid', hn: 'hn' };

// One SVC row as the browser gets it: numbers as numbers, the person fields masked.
function ppServiceOut_(r, ctx) {
  return maskPerson_({
    id: r.svc_id, case_id: r.case_id, date: r.date, month: r.month, fund: r.fund, service: r.service,
    hn: r.hn, cid: r.cid, name: r.name, rep: r.rep, seq: r.seq, refSource: r.ref_source,
    expected: r.expected === '' ? null : ppNum_(r.expected), paid: ppNum_(r.paid), status: r.status,
    reason: r.reason || '', route: r.route || 'stm',
  }, PP_PERSON_FIELDS, ctx);
}

// pp.services.list {fy, fund?, month?, status? (one of PP_SVC_STATUSES), q?, page} (view.individual). q keeps its digits: up to 9 are an HN
// (compared after normHN), exactly 13 an ID number; any other length matches nothing.
function ppServicesList_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  const fund = ppParseText_(p.fund, 200), month = ppParseMonth_(p.month), status = ppParseText_(p.status, 40);
  if (status && PP_SVC_STATUSES.indexOf(status) === -1) throw apiError_('INVALID_INPUT');
  const q = ppParseText_(p.q, 100);
  const page = p.page === undefined ? 1 : p.page;
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) throw apiError_('INVALID_INPUT');
  const size = CONFIG.PP_PAGE_SIZE;

  const all = ppReadSlot_(svc, fy, 'SVC');
  const funds = {}, months = {};
  all.forEach(function (r) { funds[r.fund] = true; months[r.month] = true; });

  const digits = q.replace(/\D/g, '');
  let match = function () { return true; };
  if (q !== '') {
    if (digits.length >= 1 && digits.length <= 9) {
      const hn = ppNormHn_(digits);
      match = function (r) { return ppNormHn_(r.hn) === hn; };
    } else if (digits.length === 13) {
      match = function (r) { return String(r.cid) === digits; };
    } else {
      match = function () { return false; };
    }
  }
  const rows = all.filter(function (r) {
    return (!fund || r.fund === fund) && (!month || r.month === month) && (!status || r.status === status) && match(r);
  }).sort(function (a, b) {
    return a.date < b.date ? 1 : a.date > b.date ? -1 : a.svc_id < b.svc_id ? -1 : a.svc_id > b.svc_id ? 1 : 0;
  });
  const start = (page - 1) * size;
  audit_(svc, ctx, 'view.individual', 'pp.services', String(fy), { page: page, hasQuery: q !== '' });
  return Object.assign({
    rows: rows.slice(start, start + size).map(function (r) { return ppServiceOut_(r, ctx); }),
    total: rows.length, page: page, pages: Math.max(1, Math.ceil(rows.length / size)),
    funds: Object.keys(funds).sort(), months: Object.keys(months).sort(),
  }, ppListMeta_(svc, fy));
}

// pp.services.get {fy, id} (view.individual): one service with the Statement rows that paid it.
// A statement's `amount` is what the service received when exactly one statement paid it, else null: the result
// sheets do not keep the split between services of one statement.
function ppServicesGet_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  if (typeof p.id !== 'string' || !p.id || p.id.length > 64) throw apiError_('INVALID_INPUT');
  const row = ppReadSlot_(svc, fy, 'SVC').filter(function (r) { return r.svc_id === p.id; })[0];
  if (!row) throw apiError_('INVALID_INPUT', 'ไม่พบรายการนี้');
  const want = String(row.stm_ids || '').split(',').filter(function (x) { return x; });
  const byId = {};
  ppReadSlot_(svc, fy, 'STM').forEach(function (r) { byId[r.stm_id] = r; });
  const statements = want.filter(function (id) { return byId[id]; }).map(function (id) {
    const s = byId[id];
    return { rep: s.rep, date: s.date, pp: ppNum_(s.pp), amount: want.length === 1 ? ppNum_(row.paid) : null };
  });
  audit_(svc, ctx, 'view.individual', 'pp.services', String(fy), { get: true });
  const out = ppServiceOut_(row, ctx);
  out.statements = statements;
  out.rule = row.rule;
  out.refSource = row.ref_source;
  return out;
}

// Home card: PP(AI) received against the year's expected entitlement. 'nodata' before the FY's first sync.
function ppHomeCard_(svc, fy) {
  if (typeof fy !== 'number' || !ppActiveSlot_(svc, fy)) return { state: 'nodata' };
  const cards = ppAggOf_(ppReadSlot_(svc, fy, 'AGG'), 'cards', null);
  if (!cards) return { state: 'nodata' };
  const expected = ppNum_(cards.expected), paid = ppNum_(cards.paid);
  const pct = expected > 0 ? Math.round(paid / expected * 1000) / 10 : 0;
  return {
    state: 'ok', badge: { label: 'ได้รับ', value: pct, unit: '%' },
    metrics: [{ label: 'PP(AI) ที่ได้รับ', value: paid, unit: 'บาท' }, { label: 'Revenue at Risk', value: ppNum_(cards.atRisk), unit: 'บาท' }],
  };
}
