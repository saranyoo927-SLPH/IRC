// The file list of the OPD setup import (R2 spec 6.5), shared by the per-register setup page and the all-registers page:
// HOSxP setup files and CR files, each read through a typed column template (SETUP or CR) of one register, the other
// OPD registers' templates offered to borrow, and the form that maps a file's columns (and saves the template).
import { html, raw } from '../html.js';
import { fmtNum } from '../format.js';
import { toast } from '../ui/toast.js';
import { readWorkbookModel, SETUP_MAX_FILE_BYTES } from './view-util.js';
import { applySetupTemplate, applyCrTemplate, specColumnsOf, autoCandidate } from './opd-map.js';
import { columnIndex } from './rep-map.js';
import { orderSetupFiles } from './setup-parse.js';
import {
  TYPE_TEXT, TEMPLATE_NAME_MAX, typedTemplateFormHtml, typedTemplateFromForm, confirmedSpec, readTypedForm, bindTypedForm,
  rowErrorsHtml, guessHeaderRow, headersAt, headerRowFrom, fileCandidates, sourceBarHtml,
} from './opd-forms.js';
import { loadBorrowed, adoptFresh, borrowLabel, ownTemplatesFailed } from './borrow.js';

const TYPES = ['SETUP', 'CR'];
const msgOf = (e, fallback) => (e && e.message) || fallback;
const useOf = (c) => ({ name: c.name, type: c.type, spec: c.spec, sheet: c.sheet, headerRow: c.headerRow });
const sameUse = (c, u) => !!u && c.name === u.name && c.type === u.type && c.sheet === u.sheet;
// After a borrowed template was copied into this register: the file's own candidates are re-read (they now include the
// copy) and its borrowed offers are dropped, so the select cannot invite a second copy.
export function refreshAdopted(f, templates, types) {
  f.candidates = fileCandidates(f.model, templates, types);
  f.borrowed = [];
}
// The group a CR file's rows compete in (combineOpdSetup: the newest file of a template wins each visit): the template
// name, or for columns mapped without saving a template, those columns.
export const crTemplateOf = (use) => (use.name ? `name:${use.name}` : `spec:${JSON.stringify(use.spec)}`);

// One line per picked file: the template in use and what it read, a choice whenever a template that fits is not the one
// in use (several fit, a fixed-amount one is never picked by itself, or the columns were mapped by hand), and a button
// to map the columns (again).
// files: [{ name, error } | { name, use?: { type, name, sheet }, read?, candidates? }]
export function setupFilesHtml(files) {
  return html`<ul>${(files || []).map((f, i) => {
    if (f.error) return html`<li><strong>${f.name}</strong> · <span class="badge badge-error">อ่านไม่ได้</span> ${f.error}</li>`;
    const own = f.candidates || [], borrowed = f.borrowed || [];
    const cands = [...own, ...borrowed]; // borrowed templates are only offered, never picked by themselves
    const waiting = borrowed.length && !own.length ? 'ยังไม่มีแม่แบบของทะเบียนนี้ที่ตรง — เลือกแม่แบบจากทะเบียน OPD อื่น หรือจับคอลัมน์' : cands.length > 1 ? 'ตรงกับหลายแม่แบบ — เลือกแม่แบบ' : cands.length ? (autoCandidate(own) ? 'เลือกแม่แบบ' : 'เลือกแม่แบบ (แม่แบบยอดคงที่ต่อแถว ระบบไม่เลือกให้เอง)') : f.ownFailed ? 'โหลดแม่แบบไม่สำเร็จ' : 'ยังไม่มีแม่แบบที่ตรง';
    const state = f.use
      ? html`<span class="badge badge-ok">${TYPE_TEXT[f.use.type]}</span> ${f.use.name ? `แม่แบบ "${f.use.name}"` : 'จับคอลัมน์เอง (ไม่ได้บันทึกแม่แบบ)'} · ${fmtNum(f.read.rows.length)} แถว${f.read.skipped ? ` · ข้าม ${fmtNum(f.read.skipped)} แถว` : ''}`
      : html`<span class="badge badge-warn">${waiting}</span>`;
    const pick = cands.some((c) => !sameUse(c, f.use)) ? html` <select class="ar-file-pick" data-f="${i}" aria-label="เลือกแม่แบบของไฟล์ ${f.name}"><option value="">เลือกแม่แบบ</option>
      ${cands.map((c, j) => html`<option value="${j}" ${sameUse(c, f.use) ? raw('selected') : ''}>${c.from ? borrowLabel(c) : c.name} (${TYPE_TEXT[c.type]} · ชีต ${c.sheet})</option>`)}</select>` : '';
    return html`<li><strong>${f.name}</strong> · ${state}${pick} <button type="button" class="btn ar-file-map" data-f="${i}">${f.use ? 'จับคอลัมน์ใหม่' : 'จับคอลัมน์'}</button>
      ${f.read ? raw(rowErrorsHtml(f.read.errors)) : ''}</li>`;
  })}</ul>`.toString();
}

// The files in use (those with `read`) as combineOpdSetup takes them, split by template type; a CR file carries the
// group its rows compete in.
export function packSetupFiles(ready) {
  const pack = (type) => ready.filter((f) => f.use.type === type)
    .map((f) => ({ name: f.name, lastModified: f.lastModified, rows: f.read.rows, template: crTemplateOf(f.use) }));
  return { setupFiles: pack('SETUP'), crFiles: pack('CR') };
}

// Draws the drop box, the file list and the column form into `box` and runs them; templates are read from, saved to and
// borrowed for `reg`. msgEl, the page's message line, is moved under the drop box. beforeChange(kind) is awaited before
// the files ('files') or a file's template ('template') change; if it rejects, nothing changes and msgEl says so.
// onChange() runs after the file list is drawn and whenever busy() changes. lock(true) while the page checks or imports.
export function mountSetupFiles(box, { api, reg, hint, msgEl, onChange = () => {}, beforeChange = async () => {} }) {
  box.innerHTML = html`<div id="s-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์ตั้งหนี้และไฟล์แถว CR มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
        <p>ลากไฟล์ตั้งหนี้ผู้ป่วยนอกจาก HOSxP และไฟล์แถว CR (.xlsx/.xls) มาวางที่นี่ ได้หลายไฟล์พร้อมกัน หรือ</p>
        <label class="btn btn-primary" for="s-file">เลือกไฟล์</label>
        <input id="s-file" type="file" accept=".xlsx,.xls" multiple class="sr-only">
        <p class="muted">${hint}</p>
      </div>
      <div id="s-files"></div>
      <div id="s-mapbox"></div>`.toString();
  const $ = (s) => box.querySelector(s);
  const filesEl = $('#s-files'), mapEl = $('#s-mapbox'), fileEl = $('#s-file'), dropEl = $('#s-drop');
  // the message line sits under the drop box, above the file list (the box is drawn once, here)
  if (msgEl) dropEl.after(msgEl);
  const say = (text) => { if (msgEl) msgEl.textContent = text; };
  // busy: files are being read or a template saved or copied here; locked: the page is checking or importing (lock)
  const st = { files: [], templates: [], borrowedP: null, ownFailed: false, busy: false, locked: false, mapIdx: -1, src: null };
  const ready = () => st.files.filter((f) => f.read);
  const blocked = () => st.busy || st.locked;

  const renderFiles = () => {
    const noSetup = st.files.some((f) => !f.error) && !ready().some((f) => f.use.type === 'SETUP');
    filesEl.innerHTML = setupFilesHtml(st.files) + (noSetup ? html`<p class="muted">ยังไม่มีไฟล์ตั้งหนี้ที่อ่านได้ (ไฟล์แถว CR นำเข้าพร้อมไฟล์ตั้งหนี้เท่านั้น)</p>` : '');
    onChange();
  };
  const closeMap = () => { st.mapIdx = -1; st.src = null; mapEl.innerHTML = ''; };
  // beforeChange should never reject (neither page's does); if it does, the line says so and the caller changes nothing
  async function mayChange(kind) {
    try { await beforeChange(kind); return true; } catch { say('ทำรายการไม่สำเร็จ'); return false; }
  }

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
    if (blocked()) return;
    const files = orderSetupFiles([...list]); // R19: the order the setup files apply in (file date, then name)
    if (!files.length) return;
    st.busy = true; onChange();
    try {
      if (!(await mayChange('files'))) return;
      closeMap(); say('กำลังอ่านไฟล์...');
      st.ownFailed = false;
      try { st.templates = (await api('ar.templates.list', { reg })).templates || []; } catch { st.templates = []; st.ownFailed = true; }
      st.files = [];
      for (const f of files) {
        const x = { name: f.name, lastModified: f.lastModified, ownFailed: st.ownFailed };
        try {
          x.model = await readWorkbookModel(f, { maxBytes: SETUP_MAX_FILE_BYTES });
          if (!x.model.sheetNames.length) throw new Error('ไม่พบชีตในไฟล์นี้');
          matchFile(x);
        } catch (e) { x.error = msgOf(e, 'อ่านไฟล์ไม่ได้'); }
        st.files.push(x);
      }
      try { await offerBorrowed(); } catch { /* the register's own templates still work */ }
      say(st.ownFailed ? ownTemplatesFailed(reg) : '');
    } finally { st.busy = false; renderFiles(); }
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
    if (!f || blocked()) return;
    const v = readTypedForm(mapEl.querySelector('#t-form'));
    const { type, sheet, headerRow } = st.src;
    const r = save ? confirmedSpec(type, v) : typedTemplateFromForm(type, v);
    if (r.error) { toast(r.error, 'error'); return; }
    const headers = headersAt(f.model.sheets[sheet].rows, headerRow);
    if (specColumnsOf(r.spec).some((c) => columnIndex(headers, c) < 0)) { toast('ไม่พบคอลัมน์ที่เลือกในไฟล์นี้', 'error'); return; }
    const name = save ? v.tplName : '';
    if (save && (!name || name.length > TEMPLATE_NAME_MAX)) { toast(`กรุณาตั้งชื่อแม่แบบ (ไม่เกิน ${TEMPLATE_NAME_MAX} ตัวอักษร)`, 'error'); return; }
    st.busy = true; onChange();
    try {
      if (save) {
        await api('ar.templates.save', { reg, name, payer: '', spec: r.spec });
        toast('บันทึกแม่แบบแล้ว', 'success');
        try {
          st.templates = (await api('ar.templates.list', { reg })).templates || [];
          // the list loads now, so its failure at the drop no longer holds: the badges and the line are cleared
          if (st.ownFailed) { st.ownFailed = false; for (const g of st.files) g.ownFailed = false; say(''); }
        } catch { /* keep the list we had */ }
      }
      await beforeChange('template');
      useFile(f, { name, type, spec: r.spec, sheet, headerRow });
      // saved: the file lists the new template (picked) among those that fit, and borrows nothing now that one is its own
      if (save) { refreshAdopted(f, st.templates, TYPES); for (const g of st.files) if (g !== f && !g.error && !g.use) matchFile(g); }
      closeMap();
      if (save) await offerBorrowed();
    } catch (e) { toast(msgOf(e, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); } finally { st.busy = false; renderFiles(); }
  }

  async function pickTemplate(sel) {
    const f = st.files[Number(sel.dataset.f)];
    const c = sel.value === '' ? null : [...(f?.candidates || []), ...(f?.borrowed || [])][Number(sel.value)];
    // nothing picked, or busy: nothing changes, and the list is drawn again so the select shows the template in use
    if (!c || blocked()) { renderFiles(); return; }
    if (!c.from) {
      if (await mayChange('template')) { useFile(f, useOf(c)); closeMap(); }
      renderFiles(); return;
    }
    // a borrowed template is copied into this register first; no copy, nothing used. The page stays busy until the
    // pending import is dropped and the other files are matched again, so a second pick cannot save a duplicate copy.
    st.busy = true; onChange();
    try {
      let r;
      try { r = await adoptFresh(api, reg, c); } catch (e) { toast(msgOf(e, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); return; }
      st.templates = r.templates;
      // the copy is this register's own template now, used or not: no file is offered it to borrow again, so no second copy.
      // The picked file is refreshed even when its columns were mapped by hand (it has a use but kept its borrowed offers).
      for (const g of st.files) if (g === f || (!g.error && !g.use)) refreshAdopted(g, st.templates, TYPES);
      if (!(await mayChange('template'))) { try { await offerBorrowed(); } catch { /* own templates still work */ } return; }
      useFile(f, useOf({ ...c, name: r.template.name })); closeMap();
      for (const g of st.files) if (g !== f && !g.error && !g.use) matchFile(g);
      try { await offerBorrowed(); } catch { /* own templates still work */ }
    } finally { st.busy = false; renderFiles(); }
  }

  filesEl.addEventListener('click', (e) => { const b = e.target.closest('.ar-file-map'); if (b && !blocked()) openMap(Number(b.dataset.f)); });
  filesEl.addEventListener('change', (e) => { const s = e.target.closest('.ar-file-pick'); if (s) pickTemplate(s); });
  fileEl.addEventListener('change', () => { handleFiles(fileEl.files); fileEl.value = ''; });
  dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('over'); });
  dropEl.addEventListener('dragleave', () => dropEl.classList.remove('over'));
  dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('over'); handleFiles(e.dataTransfer?.files || []); });
  dropEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileEl.click(); } });

  return {
    files: () => [...st.files],
    ready,
    idle: () => st.files.filter((f) => !f.error && !f.read).length,
    busy: () => st.busy,
    // A loose guard: new files, template picks, the column-map buttons and the form's apply and save wait for unlock, but
    // the open column form's own controls (sheet, header row, file type, close) still work, as they change no file.
    lock: (on) => { st.locked = !!on; },
    clear: () => { closeMap(); st.files = []; filesEl.innerHTML = ''; },
  };
}
