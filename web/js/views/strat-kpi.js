import { html } from '../html.js';
import { createIcons } from '../icons.js';
import { chartRegistry } from '../ui/charts.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { noteHtml, errorBox } from '../fin/parts.js';
import { drawSpecs, cardOf } from '../fkpi/page.js';
import { fmtVal, isNum } from '../fkpi/common.js';
import { mountStrat } from '../strat/page.js';
import { STRAT_NAMES, NAMES_NOTE } from '../strat/common.js';
import { kpiMonthOptions, kpiRows, kpiTiles, kpiStrategyRows, kpiBadge, kpiChartSpecs } from '../strat/kpi.js';

const charts = chartRegistry();
const DEFAULT_UI = { month: 'latest', strategy: 'all', q: '' };

export const kpiDesc = (kpi) => (kpi && kpi.state === 'ok' && Array.isArray(kpi.items) ? `${kpi.items.length} ตัวชี้วัด` : 'ตัวชี้วัดตามแผนยุทธศาสตร์');

// kpiBadge tones to the badge classes defined in app.css.
const TONE_CLASS = { ok: 'badge-ok', warn: 'badge-warn', bad: 'badge-error', none: 'badge-muted' };

const badge = (t) => html`<p class="tlm-undated"><span class="badge badge-warn">${t}</span></p>`;

function noteBar(kpi, info) {
  const k = kpi && typeof kpi === 'object' ? kpi : {};
  // fy is left undefined on purpose: the FY mismatch note comes from the hub (info.fyNote), so noteHtml must not add its own.
  return html`${noteHtml({ fyView: info.fy, fy: undefined, warnings: k.warnings })}${info.fyNote ? badge(info.fyNote) : ''}${k.noTargetCount > 0 ? badge('ยังไม่กำหนดเป้า ' + k.noTargetCount + ' ตัวชี้วัด') : ''}${info.namesHidden ? badge(NAMES_NOTE) : ''}`;
}

export const kpiFiltersHtml = (kpi, ui) => html`<div class="card"><div class="filters filters-bar">
  <div class="field"><label for="strat-month">เดือน</label><select id="strat-month">${kpiMonthOptions(kpi).map((o) => html`<option value="${o.value}" ${o.value === ui.month ? html`selected` : ''}>${o.label}</option>`)}</select></div>
  <div class="field"><label for="strat-strategy">ยุทธศาสตร์</label><select id="strat-strategy"><option value="all" ${ui.strategy === 'all' ? html`selected` : ''}>ทุกยุทธศาสตร์</option>${STRAT_NAMES.map((n, i) => html`<option value="${i + 1}" ${String(i + 1) === String(ui.strategy) ? html`selected` : ''}>ยุทธศาสตร์ที่ ${i + 1} ${n}</option>`)}</select></div>
  <div class="field"><label for="strat-q">ค้นหาตัวชี้วัด</label><input type="search" id="strat-q" value="${ui.q}" autocomplete="off"></div>
</div></div>`;

const targetText = (it) => {
  const base = it.targetText || (isNum(it.target) ? fmtVal(it.target) : '');
  return base ? base + (it.unit ? ' ' + it.unit : '') : '—';
};

function tableHtml(rows, kpi, namesHidden) {
  const ly = (kpi.lastYearLabel || 'ก่อน');
  return html`<div class="card"><h2>รายละเอียดตัวชี้วัด</h2><div class="table-wrap"><table><thead><tr><th>ลำดับ</th><th>ยุทธศาสตร์</th><th>ตัวชี้วัด</th><th>เป้าหมาย</th><th>ผลงาน</th><th>ผลงานปี ${ly}</th><th>ผู้รับผิดชอบ</th><th>สถานะ</th></tr></thead>
    <tbody>${rows.length ? rows.map((r, i) => {
    const b = kpiBadge(r.st);
    return html`<tr><td>${i + 1}</td><td>ยุทธ.${r.item.strategy}</td><td>${r.item.name}</td><td>${targetText(r.item)}</td><td>${fmtVal(r.value)}</td><td>${fmtVal(r.item.lastYear)}</td><td>${namesHidden || !r.item.owner ? '—' : r.item.owner}</td><td><span class="badge ${TONE_CLASS[b.tone]}">${b.text}</span></td></tr>`;
  }) : html`<tr><td colspan="8" class="muted">ไม่พบตัวชี้วัด</td></tr>`}</tbody></table></div></div>`;
}

const summaryHtml = (kpi) => html`<div class="card"><h2>สรุปตามยุทธศาสตร์</h2>${kpiStrategyRows(kpi).map((r) => html`<div class="fkpi-cat-row"><span>ยุทธศาสตร์ ${r.no}: ${r.name}</span><span class="muted">${r.n} ตัวชี้วัด</span><strong>${r.pct === null ? '—' : r.pct + '%'}</strong></div>`)}</div>`;

// The part that follows the filters (tiles, charts, summary, table); redrawn when a filter changes.
export function kpiResultsHtml(kpi, ui, info) {
  const rows = kpiRows(kpi, ui);
  const specs = kpiChartSpecs(rows, kpi);
  return html`<div class="kpi-grid">${kpiTiles(rows, kpi).map(tlmKpiTileHtml)}</div>
    ${cardOf('kpi_pie', specs.kpi_pie)}${cardOf('kpi_bar', specs.kpi_bar)}${summaryHtml(kpi)}${tableHtml(rows, kpi, info.namesHidden)}`;
}

// Whole body for one KpiOut. Pure (no DOM); charts are drawn after insertion.
export function kpiBodyHtml(sec, ui, info) {
  const kpi = sec && typeof sec === 'object' ? sec : {};
  const u = { ...DEFAULT_UI, ...ui };
  const note = noteBar(kpi, info);
  if (kpi.state === 'error') return html`${note}${errorBox(kpi.message)}`;
  if (kpi.state !== 'ok') return html`${note}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  return html`${note}${kpiFiltersHtml(kpi, u)}<div id="strat-results">${kpiResultsHtml(kpi, u, info)}</div>`;
}

function drawResults(body, kpi, ui, info) {
  const box = body.querySelector('#strat-results');
  if (!box) return;
  box.innerHTML = kpiResultsHtml(kpi, ui, info).toString();
  createIcons(box);
  drawSpecs(box, kpiChartSpecs(kpiRows(kpi, ui), kpi), charts);
}

export function mount(root) {
  charts.destroyAll();
  return mountStrat(root, {
    action: 'erp.kpi', section: 'kpi', eyebrow: 'ยุทธศาสตร์', title: 'KPI ยุทธศาสตร์สุขภาพ', desc: kpiDesc(null),
    onData(body, sec, info) {
      const ui = { ...DEFAULT_UI };
      body.innerHTML = kpiBodyHtml(sec, ui, info).toString();
      createIcons(body);
      if (sec.state !== 'ok') { charts.destroyAll(); return; }
      const sub = body.parentElement && body.parentElement.querySelector('.phead-txt p');
      if (sub) sub.textContent = `ปีงบ ${info.fy} · ${kpiDesc(sec)}`;
      drawSpecs(body, kpiChartSpecs(kpiRows(sec, ui), sec), charts);
      const read = () => {
        ui.month = body.querySelector('#strat-month').value;
        ui.strategy = body.querySelector('#strat-strategy').value;
        ui.q = body.querySelector('#strat-q').value;
        drawResults(body, sec, ui, info);
      };
      body.addEventListener('change', (e) => { if (e.target.closest('select')) read(); });
      body.addEventListener('input', (e) => { if (e.target.id === 'strat-q') read(); });
    },
  });
}
