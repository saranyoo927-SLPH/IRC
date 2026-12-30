import { html, raw } from '../html.js';
import { cachedApi } from '../data-cache.js';
import { fmtNum } from '../format.js';
import { getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { barChart, doughnutChart, chartRegistry, CHART_COLORS } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { mountIris } from '../iris/controller.js';
import { chartIrisReport } from '../iris/pages/chart.js';
import { IRIS_NO_DATA } from '../iris/report.js';

const n = (v) => Number(v) || 0;

// Five tiles for one Stat. null (no data for the scope) gives no tiles: the page says "ยังไม่มีข้อมูล" instead of zeros.
export function chartKpiTiles(stat) {
  if (!stat || !(Number(stat.patients) > 0)) return [];
  return [
    { icon: 'users', st: 'info', label: 'ผู้ป่วยจำหน่าย', value: fmtNum(stat.patients), sub: 'ผู้ป่วยในที่จำหน่ายแล้ว' },
    { icon: 'calendar-check', st: 'info', label: 'ถึงกำหนดส่ง', value: fmtNum(stat.due), sub: 'ครบกำหนดส่งชาร์ต' },
    { icon: 'clock', st: 'warn', label: 'ยังไม่ถึงกำหนด', value: fmtNum(stat.notDue), sub: 'ยังอยู่ในเวลาส่ง' },
    { icon: 'check-circle', st: 'ok', label: 'ส่งแล้ว', value: fmtNum(stat.insSent), sub: 'ส่งชาร์ตให้ประกันแล้ว' },
    { icon: 'alert-triangle', st: n(stat.dueNotSent) > 0 ? 'bad' : 'ok', label: 'ค้างส่ง', value: fmtNum(stat.dueNotSent), sub: 'เกินกำหนดแต่ยังไม่ส่ง' },
  ];
}

// Series for the stacked bar (sent / waiting / overdue) and the on-time share chart of the selected month, or of every month.
// A month with no on-time + late count has no share (null: the bar is not drawn), never a made-up 0%.
export function chartMonthSeries(months, monthly, month) {
  const src = monthly && typeof monthly === 'object' ? monthly : {};
  const list = (month === 'all' ? (months || []) : [month]).filter((m) => Object.hasOwn(src, m));
  const out = { labels: list, sent: [], waiting: [], overdue: [], onTimePct: [], latePct: [] };
  for (const m of list) {
    const d = src[m] || {};
    out.sent.push(n(d.insSent));
    out.waiting.push(Math.max(n(d.patients) - n(d.insSent) - n(d.dueNotSent), 0));
    out.overdue.push(n(d.dueNotSent));
    const total = n(d.onTime) + n(d.late);
    const on = total > 0 ? Number(((n(d.onTime) / total) * 100).toFixed(1)) : null;
    out.onTimePct.push(on);
    out.latePct.push(on === null ? null : Number((100 - on).toFixed(1)));
  }
  return out;
}

// The series of the page's charts, shared with the IRIS report (iris/pages/chart.js) so both carry the same legend.
export const chartBarSeries = (ms) => [
  { label: 'ส่งแล้ว', data: ms.sent, color: CHART_COLORS[1] },
  { label: 'รอส่ง (ยังไม่เกินกำหนด)', data: ms.waiting, color: CHART_COLORS[2] },
  { label: 'ค้างส่ง', data: ms.overdue, color: CHART_COLORS[3] },
];
export const chartPctSeries = (ms) => [
  { label: 'ส่งทันเวลา (%)', data: ms.onTimePct, color: CHART_COLORS[0] },
  { label: 'ชาร์ตช้า (%)', data: ms.latePct, color: CHART_COLORS[3] },
];
export const CHART_PIE = { title: 'ส่งทันเวลา / ชาร์ตช้า', labels: ['ส่งทันเวลา', 'ชาร์ตช้า'], colors: [CHART_COLORS[0], CHART_COLORS[3]] };
export const CHART_HIST = { title: 'จำนวนวันที่เกินกำหนด', label: 'จำนวนชาร์ต', color: CHART_COLORS[4] };

// Histogram of days past due: labels 'n วัน' in numeric order.
export function chartHistSeries(dist) {
  const d = dist && typeof dist === 'object' ? dist : {};
  const keys = Object.keys(d).sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0));
  return { labels: keys.map((k) => `${k} วัน`), values: keys.map((k) => n(d[k])) };
}

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid">${Array.from({ length: 5 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

const noData = () => '<p class="muted">ยังไม่มีข้อมูล</p>';
// a chart with nothing to draw keeps its card and says so (the IRIS report says the same: IRIS_NO_DATA)
const emptyCard = (title) => html`<div class="card"><h2>${title}</h2><p class="muted">${IRIS_NO_DATA}</p></div>`;
const chartCard = (title, id, label) => html`<div class="card"><h2>${title}</h2><div class="chart-box" id="${id + '-box'}"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div></div>`;

const charts = chartRegistry();

function drawBody(body, s, month) {
  charts.destroyAll();
  const stat = month === 'all' ? s.overall : (s.monthly || {})[month];
  const tiles = chartKpiTiles(stat);
  if (!tiles.length) { body.innerHTML = html`<div class="card">${raw(noData())}</div>`.toString(); return; }
  const ms = chartMonthSeries(s.months, s.monthly, month);
  const hist = chartHistSeries(stat.lateDaysDist);
  const share = n(stat.onTime) + n(stat.late);
  body.innerHTML = html`<div class="kpi-grid">${tiles.map(tlmKpiTileHtml)}</div>
    ${chartCard('ส่งชาร์ตรายเดือน', 'chart-bar', 'กราฟแท่งซ้อนส่งแล้ว รอส่ง ค้างส่ง รายเดือน')}
    ${share > 0 ? chartCard(CHART_PIE.title, 'chart-pie', 'กราฟโดนัทส่งทันเวลาและชาร์ตช้า') : emptyCard(CHART_PIE.title)}
    ${chartCard('สัดส่วนส่งทันเวลารายเดือน (%)', 'chart-pct', 'กราฟแท่งร้อยละส่งทันเวลาและช้า รายเดือน')}
    ${hist.labels.length ? chartCard(CHART_HIST.title, 'chart-hist', 'กราฟแท่งจำนวนชาร์ตตามวันที่เกินกำหนด') : emptyCard(CHART_HIST.title)}`.toString();

  const hide = (id, c) => { if (!c) body.querySelector('#' + id + '-box')?.remove(); };
  const q = (id) => body.querySelector('#' + id);
  if (q('chart-bar')) {
    hide('chart-bar', charts.track(barChart(q('chart-bar'), { labels: ms.labels, stacked: true, series: chartBarSeries(ms), yUnit: '' })));
  }
  if (q('chart-pie')) hide('chart-pie', charts.track(doughnutChart(q('chart-pie'), { labels: CHART_PIE.labels, values: [n(stat.onTime), n(stat.late)], colors: CHART_PIE.colors })));
  if (q('chart-pct')) {
    hide('chart-pct', charts.track(barChart(q('chart-pct'), { labels: ms.labels, stacked: true, yMax: 100, yUnit: '%', series: chartPctSeries(ms) })));
  }
  if (q('chart-hist')) hide('chart-hist', charts.track(barChart(q('chart-hist'), { labels: hist.labels, yUnit: '', series: [{ label: CHART_HIST.label, data: hist.values, color: CHART_HIST.color }] })));
}

let loadSeq = 0;

export async function mount(root) {
  const fy = getFy() ?? currentFyBE();
  const seq = ++loadSeq;
  charts.destroyAll();
  root.innerHTML = html`${pageHead({ eyebrow: 'ระบบติดตาม Chart IP', title: `ติดตามชาร์ต IP · ปีงบ ${fy}`, desc: 'ติดตามการส่งชาร์ตผู้ป่วยในให้ทันเวลา' })}
    <div class="card"><div class="filters"><div class="field"><label for="c-month">เดือน</label><select id="c-month" disabled><option value="all">ทุกเดือน</option></select></div></div></div>
    <div id="chart-body">${skeleton()}</div>`.toString();
  const body = root.querySelector('#chart-body');
  const monthEl = root.querySelector('#c-month');
  let loaded = null; // the chart.summary body, once it is in
  const monthNow = () => monthEl.value || 'all';
  const iris = mountIris(root, {
    page: 'chart', href: '#/chart', params: () => (loaded ? (monthNow() === 'all' ? { fy } : { fy, month: monthNow() }) : null),
    scopeLabel: () => (monthNow() === 'all' ? `ปีงบ ${fy}` : `ปีงบ ${fy} · เดือน ${monthNow()}`),
    asOfText: () => '', filterNote: () => '',
    report: () => (loaded ? chartIrisReport(loaded, monthNow()) : null),
  });
  try {
    const s = await cachedApi('chart.summary', { fy });
    if (seq !== loadSeq) return;
    const months = Array.isArray(s.months) ? s.months : [];
    monthEl.innerHTML = html`<option value="all">ทุกเดือน</option>${months.map((m) => html`<option value="${m}">${m}</option>`)}`.toString();
    monthEl.disabled = false;
    loaded = s;
    monthEl.addEventListener('change', () => { drawBody(body, s, monthNow()); iris.scopeChanged(); });
    drawBody(body, s, 'all');
    iris.scopeChanged();
  } catch (err) {
    if (seq !== loadSeq) return;
    iris.scopeChanged();
    body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
}
