import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { parseSetupFile, combineSetup, orderSetupFiles } from '../ar/setup-parse.js';
import { runArImport, commitArImport, commitPayload } from '../ar/import-run.js';
import { AR_REGS } from '../ar/registers.js';
import { arRegOf, conflictCrCell, fmtSigned, readWorkbookModel, SETUP_MAX_FILE_BYTES, importHistoryHtml, NO_ROWS_MSG } from '../ar/view-util.js';

const KIND_TEXT = { MAIN: 'ไฟล์ตั้งหนี้หลัก', INST: 'ไฟล์ INSTRUMENT (CR)', REFER: 'ไฟล์ REFER (CR)' };
const msgOf = (e, fallback) => (e && e.message) || fallback;

// The one-time move of the old register needs an empty register (guide 12, section 3), so setup data goes into an
// empty one only once the clerk ticks the box. A case count that cannot be read counts as empty, as on the OPD
// all-registers page.
const EMPTY_TEXT = 'ทะเบียนนี้ยังไม่มีข้อมูล (ยังไม่ได้ย้ายทะเบียนเดิม)';
const COUNT_UNKNOWN = 'อ่านจำนวนรายในทะเบียนไม่สำเร็จ จึงถือเป็นทะเบียนว่าง';
const AFTER_IMPORT = 'หลังนำเข้าตั้งหนี้ จะย้ายทะเบียนเดิมเข้าทะเบียนนี้ไม่ได้อีก';

// The case count of an ar.meta answer, null when there is none (the call failed or the answer lacks it).
export const casesOf = (meta) => (typeof meta?.counts?.cases === 'number' ? meta.counts.cases : null);

// The tick an empty register needs before its setup import; both setup pages draw it inside #s-commit.
export const emptyTickHtml = () => html`<label class="ar-check" id="s-empty-l" hidden><input type="checkbox" id="s-empty-ok"> นำเข้าตั้งหนี้ทั้งที่ทะเบียนยังว่าง (${AFTER_IMPORT})</label>`;

// cases: the register's case count (null: it could not be read). '' when the register holds cases.
export function emptyNoticeHtml(cases, { reg, admin }) {
  if (cases !== null && cases !== 0) return '';
  const label = AR_REGS[reg].short; // as the menu names it: ตั้งค่าลูกหนี้ IPD
  const where = admin
    ? html`<a href="#/ar/${reg}/settings">ตั้งค่าลูกหนี้ ${label}</a>`
    : html`หน้าตั้งค่าลูกหนี้ ${label} (ผู้ดูแลระบบ)`;
  return html`<div class="imp-warn" role="status"><strong>${cases === null ? COUNT_UNKNOWN : EMPTY_TEXT}</strong>
    <div>ถ้ามีทะเบียนเดิมใน Google Sheets ให้ย้ายที่ ${where} หัวข้อ "2. ย้ายทะเบียนเดิม (ครั้งเดียว)" ก่อน เพราะย้ายได้เฉพาะตอนที่ทะเบียนยังว่าง ${AFTER_IMPORT}</div></div>`.toString();
}

// Rows of a file whose amount could not be read (R20): left out of the import, listed by column and row number.
const rowErrorsHtml = (errors) => (errors && errors.length ? html`<div class="imp-warn">อ่านยอดไม่ได้ ${fmtNum(errors.length)} แถว (ไม่นำเข้า แก้ไฟล์แล้วเลือกใหม่)
  ${errors.slice(0, 5).map((e) => html`<div>${e}</div>`)}${errors.length > 5 ? html`<div>และอีก ${fmtNum(errors.length - 5)} แถว</div>` : ''}</div>` : '');

// results: [{ name, kind, rows, skipped, errors } | { name, error }] -> one line per file with the kind detected.
export function fileKindsHtml(results) {
  return html`<ul>${(results || []).map((r) => (r.error
    ? html`<li><strong>${r.name}</strong> · <span class="badge badge-error">อ่านไม่ได้</span> ${r.error}</li>`
    : html`<li><strong>${r.name}</strong> · <span class="badge badge-ok">${KIND_TEXT[r.kind] || r.kind}</span> ${fmtNum((r.rows || []).length)} แถว${r.skipped ? html` · ข้าม ${fmtNum(r.skipped)} แถว` : ''}${rowErrorsHtml(r.errors)}</li>`))}</ul>`.toString();
}

const rightChange = (o, n) => (o.right !== n.right ? html`<div class="imp-warn">สิทธิ ${o.right || '-'} → ${n.right || '-'}</div>` : '');

// conflicts: preview.conflicts; selected: Set of row indexes ticked for "ปรับตามไฟล์ใหม่".
export function conflictTableHtml(conflicts, selected) {
  const body = (conflicts || []).map((c) => html`<tr><td><input type="checkbox" class="cf-sel" data-i="${c.i}" ${selected.has(c.i) ? raw('checked') : ''} aria-label="ปรับตามไฟล์ใหม่"></td>
    <td>${c.an}</td><td>${c.name}</td><td class="num">${fmtBaht(c.old.setup)}</td><td class="num">${fmtBaht(c.new.setup)}</td>
    <td class="num">${fmtSigned(c.new.setup - c.old.setup)}</td><td class="num">${conflictCrCell(c)}${rightChange(c.old, c.new)}</td></tr>`);
  return html`<div class="table-wrap"><table><thead><tr><th><span class="sr-only">เลือก</span></th><th>AN</th><th>ชื่อ-สกุล</th><th class="num">ยอดเดิม</th><th class="num">ยอดใหม่</th>
    <th class="num">ผลต่าง</th><th class="num">CR</th></tr></thead><tbody>${body}</tbody></table></div>`.toString();
}

export { commitPayload };

// Plain-text warnings of the preview. winners (combineSetup) names the file whose values were used when an AN is in
// several files of one kind: the newest by file date (R19). File names stay in the browser.
export function setupWarnings(pv, stats, winners) {
  const p = pv || {}, s = stats || {}, w = winners || {};
  const names = (k) => (w[k] || []).join(', ');
  const warns = [];
  if (p.zero) warns.push(`มียอด 0 บาท ${fmtNum(p.zero)} รายการ`);
  if (p.negative) warns.push(`มียอดติดลบ ${fmtNum(p.negative)} รายการ`);
  if (s.crOverGross) warns.push(`ยอด CR เกินยอดตั้งหนี้ ${fmtNum(s.crOverGross)} รายการ (ไม่นำ CR มาใช้)`);
  if (s.crNoMain) warns.push(`ไฟล์ CR ที่ไม่มีแถวในไฟล์หลัก ${fmtNum(s.crNoMain)} รายการ`);
  if (s.dupAcross) warns.push(`AN ซ้ำข้ามไฟล์หลัก ${fmtNum(s.dupAcross)} รายการ (ใช้ไฟล์ที่วันที่ไฟล์ใหม่กว่า: ${names('MAIN') || '-'})`);
  if (s.dupAcrossCr) {
    const used = ['INST', 'REFER'].filter((k) => names(k)).map((k) => `${k === 'INST' ? 'INSTRUMENT' : 'REFER'} ${names(k)}`).join(' · ');
    warns.push(`AN ที่มีในไฟล์ INSTRUMENT/REFER มากกว่าหนึ่งไฟล์ ${fmtNum(s.dupAcrossCr)} ราย (ใช้ไฟล์ที่วันที่ไฟล์ใหม่กว่า: ${used || '-'})`);
  }
  if (s.dupFiles) warns.push(`ไฟล์ซ้ำ ${fmtNum(s.dupFiles)} ไฟล์ (ข้ามไฟล์ที่เหมือนกันทุกแถว)`);
  return warns;
}

function previewHtml(pv, stats, winners, selected) {
  const acc = (pv.byAccount || []).map((a) => html`<tr><td>${a.ar_account || '-'}</td><td>${a.group}</td><td class="num">${fmtNum(a.n)}</td>
    <td class="num">${fmtBaht(a.gross)}</td><td class="num">${fmtBaht(a.main)}</td><td class="num">${fmtBaht(a.cr)}</td></tr>`);
  const warns = setupWarnings(pv, stats, winners);
  const c = pv.counts || {};
  return html`<h2>ตรวจก่อนนำเข้า</h2>
    <p>ทั้งหมด ${fmtNum(pv.total)} แถว · ใหม่ ${fmtNum(c.new)} · ซ้ำยอดเท่าเดิม (ข้าม) ${fmtNum(c.same)} · ขัดแย้ง ${fmtNum(c.conflict)}</p>
    ${warns.map((w) => html`<div class="imp-warn">${w}</div>`)}
    <h3>ยอดตามบัญชี (รายการใหม่)</h3>${acc.length ? html`<div class="table-wrap"><table><thead><tr><th>บัญชี</th><th>กลุ่ม</th><th class="num">ราย</th><th class="num">ยอดตั้งหนี้</th><th class="num">หลัก</th><th class="num">CR</th></tr></thead><tbody>${acc}</tbody></table></div>` : html`<p class="muted">ยังไม่มีข้อมูล</p>`}
    ${(pv.unmapped || []).length ? html`<h3>สิทธิที่ยังไม่จับคู่</h3><p class="muted">ไปจับคู่สิทธิในหน้าตั้งค่าลูกหนี้ ยอดจะอยู่ในกลุ่ม "ยังไม่จับคู่" จนกว่าจะจับคู่</p>
      <ul>${pv.unmapped.map((u) => html`<li>${u.right_name || '(ไม่ระบุสิทธิ)'} · ${fmtNum(u.n)} ราย</li>`)}</ul>` : ''}
    ${pv.conflictTotal ? html`<h3>รายการขัดแย้ง ${fmtNum(pv.conflictTotal)} รายการ</h3>
      <p class="muted">ยอดต่างจากที่ตั้งไว้ ติ๊กรายการที่ต้องการปรับตามไฟล์ใหม่ รายการที่ไม่ติ๊กจะคงเดิม</p>
      ${pv.conflictTotal > (pv.conflicts || []).length ? html`<div class="imp-warn">แสดง ${fmtNum(pv.conflicts.length)} รายการแรก ใช้ "ปรับทุกรายการที่ขัดแย้ง" เพื่อครอบคลุมทั้งหมด</div>` : ''}
      <label class="ar-check"><input type="checkbox" id="s-all"> ปรับทุกรายการที่ขัดแย้ง (${fmtNum(pv.conflictTotal)})</label>
      <div id="s-conf">${raw(conflictTableHtml(pv.conflicts, selected))}</div>` : ''}`.toString();
}

function summaryHtml(r) {
  return html`<h2>สรุปผลการนำเข้า</h2><ul><li>สร้างรายการใหม่ ${fmtNum(r.created)} · แถว CR ใหม่ ${fmtNum(r.crCreated)}</li>
    <li>ซ้ำยอดเท่าเดิม (ข้าม) ${fmtNum(r.same)}</li><li>ขัดแย้ง ${fmtNum(r.conflicts)} · ปรับตามไฟล์ใหม่ ${fmtNum(r.applied)}</li></ul>
    ${r.capacityWarn ? html`<div class="imp-warn">พื้นที่เก็บข้อมูลใกล้เต็ม ควรแยกข้อมูลไปไฟล์อื่น</div>` : ''}`.toString();
}

export async function mount(root, { params = {} } = {}) {
  const reg = arRegOf(params);
  if (!reg) { root.innerHTML = note('ไม่พบทะเบียนนี้'); return; }
  if (AR_REGS[reg].rule === 'OPD') return (await import('./ar-opd-setup.js')).mount(root, { params }); // OPD files use typed templates
  if (!getSession()) { root.innerHTML = loginBox(`#/ar/${reg}/setup`); return; }
  if (!hasCap('ar.import')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: 'นำเข้าข้อมูลตั้งหนี้' })}
    <div class="card">
      <div id="s-empty" hidden></div>
      <div id="s-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์ตั้งหนี้มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
        <p>ลากไฟล์ตั้งหนี้จาก HOSxP (.xlsx/.xls) มาวางที่นี่ ได้หลายไฟล์พร้อมกัน (ไฟล์หลัก + INSTRUMENT + REFER) หรือ</p>
        <label class="btn btn-primary" for="s-file">เลือกไฟล์</label>
        <input id="s-file" type="file" accept=".xlsx,.xls" multiple class="sr-only">
        <p class="muted">ไฟล์ละไม่เกิน 50 MB ระบบอ่านไฟล์ในเบราว์เซอร์แล้วส่งเป็นชุด</p>
      </div>
      <p id="s-msg" class="muted" aria-live="polite"></p>
      <div id="s-kinds"></div>
      <div id="s-act" hidden><button type="button" class="btn btn-primary" id="s-check">ตรวจสอบไฟล์</button></div>
      <div id="s-prog" hidden><progress id="s-bar" max="100" value="0"></progress> <span id="s-prog-t" aria-live="polite"></span></div>
      <div id="s-preview"></div>
      <div id="s-commit" hidden>
        ${emptyTickHtml()}
        <button type="button" class="btn btn-primary" id="s-go">นำเข้า</button> <button type="button" class="btn" id="s-cancel">ยกเลิก</button></div>
      <div id="s-sum"></div>
    </div>
    <div class="card" id="s-hist" aria-busy="true"><p class="muted">กำลังโหลด...</p></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#s-msg'), kindsEl = $('#s-kinds'), actEl = $('#s-act'), checkBtn = $('#s-check'), progEl = $('#s-prog'), barEl = $('#s-bar'),
    progT = $('#s-prog-t'), previewEl = $('#s-preview'), commitEl = $('#s-commit'), goBtn = $('#s-go'), cancelBtn = $('#s-cancel'),
    sumEl = $('#s-sum'), histEl = $('#s-hist'), fileEl = $('#s-file'), dropEl = $('#s-drop'),
    emptyEl = $('#s-empty'), emptyLabel = $('#s-empty-l'), emptyOk = $('#s-empty-ok');
  // cases: the register's case count, null when ar.meta failed, undefined until it answers.
  const st = { files: [], busy: false, importId: null, preview: null, stats: null, winners: null, selected: new Set(), all: false, cases: undefined };
  const usable = () => st.files.filter((f) => !f.error);
  const isEmpty = () => st.cases === null || st.cases === 0;

  const refresh = () => {
    actEl.hidden = !usable().length || !!st.importId;
    checkBtn.disabled = st.busy;
    commitEl.hidden = !st.importId;
    emptyLabel.hidden = !isEmpty();
    goBtn.disabled = st.busy || (isEmpty() && !emptyOk.checked);
    cancelBtn.disabled = st.busy;
    const n = st.all ? st.preview?.conflictTotal || 0 : st.selected.size;
    goBtn.textContent = n ? `นำเข้า (ปรับตามไฟล์ใหม่ ${fmtNum(n)} รายการ)` : 'นำเข้า';
  };
  const resetImport = () => { st.importId = null; st.preview = null; st.selected.clear(); st.all = false; emptyOk.checked = false; previewEl.innerHTML = ''; };
  const dropPending = async () => {
    if (!st.importId) return;
    const importId = st.importId;
    resetImport();
    try { await api('ar.import.cancel', { reg, importId }); } catch { /* the backend clears stale stages itself */ }
  };

  // Reads the register's case count (at open, at each check and after an import) and redraws the warning.
  async function loadCount() {
    try {
      st.cases = casesOf(await api('ar.meta', { reg }));
    } catch {
      st.cases = null;
    }
    const notice = emptyNoticeHtml(st.cases, { reg, admin: hasCap('admin') });
    emptyEl.innerHTML = notice;
    emptyEl.hidden = !notice;
    refresh();
  }

  async function loadHistory() {
    try {
      histEl.innerHTML = importHistoryHtml((await api('ar.imports.list', { reg })).imports, 'SETUP');
    } catch (e) {
      histEl.innerHTML = note(msgOf(e, 'โหลดประวัติการนำเข้าไม่สำเร็จ'));
    }
    histEl.removeAttribute('aria-busy');
  }

  async function handleFiles(list) {
    if (st.busy) return;
    const files = orderSetupFiles([...list]); // R19: the order the files apply in (file date, then name)
    if (!files.length) return;
    st.busy = true; refresh();
    await dropPending();
    sumEl.innerHTML = ''; msgEl.textContent = 'กำลังอ่านไฟล์...';
    st.files = [];
    for (const f of files) {
      try {
        const res = parseSetupFile(await readWorkbookModel(f, { maxBytes: SETUP_MAX_FILE_BYTES }));
        st.files.push({ name: f.name, lastModified: f.lastModified, ...res });
      } catch (e) {
        st.files.push({ name: f.name, lastModified: f.lastModified, error: msgOf(e, 'อ่านไฟล์ไม่ได้') });
      }
    }
    msgEl.textContent = '';
    kindsEl.innerHTML = fileKindsHtml(st.files);
    st.busy = false; refresh();
  }

  async function check() {
    if (st.busy || !usable().length) return;
    const combined = combineSetup(usable());
    if (!combined.rows.length) { msgEl.textContent = NO_ROWS_MSG; return; }
    msgEl.textContent = '';
    st.busy = true; refresh();
    progEl.hidden = false; sumEl.innerHTML = '';
    await loadCount();
    try {
      const out = await runArImport(api, { reg, kind: 'SETUP', fileNames: usable().map((f) => f.name), rows: combined.rows }, {
        onProgress: ({ sent, total }) => { barEl.value = Math.round((sent / total) * 100); progT.textContent = `${fmtNum(sent)} / ${fmtNum(total)} แถว`; },
      });
      st.importId = out.importId; st.preview = out.preview; st.stats = combined.stats; st.winners = combined.winners;
      renderPreview();
    } catch (e) {
      msgEl.textContent = msgOf(e, 'ตรวจไฟล์ไม่สำเร็จ');
    }
    progEl.hidden = true; st.busy = false; refresh();
  }

  function renderPreview() {
    previewEl.innerHTML = previewHtml(st.preview, st.stats, st.winners, st.selected);
    const allEl = previewEl.querySelector('#s-all');
    const confEl = previewEl.querySelector('#s-conf');
    const sync = () => {
      confEl.querySelectorAll('.cf-sel').forEach((cb) => { cb.checked = st.all || st.selected.has(Number(cb.dataset.i)); cb.disabled = st.all; });
      refresh();
    };
    allEl?.addEventListener('change', () => { st.all = allEl.checked; sync(); });
    confEl?.addEventListener('change', (e) => {
      const cb = e.target.closest('.cf-sel');
      if (!cb) return;
      const i = Number(cb.dataset.i);
      if (cb.checked) st.selected.add(i); else st.selected.delete(i);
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
      resetImport(); st.files = []; kindsEl.innerHTML = '';
      loadHistory();
      await loadCount();
    } catch (e) {
      msgEl.textContent = msgOf(e, 'นำเข้าไม่สำเร็จ');
    }
    st.busy = false; refresh();
  }

  fileEl.addEventListener('change', () => { handleFiles(fileEl.files); fileEl.value = ''; });
  dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('over'); });
  dropEl.addEventListener('dragleave', () => dropEl.classList.remove('over'));
  dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('over'); handleFiles(e.dataTransfer?.files || []); });
  dropEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileEl.click(); } });
  emptyOk.addEventListener('change', refresh);
  checkBtn.addEventListener('click', check);
  goBtn.addEventListener('click', commit);
  cancelBtn.addEventListener('click', async () => { st.busy = true; refresh(); await dropPending(); st.busy = false; refresh(); toast('ยกเลิกแล้ว'); });
  refresh();
  loadHistory();
  loadCount();
}
