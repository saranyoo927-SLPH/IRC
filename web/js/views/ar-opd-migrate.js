// One-time migration of a legacy OPD register sheet (R2 spec 6.8): pick the file, then the sheet (OPD sheets have no fixed
// name), read only that sheet through a MIGRATE column template, stage it, and compare the group totals with the sheet's.
// Mounted by ar-settings.js into its migrate section. Nothing here renders an HN, VN or patient name.
import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { toast } from '../ui/toast.js';
import { normText } from '../ar/util.js';
import { workbookToModel } from '../dmis/xlsx-model.js';
import { runArImport, commitArImport } from '../ar/import-run.js';
import { matchTypedTemplate, applyMigrateTemplate, specColumnsOf } from '../ar/opd-map.js';
import { columnIndex } from '../ar/rep-map.js';
import { NO_ROWS_MSG } from '../ar/view-util.js';
import { loadBorrowed, adoptFresh, borrowLabel, ownTemplatesFailed } from '../ar/borrow.js';
import {
  TEMPLATE_NAME_MAX, typedTemplateFormHtml, confirmedSpec, readTypedForm, bindTypedForm, rowErrorsHtml, guessHeaderRow, headersAt, headerRowFrom,
  sourceBarHtml,
} from '../ar/opd-forms.js';

export const UNMAPPED_GROUP = 'ยังไม่จับคู่สิทธิ';
const MAX_LEGACY_BYTES = 60 * 1024 * 1024;
const TOTAL_FIELDS = ['due', 'comp', 'net', 'received', 'outstanding'];
const MATCH_MSG = 'ยอดทุกกลุ่มตรงกับชีต';
const MISMATCH_MSG = 'ยอดบางกลุ่มไม่ตรงกับชีต';
const msgOf = (e, fallback) => (e && e.message) || fallback;

// sheetTotals keyed by the sheet's right -> keyed by MAPPING group (a right not in MAPPING joins the unmapped group).
export function foldSheetTotals(sheetTotals, mapping) {
  const groupOf = new Map();
  for (const m of mapping || []) { const k = normText(m.right_name); if (k && !groupOf.has(k)) groupOf.set(k, m.group); }
  const out = {};
  for (const [right, t] of Object.entries(sheetTotals || {})) {
    const g = groupOf.get(normText(right)) || UNMAPPED_GROUP;
    const o = out[g] || (out[g] = {});
    for (const [f, v] of Object.entries(t)) o[f] = Math.round(((o[f] || 0) + Number(v)) * 100) / 100;
  }
  return out;
}

// The fields to compare: always n, then the totals the template mapped (a field present in any right's totals).
export function migrateFields(sheetTotals) {
  const all = Object.values(sheetTotals || {});
  return ['n', ...TOTAL_FIELDS.filter((f) => all.some((t) => t[f] !== undefined))];
}

const rowsText = (o) => `แถวที่ ${o.rows.join(', ')}${o.n > o.rows.length ? ` (แสดง ${fmtNum(o.rows.length)} แถวแรก)` : ''}`;

// What the read of the sheet left out (applyMigrateTemplate's dropped and skipped) and the imported rows whose compare-only
// cells could not be read (checkGaps): counts, the readable setup amount and sheet row numbers only, never an HN.
export function migrateReadWarnHtml(p) {
  const d = (p && p.dropped) || { n: 0 }, g = (p && p.checkGaps) || { n: 0 };
  return html`${d.n > 0 ? html`<div class="imp-warn" role="alert"><strong>ไม่ได้นำเข้า ${fmtNum(d.n)} แถว ยอดตั้งหนี้ ${fmtNum(d.setup)} บาท (${rowsText(d)})</strong>
      ${p.skipped > 0 ? html`<div>ในจำนวนนี้ไม่มี HN ${fmtNum(p.skipped)} แถว (เช่น บรรทัดรวม)</div>` : ''}
      <div>ยอดของแถวเหล่านี้ยังนับอยู่ในยอดชีต ตรวจแถวในไฟล์ แก้แล้วเลือกไฟล์ใหม่ หรือถ้าตั้งใจไม่นำเข้า ให้ติ๊ก "ยืนยันนำเข้าทั้งที่ยอดไม่ตรง"</div></div>` : ''}
    ${g.n > 0 ? html`<div class="imp-warn" role="status">ช่องยอดไว้เทียบอ่านไม่ได้ ${fmtNum(g.n)} แถว (นำเข้าแล้ว แต่ยอดของช่องนั้นไม่รวมในยอดชีต) ${rowsText(g)}</div>` : ''}`.toString().trim();
}

// After the compare: any group whose totals differ, or any sheet row the import leaves out, needs the "import anyway" tick.
export function migrateCheckState(cmp, p) {
  const n = Number(p && p.dropped && p.dropped.n) || 0;
  const differ = (cmp || []).some((r) => r.mismatch);
  if (n > 0) return { mismatch: true, msg: `ไม่ได้นำเข้า ${fmtNum(n)} แถวของชีต${differ ? ' และยอดบางกลุ่มไม่ตรง' : ''} — ตรวจรายการด้านบนก่อนนำเข้า` };
  return { mismatch: differ, msg: differ ? MISMATCH_MSG : MATCH_MSG };
}

const wantedOf = (names, sheet) => names.filter((n) => n === sheet);

async function readFileSheets(file) {
  const XLSX = globalThis.XLSX;
  if (!XLSX) throw new Error('โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ตแล้วรีเฟรชหน้า');
  if (file.size > MAX_LEGACY_BYTES) throw new Error('ไฟล์ใหญ่เกิน 60 MB');
  try {
    const buf = await file.arrayBuffer();
    return { XLSX, buf, names: XLSX.read(buf, { type: 'array', bookSheets: true }).SheetNames };
  } catch {
    throw new Error('อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ไฟล์ Excel');
  }
}

// root: the section element. s: the register settings (cr_right is read when a sheet is read). compare: { compareTotals, compareHtml }.
export function mountOpdMigrate(root, { reg, s, compare }) {
  root.innerHTML = html`<p class="muted">ทำได้เมื่อทะเบียนยังไม่มีรายการ และต้องบันทึก MAPPING (ขั้นที่ 1) ก่อน เลือกไฟล์ทะเบียนเดิม (ไม่เกิน 60 MB) แล้วเลือกชีตที่เป็นทะเบียนคุมลูกหนี้ ระบบอ่านเฉพาะชีตนั้น</p>
    <div class="filters"><label class="btn" for="om-file">เลือกไฟล์ทะเบียนเดิม</label><input id="om-file" type="file" accept=".xlsx,.xls" class="sr-only"></div>
    <div id="om-sheet"></div><div id="om-map"></div>
    <p id="om-msg" class="muted" aria-live="polite"></p><div id="om-read"></div>
    <div id="om-prog" hidden><progress id="om-bar" max="100" value="0"></progress> <span id="om-prog-t" aria-live="polite"></span></div>
    <div id="om-unmapped"></div><div id="om-cmp"></div>
    <div id="om-act" hidden><label class="ar-check" id="om-force-l" hidden><input type="checkbox" id="om-force"> ยืนยันนำเข้าทั้งที่ยอดไม่ตรง</label>
      <button type="button" class="btn btn-primary" id="om-go" disabled>นำเข้าทะเบียนเดิม</button> <button type="button" class="btn" id="om-cancel">ยกเลิก</button></div>
    <div id="om-checkbar" hidden><button type="button" class="btn btn-primary" id="om-check">ตรวจสอบ</button></div>`.toString();
  const $ = (q) => root.querySelector(q);
  const msgEl = $('#om-msg'), sheetEl = $('#om-sheet'), mapEl = $('#om-map'), readEl = $('#om-read'), cmpEl = $('#om-cmp'), unmEl = $('#om-unmapped'),
    actEl = $('#om-act'), forceEl = $('#om-force'), forceL = $('#om-force-l'), goBtn = $('#om-go'), checkBar = $('#om-checkbar'), checkBtn = $('#om-check'),
    prog = $('#om-prog'), bar = $('#om-bar'), progT = $('#om-prog-t');
  // wb: { XLSX, buf, names, name }; sheet: { name, rows }; use: { name, spec, headerRow, parsed }; src: { headerRow } while mapping
  const st = { wb: null, sheet: null, use: null, candidates: [], borrowed: [], borrowedP: null, ownFailed: false, templates: [], src: null, importId: null, fields: [], mismatch: false, busy: false };

  const refresh = () => {
    checkBar.hidden = !st.use || !!st.importId;
    checkBtn.disabled = st.busy;
    actEl.hidden = !st.importId;
    forceL.hidden = !st.mismatch;
    goBtn.disabled = st.busy || (st.mismatch && !forceEl.checked);
  };
  const resetImport = () => { st.importId = null; st.mismatch = false; forceEl.checked = false; cmpEl.innerHTML = ''; unmEl.innerHTML = ''; };
  async function dropPending() {
    if (!st.importId) return;
    const importId = st.importId; resetImport();
    try { await api('ar.import.cancel', { reg, importId }); } catch { /* stale stages are cleared by the backend */ }
  }

  function useSpec(name, spec, headerRow) {
    const parsed = applyMigrateTemplate(st.sheet.rows, headerRow, spec, { crRight: s.cr_right });
    st.use = { name, spec, headerRow, parsed };
    const p = parsed;
    readEl.innerHTML = html`<p>${name ? `แม่แบบ "${name}"` : 'จับคอลัมน์เอง (ไม่ได้บันทึกแม่แบบ)'} · อ่านได้ ${fmtNum(p.rows.length)} แถว${p.renamed ? ` · คีย์ซ้ำที่ต่อท้าย :2 :3 ${fmtNum(p.renamed)} แถว` : ''}${p.vnTimes ? ` · ช่องเวลาว่าง ใช้เวลาจาก VN ${fmtNum(p.vnTimes)} แถว` : ''}
      <button type="button" class="btn" id="om-remap">จับคอลัมน์ใหม่</button></p>${raw(rowErrorsHtml(p.errors))}${raw(migrateReadWarnHtml(p))}`.toString();
    readEl.querySelector('#om-remap').addEventListener('click', () => openMap(spec, name));
    msgEl.textContent = p.rows.length ? 'กด "ตรวจสอบ" เพื่อเทียบยอดกับชีต' : NO_ROWS_MSG;
    refresh();
  }

  async function loadSheet(name) {
    const { XLSX, buf, names } = st.wb;
    st.busy = true; refresh(); await dropPending(); st.use = null; readEl.innerHTML = ''; mapEl.innerHTML = '';
    msgEl.textContent = 'กำลังอ่านชีต (ไฟล์ใหญ่อาจใช้เวลาสักครู่)...';
    try {
      const model = workbookToModel(XLSX, XLSX.read(buf, { type: 'array', sheets: wantedOf(names, name) }));
      st.sheet = { name, rows: model.sheets[name]?.rows || [] };
      if (!st.sheet.rows.length) { st.sheet = null; msgEl.textContent = NO_ROWS_MSG; st.busy = false; refresh(); return; }
      st.ownFailed = false;
      try { st.templates = (await api('ar.templates.list', { reg })).templates || []; } catch { st.templates = []; st.ownFailed = true; }
      const m = matchTypedTemplate(st.sheet.rows, st.templates, 'MIGRATE');
      st.candidates = m.candidates; st.borrowed = [];
      if (m.template) useSpec(m.template.name, m.template.spec, m.headerRow);
      else {
        if (!m.candidates.length && !st.ownFailed) { // none of this register's templates fit: the other OPD registers' are offered, never picked by themselves
          try {
            if (!st.borrowedP) st.borrowedP = loadBorrowed(api, reg);
            st.borrowed = matchTypedTemplate(st.sheet.rows, await st.borrowedP, 'MIGRATE').candidates;
          } catch { st.borrowed = []; }
        }
        const many = m.candidates.length > 1;
        msgEl.textContent = st.ownFailed ? ownTemplatesFailed(reg) : many ? 'ตรงกับหลายแม่แบบ — เลือกแม่แบบ หรือจับคอลัมน์ใหม่'
          : st.borrowed.length ? 'ยังไม่มีแม่แบบของทะเบียนนี้ที่ตรงกับชีตนี้ — เลือกแม่แบบจากทะเบียน OPD อื่น หรือจับคอลัมน์ใหม่' : 'ยังไม่มีแม่แบบที่ตรงกับชีตนี้ กรุณาจับคอลัมน์';
        if (many || st.borrowed.length) renderPick(); else openMap(null, '');
      }
    } catch (err) { msgEl.textContent = msgOf(err, 'อ่านไฟล์ไม่ได้'); }
    st.busy = false; refresh();
  }

  function renderPick() {
    readEl.innerHTML = html`<div class="filters"><div class="field"><label for="om-pick">แม่แบบ</label><select id="om-pick"><option value="">เลือกแม่แบบ</option>
      ${[...st.candidates, ...st.borrowed].map((c, i) => html`<option value="${i}">${c.from ? borrowLabel(c) : c.name}</option>`)}</select></div><button type="button" class="btn" id="om-newmap">จับคอลัมน์ใหม่</button></div>`.toString();
    readEl.querySelector('#om-pick').addEventListener('change', async (e) => {
      const c = e.target.value === '' ? null : [...st.candidates, ...st.borrowed][Number(e.target.value)];
      if (!c || st.busy) return;
      let name = c.name;
      if (c.from) { // a borrowed template is copied into this register first; no copy, nothing used
        st.busy = true; refresh();
        try {
          const r = await adoptFresh(api, reg, c);
          name = r.template.name; st.templates = r.templates;
        } catch (err) { toast(msgOf(err, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); st.busy = false; refresh(); e.target.value = ''; return; }
        st.busy = false; refresh();
      }
      await dropPending(); useSpec(name, c.spec, c.headerRow);
    });
    readEl.querySelector('#om-newmap').addEventListener('click', () => openMap(null, ''));
  }

  function renderMap(spec, tplName, focusId) {
    const rows = st.sheet.rows;
    mapEl.innerHTML = html`<h3>จับคอลัมน์ชีต: ${st.sheet.name}</h3>${raw(sourceBarHtml({ sheets: [], headerRow: st.src.headerRow }))}
      ${raw(typedTemplateFormHtml('MIGRATE', headersAt(rows, st.src.headerRow), spec, { tplName }))}
      <button type="button" class="btn" id="om-mapclose">ปิด</button>`.toString();
    const form = mapEl.querySelector('#t-form');
    bindTypedForm(form, rows, st.src.headerRow);
    form.addEventListener('submit', (e) => { e.preventDefault(); applyForm(false); });
    form.querySelector('#t-save').addEventListener('click', () => applyForm(true));
    mapEl.querySelector('#t-hrow').addEventListener('change', (e) => {
      const r = headerRowFrom(e.target.value, rows);
      if (r === null) { toast('แถวหัวคอลัมน์ต้องอยู่ใน 15 แถวแรกของชีต', 'error'); e.target.value = st.src.headerRow + 1; return; }
      st.src.headerRow = r; renderMap(null, '', 't-hrow');
    });
    mapEl.querySelector('#om-mapclose').addEventListener('click', () => { mapEl.innerHTML = ''; st.src = null; });
    if (focusId) mapEl.querySelector(`#${focusId}`)?.focus();
  }
  function openMap(spec, tplName) {
    st.src = { headerRow: st.use ? st.use.headerRow : guessHeaderRow(st.sheet.rows) };
    renderMap(spec, tplName);
    mapEl.querySelector('#t-keymode')?.focus();
  }

  async function applyForm(save) {
    if (st.busy || !st.sheet) return;
    const v = readTypedForm(mapEl.querySelector('#t-form'));
    const r = confirmedSpec('MIGRATE', v);
    if (r.error) { toast(r.error, 'error'); return; }
    const headerRow = st.src.headerRow;
    const headers = headersAt(st.sheet.rows, headerRow);
    if (specColumnsOf(r.spec).some((c) => columnIndex(headers, c) < 0)) { toast('ไม่พบคอลัมน์ที่เลือกในชีตนี้', 'error'); return; }
    const name = save ? v.tplName : '';
    if (save && (!name || name.length > TEMPLATE_NAME_MAX)) { toast(`กรุณาตั้งชื่อแม่แบบ (ไม่เกิน ${TEMPLATE_NAME_MAX} ตัวอักษร)`, 'error'); return; }
    st.busy = true; refresh();
    try {
      if (save) { await api('ar.templates.save', { reg, name, payer: '', spec: r.spec }); toast('บันทึกแม่แบบแล้ว', 'success'); }
      await dropPending();
      useSpec(name, r.spec, headerRow);
      mapEl.innerHTML = ''; st.src = null;
    } catch (e) { toast(msgOf(e, 'บันทึกแม่แบบไม่สำเร็จ'), 'error'); }
    st.busy = false; refresh();
  }

  async function check() {
    if (st.busy || !st.use) return;
    const p = st.use.parsed;
    if (!p.rows.length) { msgEl.textContent = NO_ROWS_MSG; return; }
    st.busy = true; refresh(); prog.hidden = false; msgEl.textContent = 'กำลังส่งข้อมูลเพื่อตรวจสอบ...';
    try {
      const meta = await api('ar.meta', { reg });
      const out = await runArImport(api, { reg, kind: 'MIGRATE', fileNames: [st.wb.name], rows: p.rows }, {
        onProgress: ({ sent, total }) => { bar.value = Math.round((sent / total) * 100); progT.textContent = `${fmtNum(sent)} / ${fmtNum(total)} แถว`; },
      });
      st.fields = migrateFields(p.sheetTotals);
      const cmp = compare.compareTotals(foldSheetTotals(p.sheetTotals, meta.mapping), out.preview.byGroup, st.fields);
      const state = migrateCheckState(cmp, p);
      st.importId = out.importId; st.mismatch = state.mismatch;
      cmpEl.innerHTML = compare.compareHtml(cmp, st.fields);
      unmEl.innerHTML = unmappedListHtml(out.preview.unmapped);
      msgEl.textContent = state.msg;
    } catch (err) { msgEl.textContent = msgOf(err, 'ตรวจไฟล์ไม่สำเร็จ'); }
    prog.hidden = true; st.busy = false; refresh();
  }

  $('#om-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f || st.busy) return;
    st.busy = true; refresh(); await dropPending();
    st.use = null; st.sheet = null; readEl.innerHTML = ''; mapEl.innerHTML = ''; sheetEl.innerHTML = '';
    msgEl.textContent = 'กำลังอ่านรายชื่อชีต...';
    try {
      st.wb = { ...(await readFileSheets(f)), name: f.name };
      if (!st.wb.names.length) { msgEl.textContent = 'ไม่พบชีตในไฟล์นี้'; }
      else {
        sheetEl.innerHTML = html`<div class="filters"><div class="field"><label for="om-sheetpick">ชีตทะเบียนคุมลูกหนี้</label><select id="om-sheetpick"><option value="">เลือกชีต</option>
          ${st.wb.names.map((n) => html`<option value="${n}">${n}</option>`)}</select></div></div>`.toString();
        sheetEl.querySelector('#om-sheetpick').addEventListener('change', (ev) => { if (ev.target.value && !st.busy) loadSheet(ev.target.value); });
        msgEl.textContent = 'เลือกชีตที่เป็นทะเบียนคุมลูกหนี้';
      }
    } catch (err) { msgEl.textContent = msgOf(err, 'อ่านไฟล์ไม่ได้'); }
    st.busy = false; refresh();
  });
  checkBtn.addEventListener('click', check);
  forceEl.addEventListener('change', refresh);
  goBtn.addEventListener('click', async () => {
    if (st.busy || !st.importId) return;
    st.busy = true; refresh(); msgEl.textContent = 'กำลังนำเข้าทะเบียน...';
    try {
      const r = await commitArImport(api, { reg, importId: st.importId });
      msgEl.textContent = `นำเข้าแล้ว${r && r.cases !== undefined ? ` ${fmtNum(r.cases)} ราย` : ''}${r && r.refs !== undefined ? `, ${fmtNum(r.refs)} งวด` : ''}`;
      toast('ย้ายทะเบียนเดิมแล้ว', 'success');
      resetImport(); st.use = null; readEl.innerHTML = '';
    } catch (err) { msgEl.textContent = msgOf(err, 'นำเข้าไม่สำเร็จ'); }
    st.busy = false; refresh();
  });
  $('#om-cancel').addEventListener('click', async () => { st.busy = true; refresh(); await dropPending(); st.busy = false; msgEl.textContent = 'ยกเลิกแล้ว'; refresh(); });
  refresh();
}

// preview.unmapped [{ right_name, n }]: rights outside MAPPING (names and counts only).
export function unmappedListHtml(list) {
  const l = list || [];
  if (!l.length) return '';
  return html`<div class="imp-warn" role="status"><strong>สิทธิที่ยังไม่จับคู่</strong> ยอดอยู่ในกลุ่ม "${UNMAPPED_GROUP}" จนกว่าจะจับคู่ในขั้นที่ 1
    <ul>${l.slice(0, 5).map((u) => html`<li>${u.right_name || '(ไม่ระบุสิทธิ)'} · ${fmtNum(u.n)} ราย</li>`)}</ul>${l.length > 5 ? html`<div>และอีก ${fmtNum(l.length - 5)} สิทธิ</div>` : ''}</div>`.toString();
}
