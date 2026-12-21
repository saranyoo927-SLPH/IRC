import { html, raw } from '../html.js';
import { createIcons } from '../icons.js';
import { chartRegistry } from '../ui/charts.js';
import { openModal } from '../ui/modal.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { noteHtml, errorBox, tabsHtml, emptyCard } from '../fin/parts.js';
import { drawSpecs, cardOf } from '../fkpi/page.js';
import { pageSlice, pagerHtml } from '../dmis/view-util.js';
import { fmtNum, fmtPct, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { mountStrat } from '../strat/page.js';
import { NAMES_NOTE, fyMonths } from '../strat/common.js';
import { projectsFromCsv, csvFileProblem, CSV_MAX_ROWS } from '../strat/csv.js';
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
  const csv = info.source === 'csv' ? html`<div class="card"><p>ข้อมูลจากไฟล์ ${info.fileName} · ${(Array.isArray(k.projects) ? k.projects : []).length} โครงการ · ยังไม่บันทึกในระบบ${info.truncated ? ` · แสดง ${CSV_MAX_ROWS} แถวแรก` : ''}</p>
    <button type="button" class="btn" data-csv-restore><i data-lucide="rotate-ccw"></i> กลับไปใช้ข้อมูลระบบ</button></div>` : '';
  return html`${csv}${noteHtml({ fyView: info.fy, fy: undefined, warnings: k.warnings })}${info.fyNote ? badge(info.fyNote) : ''}${info.namesHidden ? badge(NAMES_NOTE) : ''}`;
}

// Static card (never redrawn, so the file input and focus survive redraws).
export const csvCardHtml = () => html`<div class="card"><h2><i data-lucide="upload"></i> ดูจากไฟล์ CSV</h2>
  <div id="csv-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์ CSV มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
    <p>ลากไฟล์ CSV มาวางที่นี่ หรือ</p>
    <label class="btn btn-primary" for="csv-file">เลือกไฟล์</label>
    <input id="csv-file" type="file" accept=".csv" class="sr-only">
    <p class="muted">ไฟล์อ่านในเครื่องนี้เท่านั้น ไม่ส่งเข้าระบบและไม่บันทึก</p>
  </div>
  <p id="csv-msg" class="muted" aria-live="polite"></p></div>`;

// Info for a CSV preview: keeps the hub's year and names rule but never its fiscal-year note.
export const csvInfo = (hubInfo, file, parsed) => ({ ...hubInfo, source: 'csv', fileName: file.name, truncated: parsed.truncated, namesHidden: false, fyNote: '' });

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

// The router passes { params, query }; the tab comes from the query part.
export const initialBudgetUi = (routeArg) => ({ ...DEFAULT_UI, tab: budgetTabOf(routeArg && routeArg.query) });

export function mount(root, { query } = {}) {
  charts.destroyAll();
  const ui = initialBudgetUi({ query });
  let hub = null; // { sec, info } from the hub
  let cur = null; // what is on screen
  let wired = null;

  const show = (body) => {
    const sec = cur.sec, info = cur.info, ok = sec.state === 'ok';
    const main = body.querySelector('#strat-main');
    main.innerHTML = budgetBodyHtml(sec, ui, info).toString();
    createIcons(body);
    if (ok && ui.tab === 'ov') drawSpecs(main, budgetChartSpecs(projectsOf(sec), sec.months), charts); else charts.destroyAll();
  };
  const showResults = (body) => {
    const box = body.querySelector('#strat-results');
    if (box) box.innerHTML = budgetResultsHtml(cur.sec, ui, cur.info).toString();
  };

  // The page header and cache line describe the hub data; a CSV preview replaces them, restore puts them back.
  let readSeq = 0;
  let headSaved = null;
  const headEls = (body) => ({ sub: body.parentElement && body.parentElement.querySelector('.phead-txt p'), asof: body.parentElement && body.parentElement.querySelector('#strat-asof') });
  const headForCsv = (body, n) => {
    const { sub, asof } = headEls(body);
    if (!headSaved) headSaved = { sub: sub ? sub.textContent : null, asof: asof ? asof.textContent : null };
    if (sub) sub.textContent = `ปีงบ ${hub.info.fy} · ${n} โครงการ (จากไฟล์)`;
    if (asof) asof.textContent = '';
  };
  const headRestore = (body) => {
    if (!headSaved) return;
    const { sub, asof } = headEls(body);
    if (sub && headSaved.sub !== null) sub.textContent = headSaved.sub;
    if (asof && headSaved.asof !== null) asof.textContent = headSaved.asof;
    headSaved = null;
  };

  async function readFile(body, file) {
    const msg = body.querySelector('#csv-msg');
    const bad = csvFileProblem(file);
    if (bad) { msg.textContent = bad; return; }
    const mineSeq = ++readSeq;
    let parsed;
    try { parsed = projectsFromCsv(await file.text()); } catch { if (mineSeq === readSeq && body.isConnected) msg.textContent = 'อ่านไฟล์ไม่สำเร็จ'; return; }
    if (mineSeq !== readSeq || !body.isConnected) return;
    if (!parsed.projects.length) { msg.textContent = 'ไม่พบข้อมูลโครงการในไฟล์ CSV'; return; }
    msg.textContent = '';
    cur = {
      sec: { state: 'ok', fy: hub.info.fy, months: fyMonths(hub.info.fy), warnings: [], projects: parsed.projects },
      info: csvInfo(hub.info, file, parsed),
    };
    ui.page = 1; ui.q = ''; ui.status = ''; ui.strategy = '';
    headForCsv(body, parsed.projects.length);
    show(body);
  }

  function wire(body) {
    if (wired === body) return;
    wired = body;
    const drop = body.querySelector('#csv-drop'), input = body.querySelector('#csv-file');
    input.addEventListener('change', () => { const f = input.files && input.files[0]; input.value = ''; if (f) readFile(body, f); });
    drop.addEventListener('click', (e) => { if (!e.target.closest('label, input')) input.click(); });
    drop.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === drop) { e.preventDefault(); input.click(); } });
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) readFile(body, f); });
    body.addEventListener('click', (e) => {
      if (e.target.closest('[data-csv-restore]')) {
        readSeq++;
        cur = hub; ui.page = 1; ui.q = ''; ui.status = ''; ui.strategy = '';
        headRestore(body);
        body.querySelector('#csv-msg').textContent = '';
        show(body);
        return;
      }
      const tab = e.target.closest('[data-tab]');
      if (tab) {
        ui.tab = budgetTabOf({ tab: tab.getAttribute('data-tab') });
        show(body);
        const again = body.querySelector(`[data-tab="${ui.tab}"]`);
        if (again) again.focus();
        try { globalThis.history.replaceState(null, '', `#/strat/budget?tab=${encodeURIComponent(ui.tab)}`); } catch { /* hash stays as is */ }
        return;
      }
      const pg = e.target.closest('[data-pg]');
      if (pg && !pg.disabled) { const dir = pg.dataset.pg;
        ui.page = Math.max(1, ui.page + Number(dir));
        showResults(body);
        const next = body.querySelector(`[data-pg="${dir}"]:not([disabled])`) || body.querySelector('[data-pg]:not([disabled])');
        if (next) next.focus();
        return;
      }
      const pid = e.target.closest('[data-pid]');
      if (pid) {
        const p = projectsOf(cur.sec).find((x) => String(x.id) === pid.getAttribute('data-pid'));
        if (p) {
          openModal({
            title: p.name,
            bodyHtml: projectDetailHtml(p, cur.sec.months, { namesHidden: cur.info.namesHidden }).toString() + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>ปิด</button></div>',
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
      showResults(body);
    };
    body.addEventListener('change', (e) => { if (e.target.closest('select')) read(); });
    body.addEventListener('input', (e) => { if (e.target.id === 'strat-q') read(); });
  }

  const frame = (body) => {
    body.innerHTML = html`${csvCardHtml()}<div id="strat-main"></div>`.toString();
    createIcons(body);
    wire(body);
  };

  return mountStrat(root, {
    action: 'erp.budget', section: 'budget', eyebrow: 'ยุทธศาสตร์', title: 'แผนงบประมาณ/โครงการ', desc: PAGE_DESC,
    onData(body, sec, info) {
      const sub = body.parentElement && body.parentElement.querySelector('.phead-txt p');
      if (sub && sec.state === 'ok') sub.textContent = `ปีงบ ${info.fy} · ${budgetDesc(sec)}`;
      hub = { sec, info }; cur = hub;
      frame(body);
      show(body);
    },
    // A failed hub load still lets a file be previewed.
    onError(body, message, { fy } = {}) {
      hub = { sec: { state: 'error', message }, info: { fy: fy ?? getFy() ?? currentFyBE(), namesHidden: false } }; cur = hub;
      frame(body);
      show(body);
    },
  });
}
