import { html } from '../html.js';
import { api } from '../api.js';
import { fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { barChart, lineChart, chartRegistry } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { createIcons } from '../icons.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { billFyNote } from '../bill/model.js';
import { FIN_TABS, finTabOf, fmtM, finTiles, finInsights, finBalanceCards, finCumulative, finDetailSeries, FIN_DETAIL } from '../fin/model.js';

const charts = chartRegistry();
let loadSeq = 0;
const UNIT = ' ลบ.';
const GREEN = '#10b981', RED = '#f43f5e', BAD = '#ef4444', INDIGO = '#6366f1', AMBER = '#f59e0b', SLATE = '#94a3b8';

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid">${Array.from({ length: 4 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

const noteHtml = (notes) => html`${notes.filter(Boolean).map((n) => html`<p class="tlm-undated"><span class="badge badge-warn">${n}</span></p>`)}`;
const insightHtml = (i) => (i ? html`<div class="card"><p><span class="badge badge-${i.tone === 'good' ? 'ok' : 'warn'}">${i.tone === 'good' ? 'ปกติ' : 'ควรติดตาม'}</span> <strong>${i.strong}</strong> ${i.text}</p></div>` : '');
const chartCard = (id, title, label) => html`<div class="card"><h2>${title}</h2><div class="chart-box"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div></div>`;
const detailCard = (id, title, list) => (Array.isArray(list) && list.length
  ? chartCard(id, title, 'กราฟแท่งซ้อน' + title)
  : html`<div class="card"><h2>${title}</h2><p class="muted">ยังไม่มีข้อมูล</p></div>`);

const tabsHtml = (tab) => html`<div class="home-chips" role="group" aria-label="เลือกแท็บ">${FIN_TABS.map((t) =>
  html`<button type="button" class="chip btn" data-tab="${t.key}" aria-pressed="${t.key === tab ? 'true' : 'false'}">${t.label}</button>`)}</div>`;

const balanceCardsHtml = (cards) => html`<div class="kpi-grid">${cards.map((c) =>
  html`<div class="card kpi-tile" data-st="${c.st}"><span class="l">${c.label}</span><strong class="v">${c.value}</strong><small class="m"><span class="badge badge-${c.st === 'ok' ? 'ok' : 'warn'}">${c.pill}</span></small></div>`)}</div>`;

function tabHtml(f, tab) {
  const ins = finInsights(f);
  const c = f.charts || {};
  if (tab === 'income') {
    return html`${chartCard('fin_inc', 'รายรับแยกประเภท', 'กราฟแท่งรายรับแยกประเภท')}
      ${detailCard('fin_inc_ops', 'รายรับจากการดำเนินงาน', c.incOpsDetail)}${detailCard('fin_inc_other', 'รายรับอื่น', c.incOtherDetail)}${insightHtml(ins.income)}`;
  }
  if (tab === 'expense') {
    return html`${chartCard('fin_expStack', 'รายจ่ายแยกประเภท', 'กราฟแท่งซ้อนรายจ่ายแยกประเภท')}
      ${detailCard('fin_exp_pers', 'รายจ่ายบุคลากร', c.expPersDetail)}${detailCard('fin_exp_ops', 'รายจ่ายดำเนินงาน', c.expOpsDetail)}
      ${detailCard('fin_exp_invest', 'รายจ่ายลงทุน', c.expInvestDetail)}${detailCard('fin_exp_other', 'รายจ่ายอื่น', c.expOtherDetail)}${insightHtml(ins.expense)}`;
  }
  if (tab === 'balance') {
    return html`<div class="card"><h2>ดุลรายเดือน</h2>${balanceCardsHtml(finBalanceCards(f))}</div>
      ${chartCard('fin_bal_compare', 'รายรับเทียบรายจ่าย', 'กราฟแท่งรายรับเทียบรายจ่าย')}${chartCard('fin_bal_bar', 'ดุลรายรับ–รายจ่าย', 'กราฟแท่งดุลรายเดือน')}`;
  }
  if (tab === 'cash') return html`${chartCard('fin_cash', 'เงินคงเหลือ', 'กราฟเส้นเงินคงเหลือ')}${insightHtml(ins.cash)}`;
  return html`<div class="kpi-grid">${finTiles(f).map(tlmKpiTileHtml)}</div>${insightHtml(ins.ov)}
    ${chartCard('fin_bar', 'รายรับเทียบรายจ่ายรายเดือน', 'กราฟแท่งรายรับเทียบรายจ่าย')}${chartCard('fin_bal', 'ดุลรายเดือน', 'กราฟแท่งดุลรายเดือน')}
    ${chartCard('fin_cumulative', 'รายรับ–รายจ่ายสะสม', 'กราฟเส้นรายรับรายจ่ายสะสม')}`;
}

// Note bar + the chosen tab, from the FinOut the hub returned. Pure (no DOM); charts are drawn after insertion.
export function finBodyHtml(f, tab, fy) {
  const fin = f && typeof f === 'object' ? f : {};
  const notes = [billFyNote(fy, fin.fy), fin.period, ...(Array.isArray(fin.warnings) ? fin.warnings : [])];
  if (fin.state === 'error') return html`${noteHtml(notes)}<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${fin.message || ''}</p></div>`;
  if (fin.state !== 'ok') return html`${noteHtml(notes)}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  return html`${noteHtml(notes)}${tabsHtml(tab)}<div id="fin-tab">${tabHtml(fin, tab)}</div>`;
}

const meanLine = (labels, m) => ({ type: 'line', label: 'แผนเฉลี่ย ' + fmtM(m) + ' ลบ./เดือน', data: labels.map(() => m), borderColor: AMBER, borderDash: [6, 3], borderWidth: 2, pointRadius: 0, fill: false });

function drawCharts(body, f, tab) {
  charts.destroyAll();
  const c = f.charts || {};
  const labels = f.monthLabels || [];
  const el = (id) => body.querySelector('#' + id);
  const bar = (id, series, opt = {}, mean = null) => {
    const canvas = el(id);
    if (!canvas) return;
    const chart = charts.track(barChart(canvas, { labels, series, yUnit: UNIT, ...opt }));
    if (!chart) { canvas.closest('.chart-box').remove(); return; }
    if (typeof mean === 'number') { chart.data.datasets.push(meanLine(labels, mean)); chart.update(); }
  };
  const line = (id, series) => {
    const canvas = el(id);
    if (!canvas) return;
    if (!charts.track(lineChart(canvas, { labels, series, yUnit: UNIT }))) canvas.closest('.chart-box').remove();
  };
  const balColors = (a) => (a || []).map((v) => (v >= 0 ? GREEN : BAD));
  const detail = (id, list, key) => bar(id, finDetailSeries(list, FIN_DETAIL[key].palette, FIN_DETAIL[key].label), { stacked: true });
  if (tab === 'ov') {
    bar('fin_bar', [{ label: 'รายรับ', data: c.incTotal, color: GREEN }, { label: 'รายจ่าย', data: c.expTotal, color: RED }], {}, c.incPlanMonthly);
    bar('fin_bal', [{ label: 'ดุล', data: c.balance, colors: balColors(c.balance) }]);
    const cum = finCumulative(f);
    line('fin_cumulative', [{ label: 'รายรับสะสม', data: cum.inc, color: GREEN }, { label: 'รายจ่ายสะสม', data: cum.exp, color: RED }]);
  } else if (tab === 'income') {
    bar('fin_inc', [{ label: 'UC สปสช.', data: c.incUC, color: GREEN }, { label: 'เบิกจ่ายตรง', data: c.incCBC, color: INDIGO },
      { label: 'ค่ารักษาอื่น', data: c.incSVC, color: AMBER }, { label: 'รายรับอื่น', data: c.incOther, color: SLATE }], {}, c.incPlanMonthly);
    detail('fin_inc_ops', c.incOpsDetail, 'incOps');
    detail('fin_inc_other', c.incOtherDetail, 'incOther');
  } else if (tab === 'expense') {
    bar('fin_expStack', [{ label: 'บุคลากร', data: c.expPers, color: '#f97316' }, { label: 'ยา', data: c.expDrug, color: BAD },
      { label: 'วัสดุการแพทย์', data: c.expMed, color: '#f87171' }, { label: 'อื่นๆ', data: c.expOther, color: SLATE }], { stacked: true });
    detail('fin_exp_pers', c.expPersDetail, 'expPers');
    detail('fin_exp_ops', c.expOpsDetail, 'expOps');
    detail('fin_exp_invest', c.expInvestDetail, 'expInvest');
    detail('fin_exp_other', c.expOtherDetail, 'expOther');
  } else if (tab === 'balance') {
    bar('fin_bal_compare', [{ label: 'รายรับ', data: c.incTotal, color: GREEN }, { label: 'รายจ่าย', data: c.expTotal, color: RED }]);
    bar('fin_bal_bar', [{ label: 'ดุล (รายรับ−รายจ่าย)', data: c.balance, colors: balColors(c.balance) }]);
  } else if (tab === 'cash') {
    line('fin_cash', [{ label: 'เงินคงเหลือ', data: c.cashTotal, color: INDIGO }]);
  }
}

export async function mount(root, { query } = {}) {
  charts.destroyAll();
  const fy = getFy() ?? currentFyBE();
  let tab = finTabOf(query);
  root.innerHTML = html`${pageHead({ eyebrow: 'รายได้-การเงิน', title: 'แผนเงินบำรุง', desc: `ปีงบ ${fy} · รายงานรายรับ–รายจ่ายเงินบำรุง` })}
    <p class="muted" id="fin-asof" aria-live="polite"></p>
    <div id="fin-body" aria-busy="true">${skeleton()}</div>`.toString();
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
    body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
}
