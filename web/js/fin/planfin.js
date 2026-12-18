// Pure logic for the PlanFin page. Input is the whitelisted PfOut from erp.fin (million baht, absent = null).
import { fmtM, isNum, arr, round2 } from './model.js';

const round1 = (x) => Math.round(x * 10) / 10;

export const PF_TABS = [
  { key: 'ov', label: 'ภาพรวม' },
  { key: 'rev', label: 'วิเคราะห์รายได้' },
  { key: 'exp', label: 'วิเคราะห์ค่าใช้จ่าย' },
  { key: 'assess', label: 'ผลประเมิน' },
];

export const pfTabOf = (query) => {
  const t = query && typeof query.tab === 'string' ? query.tab : '';
  return PF_TABS.some((x) => x.key === t) ? t : 'ov';
};

const sec = (p, k) => (p && p[k]) || {};
const sub = (a, b) => (isNum(a) && isNum(b) ? round2(a - b) : null);
const pctVs = (actual, plan) => (isNum(actual) && isNum(plan) && plan > 0 ? round2((actual - plan) / plan * 100) : null);

export function pfDerived(p) {
  const rev = sec(p, 'revenue');
  const exp = sec(p, 'expense');
  const niPlan = sub(rev.planMonth, exp.planMonth);
  const ni = p && p.netIncome;
  const niDiffPct = isNum(ni) && isNum(niPlan) && niPlan !== 0 ? round1((ni - niPlan) / Math.abs(niPlan) * 100) : null;
  let margin = null;
  if (p && isNum(p.niMargin)) margin = p.niMargin;
  else if (isNum(ni) && isNum(rev.actual) && rev.actual > 0) margin = round1(ni / rev.actual * 100);
  // The section pct (computed from raw baht by the hub, as legacy did) wins over a recomputation from rounded millions.
  const pctOf = (s) => (isNum(s.pct) ? s.pct : pctVs(s.actual, s.planMonth));
  return { revPct: pctOf(rev), expPct: pctOf(exp), niPlan, niDiffPct, margin, expSaved: sub(exp.planMonth, exp.actual) };
}

const pctStr = (v, d) => (v < 0 ? '' : '+') + Math.abs(v).toFixed(d);
const dirText = (v, d) => (!isNum(v) ? '' : (v >= 0 ? '▲ ' : '▼ ') + pctStr(v, d) + '% vs แผน');
const ml = (v) => (isNum(v) ? fmtM(v) + ' ลบ.' : '—');
const mv = (v) => (isNum(v) ? fmtM(v) + ' ล้านบาท' : '—');

export function pfTiles(p) {
  const d = pfDerived(p);
  const rev = sec(p, 'revenue');
  const exp = sec(p, 'expense');
  const expDir = !isNum(d.expPct) ? '' : d.expPct <= 0 ? '▼ ประหยัด ' + Math.abs(d.expPct).toFixed(2) + '%' : '▲ เกิน +' + d.expPct.toFixed(2) + '%';
  const niDir = !isNum(d.niDiffPct) ? '' : (d.niDiffPct >= 0 ? '▲ ' : '▼ ') + pctStr(d.niDiffPct, 1) + '% vs แผน';
  const join = (...a) => a.filter(Boolean).join(' · ');
  const ni = p && p.netIncome;
  return [
    { icon: 'wallet', label: 'รายได้สะสม', value: mv(rev.actual), st: !isNum(d.revPct) ? 'none' : d.revPct >= -5 ? 'ok' : 'warn',
      sub: join('แผน ' + ml(rev.planMonth) + ' · ปี ' + ml(rev.planYear), dirText(d.revPct, 2)) },
    { icon: 'receipt', label: 'ค่าใช้จ่ายสะสม', value: mv(exp.actual), st: !isNum(d.expPct) ? 'none' : d.expPct <= 5 ? 'ok' : 'bad',
      sub: join('แผน ' + ml(exp.planMonth) + ' · ปี ' + ml(exp.planYear), expDir) },
    { icon: 'activity', label: 'กำไรสุทธิ (NI)', value: mv(ni), st: !isNum(ni) ? 'none' : !isNum(d.niDiffPct) ? 'info' : d.niDiffPct >= 0 ? 'ok' : 'warn',
      sub: join('แผน ' + ml(d.niPlan), niDir) },
    { icon: 'banknote', label: 'EBITDA', value: mv(p && p.ebitda), st: isNum(p && p.ebitda) ? 'info' : 'none', sub: 'สะสมถึง ' + ((p && p.lastMonthLabel) || '—') },
    { icon: 'clipboard-check', label: 'ผลประเมิน PlanFin', value: (p && p.assessment) || '—', st: p && p.assessment ? 'info' : 'none', sub: 'ตามเกณฑ์ของต้นทาง' },
    { icon: 'percent', label: 'NI Margin', value: isNum(d.margin) ? d.margin + '%' : '—', st: isNum(d.margin) ? 'info' : 'none',
      sub: 'NI ' + fmtM(ni) + ' / รายได้ ' + fmtM(rev.actual) },
  ];
}

export function pfInsight(p) {
  const ni = p && p.netIncome;
  if (!isNum(ni)) return null;
  const s = pfDerived(p).expSaved;
  const text = !isNum(s) ? '' : s >= 0 ? 'ค่าใช้จ่ายประหยัด ' + fmtM(s) + ' ลบ.' : 'ค่าใช้จ่ายเกิน ' + fmtM(Math.abs(s)) + ' ลบ.';
  return { tone: ni >= 0 ? 'good' : 'warn', strong: 'NI สะสม ' + fmtM(ni) + ' ล้านบาท', text };
}

const statusOf = (pct) => (!isNum(pct) ? '—' : pct >= 0 ? 'สูงกว่า' : pct >= -5 ? 'ใกล้เคียง' : 'ต่ำกว่า');
// Status -> state colour used by tiles and badges ('bad' maps to badge-error in the view).
const pfStOf = (pct) => (!isNum(pct) ? 'none' : pct >= 0 ? 'ok' : pct >= -5 ? 'warn' : 'bad');

export function pfRevKpis(p) {
  const items = arr(p && p.revItems);
  if (!items.length) return [];
  const rev = sec(p, 'revenue');
  const revPct = pfDerived(p).revPct;
  let top = null;
  let low = null;
  for (const it of items) {
    if (isNum(it.actual) && (!top || it.actual > top.actual)) top = it;
    if (isNum(it.pct) && (!low || it.pct < low.pct)) low = it;
  }
  return [
    { icon: 'wallet', label: 'รวมรายได้ทั้งหมด', value: mv(rev.actual), st: pfStOf(revPct), sub: [ 'แผนสะสม ' + ml(rev.planMonth), dirText(revPct, 2)].filter(Boolean).join(' · ') },
    { icon: 'banknote', label: 'รายได้สูงสุด', value: top ? mv(top.actual) : '—', st: top ? 'ok' : 'none', sub: top ? top.name : '—' },
    { icon: 'activity', label: 'ต่ำกว่าแผนมากสุด', value: low ? low.pct.toFixed(2) + '%' : '—', st: low ? (low.pct >= -5 ? 'warn' : 'bad') : 'none', sub: low ? low.name : '—' },
  ];
}

export const pfItemRows = (items) => arr(items).map((it) => ({
  name: it.name, planYear: it.planYear ?? null, planMonth: it.planMonth ?? null, actual: it.actual ?? null,
  diff: sub(it.actual, it.planMonth), pct: isNum(it.pct) ? it.pct : null, status: statusOf(it.pct),
}));

// Total row: the section totals (as legacy "รวม" rows and tiles), falling back to item sums only for a missing section value.
// Item-sum fallbacks give no diff/pct when any item lacks that value; no items = null.
export function pfTotalRow(items, section, label = 'รวม') {
  const list = arr(items);
  if (!list.length) return null;
  const s = section || {};
  const val = (k) => {
    if (isNum(s[k])) return { v: s[k], sec: true, whole: true };
    const v = list.filter((i) => isNum(i[k]));
    return { v: v.length ? round2(v.reduce((t, i) => t + i[k], 0)) : null, sec: false, whole: list.every((i) => isNum(i[k])) };
  };
  const py = val('planYear'), pm = val('planMonth'), ac = val('actual');
  // A diff only compares like with like: both from the section, or both from complete item sums.
  const diff = pm.sec === ac.sec && pm.whole && ac.whole ? sub(ac.v, pm.v) : null;
  const pct = isNum(s.pct) ? s.pct : (diff !== null ? pctVs(ac.v, pm.v) : null);
  return { name: label, planYear: py.v, planMonth: pm.v, actual: ac.v, diff, pct, status: statusOf(pct) };
}

export const pfFundCards = (items) => arr(items).map((it) => {
  const pct = isNum(it.pct) ? it.pct : null;
  const ok = isNum(it.actual) && isNum(it.planMonth) && it.planMonth > 0;
  return { name: it.name, pct, planMonth: it.planMonth ?? null, actual: it.actual ?? null, diff: sub(it.actual, it.planMonth),
    barPct: ok ? Math.min(it.actual / it.planMonth * 100, 100) : null, st: pfStOf(pct) };
});

const GREEN = '#10b981', RED = '#f43f5e', BAD = '#ef4444', INDIGO = '#6366f1', AMBER = '#f59e0b', SLATE = '#94a3b8';
const PIE = ['#14776f', '#34b26a', '#ffb340', '#ff6f8b', '#5bb8d6', '#6366f1', '#8b5cf6', '#f97316', '#64748b', '#0d9488'];
const UNIT = ' ลบ.';
const numsAll = (a) => arr(a).map((v) => (isNum(v) ? v : null));

// What to draw per canvas id for a tab: { type, labels, series | values/colors, options }. Null values stay null (never drawn).
export function pfChartSpecs(p, tab) {
  const mcRaw = p && p.monthCount;
  const all = arr(p && p.monthLabels);
  const mc = Number.isInteger(mcRaw) && mcRaw >= 1 && mcRaw <= 12 ? mcRaw : all.length;
  const labels = all.slice(0, mc);
  const nums = (a) => numsAll(a).slice(0, mc);
  const t = (p && p.trend) || {};
  const specs = {};
  if (tab === 'ov') {
    specs.pf_trend = { type: 'line', labels, options: { yUnit: UNIT }, series: [
      { label: 'รายได้แผนสะสม', data: nums(t.revPlan), color: GREEN, dash: [6, 3] }, { label: 'รายได้จริงสะสม', data: nums(t.revAct), color: GREEN },
      { label: 'ค่าใช้จ่ายแผนสะสม', data: nums(t.expPlan), color: RED, dash: [6, 3] }, { label: 'ค่าใช้จ่ายจริงสะสม', data: nums(t.expAct), color: RED }] };
    const ni = nums(p && p.niMonthly);
    specs.pf_ni = { type: 'bar', labels, options: { yUnit: UNIT }, series: [{ label: 'NI รายเดือน', data: ni, colors: ni.map((v) => (v !== null && v < 0 ? BAD : GREEN)) }] };
  } else if (tab === 'rev') {
    const items = arr(p && p.revItems).filter((i) => isNum(i.actual) && i.actual > 0);
    specs.pf_pie = { type: 'doughnut', labels: items.map((i) => i.name), values: items.map((i) => i.actual), colors: items.map((_, i) => PIE[i % PIE.length]) };
  } else if (tab === 'exp') {
    const items = arr(p && p.expItems);
    specs.pf_exp = { type: 'bar', labels: items.map((i) => i.name), options: { yUnit: UNIT }, series: [
      { label: 'แผนสะสม', data: items.map((i) => (isNum(i.planMonth) ? i.planMonth : null)), color: INDIGO },
      { label: 'ผลจริง', data: items.map((i) => (isNum(i.actual) ? i.actual : null)),
        colors: items.map((i) => (isNum(i.actual) && isNum(i.planMonth) && i.actual > i.planMonth ? BAD : GREEN)) }] };
  } else if (tab === 'assess') {
    const pd = (p && p.pctDiff) || {};
    const th = (v) => labels.map(() => v);
    specs.pf_revpct = { type: 'line', labels, options: { yUnit: '%' }, series: [
      { label: 'รายได้ต่างจากแผน', data: nums(pd.rev), color: GREEN }, { label: 'เกณฑ์ −5%', data: th(-5), color: AMBER, dash: [6, 3], ref: true }] };
    specs.pf_exppct = { type: 'line', labels, options: { yUnit: '%' }, series: [
      { label: 'ค่าใช้จ่ายต่างจากแผน', data: nums(pd.exp), color: RED }, { label: 'เกณฑ์ +5%', data: th(5), color: SLATE, dash: [6, 3], ref: true }] };
  }
  return specs;
}

// True when a chart spec has at least one numeric value to draw (threshold reference lines do not count).
export const pfSpecHasData = (spec) => !!spec && (spec.type === 'doughnut'
  ? arr(spec.values).some(isNum)
  : arr(spec.series).some((x) => !x.ref && arr(x.data).some(isNum)));
