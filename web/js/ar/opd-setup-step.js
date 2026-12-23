// The check and the import of the all-registers OPD setup (spec 2026-12-21 sections 6.3–6.6), shared by every page that
// imports it (spec 2026-12-23 section 6.4): the setup files a source holds are split into the five OPD registers by each
// register's MAPPING, then staged, checked and committed register by register. CR rows go to OPD_UC only.
import { html, raw } from '../html.js';
import { ApiError } from '../api.js';
import { fmtNum, fmtBaht } from '../format.js';
import { toast } from '../ui/toast.js';
import { AR_REGS, OPD_REGS } from './registers.js';
import { NO_ROWS_MSG } from './view-util.js';
import { skippedRightsHtml, opdSetupWarnings, crUnplacedHtml } from './opd-forms.js';
import { rightOwnership, splitOpdSetup } from './opd-split.js';
import {
  planEntries, stageEntries, commitEntries, cancelEntries, setInclude, retryRegs, heldRegs, missingEntries, countsAfterCommit, anyImported,
} from './opd-all-run.js';
import { packSetupFiles } from './setup-files.js';
import { previewHtml } from '../views/ar-opd-setup.js';

// Status words of an entry (opd-all-run.js); failed and commit-failed entries show their error instead.
export const STATE_TEXT = {
  'not-installed': 'ยังไม่ได้ติดตั้ง', 'no-mapping': 'ยังไม่มี MAPPING', 'no-rows': 'ไม่มีแถว', empty: 'ยังไม่มีข้อมูล (ยังไม่ได้ย้ายทะเบียนเดิม)',
  pending: 'รอตรวจ', ready: 'พร้อมนำเข้า', done: 'นำเข้าแล้ว',
};
// An empty register whose ar.meta failed: its count is unknown, so it is treated as empty (spec 6.5) and says so.
const COUNT_UNKNOWN = 'อ่านจำนวนรายในทะเบียนไม่สำเร็จ จึงถือเป็นทะเบียนว่าง';
// MAPPING could not be read when the page opened (the page cannot check files), or at a check (it can be tried again).
const MAPPINGS_FAILED = 'โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณารีเฟรชหน้า';
const MAPPINGS_CHECK_FAILED = 'โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณากดตรวจสอบไฟล์อีกครั้ง';
// An API error carries the backend's words for the clerk; any other throw (an answer the page cannot read, a bug) would
// show English, so it reads as the fallback.
const msgOf = (e, fallback) => (e instanceof ApiError && e.message) || fallback;
const short = (reg) => AR_REGS[reg].short;
const isReady = (e) => e.state === 'ready';
const isFailed = (e) => e.state === 'failed' || e.state === 'commit-failed';
const grossOf = (pv) => (pv.byAccount || []).reduce((t, a) => t + (Number(a.gross) || 0), 0);

function stateHtml(e) {
  if (isFailed(e)) return html`<span class="imp-warn">${e.error}</span>`;
  if (e.state === 'empty' && e.countUnknown) return COUNT_UNKNOWN;
  return Object.hasOwn(STATE_TEXT, e.state) ? STATE_TEXT[e.state] : '';
}

// A register with no cases yet is imported only when ticked (its one-time migration needs it empty). Once its import
// is done the box stays, ticked and disabled. Every row's box reads the same, so its accessible name adds the register
// after that visible text (which it starts with, for voice control: WCAG 2.5.3).
const includeHtml = (e) => html`<label class="ar-check"><input type="checkbox" aria-label="รวมทะเบียนนี้ด้วย: ${short(e.reg)}" class="ar-inc" data-reg="${e.reg}" ${e.include ? raw('checked') : ''}${e.state === 'done' ? raw(' disabled') : ''}> รวมทะเบียนนี้ด้วย</label>
  <div class="imp-warn">หลังนำเข้า จะย้ายทะเบียนเดิมเข้าทะเบียนนี้ไม่ได้อีก</div>`;

// One row per register: the visits are the rows split for it until its preview counts them; the other figures wait
// for the preview.
export function regSummaryHtml(entries) {
  const body = (entries || []).map((e) => {
    const pv = e.preview, c = (pv && pv.counts) || {};
    const fig = (v) => (pv ? fmtNum(v) : '-');
    return html`<tr><td>${short(e.reg)}</td><td class="num">${fmtNum(pv ? pv.total : e.rows.length)}</td><td class="num">${fig(c.new)}</td>
      <td class="num">${fig(c.same)}</td><td class="num">${fig(c.conflict)}</td><td class="num">${pv ? fmtBaht(grossOf(pv)) : '-'}</td>
      <td>${stateHtml(e)}${e.empty && e.rows.length ? includeHtml(e) : ''}</td></tr>`;
  });
  return html`<div class="table-wrap"><table><thead><tr><th>ทะเบียน</th><th class="num">ครั้ง</th><th class="num">ใหม่</th>
    <th class="num">ซ้ำยอดเท่าเดิม (ข้าม)</th><th class="num">ขัดแย้ง</th><th class="num">ยอดตั้งหนี้ (รายการใหม่)</th><th>สถานะ</th></tr></thead>
    <tbody>${body}</tbody></table></div>`.toString();
}

// The preview of every ready register under its own heading, its conflict boxes named by register. A register opens
// when it has conflicts, unless `opened` ({ [reg]: open }) holds the way the user left it.
export function regDetailsHtml(entries, opened = {}) {
  return (entries || []).filter((e) => isReady(e) && e.preview).map((e) => {
    const open = Object.hasOwn(opened, e.reg) ? opened[e.reg] : Boolean(e.preview.conflictTotal);
    return html`<details data-reg="${e.reg}"${open ? raw(' open') : ''}><summary>${short(e.reg)}</summary>${
      raw(previewHtml(e.preview, e.selected, { idPrefix: `s-${e.reg}-`, heading: false }))}</details>`;
  }).join('');
}

// Registers with rows that this commit leaves out are named on the button.
export function commitLabel(entries) {
  const n = entries.filter(isReady).length;
  const skip = entries.filter((e) => e.rows.length && !isReady(e) && e.state !== 'done').map((e) => short(e.reg));
  return `นำเข้า ${fmtNum(n)} ทะเบียน${skip.length ? ` (ข้าม ${skip.join(', ')})` : ''}`;
}

export function resultHtml(entries) {
  const miss = missingEntries(entries).map((e) => short(e.reg));
  const rows = entries.filter((e) => e.state === 'done' || e.state === 'commit-failed').map((e) => {
    if (e.state === 'commit-failed') return html`<tr><td>${short(e.reg)}</td><td colspan="5"><span class="imp-warn">${e.error}</span></td></tr>`;
    const r = e.result || {};
    return html`<tr><td>${short(e.reg)}</td><td class="num">${fmtNum(r.created)}</td><td class="num">${fmtNum(r.crCreated)}</td>
      <td class="num">${fmtNum(r.same)}</td><td class="num">${fmtNum(r.conflicts)}</td><td class="num">${fmtNum(r.applied)}</td></tr>`;
  });
  const full = entries.filter((e) => e.state === 'done' && e.result && e.result.capacityWarn)
    .map((e) => html`<div class="imp-warn">พื้นที่เก็บข้อมูลของทะเบียน ${short(e.reg)} ใกล้เต็ม</div>`);
  return html`<h2>สรุปผลการนำเข้า</h2>${miss.length ? html`<div class="imp-warn" role="alert">นำเข้าไม่ครบ: ${miss.join(', ')}</div>` : ''}
    <div class="table-wrap"><table><thead><tr><th>ทะเบียน</th><th class="num">สร้างใหม่</th><th class="num">แถว CR ใหม่</th><th class="num">ซ้ำ (ข้าม)</th>
    <th class="num">ขัดแย้ง</th><th class="num">ปรับตามไฟล์ใหม่</th></tr></thead><tbody>${rows}</tbody></table></div>${full}`.toString();
}

// splitOpdSetup's noOwner [{ right, n }]: rights no OPD register has. No owners: the box names no single register.
export function noOwnerHtml(list) {
  return skippedRightsHtml(list, null, {
    title: 'สิทธิไม่อยู่ในทะเบียน OPD ใดเลย (ไม่นำเข้า)',
    hint: 'ครั้งบริการของสิทธิเหล่านี้จะไม่ถูกตั้งหนี้ในทะเบียนใด ถ้าเป็นสิทธิที่ต้องตั้งหนี้ ให้เพิ่มเข้า MAPPING ของทะเบียนที่ถูกต้องที่หน้าตั้งค่าลูกหนี้ แล้วตรวจไฟล์ใหม่',
  });
}

// R1 spec 6.2 on this page: { [reg]: ar.meta answer | null (failed) } -> one warning naming each register whose cases
// have a right missing from its MAPPING (counts only), in OPD_REGS order; '' when there is none.
export function unmappedRegsHtml(metas) {
  const m = metas || {};
  const regs = OPD_REGS.filter((reg) => Object.hasOwn(m, reg) && Number(m[reg]?.counts?.unmapped) > 0);
  if (!regs.length) return '';
  return html`<div class="imp-warn" role="status">${regs.map((reg) => html`<div>ทะเบียน ${short(reg)}: มี ${fmtNum(Number(m[reg].counts.unmapped))} รายที่สิทธิยังไม่จับคู่ ยอดอยู่ในกลุ่ม "ยังไม่จับคู่สิทธิ"</div>`)}<div>ผู้ดูแลระบบจับคู่สิทธิได้ที่หน้าตั้งค่าลูกหนี้</div></div>`.toString();
}

// splitOpdSetup's multiOwner [{ right, regs, n }]: rights in the MAPPING of several registers, imported into none.
export function multiOwnerHtml(list) {
  const l = list || [];
  if (!l.length) return '';
  return html`<div class="imp-warn" role="status"><strong>สิทธิอยู่หลายทะเบียน (ไม่นำเข้า)</strong>
    <ul>${l.map((x) => html`<li>${x.right || '(ไม่ระบุสิทธิ)'} · ${fmtNum(x.n)} ครั้ง · อยู่ใน ${x.regs.map(short).join(', ')}</li>`)}</ul></div>`.toString();
}

export const multiRightVisitsHtml = (n) => (Number(n) > 0
  ? html`<div class="imp-warn">ครั้งบริการ ${fmtNum(n)} ครั้งมีหลายสิทธิในไฟล์ จึงถูกตั้งหนี้มากกว่าหนึ่งทะเบียน</div>`.toString() : '');

// CR rows are placed in OPD_UC only: with CR files and no OPD_UC import this round, they were not used.
export function crUnusedHtml(hasCr, entries) {
  if (!hasCr) return '';
  const uc = (entries || []).find((e) => e.reg === 'OPD_UC');
  if (uc && (uc.state === 'ready' || uc.state === 'done')) return '';
  return html`<div class="imp-warn" role="status">ไม่ได้ใช้ไฟล์ CR เพราะทะเบียน UC ไม่ได้นำเข้าในรอบนี้</div>`.toString();
}

// Draws the check button, the plan, the commit and the result into `box` and runs them. source: { ready(), idle(),
// busy(), lock(on), clear() } (what mountSetupFiles returns): its ready() files are split at each check; it is locked
// while the step works and cleared once every register is in. msgEl: the message line; loadEl: where the banner of
// MAPPING that could not be read goes; unmappedEl: where the unmapped-rights warning goes. onLoaded(installed | null)
// runs once, when ar.mappings answers (the OPD registers installed) or fails (null); onCommitted(installed) after a
// commit that imported at least one register (installed: the registers of the MAPPING read at that check); onChange()
// when a load or an operation of the step ends (refresh() never calls it, so pieces of a page can refresh each other).
// Returns { reset(kind), cancelAll(), refresh(), working(), anyImported(), holds() }; holds() is true while a register is
// staged and waits for its import (ready). A register whose stage failed or whose commit failed may still hold a stage on
// the backend, but it is not imported without a retry, so it does not count: a page that stages other imports of the
// same registers waits only while holds() is true (the backend keeps one pending import per register).
export function mountOpdSetupStep(box, { api, source, msgEl, loadEl, unmappedEl, onLoaded = () => {}, onCommitted = () => {}, onChange = () => {} }) {
  box.innerHTML = html`<div id="s-act" hidden><button type="button" class="btn btn-primary" id="s-check">ตรวจสอบไฟล์</button></div>
    <div id="s-combine"></div>
    <div id="s-prog" hidden><progress id="s-bar" max="100" value="0"></progress> <span id="s-prog-t" aria-live="polite"></span></div>
    <div id="s-regs"></div>
    <div id="s-commit" hidden><button type="button" class="btn btn-primary" id="s-go">นำเข้า</button> <button type="button" class="btn" id="s-cancel">ยกเลิก</button></div>
    <div id="s-sum"></div>
    <div id="s-retry" hidden><button type="button" class="btn" id="s-again">ตรวจทะเบียนที่ยังไม่สำเร็จอีกครั้ง</button></div>`.toString();
  const $ = (s) => box.querySelector(s);
  const actEl = $('#s-act'), checkBtn = $('#s-check'), combineEl = $('#s-combine'), progEl = $('#s-prog'), barEl = $('#s-bar'),
    progT = $('#s-prog-t'), regsEl = $('#s-regs'), commitEl = $('#s-commit'), goBtn = $('#s-go'), cancelBtn = $('#s-cancel'),
    sumEl = $('#s-sum'), retryEl = $('#s-retry'), retryBtn = $('#s-again');
  // data: the ar.mappings answer (null while it loads, false when it failed); installed: its OPD registers;
  // caseCounts: counts.cases of each installed register (null until every ar.meta answered; a failed one is null: empty),
  // raised after each commit for the registers it created cases in (countsAfterCommit). Each check reads all three again.
  // lastMetas: the last ar.meta answer of each register (null: never answered), for its unmapped-rights warning.
  let data = null, installed = [], caseCounts = null, lastMetas = {};
  // The last check: one entry per OPD register (opd-all-run.js), whether it had CR files, and the file names it sent.
  let entries = [], hasCr = false, fileNames = [];
  // { [reg]: open } of each register's <details>: as last drawn, and as the user left it (kept until a new plan: a
  // check, new files or a template, or cancel).
  let drawnOpen = {}, userOpen = {};
  const newPlan = () => { drawnOpen = {}; userOpen = {}; };
  // stepBusy: checking, staging, importing or cancelling here (working()); the source has its own busy() (the file list:
  // reading files, saving templates). staging: entries are being staged, so a pending OPD_UC is not yet a reason to warn
  // about the CR files. imported: a commit imported a register since the last reset() (anyImported()). told: onLoaded ran.
  let stepBusy = false, staging = false, imported = false, told = false;
  const busy = () => source.busy() || stepBusy;
  const setBusy = (on) => { stepBusy = on; source.lock(on); refresh(); };
  const tellLoaded = (regs) => { if (!told) { told = true; onLoaded(regs); } };

  const refresh = () => {
    const anyReady = entries.some(isReady);
    actEl.hidden = !source.ready().some((f) => f.use.type === 'SETUP') || anyReady;
    checkBtn.disabled = busy() || data === false;
    commitEl.hidden = !anyReady;
    goBtn.disabled = busy(); cancelBtn.disabled = busy();
    goBtn.textContent = commitLabel(entries);
    retryEl.hidden = !entries.some(isFailed);
    retryBtn.disabled = busy();
  };
  // previewHtml draws a register's "apply every conflict" box unticked: the boxes follow the entry.
  const syncAll = (e) => {
    const allEl = regsEl.querySelector(`#s-${e.reg}-all`);
    if (allEl) allEl.checked = e.all;
    regsEl.querySelectorAll(`#s-${e.reg}-conf .cf-sel`).forEach((cb) => { cb.checked = e.all || e.selected.has(Number(cb.dataset.i)); cb.disabled = e.all; });
  };
  // The control with the focus in the table, to find it again once the table is drawn anew: by its id, else as a
  // register's include box, a conflict box (its row's data-i under its register's #s-<reg>-conf) or a <details> summary.
  // null when the focus is anywhere else: a redraw then leaves it alone.
  const focusedSpot = () => {
    const a = document.activeElement;
    if (!a || a === regsEl || !regsEl.contains(a)) return null;
    if (a.id) return { id: a.id };
    if (a.classList.contains('ar-inc')) return { sel: `.ar-inc[data-reg="${a.dataset.reg}"]` };
    if (a.classList.contains('cf-sel')) {
      const host = a.parentElement && a.parentElement.closest('[id]');
      return host && host !== regsEl && regsEl.contains(host) ? { within: host.id, i: a.dataset.i } : null;
    }
    const d = a.localName === 'summary' ? a.parentElement : null;
    return d && d.dataset.reg ? { sel: `details[data-reg="${d.dataset.reg}"] > summary` } : null;
  };
  // a conflict box is matched by its data-i value, not put into a selector
  const confBox = (within, i) => [...(document.getElementById(within)?.querySelectorAll('.cf-sel') || [])].find((cb) => cb.dataset.i === i);
  const refocus = (spot) => {
    const el = spot.id ? document.getElementById(spot.id) : spot.within ? confBox(spot.within, spot.i) : regsEl.querySelector(spot.sel);
    if (el && regsEl.contains(el)) el.focus();
  };
  const render = () => {
    // the <details> the user opened or closed since the last draw keep that way
    regsEl.querySelectorAll('details[data-reg]').forEach((d) => {
      const reg = d.dataset.reg;
      if (Object.hasOwn(drawnOpen, reg) && d.open !== drawnOpen[reg]) userOpen[reg] = d.open;
    });
    const spot = focusedSpot();
    regsEl.innerHTML = entries.length ? html`<h2>ตรวจก่อนนำเข้า</h2>${raw(regSummaryHtml(entries))}${raw(regDetailsHtml(entries, userOpen))}${
      raw(staging ? '' : crUnusedHtml(hasCr, entries))}`.toString() : '';
    drawnOpen = {};
    regsEl.querySelectorAll('details[data-reg]').forEach((d) => { drawnOpen[d.dataset.reg] = d.open; });
    entries.filter((e) => isReady(e) && e.all).forEach(syncAll);
    if (spot) refocus(spot);
    refresh();
  };

  // New files or a new template (the source's beforeChange): every staged register is cancelled and the plan dropped.
  // It should never reject (mountSetupFiles would then change nothing and say so), and the step stays busy while the
  // cancels run.
  async function reset(kind) {
    try {
      setBusy(true);
      await cancelEntries(api, entries);
      entries = []; hasCr = false; fileNames = []; combineEl.innerHTML = ''; newPlan(); imported = false;
      if (kind === 'files') sumEl.innerHTML = '';
    } catch { /* the backend clears stale stages itself */ }
    try { stepBusy = false; source.lock(false); render(); } catch { /* never reject */ }
  }

  // One operation at a time: busy (the source locked) until it ends, then the step is drawn again and onChange runs.
  async function run(op) {
    if (busy()) return;
    setBusy(true);
    try { await op(); } catch (e) { msgEl.textContent = msgOf(e, 'ทำรายการไม่สำเร็จ'); }
    staging = false; progEl.hidden = true;
    stepBusy = false; source.lock(false); render();
    onChange();
  }

  const onProgress = ({ reg, n, of, sent, total }) => {
    barEl.value = total ? Math.round((sent / total) * 100) : 0;
    progT.textContent = `ทะเบียน ${short(reg)} (${n}/${of}) · ${fmtNum(sent)} / ${fmtNum(total)} แถว`;
  };
  // The commits run one register after another: the same line names the register being imported, the bar the
  // registers already done.
  const onCommitProgress = ({ reg, n, of }) => {
    barEl.value = of ? Math.round(((n - 1) / of) * 100) : 0;
    progT.textContent = `กำลังนำเข้า ทะเบียน ${short(reg)} (${n}/${of})`;
  };
  const hideProgress = () => { progEl.hidden = true; barEl.value = 0; progT.textContent = ''; };
  // Stages the pending entries (or only those of `regs`) from the rows split at the last check.
  async function stage(regs = null) {
    staging = true; render();
    barEl.value = 0; progT.textContent = ''; progEl.hidden = false;
    await stageEntries(api, entries, { fileNames, regs, onProgress });
  }

  // ar.meta of each register, asked together: { [reg]: answer | null (failed) }.
  async function readMetas(regs) {
    const answers = await Promise.all(regs.map((reg) => api('ar.meta', { reg }).then((m) => m || null, () => null)));
    return Object.fromEntries(regs.map((reg, i) => [reg, answers[i]]));
  }
  const casesOf = (meta) => meta?.counts?.cases ?? null;

  // MAPPING could not be read when the page opened: a banner asks for a refresh and the check stays off. The page's
  // history waits on MAPPING: onLoaded(null) tells it, unless onLoaded already ran.
  const mappingsFailed = () => {
    data = false;
    loadEl.innerHTML = html`<div class="imp-warn" role="alert">${MAPPINGS_FAILED}</div>`.toString();
    tellLoaded(null);
    refresh();
  };

  // Never rejects: a throw that is not an API error reads as MAPPING that could not be read.
  async function load() {
    try {
      try { data = (await api('ar.mappings')) || {}; } catch { mappingsFailed(); return; }
      installed = rightOwnership(data).regs;
      tellLoaded(installed);
      const metas = await readMetas(installed);
      caseCounts = Object.fromEntries(installed.map((reg) => [reg, casesOf(metas[reg])]));
      lastMetas = metas;
      unmappedEl.innerHTML = unmappedRegsHtml(metas);
    } catch { mappingsFailed(); } finally { onChange(); }
  }

  // MAPPING and the case counts of now, read again before every split: an admin may have changed MAPPING since the
  // page opened. false (nothing changed) when ar.mappings fails; the line then says to check again.
  async function reloadMappings() {
    msgEl.textContent = 'กำลังโหลด MAPPING ของทะเบียน OPD';
    let fresh;
    try { fresh = (await api('ar.mappings')) || {}; } catch { msgEl.textContent = MAPPINGS_CHECK_FAILED; return false; }
    const regs = rightOwnership(fresh).regs;
    const metas = await readMetas(regs);
    // a register that cannot answer now keeps its last answer for its warning, as it keeps its count
    const known = Object.fromEntries(regs.map((reg) => [reg, metas[reg] ?? lastMetas[reg] ?? null]));
    const warning = unmappedRegsHtml(known);
    data = fresh; installed = regs; lastMetas = known;
    // a count that cannot be read now keeps the last one known (read when the page opened, or raised by a commit)
    caseCounts = Object.fromEntries(regs.map((reg) => [reg, casesOf(metas[reg]) ?? caseCounts[reg] ?? null]));
    unmappedEl.innerHTML = warning;
    return true;
  }

  async function check() {
    if (entries.some(isReady)) return; // the button is hidden then
    if (data === false) { msgEl.textContent = MAPPINGS_FAILED; return; }
    if (data === null || caseCounts === null) { msgEl.textContent = 'กำลังโหลด MAPPING ของทะเบียน OPD กรุณารอสักครู่'; return; }
    if (!(await reloadMappings())) return;
    // No entry is ready here, but a failed or commit-failed one may still hold its stage: the new plan drops its importId,
    // and a register the new plan does not stage again (unticked, or no rows now) would keep its guard on the backend.
    await cancelEntries(api, entries);
    const used = source.ready();
    const packs = packSetupFiles(used);
    const split = splitOpdSetup(packs, data);
    const idle = source.idle();
    combineEl.innerHTML = noOwnerHtml(split.noOwner)
      + multiOwnerHtml(split.multiOwner)
      + html`${idle ? html`<div class="imp-warn">ไม่ได้ใช้ ${fmtNum(idle)} ไฟล์ (ยังไม่ได้เลือกแม่แบบหรือจับคอลัมน์)</div>` : ''}
        ${opdSetupWarnings(split.stats, split.winners).map((w) => html`<div class="imp-warn">${w}</div>`)}`
      + multiRightVisitsHtml(split.multiRightVisits)
      + crUnplacedHtml(split.stats, split.crAmbiguousRows, split.crNotFoundRows, { notFoundWhy: 'ไม่มีในไฟล์ตั้งหนี้ที่เลือก หรือไม่ใช่ครั้งบริการของทะเบียน UC' });
    sumEl.innerHTML = '';
    hasCr = packs.crFiles.length > 0;
    fileNames = used.map((f) => f.name);
    entries = planEntries(split, data, caseCounts); newPlan();
    if (!entries.some((e) => e.rows.length)) { entries = []; msgEl.textContent = NO_ROWS_MSG; return; }
    msgEl.textContent = '';
    await stage();
  }

  async function commit() {
    const sent = entries.filter(isReady);
    if (!sent.length) return;
    msgEl.textContent = '';
    barEl.value = 0; progT.textContent = ''; progEl.hidden = false;
    try { await commitEntries(api, entries, { onProgress: onCommitProgress }); } finally { hideProgress(); }
    // the registers imported now are no longer empty: a later check in this page plans them without a tick
    caseCounts = countsAfterCommit(caseCounts, entries);
    if (sent.some((e) => e.state === 'done')) imported = true;
    sumEl.innerHTML = resultHtml(entries);
    if (missingEntries(entries).length) {
      if (sent.some((e) => e.state === 'done')) onCommitted(installed); // the files stay for the registers still to import
      return;
    }
    toast('นำเข้าแล้ว', 'success');
    source.clear(); // does not redraw the page: run() does
    entries = []; hasCr = false; fileNames = []; combineEl.innerHTML = '';
    onCommitted(installed);
  }

  // Ticking an empty register stages it; unticking cancels its stage (ready, failed after its begin, or commit-failed)
  // while the entry still holds that stage's importId, and only then marks it empty, which drops the importId.
  async function toggleInclude(reg, on) {
    const e = entries.find((x) => x.reg === reg);
    if (!e || !e.empty || e.state === 'done') return; // run() draws the box again from the entry
    if (on) { setInclude(e, true); await stage([reg]); return; }
    await cancelEntries(api, entries, [reg]);
    setInclude(e, false);
  }

  // Cancel drops the plan as the per-register page does: the table, warnings and progress go, the files stay, and run()
  // draws the step again with "ตรวจสอบไฟล์" back. A round that already imported some registers (a retry after a
  // partial import) keeps its result, so the clerk still sees what went in and what did not.
  const cancelAll = () => run(async () => {
    await cancelEntries(api, entries);
    const keep = anyImported(entries);
    entries = []; hasCr = false; fileNames = []; newPlan();
    combineEl.innerHTML = ''; regsEl.innerHTML = ''; hideProgress();
    if (!keep) sumEl.innerHTML = '';
    toast('ยกเลิกแล้ว');
  });

  checkBtn.addEventListener('click', () => run(check));
  goBtn.addEventListener('click', () => run(commit));
  cancelBtn.addEventListener('click', cancelAll);
  retryBtn.addEventListener('click', () => run(async () => { await cancelEntries(api, entries, heldRegs(entries)); const regs = retryRegs(entries); if (regs.length) await stage(regs); }));
  regsEl.addEventListener('change', (ev) => {
    const t = ev.target;
    if (busy()) { if (t.type === 'checkbox') t.checked = !t.checked; return; } // nothing changes while the page is busy
    if (t.classList.contains('ar-inc')) { const reg = t.dataset.reg, on = t.checked; run(() => toggleInclude(reg, on)); return; }
    const e = entries.find((x) => isReady(x) && (t.id === `s-${x.reg}-all` || t.closest(`#s-${x.reg}-conf`)));
    if (!e) return;
    if (t.id === `s-${e.reg}-all`) { e.all = t.checked; syncAll(e); } else if (t.classList.contains('cf-sel')) {
      const i = Number(t.dataset.i);
      if (t.checked) e.selected.add(i); else e.selected.delete(i);
    }
    refresh();
  });
  refresh();
  load();

  return {
    reset,
    cancelAll,
    refresh,
    working: () => stepBusy,
    anyImported: () => imported,
    holds: () => entries.some(isReady),
  };
}
