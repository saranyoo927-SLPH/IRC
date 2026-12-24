// IRIS on a dashboard: mounts the two buttons and the result card, and opens the report window (Word / PDF / copy).
// DOM wiring only: the model comes from report.js, the markup from card.js. Every AI or page value goes through html``.
import { html } from '../html.js';
import { api } from '../api.js';
import { getSession, hasCap } from '../session.js';
import { createIcons } from '../icons.js';
import { IRIS_TEXT, irisActionsHtml, irisCardHtml, irisAsOfText } from './card.js';
import { buildIrisReport, reportDocxModel, reportPreviewHtml, reportPlainText } from './report.js';
import { loadDocx, renderChartPngs, buildReportDocx, downloadBlob, wordErrorText } from '../report/docx.js';

// The hub sends a missing key as UPSTREAM_FAILED with this text (gas/src/Ai.js AI_NOKEY; a test keeps the two equal).
export const IRIS_NOKEY_TEXT = 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ';
const FAILED = 'น้อง IRIS วิเคราะห์ไม่สำเร็จ กรุณาลองใหม่ภายหลัง';
const CHANGED = 'ช่วงข้อมูลเปลี่ยนระหว่างวิเคราะห์ กรุณากดใหม่อีกครั้งค่ะ';
const NOT_READY = 'ข้อมูลของหน้ายังโหลดไม่เสร็จ กรุณาลองใหม่อีกครั้งค่ะ';
const REPORT_FAILED = 'สร้างรายงานไม่สำเร็จ กรุณาลองใหม่อีกครั้งค่ะ';
const PRINT_STYLE = '@page { size: A4 portrait; margin: 15mm; }';
const PDF_HINT = 'เลือก "บันทึกเป็น PDF" ในหน้าต่างพิมพ์';
const errText = (err, fallback) => (err && typeof err.message === 'string' && err.message ? err.message : fallback);

const instances = new WeakMap(); // root -> its current mount; an older mount's late results are dropped

export function mountIris(root, adapter) {
  const me = { closeReport: null };
  instances.get(root)?.closeReport?.(); // an overlay of the older mount must not outlive it
  instances.set(root, me);
  const alive = () => instances.get(root) === me && root.isConnected;
  const keyOf = () => JSON.stringify(adapter.params());

  let busy = false;
  let cached = null; // { key, res, at }
  let shownKey = null; // the scope the card or status line was shown for

  // ---- placement ----
  root.querySelectorAll('[data-iris-actions], #iris-card, [data-iris-live]').forEach((n) => n.remove());
  const phead = root.querySelector('.phead');
  let actionsBox = phead ? phead.querySelector('.phead-actions') : null;
  if (phead && !actionsBox) { actionsBox = document.createElement('div'); actionsBox.className = 'phead-actions'; phead.append(actionsBox); }
  const holder = document.createElement('span');
  holder.setAttribute('data-iris-actions', '');
  holder.innerHTML = irisActionsHtml({ loggedIn: !!getSession(), returnTo: adapter.href }).toString();
  (actionsBox || root).append(holder);
  const card = document.createElement('div');
  card.id = 'iris-card';
  card.hidden = true;
  card.innerHTML = '<p id="iris-status" class="muted"></p><div id="iris-out"></div>';
  if (phead) phead.after(card); else root.append(card);
  // The status line sits in a card that is hidden until there is something to say, and a live region that appears
  // together with its text is often not read out: screen readers hear this one, which is in the page from the start.
  const live = document.createElement('span');
  live.className = 'sr-only';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('data-iris-live', '');
  card.after(live);
  createIcons(holder);

  const go = holder.querySelector('#iris-go');
  const rep = holder.querySelector('#iris-report');
  const status = card.querySelector('#iris-status');
  const out = card.querySelector('#iris-out');

  const refresh = () => {
    const off = busy || adapter.params() === null;
    if (go) go.disabled = off;
    if (rep) rep.disabled = off;
  };
  const setBusy = (v) => { busy = v; refresh(); };
  const say = () => { live.textContent = status.textContent; };
  const setStatus = (t) => { status.textContent = t; say(); };
  const showStatus = (h) => { status.innerHTML = String(h); say(); card.hidden = false; shownKey = keyOf(); };
  // the busy line of a report that waited for IRIS: gone once the window (or its reason line) shows; a result card stays
  const clearWait = () => { setStatus(''); if (out.innerHTML === '') { card.hidden = true; shownKey = null; } };
  const hideCard = () => { card.hidden = true; setStatus(''); out.innerHTML = ''; shownKey = null; };
  // the filter note of a card already shown follows the filters (the analysis never uses them; see IRIS_TEXT.filterNote)
  const syncNote = () => { const note = out.querySelector('[data-iris-note]'); if (note) note.textContent = adapter.filterNote() || ''; };

  function failureHtml(err) {
    const msg = errText(err, FAILED);
    if (msg === IRIS_NOKEY_TEXT && hasCap('admin')) return html`${msg} <a href="#/admin/ai">${IRIS_TEXT.settings}</a>`;
    return html`${msg}`;
  }

  // The result of the current params: reused if it is for the same key, else asked for again.
  // A change of params while waiting drops the answer (it would describe another scope).
  async function ensureResult() {
    const key = keyOf();
    if (cached && cached.key === key) return { res: cached.res, at: cached.at };
    const res = await api('erp.ai', { kind: 'dashAnalysis', page: adapter.page, ...adapter.params() });
    if (!alive() || keyOf() !== key) return null;
    cached = { key, res, at: new Date().toISOString() };
    return { res, at: cached.at };
  }

  function reportModel(res, irisError) {
    return buildIrisReport({ page: adapter.report(), scopeLabel: adapter.scopeLabel(), asOfText: irisAsOfText(adapter.asOfText(), res), nowIso: new Date().toISOString(), filterNote: adapter.filterNote(), iris: res, irisError });
  }

  async function copyText(text, setMsg) {
    try {
      const cb = globalThis.navigator && globalThis.navigator.clipboard;
      if (!cb || typeof cb.writeText !== 'function') throw new Error('no clipboard');
      await cb.writeText(text);
      setMsg(IRIS_TEXT.copyOk);
    } catch { setMsg(IRIS_TEXT.copyFail); }
  }

  function renderCard(res, at) {
    out.innerHTML = irisCardHtml(res, { at, scopeLabel: adapter.scopeLabel(), asOfText: adapter.asOfText(), filterNote: adapter.filterNote() }).toString();
    setStatus(IRIS_TEXT.done);
    status.textContent = ''; // the card's own heading says it on screen; the live region keeps the words for screen readers
    card.hidden = false;
    shownKey = keyOf();
    out.querySelector('[data-iris-copy]')?.addEventListener('click', () => {
      if (!cached || !adapter.report()) return;
      copyText(reportPlainText(reportModel(cached.res, '')), setStatus);
    });
    out.querySelector('[data-iris-close]')?.addEventListener('click', hideCard);
  }

  async function analyze() {
    if (busy || adapter.params() === null) return;
    setBusy(true);
    out.innerHTML = '';
    showStatus(html`${IRIS_TEXT.busy}`);
    try {
      const r = await ensureResult();
      if (!alive()) return;
      if (!r) { hideCard(); return; }
      renderCard(r.res, r.at);
    } catch (err) {
      if (alive()) showStatus(failureHtml(err));
    } finally {
      if (alive()) setBusy(false);
    }
  }

  // ---- report window ----
  // opener: what had focus when "สร้างรายงาน" was pressed, taken before setBusy disables the button (a disabled control loses focus).
  function openReport(rm, images, opener) {
    me.closeReport?.();
    const el = document.createElement('div');
    el.className = 'iris-report-overlay';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', rm.title);
    el.innerHTML = html`<div class="iris-report-bar">
      <button class="btn btn-primary" type="button" id="iris-word">ดาวน์โหลด Word</button>
      <button class="btn" type="button" id="iris-pdf">บันทึก PDF</button>
      <button class="btn" type="button" id="iris-copy">${IRIS_TEXT.copy}</button>
      <button class="btn" type="button" id="iris-close">${IRIS_TEXT.close}</button>
      <span class="muted">${PDF_HINT}</span>
      <span id="iris-report-status" class="muted" role="status" aria-live="polite"></span></div>
      <div class="iris-report-paper">${reportPreviewHtml(rm, images)}</div>`.toString();
    document.body.append(el);
    const msg = el.querySelector('#iris-report-status');
    const setMsg = (m) => { msg.textContent = m; };
    const head = el.querySelector('.iris-report h2');
    // Tab and Shift+Tab stay in the window: the heading (focused on open) sits after the bar's buttons, so Tab from it
    // or from the last button goes back to the first, and Shift+Tab from the first goes to the last.
    function trapTab(e) {
      const items = Array.from(el.querySelectorAll('button, a[href]')).filter((b) => !b.disabled);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const at = document.activeElement;
      const inside = el.contains(at);
      const to = e.shiftKey ? (!inside || at === first ? last : null) : (!inside || at === last || at === head ? first : null);
      if (to) { e.preventDefault(); to.focus(); }
    }
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); } else if (e.key === 'Tab') trapTab(e);
    };
    const onHash = () => close(false); // the report must not outlive a move to another page
    // Printing while the window is open prints the report on A4, from the PDF button or from the browser (Ctrl+P):
    // beforeprint/afterprint set the same class and page size the button does.
    let printStyle = null;
    const printOn = () => {
      if (printStyle) return;
      printStyle = document.createElement('style');
      printStyle.textContent = PRINT_STYLE; // scoped to this print, so other pages keep the browser's own paper choice
      document.head.append(printStyle);
      document.body.classList.add('iris-printing');
    };
    const printOff = () => { document.body.classList.remove('iris-printing'); printStyle?.remove(); printStyle = null; };
    function close(refocus = true) {
      el.remove();
      document.removeEventListener('keydown', onKey);
      globalThis.removeEventListener?.('hashchange', onHash);
      globalThis.removeEventListener?.('beforeprint', printOn);
      globalThis.removeEventListener?.('afterprint', printOff);
      printOff();
      if (me.closeReport === close) me.closeReport = null;
      if (!refocus) return;
      const back = opener && opener !== document.body && opener.isConnected ? opener : rep;
      back?.focus?.();
    }
    me.closeReport = close;
    document.addEventListener('keydown', onKey);
    globalThis.addEventListener?.('hashchange', onHash);
    globalThis.addEventListener?.('beforeprint', printOn);
    globalThis.addEventListener?.('afterprint', printOff);
    el.querySelector('#iris-close').addEventListener('click', () => close());
    el.querySelector('#iris-copy').addEventListener('click', () => copyText(reportPlainText(rm), setMsg));
    const word = el.querySelector('#iris-word');
    word.addEventListener('click', async () => {
      if (word.disabled) return;
      word.disabled = true;
      setMsg('');
      try {
        const D = await loadDocx();
        downloadBlob(await buildReportDocx(reportDocxModel(rm, images), images, D), rm.fileName);
      } catch (err) { setMsg(wordErrorText(err)); } finally { word.disabled = false; }
    });
    el.querySelector('#iris-pdf').addEventListener('click', () => {
      printOn();
      try { globalThis.print(); } catch { setMsg(PDF_HINT); } finally { printOff(); }
    });
    if (head) { head.setAttribute('tabindex', '-1'); head.focus(); }
  }

  async function report() {
    if (busy || adapter.params() === null) return;
    const opener = document.activeElement;
    setBusy(true);
    try {
      if (!adapter.report()) { showStatus(html`${NOT_READY}`); return; }
      let iris = null, irisError = '';
      const waits = !(cached && cached.key === keyOf()); // a new IRIS call: 10-40 s on a cold call
      if (waits) showStatus(html`${IRIS_TEXT.busy}`);
      try {
        const r = await ensureResult();
        if (r) iris = r.res; else if (alive()) { showStatus(html`${CHANGED}`); return; }
      } catch (err) { irisError = errText(err, FAILED); }
      if (!alive()) return;
      if (!adapter.report()) { showStatus(html`${NOT_READY}`); return; }
      const rm = reportModel(iris, irisError);
      let images = [];
      try { images = await renderChartPngs(rm.charts); } catch { images = []; }
      if (!alive()) return;
      if (waits) clearWait();
      openReport(rm, images, opener);
    } catch {
      if (alive()) showStatus(html`${REPORT_FAILED}`);
    } finally {
      if (alive()) setBusy(false);
    }
  }

  go?.addEventListener('click', analyze);
  rep?.addEventListener('click', report);
  refresh();

  return {
    scopeChanged() {
      if (!alive()) return;
      if (cached && cached.key !== keyOf()) cached = null;
      if (shownKey !== null && shownKey !== keyOf()) hideCard();
      else syncNote();
      refresh();
    },
  };
}
