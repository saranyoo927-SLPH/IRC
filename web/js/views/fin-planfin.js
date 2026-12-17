import { html } from '../html.js';
import { api } from '../api.js';
import { fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { barChart, lineChart, doughnutChart, chartRegistry } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { createIcons } from '../icons.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { billFyNote } from '../bill/model.js';
import { fmtM } from '../fin/model.js';
import { PF_TABS, pfTabOf, pfTiles, pfInsight, pfRevKpis, pfItemRows, pfTotalRow, pfFundCards, pfChartSpecs, pfSpecHasData } from '../fin/planfin.js';

const charts = chartRegistry();
let loadSeq = 0;

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid">${Array.from({ length: 6 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

const noteHtml = (p) => { const n = billFyNote(p.fyView, p.fy); return html`${n ? html`<p class="tlm-undated"><span class="badge badge-warn">${n}</span></p>` : ''}${p.period ? html`<p class="muted">${p.period}</p>` : ''}`; };
const insightHtml = (i) => (i ? html`<div class="card"><p><span class="badge badge-${i.tone === 'good' ? 'ok' : 'warn'}">${i.tone === 'good' ? 'ปกติ' : 'ควรติดตาม'}</span> <strong>${i.strong}</strong> ${i.text}</p></div>` : '');
const chartCard = (id, title, label) => html`<div class="card"><h2>${title}</h2><div class="chart-box"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div></div>`;
const tilesHtml = (tiles) => html`<div class="kpi-grid">${tiles.map(tlmKpiTileHtml)}</div>`;
const badgeOf = (st) => (st === 'ok' ? 'ok' : st === 'bad' ? 'error' : 'warn');
const pctCell = (v) => (typeof v === 'number' ? (v > 0 ? '+' : '') + v.toFixed(2) + '%' : '—');
// Canvas card, or the empty note when the spec has nothing to draw.
const chartOrEmpty = (p, tab, id, title, label) => (pfSpecHasData(pfChartSpecs(p, tab)[id]) ? chartCard(id, title, label) : html`<div class="card"><h2>${title}</h2><p class="muted">ยังไม่มีข้อมูล</p></div>`);

const tabsHtml = (tab) => html`<div class="home-chips" role="group" aria-label="เลือกแท็บ">${PF_TABS.map((t) =>
  html`<button type="button" class="chip btn" data-tab="${t.key}" aria-pressed="${t.key === tab ? 'true' : 'false'}">${t.label}</button>`)}</div>`;

const fundCardsHtml = (cards) => (cards.length ? html`<div class="kpi-grid">${cards.map((c) =>
  html`<div class="card kpi-tile" data-st="${c.st}"><span class="l">${c.name}</span><strong class="v">${c.actual === null ? '—' : fmtM(c.actual) + ' ลบ.'}</strong>
    ${c.barPct === null ? '' : html`<div class="fund-bar" aria-hidden="true"><i style="width:${c.barPct.toFixed(1)}%"></i></div>`}
    <small class="m muted">แผน ${fmtM(c.planMonth)} ลบ. · ผลต่าง ${fmtM(c.diff)} · ${c.barPct === null ? '—' : c.barPct.toFixed(0) + '%'} ${c.pct === null ? html`<span class="muted">—</span>` : html`<span class="badge badge-${badgeOf(c.st)}">${pctCell(c.pct)}</span>`}</small></div>`)}</div>`
  : html`<p class="muted">ยังไม่มีข้อมูล</p>`);

const itemTableHtml = (items, yearLabel) => {
  const rows = pfItemRows(items);
  const total = pfTotalRow(items);
  if (!rows.length) return html`<p class="muted">ยังไม่มีข้อมูล</p>`;
  const row = (r) => html`<tr><td>${r.name}</td><td>${fmtM(r.planYear)}</td><td>${fmtM(r.planMonth)}</td><td>${fmtM(r.actual)}</td><td>${fmtM(r.diff)}</td><td>${pctCell(r.pct)}</td><td>${r.status}</td></tr>`;
  return html`<div class="table-wrap"><table><thead><tr><th>รายการ</th><th>${yearLabel} (ลบ.)</th><th>แผนสะสม (ลบ.)</th><th>ผลจริง (ลบ.)</th><th>ผลต่าง (ลบ.)</th><th>% ต่างจากแผน</th><th>สถานะ</th></tr></thead>
    <tbody>${rows.map(row)}</tbody><tfoot>${row(total)}</tfoot></table></div>`;
};

function tabHtml(p, tab, fy) {
  const year = 'แผนปีงบ ' + (p.fy ?? fy);
  if (tab === 'rev') {
    return html`${tilesHtml(pfRevKpis(p))}<div class="card"><h2>รายได้แยกรายการ</h2>${fundCardsHtml(pfFundCards(p.revItems))}</div>
      <div class="card"><h2>ตารางรายได้</h2>${itemTableHtml(p.revItems, year)}</div>
      ${chartOrEmpty(p, 'rev', 'pf_pie', 'สัดส่วนรายได้', 'กราฟโดนัทสัดส่วนรายได้')}`;
  }
  if (tab === 'exp') {
    return html`${chartOrEmpty(p, 'exp', 'pf_exp', 'ค่าใช้จ่ายแผนเทียบผล', 'กราฟแท่งค่าใช้จ่ายแผนเทียบผล')}
      <div class="card"><h2>ตารางค่าใช้จ่าย</h2>${itemTableHtml(p.expItems, year)}</div>`;
  }
  if (tab === 'assess') {
    return html`${tilesHtml(pfTiles(p).slice(4, 5))}${chartOrEmpty(p, 'assess', 'pf_revpct', 'รายได้ต่างจากแผน (%)', 'กราฟเส้นรายได้ต่างจากแผน')}${chartOrEmpty(p, 'assess', 'pf_exppct', 'ค่าใช้จ่ายต่างจากแผน (%)', 'กราฟเส้นค่าใช้จ่ายต่างจากแผน')}`;
  }
  return html`${tilesHtml(pfTiles(p))}${insightHtml(pfInsight(p))}${chartOrEmpty(p, 'ov', 'pf_trend', 'แผนเทียบผลสะสม', 'กราฟเส้นรายได้และค่าใช้จ่ายสะสม')}${chartOrEmpty(p, 'ov', 'pf_ni', 'NI รายเดือน', 'กราฟแท่ง NI รายเดือน')}`;
}

// Note bar + the chosen tab, from the PfOut the hub returned. Pure (no DOM); charts are drawn after insertion.
export function pfBodyHtml(planfin, tab, fy) {
  const p = planfin && typeof planfin === 'object' ? planfin : {};
  const note = noteHtml({ fyView: fy, fy: p.fy, period: p.period });
  if (p.state === 'error') return html`${note}<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${p.message || ''}</p></div>`;
  if (p.state !== 'ok') return html`${note}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  return html`${note}${tabsHtml(tab)}<div id="pf-tab">${tabHtml(p, tab, fy)}</div>`;
}

function drawCharts(body, p, tab) {
  charts.destroyAll();
  const specs = pfChartSpecs(p, tab);
  for (const [id, s] of Object.entries(specs)) {
    const canvas = body.querySelector('#' + id);
    if (!canvas) continue;
    const chart = s.type === 'doughnut' ? doughnutChart(canvas, { labels: s.labels, values: s.values, colors: s.colors })
      : s.type === 'line' ? lineChart(canvas, { labels: s.labels, series: s.series, ...s.options })
        : barChart(canvas, { labels: s.labels, series: s.series, ...s.options });
    if (!charts.track(chart)) canvas.closest('.chart-box').remove();
  }
}

export async function mount(root, { query } = {}) {
  charts.destroyAll();
  const fy = getFy() ?? currentFyBE();
  let tab = pfTabOf(query);
  root.innerHTML = html`${pageHead({ eyebrow: 'รายได้-การเงิน', title: 'PlanFin', desc: `ปีงบ ${fy} · แผนเทียบผลการดำเนินงาน` })}
    <p class="muted" id="pf-asof" aria-live="polite"></p>
    <div id="pf-body" aria-busy="true">${skeleton()}</div>`.toString();
  const body = root.querySelector('#pf-body');
  let pf = null;
  const draw = () => {
    body.innerHTML = pfBodyHtml(pf, tab, fy).toString();
    createIcons(body);
    if (pf && pf.state === 'ok') drawCharts(body, pf, tab); else charts.destroyAll();
  };
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || !pf || pf.state !== 'ok') return;
    tab = pfTabOf({ tab: b.getAttribute('data-tab') });
    draw();
    const again = body.querySelector(`[data-tab="${tab}"]`);
    if (again) again.focus();
    try { globalThis.history.replaceState(null, '', `#/fin/planfin?tab=${encodeURIComponent(tab)}`); } catch { /* hash stays as is */ }
  });
  const mine = ++loadSeq;
  try {
    const { data, meta } = await api('erp.fin', { fy }, { withMeta: true });
    if (mine !== loadSeq) return;
    pf = data && data.planfin && typeof data.planfin === 'object' ? data.planfin : { state: 'nodata' };
    root.querySelector('#pf-asof').textContent = meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : '';
    body.removeAttribute('aria-busy');
    draw();
  } catch (err) {
    if (mine !== loadSeq) return;
    pf = null;
    charts.destroyAll();
    body.removeAttribute('aria-busy');
    body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
}
