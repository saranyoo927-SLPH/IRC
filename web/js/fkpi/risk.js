// Pure logic for the Risk Score page. Input is the whitelisted RiskOut from erp.fkpi.
import { GREEN, RED, INDIGO, SLATE, fmtVal, isNum } from './common.js';
import { arr, fmtM } from '../fin/model.js';

export const RISK_TABS = [
  { key: 'ov', label: 'ภาพรวม' },
  { key: 'liq', label: 'Liquidity Ratios' },
  { key: 'nwc', label: 'NWC & เงินบำรุง' },
  { key: 'ebitda', label: 'EBITDA & NI' },
  { key: 'year', label: 'แนวโน้มรายปี' },
];

export const riskTabOf = (query) => {
  const t = query && typeof query.tab === 'string' ? query.tab : '';
  return RISK_TABS.some((x) => x.key === t) ? t : 'ov';
};

export const RISK_LABELS = ['', 'ดีมาก', 'ดี', 'พอใช้', 'เสี่ยง', 'เสี่ยงสูง', 'วิกฤต'];
export const RISK_BENCH = { currentRatio: 1.5, quickRatio: 1.0, cashRatio: 0.8 };
export const RISK_COLORS = ['', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#ef4444', '#7c3aed'];
const CASH_COLOR = '#f97316';
const RATIOS = [['currentRatio', 'Current Ratio', 'CR'], ['quickRatio', 'Quick Ratio', 'QR'], ['cashRatio', 'Cash Ratio', 'Cash']];

export const riskSt = (score) => (!isNum(score) ? 'none' : score <= 2 ? 'ok' : score === 3 ? 'warn' : 'bad');

const monthly = (r) => arr(r && r.monthly);
const annual = (r) => arr(r && r.annual);
const scored = (r) => monthly(r).filter((m) => isNum(m.riskScore));
const colorOfScore = (s) => (isNum(s) && RISK_COLORS[s] ? RISK_COLORS[s] : SLATE);
const signColor = (v) => (!isNum(v) ? SLATE : v >= 0 ? GREEN : RED);

const signTile = (icon, label, v) => ({
  icon, label, value: isNum(v) ? fmtM(v) + ' ลบ.' : '—', sub: isNum(v) ? (v >= 0 ? 'เป็นบวก' : 'ติดลบ') : '', st: isNum(v) ? (v >= 0 ? 'ok' : 'bad') : 'none',
});

export function riskTiles(r) {
  const rows = monthly(r);
  const row = (r && r.latest) || rows[rows.length - 1] || {};
  const mo = row.month || '—';
  const s = row.riskScore;
  const has = isNum(s) && !!RISK_LABELS[s];
  const tiles = [{ icon: 'shield-check', label: 'Risk Score ล่าสุด (' + mo + ')', value: has ? s + ' / 6' : '—', sub: has ? 'ระดับ ' + s + ' = ' + RISK_LABELS[s] : '', st: has ? riskSt(s) : 'none' }];
  for (const [key, name] of RATIOS) {
    const v = row[key];
    const bench = RISK_BENCH[key];
    tiles.push(isNum(v)
      ? { icon: 'percent', label: name + ' (' + mo + ')', value: fmtVal(v) + ' เท่า', sub: 'ค่ากลาง ' + bench.toFixed(1) + ' · ' + (v >= bench ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์'), st: v >= bench ? 'ok' : 'warn' }
      : { icon: 'percent', label: name + ' (' + mo + ')', value: '—', sub: '', st: 'none' });
  }
  tiles.push(signTile('wallet', 'NWC (' + mo + ')', row.nwc));
  tiles.push(signTile('banknote', 'เงินบำรุงคงเหลือสุทธิ (' + mo + ')', row.netCash));
  return tiles;
}

export function riskInsight(r, tab) {
  if (tab === 'ov') {
    const m = scored(r);
    if (!m.length) return null;
    const first = m[0].month || '—';
    const last = m[m.length - 1].month || '—';
    const tone = Math.max(...m.map((x) => x.riskScore)) <= 2 ? 'good' : 'warn';
    if (m.every((x) => x.riskScore === m[0].riskScore)) return { tone, strong: 'Risk Score ระดับ ' + m[0].riskScore + ' ทุกเดือน', text: first + '–' + last };
    return { tone, strong: 'Risk Score ' + first + '–' + last, text: m.map((x) => (x.month || '—') + '=' + x.riskScore).join(', ') };
  }
  if (tab === 'liq') {
    const parts = [];
    let allPass = true;
    for (const [key, name] of RATIOS) {
      const vals = monthly(r).map((m) => m[key]).filter(isNum);
      if (!vals.length) continue;
      const bench = RISK_BENCH[key].toFixed(1);
      const low = vals.filter((v) => v < RISK_BENCH[key]).length;
      if (low) allPass = false;
      parts.push(low === 0 ? name + ' ผ่านเกณฑ์ทุกเดือน' : low === vals.length ? name + ' ต่ำกว่าค่ากลาง ' + bench + ' ทุกเดือน' : name + ' ต่ำกว่าค่ากลาง ' + bench + ' ' + low + ' จาก ' + vals.length + ' เดือน');
    }
    return parts.length ? { tone: allPass && parts.length === RATIOS.length ? 'good' : 'warn', strong: 'สภาพคล่องเทียบค่ากลาง', text: parts.join(' · ') } : null;
  }
  return null;
}

export function riskChartSpecs(r, tab) {
  const m = monthly(r);
  const labels = m.map((x) => x.month);
  const col = (k) => m.map((x) => (isNum(x[k]) ? x[k] : null));
  const yrs = annual(r);
  const yLabels = yrs.map((y) => String(y.year));
  const ycol = (k) => yrs.map((y) => (isNum(y[k]) ? y[k] : null));
  if (tab === 'ov') {
    const specs = { risk_monthly: { type: 'bar', title: 'Risk Score รายเดือน', labels, series: [{ label: 'Risk Score', data: col('riskScore'), colors: m.map((x) => colorOfScore(x.riskScore)) }], options: { yMax: 6, yUnit: '' } } };
    if (yrs.length) specs.risk_yearly = { type: 'bar', title: 'Risk Score รายปี', labels: yLabels, series: [{ label: 'Risk Score', data: ycol('riskScore'), colors: yrs.map((y) => colorOfScore(y.riskScore)) }], options: { yMax: 6, yUnit: '' } };
    return specs;
  }
  if (tab === 'liq') {
    const ref = (label, v, color) => ({ label, data: m.map(() => v), ref: true, dash: [5, 4], color, pointRadius: 0 });
    return { risk_ratios: { type: 'line', title: 'Current / Quick / Cash Ratio รายเดือน', labels, series: [
      { label: 'Current Ratio', data: col('currentRatio'), color: INDIGO },
      { label: 'Quick Ratio', data: col('quickRatio'), color: GREEN },
      { label: 'Cash Ratio', data: col('cashRatio'), color: CASH_COLOR },
      ref('ค่ากลาง CR 1.5', RISK_BENCH.currentRatio, 'rgba(99,102,241,.4)'), ref('ค่ากลาง QR 1.0', RISK_BENCH.quickRatio, 'rgba(16,185,129,.4)'), ref('ค่ากลาง Cash 0.8', RISK_BENCH.cashRatio, 'rgba(249,115,22,.4)'),
    ], options: { yUnit: '' } } };
  }
  if (tab === 'nwc') {
    return {
      risk_nwc: { type: 'bar', title: 'NWC รายเดือน (ล้านบาท)', labels, series: [{ label: 'NWC', data: col('nwc'), colors: col('nwc').map(signColor) }], options: { yUnit: ' ลบ.' } },
      risk_netcash: { type: 'bar', title: 'เงินบำรุงคงเหลือสุทธิ (ล้านบาท)', labels, series: [{ label: 'เงินบำรุงคงเหลือสุทธิ', data: col('netCash'), colors: col('netCash').map(signColor) }], options: { yUnit: ' ลบ.' } },
    };
  }
  if (tab === 'ebitda') {
    return { risk_ebitda: { type: 'bar', title: 'EBITDA และ Ni+Dep รายเดือน (ล้านบาท)', labels, series: [{ label: 'EBITDA', data: col('ebitda'), color: GREEN }, { label: 'Ni+Dep', data: col('niDep'), color: INDIGO }], options: { yUnit: ' ลบ.' } } };
  }
  if (tab === 'year' && yrs.length) {
    return { risk_yrRatio: { type: 'line', title: 'Ratios รายปี', labels: yLabels, series: [
      { label: 'Current Ratio', data: ycol('currentRatio'), color: INDIGO },
      { label: 'Quick Ratio', data: ycol('quickRatio'), color: GREEN },
      { label: 'Cash Ratio', data: ycol('cashRatio'), color: CASH_COLOR },
    ], options: { yUnit: '' } } };
  }
  return {};
}
