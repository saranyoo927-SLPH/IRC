// IRIS report of the IP chart tracking page: the five tiles, the four charts and a month table, built from the same
// summary the page loaded (chart.summary) and the same month select. The selected month is followed, not ignored.
import { fmtNum } from '../../format.js';
import { CHART_COLORS } from '../../ui/charts.js';
import { chartKpiTiles, chartMonthSeries, chartHistSeries } from '../../views/chart-dashboard.js';
import { irisChart } from '../report.js';

const n = (v) => Number(v) || 0;
const pctText = (v) => (v === null ? '–' : v.toFixed(1));

// s is the chart.summary body; month is 'all' or a month name
export function chartIrisReport(s, month) {
  const stat = month === 'all' ? s.overall : (s.monthly || {})[month];
  const tiles = chartKpiTiles(stat).map((t) => ({ label: t.label, value: t.value, sub: t.sub }));
  const ms = chartMonthSeries(s.months, s.monthly, month);
  const hist = chartHistSeries(stat && stat.lateDaysDist);
  const share = stat ? n(stat.onTime) + n(stat.late) : 0;
  const charts = [];
  if (tiles.length) {
    charts.push(irisChart({ id: 'chart-bar', title: 'ส่งชาร์ตรายเดือน', type: 'group', stacked: true, unit: 'ราย', labels: ms.labels, datasets: [
      { label: 'ส่งแล้ว', data: ms.sent, color: CHART_COLORS[1] },
      { label: 'รอส่ง (ยังไม่เกินกำหนด)', data: ms.waiting, color: CHART_COLORS[2] },
      { label: 'ค้างส่ง', data: ms.overdue, color: CHART_COLORS[3] }] }));
    if (share > 0) {
      charts.push(irisChart({ id: 'chart-pie', title: 'ส่งทันเวลา / ชาร์ตช้า', type: 'doughnut', labels: ['ส่งทันเวลา', 'ชาร์ตช้า'], datasets: [
        { label: 'ชาร์ต', data: [n(stat.onTime), n(stat.late)], colors: [CHART_COLORS[0], CHART_COLORS[3]] }] }));
    }
    charts.push(irisChart({ id: 'chart-pct', title: 'สัดส่วนส่งทันเวลารายเดือน (%)', type: 'group', stacked: true, unit: '%', labels: ms.labels, datasets: [
      { label: 'ส่งทันเวลา (%)', data: ms.onTimePct, color: CHART_COLORS[0] },
      { label: 'ชาร์ตช้า (%)', data: ms.latePct, color: CHART_COLORS[3] }] }));
    if (hist.labels.length) {
      charts.push(irisChart({ id: 'chart-hist', title: 'จำนวนวันที่เกินกำหนด', type: 'bar', unit: 'ราย', labels: hist.labels, datasets: [
        { label: 'จำนวนชาร์ต', data: hist.values, color: CHART_COLORS[4] }] }));
    }
  }
  return {
    title: 'ติดตามชาร์ต IP',
    shortName: 'ชาร์ตIP',
    tiles,
    charts,
    tables: [{
      title: 'รายเดือน',
      columns: ['เดือน', 'ส่งแล้ว', 'รอส่ง', 'ค้างส่ง', 'ส่งทันเวลา (%)'],
      rows: ms.labels.map((m, i) => [String(m), fmtNum(ms.sent[i]), fmtNum(ms.waiting[i]), fmtNum(ms.overdue[i]), pctText(ms.onTimePct[i])]),
      moreHref: '#/chart',
    }],
  };
}
