// EXEC (executive overview): cuts the two cached loaders (BILL, D70) into six whitelisted sections.
// Each section has its own state, so one loader failing costs only its own sections. No new upstream.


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

// Non-API failures leave a trace in the log: the error name only, never the message (same as Router).
function execLogInternal_(e) {
  if (!isApiError_(e)) console.error('INTERNAL', 'erp.exec', e && e.name);
}

// Sections for one fiscal year plus the fetch stamp of each loader (null when it failed).
function execData_(svc, fy) {
  const stamps = { bill: null, d70: null };
  let smt, planfin, fin, tps, risk, uc;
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
  return { sections: { smt: smt, planfin: planfin, fin: fin, tps: tps, risk: risk, uc: uc }, stamps: stamps };
}

function execErp_(params, ctx, svc) {
  const fy = billParseFy_(svc, params && params.fy);
  const r = execData_(svc, fy);
  const stamps = [r.stamps.bill, r.stamps.d70].filter(function (s) { return typeof s === 'string'; }).sort();
  if (stamps.length) ctx.cachedAt = stamps[0];
  const s = r.sections;
  return { fy: fy, smt: s.smt, planfin: s.planfin, fin: s.fin, tps: s.tps, risk: s.risk, uc: s.uc };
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
