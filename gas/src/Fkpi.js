// FKPI (TPS, Risk Score, Unit Cost): pure parsers for the tps / risk / uc sections of DATA70.
// Output is whitelisted field by field; raw sheet keys and upstream error text never pass through.

const FKPI_ITEMS_MAX = 60;
const FKPI_MONTHS_MAX = 24;
const FKPI_YEARS_MAX = 20;
const FKPI_UC_ROWS_MAX = 150;
const FKPI_RE_CODE = /^\s*(\d+(?:\.\d+)+)/;
const FKPI_RE_NUM = /^[-+]?\d+(\.\d+)?$/;
const FKPI_RE_FIRST_NUM = /(\d+(?:\.\d+)?)/;
// [key, code prefix]; order matters for prefix matching (first hit wins).
const FKPI_CATS = [
  ['cost', '1.3.1'],
  ['accounting', '1.3.2'],
  ['output', '1.3.3'],
  ['planfin', '1.1'],
  ['asset', '1.2'],
  ['profit', '2.1'],
  ['liquidity', '2.2'],
  ['cost', '1.3']
];
// Display order of the summary rows: [key, label].
const FKPI_CAT_ROWS = [
  ['planfin', '1.1 บริหารแผน Planfin'],
  ['asset', '1.2 บริหารสินทรัพย์'],
  ['cost', '1.3 บริหารต้นทุน/จัดการ'],
  ['accounting', '1.3 บัญชี/งบทดลอง'],
  ['output', '1.3 ผลผลิต'],
  ['profit', '2.1 ความสามารถกำไร'],
  ['liquidity', '2.2 สภาพคล่อง']
];

function fkpiNum_(v) {
  let n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string') {
    const s = v.replace(/[,\s]/g, '');
    if (!FKPI_RE_NUM.test(s)) return null;
    n = Number(s);
  } else return null;
  if (!Number.isFinite(n)) return null;
  const r = finRound2_(n);
  return Number.isFinite(r) ? r : null;
}

function fkpiInt_(v, lo, hi) {
  const n = fkpiNum_(v);
  return n !== null && Number.isInteger(n) && n >= lo && n <= hi ? n : null;
}

function fkpiList_(v, max) {
  return Array.isArray(v) ? v.filter(billIsObj_).slice(0, max) : [];
}

function fkpiCat_(code) {
  for (let i = 0; i < FKPI_CATS.length; i++) {
    const p = FKPI_CATS[i][1];
    if (code === p || code.indexOf(p + '.') === 0) return FKPI_CATS[i][0];
  }
  return null;
}

function tpsRow_(ind) {
  let code = billStr_(ind.code).trim();
  const rawName = billStr_(ind.name).trim();
  if (code === '') {
    const m = FKPI_RE_CODE.exec(rawName);
    code = m ? m[1] : '';
  }
  const stripped = rawName.replace(FKPI_RE_CODE, '').trim();
  const criteria = billStr_(ind.criteria).trim();
  let benchmark = fkpiNum_(ind.benchmark);
  if (benchmark === null) {
    const m = FKPI_RE_FIRST_NUM.exec(criteria.replace(/,/g, ''));
    benchmark = m ? fkpiNum_(m[1]) : null;
  }
  return {
    code,
    name: stripped === '' ? rawName : stripped,
    unit: billStr_(ind.unit).trim(),
    criteria,
    result: billStr_(ind.result).trim(),
    actual: fkpiNum_(ind.actual),
    benchmark,
    score: fkpiNum_(ind.score),
    maxScore: fkpiNum_(ind.maxScore),
    category: fkpiCat_(code)
  };
}

function tpsParse_(src) {
  if (!billIsObj_(src)) return { state: 'nodata', fy: null };
  if (src.error) return { state: 'error', message: 'อ่านชีต TPS ไม่สำเร็จ' };
  const fy = finFy_(src.fy);
  const period = billStr_(src.period);
  const warnings = finWarnings_(src.warnings);
  const rows = fkpiList_(src.indicators, FKPI_ITEMS_MAX).map(tpsRow_);
  const codes = rows.map((r) => r.code);
  const indicators = rows.filter((r) => {
    if (r.category === null) return false;
    if (codes.some((c) => c.indexOf(r.code + '.') === 0)) return false;
    return !(r.actual === null && r.score === null && r.maxScore === null);
  });
  if (indicators.length === 0 || fkpiNum_(src.monthsFilled) === 0) return { state: 'nodata', fy, period, warnings };
  const cats = FKPI_CAT_ROWS.map((c) => {
    const mine = indicators.filter((i) => i.category === c[0]);
    const sum = (k) => {
      const vals = mine.map((i) => i[k]).filter((v) => v !== null);
      return vals.length === 0 ? null : finRound2_(vals.reduce((a, b) => a + b, 0));
    };
    return { key: c[0], label: c[1], score: sum('score'), max: sum('maxScore') };
  });
  const sm = billIsObj_(src.summary) ? src.summary : {};
  const g = typeof sm.grade === 'string' ? sm.grade.trim().toUpperCase() : '';
  const summary = { totalScore: fkpiNum_(sm.totalScore), totalMax: fkpiNum_(sm.totalMax), grade: /^[ABCDF]$/.test(g) ? g : null };
  return { state: 'ok', fy, period, quarter: fkpiInt_(src.quarter, 1, 4), warnings, summary, cats, indicators };
}

function riskParse_(src) {
  if (!billIsObj_(src)) return { state: 'nodata', fy: null };
  if (src.error) return { state: 'error', message: 'อ่านชีต Risk Score ไม่สำเร็จ' };
  const fy = finFy_(src.fy);
  const period = billStr_(src.period);
  const warnings = finWarnings_(src.warnings);
  const monthly = fkpiList_(src.monthly, FKPI_MONTHS_MAX).map((m) => ({
    month: billStr_(m.month).trim(),
    currentRatio: fkpiNum_(m.currentRatio),
    quickRatio: fkpiNum_(m.quickRatio),
    cashRatio: fkpiNum_(m.cashRatio),
    nwc: fkpiNum_(m.nwc),
    niDep: fkpiNum_(m.niDep),
    ebitda: fkpiNum_(m.ebitda),
    netCash: fkpiNum_(m.netCash),
    riskScore: fkpiInt_(m.riskScore, 1, 6)
  })).filter((m) => m.riskScore !== null || [m.currentRatio, m.quickRatio, m.cashRatio, m.nwc, m.niDep, m.ebitda, m.netCash].some((v) => v !== null && v !== 0));
  if (monthly.length === 0) return { state: 'nodata', fy, period, warnings };
  const annual = fkpiList_(src.annual, FKPI_YEARS_MAX).map((a) => ({
    year: fkpiInt_(a.year, 2500, 2700),
    currentRatio: fkpiNum_(a.currentRatio),
    quickRatio: fkpiNum_(a.quickRatio),
    cashRatio: fkpiNum_(a.cashRatio),
    riskScore: fkpiInt_(a.riskScore, 1, 6)
  })).filter((a) => a.year !== null);
  const scored = monthly.filter((m) => m.riskScore !== null);
  return { state: 'ok', fy, period, warnings, monthly, annual, latest: scored.length ? scored[scored.length - 1] : null };
}

function ucParse_(src, hcode, nameHint) {
  if (!billIsObj_(src)) return { state: 'nodata', fy: null };
  if (src.error) return { state: 'error', message: 'อ่านชีต Unit Cost ไม่สำเร็จ' };
  const fy = finFy_(src.fy);
  const period = billStr_(src.period);
  const warnings = finWarnings_(src.warnings);
  if (src.ok === false) return { state: 'nodata', fy, period, warnings };
  const rnd = (v) => { const n = fkpiNum_(v); return n === null ? null : Math.round(n); };
  const rows = fkpiList_(src.data, FKPI_UC_ROWS_MAX).map((r) => ({
    code: billStr_(r.B).trim(),
    name: billStr_(r.C).trim(),
    province: billStr_(r.A).trim(),
    opdCost: rnd(r.F),
    opdMean: rnd(r.G),
    ipdCost: rnd(r.J),
    ipdMean: rnd(r.K),
    opdTotal: fkpiNum_(r.D),
    opdVisits: rnd(r.E),
    ipdTotal: fkpiNum_(r.H),
    adjRW: fkpiNum_(r.I),
    isOwn: false
  })).filter((r) => (r.name !== '' || r.code !== '') && !(r.opdCost === null && r.ipdCost === null));
  const code = billStr_(hcode).trim();
  const hint = billStr_(nameHint).trim();
  let own = code === '' ? undefined : rows.find((r) => r.code === code);
  if (!own && hint !== '') own = rows.find((r) => r.name.includes(hint));
  if (!own) return { state: 'nodata', fy, period, warnings };
  own.isOwn = true;
  return { state: 'ok', fy, period, quarter: fkpiInt_(src.quarter, 1, 4), warnings, own, hospitals: rows };
}

const FKPI_GRADE_LABELS = { A: 'ดีมาก', B: 'ดี', C: 'พอใช้', D: 'ต้องปรับปรุง', F: 'ไม่ผ่าน' };

function fkpiErp_(params, ctx, svc) {
  billParseFy_(svc, params && params.fy);
  const loaded = d70Load_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  return { tps: loaded.tps, risk: loaded.risk, uc: loaded.uc };
}

// Lets api errors propagate; the home summary catches them per card.
function fkpiHomeCard_(svc, fy) {
  if (!billFyInRange_(svc, fy)) return { state: 'nodata' };
  const d = d70Load_(svc);
  const tps = d.tps;
  const risk = d.risk;
  if (tps.state === 'error' && risk.state === 'error') throw apiError_('UPSTREAM_FAILED', tps.message);
  const usable = (s) => s.state === 'ok' && (typeof s.fy !== 'number' || s.fy === fy);
  const tpsOk = usable(tps);
  const riskOk = usable(risk) && !!risk.latest;
  if (!tpsOk && !riskOk) return { state: 'nodata' };
  const grade = tpsOk && tps.summary ? tps.summary.grade : null;
  const label = grade && FKPI_GRADE_LABELS[grade];
  const tpsMetric = tpsOk
    ? { label: 'คะแนน TPS', value: tps.summary.totalScore, unit: tps.summary.totalMax === null ? '' : '/ ' + tps.summary.totalMax }
    : { label: 'คะแนน TPS', value: null, unit: '' };
  const riskMetric = riskOk
    ? { label: risk.latest.month ? 'Risk Score (' + risk.latest.month + ')' : 'Risk Score', value: risk.latest.riskScore, unit: '/ 6' }
    : { label: 'Risk Score', value: null, unit: '' };
  return {
    state: 'ok',
    badge: grade && label ? { label: 'เกรด TPS', value: grade, unit: label } : null,
    metrics: [tpsMetric, riskMetric],
  };
}
