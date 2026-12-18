// STRAT (strategic KPIs and budget/project plan): pure parsers for the kpi / budget blocks of the KPI70 endpoint.
// Output is whitelisted field by field; raw sheet keys, upstream totals and upstream error text never pass through.

const STRAT_KPI_MAX = 150;
const STRAT_PROJECTS_MAX = 500;
const STRAT_OPS = ['>', '<', '>=', '<='];
const STRAT_TH_MONTHS = ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'];
const STRAT_RE_NO_TARGET = /ยังไม่มีเป้าหมาย/;
const STRAT_RE_STRATEGY_NO = /^\s*([1-5])/;

function stratMonths_(fy) {
  const y = fkpiNum_(fy);
  if (y === null) return null;
  const yy = Math.floor(y) % 100;
  return STRAT_TH_MONTHS.map((m, i) => m + String(i < 3 ? (yy + 99) % 100 : yy).padStart(2, '0'));
}

function stratMonthly_(arr) {
  const out = [];
  for (let i = 0; i < 12; i++) out.push(Array.isArray(arr) ? fkpiNum_(arr[i]) : null);
  return out;
}

function stratStatus_(item, v) {
  const t = item.target;
  if (t === null) return 'notarget';
  if (v === null) return 'wait';
  let ok;
  if (item.targetOp === '>') ok = v > t;
  else if (item.targetOp === '<') ok = v < t;
  else if (item.targetOp === '>=') ok = v >= t;
  else if (item.targetOp === '<=') ok = v <= t;
  else ok = item.lowerIsBetter ? v <= t : v >= t;
  return ok ? 'pass' : 'fail';
}

function stratKpiItem_(r, monthlySrc) {
  const target = fkpiNum_(r.target);
  const op = billStr_(r.targetOp).trim();
  const owner = billStr_(r.owner).trim();
  const item = {
    id: billStr_(r.id).trim(),
    strategy: fkpiInt_(r.strategy, 1, 5),
    name: billStr_(r.name).trim(),
    target,
    targetOp: STRAT_OPS.indexOf(op) >= 0 ? op : null,
    targetText: billStr_(r.targetText).trim(),
    unit: billStr_(r.unit).trim(),
    lowerIsBetter: r.lowerIsBetter === true,
    lastYear: fkpiNum_(r.lastYear),
    owner: owner === '' ? null : owner
  };
  item.monthly = stratMonthly_(monthlySrc);
  item.st = item.monthly.map((v) => stratStatus_(item, v));
  item.lastYearSt = stratStatus_(item, item.lastYear);
  let latest = null;
  item.monthly.forEach((v, i) => { if (v !== null) latest = i; });
  item.latestIdx = latest;
  item.latestSt = latest !== null ? item.st[latest] : item.target === null ? 'notarget' : 'wait';
  return item;
}

function stratKpiParse_(src, fy) {
  if (!billIsObj_(src)) return { state: 'nodata', fy };
  if (src.error) return { state: 'error', message: 'อ่านชีต KPI ไม่สำเร็จ' };
  const monthlyAll = billIsObj_(src.kpiMonthly) ? src.kpiMonthly : {};
  const seen = {};
  const items = [];
  const rows = Array.isArray(src.items) ? src.items : [];
  for (let i = 0; i < rows.length && items.length < STRAT_KPI_MAX; i++) {
    const r = rows[i];
    if (!billIsObj_(r)) continue;
    const id = billStr_(r.id).trim();
    if (id === '' || Object.prototype.hasOwnProperty.call(seen, id)) continue;
    if (fkpiInt_(r.strategy, 1, 5) === null || billStr_(r.name).trim() === '') continue;
    seen[id] = true;
    items.push(stratKpiItem_(r, Object.prototype.hasOwnProperty.call(monthlyAll, id) ? monthlyAll[id] : null));
  }
  let noTargetCount = 0;
  const warnings = finWarnings_(src.warnings).filter((w) => {
    if (!STRAT_RE_NO_TARGET.test(w)) return true;
    noTargetCount++;
    return false;
  });
  if (items.length === 0) return { state: 'nodata', fy, warnings };
  const months = Array.isArray(src.months) && src.months.length === 12 ? src.months.map((m) => billStr_(m).trim()) : stratMonths_(fy);
  return { state: 'ok', fy, months, lastYearLabel: billStr_(src.lastYearLabel).trim(), warnings, noTargetCount, items };
}

function stratBudgetParse_(src, fy) {
  if (!billIsObj_(src)) return { state: 'nodata', fy };
  if (src.error) return { state: 'error', message: 'อ่านชีตแผนงบประมาณไม่สำเร็จ' };
  const projects = [];
  const rows = Array.isArray(src.projects) ? src.projects : [];
  for (let i = 0; i < rows.length && projects.length < STRAT_PROJECTS_MAX; i++) {
    const p = rows[i];
    if (!billIsObj_(p)) continue;
    const name = billStr_(p.name).trim();
    if (name === '') continue;
    const strategy = billStr_(p.strategy).trim();
    const m = STRAT_RE_STRATEGY_NO.exec(strategy);
    const responsible = billStr_(p.responsible).trim();
    const budget = fkpiNum_(p.budget);
    const spent = fkpiNum_(p.spent);
    let remaining = fkpiNum_(p.remain);
    if (remaining === null && budget !== null && spent !== null) remaining = finRound2_(budget - spent);
    projects.push({
      id: projects.length + 1,
      name,
      strategy,
      strategyNo: m ? Number(m[1]) : null,
      responsible: responsible === '' ? null : responsible,
      budget,
      approved: fkpiNum_(p.approved),
      spent,
      remaining,
      projectType: billStr_(p.projectType).trim(),
      planType: billStr_(p.planType).trim(),
      status: billStr_(p.status).trim(),
      monthly: stratMonthly_(p.monthly)
    });
  }
  const warnings = finWarnings_(src.warnings);
  if (projects.length === 0) return { state: 'nodata', fy, warnings };
  return { state: 'ok', fy, months: stratMonths_(fy), warnings, projects };
}
