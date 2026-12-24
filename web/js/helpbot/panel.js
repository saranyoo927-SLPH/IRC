// IRIS: the floating "ถาม IRIS" button and the chat panel (spec: docs/superpowers/specs/2026-12-23-irc-help-chatbot-design.md,
// "หน้าจอแชท"). The shell calls syncHelpbot(config) on every refresh; the button goes into #iris for the roles
// meta.config enables. The conversation lives in this module's memory only, never in browser storage (a user may
// type patient data): a reload, เริ่มใหม่, another user or logout clears it. Every text from the AI or the knowledge
// base goes through html`` (escaped); its line breaks show through CSS white-space, never through markup.
import { html } from '../html.js';
import { createIcons } from '../icons.js';
import { api } from '../api.js';
import { capOf } from '../nav.js';
import { getSession } from '../session.js';
import { canUseHelpbot, historyFor, greetingText, labelsOf, pickedLine, EXAMPLES, Q_MAX } from './model.js';

const IMG = 'img/iris/iris.svg';
const IMG_SMALL = 'img/iris/iris-small.svg'; // drawn at 16-32px: the button and beside IRIS's bubbles
const ERROR_FALLBACK = 'ทำรายการไม่สำเร็จ กรุณาลองใหม่'; // the backend always sends a message; this is for an empty one
const NARROW = '(max-width: 640px)'; // the panel is full screen there (app.css)

let ui = null; // the drawn button and panel: { host, fab, panel, log, ta, send, warn }
let owner = null; // username the conversation belongs to
let messages = []; // the conversation (model.js), each turn with an id; a reply also carries what its bubble shows
let pending = null; // the question waiting for its answer: one request at a time
let gen = 0; // bumped by เริ่มใหม่, another user and logout: an answer to an older generation is dropped
let seq = 0;
let labels; // document labels from kb/index.json: undefined until it settles, then string[] | null
let labelsLoading = false; // read once, on the first open

const appHash = (h) => typeof h === 'string' && h.startsWith('#/');
const avatar = () => html`<img class="iris-avatar" src="${IMG_SMALL}" alt="" width="28" height="28">`;

function frameHtml() {
  return html`<button type="button" class="iris-fab" aria-controls="iris-panel" aria-expanded="false"><img src="${IMG_SMALL}" alt="" width="32" height="32"><span>ถาม IRIS</span></button>
<section id="iris-panel" class="iris-panel" role="dialog" aria-label="IRIS ผู้ช่วยตอบคำถาม" hidden>
  <header class="iris-head"><img class="iris-logo" src="${IMG}" alt="" width="40" height="40">
    <div class="iris-title"><h2>IRIS</h2><small>มองเห็นทุกบาท ไม่พลาดทุกเคลม</small></div>
    <button type="button" class="btn btn-ghost iris-reset"><i data-lucide="rotate-ccw"></i>เริ่มใหม่</button>
    <button type="button" class="iconbtn iris-close" aria-label="ปิด"><i data-lucide="close-circle"></i></button></header>
  <div class="iris-log" role="log" aria-live="polite" tabindex="-1"></div>
  <div class="iris-form">
    <div class="iris-input"><textarea class="iris-q" rows="2" maxlength="${Q_MAX}" placeholder="พิมพ์คำถาม…" aria-label="คำถาม" aria-describedby="iris-hint"></textarea>
      <button type="button" class="btn btn-primary iris-send" aria-label="ส่งคำถาม"><i data-lucide="send"></i></button></div>
    <p class="iris-warn" role="alert" hidden></p>
    <p id="iris-hint" class="iris-hint"><i data-lucide="warning"></i><span>ห้ามใส่ชื่อ HN AN เลขบัตร หรือเบอร์โทรผู้ป่วย ถ้าระบบพบ จะไม่ส่งคำถาม</span></p>
  </div>
</section>`;
}

// The greeting waits, hidden, until kb/index.json settles, so its label never changes under the reader.
function greetHtml() {
  const ready = labels !== undefined;
  return html`<div class="iris-msg iris-bot iris-greet" ${ready ? '' : html`hidden`}>${avatar()}<div class="iris-bubble"><p class="iris-text">${ready ? greetingText(labels) : ''}</p></div></div>`;
}

const examplesHtml = () => html`<div class="iris-examples">${EXAMPLES.map((q) => html`<button type="button" class="btn iris-example">${q}</button>`)}</div>`;

const userHtml = (text, extra = '', id = '') => html`<div class="iris-msg iris-user ${extra}" ${id ? html`data-m="${id}"` : ''}><div class="iris-bubble"><p class="iris-text">${text}</p></div></div>`;

const pendingHtml = (q) => html`${userHtml(q, 'iris-pending')}<div class="iris-msg iris-bot iris-pending iris-wait">${avatar()}<div class="iris-bubble"><p class="iris-text">กำลังหาคำตอบ…</p></div></div>`;

// Manual sources link to their card, plus เปิดหน้านี้ when the card names a page this user may open; criteria
// sources are text. A link that is not an app page (#/...) is drawn as text.
function sourcesHtml(sources) {
  if (!sources.length) return '';
  const caps = getSession()?.caps;
  const mayOpen = (page) => appHash(page) && Array.isArray(caps) && caps.includes(capOf(page));
  const item = (s) => {
    if (s?.kind !== 'manual') return html`<li><i data-lucide="document"></i><span>${s?.label}</span></li>`;
    const link = appHash(s.href) ? html`<a href="${s.href}">${s.label}</a>` : html`<span>${s.label}</span>`;
    const open = mayOpen(s.page) ? html`<a class="btn chip iris-open" href="${s.page}"><i data-lucide="external-link"></i>เปิดหน้านี้</a>` : '';
    return html`<li><i data-lucide="open-book"></i>${link}${open}</li>`;
  };
  return html`<div class="iris-src"><h3>ที่มา</h3><ul>${sources.map(item)}</ul></div>`;
}

// A not-found answer is its text alone; the admin's picked line shows whenever the backend sent one.
function botHtml(m) {
  const body = m.error
    ? html`<p class="iris-text">${m.text}</p><button type="button" class="btn chip iris-retry">ลองใหม่</button>`
    : html`<p class="iris-text">${m.text}</p>${m.found ? html`${sourcesHtml(m.sources)}<p class="iris-note">คำตอบจาก AI ตรวจกับที่มาก่อนนำไปใช้</p>` : ''}${m.picked ? html`<p class="iris-picked">${pickedLine(m.picked)}</p>` : ''}`;
  return html`<div class="iris-msg iris-bot ${m.error ? 'iris-error' : ''}" data-m="${m.id}">${avatar()}<div class="iris-bubble">${body}</div></div>`;
}

const msgHtml = (m) => (m.role === 'user' ? userHtml(m.text, '', m.id) : botHtml(m));

function nodesOf(h) {
  const t = document.createElement('template');
  t.innerHTML = h.toString();
  return [...t.content.children];
}

// New turns are appended, not redrawn, so the live region reads only what is new.
function append(h) {
  if (!ui) return;
  const nodes = nodesOf(h);
  ui.log.append(...nodes);
  createIcons(ui.log);
  // The turn's question at the top of the view, so a long answer is read from its first line.
  if (typeof nodes[0]?.offsetTop === 'number') ui.log.scrollTop = Math.max(0, nodes[0].offsetTop - 12);
}

function paintLog() {
  if (!ui) return;
  const empty = !messages.length && pending === null;
  ui.log.innerHTML = html`${greetHtml()}${empty ? examplesHtml() : ''}${messages.map(msgHtml)}${pending !== null ? pendingHtml(pending) : ''}`.toString();
  createIcons(ui.log);
}

function setBusy(on) {
  if (!ui) return;
  ui.ta.disabled = on;
  ui.send.disabled = on;
}

function setWarn(text) {
  if (!ui) return;
  ui.warn.innerHTML = text ? html`<i data-lucide="warning"></i><span>${text}</span>`.toString() : '';
  ui.warn.hidden = !text;
  createIcons(ui.warn);
}

// While a question waits the box and the send button are disabled, and a clicked example or ลองใหม่ is removed: a
// browser then drops focus to <body>, where Esc no longer reaches the panel. Focus waits on the conversation instead
// (tabindex="-1"), inside the panel.
const holdFocus = () => ui?.log.focus({ preventScroll: true });

// fromBox: the question is the box's text, so the box empties; an example or ลองใหม่ leaves a draft in the box alone.
async function ask(text, fromBox = false) {
  const question = String(text ?? '').trim();
  if (!ui || pending !== null || !question) return;
  const my = gen;
  pending = question;
  holdFocus();
  if (fromBox) ui.ta.value = '';
  setWarn('');
  setBusy(true);
  ui.log.querySelector('.iris-examples')?.remove();
  append(pendingHtml(question));
  let out = null;
  let err = null;
  try { out = await api('help.ask', { question, history: historyFor(messages) }); } catch (e) { err = e; }
  if (my !== gen) return; // เริ่มใหม่, another user or logout while waiting: this answer belongs to a closed conversation
  pending = null;
  setBusy(false);
  for (const n of ui?.log.querySelectorAll('.iris-pending') ?? []) n.remove();
  if (err?.code === 'INVALID_INPUT') {
    // Patient data (or a question the backend will not take): back in the box to edit, never into the conversation.
    if (ui) { ui.ta.value = question; setWarn(String(err.message ?? '').trim() || ERROR_FALLBACK); }
    if (!messages.length) ui?.log.querySelector('.iris-greet')?.after(...nodesOf(examplesHtml()));
  } else {
    const turn = { id: ++seq, role: 'user', text: question };
    const reply = err
      ? { id: ++seq, role: 'bot', error: true, text: err.message || ERROR_FALLBACK, question }
      : { id: ++seq, role: 'bot', text: String(out?.answer ?? ''), found: out?.found === true, sources: Array.isArray(out?.sources) ? out.sources : [], picked: out?.picked || null };
    messages.push(turn, reply);
    append(html`${msgHtml(turn)}${msgHtml(reply)}`);
  }
  // Back to the box only from inside the open panel (or from nowhere): a page field the user went to keeps its focus.
  const at = document.activeElement;
  if (ui && !ui.panel.hidden && (!at || at === document.body || ui.panel.contains(at))) ui.ta.focus();
}

// ลองใหม่: the failed turn leaves the conversation and its question is asked again.
function retry(id) {
  const i = messages.findIndex((m) => m.id === id);
  if (pending !== null || i < 1 || !messages[i].error) return;
  const { question } = messages[i];
  holdFocus(); // before the focused ลองใหม่ goes
  for (const m of messages.splice(i - 1, 2)) ui?.log.querySelector(`[data-m="${m.id}"]`)?.remove();
  ask(question);
}

function onLogClick(e) {
  const t = e.target;
  if (!t?.closest) return;
  const ex = t.closest('.iris-example');
  if (ex) { ask(ex.textContent); return; }
  const again = t.closest('.iris-retry');
  if (again) { retry(Number(again.closest('.iris-msg')?.dataset.m)); return; }
  // On a phone the panel covers the page: a source link or เปิดหน้านี้ closes it so the page shows (the chat stays).
  if (t.closest('a[href]') && globalThis.matchMedia?.(NARROW).matches) hidePanel(true);
}

async function loadLabels() {
  if (labelsLoading) return;
  labelsLoading = true;
  let found = null;
  try {
    const res = await fetch('kb/index.json'); // relative to the page: web/kb/, published with it
    if (res.ok) found = labelsOf(await res.json());
  } catch { /* the greeting names the general label */ }
  labels = found;
  const g = ui?.log.querySelector('.iris-greet');
  if (g) { g.querySelector('.iris-text').textContent = greetingText(labels); g.hidden = false; }
}

function openPanel() {
  if (!ui) return;
  ui.panel.hidden = false;
  ui.fab.setAttribute('aria-expanded', 'true');
  loadLabels();
  if (pending !== null) holdFocus(); // the box is disabled until the answer comes
  else ui.ta.focus();
}

function hidePanel(focusButton) {
  if (!ui || ui.panel.hidden) return;
  ui.panel.hidden = true;
  ui.fab.setAttribute('aria-expanded', 'false');
  if (focusButton) ui.fab.focus();
}

// เริ่มใหม่ (and another user, logout): an empty conversation, and any answer still on its way is dropped.
function restart() {
  gen += 1;
  messages = [];
  pending = null;
  if (!ui) return;
  ui.ta.value = '';
  setBusy(false);
  setWarn('');
  paintLog();
}

function mount(host) {
  host.innerHTML = frameHtml().toString();
  const $ = (s) => host.querySelector(s);
  ui = { host, fab: $('.iris-fab'), panel: $('.iris-panel'), log: $('.iris-log'), ta: $('.iris-q'), send: $('.iris-send'), warn: $('.iris-warn') };
  createIcons(host);
  ui.fab.addEventListener('click', () => (ui.panel.hidden ? openPanel() : hidePanel(true)));
  $('.iris-close').addEventListener('click', () => hidePanel(true));
  $('.iris-reset').addEventListener('click', () => { restart(); ui?.ta.focus(); });
  ui.send.addEventListener('click', () => ask(ui.ta.value, true));
  ui.ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return; // Shift+Enter: a new line
    e.preventDefault();
    ask(ui.ta.value, true);
  });
  ui.panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); hidePanel(true); } });
  ui.log.addEventListener('click', onLogClick);
  setBusy(pending !== null);
  paintLog();
}

function unmount() {
  if (!ui) return;
  ui.host.innerHTML = '';
  ui = null;
}

// Draws or removes the button for this session. Another username or logout clears the conversation, closes the
// panel and drops a pending request.
export function syncHelpbot(config) {
  const session = getSession();
  const user = session?.user?.username ?? null;
  if (user !== owner) {
    owner = user;
    hidePanel(false);
    restart();
  }
  const host = globalThis.document?.getElementById?.('iris') ?? null;
  if (!host || !canUseHelpbot(config, session)) { unmount(); return; }
  if (!ui || ui.host !== host || !host.contains(ui.fab)) mount(host);
}
