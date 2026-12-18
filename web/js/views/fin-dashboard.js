import { html } from '../html.js';
import { api } from '../api.js';
import { fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { barChart, lineChart, chartRegistry } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { createIcons } from '../icons.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { FIN_TABS, finTabOf, fmtM, finTiles, finInsights, finBalanceCards, finChartSpecs } from '../fin/model.js';
import { isNum, arr, noteHtml, insightHtml, chartCard, emptyCard, tabsHtml, skeleton, errorBox } from '../fin/parts.js';

const charts = chartRegistry();
let loadSeq = 0;
const AMBER = '#f59e0b';

const detailCard = (id, title, list) => (Array.isArray(list) && list.length ? chartCard(id, title, 'กราฟแท่งซ้อน' + title) : emptyCard(title));
// Canvas card only when the spec has something to draw.
const specCard = (f, tab, id, title, label) => (specHasData(finChartSpecs(f, tab)[id]) ? chartCard(id, title, label) : emptyCard(title));
const specHasData = (spec) => !!spec && spec.series.some((x) => arr(x.data).some(isNum));

const balanceCardsHtml = (cards) => html`<div class="kpi-grid">${cards.map((c) =>
  html`<div class="card kpi-tile" data-st="${c.st}"><span class="l">${c.label}</span><strong class="v">${c.value}</strong><small class="m"><span class="badge badge-${c.st === 'ok' ? 'ok' : c.st === 'bad' ? 'error' : 'warn'}">${c.pill}</span></small></div>`)}</div>`;

function tabHtml(f, tab) {
  const ins = finInsights(f);
  const c = f.charts || {};
  if (tab === 'income') {
    return html`${insightHtml(ins.income)}${chartCard('fin_inc', 'รายรับแยกประเภท', 'กราฟแท่งรายรับแยกประเภท')}
      ${detailCard('fin_inc_ops', 'รายรับจากการดำเนินงาน', c.incOpsDetail)}${detailCard('fin_inc_other', 'รายรับอื่น', c.incOtherDetail)}`;
  }
  if (tab === 'expense') {
    return html`${insightHtml(ins.expense)}${chartCard('fin_expStack', 'รายจ่ายแยกประเภท', 'กราฟแท่งซ้อนรายจ่ายแยกประเภท')}
      ${detailCard('fin_exp_pers', 'รายจ่ายบุคลากร', c.expPersDetail)}${detailCard('fin_exp_ops', 'รายจ่ายดำเนินงาน', c.expOpsDetail)}
      ${detailCard('fin_exp_invest', 'รายจ่ายลงทุน', c.expInvestDetail)}${detailCard('fin_exp_other', 'รายจ่ายอื่น', c.expOtherDetail)}`;
  }
  if (tab === 'balance') {
    return html`<div class="card"><h2>ดุลรายเดือน</h2>${balanceCardsHtml(finBalanceCards(f))}</div>
      ${chartCard('fin_bal_compare', 'รายรับเทียบรายจ่าย', 'กราฟแท่งรายรับเทียบรายจ่าย')}${chartCard('fin_bal_bar', 'ดุลรายรับ–รายจ่าย', 'กราฟแท่งดุลรายเดือน')}`;
  }
  if (tab === 'cash') return html`${insightHtml(ins.cash)}${specCard(f, 'cash', 'fin_cash', 'เงินคงเหลือ', 'กราฟเส้นเงินคงเหลือ')}`;
  return html`<div class="kpi-grid">${finTiles(f).map(tlmKpiTileHtml)}</div>${insightHtml(ins.ov)}
    ${chartCard('fin_bar', 'รายรับเทียบรายจ่ายรายเดือน', 'กราฟแท่งรายรับเทียบรายจ่าย')}${chartCard('fin_bal', 'ดุลรายเดือน', 'กราฟแท่งดุลรายเดือน')}
    ${chartCard('fin_cumulative', 'รายรับ–รายจ่ายสะสม', 'กราฟเส้นรายรับรายจ่ายสะสม')}`;
}

// Note bar + the chosen tab, from the FinOut the hub returned. Pure (no DOM); charts are drawn after insertion.
export function finBodyHtml(f, tab, fy) {
  const fin = f && typeof f === 'object' ? f : {};
  const note = noteHtml({ fyView: fy, fy: fin.fy, period: fin.period, warnings: fin.warnings });
  if (fin.state === 'error') return html`${note}${errorBox(fin.message)}`;
  if (fin.state !== 'ok') return html`${note}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  return html`${note}${tabsHtml(FIN_TABS, tab)}<div id="fin-tab">${tabHtml(fin, tab)}</div>`;
}

const meanLine = (labels, m) => ({ type: 'line', label: 'แผนเฉลี่ย ' + fmtM(m) + ' ลบ./เดือน', data: labels.map(() => m), borderColor: AMBER, borderDash: [6, 3], borderWidth: 2, pointRadius: 0, fill: false });

function drawCharts(body, f, tab) {
  charts.destroyAll();
  for (const [id, s] of Object.entries(finChartSpecs(f, tab))) {
    const canvas = body.querySelector('#' + id);
    if (!canvas) continue;
    const opts = { labels: s.labels, series: s.series, ...s.options };
    const chart = charts.track(s.type === 'line' ? lineChart(canvas, opts) : barChart(canvas, opts));
    if (!chart) { canvas.closest('.chart-box').remove(); continue; }
    if (s.mean !== null && s.mean !== undefined) { chart.data.datasets.push(meanLine(s.labels, s.mean)); chart.update(); }
  }
}

export async function mount(root, { query } = {}) {
  charts.destroyAll();
  const fy = getFy() ?? currentFyBE();
  let tab = finTabOf(query);
  root.innerHTML = html`${pageHead({ eyebrow: 'รายได้-การเงิน', title: 'แผนเงินบำรุง', desc: `ปีงบ ${fy} · รายงานรายรับ–รายจ่ายเงินบำรุง` })}
    <p class="muted" id="fin-asof" aria-live="polite"></p>
    <div id="fin-body" aria-busy="true">${skeleton(4)}</div>`.toString();
  const body = root.querySelector('#fin-body');
  let fin = null;
  const draw = () => {
    body.innerHTML = finBodyHtml(fin, tab, fy).toString();
    createIcons(body);
    if (fin && fin.state === 'ok') drawCharts(body, fin, tab); else charts.destroyAll();
  };
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || !fin || fin.state !== 'ok') return;
    tab = finTabOf({ tab: b.getAttribute('data-tab') });
    draw();
    const again = body.querySelector(`[data-tab="${tab}"]`);
    if (again) again.focus();
    try { globalThis.history.replaceState(null, '', `#/fin?tab=${encodeURIComponent(tab)}`); } catch { /* hash stays as is */ }
  });
  const mine = ++loadSeq;
  try {
    const { data, meta } = await api('erp.fin', { fy }, { withMeta: true });
    if (mine !== loadSeq) return;
    fin = data && data.fin && typeof data.fin === 'object' ? data.fin : { state: 'nodata' };
    root.querySelector('#fin-asof').textContent = meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : '';
    body.removeAttribute('aria-busy');
    draw();
  } catch (err) {
    if (mine !== loadSeq) return;
    fin = null;
    charts.destroyAll();
    body.removeAttribute('aria-busy');
    body.innerHTML = errorBox(err && err.message).toString();
  }
}
