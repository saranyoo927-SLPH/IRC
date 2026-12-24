// The import hub (spec 2026-12-23): one drop of HOSxP setup files (and CR files) and STM files feeds every module that
// uses them. The file list (import/hub-filelist.js) recognises each file by the saved templates; step 1 is the
// all-registers OPD setup (ar/opd-setup-step.js, shared with #/ar/OPD/setup); step 2 is the REP of every register
// (import/hub-rep-step.js), open once step 1 imported a register, when there is no setup file, or after "ข้ามขั้นที่ 1".
// The PP Claim step (import/hub-pp-step.js, accounts with pp.import) sends the HOSxP visits and the OP UC Statement rows
// to PP. One operation at a time: while one piece works, the others are locked (a PP sync locks only the PP step). Leaving the page mid-way needs nothing: a stage
// left behind is cancelled by the next ar.import.begin of its register, as on the other import pages.
import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { AR_REGS } from '../ar/registers.js';
import { importHistoryCells } from '../ar/view-util.js';
import { mountHubFiles } from '../import/hub-filelist.js';
import { mountOpdSetupStep } from '../ar/opd-setup-step.js';
import { mountRepStep } from '../import/hub-rep-step.js';
import { mountPpStep } from '../import/hub-pp-step.js';

// The file cap of this page; the other import pages keep theirs.
export const HUB_MAX_FILE_BYTES = 50 * 1024 * 1024;
// Why step 2 cannot be checked yet (shown above its check button).
export const STEP2_GATE = 'ตรวจ REP ได้หลังนำเข้าขั้นที่ 1 แล้ว หรือกด "ข้ามขั้นที่ 1"';
// The two steps never hold staged imports at once: the backend keeps one pending import per register, and a begin of one
// step would cancel the other's stage. While step 1 holds, step 2's check waits with this reason ...
export const STEP1_HELD = 'นำเข้าหรือยกเลิกขั้นที่ 1 ที่ตรวจไว้ก่อน';
// ... and while step 2 holds, step 1 is shut and its card says so.
export const REP_HELD = 'นำเข้าหรือยกเลิก REP ที่ตรวจไว้ก่อน';
// A setup file waits for its template (it fits several, or none by itself): step 1 cannot use it yet, so step 2 waits.
// Importing step 1 opens step 2 all the same (with another setup file picked), so the line names that way first.
export const SETUP_PICK_GATE = 'ตรวจ REP ได้หลังนำเข้าขั้นที่ 1 แล้ว หรือกด "ข้ามขั้นที่ 1" (ไฟล์ตั้งหนี้ที่ยังไม่ได้เลือกแม่แบบจะไม่ถูกนำเข้า: เลือกแม่แบบในตาราง "ไฟล์ที่เลือก" ก่อน)';
// OPD_UC's templates (every setup template) failed to load: a file read then as unknown may be a setup file, so step 2
// waits until it is dropped again (read in its row) or step 1 is skipped.
export const SETUP_UNREAD_GATE = 'ตรวจ REP ได้หลังนำเข้าขั้นที่ 1 แล้ว หรือกด "ข้ามขั้นที่ 1" (โหลดแม่แบบตั้งหนี้ไม่สำเร็จ ไฟล์ที่ขึ้นว่า "ไม่รู้จัก" อาจเป็นไฟล์ตั้งหนี้: วางไฟล์นั้นอีกครั้ง)';
// Only CR files are picked for step 1: it has nothing to check (CR rows are placed on the visits of a setup file).
export const CR_ALONE = 'ไฟล์แถว CR ต้องใช้คู่กับไฟล์ตั้งหนี้';

const HISTORY_MAX = 30;
const HISTORY_FAILED = 'โหลดประวัติการนำเข้าไม่สำเร็จ';
const HISTORY_KINDS = { SETUP: 'ตั้งหนี้', REP: 'REP' };
// The PP imports (pp.imports.list, committed ones only) in the same table: their kinds, and the line when they could not be read.
const PP_HISTORY_KINDS = { visits: 'ทะเบียนบริการ', statement: 'Statement' };
export const PP_HISTORY_FAILED = 'โหลดประวัติ PP Claim ไม่สำเร็จ';
// The history card's heading, drawn while it loads and when it fails too.
const historyHead = () => html`<h2>ประวัติการนำเข้า (ทุกงาน)</h2>`;

const startedMs = (r) => { const t = Date.parse(r.started_at); return Number.isFinite(t) ? t : -Infinity; };

// A pp.imports.list row as a row of this history: reg 'PP' with its FYs, at its commit time, always done.
export function ppHistoryRow(r) {
  const fys = Array.isArray(r?.fys) ? r.fys : [];
  return { reg: 'PP', fys, kind: r?.kind, started_at: r?.at, username: r?.by, file_names: Array.isArray(r?.fileNames) ? r.fileNames.join(', ') : '',
    row_count: r?.added, state: 'done' };
}

const regCell = (r) => (r.reg === 'PP' ? `PP Claim${r.fys.length ? ` · ปีงบ ${r.fys.join(', ')}` : ''}` : Object.hasOwn(AR_REGS, r.reg) ? AR_REGS[r.reg].short : '-');
const kindCell = (r) => {
  const kinds = r.reg === 'PP' ? PP_HISTORY_KINDS : HISTORY_KINDS;
  return Object.hasOwn(kinds, r.kind) ? kinds[r.kind] : '-';
};

// The SETUP and REP imports of every OPD register ([{ reg, ...ar.imports.list row }]) and the PP imports (ppHistoryRow),
// newest first, the first 30. ppFailed: the PP imports were asked and could not be read.
export function hubHistoryHtml(list, { ppFailed = false } = {}) {
  const all = [...(list || [])].sort((a, b) => (startedMs(b) - startedMs(a)) || 0);
  // the cells and result words of the per-register history (ar/view-util.js), with the register and kind after the date
  const rows = all.slice(0, HISTORY_MAX).map((r) => html`<tr>${importHistoryCells(r, html`<td>${regCell(r)}</td><td>${kindCell(r)}</td>`)}</tr>`);
  return html`${historyHead()}${ppFailed ? html`<p class="muted">${PP_HISTORY_FAILED}</p>` : ''}${rows.length
    ? html`${all.length > HISTORY_MAX ? html`<p class="muted">แสดง ${fmtNum(HISTORY_MAX)} รายการล่าสุด</p>` : ''}
      <div class="table-wrap"><table><thead><tr><th>เมื่อ</th><th>ทะเบียน</th><th>ชนิด</th><th>ผู้นำเข้า</th><th>ไฟล์</th><th class="num">แถว</th><th>ผล</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`
    : html`<p class="muted">ยังไม่มีข้อมูล</p>`}`.toString();
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/import'); return; }
  if (!hasCap('ar.import')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'นำเข้าข้อมูล', title: 'ศูนย์นำเข้าไฟล์', desc: 'วางไฟล์ HOSxP และ STM ครั้งเดียว ระบบส่งเข้าทุกงานที่ใช้' })}
    <div class="card">
      <div id="h-files"></div>
      <p id="h-msg" class="muted" aria-live="polite"></p>
    </div>
    <div class="card" id="h-step1" hidden>
      <h2>ขั้นที่ 1 ตั้งหนี้ OPD</h2>
      <div id="s-load"></div>
      <div id="ar-unmapped"></div>
      <p id="s-msg" class="muted" aria-live="polite"></p>
      <div id="h-s1-cr" class="imp-warn" hidden>${CR_ALONE}</div>
      <p id="h-s1-wait" class="muted" hidden>${REP_HELD}</p>
      <div><button type="button" class="btn" id="h-skip" hidden>ข้ามขั้นที่ 1</button></div>
      <div id="s-step"></div>
    </div>
    <div class="card" id="h-step2" hidden>
      <h2>ขั้นที่ 2 REP / Statement</h2>
      <p id="h2-msg" class="muted" aria-live="polite"></p>
      <div id="h2-step"></div>
    </div>
    ${hasCap('pp.import') ? html`<div class="card" id="h-pp" hidden>
      <h2>PP Claim</h2>
      <p id="hp-msg" class="muted" aria-live="polite"></p>
      <div id="hp-step"></div>
    </div>` : ''}
    <div class="card" id="h-hist" aria-busy="true">${historyHead()}<p class="muted">กำลังโหลด...</p></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const step1El = $('#h-step1'), step2El = $('#h-step2'), crEl = $('#h-s1-cr'), waitEl = $('#h-s1-wait'), skipBtn = $('#h-skip'),
    histEl = $('#h-hist');

  // The pieces (the file list, step 1, step 2 and the PP step) read each other's state and refresh each other; each is mounted after the one before, so every
  // callback below works (and never throws) while a later piece does not exist yet. A refresh only redraws: it never
  // starts an operation or calls an onChange, so the pieces cannot call each other round and round.
  let files = null, setup = null, rep = null;
  // pp: the PP Claim step (import/hub-pp-step.js), only for an account with pp.import.
  let pp = null;
  // skipped: "ข้ามขั้นที่ 1" was pressed since the file list last changed.
  let skipped = false;
  // installed: the OPD registers of the MAPPING step 1 read last (undefined until it answers, null when it could not).
  // mappingRead settles once it answered or failed: a drop before that waits for it, as the templates asked follow it.
  let installed, histSeq = 0, mappingAnswered = () => {};
  const mappingRead = new Promise((resolve) => { mappingAnswered = resolve; });
  // A piece not mounted yet is skipped by the callers (?.); a piece's own fault is logged and the page goes on.
  const quiet = (fn) => { try { fn(); } catch (e) { globalThis.console?.error?.(e); } };
  const filesBusy = () => !!files && files.busy();
  const setupWorking = () => !!setup && setup.working();
  const repWorking = () => !!rep && rep.working();
  const ppWorking = () => !!pp && pp.working();
  const hasSetup = () => !!files && files.hasSetup();
  // a setup file in the list that waits for its template (step 1 does not use it until it is picked)
  const pendingSetup = () => !!files && files.setupSource.idle() > 0;
  // a file read as unknown while the setup templates could not be loaded (it may be a setup file)
  const unreadSetup = () => !!files && files.setupUnread() > 0;
  // the files picked for step 1 are CR files only
  const crAlone = () => {
    const picked = files ? files.setupSource.ready() : [];
    return picked.length > 0 && picked.every((f) => f.use.type === 'CR');
  };
  const imported = () => !!setup && setup.anyImported();
  const setupHolds = () => !!setup && setup.holds();
  const repHolds = () => !!rep && rep.holds();
  // Step 1 can run nothing while the file list, step 2 or PP works, or while step 2 holds staged imports.
  const setupBlocked = () => filesBusy() || repWorking() || repHolds() || ppWorking();

  // Shows the cards, step 1's lines and the skip button for the state of the pieces. Step 1's card shows while a setup
  // file is picked or waits for its pick, and stays while it has imported, so its result is still seen once its files
  // leave the list; its wait line shows only while it has files to use. Step 2's card shows while an STM file is picked
  // or waits for its pick (its check names the files left out). The skip runs step 1's cancel, which does nothing while
  // step 1 is blocked or working, so it is off then.
  function refreshPage() {
    try {
      const setupFiles = hasSetup() || pendingSetup() || unreadSetup();
      step1El.hidden = !(setupFiles || imported());
      step2El.hidden = !(files && (files.hasRep() || files.idleRep() > 0));
      crEl.hidden = !crAlone();
      waitEl.hidden = !(repHolds() && setupFiles);
      skipBtn.hidden = !setupFiles || skipped || imported();
      skipBtn.disabled = setupBlocked() || setupWorking();
      if (pp) { pp.refresh(); $('#h-pp').hidden = !pp.shown(); } // every piece's change comes through here
    } catch { /* never throws */ }
  }
  const refreshAll = () => { quiet(() => setup?.refresh()); quiet(() => rep?.refresh()); refreshPage(); };
  const gate = () => {
    if (setupHolds()) return STEP1_HELD;
    if (!skipped && !imported() && pendingSetup()) return SETUP_PICK_GATE;
    if (!skipped && !imported() && unreadSetup()) return SETUP_UNREAD_GATE;
    return !hasSetup() || imported() || skipped ? '' : STEP2_GATE;
  };

  // The SETUP and REP history of the registers installed, one register at a time; it feeds the file list's warnings too.
  // Then, for an account with pp.import, the PP imports, shown with them (not in the file list's warnings, which name a
  // register). Never rejects; an older load that comes back after a newer one started is dropped.
  const failedHtml = () => html`${historyHead()}${raw(note(HISTORY_FAILED))}`.toString();
  async function loadHistory() {
    const seq = ++histSeq;
    let out, list = null;
    try {
      histEl.setAttribute('aria-busy', 'true');
      const regs = installed;
      if (!Array.isArray(regs)) out = failedHtml();
      else {
        const got = [];
        let answered = 0;
        for (const reg of regs) {
          try {
            const r = await api('ar.imports.list', { reg });
            answered++;
            for (const x of (r && r.imports) || []) if (Object.hasOwn(HISTORY_KINDS, x.kind)) got.push({ ...x, reg });
          } catch { /* a register that cannot answer is left out */ }
        }
        if (regs.length && !answered) out = failedHtml();
        else {
          let ppRows = [], ppFailed = false;
          if (hasCap('pp.import')) {
            try { ppRows = ((await api('pp.imports.list', { limit: HISTORY_MAX }))?.rows || []).map(ppHistoryRow); } catch { ppFailed = true; }
          }
          out = hubHistoryHtml([...got, ...ppRows], { ppFailed });
          list = got;
        }
      }
    } catch { out = failedHtml(); list = null; }
    if (seq !== histSeq) return; // a newer load is on its way
    try {
      histEl.innerHTML = out;
      histEl.removeAttribute('aria-busy');
    } catch { /* never rejects */ }
    if (list) quiet(() => files?.setHistory(list));
  }

  files = mountHubFiles($('#h-files'), {
    api, msgEl: $('#h-msg'), maxBytes: HUB_MAX_FILE_BYTES,
    // only the registers installed have templates to ask (null: MAPPING could not be read, so every one is asked)
    regs: async () => { await mappingRead; return installed; },
    onChange: refreshAll,
    // New files or a template: what both steps staged is cancelled and their plans dropped; a skip no longer holds.
    beforeChange: async (kind) => {
      try { await setup.reset(kind); } catch { /* never rejects */ }
      try { await rep.reset(); } catch { /* never rejects */ }
      try { if (pp) await pp.reset(); } catch { /* never rejects */ }
      skipped = false;
    },
  });
  // Step 1 reads the list's setup files; it is busy while step 2 works or holds staged imports too, and its lock
  // refreshes step 2 and the page.
  const source = {
    ready: () => files.setupSource.ready(),
    idle: () => files.setupSource.idle(),
    // the PP step keeps the PP data of the HOSxP files step 1 takes out of the list
    clear: () => { quiet(() => { if (pp) pp.keep(); }); files.setupSource.clear(); },
    busy: setupBlocked,
    lock: (on) => { quiet(() => files?.setupSource.lock(on)); quiet(() => rep?.refresh()); refreshPage(); },
  };
  setup = mountOpdSetupStep($('#s-step'), {
    api, source, msgEl: $('#s-msg'), loadEl: $('#s-load'), unmappedEl: $('#ar-unmapped'),
    // the history waits on MAPPING: null (it could not be read) says so in the history card
    onLoaded: (regs) => { installed = regs; mappingAnswered(); loadHistory(); },
    onCommitted: (regs) => { installed = regs; loadHistory(); },
    onChange: () => { quiet(() => rep?.refresh()); refreshPage(); },
  });
  rep = mountRepStep($('#h2-step'), {
    api, msgEl: $('#h2-msg'), getFiles: () => files.repFiles(), idleFiles: () => files.idleRep(), gate,
    pageBusy: () => filesBusy() || setupWorking() || setupHolds() || ppWorking(),
    lock: (on) => { quiet(() => files?.lock(on)); quiet(() => setup?.refresh()); refreshPage(); },
    onChange: () => { quiet(() => setup?.refresh()); refreshPage(); },
    // the registers last known; before MAPPING answers, its own load is still to come
    onCommitted: () => { if (installed !== undefined) loadHistory(); },
  });
  // PP: apart from the AR steps (it waits for neither), but one operation at a time: it is busy while another piece works,
  // and its lock locks the file list. Its syncs let go of the lock (working() is false then), so the page goes on.
  if (hasCap('pp.import')) {
    pp = mountPpStep($('#hp-step'), {
      api, msgEl: $('#hp-msg'), getFiles: () => files.ppFiles(),
      pageBusy: () => filesBusy() || setupWorking() || repWorking(),
      lock: (on) => { quiet(() => files?.lock(on)); quiet(() => setup?.refresh()); quiet(() => rep?.refresh()); refreshPage(); },
      onChange: refreshAll,
      // as step 2's: the registers last known; before MAPPING answers, its own load is still to come
      onCommitted: () => { if (installed !== undefined) loadHistory(); },
    });
  }

  // "ข้ามขั้นที่ 1": step 1's stages are cancelled (its cancel), step 2 opens, and the focus goes to its check.
  skipBtn.addEventListener('click', async () => {
    if (setupBlocked() || setupWorking()) return;
    try { await setup.cancelAll(); } catch { /* cancelAll never rejects */ }
    skipped = true;
    refreshAll();
    const next = $('#h2-check');
    if (next && !step2El.hidden && !next.disabled) next.focus();
  });
  refreshPage();
}
