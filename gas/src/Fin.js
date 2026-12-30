// FIN module (pure part): turns the finance-sheet table (D70.fin) and the PlanFin block (D70.planfin)
// into the capped objects the browser sees. Money out of here is million baht, 2 decimals.

const FIN_PLAN_COLS = [4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48];
const FIN_RESULT_COLS = [5, 9, 13, 17, 21, 25, 29, 33, 37, 41, 45, 49];
const FIN_NAME_COL = 2;
const FIN_YEAR_COL = 3;
const FIN_MIN_ROWS = 20;
const FIN_DETAIL_MAX = 40;
const FIN_WARN_MAX = 10;
const PF_ITEMS_MAX = 60;

const FIN_RE_INC = /รวมรายรับ/;
const FIN_RE_EXP = /รวมรายจ่าย/;
const FIN_RE_DIFF = /รายรับสูง\(ต่ำ/;
const FIN_RE_CASH = /รวมเงินคงเหลือทั้งสิ้น/;
const FIN_RE_SAV = /ประเภทออมทรัพย์/;
const FIN_RE_TRE = /เงินฝากคลัง/;
const FIN_RE_OBL = /^หัก\s*ภาระผูกพัน/; // anchored: the form also has "เงินคงเหลือหลังหักภาระผูกพัน..."
const FIN_RE_SKIP = /รวมรายรับ|รวมรายจ่าย|รายรับสูง|เงินคงเหลือ|ภาระผูกพัน|กองทุนรอ/;

const FIN_RE_INC_OPS = /UC|สุขภาพถ้วนหน้า|EMS|ฉุกเฉิน|เบิกจ่ายตรง|กรมบัญชีกลาง|ต้นสังกัด|อปท|ประกันสังคม|แรงงานต่างด้าว|การบริการอื่น|ค่ารักษาพยาบาล/;
const FIN_RE_INC_OTH = /บริจาค|ดอกเบี้ย|อุดหนุน|ช่วยเหลือ|รายรับอื่น/;
const FIN_RE_EXP_PERS = /ค่าจ้าง|ลูกจ้าง|พนักงานกระทรวง|ล่วงเวลา|ค่าตอบแทน|เวรผลัด|เวชปฏิบัติ|เบี้ยเลี้ยง|ฉ\.?5|ฉ\.?11|ฉ\.?12|พ\.ต\.ส|SMC|คลินิกพิเศษ|บุคลากรอื่น|นอกเวลา/;
const FIN_RE_EXP_OPS = /ค่ายา|เวชภัณฑ์|วัสดุการแพทย์|วิทยาศาสตร์|เภสัช|ทันตกรรม|เอ็กซเรย์|ค่าวัสดุ$|สาธารณูปโภค|ค่าใช้สอย|ค่าใช้จ่ายดำเนินงาน/;
const FIN_RE_EXP_INV = /ครุภัณฑ์|ที่ดิน|สิ่งก่อสร้าง|ค่าเสื่อม/;

const FIN_RE_UC = /UC|สปสช|สุขภาพถ้วนหน้า|EMS|ฉุกเฉิน/;
const FIN_RE_CBC = /เบิกจ่ายตรง|กรมบัญชีกลาง/;
const FIN_RE_SVC = /ค่ารักษาพยาบาล|ประกันสังคม|ต้นสังกัด|อปท|แรงงานต่างด้าว|การบริการอื่น/;
const FIN_RE_PERS = /ค่าจ้าง|ค่าตอบแทน|เบี้ยเลี้ยง|พ\.ต\.ส|ฉ\.?5|ฉ\.?11|ฉ\.?12|SMC|ล่วงเวลา|บุคลากร/;
const FIN_RE_DRUG = /^ค่ายา$/;
const FIN_RE_MED = /วัสดุการแพทย์/;

function finRound2_(x) {
  return Math.round(x * 100) / 100;
}

function finToM_(v) {
  return Math.round(Number(v) / 10000) / 100;
}

function finCell_(rows, r, c) {
  const row = rows[r];
  const cell = row && Array.isArray(row.c) ? row.c[c] : null;
  const v = cell && cell.v ? Number(cell.v) : 0;
  return isNaN(v) ? 0 : v;
}

function finName_(rows, r) {
  const row = rows[r];
  const cell = row && Array.isArray(row.c) ? row.c[FIN_NAME_COL] : null;
  return cell && cell.v ? String(cell.v).trim() : '';
}

function finFy_(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1000 && n <= 9999 ? n : null;
}

function finWarnings_(w) {
  if (!Array.isArray(w)) return [];
  return w.filter((x) => typeof x === 'string' || typeof x === 'number').map(billStr_).filter((x) => x !== '').slice(0, FIN_WARN_MAX);
}

function finSum_(nums) {
  return finRound2_(nums.reduce((a, b) => a + b, 0));
}

function finParse_(src) {
  if (!billIsObj_(src)) return { state: 'nodata', fy: null };
  if (src.error || !billIsObj_(src.table) || !Array.isArray(src.table.rows)) {
    return { state: 'error', message: 'อ่านชีตแผนเงินบำรุงไม่สำเร็จ' };
  }
  const fy = finFy_(src.fy);
  const period = billStr_(src.period);
  const warnings = finWarnings_(src.warnings);
  if (Number(src.monthsFilled) === 0) return { state: 'nodata', fy, period, warnings };
  if (!Array.isArray(src.monthLabels) || src.monthLabels.length !== 12) {
    return { state: 'error', message: 'ชีตแผนเงินบำรุงไม่มีชื่อเดือนครบ 12 เดือน' };
  }
  const rows = src.table.rows;
  if (rows.length < FIN_MIN_ROWS) return { state: 'error', message: 'ข้อมูลในชีตแผนเงินบำรุงไม่พอ' };

  let iInc = -1, iExp = -1, iCash = -1, iSav = -1, iTre = -1, iObl = -1;
  for (let r = 0; r < rows.length; r++) {
    const n = finName_(rows, r);
    if (FIN_RE_INC.test(n)) iInc = r;
    else if (FIN_RE_EXP.test(n)) iExp = r;
    else if (FIN_RE_DIFF.test(n)) continue;
    else if (FIN_RE_CASH.test(n)) iCash = r;
    else if (FIN_RE_SAV.test(n)) iSav = r;
    else if (FIN_RE_TRE.test(n) && iExp >= 0) iTre = r;
    else if (FIN_RE_OBL.test(n)) iObl = r;
  }
  if (iInc < 0 || iExp < 0) return { state: 'error', message: 'ไม่พบแถวรวมรายรับหรือรวมรายจ่ายในชีตแผนเงินบำรุง' };

  const active = [];
  for (let m = 0; m < 12; m++) if (finCell_(rows, iInc, FIN_RESULT_COLS[m]) > 0) active.push(m);
  const mc = active.length;
  if (mc === 0) return { state: 'nodata', fy, period, warnings };

  const monthly = (r, cols) => active.map((m) => finToM_(finCell_(rows, r, cols[m])));
  const resOf = (r) => monthly(r, FIN_RESULT_COLS);
  const planOf = (r) => monthly(r, FIN_PLAN_COLS);
  const incTotal = resOf(iInc), expTotal = resOf(iExp);
  const incPlan = planOf(iInc), expPlan = planOf(iExp);
  const balance = incTotal.map((v, i) => finRound2_(v - expTotal[i]));
  const incTot = finSum_(incTotal), expTot = finSum_(expTotal);
  const incPlanAccum = finSum_(incPlan), expPlanAccum = finSum_(expPlan);
  const incPlanYear = finToM_(finCell_(rows, iInc, FIN_YEAR_COL));
  const expPlanYear = finToM_(finCell_(rows, iExp, FIN_YEAR_COL));
  const pct = (act, plan) => (plan > 0 ? Math.round(act / plan * 10000) / 100 : null);

  const cashOf = (r) => (r >= 0 ? resOf(r) : []);
  const cashTotalArr = cashOf(iCash), cashSavArr = cashOf(iSav), cashTreArr = cashOf(iTre);
  const last = (a) => (a.length ? a[a.length - 1] : null);
  const cashTotal = last(cashTotalArr);
  const oblCell = iObl >= 0 ? rows[iObl].c[FIN_YEAR_COL] : null;
  const obligation = oblCell && oblCell.v !== null && oblCell.v !== '' ? finToM_(finCell_(rows, iObl, FIN_YEAR_COL)) : null; // blank is unknown, not 0

  // Sub-rows: before the income total = income, between the two totals = expense.
  const incRows = [], expRows = [];
  for (let r = 0; r < rows.length; r++) {
    if (r === iInc || r === iExp) continue;
    const n = finName_(rows, r);
    if (!n || FIN_RE_SKIP.test(n)) continue;
    let has = finCell_(rows, r, FIN_YEAR_COL) > 0;
    for (let m = 0; m < 12 && !has; m++) if (finCell_(rows, r, FIN_RESULT_COLS[m]) > 0) has = true;
    if (!has) continue;
    const item = { name: billStr_(n), rawName: n, monthly: resOf(r) };
    if (r < iInc) incRows.push(item);
    else if (r > iInc && r < iExp) expRows.push(item);
  }
  // Stacked-chart groups: first match wins, in the order UC, CBC, SVC.
  const pick = (list, order, idx) => list.filter((it) => {
    for (let k = 0; k < order.length; k++) if (order[k].test(it.rawName)) return k === idx;
    return false;
  });
  const sumList = (list) => active.map((_, i) => finRound2_(list.reduce((a, it) => a + it.monthly[i], 0)));
  const incOrder = [FIN_RE_UC, FIN_RE_CBC, FIN_RE_SVC];
  const expOrder = [FIN_RE_PERS, FIN_RE_DRUG, FIN_RE_MED];
  const incUC = sumList(pick(incRows, incOrder, 0)), incCBC = sumList(pick(incRows, incOrder, 1)), incSVC = sumList(pick(incRows, incOrder, 2));
  const expPers = sumList(pick(expRows, expOrder, 0)), expDrug = sumList(pick(expRows, expOrder, 1)), expMed = sumList(pick(expRows, expOrder, 2));
  const rest = (total, parts) => total.map((v, i) => finRound2_(v - parts.reduce((a, p) => a + p[i], 0)));

  // Detail groups: first regex that matches wins, else the fallback group; keep rows with a positive active-month value.
  const detail = (list, res, fallback) => {
    const out = Array.from({ length: Math.max(res.length, fallback + 1) }, () => []);
    list.forEach((it) => {
      if (!it.monthly.some((v) => v > 0)) return;
      const k = res.findIndex((re) => re.test(it.rawName));
      const g = out[k >= 0 ? k : fallback];
      if (g.length < FIN_DETAIL_MAX) g.push({ name: it.name, monthly: it.monthly });
    });
    return out;
  };
  const [incOpsD, incOthD] = detail(incRows, [FIN_RE_INC_OPS, FIN_RE_INC_OTH], 0);
  const [expPersD, expOpsD, expInvD, expOthD] = detail(expRows, [FIN_RE_EXP_PERS, FIN_RE_EXP_OPS, FIN_RE_EXP_INV], 3);

  const monthLabels = active.map((m) => billStr_(src.monthLabels[m]));
  const charts = {
    incTotal, expTotal, balance,
    cashTotal: cashTotalArr, cashSavings: cashSavArr, cashTreasury: cashTreArr,
    incPlan, expPlan,
    incUC, incCBC, incSVC, incOther: rest(incTotal, [incUC, incCBC, incSVC]),
    expPers, expDrug, expMed, expOther: rest(expTotal, [expPers, expDrug, expMed]),
    incPlanMonthly: incPlanAccum > 0 ? finRound2_(incPlanAccum / mc) : null,
    incOpsDetail: incOpsD, incOtherDetail: incOthD,
    expPersDetail: expPersD, expOpsDetail: expOpsD, expInvestDetail: expInvD, expOtherDetail: expOthD,
  };
  const balTotal = finRound2_(incTot - expTot);
  const balanceCards = balance.map((v, i) => ({ label: monthLabels[i], value: v }));
  balanceCards.push({ label: 'รวม ' + mc + ' เดือน', value: balTotal });
  return {
    state: 'ok', fy, period, warnings, monthCount: mc, monthLabels, lastMonthLabel: monthLabels[mc - 1],
    overview: {
      incTotal: incTot, expTotal: expTot, incPlanAccum, expPlanAccum, incPlanYear, expPlanYear,
      incPctYear: pct(incTot, incPlanYear), expPctYear: pct(expTot, expPlanYear),
      balTotal, deficitMonths: incTotal.filter((v, i) => v - expTotal[i] < 0).length,
      cashTotal, cashSavings: last(cashSavArr), cashTreasury: last(cashTreArr), obligation,
      netCash: cashTotal === null || obligation === null ? null : finRound2_(cashTotal - obligation),
    },
    charts, balanceCards,
  };
}

// ---- PlanFin ----

function pfNum_(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function pfRound_(v) {
  const n = pfNum_(v);
  return n === null ? null : finRound2_(n);
}

function pfMoney_(obj, base) {
  if (!billIsObj_(obj)) return null;
  const m = pfNum_(obj[base + 'M']);
  if (m !== null) return finRound2_(m);
  const raw = pfNum_(obj[base]);
  return raw === null ? null : finRound2_(raw / 1e6);
}

// pct follows legacy: (actual - planMonth) / planMonth on raw baht when both are present, else on the million values; null when no plan > 0.
function pfTotals_(o) {
  const planMonth = pfMoney_(o, 'planMonth'), actual = pfMoney_(o, 'actual');
  const rawPlan = billIsObj_(o) ? pfNum_(o.planMonth) : null, rawAct = billIsObj_(o) ? pfNum_(o.actual) : null;
  let pct = null;
  if (rawPlan !== null && rawAct !== null && rawPlan > 0) pct = finRound2_((rawAct - rawPlan) / rawPlan * 100);
  else if (planMonth !== null && actual !== null && planMonth > 0) pct = finRound2_((actual - planMonth) / planMonth * 100);
  return { planYear: pfMoney_(o, 'planYear'), planMonth, actual, pct };
}

function pfItems_(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, PF_ITEMS_MAX).filter(billIsObj_).map((it) => {
    const planMonth = pfMoney_(it, 'planMonth'), actual = pfMoney_(it, 'actual');
    let pct = pfRound_(it.pct);
    if (pct === null && planMonth !== null && actual !== null && planMonth > 0) pct = finRound2_((actual - planMonth) / planMonth * 100);
    return { name: billStr_(it.name), planYear: pfMoney_(it, 'planYear'), planMonth, actual, pct };
  });
}

function pfSeries_(a) {
  return Array.isArray(a) ? a.slice(0, 12).map(pfRound_) : [];
}

function pfClean_(src) {
  if (!billIsObj_(src)) return { state: 'nodata', fy: null };
  if (src.error) return { state: 'error', message: 'อ่านชีต PlanFin ไม่สำเร็จ' };
  const fy = finFy_(src.fy);
  if (src.status !== 'ok') return { state: 'nodata', fy };
  const monthLabels = Array.isArray(src.monthLabels) ? src.monthLabels.slice(0, 12).map(billStr_) : [];
  const mcRaw = Number(src.monthCount);
  const monthCount = Number.isInteger(mcRaw) && mcRaw >= 1 && mcRaw <= 12 ? mcRaw : monthLabels.length;
  if (monthCount === 0) return { state: 'nodata', fy };
  const tr = billIsObj_(src.trend) ? src.trend : {};
  const pd = billIsObj_(src.pctDiff) ? src.pctDiff : {};
  const ni = pfSeries_(tr.ni);
  const niMonthly = ni.map((v, j) => (j === 0 ? v : (v === null || ni[j - 1] === null ? null : finRound2_(v - ni[j - 1]))));
  const label = billIsObj_(src.assessment) ? billStr_(src.assessment.label) : '';
  const lastLabel = billStr_(src.lastMonthLabel);
  return {
    state: 'ok', fy, period: billStr_(src.period), monthCount, monthLabels,
    lastMonthLabel: lastLabel || monthLabels[monthCount - 1] || '',
    revenue: pfTotals_(src.revenue), expense: pfTotals_(src.expense),
    netIncome: pfMoney_(src.netIncome, 'actual'), ebitda: pfMoney_(src.ebitda, 'actual'),
    niMargin: pfRound_(src.niMargin), assessment: label || null,
    revItems: pfItems_(src.revItems), expItems: pfItems_(src.expItems),
    trend: { revPlan: pfSeries_(tr.revPlan), revAct: pfSeries_(tr.revAct), expPlan: pfSeries_(tr.expPlan), expAct: pfSeries_(tr.expAct), ni },
    niMonthly,
    pctDiff: { rev: pfSeries_(pd.rev), exp: pfSeries_(pd.exp) },
  };
}

// DATA70 (finance workbook) proxy. Only the five parsed sections are cached; raw tables and other keys never are.
const FIN_FAILED = 'ดึงข้อมูลการเงินไม่สำเร็จ';

function d70Load_(svc) {
  const hit = cacheGetJson_(svc, 'up:D70');
  if (hit && hit.fin && hit.planfin && hit.tps && hit.risk && hit.uc && hit.fetchedAt) return hit;
  const body = upstreamQueryOk_(svc, 'D70', { action: 'all' }, FIN_FAILED);
  const fiscalYear = finFy_(body.fiscalYear);
  // A section without its own fy falls back to the workbook-level year, so the FY guards still work.
  const withFy = (sec) => (sec && (sec.state === 'ok' || sec.state === 'nodata') && sec.fy === null && typeof fiscalYear === 'number' ? { ...sec, fy: fiscalYear } : sec);
  const out = {
    fiscalYear,
    fin: withFy(finParse_(body.fin)),
    planfin: withFy(pfClean_(body.planfin)),
    tps: withFy(tpsParse_(body.tps)),
    risk: withFy(riskParse_(body.risk)),
    uc: withFy(ucParse_(body.uc, CONFIG.DMIS_HCODE, CONFIG.HOSPITAL_NAME.replace(/^รพ\.\s*/, ''))),
    fetchedAt: svc.clock.nowIso(),
  };
  try { cachePutJson_(svc, 'up:D70', out, CONFIG.UPSTREAM_TTL_SEC); } catch (e) { /* caching is best effort */ }
  return out;
}

function finErp_(params, ctx, svc) {
  billParseFy_(svc, params && params.fy);
  const loaded = d70Load_(svc);
  ctx.cachedAt = loaded.fetchedAt;
  return { fin: loaded.fin, planfin: loaded.planfin };
}

// Lets api errors propagate; the home summary catches them per card.
function finHomeCard_(svc, fy) {
  if (!billFyInRange_(svc, fy)) return { state: 'nodata' };
  const fin = d70Load_(svc).fin;
  if (fin.state === 'error') throw apiError_('UPSTREAM_FAILED', fin.message);
  if (fin.state !== 'ok' || (typeof fin.fy === 'number' && fin.fy !== fy)) return { state: 'nodata' };
  return {
    state: 'ok',
    badge: null,
    metrics: [
      { label: 'รายรับรวม', value: fin.overview.incTotal, unit: 'ล้านบาท', dp: 2 },
      { label: 'รายจ่ายรวม', value: fin.overview.expTotal, unit: 'ล้านบาท', dp: 2 },
    ],
  };
}
