// REP/Statement import of an OPD register (R2 spec 6.6): like the IPD page, but the file is read through a typed REP
// template keyed by the visit (HN + date + time, HN + VN or a key column); rows without a time match on HN + date.
// Every sheet whose header holds the mapped columns is read, as one import (an NHSO OP STM keeps its visits on three
// detail sheets after its summary sheets): see ar/opd-rep-sheets.js.
import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { AR_REGS, arRegOf, regTabsHtml } from '../ar/registers.js';
import { round2 } from '../ar/util.js';
import { columnIndex } from '../ar/rep-map.js';
import { specColumnsOf } from '../ar/opd-map.js';
import { runArImport, commitArImport } from '../ar/import-run.js';
import { readWorkbookModel, importHistoryHtml, NO_ROWS_MSG, unmappedBannerHtml } from '../ar/view-util.js';
import {
  TEMPLATE_NAME_MAX, typedTemplateFormHtml, typedTemplateFromForm, confirmedSpec, readTypedForm, bindTypedForm, ambiguousHtml, rowErrorsHtml,
  headersAt, headerRowFrom, fileCandidates, sourceBarHtml, visitLabelBE,
} from '../ar/opd-forms.js';
import { repSourceOf, repHeaderRowOf, readOpdRepSheets, rowsWhere, onePerTemplate, refsAt } from '../ar/opd-rep-sheets.js';
import { loadBorrowed, adoptFresh, borrowLabel, ownTemplatesFailed } from '../ar/borrow.js';
import { repPreviewHtml, templateChoiceHtml, MANY_TEMPLATES_MSG } from './ar-rep.js';

const msgOf = (e, fallback) => (e && e.message) || fallback;
// The date and time of a read row: from its key, or the date alone of a row without a time. The HN is never shown.
const visitOf = (r) => { const p = r.key ? r.key.split('|') : ['', r.date, '']; return { date: p[1], time: p[2] ? `${p[2].slice(0, 2)}:${p[2].slice(2)}` : '-' }; };

export const OPD_NOT_FOUND_HEADER = ['ชีต', 'แถวที่', 'ครั้งบริการ', 'งวด', 'ยอดชดเชย'];

// What the template read: the sheets read (when more than one) and the rows they repeat, rows per ref, rows without a
// time, row errors, and a sample of 10 rows (no HN).
export function opdRepRowsHtml(res) {
  const sheets = res.sheets || [];
  const many = sheets.length > 1;
  const dup = res.dupInRound || { n: 0, refs: [] };
  const byRef = new Map();
  for (const r of res.rows) {
    const x = byRef.get(r.ref) || { rows: 0, comp: 0 };
    x.rows++; x.comp += r.comp; byRef.set(r.ref, x);
  }
  const refs = [...byRef].map(([ref, x]) => html`<tr><td>${ref}</td><td class="num">${fmtNum(x.rows)}</td><td class="num">${fmtBaht(round2(x.comp))}</td></tr>`);
  const noTime = res.rows.filter((r) => !r.key).length;
  const sample = res.rows.slice(0, 10).map((r) => {
    const v = visitOf(r);
    return html`<tr><td>${fmtDateBE(v.date)}</td><td>${v.time}</td><td>${r.ref}</td><td class="num">${fmtBaht(r.comp)}</td><td class="num">${r.cr === null ? '-' : fmtBaht(r.cr)}</td></tr>`;
  });
  return html`<h2>ข้อมูลที่อ่านได้</h2>${many ? html`<p>${`อ่าน ${fmtNum(sheets.length)} ชีตที่หัวคอลัมน์ตรงกัน: ${sheets.map((x) => `${x.sheet} ${fmtNum(x.rows)} แถว`).join(' · ')}`}</p>` : ''}
    <p>${fmtNum(res.rows.length)} แถว · ข้าม ${fmtNum(res.skipped)} แถว (ไม่มี HN ที่อ่านได้)${res.errors.length ? ` · ผิดพลาด ${fmtNum(res.errors.length)} แถว` : ''}</p>
    ${dup.n ? html`<div class="imp-warn">${`ซ้ำในรอบนี้ ${fmtNum(dup.n)} แถว (ไม่ส่ง): ${rowsWhere(dup.refs, many)}`}</div>` : ''}
    ${noTime ? html`<div class="imp-warn">ไม่มีเวลา ${fmtNum(noTime)} แถว (จับคู่ด้วย HN + วันที่ ถ้า HN นั้นมีหลายครั้งในวันเดียวจะเป็น "กำกวม" และไม่ลงผล)</div>` : ''}
    ${raw(rowErrorsHtml(res.errors))}
    ${res.rows.length ? html`<div class="table-wrap"><table><thead><tr><th>งวด</th><th class="num">แถว</th><th class="num">ยอดชดเชย</th></tr></thead><tbody>${refs}</tbody></table></div>
      <h3>ตัวอย่าง 10 แถวแรก</h3><div class="table-wrap"><table><thead><tr><th>วันที่รับบริการ</th><th>เวลา</th><th>งวด</th><th class="num">ชดเชย</th><th class="num">CR</th></tr></thead><tbody>${sample}</tbody></table></div>` : ''}`.toString();
}

// Export rows [ชีต, แถวที่ (sheet row), ครั้งบริการ, งวด, ยอด] (OPD_NOT_FOUND_HEADER) of the preview's notFound items
// (nf.i: 0-based into the rows sent), read from the snapshot { rows, refs } of what was sent. The visit is the backend's
// label (HN masked unless view.hn), never the key held in the browser. OPD notFound rows are not merged, so each row is
// its own.
export function opdNotFoundRows(sent, notFound) {
  const out = [];
  if (!sent) return out;
  for (const nf of notFound || []) {
    const r = sent.rows[nf.i], at = sent.refs[nf.i];
    if (r && at) out.push([at.sheet, at.row, visitLabelBE(nf.an), r.ref, r.comp]);
  }
  return out;
}

function summaryHtml(r) {
  return html`<h2>สรุปผลการนำเข้า</h2><ul><li>บันทึกผล ${fmtNum(r.results)} รายการ · ปรับยอดทะเบียน ${fmtNum(r.cases)} รายการ</li>
    <li>ไม่พบใน IRIS ${fmtNum(r.notFound)} · กำกวม (ไม่ลง) ${fmtNum(r.ambiguous)} · ซ้ำ (ข้าม) ${fmtNum(r.dup)} · ไม่มีแถว CR ${fmtNum(r.crMissing)}</li></ul>
    ${r.capacityWarn ? html`<div class="imp-warn">พื้นที่เก็บข้อมูลใกล้เต็ม ควรแยกข้อมูลไปไฟล์อื่น</div>` : ''}`.toString();
}

export async function mount(root, { params = {} } = {}) {
  const reg = arRegOf(params);
  if (!reg) { root.innerHTML = note('ไม่พบทะเบียนนี้'); return; }
  if (!getSession()) { root.innerHTML = loginBox(`#/ar/${reg}/rep`); return; }
  if (!hasCap('ar.import')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: `นำเข้า REP ${AR_REGS[reg].short}` })}${regTabsHtml(reg, 'rep')}
    <div id="ar-unmapped"></div>
    <div class="card">
      <div id="r-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์ REP/Statement มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
        <p>ลากไฟล์ REP/Statement ผู้ป่วยนอก (.xlsx/.xls) มาวางที่นี่ หรือ</p>
        <label class="btn btn-primary" for="r-file">เลือกไฟล์</label>
        <input id="r-file" type="file" accept=".xlsx,.xls" class="sr-only">
        <p class="muted">ไฟล์ละไม่เกิน 25 MB ระบบอ่านไฟล์ในเบราว์เซอร์แล้วส่งเป็นชุด</p>
      </div>
      <p id="r-msg" class="muted" aria-live="polite"></p>
      <div id="r-tplbox"></div>
      <div id="r-src"></div>
      <div id="r-mapbox"></div>
      <div id="r-rows"></div>
      <div id="r-act" hidden><button type="button" class="btn btn-primary" id="r-check">ตรวจกับทะเบียน</button></div>
      <div id="r-prog" hidden><progress id="r-bar" max="100" value="0"></progress> <span id="r-prog-t" aria-live="polite"></span></div>
      <div id="r-preview"></div>
      <div id="r-commit" hidden><button type="button" class="btn btn-primary" id="r-go">นำเข้า</button> <button type="button" class="btn" id="r-cancel">ยกเลิก</button></div>
      <div id="r-sum"></div>
    </div>
    <div class="card" id="r-hist" aria-busy="true"><p class="muted">กำลังโหลด...</p></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#r-msg'), tplEl = $('#r-tplbox'), srcEl = $('#r-src'), mapEl = $('#r-mapbox'), rowsEl = $('#r-rows'), actEl = $('#r-act'), checkBtn = $('#r-check'),
    progEl = $('#r-prog'), barEl = $('#r-bar'), progT = $('#r-prog-t'), previewEl = $('#r-preview'), commitEl = $('#r-commit'), goBtn = $('#r-go'),
    cancelBtn = $('#r-cancel'), sumEl = $('#r-sum'), histEl = $('#r-hist'), fileEl = $('#r-file'), dropEl = $('#r-drop');
  const st = { busy: false, fileName: '', model: null, sheet: '', headerRow: 0, templates: [], borrowedP: null, ownFailed: false, payers: [], read: null, tplName: '', payer: '', importId: null, preview: null, sent: null };
  // sent: the snapshot { rows, refs, many } of the rows the pending import was built from; the preview's positions refer to it
  const rowsOf = () => st.model?.sheets[st.sheet]?.rows || [];

  const refresh = () => {
    actEl.hidden = !(st.read && st.read.rows.length) || !!st.importId;
    checkBtn.disabled = st.busy;
    commitEl.hidden = !st.importId;
    goBtn.disabled = st.busy; cancelBtn.disabled = st.busy;
    const pick = $('#r-tpl'); // a template choice waits while a copy is saved
    if (pick) pick.disabled = st.busy;
  };
  const resetImport = () => { st.importId = null; st.preview = null; st.sent = null; previewEl.innerHTML = ''; };
  const dropPending = async () => {
    if (!st.importId) return;
    const importId = st.importId;
    resetImport();
    try { await api('ar.import.cancel', { reg, importId }); } catch { /* the backend clears stale stages itself */ }
  };
  const clearRead = () => { dropPending(); st.read = null; rowsEl.innerHTML = ''; refresh(); };
  async function loadHistory() {
    try { histEl.innerHTML = importHistoryHtml((await api('ar.imports.list', { reg })).imports, 'REP'); } catch (e) { histEl.innerHTML = note(msgOf(e, 'โหลดประวัติการนำเข้าไม่สำเร็จ')); }
    histEl.removeAttribute('aria-busy');
  }
  api('ar.meta', { reg }).then((m) => { st.payers = m.payers || []; const b = $('#ar-unmapped'); if (b) b.innerHTML = unmappedBannerHtml(m); }).catch(() => { /* the payer list stays empty: nothing can be sent */ });

  // Sheet and header row of the file (the form shows that sheet's columns); a change there shows an empty column form.
  function renderSource() {
    srcEl.innerHTML = sourceBarHtml({ sheets: st.model.sheetNames, sheet: st.sheet, headerRow: st.headerRow, types: ['REP'] });
    srcEl.querySelector('#t-sheet')?.addEventListener('change', (e) => {
      st.sheet = e.target.value; st.headerRow = repHeaderRowOf(rowsOf()); clearRead(); renderSource(); renderMapping(null, '', '');
      srcEl.querySelector('#t-sheet').focus();
    });
    srcEl.querySelector('#t-hrow').addEventListener('change', (e) => {
      const r = headerRowFrom(e.target.value, rowsOf());
      if (r === null) { toast('แถวหัวคอลัมน์ต้องอยู่ใน 15 แถวแรกของชีต', 'error'); e.target.value = st.headerRow + 1; return; }
      st.headerRow = r; clearRead(); renderMapping(null, '', '');
    });
  }

  function renderMapping(spec, payer, tplName) {
    const rows = rowsOf();
    mapEl.innerHTML = typedTemplateFormHtml('REP', headersAt(rows, st.headerRow), spec, { payers: st.payers.map((p) => ({ v: p, sel: p === payer })), tplName });
    const form = mapEl.querySelector('#t-form');
    bindTypedForm(form, rows, st.headerRow);
    form.addEventListener('submit', (e) => { e.preventDefault(); readRows(form); });
    form.querySelector('#t-save').addEventListener('click', () => saveTemplate(form));
  }

  function readRows(form) {
    if (st.busy) return;
    const v = readTypedForm(form);
    const { spec, error } = typedTemplateFromForm('REP', v);
    if (error) { toast(error, 'error'); return; }
    if (!st.payers.length) { toast('โหลดรายชื่อผู้จ่ายไม่สำเร็จ กรุณารีเฟรชหน้า', 'error'); return; }
    if (!v.payer) { toast('กรุณาเลือกผู้จ่าย', 'error'); return; }
    if (spec.ref.fixed && !v.fixedRef) { toast('กรุณาพิมพ์เลขงวด', 'error'); return; }
    dropPending(); sumEl.innerHTML = '';
    const rows = rowsOf();
    // a header the user picked must exist in this file
    if (specColumnsOf(spec).some((c) => columnIndex(headersAt(rows, st.headerRow), c) < 0)) { msgEl.textContent = 'ไม่พบคอลัมน์ที่เลือกในไฟล์นี้'; return; }
    st.read = readOpdRepSheets(st.model, spec, { sheet: st.sheet, headerRow: st.headerRow, fileName: st.fileName, fixedRef: v.fixedRef, reg, payer: v.payer });
    st.payer = v.payer; st.tplName = v.tplName;
    msgEl.textContent = st.read.rows.length ? '' : NO_ROWS_MSG;
    rowsEl.innerHTML = opdRepRowsHtml(st.read);
    refresh();
  }

  async function saveTemplate(form) {
    const v = readTypedForm(form);
    const { spec, error } = confirmedSpec('REP', v);
    if (error) { toast(error, 'error'); return; }
    if (!v.tplName || v.tplName.length > TEMPLATE_NAME_MAX) { toast(`กรุณาตั้งชื่อแม่แบบ (ไม่เกิน ${TEMPLATE_NAME_MAX} ตัวอักษร)`, 'error'); return; }
    if (!v.payer) { toast('กรุณาเลือกผู้จ่าย', 'error'); return; }
    try {
      await api('ar.templates.save', { reg, name: v.tplName, payer: v.payer, spec });
      toast('บันทึกแม่แบบแล้ว', 'success');
      st.templates = (await api('ar.templates.list', { reg })).templates || [];
    } catch (e) { toast(msgOf(e, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); }
  }

  // A template that fits: its sheet and header row, and its columns in the form for the user to check.
  function useTemplate(c) {
    st.sheet = c.sheet; st.headerRow = c.headerRow;
    renderSource(); renderMapping(c.spec, c.payer, c.name);
    msgEl.textContent = `ใช้แม่แบบ "${c.name}" ตรวจสอบคอลัมน์แล้วกด "อ่านข้อมูล"`;
  }

  // No template of this register fits: the other OPD registers' templates that fit are offered (never picked by themselves,
  // shown whenever at least one fits); the mapping form below stays available. Picking one copies it into this register first.
  async function offerBorrowed(model) {
    if (st.ownFailed) return;
    let b = [];
    try {
      if (!st.borrowedP) st.borrowedP = loadBorrowed(api, reg);
      b = onePerTemplate(fileCandidates(model, await st.borrowedP, ['REP']));
    } catch { return; }
    if (!b.length || st.model !== model) return;
    tplEl.innerHTML = templateChoiceHtml(b.map((c) => ({ ...c, name: borrowLabel(c) }))).replace(MANY_TEMPLATES_MSG, 'เลือกแม่แบบจากทะเบียน OPD อื่น หรือจับคอลัมน์ด้านล่าง');
    $('#r-tpl').addEventListener('change', async (e) => {
      const c = e.target.value === '' ? null : b[Number(e.target.value)];
      clearRead();
      if (!c) { ({ sheet: st.sheet, headerRow: st.headerRow } = repSourceOf(model)); renderSource(); renderMapping(null, '', ''); return; }
      if (st.busy) return;
      st.busy = true; refresh();
      try {
        const r = await adoptFresh(api, reg, c);
        st.templates = r.templates;
        tplEl.innerHTML = ''; // the borrowed choice is done: picking it again would save a second copy
        useTemplate({ ...c, name: r.template.name });
      } catch (err) { toast(msgOf(err, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); }
      st.busy = false; refresh();
    });
  }

  async function handleFile(list) {
    if (st.busy) return;
    const f = [...list][0];
    if (!f) return;
    st.busy = true; refresh();
    await dropPending();
    sumEl.innerHTML = ''; rowsEl.innerHTML = ''; mapEl.innerHTML = ''; tplEl.innerHTML = ''; srcEl.innerHTML = ''; st.read = null;
    msgEl.textContent = 'กำลังอ่านไฟล์...';
    try {
      const model = await readWorkbookModel(f);
      if (!model.sheetNames.length) { msgEl.textContent = 'ไม่พบชีตในไฟล์นี้'; return; }
      st.fileName = f.name; st.model = model;
      st.ownFailed = false;
      try { st.templates = (await api('ar.templates.list', { reg })).templates || []; } catch { st.templates = []; st.ownFailed = true; }
      const cands = onePerTemplate(fileCandidates(model, st.templates, ['REP'])); // a template on three sheets is one choice
      if (cands.length > 1) {
        // several templates fit (e.g. two payers on the same columns): the user picks before anything is read
        tplEl.innerHTML = templateChoiceHtml(cands);
        msgEl.textContent = MANY_TEMPLATES_MSG;
        $('#r-tpl').addEventListener('change', (e) => {
          const c = e.target.value === '' ? null : cands[Number(e.target.value)];
          clearRead();
          if (c) useTemplate(c); else { srcEl.innerHTML = ''; mapEl.innerHTML = ''; msgEl.textContent = MANY_TEMPLATES_MSG; }
        });
      } else if (cands.length === 1) useTemplate(cands[0]);
      else {
        ({ sheet: st.sheet, headerRow: st.headerRow } = repSourceOf(model));
        renderSource(); renderMapping(null, '', '');
        await offerBorrowed(model);
        msgEl.textContent = st.ownFailed ? ownTemplatesFailed(reg) : 'ยังไม่มีแม่แบบที่ตรงกับไฟล์นี้ ตรวจแถวหัวคอลัมน์ จับคอลัมน์ แล้วกด "อ่านข้อมูล" (บันทึกแม่แบบไว้ใช้ครั้งต่อไปได้)';
      }
    } catch (e) {
      msgEl.textContent = msgOf(e, 'อ่านไฟล์ไม่ได้');
    } finally {
      st.busy = false; refresh();
    }
  }

  async function check() {
    if (st.busy || !st.read) return;
    if (!st.read.rows.length) { msgEl.textContent = NO_ROWS_MSG; return; }
    st.busy = true; refresh();
    progEl.hidden = false; sumEl.innerHTML = '';
    const snap = { rows: st.read.rows, refs: st.read.refs, many: st.read.sheets.length > 1 };
    try {
      const out = await runArImport(api, { reg, kind: 'REP', fileNames: [st.fileName], rows: snap.rows, meta: { payer: st.payer, template: st.tplName } }, {
        onProgress: ({ sent, total }) => { barEl.value = Math.round((sent / total) * 100); progT.textContent = `${fmtNum(sent)} / ${fmtNum(total)} แถว`; },
      });
      st.importId = out.importId; st.preview = out.preview; st.sent = snap;
      const amb = st.preview.ambiguous; // positions into the rows sent -> sheet and row
      const ambRefs = amb?.n > 0 ? refsAt(amb.rows, snap.refs) : [];
      previewEl.innerHTML = repPreviewHtml(st.preview) + ambiguousHtml(amb && { n: amb.n, rows: ambRefs.map((x) => x.row), where: rowsWhere(ambRefs, snap.many) });
      previewEl.querySelector('#r-export')?.addEventListener('click', exportNotFound);
      msgEl.textContent = '';
    } catch (e) { msgEl.textContent = msgOf(e, 'ตรวจไฟล์ไม่สำเร็จ'); }
    progEl.hidden = true; st.busy = false; refresh();
  }

  async function exportNotFound() {
    const sent = st.sent, pv = st.preview;
    if (!sent || !pv) return; // the import was dropped: nothing to export
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; }
    const rows = opdNotFoundRows(sent, pv.notFound);
    try {
      // audit first: no file without a record; the label shows the full HN only with view.hn
      await api('audit.export', { module: 'ar.rep', rowCount: rows.length, masked: !hasCap('view.hn') });
      exportXlsx('ar-opd-rep-not-found.xlsx', OPD_NOT_FOUND_HEADER, rows);
    } catch (e) { toast(msgOf(e, 'ส่งออกไม่สำเร็จ'), 'error'); }
  }

  async function commit() {
    if (st.busy || !st.importId) return;
    st.busy = true; refresh();
    try {
      const res = await commitArImport(api, { reg, importId: st.importId });
      sumEl.innerHTML = summaryHtml(res);
      toast('นำเข้าแล้ว', 'success');
      resetImport(); st.read = null; rowsEl.innerHTML = ''; mapEl.innerHTML = ''; tplEl.innerHTML = ''; srcEl.innerHTML = '';
      loadHistory();
    } catch (e) { msgEl.textContent = msgOf(e, 'นำเข้าไม่สำเร็จ'); }
    st.busy = false; refresh();
  }

  fileEl.addEventListener('change', () => { handleFile(fileEl.files); fileEl.value = ''; });
  dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('over'); });
  dropEl.addEventListener('dragleave', () => dropEl.classList.remove('over'));
  dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('over'); handleFile(e.dataTransfer?.files || []); });
  dropEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileEl.click(); } });
  checkBtn.addEventListener('click', check);
  goBtn.addEventListener('click', commit);
  cancelBtn.addEventListener('click', async () => { st.busy = true; refresh(); await dropPending(); st.busy = false; refresh(); toast('ยกเลิกแล้ว'); });
  refresh();
  loadHistory();
}
