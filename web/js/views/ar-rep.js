import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { pickRepSheet, matchTemplate, applyTemplate, columnIndex } from '../ar/rep-map.js';
import { round2 } from '../ar/util.js';
import { runArImport, commitArImport } from '../ar/import-run.js';
import { AR_REGS } from '../ar/registers.js';
import { arRegOf, readWorkbookModel, importHistoryHtml, NO_ROWS_MSG, unmappedBannerHtml } from '../ar/view-util.js';

export const NOT_REP_MSG = 'ไม่พบหัวคอลัมน์ AN ในไฟล์นี้ — ไม่ใช่ไฟล์ REP/Statement ที่อ่านได้';
export const MANY_TEMPLATES_MSG = 'ไฟล์นี้ตรงกับหลายแม่แบบ — เลือกแม่แบบ/ผู้จ่าย';
// CR columns add a second amount on AN:CR; when the comp column is already the total (UC IP Statement's
// "ยอดชดเชยทั้งสิ้น" may include CR) they would count the CR twice.
export const CR_HINT = 'เลือกคอลัมน์ CR เฉพาะเมื่อคอลัมน์ยอดชดเชยที่เลือกไม่รวม CR ถ้าคอลัมน์ยอดชดเชยเป็นยอดรวมอยู่แล้ว (เช่น "ยอดชดเชยทั้งสิ้น" ของ UC IP Statement ซึ่งอาจรวม CR) อย่าเพิ่มคอลัมน์ CR เพราะยอด CR จะถูกนับซ้ำ เดือนแรกให้ตรวจกับไฟล์จริงอย่างน้อย 1 ไฟล์ต่อผู้จ่าย';
const TEMPLATE_NAME_MAX = 60;
const COLS_MAX = 10;
const msgOf = (e, fallback) => (e && e.message) || fallback;
const textOf = (v) => String(v ?? '').trim();

// Form values { an, refMode: 'col'|'fileName'|'fixed', refCol, comp: [], cr: [] } -> the template spec, or { error }.
export function templateFromForm(v) {
  const an = textOf(v.an);
  if (!an) return { error: 'กรุณาเลือกคอลัมน์ AN' };
  const comp = (v.comp || []).map(textOf).filter(Boolean);
  if (!comp.length) return { error: 'กรุณาเลือกคอลัมน์ยอดชดเชยอย่างน้อย 1 คอลัมน์' };
  const cr = (v.cr || []).map(textOf).filter(Boolean);
  if (comp.length > COLS_MAX || cr.length > COLS_MAX) return { error: `เลือกคอลัมน์ได้ไม่เกิน ${COLS_MAX} คอลัมน์` };
  let ref;
  if (v.refMode === 'col') {
    const col = textOf(v.refCol);
    if (!col) return { error: 'กรุณาเลือกคอลัมน์เลขงวด' };
    ref = { col };
  } else if (v.refMode === 'fileName') ref = { fileName: true };
  else if (v.refMode === 'fixed') ref = { fixed: true };
  else return { error: 'กรุณาเลือกที่มาของเลขงวด' };
  return { an, ref, comp, cr };
}

// Export rows [แถวที่, AN, งวด, ยอด] for the preview's notFound items; AN comes from the rows held in the browser.
// A (an, ref) the backend merged is exported once, with the comp summed over the duplicates.
export function notFoundRows(rows, notFound) {
  const out = [];
  for (const nf of notFound || []) {
    const r = rows[nf.i];
    if (!r) continue;
    const comp = round2(rows.filter((x) => x.an === r.an && x.ref === r.ref).reduce((s, x) => s + x.comp, 0));
    out.push([nf.i + 1, r.an, r.ref, comp]);
  }
  return out;
}

const optionList = (headers, sel) => headers.map((h, i) => html`<option value="${h}" ${h === sel ? raw('selected') : ''}>${h || `(คอลัมน์ ${i + 1})`}</option>`);
const checkList = (name, headers, picked) => html`<div class="check-grid">${headers.map((h, i) => (h ? html`<label><input type="checkbox" name="${name}" value="${h}" ${picked.includes(h) ? raw('checked') : ''}> ${h}</label>` : ''))}</div>`;

// The chooser shown when a file matches several templates: nothing is picked until the user picks.
export function templateChoiceHtml(candidates) {
  return html`<div class="filters"><div class="field"><label for="r-tpl">${MANY_TEMPLATES_MSG}</label><select id="r-tpl"><option value="">เลือกแม่แบบ</option>
    ${(candidates || []).map((t, i) => html`<option value="${i}">${t.name} (ผู้จ่าย ${t.payer || '-'})</option>`)}</select></div></div>`.toString();
}

export function mappingFormHtml(headers, spec, payers, tplName) {
  const s = spec || { an: '', ref: { fileName: true }, comp: [], cr: [] };
  const mode = s.ref.col !== undefined ? 'col' : s.ref.fixed ? 'fixed' : 'fileName';
  const named = headers.filter(Boolean);
  const anGuess = s.an || named.find((h) => h.toLowerCase() === 'an') || '';
  return html`<form id="r-map" class="card-inner">
    <div class="filters">
      <div class="field"><label for="m-an">คอลัมน์ AN</label><select id="m-an"><option value="">เลือก</option>${optionList(named, anGuess)}</select></div>
      <div class="field"><label for="m-mode">เลขงวดมาจาก</label><select id="m-mode">
        <option value="col" ${mode === 'col' ? raw('selected') : ''}>คอลัมน์ในไฟล์</option>
        <option value="fileName" ${mode === 'fileName' ? raw('selected') : ''}>ชื่อไฟล์</option>
        <option value="fixed" ${mode === 'fixed' ? raw('selected') : ''}>พิมพ์เอง</option></select></div>
      <div class="field" id="m-refcol-f"><label for="m-refcol">คอลัมน์เลขงวด</label><select id="m-refcol"><option value="">เลือก</option>${optionList(named, s.ref.col || '')}</select></div>
      <div class="field" id="m-fixed-f" hidden><label for="m-fixed">เลขงวด</label><input id="m-fixed" maxlength="64" autocomplete="off"></div>
      <div class="field"><label for="m-payer">ผู้จ่าย</label><select id="m-payer">${payers.some((p) => p.sel) ? '' : html`<option value="">เลือกผู้จ่าย</option>`}${payers.map((p) => html`<option value="${p.v}" ${p.sel ? raw('selected') : ''}>${p.v}</option>`)}</select></div>
    </div>
    <fieldset><legend>คอลัมน์ยอดชดเชย (รวมกัน)</legend>${checkList('m-comp', named, s.comp)}</fieldset>
    <fieldset><legend>คอลัมน์ส่วน CR (ถ้ามี)</legend><p class="imp-warn">${CR_HINT}</p>${checkList('m-cr', named, s.cr)}</fieldset>
    <div class="filters"><div class="field"><label for="m-name">ชื่อแม่แบบ</label><input id="m-name" maxlength="${TEMPLATE_NAME_MAX}" value="${tplName}" autocomplete="off"></div>
      <button type="button" class="btn" id="m-save">บันทึกแม่แบบ</button>
      <button type="submit" class="btn btn-primary">อ่านข้อมูล</button></div></form>`.toString();
}

function rowsPreviewHtml(res) {
  const byRef = new Map();
  for (const r of res.rows) {
    const x = byRef.get(r.ref) || { rows: 0, comp: 0 };
    x.rows++; x.comp += r.comp; byRef.set(r.ref, x);
  }
  const refs = [...byRef].map(([ref, x]) => html`<tr><td>${ref}</td><td class="num">${fmtNum(x.rows)}</td><td class="num">${fmtBaht(round2(x.comp))}</td></tr>`);
  const sample = res.rows.slice(0, 10).map((r) => html`<tr><td>${r.an}</td><td>${r.ref}</td><td class="num">${fmtBaht(r.comp)}</td><td class="num">${r.cr === null ? '-' : fmtBaht(r.cr)}</td></tr>`);
  return html`<h2>ข้อมูลที่อ่านได้</h2><p>${fmtNum(res.rows.length)} แถว · ข้าม ${fmtNum(res.skipped)} แถว (ไม่มี AN ที่อ่านได้)${res.errors.length ? html` · ผิดพลาด ${fmtNum(res.errors.length)} แถว` : ''}</p>
    ${res.errors.length ? html`<div class="imp-warn">${res.errors.slice(0, 5).map((e) => html`<div>${e}</div>`)}${res.errors.length > 5 ? html`<div>และอีก ${fmtNum(res.errors.length - 5)} แถว</div>` : ''}</div>` : ''}
    ${res.rows.length ? html`<div class="table-wrap"><table><thead><tr><th>งวด</th><th class="num">แถว</th><th class="num">ยอดชดเชย</th></tr></thead><tbody>${refs}</tbody></table></div>
      <h3>ตัวอย่าง 10 แถวแรก</h3><div class="table-wrap"><table><thead><tr><th>AN</th><th>งวด</th><th class="num">ชดเชย</th><th class="num">CR</th></tr></thead><tbody>${sample}</tbody></table></div>` : ''}`.toString();
}

// exportId: the id of the "ไม่พบรายใน IRIS" export button (a page with several previews gives each its own).
export function repPreviewHtml(pv, { exportId = 'r-export' } = {}) {
  const refs = (pv.refs || []).map((r) => html`<tr><td>${r.ref}</td><td class="num">${fmtNum(r.rows)}</td><td class="num">${fmtBaht(r.comp)}</td></tr>`);
  const m = pv.matched || {}, d = pv.dup || {}, cm = pv.crMissing || {}, cd = pv.crDup || {};
  return html`<h2>ตรวจก่อนนำเข้า</h2>
    <div class="table-wrap"><table><thead><tr><th>งวด</th><th class="num">แถว</th><th class="num">ยอดชดเชย</th></tr></thead><tbody>${refs}</tbody></table></div>
    <ul><li>จับคู่ได้ ${fmtNum(m.n)} ราย · ชดเชย ${fmtBaht(m.comp)} · ส่วน CR ${fmtBaht(m.cr)}</li>
      <li>ไม่พบรายใน IRIS ${fmtNum(pv.notFoundTotal)} ราย</li>
      <li>ซ้ำ (มีผลงวดนี้แล้ว ข้าม) ${fmtNum(d.n)} ราย · ${fmtBaht(d.comp)}</li>
      <li>ไม่มีแถว CR ให้ลง ${fmtNum(cm.n)} ราย · ${fmtBaht(cm.amount)}${cd.n ? html` · CR ซ้ำ ${fmtNum(cd.n)} ราย · ${fmtBaht(cd.amount)}` : ''}</li>
      ${pv.merged ? html`<li>รวมแถวซ้ำในไฟล์ ${fmtNum(pv.merged)} แถว</li>` : ''}</ul>
    ${pv.received?.refs ? html`<div class="imp-warn">ไฟล์นี้มี ${fmtNum(pv.received.refs)} งวดที่ลงรับเงินแล้ว: ${fmtNum(pv.received.cases)} รายที่จับคู่ได้ในงวดนั้นจะนับเป็นชำระแล้วทันทีหลังนำเข้า (เมื่อทุกงวดของรายนั้นลงรับแล้ว)</div>` : ''}
    ${pv.notFoundTotal ? html`<button type="button" class="btn" id="${exportId}">ส่งออก "ไม่พบรายใน IRIS"</button>${pv.notFoundTotal > (pv.notFound || []).length ? html` <span class="muted">ส่งออกได้ ${fmtNum(pv.notFound.length)} รายแรก</span>` : ''}` : ''}`.toString();
}

function summaryHtml(r) {
  return html`<h2>สรุปผลการนำเข้า</h2><ul><li>บันทึกผล ${fmtNum(r.results)} รายการ · ปรับยอดทะเบียน ${fmtNum(r.cases)} ราย</li>
    <li>ไม่พบใน IRIS ${fmtNum(r.notFound)} · ซ้ำ (ข้าม) ${fmtNum(r.dup)} · ไม่มีแถว CR ${fmtNum(r.crMissing)}</li></ul>
    ${r.capacityWarn ? html`<div class="imp-warn">พื้นที่เก็บข้อมูลใกล้เต็ม ควรแยกข้อมูลไปไฟล์อื่น</div>` : ''}`.toString();
}

export async function mount(root, { params = {} } = {}) {
  const reg = arRegOf(params);
  if (!reg) { root.innerHTML = note('ไม่พบทะเบียนนี้'); return; }
  if (AR_REGS[reg].rule === 'OPD') return (await import('./ar-opd-rep.js')).mount(root, { params }); // OPD files use typed templates
  if (!getSession()) { root.innerHTML = loginBox(`#/ar/${reg}/rep`); return; }
  if (!hasCap('ar.import')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: 'นำเข้า REP/Statement' })}
    <div id="ar-unmapped"></div>
    <div class="card">
      <div id="r-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์ REP/Statement มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
        <p>ลากไฟล์ REP/Statement (.xlsx/.xls) มาวางที่นี่ หรือ</p>
        <label class="btn btn-primary" for="r-file">เลือกไฟล์</label>
        <input id="r-file" type="file" accept=".xlsx,.xls" class="sr-only">
        <p class="muted">ไฟล์ละไม่เกิน 25 MB ระบบอ่านไฟล์ในเบราว์เซอร์แล้วส่งเป็นชุด</p>
      </div>
      <p id="r-msg" class="muted" aria-live="polite"></p>
      <div id="r-tplbox"></div>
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
  const msgEl = $('#r-msg'), mapEl = $('#r-mapbox'), rowsEl = $('#r-rows'), actEl = $('#r-act'), checkBtn = $('#r-check'), progEl = $('#r-prog'),
    barEl = $('#r-bar'), progT = $('#r-prog-t'), previewEl = $('#r-preview'), commitEl = $('#r-commit'), goBtn = $('#r-go'), cancelBtn = $('#r-cancel'),
    sumEl = $('#r-sum'), histEl = $('#r-hist'), fileEl = $('#r-file'), dropEl = $('#r-drop'), tplEl = $('#r-tplbox');
  const st = { busy: false, fileName: '', sheet: null, block: null, templates: [], payers: [], read: null, tplName: '', payer: '', importId: null, preview: null };

  const refresh = () => {
    actEl.hidden = !(st.read && st.read.rows.length) || !!st.importId;
    checkBtn.disabled = st.busy;
    commitEl.hidden = !st.importId;
    goBtn.disabled = st.busy; cancelBtn.disabled = st.busy;
  };
  const resetImport = () => { st.importId = null; st.preview = null; previewEl.innerHTML = ''; };
  const dropPending = async () => {
    if (!st.importId) return;
    const importId = st.importId;
    resetImport();
    try { await api('ar.import.cancel', { reg, importId }); } catch { /* the backend clears stale stages itself */ }
  };
  async function loadHistory() {
    try { histEl.innerHTML = importHistoryHtml((await api('ar.imports.list', { reg })).imports, 'REP'); } catch (e) { histEl.innerHTML = note(msgOf(e, 'โหลดประวัติการนำเข้าไม่สำเร็จ')); }
    histEl.removeAttribute('aria-busy');
  }
  api('ar.meta', { reg }).then((m) => { st.payers = m.payers || []; const b = $('#ar-unmapped'); if (b) b.innerHTML = unmappedBannerHtml(m); }).catch(() => { /* the payer list stays empty: nothing can be sent */ });

  const formValues = () => {
    const checked = (name) => [...mapEl.querySelectorAll(`input[name="${name}"]:checked`)].map((c) => c.value);
    return { an: $('#m-an').value, refMode: $('#m-mode').value, refCol: $('#m-refcol').value, comp: checked('m-comp'), cr: checked('m-cr') };
  };

  function renderMapping(spec, payer, tplName) {
    const payers = st.payers.map((p) => ({ v: p, sel: p === payer }));
    mapEl.innerHTML = mappingFormHtml(st.block.headers.map((h) => String(h ?? '').trim()), spec, payers, tplName);
    const mode = $('#m-mode');
    const syncMode = () => { $('#m-refcol-f').hidden = mode.value !== 'col'; $('#m-fixed-f').hidden = mode.value !== 'fixed'; };
    mode.addEventListener('change', syncMode); syncMode();
    $('#r-map').addEventListener('submit', (e) => { e.preventDefault(); readRows(); });
    $('#m-save').addEventListener('click', saveTemplate);
  }

  function specOrToast() {
    const spec = templateFromForm(formValues());
    if (spec.error) { toast(spec.error, 'error'); return null; }
    return spec;
  }

  function readRows() {
    const spec = specOrToast();
    if (!spec) return;
    if (!st.payers.length) { toast('โหลดรายชื่อผู้จ่ายไม่สำเร็จ กรุณารีเฟรชหน้า', 'error'); return; }
    if (!$('#m-payer').value) { toast('กรุณาเลือกผู้จ่าย', 'error'); return; }
    if (spec.ref.fixed && !textOf($('#m-fixed').value)) { toast('กรุณาพิมพ์เลขงวด', 'error'); return; }
    dropPending(); sumEl.innerHTML = '';
    // a header the user picked must exist in this file
    if ([spec.an, ...spec.comp, ...spec.cr, ...(spec.ref.col ? [spec.ref.col] : [])].some((c) => columnIndex(st.block.headers, c) < 0)) {
      msgEl.textContent = 'ไม่พบคอลัมน์ที่เลือกในไฟล์นี้'; return;
    }
    st.read = applyTemplate(st.sheet, st.block, spec, { fileName: st.fileName, fixedRef: textOf($('#m-fixed').value) });
    st.payer = $('#m-payer').value;
    st.tplName = textOf($('#m-name').value);
    msgEl.textContent = st.read.rows.length ? '' : NO_ROWS_MSG;
    rowsEl.innerHTML = rowsPreviewHtml(st.read);
    refresh();
  }

  async function saveTemplate() {
    const spec = specOrToast();
    if (!spec) return;
    const name = textOf($('#m-name').value);
    if (!name || name.length > TEMPLATE_NAME_MAX) { toast(`กรุณาตั้งชื่อแม่แบบ (ไม่เกิน ${TEMPLATE_NAME_MAX} ตัวอักษร)`, 'error'); return; }
    try {
      await api('ar.templates.save', { reg, name, payer: $('#m-payer').value, spec });
      toast('บันทึกแม่แบบแล้ว', 'success');
      st.templates = (await api('ar.templates.list', { reg })).templates || [];
    } catch (e) { toast(msgOf(e, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); }
  }

  async function handleFile(list) {
    if (st.busy) return;
    const f = [...list][0];
    if (!f) return;
    st.busy = true; refresh();
    await dropPending();
    sumEl.innerHTML = ''; rowsEl.innerHTML = ''; mapEl.innerHTML = ''; tplEl.innerHTML = ''; st.read = null;
    msgEl.textContent = 'กำลังอ่านไฟล์...';
    try {
      const model = await readWorkbookModel(f);
      const pick = pickRepSheet(model);
      if (!pick) { msgEl.textContent = NOT_REP_MSG; return; }
      msgEl.textContent = '';
      st.fileName = f.name; st.sheet = model.sheets[pick.name]; st.block = pick.block;
      try { st.templates = (await api('ar.templates.list', { reg })).templates || []; } catch { st.templates = []; }
      const { template: hit, candidates } = matchTemplate(pick.block.headers, st.templates);
      if (candidates.length > 1) {
        // Several templates fit (e.g. จ่ายตรง IP and ประกันสังคม IP share columns): the user picks before anything is read.
        tplEl.innerHTML = templateChoiceHtml(candidates);
        msgEl.textContent = MANY_TEMPLATES_MSG;
        $('#r-tpl').addEventListener('change', (e) => {
          const t = e.target.value === '' ? null : candidates[Number(e.target.value)]; // the "เลือกแม่แบบ" placeholder is no template
          dropPending(); st.read = null; rowsEl.innerHTML = '';
          if (!t) { mapEl.innerHTML = ''; refresh(); return; }
          renderMapping(t.spec, t.payer, t.name);
          msgEl.textContent = `ใช้แม่แบบ "${t.name}" ตรวจสอบคอลัมน์แล้วกด "อ่านข้อมูล"`;
          refresh();
        });
        return;
      }
      renderMapping(hit ? hit.spec : null, hit ? hit.payer : '', hit ? hit.name : '');
      if (hit) msgEl.textContent = `ใช้แม่แบบ "${hit.name}" ตรวจสอบคอลัมน์แล้วกด "อ่านข้อมูล"`;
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
    try {
      const out = await runArImport(api, { reg, kind: 'REP', fileNames: [st.fileName], rows: st.read.rows, meta: { payer: st.payer, template: st.tplName } }, {
        onProgress: ({ sent, total }) => { barEl.value = Math.round((sent / total) * 100); progT.textContent = `${fmtNum(sent)} / ${fmtNum(total)} แถว`; },
      });
      st.importId = out.importId; st.preview = out.preview;
      previewEl.innerHTML = repPreviewHtml(st.preview);
      previewEl.querySelector('#r-export')?.addEventListener('click', exportNotFound);
      msgEl.textContent = '';
    } catch (e) { msgEl.textContent = msgOf(e, 'ตรวจไฟล์ไม่สำเร็จ'); }
    progEl.hidden = true; st.busy = false; refresh();
  }

  async function exportNotFound() {
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; }
    const rows = notFoundRows(st.read.rows, st.preview.notFound);
    try {
      await api('audit.export', { module: 'ar.rep', rowCount: rows.length, masked: false }); // audit first: no file without a record
      exportXlsx('ar-rep-not-found.xlsx', ['แถวที่', 'AN', 'งวด', 'ยอดชดเชย'], rows);
    } catch (e) { toast(msgOf(e, 'ส่งออกไม่สำเร็จ'), 'error'); }
  }

  async function commit() {
    if (st.busy || !st.importId) return;
    st.busy = true; refresh();
    try {
      const res = await commitArImport(api, { reg, importId: st.importId });
      sumEl.innerHTML = summaryHtml(res);
      toast('นำเข้าแล้ว', 'success');
      resetImport(); st.read = null; rowsEl.innerHTML = ''; mapEl.innerHTML = ''; tplEl.innerHTML = '';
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
