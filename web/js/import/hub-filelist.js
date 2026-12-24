// Import hub: the file list (DOM). Many files are dropped at once, in several drops; each is read once, recognised by
// the saved templates (hub-files.js) and shown with its kind, template and destination. Only what the templates read is
// kept, never the workbook. The setup files feed step 1 (setupSource, as mountSetupFiles' list does), the STM files
// step 2 (repFiles). For an account with pp.import the PP columns of each file are read too (ppReadModel) and the files
// PP takes go to the PP step (ppFiles).
import { html, raw } from '../html.js';
import { MAX_FILE_BYTES } from '../dmis/import-run.js';
import { readWorkbookModel } from '../ar/view-util.js';
import { rowErrorsHtml, TYPE_TEXT } from '../ar/opd-forms.js';
import { AR_REGS, OPD_REGS } from '../ar/registers.js';
import { loadHubTemplates, classifyWorkbook, newFiles, priorImportText, destinationsOf, DESTINATIONS, SETUP_TYPES } from './hub-files.js';
import { hasCap } from '../session.js';
import { ppReadModel, ppTakes, ppFileNote } from './pp-import-run.js';

const msgOf = (e, fallback) => (e && e.message) || fallback;
const chosen = (f) => (f.pick === null ? null : f.options[f.pick] || null);
const isSetup = (o) => !!o && SETUP_TYPES.includes(o.type);
const isRep = (o) => !!o && o.type === 'REP';
// No template fits (and the file could be read).
const isUnknown = (f) => !f.error && !f.options.length;
// Read while some register's templates could not be loaded (so it may fit them too, and nothing was picked for it):
// dropping it again reads it again (in its row).
const retryable = (f) => !f.error && f.failed.length > 0;
const WAIT_DROP = 'รอให้งานที่ทำอยู่เสร็จก่อน แล้ววางไฟล์อีกครั้ง';
// SheetJS reads a workbook in one go on the page's thread: a file this large keeps the page from answering for a few
// seconds (about 20 s at 50 MB), so the reading line says so.
const BIG_FILE_BYTES = 10 * 1024 * 1024;
const BIG_FILE_NOTE = 'ไฟล์ใหญ่ หน้าจออาจไม่ตอบสนองสักครู่ระหว่างอ่าน';
const tplWarnText = (regs) => (regs.length
  ? `โหลดแม่แบบของทะเบียน ${regs.map((reg) => AR_REGS[reg].short).join(', ')} ไม่สำเร็จ ไฟล์ที่อ่านตอนนั้นอาจเข้ากับแม่แบบของทะเบียนนั้นด้วย ระบบจึงไม่เลือกแม่แบบให้ — เลือกไฟล์อีกครั้ง`
  : '');
// The caps of this account that some destination needs (a destination without its cap is shown as skipped).
const destCaps = () => [...new Set(DESTINATIONS.map((d) => d.cap))].filter(hasCap);
const SKIP_TEXT = ' · ข้าม (ไม่มีสิทธิ์)';
const optionText = (o) => `${o.name} (${TYPE_TEXT[o.type]} · ${o.type === 'REP' ? AR_REGS[o.reg].short : 'ชีต ' + o.sheet})`;
const errorsOf = (o) => (o.type === 'REP'
  ? o.sheets.flatMap((s) => (s.read.errors || []).map((e) => `ชีต ${s.sheet}: ${e}`))
  : o.read.errors || []);

function kindHtml(f) {
  if (f.error) return html`<span class="badge badge-error">อ่านไม่ได้</span> ${f.error}`;
  if (!f.options.length) return 'ไม่รู้จัก';
  const opts = chosen(f) ? [chosen(f)] : f.options;
  return [...new Set(opts.map((o) => o.type))]
    .map((t) => (t === 'REP' ? `${TYPE_TEXT.REP} (${opts.find(isRep).sheets.length} ชีต)` : TYPE_TEXT[t])).join(' / ');
}

// A template's name, or a select while nothing is picked or there is more than one way to read the file.
function templateHtml(f, i) {
  if (!f.options.length) return '—';
  if (f.options.length === 1 && f.pick !== null) return f.options[0].name;
  return html`<select class="h-pick" data-f="${i}" aria-label="เลือกแม่แบบของไฟล์ ${f.name}">${f.pick === null ? raw('<option value="">เลือกแม่แบบ</option>') : ''}${
    f.options.map((o, j) => html`<option value="${j}" ${j === f.pick ? raw('selected') : ''}>${optionText(o)}</option>`)}</select>`;
}

function destinationHtml(f) {
  const o = chosen(f);
  if (o) return destinationsOf(o, destCaps()).filter((d) => d.skip || ppTakes(f.pp, d)).map((d) => d.label(o) + (d.skip ? SKIP_TEXT : '')).join(', ');
  if (isUnknown(f)) return html`ตั้งแม่แบบที่หน้านำเข้าของงานนั้นก่อน: <a href="#/ar/OPD/setup">นำเข้าตั้งหนี้ OPD</a> · <a href="#/ar/OPD_UC/rep">นำเข้า REP OPD</a>`;
  return '—';
}

// The line under a file's row: the rows its template could not read, and a warning when it was imported there before.
function underHtml(f, history) {
  const o = chosen(f);
  if (!o) return '';
  const warn = priorImportText(o, history, f.name);
  const ppNote = ppFileNote(f.pp, o, destCaps());
  return rowErrorsHtml(errorsOf(o)) + (warn ? html`<span class="badge badge-warn">${warn}</span>`.toString() : '')
    + (ppNote ? html`<span class="badge badge-warn">${ppNote}</span>`.toString() : '');
}

function listHtml(files, history) {
  if (!files.length) return '';
  return html`<h2>ไฟล์ที่เลือก</h2><div class="table-wrap"><table id="h-list"><thead><tr><th>ไฟล์</th><th>ชนิด</th><th>แม่แบบ</th><th>ส่งเข้า</th><th><span class="sr-only">เอาออก</span></th></tr></thead><tbody>${
    files.map((f, i) => {
      const under = underHtml(f, history);
      return html`<tr class="h-row" data-f="${i}"><td>${f.name}</td><td>${kindHtml(f)}</td><td>${templateHtml(f, i)}</td><td>${destinationHtml(f)}</td>
        <td><button type="button" class="btn h-remove" data-f="${i}" aria-label="เอาไฟล์ ${f.name} ออก">เอาออก</button></td></tr>${
        under ? html`<tr><td colspan="5">${raw(under)}</td></tr>` : ''}`;
    })}</tbody></table></div>`.toString();
}

// One period box per chosen fixed-period option: the period typed there goes with every file read through it. Its
// label names the register too, since two registers may hold templates of the same name.
function refsHtml(files, refs) {
  const seen = new Map();
  for (const f of files) { const o = chosen(f); if (o?.needsRef && !seen.has(o.id)) seen.set(o.id, o); }
  if (!seen.size) return '';
  return html`<div class="filters">${[...seen.values()].map((o, n) => html`<div class="field"><label for="h-ref-${n}">งวดของแม่แบบ "${o.name}" (${AR_REGS[o.reg].short})</label>
    <input id="h-ref-${n}" class="h-ref" data-k="${o.id}" value="${refs[o.id] || ''}" autocomplete="off"></div>`)}</div>`.toString();
}

// Draws the drop box and the file list into `box` and runs them. msgEl is the page's message line. beforeChange(kind) is
// awaited before files are added or removed ('files') or a file's template changes ('template'); if it rejects, nothing
// changes and msgEl says so. onChange() runs after each change of the list, when a period is typed, and whenever busy()
// changes. lock(on) and setupSource.lock(on) (two locks: the list works only while both are off) turn off every control.
// regs(): the OPD registers installed, or a promise of them, asked at each drop; only those are asked for templates.
// null, or a regs() that throws or rejects, reads as unknown: every OPD register is asked.
export function mountHubFiles(box, { api, msgEl, maxBytes = MAX_FILE_BYTES, regs = () => null, onChange = () => {}, beforeChange = async () => {} }) {
  box.innerHTML = html`<div id="h-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
      <p>ลากไฟล์มาวางที่นี่ ได้หลายไฟล์พร้อมกัน หรือ</p>
      <label class="btn btn-primary" for="h-file">เลือกไฟล์</label>
      <input id="h-file" type="file" accept=".xlsx,.xls" multiple class="sr-only">
      <p class="muted">${`ไฟล์ละไม่เกิน ${maxBytes / (1024 * 1024)} MB ระบบอ่านไฟล์ในเบราว์เซอร์ ไม่เก็บไฟล์ไว้ที่ไหน`}</p>
    </div>
    <div id="h-read" hidden><progress id="h-read-bar" max="100" value="0" aria-label="ความคืบหน้าการอ่านไฟล์"></progress></div>
    <div id="h-warn"></div>
    <div id="h-table"></div>
    <div id="h-refs"></div>`.toString();
  const $ = (s) => box.querySelector(s);
  const dropEl = $('#h-drop'), fileEl = $('#h-file'), readEl = $('#h-read'), barEl = $('#h-read-bar'), warnEl = $('#h-warn'),
    tableEl = $('#h-table'), refsEl = $('#h-refs');
  const say = (text) => { if (msgEl) msgEl.textContent = text; };
  // files: hub files in the order dropped, each with `failed` (the registers whose templates did not load when it was
  // read) and, when it could not be read, `error`. refs: the period typed for each fixed-period option id.
  // busy: files are being read, or a change waits on beforeChange. drawn: the files as the table shows them (data-f).
  // tplWarn: the text #h-tpl-warn shows ('' none). refused: a drop came while the list could not take it.
  // focusFile / focusRemove: where the focus goes once the list is drawn anew (the select of a file just picked, else its
  // remove button; the remove button at a row index after a remove, else the drop box).
  const st = {
    files: [], history: [], refs: {}, busy: false, locks: { list: false, setup: false }, drawn: [], focusFile: null, focusRemove: null,
    tplWarn: '', refused: false,
  };
  const blocked = () => st.busy || st.locks.list || st.locks.setup;

  const sync = () => {
    const off = blocked();
    fileEl.disabled = off;
    dropEl.setAttribute('aria-disabled', String(off));
    box.querySelectorAll('.h-remove, .h-pick, .h-ref').forEach((e) => { e.disabled = off; });
  };
  // The select or period box that had the focus is found again once the list is drawn anew; a file whose select is gone
  // (its one template picked) keeps the focus on its remove button, and a remove moves it to a neighbour's.
  function render() {
    const a = globalThis.document?.activeElement;
    const inBox = a && box.contains(a);
    const file = st.focusFile || (inBox && a.classList.contains('h-pick') ? st.drawn[Number(a.dataset.f)] : null);
    const k = inBox && a.classList.contains('h-ref') ? a.dataset.k : null;
    const removedAt = st.focusRemove;
    st.focusFile = null; st.focusRemove = null;
    // the registers that failed when a file still listed was read; drawn anew only when the text changes, since a
    // live region is announced again each time it is drawn
    const warn = tplWarnText(OPD_REGS.filter((reg) => st.files.some((f) => f.failed.includes(reg))));
    if (warn !== st.tplWarn) {
      st.tplWarn = warn;
      warnEl.innerHTML = warn ? html`<div id="h-tpl-warn" class="imp-warn" role="status">${warn}</div>`.toString() : '';
    }
    tableEl.innerHTML = listHtml(st.files, st.history);
    refsEl.innerHTML = refsHtml(st.files, st.refs);
    st.drawn = [...st.files];
    sync();
    const ofFile = (sel) => [...tableEl.querySelectorAll(sel)].find((e) => st.drawn[Number(e.dataset.f)] === file);
    const removes = () => [...tableEl.querySelectorAll('.h-remove')];
    const el = file ? ofFile('.h-pick') || ofFile('.h-remove')
      : k !== null ? [...refsEl.querySelectorAll('.h-ref')].find((e) => e.dataset.k === k)
        : removedAt !== null ? removes()[Math.min(removedAt, removes().length - 1)] || dropEl : null;
    if (el) el.focus();
  }
  // onChange is the page's: one that throws must not leave the list busy or half drawn
  const tell = () => { try { onChange(); } catch { /* the page's own fault; the list goes on */ } };
  const draw = () => { render(); tell(); };
  const setBusy = (on) => { st.busy = on; sync(); tell(); };
  // beforeChange should never reject (the page's does not); if it does, the line says so and the caller changes nothing
  async function mayChange(kind) {
    try { await beforeChange(kind); return true; } catch { say('ทำรายการไม่สำเร็จ'); return false; }
  }
  // A change of the list: busy while beforeChange runs, so no second change starts; then the list is drawn again (with
  // the focus on the select of `focusFile`, if given).
  async function change(kind, apply, { focusFile = null, focusRemove = null } = {}) {
    setBusy(true);
    try { if (await mayChange(kind)) apply(); } finally { st.busy = false; st.focusFile = focusFile; st.focusRemove = focusRemove; draw(); }
  }

  async function installedRegs() {
    try { return await regs(); } catch { return null; }
  }

  async function readFile(file, templates) {
    const meta = { name: file.name, size: file.size, lastModified: file.lastModified };
    try {
      const model = await readWorkbookModel(file, { maxBytes });
      if (!model.sheetNames.length) throw new Error('ไม่พบชีตในไฟล์นี้');
      const x = { ...classifyWorkbook(model, templates, meta), failed: templates.failed };
      // the PP columns are read now: the model is not kept
      if (hasCap('pp.import')) x.pp = ppReadModel(model, file.name);
      return x;
    } catch (e) {
      return { ...meta, options: [], pick: null, choiceKey: '', failed: [], error: msgOf(e, 'อ่านไฟล์ไม่ได้') };
    }
  }
  // A file with the templates of a file already picked takes that pick (not when it was read while some templates
  // failed: those may fit it too); a file read again takes its old row.
  function put(x) {
    const twin = x.choiceKey && x.pick === null && !x.failed.length ? st.files.find((g) => g.choiceKey === x.choiceKey && g.pick !== null) : null;
    if (twin) { const j = x.options.findIndex((o) => o.id === chosen(twin).id); if (j >= 0) x.pick = j; }
    const at = st.files.findIndex((g) => retryable(g) && g.name === x.name && g.size === x.size);
    if (at >= 0) st.files[at] = x; else st.files.push(x);
  }

  // A drop while the list is locked or busy is not taken: the line says so, and says it again when a reading that was
  // under way ends (its own lines replace it meanwhile).
  async function handleFiles(list) {
    const picked = [...(list || [])];
    if (!picked.length) return;
    if (blocked()) { st.refused = true; say(WAIT_DROP); return; }
    st.refused = false;
    const { add, dup } = newFiles(st.files.filter((f) => !retryable(f)), picked);
    const dupText = dup.length ? `ข้ามไฟล์ซ้ำ: ${dup.join(', ')}` : '';
    if (!add.length) { say(dupText); return; }
    setBusy(true);
    try {
      if (!(await mayChange('files'))) return;
      say('กำลังอ่านไฟล์...');
      const templates = await loadHubTemplates(api, await installedRegs()); // once per drop
      readEl.hidden = false;
      for (let k = 0; k < add.length; k++) {
        say(`กำลังอ่านไฟล์ ${k + 1}/${add.length}: ${add[k].name}${add[k].size > BIG_FILE_BYTES ? ` · ${BIG_FILE_NOTE}` : ''}`);
        // the bar counts files; one file alone has nothing to count, so the bar runs without a value
        if (add.length === 1) barEl.removeAttribute('value'); else barEl.value = Math.round((k / add.length) * 100);
        put(await readFile(add[k], templates));
        render();
      }
      say([dupText, st.refused ? WAIT_DROP : ''].filter(Boolean).join(' · '));
    } finally { readEl.hidden = true; barEl.value = 0; st.busy = false; draw(); }
  }

  // returns the change's promise (the handler settles it)
  function removeFile(btn) {
    const f = st.drawn[Number(btn.dataset.f)];
    if (!f || blocked()) return;
    const at = st.drawn.indexOf(f);
    return change('files', () => { st.files = st.files.filter((g) => g !== f); }, { focusRemove: at });
  }

  // One pick serves every file with the same templates (choiceKey).
  function pickTemplate(sel) {
    const f = st.drawn[Number(sel.dataset.f)];
    const o = f && sel.value !== '' ? f.options[Number(sel.value)] : null;
    if (!o || blocked() || o === chosen(f)) { render(); return; }
    return change('template', () => {
      for (const g of st.files) {
        if (g !== f && !(f.choiceKey && g.choiceKey === f.choiceKey)) continue;
        const j = g.options.findIndex((x) => x.id === o.id);
        if (j >= 0) g.pick = j;
      }
    }, { focusFile: f });
  }

  // A handler's promise never rejects out of the page: anything that slips through reads as the fallback line.
  const settle = (p) => { Promise.resolve(p).catch(() => say('ทำรายการไม่สำเร็จ')); };
  tableEl.addEventListener('click', (e) => { const b = e.target.closest('.h-remove'); if (b) settle(removeFile(b)); });
  tableEl.addEventListener('change', (e) => { const s = e.target.closest('.h-pick'); if (s) settle(pickTemplate(s)); });
  refsEl.addEventListener('input', (e) => {
    const r = e.target.closest('.h-ref');
    if (!r || blocked()) return;
    st.refs[r.dataset.k] = r.value;
    tell();
  });
  fileEl.addEventListener('change', () => { settle(handleFiles(fileEl.files)); fileEl.value = ''; });
  dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('over'); });
  dropEl.addEventListener('dragleave', () => dropEl.classList.remove('over'));
  dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('over'); settle(handleFiles(e.dataTransfer?.files || [])); });
  dropEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileEl.click(); } });

  const pickedBy = (test) => st.files.filter((f) => test(chosen(f)));
  return {
    setupSource: {
      // the chosen setup and CR files as packSetupFiles takes them
      ready: () => pickedBy(isSetup).map((f) => {
        const o = chosen(f);
        return { name: f.name, lastModified: f.lastModified, use: { type: o.type, name: o.name, spec: o.spec, sheet: o.sheet, headerRow: o.headerRow }, read: o.read };
      }),
      idle: () => st.files.filter((f) => f.pick === null && f.options.some(isSetup)).length,
      busy: () => st.busy,
      lock: (on) => { st.locks.setup = !!on; sync(); },
      // step 1 imported every register: its files go, the STM files stay for step 2; nothing is cancelled. Not while files
      // are read (step 1 cannot commit then: busy() is part of its lock); the reading would put them back half done.
      clear: () => { if (st.busy) return; st.files = st.files.filter((f) => !isSetup(chosen(f))); draw(); },
    },
    repFiles: () => pickedBy(isRep).map((f) => {
      const o = chosen(f);
      return { name: f.name, option: o, ref: o.needsRef ? st.refs[o.id] || '' : undefined };
    }),
    // the files that could go to REP but wait for a template pick (left out of repFiles until picked)
    idleRep: () => st.files.filter((f) => f.pick === null && f.options.some(isRep)).length,
    // the files read as unknown while OPD_UC's templates (every setup template) failed: they may be setup files that
    // step 1 cannot see until they are dropped again
    setupUnread: () => st.files.filter((f) => isUnknown(f) && f.failed.includes('OPD_UC')).length,
    hasSetup: () => pickedBy(isSetup).length > 0,
    hasRep: () => pickedBy(isRep).length > 0,
    // the files with a chosen template and their PP columns ({ name, option, pp }), for the PP step
    ppFiles: () => st.files.filter((f) => f.pp && chosen(f)).map((f) => ({ name: f.name, option: chosen(f), pp: f.pp })),
    busy: () => st.busy,
    lock: (on) => { st.locks.list = !!on; sync(); },
    clear: () => { if (st.busy) return; st.files = []; st.refs = {}; draw(); },
    setHistory: (list) => { st.history = list || []; render(); },
  };
}
