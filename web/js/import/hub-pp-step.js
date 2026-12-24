// Import hub, the PP Claim step (DOM; spec 2026-12-23 PP 6.5): the HOSxP visits and the OP UC Statement rows of the
// file list, checked ("ตรวจ PP": two staged imports, visits then Statement), imported ("นำเข้า PP": one commit per
// import, then one pp.sync.run per changed FY, ascending) or cancelled. Apart from the AR steps: it waits for neither,
// only for no other operation to run. Its check and commits lock the page; its syncs do not (they read only what is
// stored, so the clerk can go on with the file list and the AR steps), but this step stays busy until they end.
// pp-import-run.js holds the non-DOM part. No HN, ID number or name is drawn.
import { html } from '../html.js';
import { ApiError } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE } from '../format.js';
import { toast } from '../ui/toast.js';
import { selectFy } from '../bus.js';
import {
  PP_BUSY_TEXT, PP_KIND_TEXT, ppSourcesOf, ppVisitsPayload, ppStatementPayload, ppRowErrorText, runPpImport, commitPpImport,
  cancelPpImport, ppChangedFys, ppStatementAddedFys, ppSyncOutcome, ppSkippedText, PP_IMPORT_MAX_ROWS, ppTooManyText,
  PP_IMPORT_RANGES_MAX, PP_TOO_MANY_FILES_TEXT,
} from './pp-import-run.js';

const msgOf = (e, fallback) => (e instanceof ApiError && e.message) || fallback;
const quiet = (fn) => { try { fn(); } catch { /* the page's own fault; the step stays usable */ } };
export const PP_NO_ROWS = 'ไม่มีข้อมูลที่ส่งเข้า PP ได้จากไฟล์ที่เลือก';
const PP_STATE_TEXT = { ready: 'พร้อมนำเข้า', done: 'นำเข้าแล้ว' };

// "ไฟล์ที่ส่งเข้า PP — ทะเบียนบริการ: a.xls · Statement: b.xls"; a kept file (taken out of the list by step 1) says so.
export function ppFilesText(src) {
  const parts = [];
  if (src.visits.length) parts.push(`${PP_KIND_TEXT.visits}: ${src.visits.map((v) => (v.kept ? `${v.name} (นำเข้าขั้นที่ 1 แล้ว)` : v.name)).join(', ')}`);
  if (src.statement.length) parts.push(`${PP_KIND_TEXT.statement}: ${src.statement.map((s) => s.name).join(', ')}`);
  return parts.length ? `ไฟล์ที่ส่งเข้า PP — ${parts.join(' · ')}` : 'ยังไม่มีไฟล์ที่ส่งเข้า PP';
}

// The check of both imports: per FY the visits kept, the span replaced and the visits stored there now (a warning when
// more are stored than kept), the PP visits the files held that could not be read, the new and repeated Statement rows
// and the PP of the new ones; then the BH items by kind, the labels not known, the Statement rows without a date, and
// the state of each import. parts: [{ kind, preview, state, skipped? }].
export function ppCheckHtml(parts) {
  const pv = (kind) => (parts.find((p) => p.kind === kind) || {}).preview || null;
  const skipped = Number((parts.find((p) => p.kind === 'visits') || {}).skipped) || 0;
  const v = pv('visits'), s = pv('statement');
  const vBy = new Map((v?.byFy || []).map((r) => [Number(r.fy), r]));
  const sBy = new Map((s?.byFy || []).map((r) => [Number(r.fy), r]));
  const fys = [...new Set([...vBy.keys(), ...sBy.keys()])].sort((a, b) => a - b);
  const rows = fys.map((fy) => {
    const a = vBy.get(fy), b = sBy.get(fy);
    return html`<tr><td>${fy}</td><td class="num">${a ? fmtNum(a.rows) : '-'}</td><td>${a && a.from ? `${fmtDateBE(a.from)} – ${fmtDateBE(a.to)}` : '-'}</td>
      <td class="num">${a ? fmtNum(a.oldInRange) : '-'}</td><td class="num">${b ? fmtNum(b.newRows) : '-'}</td><td class="num">${b ? fmtNum(b.dupRows) : '-'}</td>
      <td class="num">${b ? fmtBaht(b.ppNew) : '-'}</td></tr>`;
  });
  const fewer = [...vBy.values()].filter((r) => Number(r.oldInRange) > Number(r.rows)).map((r) => html`<div class="imp-warn">${
    `ปีงบ ${r.fy}: ครั้งบริการเดิมในช่วงวันที่ ${fmtNum(r.oldInRange)} ครั้ง มากกว่าที่จะเก็บ ${fmtNum(r.rows)} ครั้ง ครั้งบริการเดิมที่ไม่อยู่ในไฟล์จะหายไป`}</div>`);
  if (skipped > 0) fewer.push(html`<div class="imp-warn">${ppSkippedText(skipped)}</div>`);
  const kinds = v?.kinds || [], unknown = v?.unknown || [], moreUnknown = Number(v?.unknownMore) || 0;
  const undated = s?.undated?.rows > 0 ? html`<div class="imp-warn">${
    `แถว Statement ไม่มีวันที่ ${fmtNum(s.undated.rows)} แถว ยอด PP ${fmtNum(s.undated.pp)} บาท ไม่ถูกเก็บ`}</div>` : '';
  const states = parts.map((p) => `${PP_KIND_TEXT[p.kind]}: ${PP_STATE_TEXT[p.state] || ''}`).join(' · ');
  return html`<h3>ตรวจก่อนนำเข้า PP</h3><div class="table-wrap"><table id="hp-fy"><thead><tr><th>ปีงบ</th><th class="num">ครั้งบริการที่จะเก็บ</th>
    <th>ช่วงวันที่ที่แทนที่</th><th class="num">ครั้งบริการเดิมในช่วง</th><th class="num">แถว Statement ใหม่</th><th class="num">แถว Statement ซ้ำ</th>
    <th class="num">ยอด PP แถวใหม่</th></tr></thead><tbody>${rows}</tbody></table></div>${fewer}${
    kinds.length ? html`<h3>จำนวน BH ต่อชนิด</h3><div class="table-wrap"><table id="hp-kinds"><thead><tr><th>ชนิด</th><th class="num">รายการ</th></tr></thead>
      <tbody>${kinds.map((k) => html`<tr><td>${k.label}</td><td class="num">${fmtNum(k.count)}</td></tr>`)}</tbody></table></div>` : ''}${
    unknown.length ? html`<div class="imp-warn">${`ป้าย BH ที่ไม่รู้จัก: ${unknown.map((u) => `${u.label} (${fmtNum(u.count)})`).join(', ')}${
      moreUnknown > 0 ? ` และอีก ${fmtNum(moreUnknown)} แบบ` : ''}`}</div>` : ''}${
    undated}<p class="muted">${states}</p>`.toString();
}

// What each commit did, FY by FY, then "ซิงก์ปีงบ <fy>: <ผล>" for each sync run.
export function ppResultHtml(done, synced) {
  const lines = [];
  for (const p of done) {
    for (const r of p.result?.fys || []) {
      lines.push(p.kind === 'visits'
        ? `${PP_KIND_TEXT.visits} ปีงบ ${r.fy}: เก็บ ${fmtNum(r.added)} ครั้ง · แทนที่ครั้งเดิม ${fmtNum(r.replaced)} ครั้ง`
        : `${PP_KIND_TEXT.statement} ปีงบ ${r.fy}: แถวใหม่ ${fmtNum(r.added)} · ซ้ำ ${fmtNum(r.dup)} · ยอด PP ${fmtBaht(r.pp)}`);
    }
  }
  const fys = [...synced.keys()].sort((a, b) => a - b);
  const sync = fys.map((fy) => `ซิงก์ปีงบ ${fy}: ${synced.get(fy).text}`);
  // the FYs whose sync went through have a dashboard to open (mountPpStep sets the year filter on the way)
  const open = fys.filter((fy) => synced.get(fy).ok);
  if (!lines.length && !sync.length) return '';
  return html`<h3>สรุปผลการนำเข้า PP</h3>${lines.length ? html`<ul>${lines.map((l) => html`<li>${l}</li>`)}</ul>` : ''}${
    sync.length ? html`<ul id="hp-sync">${sync.map((l) => html`<li>${l}</li>`)}</ul>` : ''}${
    open.length ? html`<p id="hp-open">${open.map((fy) => html`<a class="btn" href="#/pp" data-pp-fy="${fy}">เปิดแดชบอร์ด PP ปีงบ ${fy}</a> `)}</p>` : ''}`.toString();
}

// Draws the PP step into `box` and runs it. getFiles(): the file list's ppFiles() ({ name, option, pp }), read at each
// refresh and check. pageBusy(): another part of the page works. lock(on): an operation of this step that holds the page
// starts or ends (the page locks the file list and the other steps); a sync lets go of it. onChange(): an operation ended
// (refresh() never calls it). A page callback that throws never leaves the step busy; a pageBusy that throws reads as busy.
// working() is true while this step holds the page, not while it only syncs.
// Returns { working(), reset(), refresh(), keep(), shown() }: keep() holds on to the PP data of the HOSxP files listed now
// (the page calls it just before step 1 takes them out of the list); shown() is false while there is nothing to show.
// onCommitted(): the imports of a check were committed (the page reads its history again).
export function mountPpStep(box, { api, msgEl, getFiles, pageBusy, lock = () => {}, onChange = () => {}, onCommitted = () => {} }) {
  box.innerHTML = html`<p id="hp-files" class="muted"></p>
    <div id="hp-act"><button type="button" class="btn btn-primary" id="hp-check">ตรวจ PP</button></div>
    <div id="hp-prog" hidden><progress id="hp-bar" max="100" value="0"></progress> <span id="hp-prog-t" aria-live="polite"></span></div>
    <div id="hp-sum"></div>
    <div id="hp-commit" hidden><button type="button" class="btn btn-primary" id="hp-go">นำเข้า PP</button> <button type="button" class="btn" id="hp-cancel">ยกเลิก</button></div>
    <div id="hp-res"></div>
    <div id="hp-resync" hidden><button type="button" class="btn" id="hp-again">ซิงก์ใหม่</button></div>`.toString();
  const $ = (s) => box.querySelector(s);
  const filesEl = $('#hp-files'), actEl = $('#hp-act'), checkBtn = $('#hp-check'), progEl = $('#hp-prog'), barEl = $('#hp-bar'),
    progT = $('#hp-prog-t'), sumEl = $('#hp-sum'), commitEl = $('#hp-commit'), goBtn = $('#hp-go'), cancelBtn = $('#hp-cancel'),
    resEl = $('#hp-res'), resyncEl = $('#hp-resync'), againBtn = $('#hp-again');
  // A dashboard link of the result: the year filter takes its FY first (no remount: the link opens the dashboard).
  resEl.addEventListener('click', (e) => {
    const a = e.target?.closest?.('a[data-pp-fy]');
    if (a) selectFy(Number(a.dataset.ppFy), { remount: false });
  });
  // kept: the PP data of HOSxP files step 1 took out of the list ({ name, visits }), until the import that used them is
  // committed or cancelled. parts: the last check, one per import ({ kind, rows, ..., importId, preview, state ready |
  // done, result }); null when there is none. done: the imports committed by the last import, for the result. synced: the
  // sync outcome of each FY ({ ok, text }); unsynced: the FYs changed whose sync has not gone through.
  let kept = [], parts = null, done = [], synced = new Map(), unsynced = [];
  // stepBusy: an operation holds the page (lock(true) was called and not let go: locked). syncing: the FYs sync, with the
  // page let go; the step's own buttons stay off.
  let stepBusy = false, syncing = false, locked = false, running = Promise.resolve();
  const busy = () => { if (stepBusy || syncing) return true; try { return !!pageBusy(); } catch { return true; } };
  // lock(false) only after this step's own lock(true): never let go of a lock another part of the page took since.
  const setLock = (on) => { if (locked === on) return; locked = on; quiet(() => lock(on)); };
  const listed = () => { try { return getFiles() || []; } catch { return []; } };
  // The files to send now; a listed HOSxP file of a kept file's name replaces it for good.
  const sources = () => {
    const src = ppSourcesOf(listed(), kept);
    kept = src.keptLeft;
    return src;
  };
  const ready = () => !!parts && parts.some((p) => p.state === 'ready');

  const refresh = () => {
    const src = sources(), off = busy(), any = src.visits.length + src.statement.length > 0;
    filesEl.textContent = ppFilesText(src);
    actEl.hidden = ready();
    checkBtn.disabled = off || !any;
    commitEl.hidden = !ready();
    goBtn.disabled = off; cancelBtn.disabled = off;
    resyncEl.hidden = !unsynced.length || ready();
    againBtn.disabled = off;
  };
  const render = () => {
    sumEl.innerHTML = parts ? ppCheckHtml(parts) : '';
    resEl.innerHTML = ppResultHtml(done, synced);
    refresh();
  };
  const showProgress = (text) => { barEl.value = 0; progT.textContent = text; progEl.hidden = false; };
  const hideProgress = () => { progEl.hidden = true; barEl.value = 0; progT.textContent = ''; };

  // The busy flag goes up before lock(true) and down before lock(false): the page reads working() in them.
  const begin = () => { stepBusy = true; setLock(true); refresh(); };
  // The commits are in: the page is let go while the FYs sync.
  const release = () => { syncing = true; stepBusy = false; setLock(false); refresh(); };
  const end = () => { stepBusy = false; syncing = false; hideProgress(); setLock(false); render(); };
  // free: the operation only syncs, so it never holds the page.
  function run(op, { free = false } = {}) {
    if (busy()) return running;
    if (free) { syncing = true; refresh(); } else begin();
    running = (async () => {
      try { await op(); } catch (e) { msgEl.textContent = msgOf(e, 'ทำรายการไม่สำเร็จ'); }
      try { end(); } finally { quiet(onChange); }
    })();
    return running;
  }

  // The stages of the check not committed yet are cancelled and the check dropped. An import of it that an earlier press
  // committed stays: it shows in the result, and its FYs wait for "ซิงก์ใหม่".
  async function dropCheck() {
    const committed = (parts || []).filter((p) => p.state === 'done');
    for (const p of parts || []) if (p.state === 'ready' && p.importId) await cancelPpImport(api, p.importId);
    parts = null;
    if (!committed.length) return;
    done = committed;
    unsynced = [...new Set([...unsynced, ...committed.flatMap((p) => ppChangedFys(p.kind, p.result))])];
  }

  async function check() {
    if (ready()) return;
    const src = sources();
    const plan = [];
    const visits = ppVisitsPayload(src.visits);
    if (visits.ranges.length) plan.push(visits);
    const statement = ppStatementPayload(src.statement);
    if (statement.rows.length) plan.push(statement);
    if (!plan.length) { msgEl.textContent = PP_NO_ROWS; return; }
    // a part over the backend's limits: refused before any part is sent
    if (visits.ranges.length > PP_IMPORT_RANGES_MAX) { msgEl.textContent = PP_TOO_MANY_FILES_TEXT; return; }
    const over = plan.find((p) => p.rows.length > PP_IMPORT_MAX_ROWS);
    if (over) { msgEl.textContent = ppTooManyText(over.kind); return; }
    // a failed sync waits for its own button; what the last import did goes with the new check
    msgEl.textContent = ''; done = []; synced = new Map([...synced].filter(([fy]) => unsynced.includes(fy)));
    render();
    for (const p of plan) {
      showProgress(PP_KIND_TEXT[p.kind]);
      try {
        const out = await runPpImport(api, p, {
          onProgress: ({ sent, total }) => {
            barEl.value = total ? Math.round((sent / total) * 100) : 0;
            progT.textContent = `${PP_KIND_TEXT[p.kind]} · ${fmtNum(sent)} / ${fmtNum(total)} แถว`;
          },
        });
        Object.assign(p, { importId: out.importId, preview: out.preview, state: 'ready' });
      } catch (e) {
        if (e?.importId) await cancelPpImport(api, e.importId);
        parts = plan;
        await dropCheck(); // nothing of this check is committed
        msgEl.textContent = `${PP_KIND_TEXT[p.kind]}: ${ppRowErrorText(msgOf(e, 'ตรวจไฟล์ไม่สำเร็จ'), p.origins)}`;
        return;
      }
    }
    parts = plan;
  }

  // Each FY in `fys` synced once, ascending; the ones that fail stay in unsynced for "ซิงก์ใหม่" (a FY waiting for its
  // visits does not: a sync of it cannot go through until they are imported).
  async function syncFys(fys) {
    const stmAdded = ppStatementAddedFys(done);
    for (const fy of [...new Set(fys)].sort((a, b) => a - b)) {
      showProgress(`กำลังซิงก์ปีงบ ${fy}`);
      let r = null, err = null;
      try { r = await api('pp.sync.run', { fy }); } catch (e) { err = e; }
      const out = ppSyncOutcome(r, err, { stmAdded: stmAdded.has(fy) });
      synced.set(fy, out);
      unsynced = out.ok || out.waiting ? unsynced.filter((x) => x !== fy) : [...new Set([...unsynced, fy])];
      resEl.innerHTML = ppResultHtml(done, synced);
    }
  }

  // Commits the imports of the check one after the other. A refused commit stops there with the backend's words (a busy
  // lease or full storage is a CONFLICT) and the check stays, so the clerk can press again; a commit is never retried here.
  // The kept files go once the visits are in (a later check must not send them again). Once all are in, the page is let
  // go and the changed FYs are synced.
  async function commit() {
    if (!ready()) return;
    msgEl.textContent = '';
    for (const p of parts) {
      if (p.state !== 'ready') continue;
      showProgress(`กำลังนำเข้า ${PP_KIND_TEXT[p.kind]}`);
      try {
        p.result = await commitPpImport(api, p.importId);
      } catch (e) {
        msgEl.textContent = msgOf(e, e?.code === 'CONFLICT' ? PP_BUSY_TEXT : 'นำเข้าไม่สำเร็จ');
        return;
      }
      p.state = 'done';
      if (p.kind === 'visits') kept = [];
    }
    done = parts;
    parts = null;
    kept = [];
    const fys = done.flatMap((p) => ppChangedFys(p.kind, p.result));
    unsynced = [...new Set([...unsynced, ...fys])];
    synced = new Map([...synced].filter(([fy]) => unsynced.includes(fy)));
    toast('นำเข้า PP แล้ว', 'success');
    quiet(onCommitted);
    release();
    await syncFys(unsynced);
  }

  // Cancel: the check is dropped (dropCheck), and the kept files go.
  async function cancel() {
    msgEl.textContent = '';
    await dropCheck();
    kept = [];
    toast('ยกเลิกแล้ว');
  }

  // New files or a new template (the page's beforeChange): the stages held are cancelled and the check dropped; the kept
  // files, the result and the FYs waiting for a sync stay. Waits for an operation still running, does not call onChange
  // and never rejects. While the FYs sync there is no check left to drop (all of it was committed), so it does not wait.
  function reset() {
    if (syncing) return Promise.resolve();
    const before = running;
    running = (async () => {
      try { await before; } catch { /* over all the same */ }
      try { begin(); await dropCheck(); } catch { /* the backend clears stale stages itself */ }
      try { end(); } catch { /* never reject */ }
    })();
    return running;
  }

  // Step 1 is about to take its files out of the list: the HOSxP files PP would send from the list are kept.
  function keep() {
    const src = ppSourcesOf(listed(), kept);
    kept = src.visits.map((v) => ({ name: v.name, visits: v.visits }));
  }

  checkBtn.addEventListener('click', () => run(check));
  goBtn.addEventListener('click', () => run(commit));
  cancelBtn.addEventListener('click', () => run(cancel));
  againBtn.addEventListener('click', () => run(() => syncFys(unsynced), { free: true }));
  refresh();

  return {
    working: () => stepBusy, reset, refresh, keep,
    shown: () => { const src = sources(); return src.visits.length + src.statement.length > 0 || !!parts || done.length > 0 || unsynced.length > 0; },
  };
}
