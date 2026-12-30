import { html } from '../html.js';
import { api } from '../api.js';
import { cachedApi } from '../data-cache.js';
import { fmtDateTimeBE } from '../format.js';
import { barChart, chartRegistry, CHART_COLORS } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { createIcons } from '../icons.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { mountIris } from '../iris/controller.js';
import { instIrisReport } from '../iris/pages/inst.js';
import { instDashTiles, instShortLabel, instMonthLabel } from '../inst/calc.js';

const charts = chartRegistry();
let loadSeq = 0;

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid">${Array.from({ length: 4 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

const hasData = (d) => Array.isArray(d?.labels) && d.labels.length > 0 && Array.isArray(d?.data) && d.data.some((v) => Number(v) > 0);
const card = (title, id, label, ok) => html`<div class="card"><h2>${title}</h2>${ok
  ? html`<div class="chart-box"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div>`
  : html`<p class="muted">ยังไม่มีข้อมูล</p>`}</div>`;

export const TOPS = [
  ['topOpComp', 'inst-top-opc', 'Top 10 ยอดชดเชย OP', 'ยอดชดเชย (บาท)', CHART_COLORS[0], ' บาท'],
  ['topOpUsage', 'inst-top-opu', 'Top 10 ปริมาณการใช้ OP', 'จำนวนที่ใช้', CHART_COLORS[4], ' ชิ้น'],
  ['topIpComp', 'inst-top-ipc', 'Top 10 ยอดชดเชย IP', 'ยอดชดเชย (บาท)', CHART_COLORS[1], ' บาท'],
  ['topIpUsage', 'inst-top-ipu', 'Top 10 ปริมาณการใช้ IP', 'จำนวนที่ใช้', CHART_COLORS[2], ' ชิ้น'],
];

function drawBody(body, s) {
  charts.destroyAll();
  const m = s.monthly || {};
  const monthOk = Array.isArray(m.labels) && m.labels.length > 0 && [m.op, m.ip].some((a) => Array.isArray(a) && a.some((v) => Number(v) > 0));
  body.innerHTML = html`<div class="kpi-grid">${instDashTiles(s).map(tlmKpiTileHtml)}</div>
    ${card('แนวโน้มยอดชดเชยรายเดือน OP / IP', 'inst-month', 'กราฟแท่งยอดชดเชยรายเดือน OP และ IP', monthOk)}
    <div class="ar-grid">${TOPS.map(([key, id, title]) => card(title, id, 'กราฟแท่งแนวนอน ' + title, hasData(s[key])))}</div>`.toString();
  createIcons(body);
  const q = (id) => body.querySelector('#' + id);
  if (monthOk) {
    charts.track(barChart(q('inst-month'), { labels: m.labels.map(instMonthLabel), series: [
      { label: 'OP', data: m.op || [], color: CHART_COLORS[0] }, { label: 'IP', data: m.ip || [], color: CHART_COLORS[2] }] }));
  }
  for (const [key, id, , label, color, unit] of TOPS) {
    const d = s[key];
    if (!hasData(d)) continue;
    const c = charts.track(barChart(q(id), { labels: d.labels.map(instShortLabel), horizontal: true, yUnit: unit,
      series: [{ label, data: d.data, color }] }));
    if (c) {
      // Axis labels are cut; the tooltip title carries the full name.
      c.options.plugins.tooltip.callbacks.title = (items) => d.labels[items[0].dataIndex];
      c.update();
    }
  }
}

export async function mount(root) {
  charts.destroyAll();
  root.innerHTML = html`${pageHead({ eyebrow: 'ระบบงานอุปกรณ์และอวัยวะเทียม', title: 'อุปกรณ์/อวัยวะเทียม', desc: 'สรุปการใช้อุปกรณ์และยอดชดเชยผู้ป่วยนอก (OP) และผู้ป่วยใน (IP)',
    actions: html`<button class="btn" type="button" id="inst-refresh">รีเฟรช</button>` })}
    <p class="muted" id="inst-asof" aria-live="polite"></p>
    <div id="inst-body">${skeleton()}</div>`.toString();
  const body = root.querySelector('#inst-body');
  let current = null; // the summary on screen; null while loading or after a failure
  const iris = mountIris(root, {
    page: 'inst', href: '#/inst', params: () => (current ? { fy: 'all' } : null), scopeLabel: () => 'ข้อมูลล่าสุดจากระบบอุปกรณ์',
    asOfText: () => root.querySelector('#inst-asof')?.textContent || '', filterNote: () => '',
    report: () => (current ? instIrisReport(current) : null),
  });
  const refresh = root.querySelector('#inst-refresh');
  const load = async (call = api) => {
    const mine = ++loadSeq;
    refresh.disabled = true;
    current = null;
    iris.scopeChanged();
    try {
      const { data, meta } = await call('inst.dashboard', {}, { withMeta: true });
      if (mine !== loadSeq) return;
      root.querySelector('#inst-asof').textContent = meta?.cachedAt ? `ข้อมูลเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : '';
      if (!data?.summary) { charts.destroyAll(); body.innerHTML = html`<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`.toString(); iris.scopeChanged(); return; }
      drawBody(body, data.summary);
      current = data.summary;
      iris.scopeChanged();
    } catch (err) {
      if (mine !== loadSeq) return;
      charts.destroyAll();
      body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
      iris.scopeChanged();
    } finally { if (mine === loadSeq) refresh.disabled = false; }
  };
  refresh.addEventListener('click', () => load()); // always live
  await load(cachedApi);
}
