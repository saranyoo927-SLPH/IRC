import { html, raw } from '../html.js';
import { createIcons } from '../icons.js';
import { chartRegistry } from '../ui/charts.js';
import { openModal } from '../ui/modal.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { noteHtml, errorBox, tabsHtml, emptyCard } from '../fin/parts.js';
import { drawSpecs, cardOf } from '../fkpi/page.js';
import { pageSlice, pagerHtml } from '../dmis/view-util.js';
import { fmtNum, fmtPct } from '../format.js';
import { mountStrat } from '../strat/page.js';
import { NAMES_NOTE } from '../strat/common.js';
import {
  BUDGET_TABS, BUDGET_PAGE_SIZE, budgetTabOf, budgetTotals, budgetGroups, statusTone, budgetFilterOptions, budgetFilter,
  budgetTimeline, budgetChartSpecs, projectDetailHtml, projectPct,
} from '../strat/budget.js';

const charts = chartRegistry();
const DEFAULT_UI = { tab: 'ov', page: 1, q: '', status: '', strategy: '' };
const PAGE_DESC = 'โครงการตามแผนงบประมาณ';

export const budgetDesc = (b) => (b && b.state === 'ok' && Array.isArray(b.projects) ? `${b.projects.length} โครงการ` : PAGE_DESC);

// statusTone tones to existing badge classes (no new CSS).
export const TONE_CLASS = { ok: 'badge badge-ok', warn: 'badge badge-warn', info: 'badge st-progress', none: 'badge badge-muted' };

const badge = (t) => html`<p class="tlm-undated"><span class="badge badge-warn">${t}</span></p>`;

function noteBar(b, info) {
  const k = b && typeof b === 'object' ? b : {};
  // fy stays undefined: the FY mismatch note comes from the hub (info.fyNote).
  return html`${noteHtml({ fyView: info.fy, fy: undefined, warnings: k.warnings })}${info.fyNote ? badge(info.fyNote) : ''}${info.namesHidden ? badge(NAMES_NOTE) : ''}`;
}

const projectsOf = (sec) => (Array.isArray(sec.projects) ? sec.projects : []);

function tilesOf(t) {
  return [
    { icon: 'folder', st: 'info', label: 'โครงการทั้งหมด', value: fmtNum(t.count), sub: 'โครงการ' },
    { icon: 'banknote', st: 'info', label: 'งบประมาณรวม', value: fmtNum(t.budget), sub: 'บาท' },
    { icon: 'wallet', st: 'warn', label: 'เบิกจ่ายแล้ว', value: fmtNum(t.spent), sub: 'บาท' },
    { icon: 'wallet', st: 'ok', label: 'คงเหลือ', value: fmtNum(t.remaining), sub: 'บาท' },
    { icon: 'percent', st: 'info', label: 'อัตราการเบิกจ่าย', value: fmtPct(t.pct), sub: 'ของงบประมาณรวม' },
  ];
}

const planCard = (groups) => html`<div class="card"><h2>แยกตามประเภทแผน</h2>${groups.map((g) => html`<div class="fkpi-cat-row"><span>${g.label}</span><span class="muted">${g.budget === null ? '—' : fmtNum(g.budget) + ' บาท'}</span><strong>เบิกจ่าย ${g.pct === null ? '—' : g.pct + '%'}</strong></div>`)}</div>`;
const statusCard = (groups) => html`<div class="card"><h2>สถานะโครงการ</h2>${groups.map((g) => html`<div class="fkpi-cat-row"><span>${g.label}</span><strong>${fmtNum(g.count)} (${g.share === null ? '—' : g.share + '%'})</strong></div>`)}</div>`;

function overviewHtml(sec) {
  const ps = projectsOf(sec);
  const specs = budgetChartSpecs(ps, sec.months);
  return html`<div class="kpi-grid">${tilesOf(budgetTotals(ps)).map(tlmKpiTileHtml)}</div>
    ${planCard(budgetGroups(ps, 'planType'))}${statusCard(budgetGroups(ps, 'status'))}
    ${Object.entries(specs).map(([id, s]) => cardOf(id, s))}`;
}

export const budgetFiltersHtml = (sec, ui) => {
  const o = budgetFilterOptions(projectsOf(sec));
  return html`<div class="card"><div class="filters filters-bar">
    <div class="field"><label for="strat-q">ค้นหาโครงการหรือผู้รับผิดชอบ</label><input type="search" id="strat-q" value="${ui.q}" autocomplete="off"></div>
    <div class="field"><label for="strat-status">สถานะ</label><select id="strat-status"><option value="">ทุกสถานะ</option>${o.statuses.map((s) => html`<option value="${s}" ${s === ui.status ? html`selected` : ''}>${s}</option>`)}</select></div>
    <div class="field"><label for="strat-strategy">ยุทธศาสตร์</label><select id="strat-strategy"><option value="">ทุกยุทธศาสตร์</option>${o.strategies.map((s) => html`<option value="${s}" ${s === ui.strategy ? html`selected` : ''}>${s}</option>`)}</select></div>
  </div></div>`;
};

// Table plus pager; redrawn when a filter or the page changes.
export function budgetResultsHtml(sec, ui, info) {
  const rows = budgetFilter(projectsOf(sec), ui);
  const pg = pageSlice(rows, ui.page, BUDGET_PAGE_SIZE);
  const from = (pg.page - 1) * BUDGET_PAGE_SIZE;
  return html`<div class="card"><h2>รายการโครงการ</h2><div class="table-wrap"><table><thead><tr><th>#</th><th>โครงการ</th><th>ยุทธศาสตร์</th><th>ผู้รับผิดชอบ</th><th class="num">งบประมาณ</th><th class="num">เบิกจ่าย</th><th class="num">คงเหลือ</th><th class="num">% เบิกจ่าย</th><th>สถานะ</th></tr></thead>
    <tbody>${pg.rows.length ? pg.rows.map((p, i) => html`<tr><td>${from + i + 1}</td><td><button type="button" class="btn" data-pid="${p.id}">${p.name}</button></td><td>${p.strategy || '—'}</td><td>${info.namesHidden || !p.responsible ? '—' : p.responsible}</td><td class="num">${fmtNum(p.budget)}</td><td class="num">${fmtNum(p.spent)}</td><td class="num">${fmtNum(p.remaining)}</td><td class="num">${fmtPct(projectPct(p))}</td><td>${p.status ? html`<span class="${TONE_CLASS[statusTone(p.status)]}">${p.status}</span>` : '—'}</td></tr>`)
    : html`<tr><td colspan="9" class="muted">ไม่พบโครงการ</td></tr>`}</tbody></table></div>${pg.pages > 1 ? raw(pagerHtml(pg.page, pg.pages)) : ''}</div>`;
}

const dashZero = (v) => (typeof v === 'number' && v > 0 ? fmtNum(v) : '—');

function monthlyHtml(sec) {
  const t = budgetTimeline(projectsOf(sec));
  if (!t.rows.length) return emptyCard('การเบิกจ่ายรายเดือน');
  const months = Array.isArray(sec.months) ? sec.months : Array.from({ length: 12 }, (_, i) => 'เดือนที่ ' + (i + 1));
  return html`<div class="card"><h2>การเบิกจ่ายรายเดือน</h2><div class="table-wrap"><table><thead><tr><th>โครงการ</th>${months.map((m) => html`<th class="num">${m}</th>`)}<th class="num">รวม</th></tr></thead>
    <tbody>${t.rows.map((r) => html`<tr><td>${r.name}</td>${r.monthly.map((v) => html`<td class="num">${dashZero(v)}</td>`)}<td class="num">${dashZero(r.total)}</td></tr>`)}
    <tr><td><strong>รวมทั้งหมด</strong></td>${t.totals.monthly.map((v) => html`<td class="num"><strong>${dashZero(v)}</strong></td>`)}<td class="num"><strong>${dashZero(t.totals.total)}</strong></td></tr></tbody></table></div></div>`;
}

// Whole body for one BudgetOut. Pure (no DOM); charts are drawn after insertion.
export function budgetBodyHtml(sec, ui, info) {
  const b = sec && typeof sec === 'object' ? sec : {};
  const u = { ...DEFAULT_UI, ...ui, tab: budgetTabOf(ui) };
  const note = noteBar(b, info);
  if (b.state === 'error') return html`${note}${errorBox(b.message)}`;
  if (b.state !== 'ok') return html`${note}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`;
  const content = u.tab === 'projects' ? html`${budgetFiltersHtml(b, u)}<div id="strat-results">${budgetResultsHtml(b, u, info)}</div>`
    : u.tab === 'monthly' ? monthlyHtml(b) : overviewHtml(b);
  return html`${note}${tabsHtml(BUDGET_TABS, u.tab)}${content}`;
}

export function mount(root, query) {
  charts.destroyAll();
  const ui = { ...DEFAULT_UI, tab: budgetTabOf(query) };
  return mountStrat(root, {
    action: 'erp.budget', section: 'budget', eyebrow: 'ยุทธศาสตร์', title: 'แผนงบประมาณ/โครงการ', desc: PAGE_DESC,
    onData(body, sec, info) {
      const ok = sec.state === 'ok';
      const sub = body.parentElement && body.parentElement.querySelector('.phead-txt p');
      if (sub && ok) sub.textContent = `ปีงบ ${info.fy} · ${budgetDesc(sec)}`;
      const draw = () => {
        body.innerHTML = budgetBodyHtml(sec, ui, info).toString();
        createIcons(body);
        if (ok && ui.tab === 'ov') drawSpecs(body, budgetChartSpecs(projectsOf(sec), sec.months), charts); else charts.destroyAll();
      };
      // Filters and pager redraw only the results part: no API call.
      const drawResults = () => {
        const box = body.querySelector('#strat-results');
        if (box) box.innerHTML = budgetResultsHtml(sec, ui, info).toString();
      };
      draw();
      if (!ok) return;
      body.addEventListener('click', (e) => {
        const tab = e.target.closest('[data-tab]');
        if (tab) {
          ui.tab = budgetTabOf({ tab: tab.getAttribute('data-tab') });
          draw();
          const again = body.querySelector(`[data-tab="${ui.tab}"]`);
          if (again) again.focus();
          try { globalThis.history.replaceState(null, '', `#/strat/budget?tab=${encodeURIComponent(ui.tab)}`); } catch { /* hash stays as is */ }
          return;
        }
        const pg = e.target.closest('[data-pg]');
        if (pg && !pg.disabled) { const dir = pg.dataset.pg;
          ui.page = Math.max(1, ui.page + Number(dir));
          drawResults();
          const next = body.querySelector(`[data-pg="${dir}"]:not([disabled])`) || body.querySelector('[data-pg]:not([disabled])');
          if (next) next.focus();
          return;
        }
        const pid = e.target.closest('[data-pid]');
        if (pid) {
          const p = projectsOf(sec).find((x) => String(x.id) === pid.getAttribute('data-pid'));
          if (p) {
            openModal({
              title: p.name,
              bodyHtml: projectDetailHtml(p, sec.months, { namesHidden: info.namesHidden }).toString() + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>ปิด</button></div>',
              onMount: (box, close) => box.querySelector('[data-close]').addEventListener('click', close),
            });
          }
        }
      });
      const read = () => {
        ui.q = body.querySelector('#strat-q').value;
        ui.status = body.querySelector('#strat-status').value;
        ui.strategy = body.querySelector('#strat-strategy').value;
        ui.page = 1;
        drawResults();
      };
      body.addEventListener('change', (e) => { if (e.target.closest('select')) read(); });
      body.addEventListener('input', (e) => { if (e.target.id === 'strat-q') read(); });
    },
  });
}
