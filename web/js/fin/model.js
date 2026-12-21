// Pure logic for the FIN finance-plan page. Input is the whitelisted FinOut from erp.fin (million baht).
const NF = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const arr = (v) => (Array.isArray(v) ? v : []);
export const round2 = (x) => Math.round(x * 100) / 100;
const MINUS = '\u2212';

export const FIN_TABS = [
  { key: 'ov', label: 'ภาพรวม' },
  { key: 'income', label: 'วิเคราะห์รายรับ' },
  { key: 'expense', label: 'วิเคราะห์รายจ่าย' },
  { key: 'balance', label: 'ดุลรายรับ–รายจ่าย' },
  { key: 'cash', label: 'เงินคงเหลือ' },
];

export const finTabOf = (query) => {
  const t = query && typeof query.tab === 'string' ? query.tab : '';
  return FIN_TABS.some((x) => x.key === t) ? t : 'ov';
};

// Million baht, always two decimals; null/unknown = dash.
export const fmtM = (v) => (isNum(v) ? NF.format(v) : '—');
const signed = (v) => (v < 0 ? MINUS : '+') + fmtM(Math.abs(v));
const pctText = (p) => (isNum(p) ? p.toFixed(1) : null);

const ov = (f) => (f && f.overview) || {};
const ch = (f) => (f && f.charts) || {};

export function finTiles(f) {
  const o = ov(f);
  const mc = f.monthCount;
  const ip = pctText(o.incPctYear);
  const ep = pctText(o.expPctYear);
  // Accumulated plan stays visible when the full-year share is unknown; a plan of 0 or none is not shown.
  const planSub = (accum, p) => {
    const parts = [];
    if (isNum(accum) && accum > 0) parts.push('แผนสะสม ' + fmtM(accum) + ' ลบ.');
    if (p !== null) parts.push(p + '% ของแผนปี');
    return parts.length ? parts.join(' · ') : '—';
  };
  const bal = o.balTotal;
  return [
    { icon: 'wallet', st: ip === null ? 'none' : o.incPctYear >= 40 ? 'ok' : 'warn', label: 'รายรับรวม ' + mc + ' เดือน',
      value: fmtM(o.incTotal) + ' ล้านบาท', sub: planSub(o.incPlanAccum, ip) },
    { icon: 'receipt', st: ep === null ? 'none' : o.expPctYear > 50 ? 'bad' : 'warn', label: 'รายจ่ายรวม ' + mc + ' เดือน',
      value: fmtM(o.expTotal) + ' ล้านบาท', sub: planSub(o.expPlanAccum, ep) },
    { icon: 'activity', st: !isNum(bal) ? 'none' : bal >= 0 ? 'ok' : 'bad', label: 'ดุลสะสม',
      value: isNum(bal) ? signed(bal) + ' ล้านบาท' : '—', sub: !isNum(bal) ? '—' : bal >= 0 ? 'รายรับมากกว่ารายจ่าย' : 'รายจ่ายมากกว่ารายรับ' },
    { icon: 'banknote', st: 'info', label: 'เงินคงเหลือ ' + f.lastMonthLabel,
      value: isNum(o.cashTotal) ? fmtM(o.cashTotal) + ' ล้านบาท' : '—',
      sub: 'ออมทรัพย์ ' + fmtM(o.cashSavings) + ' ลบ. + ฝากคลัง ' + fmtM(o.cashTreasury) + ' ลบ.' },
  ];
}

const maxAt = (a) => {
  let best = -1;
  arr(a).forEach((v, i) => { if (isNum(v) && (best < 0 || v > a[best])) best = i; });
  return best;
};

export function finInsights(f) {
  const o = ov(f);
  const c = ch(f);
  const labels = arr(f.monthLabels);
  let insOv = null;
  if (isNum(o.balTotal)) {
    insOv = o.balTotal < 0
      ? { tone: 'warn', strong: 'รายจ่ายสูงกว่ารายรับสะสม ' + fmtM(Math.abs(o.balTotal)) + ' ล้านบาท',
        text: o.deficitMonths > 0 ? 'ใน ' + f.monthCount + ' เดือนมีเดือนรายจ่ายสูงกว่ารายรับ ' + o.deficitMonths + ' เดือน' : '' }
      : { tone: 'good', strong: 'รายรับสูงกว่ารายจ่ายสะสม ' + fmtM(o.balTotal) + ' ล้านบาท', text: '' };
  }
  let income = null;
  const iu = maxAt(c.incUC);
  if (iu >= 0 && isNum(c.incPlanMonthly) && c.incPlanMonthly > 0) {
    const pct = Math.round((c.incUC[iu] - c.incPlanMonthly) / c.incPlanMonthly * 100);
    if (pct > 50) income = { tone: 'warn', strong: labels[iu] + ' รายรับ UC สูงผิดปกติ ' + fmtM(c.incUC[iu]) + ' ล้านบาท', text: 'เทียบแผนรายเดือน ' + fmtM(c.incPlanMonthly) + ' ลบ. (+' + pct + '%)' };
  }
  let expense = null;
  const id = maxAt(c.expDrug);
  if (id >= 0 && c.expDrug[id] > 5) expense = { tone: 'warn', strong: 'ค่ายา ' + labels[id] + ' สูง ' + fmtM(c.expDrug[id]) + ' ล้านบาท', text: '' };
  let cash = null;
  if (isNum(o.obligation) && o.obligation > 0 && isNum(o.cashTotal) && isNum(o.netCash)) {
    cash = { tone: o.netCash < 0 ? 'warn' : 'good',
      strong: 'เงินคงเหลือ ' + f.lastMonthLabel + ' = ' + fmtM(o.cashTotal) + ' ลบ. แต่ภาระผูกพัน ' + fmtM(o.obligation) + ' ลบ.',
      text: 'สุทธิ = ' + (o.netCash < 0 ? MINUS : '') + fmtM(Math.abs(o.netCash)) + ' ลบ.' };
  }
  return { ov: insOv, income, expense, cash };
}

export function finBalanceCards(f) {
  const cards = arr(f.balanceCards);
  return cards.map((c, i) => {
    const v = c.value;
    const last = i === cards.length - 1;
    const good = isNum(v) && v >= 0;
    return { label: c.label, value: isNum(v) ? (v < 0 ? MINUS : '+') + fmtM(Math.abs(v)) + ' M฿' : '—',
      st: !isNum(v) ? 'none' : v >= 0 ? 'ok' : v > -2 ? 'warn' : 'bad',
      pill: last ? (good ? 'เกินดุล' : 'ต้องติดตาม') : (good ? 'บวก ✓' : 'ลบ ✗') };
  });
}

export function finCumulative(f) {
  const c = ch(f);
  const run = (a) => { let s = 0; return arr(a).map((v) => { s += isNum(v) ? v : 0; return round2(s); }); };
  return { inc: run(c.incTotal), exp: run(c.expTotal) };
}

// Legacy palettes and chart-name shortening (Super-ERP finance tab).
export const FIN_DETAIL = {
  incOps: { palette: ['#10b981', '#059669', '#34d399', '#6ee7b7', '#a7f3d0', '#064e3b', '#047857', '#0d9488', '#14b8a6'],
    label: (n) => String(n).replace('รายรับค่ารักษาพยาบาล', '').replace('สำหรับโครงการสุขภาพถ้วนหน้า ', '').trim() || String(n) },
  incOther: { palette: ['#8b5cf6', '#a78bfa', '#c4b5fd', '#7c3aed', '#6d28d9', '#5b21b6'],
    label: (n) => String(n).replace('รายรับ', '').trim() || String(n) },
  expPers: { palette: ['#f97316', '#fb923c', '#fdba74', '#ea580c', '#c2410c', '#9a3412', '#fed7aa', '#ffedd5', '#fff7ed', '#7c2d12', '#431407'], label: (n) => String(n).substring(0, 25) },
  expOps: { palette: ['#ef4444', '#f87171', '#fca5a5', '#dc2626', '#b91c1c', '#991b1b', '#fecaca', '#fee2e2', '#7f1d1d', '#450a0a', '#f43f5e'], label: (n) => String(n).substring(0, 20) },
  expInvest: { palette: ['#3b82f6', '#60a5fa', '#93c5fd', '#2563eb', '#1d4ed8', '#1e40af', '#bfdbfe', '#dbeafe'], label: (n) => String(n).substring(0, 25) },
  expOther: { palette: ['#64748b', '#94a3b8', '#cbd5e1', '#475569', '#334155', '#1e293b'], label: (n) => String(n).substring(0, 25) },
};

export const finDetailSeries = (list, palette, labelFn) => arr(list).map((it, i) => ({
  label: labelFn(it.name), data: arr(it.monthly), color: palette[i % palette.length],
}));

// Drawing inputs per canvas id for a tab: { type, labels, series, options, mean }. mean = plan-average line value or null (only when a real plan > 0).
const GREEN = '#10b981', RED = '#f43f5e', BAD = '#ef4444', INDIGO = '#6366f1', AMBER = '#f59e0b', SLATE = '#94a3b8';
const UNIT = ' ลบ.';
export function finChartSpecs(f, tab) {
  const c = ch(f);
  const labels = arr(f && f.monthLabels);
  const mean = isNum(c.incPlanMonthly) && c.incPlanMonthly > 0 ? c.incPlanMonthly : null;
  const balColors = (a) => arr(a).map((v) => (v >= 0 ? GREEN : BAD));
  const bar = (series, options = {}, m = null) => ({ type: 'bar', labels, series, options: { yUnit: UNIT, ...options }, mean: m });
  const detail = (list, key) => bar(finDetailSeries(list, FIN_DETAIL[key].palette, FIN_DETAIL[key].label), { stacked: true });
  const specs = {};
  if (tab === 'ov') {
    specs.fin_bar = bar([{ label: 'รายรับ', data: c.incTotal, color: GREEN }, { label: 'รายจ่าย', data: c.expTotal, color: RED }], {}, mean);
    specs.fin_bal = bar([{ label: 'ดุล', data: c.balance, colors: balColors(c.balance) }]);
    const cum = finCumulative(f);
    specs.fin_cumulative = { type: 'line', labels, options: { yUnit: UNIT }, mean: null,
      series: [{ label: 'รายรับสะสม', data: cum.inc, color: GREEN }, { label: 'รายจ่ายสะสม', data: cum.exp, color: RED }] };
  } else if (tab === 'income') {
    specs.fin_inc = bar([{ label: 'UC สปสช.', data: c.incUC, color: GREEN }, { label: 'เบิกจ่ายตรง', data: c.incCBC, color: INDIGO },
      { label: 'ค่ารักษาอื่น', data: c.incSVC, color: AMBER }, { label: 'รายรับอื่น', data: c.incOther, color: SLATE }], {}, mean);
    specs.fin_inc_ops = detail(c.incOpsDetail, 'incOps');
    specs.fin_inc_other = detail(c.incOtherDetail, 'incOther');
  } else if (tab === 'expense') {
    specs.fin_expStack = bar([{ label: 'บุคลากร', data: c.expPers, color: '#f97316' }, { label: 'ยา', data: c.expDrug, color: BAD },
      { label: 'วัสดุการแพทย์', data: c.expMed, color: '#f87171' }, { label: 'อื่นๆ', data: c.expOther, color: SLATE }], { stacked: true });
    specs.fin_exp_pers = detail(c.expPersDetail, 'expPers');
    specs.fin_exp_ops = detail(c.expOpsDetail, 'expOps');
    specs.fin_exp_invest = detail(c.expInvestDetail, 'expInvest');
    specs.fin_exp_other = detail(c.expOtherDetail, 'expOther');
  } else if (tab === 'balance') {
    specs.fin_bal_compare = bar([{ label: 'รายรับ', data: c.incTotal, color: GREEN }, { label: 'รายจ่าย', data: c.expTotal, color: RED }]);
    specs.fin_bal_bar = bar([{ label: 'ดุล (รายรับ−รายจ่าย)', data: c.balance, colors: balColors(c.balance) }]);
  } else if (tab === 'cash' && arr(c.cashTotal).some(isNum)) {
    specs.fin_cash = { type: 'line', labels, options: { yUnit: UNIT }, mean: null, series: [{ label: 'เงินคงเหลือ', data: c.cashTotal, color: INDIGO }] };
  }
  return specs;
}
