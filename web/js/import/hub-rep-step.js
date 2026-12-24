// Import hub, step 2 (DOM): the REP rows of every STM file in the list, checked and imported in one go, one REP import
// per register and payer (spec 2026-12-23 section 6.5). hub-rep.js combines the rows of every sheet of every file;
// hub-rep-run.js stages, commits, cancels and retries them. Rows are named by file, sheet and row only: no HN, VN or
// name is drawn.
import { html, raw } from '../html.js';
import { fmtNum, fmtBaht } from '../format.js';
import { hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';
import { AR_REGS } from '../ar/registers.js';
import { NO_ROWS_MSG } from '../ar/view-util.js';
import { normText } from '../ar/util.js';
import { repPreviewHtml } from '../ar/rep-preview.js';
import { combineRepFiles, refsAt, refsText, HUB_NOT_FOUND_HEADER, hubNotFoundRows } from './hub-rep.js';
import {
  planRepEntries, stageRepEntries, commitRepEntries, cancelRepEntries, heldRepIds, retryRepIds, REP_STATE_TEXT, msgOf, failedState,
} from './hub-rep-run.js';

// msgOf (hub-rep-run.js): an API error carries the backend's words for the clerk; any other throw (an answer the page
// cannot read, a bug) would show English, so it reads as the fallback.
const short = (reg) => AR_REGS[reg].short;
// An entry (register and payer) as the details, the result and the messages name it: the payer apart from the
// register, since a payer often reads as its register does ("OPD UC · ผู้จ่าย UC").
const entryLabel = (e) => `${short(e.reg)} · ผู้จ่าย ${e.payer}`;
const isReady = (e) => e.state === 'ready';
const isDone = (e) => e.state === 'done';
const isFailed = failedState;
// The export button of the entry at index i of the plan is EXPORT_PREFIX + i.
const EXPORT_PREFIX = 'h2-export-';
// A page callback that throws must not stop the step: it goes on as if the callback had returned.
const quiet = (fn) => { try { fn(); } catch { /* the page's own fault; the step stays usable */ } };
// The files a check read, in order: each one's name, option and typed period (normalised as combineRepFiles reads it).
// A period typed after the check changes it (typing only calls onChange, it does not reset the step).
const filesSignature = (files) => JSON.stringify((files || []).map((f) => [f.name, f.option?.id ?? null, normText(f.ref)]));
export const STALE_PLAN_MSG = 'งวดหรือไฟล์เปลี่ยนหลังตรวจ กรุณากด "ตรวจ REP" อีกครั้ง';

function stateHtml(e) {
  if (isFailed(e)) return html`<span class="imp-warn">${e.error}</span>`;
  return Object.hasOwn(REP_STATE_TEXT, e.state) ? REP_STATE_TEXT[e.state] : '';
}

// One row per register and payer: the rows to send, then the preview's figures once it is staged.
export function repEntriesHtml(entries) {
  const body = (entries || []).map((e) => {
    const pv = e.preview;
    const fig = (v) => (pv ? fmtNum(v) : '-');
    return html`<tr><td>${short(e.reg)}</td><td>${e.payer}</td><td class="num">${fmtNum(e.rows.length)}</td>
      <td class="num">${fig(pv?.matched?.n)}</td><td class="num">${fig(pv?.notFoundTotal)}</td><td class="num">${fig(pv?.ambiguous?.n)}</td>
      <td class="num">${fig(pv?.dup?.n)}</td><td class="num">${fmtNum(e.dupInRound.n)}</td><td class="num">${pv ? fmtBaht(pv.matched?.comp) : '-'}</td>
      <td>${stateHtml(e)}</td></tr>`;
  });
  return html`<h2>ตรวจก่อนนำเข้า REP</h2><div class="table-wrap"><table><thead><tr><th>ทะเบียน</th><th>ผู้จ่าย</th><th class="num">แถว</th>
    <th class="num">จับคู่ได้</th><th class="num">ไม่พบ</th><th class="num">กำกวม</th><th class="num">ซ้ำ</th><th class="num">ซ้ำในรอบนี้</th>
    <th class="num">ยอดชดเชย (จับคู่ได้)</th><th>สถานะ</th></tr></thead><tbody>${body}</tbody></table></div>`.toString();
}

// What an entry's check says beyond the table, under its own <details>: the REP preview with its export button, the
// ambiguous rows (backend positions, 1-based into the rows sent) and the rows this round did not send. No <details>
// for an entry with neither a preview nor a repeat.
function entryDetailsHtml(e, i, open) {
  const pv = e.preview, amb = pv?.ambiguous, rep = e.dupInRound;
  if (!pv && !rep.n) return '';
  const ambRefs = amb?.n > 0 ? refsAt(amb.rows, e.sent?.refs) : [];
  return html`<details data-id="${e.id}"${open ? raw(' open') : ''}><summary>${entryLabel(e)}</summary>${
    pv ? raw(repPreviewHtml(pv, { exportId: EXPORT_PREFIX + i, heading: false })) : ''}${
    amb?.n > 0 ? html`<div class="imp-warn">${`กำกวม ${fmtNum(amb.n)} แถว ไม่ลงผล: ${refsText(ambRefs)}`}${
      amb.n > ambRefs.length ? ` (แสดง ${fmtNum(ambRefs.length)} แถวแรก)` : ''}</div>` : ''}${
    rep.n ? html`<div class="imp-warn">${`ซ้ำในรอบนี้ ${fmtNum(rep.n)} แถว (ไม่ส่ง): ${refsText(rep.refs)}`}</div>` : ''}</details>`.toString();
}

// The payers whose every row repeats an earlier sheet (combineRepFiles' repeatsOnly): nothing of theirs is sent, so they
// have no row in the table, but their repeats are named as every other repeat is.
function repeatsOnlyHtml(list) {
  return (list || []).map((g) => html`<div class="imp-warn">${
    `ซ้ำในรอบนี้ ${fmtNum(g.dupInRound.n)} แถว (ไม่ส่ง) ของ ${entryLabel(g)}: ${refsText(g.dupInRound.refs)}`}</div>`).join('');
}

// After a commit, a register's next payer is staged and waits: the line says what to do, as a step on, not a failure.
const nextPayerText = (list) => `ผู้จ่ายถัดไปของทะเบียนเดียวกันพร้อมนำเข้าแล้ว: ${list.map(entryLabel).join(', ')} กด "นำเข้า REP" อีกครั้ง (ทะเบียนหนึ่งนำเข้าได้ทีละผู้จ่าย)`;

// A reset or a cancel after an import drops the stage of a register's next payer (or a payer still waiting): the result
// drawn at the commit does not name it, so this line does. The way on is a new check, which plans it again.
const leftText = (list) => `ยังไม่ได้นำเข้า: ${list.map(entryLabel).join(', ')} (ยกเลิกแล้ว) กด "ตรวจ REP" อีกครั้งเพื่อนำเข้า`;
const leftHtml = (list) => html`<div id="h2-left" class="imp-warn" role="status">${leftText(list)}</div>`.toString();

// The result of each entry imported, and the registers whose stage or commit failed (not imported without a retry; the
// payers waiting behind such an entry go with it). A register's next payer staged and waiting for the next click is
// not a failure: the message line asks for that click.
export function repResultHtml(entries) {
  const list = entries || [];
  const done = list.filter(isDone);
  const miss = [...new Set(list.filter(isFailed).map((e) => short(e.reg)))];
  const lines = done.map((e) => {
    const r = e.result || {};
    return html`<li>${`${entryLabel(e)}: บันทึกผล ${fmtNum(r.results)} รายการ · ปรับยอดทะเบียน ${fmtNum(r.cases)} รายการ · ไม่พบใน IRIS ${fmtNum(r.notFound)} · กำกวม (ไม่ลง) ${fmtNum(r.ambiguous)} · ซ้ำ (ข้าม) ${fmtNum(r.dup)}`}</li>`;
  });
  const full = [...new Set(done.filter((e) => e.result?.capacityWarn).map((e) => short(e.reg)))]
    .map((s) => html`<div class="imp-warn">พื้นที่เก็บข้อมูลของทะเบียน ${s} ใกล้เต็ม ควรแยกข้อมูลไปไฟล์อื่น</div>`);
  return html`<h2>สรุปผลการนำเข้า REP</h2>${miss.length ? html`<div class="imp-warn" role="alert">นำเข้าไม่ครบ: ${miss.join(', ')}</div>` : ''}${
    lines.length ? html`<ul>${lines}</ul>` : ''}${full}`.toString();
}

// Draws the check button, the plan, the import and the result of step 2 into `box` and runs them. getFiles(): the REP
// files of the page ({ name, option, ref }[], repFiles() of the file list), read at each check. idleFiles(): how many
// files could go to REP but wait for a template pick (idleRep() of the file list), named at each check as not used
// (above the plan, or alone when the check finds no rows or a missing period).
// gate(): '' when the check may run, else the reason, shown above the button. pageBusy(): another part of the page
// works (never this step).
// lock(on): an operation of this step starts (true) or ends (false); the page locks the file list and the other step.
// onChange(): an operation ended (refresh() never calls it, so the pieces of a page can refresh each other).
// onCommitted(): a commit imported at least one entry. A page callback that throws never leaves the step busy, and a
// gate or pageBusy that throws reads as closed. Returns { working(), holds(), reset(), refresh() }; holds() is true while
// an entry is staged and waits for its import (ready, a register's next payer included). An entry whose stage or commit
// failed may still hold a stage on the backend, but it is not imported without a retry, so it does not count: a page
// that stages other imports of the same registers waits only while holds() is true (one pending import per register).
export function mountRepStep(box, { api, msgEl, getFiles, idleFiles = () => 0, gate, pageBusy, lock = () => {}, onChange = () => {}, onCommitted = () => {} }) {
  box.innerHTML = html`<p id="h2-gate" class="muted" hidden></p>
    <div id="h2-act"><button type="button" class="btn btn-primary" id="h2-check">ตรวจ REP</button></div>
    <div id="h2-prog" hidden><progress id="h2-bar" max="100" value="0"></progress> <span id="h2-prog-t" aria-live="polite"></span></div>
    <div id="h2-regs"></div>
    <div id="h2-commit" hidden><button type="button" class="btn btn-primary" id="h2-go">นำเข้า REP</button> <button type="button" class="btn" id="h2-cancel">ยกเลิก</button></div>
    <div id="h2-retry" hidden><button type="button" class="btn" id="h2-again">ตรวจทะเบียนที่ยังไม่สำเร็จอีกครั้ง</button></div>
    <div id="h2-sum"></div>`.toString();
  const $ = (s) => box.querySelector(s);
  const gateEl = $('#h2-gate'), actEl = $('#h2-act'), checkBtn = $('#h2-check'), progEl = $('#h2-prog'), barEl = $('#h2-bar'),
    progT = $('#h2-prog-t'), regsEl = $('#h2-regs'), commitEl = $('#h2-commit'), goBtn = $('#h2-go'), cancelBtn = $('#h2-cancel'),
    retryEl = $('#h2-retry'), retryBtn = $('#h2-again'), sumEl = $('#h2-sum');
  // entries: the last check, one per register and payer (hub-rep-run.js). They stay after the import, so the table, the
  // previews and their exports are there until the next check, a cancel or a reset.
  let entries = [];
  // checked: filesSignature of what the check that made `entries` read; idle: the files that waited for a pick then;
  // repeatsOnly: its payers with nothing to send (every row a repeat). hint: the line that asks for the click of a
  // register's next payer ('' none), cleared with the plan.
  let checked = null, idle = 0, repeatsOnly = [], hint = '';
  // resultDrawn: the result #h2-sum shows ('' none), so a line can be put under it
  let resultDrawn = '';
  const drawResult = (h) => { resultDrawn = h; sumEl.innerHTML = h; };
  // stepBusy: checking, importing, cancelling, retrying or resetting here (working()). running: the last operation of the
  // step started (a reset included); a reset waits for it.
  let stepBusy = false, running = Promise.resolve();
  // '' when the check may run; null when gate() throws (shut, with no reason to show).
  const gateNow = () => { try { return String(gate() || ''); } catch { return null; } };
  const busy = () => { if (stepBusy) return true; try { return !!pageBusy(); } catch { return true; } };
  const idleNow = () => { try { return Math.max(0, Number(idleFiles()) || 0); } catch { return 0; } };

  const refresh = () => {
    const why = gateNow(), off = busy(), anyReady = entries.some(isReady);
    gateEl.textContent = why || '';
    gateEl.hidden = !why;
    actEl.hidden = anyReady;
    checkBtn.disabled = off || why !== '';
    commitEl.hidden = !anyReady;
    goBtn.disabled = off; cancelBtn.disabled = off;
    retryEl.hidden = !entries.some(isFailed);
    retryBtn.disabled = off;
    for (const b of regsEl.querySelectorAll('button')) b.disabled = off;
  };
  // The files the check left out (shown with a plan or without one: a check that found no rows names them too), the
  // table, the repeats of the payers not sent and each entry's <details>; a <details> the user opened stays open.
  const render = () => {
    const open = new Set([...regsEl.querySelectorAll('details')].filter((d) => d.open).map((d) => d.dataset.id));
    const unused = idle ? html`<div class="imp-warn">ไม่ได้ใช้ ${fmtNum(idle)} ไฟล์ (ยังไม่ได้เลือกแม่แบบ)</div>`.toString() : '';
    regsEl.innerHTML = unused + (entries.length ? repEntriesHtml(entries) + repeatsOnlyHtml(repeatsOnly)
      + entries.map((e, i) => entryDetailsHtml(e, i, open.has(e.id))).join('') : '');
    refresh();
  };

  // The busy flag goes up before lock(true) and down before lock(false): the page reads working() in them.
  const begin = () => { stepBusy = true; quiet(() => lock(true)); refresh(); };
  const end = () => { stepBusy = false; hideProgress(); quiet(() => lock(false)); render(); };

  // One operation at a time: busy (the page told through lock) until it ends, then the step is drawn again and
  // onChange runs.
  function run(op) {
    if (busy()) return running;
    begin();
    running = (async () => {
      try { await op(); } catch (e) { msgEl.textContent = msgOf(e, 'ทำรายการไม่สำเร็จ'); }
      try { end(); } finally { quiet(onChange); }
    })();
    return running;
  }

  // New files or a new template (the page's beforeChange): the stages held are cancelled and the plan dropped; the
  // result of what was imported stays in #h2-sum. It waits for an operation still running, is busy while the cancels
  // run, does not call onChange (the page asked for it) and never rejects.
  function reset() {
    const before = running;
    running = (async () => {
      try { await before; } catch { /* an operation that could not draw its end is over all the same */ }
      try { begin(); await cancelRepEntries(api, entries); } catch { /* the backend clears stale stages itself */ }
      forgetPlan();
      try { end(); } catch { /* never reject */ }
    })();
    return running;
  }

  const shortOf = (id) => { const e = entries.find((x) => x.id === id); return e ? short(e.reg) : ''; };
  const onProgress = ({ id, n, of, sent, total }) => {
    barEl.value = total ? Math.round((sent / total) * 100) : 0;
    progT.textContent = `ทะเบียน ${shortOf(id)} (${n}/${of}) · ${fmtNum(sent)} / ${fmtNum(total)} แถว`;
  };
  // The commits run one entry after another: the line names the register being imported, the bar the entries done.
  const onCommitProgress = ({ id, n, of }) => {
    barEl.value = of ? Math.round(((n - 1) / of) * 100) : 0;
    progT.textContent = `กำลังนำเข้า ทะเบียน ${shortOf(id)} (${n}/${of})`;
  };
  const showProgress = () => { barEl.value = 0; progT.textContent = ''; progEl.hidden = false; };
  function hideProgress() { progEl.hidden = true; barEl.value = 0; progT.textContent = ''; }

  // Stages the pending entries (or those of `ids`), the table showing them as they wait.
  async function stage(ids = null) {
    render();
    showProgress();
    try { await stageRepEntries(api, entries, { ids, onProgress }); } finally { hideProgress(); }
  }

  async function check() {
    if (entries.some(isReady) || gateNow() !== '') return; // the button is hidden or off then
    const files = getFiles();
    // read with the files, and named whatever the check finds: a pick since would have reset the step
    idle = idleNow();
    const { groups, missingRef, repeatsOnly: notSent } = combineRepFiles(files);
    if (missingRef.length) { msgEl.textContent = `กรุณาพิมพ์เลขงวด (${missingRef.join(', ')})`; return; }
    if (!groups.length) { msgEl.textContent = NO_ROWS_MSG; return; }
    // No entry is ready here, but a failed one may still hold its stage: the new plan drops its importId.
    await cancelRepEntries(api, entries);
    entries = planRepEntries(groups);
    checked = filesSignature(files);
    repeatsOnly = notSent;
    msgEl.textContent = ''; drawResult('');
    await stage();
  }

  // The plan and what goes with it are dropped; the line no longer asks for the next payer's click. After an import, the
  // payers dropped with it (neither imported nor failed: those the result names already) are named under the result.
  function forgetPlan() {
    const left = entries.some(isDone) ? entries.filter((e) => !isDone(e) && !isFailed(e)) : [];
    if (left.length) sumEl.innerHTML = resultDrawn + leftHtml(left);
    entries = []; checked = null; idle = 0; repeatsOnly = [];
    if (hint && msgEl.textContent === hint) msgEl.textContent = '';
    hint = '';
  }
  // Cancel's way: the stages held go and the plan is dropped; the files and the result stay.
  async function dropPlan() {
    await cancelRepEntries(api, entries);
    forgetPlan();
  }
  // The files or a period changed since the check: the plan (read from the old ones) is dropped and the line asks for
  // a new check. true when it was dropped.
  async function dropIfStale() {
    if (filesSignature(getFiles()) === checked) return false;
    await dropPlan();
    msgEl.textContent = STALE_PLAN_MSG;
    return true;
  }

  // Imports every ready entry; a register's next payer is staged at once and waits for the next click, which the line
  // asks for.
  async function commit() {
    const sent = entries.filter(isReady);
    if (!sent.length || await dropIfStale()) return;
    msgEl.textContent = ''; hint = '';
    showProgress();
    let next;
    try { next = await commitRepEntries(api, entries, { onProgress: onCommitProgress }); } finally { hideProgress(); }
    drawResult(repResultHtml(entries));
    if (next.length) {
      await stage(next.map((e) => e.id));
      drawResult(repResultHtml(entries)); // a next payer whose stage failed is not imported either
    }
    const waiting = next.filter(isReady);
    if (waiting.length) { hint = nextPayerText(waiting); msgEl.textContent = hint; }
    if (entries.every(isDone)) toast('นำเข้าแล้ว', 'success');
    if (sent.some(isDone)) quiet(onCommitted);
  }

  // Runs through run(), so a second click while the audit is written does nothing: one audit, one file.
  async function exportNotFound(i) {
    const e = entries[i];
    if (!e || !e.sent || !e.preview) return;
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; }
    const rows = hubNotFoundRows(e.sent, e.preview.notFound);
    try {
      // audit first: no file without a record; the visit label shows the full HN only with view.hn
      await api('audit.export', { module: 'ar.rep', rowCount: rows.length, masked: !hasCap('view.hn') });
      // one file per register and payer: two payers of one register would otherwise share a name
      exportXlsx(`ar-opd-rep-not-found-${e.reg}-${String(e.payer).replace(/[^\p{L}\p{M}\p{N}]+/gu, '')}.xlsx`, HUB_NOT_FOUND_HEADER, rows);
    } catch (err) { toast(msgOf(err, 'ส่งออกไม่สำเร็จ'), 'error'); }
  }

  checkBtn.addEventListener('click', () => run(check));
  goBtn.addEventListener('click', () => run(commit));
  // Cancel drops the plan as the setup step's does: the stages held go, the files and the result stay.
  cancelBtn.addEventListener('click', () => run(async () => {
    await dropPlan();
    toast('ยกเลิกแล้ว');
  }));
  // A failed or commit-failed entry is staged again alone (its held stage cancelled first); done entries are not touched.
  // A failed first payer keeps the register's later payers waiting: this is the way on for them too. Its rows are those
  // of the check, so changed files drop the plan instead.
  retryBtn.addEventListener('click', () => run(async () => {
    if (await dropIfStale()) return;
    await cancelRepEntries(api, entries, heldRepIds(entries));
    const ids = retryRepIds(entries);
    if (ids.length) await stage(ids);
  }));
  // An export is an operation of the step: the plan is drawn again after it, so a focus lost with its button goes back
  // to the button drawn anew.
  regsEl.addEventListener('click', (ev) => {
    const id = ev.target?.id || '';
    if (!id.startsWith(EXPORT_PREFIX)) return;
    run(() => exportNotFound(Number(id.slice(EXPORT_PREFIX.length)))).then(() => {
      const doc = globalThis.document;
      if (doc && doc.activeElement !== doc.body) return;
      const again = [...regsEl.querySelectorAll('button')].find((b) => b.id === id);
      if (again) again.focus();
    });
  });
  refresh();

  return { working: () => stepBusy, holds: () => entries.some(isReady), reset, refresh };
}
