// Receivable register reads: ar.meta, ar.cases.list, ar.cases.get. case_key never leaves the backend.

const AR_KINDS = ['MAIN', 'CR', 'PRB', 'EXTRA'];
const AR_FILTER_MAX = 120;
const AR_QUERY_MAX = 100;

// CASES and MAPPING read once, with the settings and today's date.
function arLoadCases_(svc, reg) {
  const store = arStore_(svc, reg);
  return {
    store: store, rule: arRule_(reg), cases: store.read('CASES'), mapIdx: arMappingIndex_(store.read('MAPPING')),
    settings: arRegSettings_(store), today: svc.clock.today(),
  };
}

// The one shape a case leaves the backend in.
function arMaskCase_(c, calc, ctx) {
  const fullId = can_(ctx && ctx.role, 'view.hn');
  const i = String(c.case_key).indexOf(':');
  const base = arBaseOf_(c.case_key);
  const vt = AR_VISIT_RE.test(base) ? base.slice(-4) : '';
  return {
    id: c.case_id, part: i === -1 ? '' : String(c.case_key).slice(i + 1), kind: c.kind,
    service_time: vt === '' ? '' : vt.slice(0, 2) + ':' + vt.slice(2),
    an: fullId ? c.an : maskHn_(c.an), hn: fullId ? c.hn : maskHn_(c.hn),
    name: ctx && ctx.unmasked ? c.name : maskName_(c.name),
    admit_date: c.admit_date, disch_date: c.disch_date, right_name: c.right_name, origin_right: c.origin_right,
    group: calc.group, ar_account: calc.arAccount,
    setup_amount: arRound2_(Number(c.setup_amount) || 0), adj_amount: arRound2_(Number(c.adj_amount) || 0),
    due: calc.due, comp: calc.comp, high: calc.high, low: calc.low, net: calc.net,
    received: calc.received, outstanding: calc.outstanding, accrued: calc.accrued,
    refs: arRefList_(c.refs), received_date: c.received_date, receipt_no: c.receipt_no,
    status: calc.paid ? 'ชำระแล้ว' : 'ค้างชำระ', ageBucket: calc.ageBucket, note: c.note,
  };
}

function arStrParam_(p, k, max) {
  const v = p[k] === undefined ? '' : p[k];
  if (typeof v !== 'string' || v.length > max) throw apiError_('INVALID_INPUT');
  return v;
}

function arParseListFilter_(p) {
  const f = {};
  ['group', 'right', 'kind', 'status', 'rep', 'month', 'ref', 'age', 'q'].forEach(function (k) {
    f[k] = arStrParam_(p, k, AR_FILTER_MAX);
  });
  f.q = f.q.trim();
  if (f.q.length > AR_QUERY_MAX) throw apiError_('INVALID_INPUT');
  if (f.kind !== '' && AR_KINDS.indexOf(f.kind) === -1) throw apiError_('INVALID_INPUT');
  if (['', 'paid', 'unpaid'].indexOf(f.status) === -1) throw apiError_('INVALID_INPUT');
  if (['', 'rep', 'norep'].indexOf(f.rep) === -1) throw apiError_('INVALID_INPUT');
  if (f.month !== '' && !/^\d{4}-\d{2}$/.test(f.month)) throw apiError_('INVALID_INPUT');
  if (f.age !== '' && f.age !== AR_AGE_NONE && AR_AGE_LABELS.indexOf(f.age) === -1) throw apiError_('INVALID_INPUT');
  f.right = arNormRight_(f.right);
  return f;
}

function arCaseMatches_(c, calc, f, ctx) {
  if (f.group !== '' && calc.group !== f.group) return false;
  if (f.right !== '' && arNormRight_(c.right_name) !== f.right) return false;
  if (f.kind !== '' && c.kind !== f.kind) return false;
  if (f.status !== '' && calc.paid !== (f.status === 'paid')) return false;
  if (f.rep !== '' && calc.hasRep !== (f.rep === 'rep')) return false;
  if (f.month !== '' && calc.setupMonth !== f.month) return false;
  if (f.age !== '' && calc.ageBucket !== f.age) return false;
  if (f.ref !== '' && arRefList_(c.refs).indexOf(f.ref) === -1) return false;
  if (f.q === '') return true;
  const partial = can_(ctx && ctx.role, 'view.hn');
  const hit = function (v) { return partial ? String(v).indexOf(f.q) !== -1 : String(v) === f.q; };
  return hit(c.an) || hit(c.hn) || (!!(ctx && ctx.unmasked) && String(c.name).indexOf(f.q) !== -1);
}

function arCaseOrder_(a, b) {
  if (a.c.disch_date !== b.c.disch_date) return a.c.disch_date < b.c.disch_date ? 1 : -1;
  return a.c.case_key < b.c.case_key ? -1 : a.c.case_key > b.c.case_key ? 1 : 0;
}

function arMeta_(params, ctx, svc) {
  const reg = arParseReg_((params || {}).reg);
  const L = arLoadCases_(svc, reg);
  const mapping = L.store.read('MAPPING');
  const groups = [];
  mapping.forEach(function (r) { if (r.group && groups.indexOf(r.group) === -1) groups.push(r.group); });
  let unmapped = 0;
  L.cases.forEach(function (c) { if (!L.mapIdx[arNormRight_(c.right_name)]) unmapped++; });
  return {
    reg: reg, label: AR_REGISTERS[reg].label, payers: AR_PAYERS, settings: L.settings, mapping: mapping,
    groups: groups.sort(), counts: { cases: L.cases.length, unmapped: unmapped },
    source: arSource_(svc, reg),
  };
}

function arCasesList_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const f = arParseListFilter_(p);
  const page = p.page === undefined ? 1 : p.page;
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) throw apiError_('INVALID_INPUT');
  const size = CONFIG.AR_PAGE_SIZE;
  const L = arLoadCases_(svc, reg);
  const hit = [];
  L.cases.forEach(function (c) {
    const calc = arCaseCalc_(c, L.mapIdx, L.today, L.rule);
    if (arCaseMatches_(c, calc, f, ctx)) hit.push({ c: c, calc: calc });
  });
  hit.sort(arCaseOrder_);
  const t = { due: 0, comp: 0, net: 0, received: 0, outstanding: 0 };
  hit.forEach(function (h) { Object.keys(t).forEach(function (k) { t[k] += h.calc[k]; }); });
  Object.keys(t).forEach(function (k) { t[k] = arRound2_(t[k]); });
  const start = (page - 1) * size;
  const rows = hit.slice(start, start + size).map(function (h) { return arMaskCase_(h.c, h.calc, ctx); });
  audit_(svc, ctx, 'view.individual', 'ar', reg, { page: page, hasQuery: f.q !== '' });
  return { rows: rows, total: hit.length, page: page, pageSize: size, totals: t };
}

function arCasesGet_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  if (typeof p.id !== 'string' || !p.id || p.id.length > 32) throw apiError_('INVALID_INPUT');
  const L = arLoadCases_(svc, reg);
  const c = L.cases.filter(function (x) { return x.case_id === p.id; })[0];
  if (!c) throw apiError_('INVALID_INPUT', 'ไม่พบรายการนี้');
  const results = L.store.read('RESULTS').filter(function (r) { return r.case_key === c.case_key; }).map(function (r) {
    return { ref: r.ref, payer: r.payer, comp: arRound2_(Number(r.comp) || 0), void: r.void, created_at: r.created_at };
  });
  const log = L.store.read('LOG').filter(function (r) { return r.case_key === c.case_key; }).reverse().map(function (r) {
    return { ts: r.ts, username: r.username, action: r.action, field: r.field, before: r.before, after: r.after, amount: r.amount, ref: r.ref, reason: r.reason };
  });
  audit_(svc, ctx, 'view.individual', 'ar', c.case_id, {});
  return { case: arMaskCase_(c, arCaseCalc_(c, L.mapIdx, L.today, L.rule), ctx), results: results, log: log };
}
