// EXEC (executive overview): cuts the three cached loaders (BILL, D70, KPI) into eight whitelisted sections.
// Each section has its own state, so one loader failing costs only its own sections. No new upstream.

const EXEC_TOP_MAX = 10;
const EXEC_ACTIVE_STATUS = 'ดำเนินโครงการ';

function execErr_(e) {
  return { state: 'error', message: isApiError_(e) ? e.apiMessage : ERROR_MESSAGES.INTERNAL };
}

function execFyOf_(sec) {
  return sec && typeof sec.fy === 'number' && Number.isFinite(sec.fy) ? sec.fy : null;
}

// A section that is not ok passes through as nodata or error only; an ok one is built by fn.
function execSection_(sec, fn) {
  if (!sec || typeof sec !== 'object') return { state: 'nodata', fy: null };
  if (sec.state === 'error') return { state: 'error', message: typeof sec.message === 'string' ? sec.message : ERROR_MESSAGES.INTERNAL };
  if (sec.state !== 'ok') return { state: 'nodata', fy: execFyOf_(sec) };
  return fn(sec);
}

function execSmt_(loaded) {
  const smt = loaded.data && loaded.data.smt;
  if (!smt || !smt.summary || !Array.isArray(smt.byMonth) || smt.byMonth.length === 0) {
    return { state: 'nodata', fy: typeof loaded.fyReturned === 'number' ? loaded.fyReturned : null };
  }
  const funds = (Array.isArray(smt.byFund) ? smt.byFund : [])
    .filter(function (f) { return f && typeof f.name === 'string' && f.name !== '' && typeof f.net === 'number' && f.net > 0; })
    .map(function (f) { return { name: f.name, net: f.net }; })
    .sort(function (a, b) { return b.net - a.net; });
  return {
    state: 'ok',
    fy: typeof loaded.fyReturned === 'number' ? loaded.fyReturned : null,
    totalNet: smt.summary.totalNet,
    totalAmount: smt.summary.totalAmount,
    months: smt.byMonth.map(function (m) { return { month: m.month, net: m.net }; }),
    funds: funds,
  };
}

function execPlanfin_(sec) {
  return execSection_(sec, function (s) {
    return {
      state: 'ok', fy: execFyOf_(s), period: s.period, monthCount: s.monthCount, lastMonthLabel: s.lastMonthLabel,
      revenue: s.revenue, expense: s.expense, netIncome: s.netIncome, ebitda: s.ebitda, niMargin: s.niMargin, assessment: s.assessment,
    };
  });
}

function execFin_(sec) {
  return execSection_(sec, function (s) {
    return {
      state: 'ok', fy: execFyOf_(s), period: s.period, monthCount: s.monthCount,
      firstMonthLabel: Array.isArray(s.monthLabels) && s.monthLabels.length ? s.monthLabels[0] : '',
      lastMonthLabel: s.lastMonthLabel, overview: s.overview,
    };
  });
}

function execTps_(sec) {
  return execSection_(sec, function (s) {
    return { state: 'ok', fy: execFyOf_(s), period: s.period, quarter: s.quarter, summary: s.summary, cats: s.cats };
  });
}

function execRisk_(sec) {
  return execSection_(sec, function (s) {
    return { state: 'ok', fy: execFyOf_(s), period: s.period, latest: s.latest || null };
  });
}

function execUc_(sec) {
  return execSection_(sec, function (s) {
    const o = s.own;
    return {
      state: 'ok', fy: execFyOf_(s), period: s.period, quarter: s.quarter,
      own: o ? { opdCost: o.opdCost, opdMean: o.opdMean, ipdCost: o.ipdCost, ipdMean: o.ipdMean } : null,
    };
  });
}

function execKpi_(sec, fyReturned) {
  return execSection_(sec, function (s) {
    const strategies = [1, 2, 3, 4, 5].map(function (no) {
      const mine = s.items.filter(function (i) { return i.strategy === no; });
      return { no: no, total: mine.length, pass: mine.filter(function (i) { return i.latestSt === 'pass'; }).length };
    });
    return { state: 'ok', fy: fyReturned, counts: stratKpiCounts_(s), strategies: strategies };
  });
}

function execBudget_(sec, fyReturned) {
  return execSection_(sec, function (s) {
    const spentOf = function (p) { return typeof p.spent === 'number' ? p.spent : 0; };
    const top = s.projects
      .filter(function (p) { return spentOf(p) > 0 || p.status === EXEC_ACTIVE_STATUS; })
      .sort(function (a, b) { return spentOf(b) - spentOf(a); })
      .slice(0, EXEC_TOP_MAX)
      .map(function (p) { return { name: p.name, strategyNo: p.strategyNo, budget: p.budget, spent: p.spent, status: p.status }; });
    const totals = stratBudgetTotals_(s);
    return { state: 'ok', fy: fyReturned, budget: totals.budget, spent: totals.spent, count: s.projects.length, top: top };
  });
}

// Non-API failures leave a trace in the log: the error name only, never the message (same as Router).
function execLogInternal_(e) {
  if (!isApiError_(e)) console.error('INTERNAL', 'erp.exec', e && e.name);
}

// Sections for one fiscal year plus the fetch stamp of each loader (null when it failed).
function execData_(svc, fy) {
  const stamps = { bill: null, d70: null, kpi: null };
  let smt, planfin, fin, tps, risk, uc, kpi, budget;
  try {
    const b = billLoad_(svc, fy);
    stamps.bill = b.fetchedAt;
    smt = execSmt_(b);
  } catch (e) { smt = execErr_(e); execLogInternal_(e); }
  try {
    const d = d70Load_(svc);
    stamps.d70 = d.fetchedAt;
    planfin = execPlanfin_(d.planfin);
    fin = execFin_(d.fin);
    tps = execTps_(d.tps);
    risk = execRisk_(d.risk);
    uc = execUc_(d.uc);
  } catch (e) { planfin = fin = tps = risk = uc = execErr_(e); execLogInternal_(e); }
  try {
    const k = stratLoad_(svc, fy);
    stamps.kpi = k.fetchedAt;
    kpi = execKpi_(k.kpi, k.fyReturned);
    budget = execBudget_(k.budget, k.fyReturned);
  } catch (e) { kpi = budget = execErr_(e); execLogInternal_(e); }
  return { sections: { smt: smt, planfin: planfin, fin: fin, tps: tps, risk: risk, uc: uc, kpi: kpi, budget: budget }, stamps: stamps };
}

function execErp_(params, ctx, svc) {
  const fy = billParseFy_(svc, params && params.fy);
  const r = execData_(svc, fy);
  const stamps = [r.stamps.bill, r.stamps.d70, r.stamps.kpi].filter(function (s) { return typeof s === 'string'; }).sort();
  if (stamps.length) ctx.cachedAt = stamps[0];
  const s = r.sections;
  return { fy: fy, smt: s.smt, planfin: s.planfin, fin: s.fin, tps: s.tps, risk: s.risk, uc: s.uc, kpi: s.kpi, budget: s.budget };
}

// Lets api errors propagate; the home summary catches them per card.
function execHomeCard_(svc, fy) {
  if (!billFyInRange_(svc, fy)) return { state: 'nodata' };
  const pf = execPlanfin_(d70Load_(svc).planfin);
  if (pf.state === 'error') throw apiError_('UPSTREAM_FAILED', pf.message);
  if (pf.state !== 'ok' || (typeof pf.fy === 'number' && pf.fy !== fy)) return { state: 'nodata' };
  if (!pf.revenue || typeof pf.revenue.actual !== 'number') return { state: 'nodata' };
  return {
    state: 'ok',
    badge: null,
    metrics: [
      { label: 'รายได้รวม', value: pf.revenue.actual, unit: 'ล้านบาท', dp: 2 },
      { label: '% เทียบแผน', value: typeof pf.revenue.pct === 'number' ? pf.revenue.pct : null, unit: '%', signed: true },
    ],
  };
}
