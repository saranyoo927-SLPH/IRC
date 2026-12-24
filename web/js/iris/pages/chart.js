// IRIS report of the IP chart tracking page: the five tiles, the four charts and a month table, built from the same
// summary the page loaded (chart.summary) and the same month select. The selected month is followed, not ignored.
// A doughnut or histogram with nothing to draw is named with "no data", as its card on the page is.
import { fmtNum } from '../../format.js';
import { chartKpiTiles, chartMonthSeries, chartHistSeries, chartBarSeries, chartPctSeries, CHART_PIE, CHART_HIST } from '../../views/chart-dashboard.js';
import { irisChart, irisEmptyChart } from '../report.js';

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
    charts.push(irisChart({ id: 'chart-bar', title: 'ส่งชาร์ตรายเดือน', type: 'group', stacked: true, unit: 'ราย', labels: ms.labels, datasets: chartBarSeries(ms) }));
    charts.push(share > 0
      ? irisChart({ id: 'chart-pie', title: CHART_PIE.title, type: 'doughnut', labels: CHART_PIE.labels, datasets: [
        { label: 'ชาร์ต', data: [n(stat.onTime), n(stat.late)], colors: CHART_PIE.colors }] })
      : irisEmptyChart(CHART_PIE.title));
    charts.push(irisChart({ id: 'chart-pct', title: 'สัดส่วนส่งทันเวลารายเดือน (%)', type: 'group', stacked: true, unit: '%', labels: ms.labels, datasets: chartPctSeries(ms) }));
    charts.push(hist.labels.length
      ? irisChart({ id: 'chart-hist', title: CHART_HIST.title, type: 'bar', unit: 'ราย', labels: hist.labels, datasets: [
        { label: CHART_HIST.label, data: hist.values, color: CHART_HIST.color }] })
      : irisEmptyChart(CHART_HIST.title));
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
