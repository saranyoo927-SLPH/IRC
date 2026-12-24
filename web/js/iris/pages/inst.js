// IRIS report of the equipment/prosthesis dashboard: the four tiles, the monthly trend, the top lists that have data
// and a month table, built from the same summary the page loaded (inst.dashboard). The page has no fiscal year.
import { fmtNum } from '../../format.js';
import { CHART_COLORS } from '../../ui/charts.js';
import { instDashTiles, instShortLabel, instMonthLabel } from '../../inst/calc.js';
import { TOPS } from '../../views/inst-dashboard.js';
import { irisChart } from '../report.js';

const n = (v) => Number(v) || 0;
const has = (d) => Array.isArray(d?.labels) && d.labels.length > 0 && Array.isArray(d?.data) && d.data.some((v) => n(v) > 0);

// s is the inst.dashboard summary (null when the page has no data)
export function instIrisReport(s) {
  const m = s?.monthly || {};
  const labels = (Array.isArray(m.labels) ? m.labels : []).map(instMonthLabel);
  const op = Array.isArray(m.op) ? m.op : [];
  const ip = Array.isArray(m.ip) ? m.ip : [];
  const charts = [];
  if (s && labels.length > 0 && [op, ip].some((a) => a.some((v) => n(v) > 0))) {
    charts.push(irisChart({ id: 'inst-month', title: 'แนวโน้มยอดชดเชยรายเดือน OP / IP', type: 'group', unit: 'บาท', labels, datasets: [
      { label: 'OP', data: op, color: CHART_COLORS[0] }, { label: 'IP', data: ip, color: CHART_COLORS[2] }] }));
  }
  for (const [key, id, title, label, color, unit] of TOPS) {
    const d = s?.[key];
    if (!has(d)) continue;
    charts.push(irisChart({ id, title, type: 'hbar', unit: unit.trim(), labels: d.labels.map(instShortLabel), datasets: [
      { label, data: d.data, color }] }));
  }
  return {
    title: 'อุปกรณ์/อวัยวะเทียม',
    shortName: 'อุปกรณ์',
    tiles: instDashTiles(s).map((t) => ({ label: t.label, value: t.value, sub: t.sub })),
    charts,
    tables: [{
      title: 'รายเดือน',
      columns: ['เดือน', 'OP ชดเชย (บาท)', 'IP ชดเชย (บาท)'],
      rows: labels.map((l, i) => [String(l), fmtNum(op[i]), fmtNum(ip[i])]),
      moreHref: '#/inst',
    }],
  };
}
