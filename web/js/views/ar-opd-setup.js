// Setup import of an OPD register (R2 spec 6.5): HOSxP setup files and CR files, each read through a typed column
// template (SETUP or CR), combined in the browser against the register MAPPING, then staged like the IPD setup import.
import { html, raw } from '../html.js';
import { api, ApiError } from '../api.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { AR_REGS, arRegOf, regTabsHtml, rightOwners } from '../ar/registers.js';
import { importHistoryHtml, NO_ROWS_MSG, unmappedBannerHtml } from '../ar/view-util.js';
import { runArImport, commitArImport } from '../ar/import-run.js';
import { combineOpdSetup } from '../ar/opd-map.js';
import { previewHtml, opdConflictTableHtml } from '../ar/opd-setup-preview.js';
import { skippedRightsHtml, opdSetupWarnings, crUnplacedHtml } from '../ar/opd-forms.js';
import { commitPayload, casesOf, emptyNoticeHtml, emptyTickHtml } from './ar-setup.js';
import { mountSetupFiles, packSetupFiles } from '../ar/setup-files.js';

export { setupFilesHtml, refreshAdopted, crTemplateOf } from '../ar/setup-files.js';

export const NO_MAPPING_MSG = 'ยังไม่มี MAPPING ของทะเบียนนี้ กรุณานำเข้า MAPPING ที่หน้าตั้งค่าก่อน';
const msgOf = (e, fallback) => (e && e.message) || fallback;

// moved to ar/ (the all-registers step draws it too); kept here for the tests that import it from this page
export { previewHtml, opdConflictTableHtml };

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
      <div id="s-empty" hidden></div>
      <div id="s-box"></div>
      <p id="s-msg" class="muted" aria-live="polite"></p>
      <div id="s-act" hidden><button type="button" class="btn btn-primary" id="s-check">ตรวจสอบไฟล์</button></div>
      <div id="s-combine"></div>
      <div id="s-prog" hidden><progress id="s-bar" max="100" value="0"></progress> <span id="s-prog-t" aria-live="polite"></span></div>
      <div id="s-preview"></div>
      <div id="s-commit" hidden>${emptyTickHtml()}
        <button type="button" class="btn btn-primary" id="s-go">นำเข้า</button> <button type="button" class="btn" id="s-cancel">ยกเลิก</button></div>
      <div id="s-sum"></div>
    </div>
    <div class="card" id="s-hist" aria-busy="true"><p class="muted">กำลังโหลด...</p></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#s-msg'), actEl = $('#s-act'), checkBtn = $('#s-check'), combineEl = $('#s-combine'),
    progEl = $('#s-prog'), barEl = $('#s-bar'), progT = $('#s-prog-t'), previewEl = $('#s-preview'), commitEl = $('#s-commit'), goBtn = $('#s-go'),
    cancelBtn = $('#s-cancel'), sumEl = $('#s-sum'), histEl = $('#s-hist'), emptyEl = $('#s-empty'), emptyLabel = $('#s-empty-l'),
    emptyOk = $('#s-empty-ok');
  // mapping: null while ar.meta loads, false when it failed, else the register's MAPPING rows.
  // cases: the register's case count, null when it could not be read, undefined until ar.meta answers. An empty register
  // (or one whose count is unknown) takes setup data only after the tick, since its one-time move of the old register
  // needs it empty (as on the IPD setup page and the all-registers page).
  const st = { mapping: null, owners: null, importId: null, preview: null, selected: new Set(), all: false, cases: undefined };
  const isEmpty = () => st.cases === null || st.cases === 0;
  // pageBusy: checking, importing or cancelling here; the file list has its own busy() (reading files, saving templates)
  let pageBusy = false;
  const busy = () => files.busy() || pageBusy;
  const setBusy = (on) => { pageBusy = on; files.lock(pageBusy); refresh(); };

  const refresh = () => {
    actEl.hidden = !files.ready().some((f) => f.use.type === 'SETUP') || !!st.importId;
    checkBtn.disabled = busy();
    commitEl.hidden = !st.importId;
    emptyLabel.hidden = !isEmpty();
    goBtn.disabled = busy() || (isEmpty() && !emptyOk.checked); cancelBtn.disabled = busy();
    const n = st.all ? st.preview?.conflictTotal || 0 : st.selected.size;
    goBtn.textContent = n ? `นำเข้า (ปรับตามไฟล์ใหม่ ${fmtNum(n)} รายการ)` : 'นำเข้า';
  };
  const resetImport = () => {
    st.importId = null; st.preview = null; st.selected.clear(); st.all = false; emptyOk.checked = false; previewEl.innerHTML = ''; combineEl.innerHTML = '';
  };
  const dropPending = async () => {
    const importId = st.importId;
    resetImport();
    if (!importId) return;
    try { await api('ar.import.cancel', { reg, importId }); } catch { /* the backend clears stale stages itself */ }
  };
  const files = mountSetupFiles($('#s-box'), {
    api, reg, msgEl, onChange: refresh,
    hint: 'ไฟล์ละไม่เกิน 50 MB ระบบอ่านไฟล์ในเบราว์เซอร์ แถวที่สิทธิไม่อยู่ใน MAPPING ของทะเบียนนี้จะไม่ถูกนำเข้า',
    beforeChange: async (kind) => { await dropPending(); if (kind === 'files') sumEl.innerHTML = ''; },
  });

  async function loadHistory() {
    try { histEl.innerHTML = importHistoryHtml((await api('ar.imports.list', { reg })).imports, 'SETUP'); } catch (e) { histEl.innerHTML = note(msgOf(e, 'โหลดประวัติการนำเข้าไม่สำเร็จ')); }
    histEl.removeAttribute('aria-busy');
  }
  // Sets the case count (null: unknown) and redraws the empty-register warning.
  const showCount = (cases) => {
    st.cases = cases;
    const notice = emptyNoticeHtml(cases, { reg, admin: hasCap('admin') });
    emptyEl.innerHTML = notice;
    emptyEl.hidden = !notice;
    refresh();
  };
  // The count again, at each check and after an import (another clerk may have moved the old register meanwhile).
  const reloadCount = () => api('ar.meta', { reg }).then((m) => showCount(casesOf(m)), () => showCount(null));
  api('ar.meta', { reg }).then((m) => {
    st.mapping = m.mapping || [];
    const b = $('#ar-unmapped');
    if (b) b.innerHTML = unmappedBannerHtml(m) + (st.mapping.length ? '' : html`<div class="imp-warn" role="alert">${NO_MAPPING_MSG}</div>`);
    showCount(casesOf(m));
  }).catch(() => { st.mapping = false; showCount(null); });
  // kept so a check that starts before the answer arrives can wait for it (a failure leaves owners = null)
  const ownersReady = api('ar.mappings', { reg }).then((d) => { st.owners = rightOwners(d, reg); }).catch(() => { st.owners = null; });

  async function check() {
    if (busy()) return;
    if (st.mapping === null) { msgEl.textContent = 'กำลังโหลด MAPPING ของทะเบียนนี้ กรุณารอสักครู่'; return; }
    if (st.mapping === false) { msgEl.textContent = 'โหลด MAPPING ของทะเบียนนี้ไม่สำเร็จ กรุณารีเฟรชหน้า'; return; }
    if (!st.mapping.length) { msgEl.textContent = NO_MAPPING_MSG; return; }
    // busy before the wait, so a second click on ตรวจสอบไฟล์ returns at the guard above; the old line goes at once
    setBusy(true);
    msgEl.textContent = '';
    try { await ownersReady; } catch { /* already caught above */ }
    await reloadCount();
    try {
      const used = files.ready();
      const combined = combineOpdSetup(packSetupFiles(used), st.mapping);
      const idle = files.idle();
      combineEl.innerHTML = skippedRightsHtml(combined.skippedRights, st.owners) + html`${idle ? html`<div class="imp-warn">ไม่ได้ใช้ ${fmtNum(idle)} ไฟล์ (ยังไม่ได้เลือกแม่แบบหรือจับคอลัมน์)</div>` : ''}
        ${opdSetupWarnings(combined.stats, combined.winners).map((w) => html`<div class="imp-warn">${w}</div>`)}
        ${raw(crUnplacedHtml(combined.stats, combined.crAmbiguousRows, combined.crNotFoundRows))}`;
      if (!combined.rows.length) { msgEl.textContent = NO_ROWS_MSG; return; }
      msgEl.textContent = '';
      progEl.hidden = false; sumEl.innerHTML = '';
      try {
        const out = await runArImport(api, { reg, kind: 'SETUP', fileNames: used.map((f) => f.name), rows: combined.rows }, {
          onProgress: ({ sent, total }) => { barEl.value = Math.round((sent / total) * 100); progT.textContent = `${fmtNum(sent)} / ${fmtNum(total)} แถว`; },
        });
        st.importId = out.importId; st.preview = out.preview;
        renderPreview();
      } catch (e) { msgEl.textContent = msgOf(e, 'ตรวจไฟล์ไม่สำเร็จ'); }
    } catch (e) { msgEl.textContent = e instanceof ApiError ? e.message : 'ตรวจไฟล์ไม่สำเร็จ';
    } finally { progEl.hidden = true; setBusy(false); }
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
    if (busy() || !st.importId) return;
    setBusy(true);
    try {
      const res = await commitArImport(api, commitPayload(reg, st.importId, st.selected, st.all));
      sumEl.innerHTML = summaryHtml(res);
      toast('นำเข้าแล้ว', 'success');
      resetImport(); files.clear();
      loadHistory();
      await reloadCount();
    } catch (e) { msgEl.textContent = msgOf(e, 'นำเข้าไม่สำเร็จ'); }
    setBusy(false);
  }

  emptyOk.addEventListener('change', refresh);
  checkBtn.addEventListener('click', check);
  goBtn.addEventListener('click', commit);
  cancelBtn.addEventListener('click', async () => { setBusy(true); await dropPending(); setBusy(false); toast('ยกเลิกแล้ว'); });
  refresh();
  loadHistory();
}
