// Setup import of an OPD register (R2 spec 6.5): HOSxP setup files and CR files, each read through a typed column
// template (SETUP or CR), combined in the browser against the register MAPPING, then staged like the IPD setup import.
import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { AR_REGS, arRegOf, regTabsHtml, rightOwners } from '../ar/registers.js';
import { fmtSigned, readWorkbookModel, importHistoryHtml, NO_ROWS_MSG, unmappedBannerHtml } from '../ar/view-util.js';
import { runArImport, commitArImport } from '../ar/import-run.js';
import { applySetupTemplate, applyCrTemplate, combineOpdSetup, specColumnsOf, autoCandidate } from '../ar/opd-map.js';
import { columnIndex } from '../ar/rep-map.js';
import { orderSetupFiles } from '../ar/setup-parse.js';
import {
  TYPE_TEXT, TEMPLATE_NAME_MAX, typedTemplateFormHtml, typedTemplateFromForm, confirmedSpec, readTypedForm, bindTypedForm, skippedRightsHtml,
  opdSetupWarnings, rowErrorsHtml, guessHeaderRow, headersAt, headerRowFrom, fileCandidates, sourceBarHtml, visitLabelBE, crUnplacedHtml,
} from '../ar/opd-forms.js';
import { commitPayload } from './ar-setup.js';
import { loadBorrowed, adoptFresh, borrowLabel } from '../ar/borrow.js';

export const NO_MAPPING_MSG = 'ยังไม่มี MAPPING ของทะเบียนนี้ กรุณานำเข้า MAPPING ที่หน้าตั้งค่าก่อน';
const TYPES = ['SETUP', 'CR'];
const msgOf = (e, fallback) => (e && e.message) || fallback;
const useOf = (c) => ({ name: c.name, type: c.type, spec: c.spec, sheet: c.sheet, headerRow: c.headerRow });
const sameUse = (c, u) => !!u && c.name === u.name && c.type === u.type && c.sheet === u.sheet;
// The group a CR file's rows compete in (combineOpdSetup: the newest file of a template wins each visit): the template
// name, or for columns mapped without saving a template, those columns.
// After a borrowed template was copied into this register: the file's own candidates are re-read (they now include the
// copy) and its borrowed offers are dropped, so the select cannot invite a second copy.
export function refreshAdopted(f, templates, types) {
  f.candidates = fileCandidates(f.model, templates, types);
  f.borrowed = [];
}
export const crTemplateOf = (use) => (use.name ? `name:${use.name}` : `spec:${JSON.stringify(use.spec)}`);

// One line per picked file: the template in use and what it read, a choice when several templates fit (or when the only
// fit is a fixed-amount template, never picked by itself), and a button to map the columns (again).
// files: [{ name, error } | { name, use?: { type, name, sheet }, read?, candidates? }]
export function setupFilesHtml(files) {
  return html`<ul>${(files || []).map((f, i) => {
    if (f.error) return html`<li><strong>${f.name}</strong> · <span class="badge badge-error">อ่านไม่ได้</span> ${f.error}</li>`;
    const own = f.candidates || [], borrowed = f.borrowed || [];
    const cands = [...own, ...borrowed]; // borrowed templates are only offered, never picked by themselves
    const waiting = borrowed.length && !own.length ? 'ยังไม่มีแม่แบบของทะเบียนนี้ที่ตรง — เลือกแม่แบบจากทะเบียน OPD อื่น หรือจับคอลัมน์' : cands.length > 1 ? 'ตรงกับหลายแม่แบบ — เลือกแม่แบบ' : cands.length ? 'เลือกแม่แบบ (แม่แบบยอดคงที่ต่อแถว ระบบไม่เลือกให้เอง)' : 'ยังไม่มีแม่แบบที่ตรง';
    const state = f.use
      ? html`<span class="badge badge-ok">${TYPE_TEXT[f.use.type]}</span> ${f.use.name ? `แม่แบบ "${f.use.name}"` : 'จับคอลัมน์เอง (ไม่ได้บันทึกแม่แบบ)'} · ${fmtNum(f.read.rows.length)} แถว${f.read.skipped ? ` · ข้าม ${fmtNum(f.read.skipped)} แถว` : ''}`
      : html`<span class="badge badge-warn">${waiting}</span>`;
    const pick = cands.length > 1 || (cands.length && !f.use) ? html` <select class="ar-file-pick" data-f="${i}" aria-label="เลือกแม่แบบของไฟล์ ${f.name}"><option value="">เลือกแม่แบบ</option>
      ${cands.map((c, j) => html`<option value="${j}" ${sameUse(c, f.use) ? raw('selected') : ''}>${c.from ? borrowLabel(c) : c.name} (${TYPE_TEXT[c.type]} · ชีต ${c.sheet})</option>`)}</select>` : '';
    return html`<li><strong>${f.name}</strong> · ${state}${pick} <button type="button" class="btn ar-file-map" data-f="${i}">${f.use ? 'จับคอลัมน์ใหม่' : 'จับคอลัมน์'}</button>
      ${f.read ? raw(rowErrorsHtml(f.read.errors)) : ''}</li>`;
  })}</ul>`.toString();
}

const rightChange = (o, n) => (o.right !== n.right ? html`<div class="imp-warn">สิทธิ ${o.right || '-'} → ${n.right || '-'}</div>` : '');

// preview.conflicts: `an` is the backend's visit label (HN masked unless view.hn); selected: Set of ticked row indexes.
export function opdConflictTableHtml(conflicts, selected) {
  const body = (conflicts || []).map((c) => html`<tr><td><input type="checkbox" class="cf-sel" data-i="${c.i}" ${selected.has(c.i) ? raw('checked') : ''} aria-label="ปรับตามไฟล์ใหม่"></td>
    <td>${visitLabelBE(c.an)}</td><td>${c.name}</td><td class="num">${fmtBaht(c.old.setup)}</td><td class="num">${fmtBaht(c.new.setup)}</td>
    <td class="num">${fmtSigned(c.new.setup - c.old.setup)}</td><td class="num">${fmtBaht(c.old.cr)} → ${fmtBaht(c.new.cr)}${rightChange(c.old, c.new)}</td></tr>`);
  return html`<div class="table-wrap"><table><thead><tr><th><span class="sr-only">เลือก</span></th><th>ครั้งบริการ</th><th>ชื่อ-สกุล</th><th class="num">ยอดเดิม</th>
    <th class="num">ยอดใหม่</th><th class="num">ผลต่าง</th><th class="num">CR</th></tr></thead><tbody>${body}</tbody></table></div>`.toString();
}

function previewHtml(pv, selected) {
  const acc = (pv.byAccount || []).map((a) => html`<tr><td>${a.ar_account || '-'}</td><td>${a.group}</td><td class="num">${fmtNum(a.n)}</td>
    <td class="num">${fmtBaht(a.gross)}</td><td class="num">${fmtBaht(a.main)}</td><td class="num">${fmtBaht(a.cr)}</td></tr>`);
  const c = pv.counts || {};
  return html`<h2>ตรวจก่อนนำเข้า</h2>
    <p>ทั้งหมด ${fmtNum(pv.total)} ครั้งบริการ · ใหม่ ${fmtNum(c.new)} · ซ้ำยอดเท่าเดิม (ข้าม) ${fmtNum(c.same)} · ขัดแย้ง ${fmtNum(c.conflict)}</p>
    <h3>ยอดตามบัญชี (รายการใหม่)</h3>${acc.length ? html`<div class="table-wrap"><table><thead><tr><th>บัญชี</th><th>กลุ่ม</th><th class="num">ครั้ง</th><th class="num">ยอดตั้งหนี้</th><th class="num">หลัก</th><th class="num">CR</th></tr></thead><tbody>${acc}</tbody></table></div>` : html`<p class="muted">ยังไม่มีข้อมูล</p>`}
    ${(pv.unmapped || []).length ? html`<h3>สิทธิที่ยังไม่จับคู่</h3><p class="muted">ไปจับคู่สิทธิในหน้าตั้งค่าลูกหนี้ ยอดจะอยู่ในกลุ่ม "ยังไม่จับคู่" จนกว่าจะจับคู่</p>
      <ul>${pv.unmapped.map((u) => html`<li>${u.right_name || '(ไม่ระบุสิทธิ)'} · ${fmtNum(u.n)} ครั้ง</li>`)}</ul>` : ''}
    ${pv.conflictTotal ? html`<h3>รายการขัดแย้ง ${fmtNum(pv.conflictTotal)} รายการ</h3>
      <p class="muted">ยอดต่างจากที่ตั้งไว้ ติ๊กรายการที่ต้องการปรับตามไฟล์ใหม่ รายการที่ไม่ติ๊กจะคงเดิม</p>
      ${pv.conflictTotal > (pv.conflicts || []).length ? html`<div class="imp-warn">แสดง ${fmtNum(pv.conflicts.length)} รายการแรก ใช้ "ปรับทุกรายการที่ขัดแย้ง" เพื่อครอบคลุมทั้งหมด</div>` : ''}
      <label class="ar-check"><input type="checkbox" id="s-all"> ปรับทุกรายการที่ขัดแย้ง (${fmtNum(pv.conflictTotal)})</label>
      <div id="s-conf">${raw(opdConflictTableHtml(pv.conflicts, selected))}</div>` : ''}`.toString();
}

function summaryHtml(r) {
  return html`<h2>สรุปผลการนำเข้า</h2><ul><li>สร้างรายการใหม่ ${fmtNum(r.created)} · แถว CR ใหม่ ${fmtNum(r.crCreated)}</li>
    <li>ซ้ำยอดเท่าเดิม (ข้าม) ${fmtNum(r.same)}</li><li>ขัดแย้ง ${fmtNum(r.conflicts)} · ปรับตามไฟล์ใหม่ ${fmtNum(r.applied)}</li></ul>
    ${r.capacityWarn ? html`<div class="imp-warn">พื้นที่เก็บข้อมูลใกล้เต็ม ควรแยกข้อมูลไปไฟล์อื่น</div>` : ''}`.toString();
}

export async function mount(root, { params = {} } = {}) {
  const reg = arRegOf(params);
  if (!reg) { root.innerHTML = note('ไม่พบทะเบียนนี้'); return; }
  if (!getSession()) { root.innerHTML = loginBox(`#/ar/${reg}/setup`); return; }
  if (!hasCap('ar.import')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: `นำเข้าข้อมูลตั้งหนี้ ${AR_REGS[reg].short}` })}${regTabsHtml(reg, 'setup')}
    <div id="ar-unmapped"></div>
    <div class="card">
      <div id="s-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์ตั้งหนี้และไฟล์แถว CR มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
        <p>ลากไฟล์ตั้งหนี้ผู้ป่วยนอกจาก HOSxP และไฟล์แถว CR (.xlsx/.xls) มาวางที่นี่ ได้หลายไฟล์พร้อมกัน หรือ</p>
        <label class="btn btn-primary" for="s-file">เลือกไฟล์</label>
        <input id="s-file" type="file" accept=".xlsx,.xls" multiple class="sr-only">
        <p class="muted">ไฟล์ละไม่เกิน 25 MB ระบบอ่านไฟล์ในเบราว์เซอร์ แถวที่สิทธิไม่อยู่ใน MAPPING ของทะเบียนนี้จะไม่ถูกนำเข้า</p>
      </div>
      <p id="s-msg" class="muted" aria-live="polite"></p>
      <div id="s-files"></div>
      <div id="s-mapbox"></div>
      <div id="s-act" hidden><button type="button" class="btn btn-primary" id="s-check">ตรวจสอบไฟล์</button></div>
      <div id="s-combine"></div>
      <div id="s-prog" hidden><progress id="s-bar" max="100" value="0"></progress> <span id="s-prog-t" aria-live="polite"></span></div>
      <div id="s-preview"></div>
      <div id="s-commit" hidden><button type="button" class="btn btn-primary" id="s-go">นำเข้า</button> <button type="button" class="btn" id="s-cancel">ยกเลิก</button></div>
      <div id="s-sum"></div>
    </div>
    <div class="card" id="s-hist" aria-busy="true"><p class="muted">กำลังโหลด...</p></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#s-msg'), filesEl = $('#s-files'), mapEl = $('#s-mapbox'), actEl = $('#s-act'), checkBtn = $('#s-check'), combineEl = $('#s-combine'),
    progEl = $('#s-prog'), barEl = $('#s-bar'), progT = $('#s-prog-t'), previewEl = $('#s-preview'), commitEl = $('#s-commit'), goBtn = $('#s-go'),
    cancelBtn = $('#s-cancel'), sumEl = $('#s-sum'), histEl = $('#s-hist'), fileEl = $('#s-file'), dropEl = $('#s-drop');
  // mapping: null while ar.meta loads, false when it failed, else the register's MAPPING rows
  const st = { files: [], templates: [], borrowedP: null, ownFailed: false, mapping: null, owners: null, busy: false, mapIdx: -1, src: null, importId: null, preview: null, selected: new Set(), all: false };
  const ready = () => st.files.filter((f) => f.read);

  const refresh = () => {
    actEl.hidden = !ready().some((f) => f.use.type === 'SETUP') || !!st.importId;
    checkBtn.disabled = st.busy;
    commitEl.hidden = !st.importId;
    goBtn.disabled = st.busy; cancelBtn.disabled = st.busy;
    const n = st.all ? st.preview?.conflictTotal || 0 : st.selected.size;
    goBtn.textContent = n ? `นำเข้า (ปรับตามไฟล์ใหม่ ${fmtNum(n)} รายการ)` : 'นำเข้า';
  };
  const resetImport = () => { st.importId = null; st.preview = null; st.selected.clear(); st.all = false; previewEl.innerHTML = ''; combineEl.innerHTML = ''; };
  const dropPending = async () => {
    const importId = st.importId;
    resetImport();
    if (!importId) return;
    try { await api('ar.import.cancel', { reg, importId }); } catch { /* the backend clears stale stages itself */ }
  };
  const renderFiles = () => {
    const noSetup = st.files.some((f) => !f.error) && !ready().some((f) => f.use.type === 'SETUP');
    filesEl.innerHTML = setupFilesHtml(st.files) + (noSetup ? html`<p class="muted">ยังไม่มีไฟล์ตั้งหนี้ที่อ่านได้ (ไฟล์แถว CR นำเข้าพร้อมไฟล์ตั้งหนี้เท่านั้น)</p>` : '');
    refresh();
  };
  const closeMap = () => { st.mapIdx = -1; st.src = null; mapEl.innerHTML = ''; };

  async function loadHistory() {
    try { histEl.innerHTML = importHistoryHtml((await api('ar.imports.list', { reg })).imports, 'SETUP'); } catch (e) { histEl.innerHTML = note(msgOf(e, 'โหลดประวัติการนำเข้าไม่สำเร็จ')); }
    histEl.removeAttribute('aria-busy');
  }
  api('ar.meta', { reg }).then((m) => {
    st.mapping = m.mapping || [];
    const b = $('#ar-unmapped');
    if (b) b.innerHTML = unmappedBannerHtml(m) + (st.mapping.length ? '' : html`<div class="imp-warn" role="alert">${NO_MAPPING_MSG}</div>`);
  }).catch(() => { st.mapping = false; });
  api('ar.mappings', { reg }).then((d) => { st.owners = rightOwners(d, reg); }).catch(() => { st.owners = null; });

  function useFile(f, use) {
    const rows = f.model.sheets[use.sheet].rows;
    f.use = use;
    f.read = use.type === 'SETUP' ? applySetupTemplate(rows, use.headerRow, use.spec) : applyCrTemplate(rows, use.headerRow, use.spec);
  }
  function matchFile(f) {
    f.candidates = fileCandidates(f.model, st.templates, TYPES);
    f.borrowed = [];
    const c = autoCandidate(f.candidates); // a fixed-amount CR template is never picked by itself (I4)
    if (c) useFile(f, useOf(c));
  }

  // Files with no template of this register get the other OPD registers' templates as choices (loaded once per page).
  async function offerBorrowed() {
    if (st.ownFailed) return; // own templates unknown: own-first cannot be known, so nothing is borrowed
    const need = st.files.filter((f) => !f.error && !f.use && !f.candidates.length);
    if (!need.length) return;
    if (!st.borrowedP) st.borrowedP = loadBorrowed(api, reg);
    const b = await st.borrowedP;
    for (const f of need) f.borrowed = fileCandidates(f.model, b, TYPES);
  }

  async function handleFiles(list) {
    if (st.busy) return;
    const files = orderSetupFiles([...list]); // R19: the order the setup files apply in (file date, then name)
    if (!files.length) return;
    st.busy = true; refresh();
    await dropPending();
    closeMap(); sumEl.innerHTML = ''; msgEl.textContent = 'กำลังอ่านไฟล์...';
    st.ownFailed = false;
    try { st.templates = (await api('ar.templates.list', { reg })).templates || []; } catch { st.templates = []; st.ownFailed = true; }
    st.files = [];
    for (const f of files) {
      const x = { name: f.name, lastModified: f.lastModified };
      try {
        x.model = await readWorkbookModel(f);
        if (!x.model.sheetNames.length) throw new Error('ไม่พบชีตในไฟล์นี้');
        matchFile(x);
      } catch (e) { x.error = msgOf(e, 'อ่านไฟล์ไม่ได้'); }
      st.files.push(x);
    }
    try { await offerBorrowed(); } catch { /* the register's own templates still work */ }
    msgEl.textContent = '';
    st.busy = false; renderFiles();
  }

  // The column form of the file being mapped: sheet, header row and type above it; any change there re-renders it.
  function renderMap(spec, tplName, focusId) {
    const f = st.files[st.mapIdx];
    const rows = f.model.sheets[st.src.sheet].rows;
    mapEl.innerHTML = html`<h3>จับคอลัมน์: ${f.name}</h3>${raw(sourceBarHtml({ sheets: f.model.sheetNames, ...st.src, types: TYPES }))}
      ${raw(typedTemplateFormHtml(st.src.type, headersAt(rows, st.src.headerRow), spec, { tplName }))}
      <button type="button" class="btn" id="s-mapclose">ปิด</button>`.toString();
    const form = mapEl.querySelector('#t-form');
    bindTypedForm(form, rows, st.src.headerRow);
    form.addEventListener('submit', (e) => { e.preventDefault(); applyForm(false); });
    form.querySelector('#t-save').addEventListener('click', () => applyForm(true));
    mapEl.querySelector('#t-sheet')?.addEventListener('change', (e) => {
      st.src.sheet = e.target.value; st.src.headerRow = guessHeaderRow(f.model.sheets[e.target.value].rows); renderMap(null, '', 't-sheet');
    });
    mapEl.querySelector('#t-hrow').addEventListener('change', (e) => {
      const r = headerRowFrom(e.target.value, rows);
      if (r === null) { toast('แถวหัวคอลัมน์ต้องอยู่ใน 15 แถวแรกของชีต', 'error'); e.target.value = st.src.headerRow + 1; return; }
      st.src.headerRow = r; renderMap(null, '', 't-hrow');
    });
    mapEl.querySelector('#t-type')?.addEventListener('change', (e) => { st.src.type = e.target.value; renderMap(null, '', 't-type'); });
    mapEl.querySelector('#s-mapclose').addEventListener('click', closeMap);
    if (focusId) mapEl.querySelector(`#${focusId}`)?.focus();
  }
  function openMap(i) {
    const f = st.files[i];
    if (!f || f.error) return;
    st.mapIdx = i;
    const sheet = f.use ? f.use.sheet : f.model.sheetNames.find((n) => f.model.sheets[n].rows.length) || f.model.sheetNames[0];
    st.src = f.use ? { sheet, headerRow: f.use.headerRow, type: f.use.type } : { sheet, headerRow: guessHeaderRow(f.model.sheets[sheet].rows), type: 'SETUP' };
    renderMap(f.use ? f.use.spec : null, f.use ? f.use.name : '');
    mapEl.querySelector('#t-keymode')?.focus();
  }

  // save: the template is saved first (VN key: samples confirmed), then the other files without a template are matched again.
  async function applyForm(save) {
    const f = st.files[st.mapIdx];
    if (!f || st.busy) return;
    const v = readTypedForm(mapEl.querySelector('#t-form'));
    const { type, sheet, headerRow } = st.src;
    const r = save ? confirmedSpec(type, v) : typedTemplateFromForm(type, v);
    if (r.error) { toast(r.error, 'error'); return; }
    const headers = headersAt(f.model.sheets[sheet].rows, headerRow);
    if (specColumnsOf(r.spec).some((c) => columnIndex(headers, c) < 0)) { toast('ไม่พบคอลัมน์ที่เลือกในไฟล์นี้', 'error'); return; }
    const name = save ? v.tplName : '';
    if (save && (!name || name.length > TEMPLATE_NAME_MAX)) { toast(`กรุณาตั้งชื่อแม่แบบ (ไม่เกิน ${TEMPLATE_NAME_MAX} ตัวอักษร)`, 'error'); return; }
    st.busy = true; refresh();
    try {
      if (save) {
        await api('ar.templates.save', { reg, name, payer: '', spec: r.spec });
        toast('บันทึกแม่แบบแล้ว', 'success');
        try { st.templates = (await api('ar.templates.list', { reg })).templates || []; } catch { /* keep the list we had */ }
      }
      await dropPending();
      useFile(f, { name, type, spec: r.spec, sheet, headerRow });
      if (save) for (const g of st.files) if (g !== f && !g.error && !g.use) matchFile(g);
      closeMap();
      if (save) await offerBorrowed();
    } catch (e) { toast(msgOf(e, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); }
    st.busy = false; renderFiles();
  }

  async function pickTemplate(sel) {
    const f = st.files[Number(sel.dataset.f)];
    const c = sel.value === '' ? null : [...(f?.candidates || []), ...(f?.borrowed || [])][Number(sel.value)];
    if (!c || st.busy) return;
    if (!c.from) { await dropPending(); useFile(f, useOf(c)); closeMap(); renderFiles(); return; }
    // a borrowed template is copied into this register first; no copy, nothing used. The page stays busy until the
    // pending import is dropped and the other files are matched again, so a second pick cannot save a duplicate copy.
    st.busy = true; refresh();
    try {
      let r;
      try { r = await adoptFresh(api, reg, c); } catch (e) { toast(msgOf(e, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); return; }
      st.templates = r.templates;
      await dropPending();
      refreshAdopted(f, st.templates, TYPES); // the copy is this file's own template now: no borrowed options left
      useFile(f, useOf({ ...c, name: r.template.name })); closeMap();
      for (const g of st.files) if (g !== f && !g.error && !g.use) matchFile(g);
      try { await offerBorrowed(); } catch { /* own templates still work */ }
    } finally { st.busy = false; renderFiles(); }
  }

  async function check() {
    if (st.busy) return;
    if (st.mapping === null) { msgEl.textContent = 'กำลังโหลด MAPPING ของทะเบียนนี้ กรุณารอสักครู่'; return; }
    if (st.mapping === false) { msgEl.textContent = 'โหลด MAPPING ของทะเบียนนี้ไม่สำเร็จ กรุณารีเฟรชหน้า'; return; }
    if (!st.mapping.length) { msgEl.textContent = NO_MAPPING_MSG; return; }
    const used = ready();
    const pack = (type) => used.filter((f) => f.use.type === type)
      .map((f) => ({ name: f.name, lastModified: f.lastModified, rows: f.read.rows, template: crTemplateOf(f.use) }));
    const combined = combineOpdSetup({ setupFiles: pack('SETUP'), crFiles: pack('CR') }, st.mapping);
    const idle = st.files.filter((f) => !f.error && !f.read).length;
    combineEl.innerHTML = skippedRightsHtml(combined.skippedRights, st.owners) + html`${idle ? html`<div class="imp-warn">ไม่ได้ใช้ ${fmtNum(idle)} ไฟล์ (ยังไม่ได้เลือกแม่แบบหรือจับคอลัมน์)</div>` : ''}
      ${opdSetupWarnings(combined.stats, combined.winners).map((w) => html`<div class="imp-warn">${w}</div>`)}
      ${raw(crUnplacedHtml(combined.stats, combined.crAmbiguousRows, combined.crNotFoundRows))}`;
    if (!combined.rows.length) { msgEl.textContent = NO_ROWS_MSG; return; }
    msgEl.textContent = '';
    st.busy = true; refresh();
    progEl.hidden = false; sumEl.innerHTML = '';
    try {
      const out = await runArImport(api, { reg, kind: 'SETUP', fileNames: used.map((f) => f.name), rows: combined.rows }, {
        onProgress: ({ sent, total }) => { barEl.value = Math.round((sent / total) * 100); progT.textContent = `${fmtNum(sent)} / ${fmtNum(total)} แถว`; },
      });
      st.importId = out.importId; st.preview = out.preview;
      renderPreview();
    } catch (e) { msgEl.textContent = msgOf(e, 'ตรวจไฟล์ไม่สำเร็จ'); }
    progEl.hidden = true; st.busy = false; refresh();
  }

  function renderPreview() {
    previewEl.innerHTML = previewHtml(st.preview, st.selected);
    const allEl = previewEl.querySelector('#s-all');
    const confEl = previewEl.querySelector('#s-conf');
    allEl?.addEventListener('change', () => {
      st.all = allEl.checked;
      confEl.querySelectorAll('.cf-sel').forEach((cb) => { cb.checked = st.all || st.selected.has(Number(cb.dataset.i)); cb.disabled = st.all; });
      refresh();
    });
    confEl?.addEventListener('change', (e) => {
      const cb = e.target.closest('.cf-sel');
      if (!cb) return;
      if (cb.checked) st.selected.add(Number(cb.dataset.i)); else st.selected.delete(Number(cb.dataset.i));
      refresh();
    });
  }

  async function commit() {
    if (st.busy || !st.importId) return;
    st.busy = true; refresh();
    try {
      const res = await commitArImport(api, commitPayload(reg, st.importId, st.selected, st.all));
      sumEl.innerHTML = summaryHtml(res);
      toast('นำเข้าแล้ว', 'success');
      resetImport(); closeMap(); st.files = []; filesEl.innerHTML = '';
      loadHistory();
    } catch (e) { msgEl.textContent = msgOf(e, 'นำเข้าไม่สำเร็จ'); }
    st.busy = false; refresh();
  }

  filesEl.addEventListener('click', (e) => { const b = e.target.closest('.ar-file-map'); if (b && !st.busy) openMap(Number(b.dataset.f)); });
  filesEl.addEventListener('change', (e) => { const s = e.target.closest('.ar-file-pick'); if (s) pickTemplate(s); });
  fileEl.addEventListener('change', () => { handleFiles(fileEl.files); fileEl.value = ''; });
  dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('over'); });
  dropEl.addEventListener('dragleave', () => dropEl.classList.remove('over'));
  dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('over'); handleFiles(e.dataTransfer?.files || []); });
  dropEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileEl.click(); } });
  checkBtn.addEventListener('click', check);
  goBtn.addEventListener('click', commit);
  cancelBtn.addEventListener('click', async () => { st.busy = true; refresh(); await dropPending(); st.busy = false; refresh(); toast('ยกเลิกแล้ว'); });
  refresh();
  loadHistory();
}
