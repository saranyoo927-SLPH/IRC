// Seamless For DMIS — read actions (fund cards, dashboard, compare, REP list, items, item names, search, codes) and the home card.
// Everything reads REPS through dmisActiveReps_: a REP still 'importing' counts nowhere.

const DMIS_FY_MONTHS = ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'];
const DMIS_SEARCH_MAX = 20;
const DMIS_REP_SUM_FIELDS = ['normal_claim_n', 'normal_claim', 'normal_pay_n', 'normal_pay', 'normal_deny_n', 'normal_deny'];
const DMIS_REP_APPEAL_FIELDS = ['appeal_orig_claim_n', 'appeal_orig_claim', 'appeal_orig_pay_n', 'appeal_orig_pay',
  'appeal_new_claim_n', 'appeal_new_claim', 'appeal_new_pay_n', 'appeal_new_pay', 'appeal_add_n', 'appeal_add',
  'appeal_recall_n', 'appeal_recall'];

function dmisParseFy_(v) {
  let n = null;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && /^\d{1,6}$/.test(v)) n = Number(v);
  if (n === null || !Number.isInteger(n) || n < 2500 || n > 2700) throw apiError_('INVALID_INPUT');
  return n;
}

function dmisParseFund_(v, opts) {
  const allowOverview = !opts || opts.allowOverview !== false;
  if (typeof v === 'string' && v === 'OVERVIEW' && allowOverview) return v;
  if (typeof v === 'string' && /^[A-Z]{2,8}$/.test(v) && v !== 'OVERVIEW') return v;
  throw apiError_('INVALID_INPUT');
}

// The single place REPS is filtered by state.
function dmisActiveReps_(svc) {
  return svc.store('dmis').read('REPS').filter(function (r) { return r.state === 'active'; });
}

function dmisNumOf_(r, fields) {
  const out = {};
  fields.forEach(function (k) { out[k] = Number(r[k]) || 0; });
  return out;
}

function dmisRepsOf_(reps, fy, fund) {
  return reps.filter(function (r) {
    return Number(r.fy) === fy && (fund === 'OVERVIEW' || r.fund === fund);
  });
}

// { claim, pay, deny, pct } of the normal columns of the given REPS rows.
function dmisSumReps_(reps) {
  let claim = 0;
  let pay = 0;
  let deny = 0;
  reps.forEach(function (r) {
    claim += Number(r.normal_claim) || 0;
    pay += Number(r.normal_pay) || 0;
    deny += Number(r.normal_deny) || 0;
  });
  return { claim: dmisRound2_(claim), pay: dmisRound2_(pay), deny: dmisRound2_(deny), pct: dmisPct_(pay, claim) };
}

// FY (Buddhist era) of a CASES date, or null when the date is empty.
function dmisFyOfDate_(ymd) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(ymd || '')) ? fyOfYmd_(ymd) : null;
}

// Open cases (all fiscal years) and recovered money (PAID cases paid in fy) of a fund ('OVERVIEW' = all).
function dmisCaseTotals_(cases, fy, fund) {
  let openCount = 0;
  let openAmount = 0;
  let recovered = 0;
  cases.forEach(function (c) {
    if (fund !== 'OVERVIEW' && c.fund !== fund) return;
    if (DMIS_OPEN_STATES.indexOf(c.state) !== -1) { openCount++; openAmount += Number(c.claim_amount) || 0; }
    if (c.state === 'PAID' && dmisFyOfDate_(c.paid_rep_date) === fy) recovered += Number(c.recovered_amount) || 0;
  });
  return { openCount: openCount, openAmount: dmisRound2_(openAmount), recovered: dmisRound2_(recovered) };
}

function dmisFundRows_(store) {
  return store.read('FUNDS').filter(function (r) { return r.active === 'Y'; }).sort(function (a, b) {
    const sa = Number(a.sort) || 0;
    const sb = Number(b.sort) || 0;
    if (sa !== sb) return sa - sb;
    return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
  });
}

// code -> description of DENY_CODES (first non-empty one wins).
function dmisCodeDescriptions_(codeRows) {
  const map = Object.create(null);
  codeRows.forEach(function (r) { if (r.description && !map[r.code]) map[r.code] = r.description; });
  return map;
}

// Serves a cacheable read: key on the data version, action and the parameters it uses. Sets ctx.cachedAt on a hit.
function dmisCached_(svc, ctx, action, keyParams, compute) {
  const key = 'dmis:' + dmisVersion_(svc) + ':' + action + ':' + keyParams.join(':');
  const hit = cacheGetJson_(svc, key);
  if (hit && hit.at) {
    ctx.cachedAt = hit.at;
    return hit.data;
  }
  const data = compute();
  try { cachePutJson_(svc, key, { at: svc.clock.nowIso(), data: data }, CONFIG.DMIS_CACHE_TTL_SEC); } catch (e) { /* best effort */ }
  return data;
}

function dmisFundCard_(meta, reps, cases, fy) {
  const mine = dmisRepsOf_(reps, fy, meta.code);
  const s = dmisSumReps_(mine);
  const t = dmisCaseTotals_(cases, fy, meta.code);
  let items = 0;
  mine.forEach(function (r) { items += Number(r.row_count) || 0; });
  return {
    code: meta.code, name: meta.name, description: meta.description, icon: meta.icon,
    hasData: mine.length > 0, repCount: mine.length, itemCount: items,
    claim: s.claim, pay: s.pay, deny: s.deny, pct: s.pct,
    openCount: t.openCount, openAmount: t.openAmount, recovered: t.recovered,
  };
}

function dmisFunds_(params, ctx, svc) {
  const fy = dmisParseFy_(params && params.fy);
  return dmisCached_(svc, ctx, 'dmis.funds', [fy], function () {
    const store = svc.store('dmis');
    const reps = dmisActiveReps_(svc);
    const cases = store.read('CASES');
    const metas = [{ code: 'OVERVIEW', name: 'ภาพรวมทุกกองทุน', description: 'รวมทุกกองทุน', icon: 'layout-dashboard' }];
    dmisFundRows_(store).forEach(function (f) {
      metas.push({ code: f.code, name: f.name_th, description: f.description, icon: f.icon });
    });
    return { fy: fy, cards: metas.map(function (m) { return dmisFundCard_(m, reps, cases, fy); }) };
  });
}

// Calendar month key ('YYYY-MM') of month slot 0..11 (Oct..Sep) of a fiscal year.
function dmisMonthKey_(fy, slot) {
  const calMonth = ((slot + 9) % 12) + 1;
  const year = fy - 543 - (slot < 3 ? 1 : 0);
  return year + '-' + pad2_(calMonth);
}

// 12 slots Oct..Sep of the monthly sum of one REPS field; a month without REP stays null.
function dmisMonthly_(reps, fy, field) {
  const out = [];
  for (let i = 0; i < 12; i++) out.push(null);
  reps.forEach(function (r) {
    if (Number(r.fy) !== fy) return;
    const m = Number(String(r.rep_month).slice(5, 7));
    if (!(m >= 1 && m <= 12)) return;
    const slot = (m + 2) % 12;
    out[slot] = (out[slot] || 0) + (Number(r[field]) || 0);
  });
  return out.map(function (v) { return v === null ? null : dmisRound2_(v); });
}

function dmisGroupAgg_(aggRows, dimension) {
  const acc = Object.create(null);
  const order = [];
  aggRows.forEach(function (a) {
    if (a.dimension !== dimension) return;
    let g = acc[a.key];
    if (!g) { g = acc[a.key] = { key: a.key, n: 0, claim: 0, pay: 0, deny: 0 }; order.push(a.key); }
    g.n += Number(a.n) || 0;
    g.claim += Number(a.claim) || 0;
    g.pay += Number(a.pay) || 0;
    g.deny += Number(a.deny) || 0;
  });
  return order.map(function (k) {
    const g = acc[k];
    return { key: g.key, n: g.n, claim: dmisRound2_(g.claim), pay: dmisRound2_(g.pay), deny: dmisRound2_(g.deny) };
  });
}

// Results of fixing, by the code that opened the case. A code marked unfixable has nothing to fix, so it gets no row.
function dmisCodeResults_(cases, fy, fund, descs, fixable) {
  const groups = Object.create(null);
  const order = [];
  cases.forEach(function (c) {
    if (fund !== 'OVERVIEW' && c.fund !== fund) return;
    if (dmisFyOfDate_(c.first_rep_date) !== fy || !c.first_code || fixable[c.first_code] === false) return;
    let g = groups[c.first_code];
    if (!g) { g = groups[c.first_code] = { code: c.first_code, cases: 0, amount: 0, resubmitted: 0, paidAfter: 0 }; order.push(c.first_code); }
    g.cases++;
    g.amount += Number(c.claim_amount) || 0;
    const paid = c.state === 'PAID';
    if (paid || Number(c.resubmit_count) > 0) g.resubmitted++;
    if (paid) g.paidAfter++;
  });
  return order.map(function (code) {
    const g = groups[code];
    return {
      code: code, description: descs[code] || '', cases: g.cases, amount: dmisRound2_(g.amount),
      resubmitted: g.resubmitted, paidAfter: g.paidAfter,
      successPct: g.resubmitted === 0 ? null : (g.paidAfter / g.resubmitted) * 100,
      warn: g.resubmitted >= 5 && g.paidAfter === 0,
    };
  }).sort(function (a, b) { return b.cases - a.cases || b.amount - a.amount; });
}

function dmisDashboard_(params, ctx, svc) {
  const p = params || {};
  const fy = dmisParseFy_(p.fy);
  const fund = dmisParseFund_(p.fund === undefined ? 'OVERVIEW' : p.fund);
  return dmisCached_(svc, ctx, 'dmis.dashboard', [fy, fund], function () {
    const store = svc.store('dmis');
    const reps = dmisRepsOf_(dmisActiveReps_(svc), fy, fund);
    const repNos = Object.create(null);
    reps.forEach(function (r) { repNos[r.rep_no] = true; });
    const aggRows = store.read('AGG').filter(function (a) { return repNos[a.rep_no] === true; });
    const cases = store.read('CASES');
    const codeRows = store.read('DENY_CODES');
    const descs = dmisCodeDescriptions_(codeRows);
    const fixable = dmisFixableMap_(codeRows);

    const s = dmisSumReps_(reps);
    let appealAdd = 0;
    let appealRecall = 0;
    reps.forEach(function (r) { appealAdd += Number(r.appeal_add) || 0; appealRecall += Number(r.appeal_recall) || 0; });
    const t = dmisCaseTotals_(cases, fy, fund);
    const monthPay = dmisMonthly_(reps, fy, 'normal_pay');
    const monthDeny = dmisMonthly_(reps, fy, 'normal_deny');
    const monthly = monthPay.map(function (v, i) { return { monthKey: dmisMonthKey_(fy, i), pay: v, deny: monthDeny[i] }; });

    const topDeny = dmisGroupAgg_(aggRows, 'deny_code').map(function (g) {
      return { code: g.key, description: descs[g.key] || '', fixable: fixable[g.key] !== false, n: g.n, amount: g.deny };
    }).sort(function (a, b) { return b.amount - a.amount; }).slice(0, 10);

    return {
      fund: fund, fy: fy,
      kpi: {
        claim: s.claim, pay: s.pay, deny: s.deny, pct: s.pct,
        netPay: dmisRound2_(s.pay + appealAdd - appealRecall),
        openCount: t.openCount, openAmount: t.openAmount, recovered: t.recovered,
      },
      monthly: monthly,
      topDeny: topDeny,
      byRight: dmisGroupAgg_(aggRows, 'right').sort(function (a, b) { return b.claim - a.claim; }),
      byItem: dmisGroupAgg_(aggRows, 'item').sort(function (a, b) { return b.claim - a.claim; }).slice(0, 20),
      codeResults: dmisCodeResults_(cases, fy, fund, descs, fixable),
    };
  });
}

function dmisCompare_(params, ctx, svc) {
  const p = params || {};
  const fy = dmisParseFy_(p.fy);
  const baseFy = dmisParseFy_(p.baseFy === undefined ? fy - 1 : p.baseFy);
  return dmisCached_(svc, ctx, 'dmis.compare', [fy, baseFy], function () {
    const reps = dmisActiveReps_(svc);
    const side = function (year, fund) {
      const s = dmisSumReps_(dmisRepsOf_(reps, year, fund));
      return { claim: s.claim, pay: s.pay, pct: s.pct };
    };
    return {
      fy: fy, baseFy: baseFy, months: DMIS_FY_MONTHS.slice(),
      series: { fy: dmisMonthly_(reps, fy, 'normal_pay'), base: dmisMonthly_(reps, baseFy, 'normal_pay') },
      byFund: dmisFundRows_(svc.store('dmis')).map(function (f) {
        return { code: f.code, name: f.name_th, fy: side(fy, f.code), base: side(baseFy, f.code) };
      }),
    };
  });
}

function dmisRepsList_(params, ctx, svc) {
  const p = params || {};
  const fy = dmisParseFy_(p.fy);
  const fund = dmisParseFund_(p.fund === undefined ? 'OVERVIEW' : p.fund);
  return dmisCached_(svc, ctx, 'dmis.reps', [fy, fund], function () {
    const rows = dmisRepsOf_(dmisActiveReps_(svc), fy, fund).sort(function (a, b) {
      if (a.rep_date !== b.rep_date) return a.rep_date < b.rep_date ? 1 : -1;
      return a.rep_no < b.rep_no ? 1 : a.rep_no > b.rep_no ? -1 : 0;
    }).map(function (r) {
      const out = { rep_no: r.rep_no, fund: r.fund, period: r.period, rep_date: r.rep_date };
      const sum = dmisNumOf_(r, DMIS_REP_SUM_FIELDS);
      const app = dmisNumOf_(r, DMIS_REP_APPEAL_FIELDS);
      Object.keys(sum).forEach(function (k) { out[k] = sum[k]; });
      Object.keys(app).forEach(function (k) { out[k] = app[k]; });
      out.pct = dmisPct_(sum.normal_pay, sum.normal_claim);
      out.netPay = dmisRound2_(sum.normal_pay + app.appeal_add - app.appeal_recall);
      return out;
    });
    return { rows: rows };
  });
}

function dmisCodes_(params, ctx, svc) {
  return dmisCached_(svc, ctx, 'dmis.codes', [], function () {
    const store = svc.store('dmis');
    const codeRows = store.read('DENY_CODES');
    const descs = dmisCodeDescriptions_(codeRows);
    const fixable = dmisFixableMap_(codeRows);
    const codes = Object.keys(fixable).sort().map(function (c) {
      return { code: c, description: descs[c] || '', fixable: fixable[c] };
    });
    return { funds: dmisFundRows_(store).map(function (f) { return { code: f.code, name: f.name_th }; }), codes: codes };
  });
}

// Funds whose ITEMS the caller may read, among those having an active REP (OVERVIEW drops DNAP without the cap;
// an explicit DNAP without it is FORBIDDEN).
function dmisItemFunds_(reps, fund, ctx) {
  if (fund !== 'OVERVIEW' && !dmisCanSeeFund_(ctx, fund)) throw apiError_('FORBIDDEN');
  const seen = Object.create(null);
  const out = [];
  reps.forEach(function (r) {
    if (seen[r.fund] || !dmisCanSeeFund_(ctx, r.fund) || (fund !== 'OVERVIEW' && r.fund !== fund)) return;
    seen[r.fund] = true;
    out.push(r.fund);
  });
  return out.sort();
}

// 'YYYY-MM-DD' that is a real calendar date.
function dmisValidYmd_(s) {
  const n = dmisDayNum_(s);
  return n !== null && new Date(n * 86400000).toISOString().slice(0, 10) === s;
}

function dmisParseItemsParams_(p) {
  const src = p || {};
  const pick = function (k, d) { return src[k] === undefined ? d : src[k]; };
  const f = {
    fund: dmisParseFund_(pick('fund', 'OVERVIEW')), fy: pick('fy', ''), rep: pick('rep', ''), status: pick('status', ''), code: pick('code', ''),
    right: pick('right', ''), item: pick('item', ''), from: pick('from', ''), to: pick('to', ''), q: pick('q', ''), page: pick('page', 1),
  };
  ['rep', 'code', 'right', 'item', 'q'].forEach(function (k) {
    if (typeof f[k] !== 'string' || f[k].length > (k === 'q' || k === 'item' ? 100 : 40)) throw apiError_('INVALID_INPUT');
  });
  if (f.rep !== '' && !dmisParseRepNo_(f.rep)) throw apiError_('INVALID_INPUT', 'เลข REP ไม่ถูกต้อง');
  if (f.status !== '' && f.status !== 'ชดเชย' && f.status !== 'ไม่ชดเชย') throw apiError_('INVALID_INPUT');
  ['from', 'to'].forEach(function (k) {
    if (typeof f[k] !== 'string' || (f[k] !== '' && !dmisValidYmd_(f[k]))) throw apiError_('INVALID_INPUT');
  });
  if (typeof f.page !== 'number' || !Number.isInteger(f.page) || f.page < 1) throw apiError_('INVALID_INPUT');
  if (f.fy !== '') f.fy = dmisParseFy_(f.fy); // the REP's fiscal year, as on the fund cards; '' = every year
  f.q = f.q.trim();
  f.item = dmisNormItem_(f.item).toLowerCase(); // part of a รายการ name, any case, any spacing
  return f;
}

function dmisItemMatches_(r, f, ctx) {
  if (f.rep && r.rep_no !== f.rep) return false;
  if (f.status && r.status !== f.status) return false;
  if (f.code && r.deny_code !== f.code) return false;
  if (f.right && r.right !== f.right) return false;
  if (f.item && dmisNormItem_(r.item).toLowerCase().indexOf(f.item) === -1) return false;
  if (f.from && r.service_date < f.from) return false;
  if (f.to && r.service_date > f.to) return false;
  if (f.q && !dmisCaseMatchesQuery_({ trans_ids: r.trans_id, pid: r.pid }, f.q, ctx)) return false;
  return true;
}

// The only shape an item leaves the backend in: no case_key, no import_id; PID, name and HN masked as the session allows.
function dmisMaskItem_(r, ctx) {
  const out = maskPerson_({
    rep_no: r.rep_no, trans_id: r.trans_id, pid: r.pid, name: r.name, hn: r.hn, an: r.an, right: r.right,
    service_date: r.service_date, item: r.item, claim: dmisNum_(r.claim), pay: dmisNum_(r.pay), deny: dmisNum_(r.deny),
    add: dmisNum_(r.add), recall: dmisNum_(r.recall), status: r.status, deny_code: r.deny_code, stm_note: r.stm_note,
  }, { name: 'name', id: 'pid', hn: 'hn' }, ctx);
  if (!(ctx && ctx.unmasked)) {
    out.stm_note = maskIdsInText_(out.stm_note);
    if (!can_(ctx && ctx.role, 'view.hn')) out.an = maskHn_(out.an);
  }
  return out;
}

function dmisItems_(params, ctx, svc) {
  const f = dmisParseItemsParams_(params);
  const reps = dmisActiveReps_(svc).filter(function (r) { return f.fy === '' || Number(r.fy) === f.fy; });
  const funds = dmisItemFunds_(reps, f.fund, ctx);
  const repDates = Object.create(null);
  reps.forEach(function (r) { repDates[r.rep_no] = r.rep_date; });
  const store = svc.store('dmis');
  let rows = [];
  funds.forEach(function (fund) {
    store.read('ITEMS_' + fund).forEach(function (r) {
      if (r.rep_no in repDates && dmisItemMatches_(r, f, ctx)) rows.push(r);
    });
  });
  const order = new Map();
  rows.forEach(function (r, i) { order.set(r, i); });
  rows.sort(function (a, b) {
    const da = repDates[a.rep_no];
    const db = repDates[b.rep_no];
    if (da !== db) return da < db ? 1 : -1;
    return order.get(a) - order.get(b);
  });
  const size = CONFIG.DMIS_PAGE_SIZE;
  const start = (f.page - 1) * size;
  const out = rows.slice(start, start + size).map(function (r) { return dmisMaskItem_(r, ctx); });
  audit_(svc, ctx, 'view.individual', 'dmis.items', f.fund, { rep: f.rep, page: f.page, hasQuery: f.q !== '' });
  return { rows: out, total: rows.length, page: f.page, pageSize: size };
}

// The รายการ names (as AGG keeps them: trimmed, single spaces) of the funds whose items the caller may read, most rows
// first. No person data, so no AUDIT; the cache key carries whether the caller sees DNAP, so OVERVIEW lists never mix.
// FORBIDDEN needs no sheet, so it is checked before the cache; a cache hit reads no sheet at all.
function dmisItemNames_(params, ctx, svc) {
  const p = params || {};
  const fund = dmisParseFund_(p.fund === undefined ? 'OVERVIEW' : p.fund);
  if (fund !== 'OVERVIEW' && !dmisCanSeeFund_(ctx, fund)) throw apiError_('FORBIDDEN');
  return dmisCached_(svc, ctx, 'dmis.itemNames', [fund, dmisCanSeeFund_(ctx, 'DNAP') ? 'dnap' : 'nodnap'], function () {
    const reps = dmisActiveReps_(svc);
    const funds = dmisItemFunds_(reps, fund, ctx);
    const repNos = Object.create(null);
    reps.forEach(function (r) { if (funds.indexOf(r.fund) !== -1) repNos[r.rep_no] = true; });
    const aggRows = svc.store('dmis').read('AGG').filter(function (a) { return repNos[a.rep_no] === true; });
    const names = dmisGroupAgg_(aggRows, 'item').filter(function (g) { return g.key !== ''; }).sort(function (a, b) {
      if (a.n !== b.n) return b.n - a.n;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    }).slice(0, CONFIG.DMIS_ITEM_NAMES_MAX).map(function (g) { return g.key; });
    return { names: names };
  });
}

// 12-digit trans_id, or a whole PID: 13 digits, or letters and digits at least 8 long (separators ignored).
function dmisSearchKind_(q) {
  const norm = dmisIdNorm_(q);
  if (/^\d{12}$/.test(norm)) return 'trans';
  if (/^\d{13}$/.test(norm) || (norm.length >= 8 && /[A-Z]/.test(norm) && /\d/.test(norm))) return 'pid';
  return '';
}

function dmisSearch_(params, ctx, svc) {
  const raw = params && params.q;
  if (raw !== undefined && (typeof raw !== 'string' || raw.length > 100)) throw apiError_('INVALID_INPUT');
  const q = (raw || '').trim();
  const results = [];
  if (q.length >= 4) {
    const reps = dmisActiveReps_(svc).filter(function (r) { return dmisCanSeeFund_(ctx, r.fund); });
    const upper = q.toUpperCase();
    reps.slice().sort(function (a, b) { return a.rep_date < b.rep_date ? 1 : a.rep_date > b.rep_date ? -1 : 0; })
      .forEach(function (r) {
        if (results.length < DMIS_SEARCH_MAX && r.rep_no.toUpperCase().indexOf(upper) !== -1) {
          results.push({ kind: 'rep', rep_no: r.rep_no, fund: r.fund, rep_date: r.rep_date });
        }
      });
    const kind = dmisSearchKind_(q);
    if (kind) {
      const norm = dmisIdNorm_(q);
      const repDates = Object.create(null);
      reps.forEach(function (r) { repDates[r.rep_no] = r.rep_date; });
      const store = svc.store('dmis');
      const hits = [];
      dmisItemFunds_(reps, 'OVERVIEW', ctx).forEach(function (fund) {
        store.read('ITEMS_' + fund).forEach(function (r) {
          if (!(r.rep_no in repDates)) return;
          if (kind === 'trans' ? r.trans_id === norm : dmisIdNorm_(r.pid) === norm) hits.push({ fund: fund, row: r });
        });
      });
      hits.sort(function (a, b) {
        const da = repDates[a.row.rep_no];
        const db = repDates[b.row.rep_no];
        return da < db ? 1 : da > db ? -1 : 0;
      });
      hits.forEach(function (h) {
        if (results.length >= DMIS_SEARCH_MAX) return;
        const m = maskPerson_({ pid: h.row.pid }, { id: 'pid' }, ctx);
        results.push({
          kind: 'item', rep_no: h.row.rep_no, trans_id: h.row.trans_id, fund: h.fund, pid: m.pid,
          service_date: h.row.service_date, item: h.row.item,
        });
      });
    }
  }
  audit_(svc, ctx, 'search', 'dmis', '-', { hasQuery: true, results: results.length });
  return { results: results };
}

// Lets api errors propagate; the home summary catches them per card.
function dmisHomeCard_(svc, fy) {
  const reps = dmisActiveReps_(svc).filter(function (r) { return fy === 'all' || Number(r.fy) === fy; });
  if (!reps.length) return { state: 'nodata' };
  const s = dmisSumReps_(reps);
  let items = 0;
  reps.forEach(function (r) { items += Number(r.row_count) || 0; });
  return {
    state: 'ok',
    badge: { label: 'ชดเชย', value: s.pct, unit: '%' },
    metrics: [
      { label: 'ชดเชย', value: s.pay, unit: 'บาท' },
      { label: 'REP · รายการ', value: reps.length, unit: 'REP', value2: items, unit2: 'รายการ' },
    ],
  };
}
