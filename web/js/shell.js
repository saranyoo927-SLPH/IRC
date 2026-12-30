import { html } from './html.js';
import { createIcons } from './icons.js';
import { bus } from './bus.js';
import { api } from './api.js';
import { navFor, searchIndex, pageTitleFor, menuHashFor, readCollapsed, writeCollapsed, shouldCollapse } from './nav.js';
import { searchItems, openPalette } from './ui/cmdk.js';
import { dmisPaletteItems, dmisRemoteResults } from './dmis/palette.js';
import { openModal } from './ui/modal.js';
import { toast } from './ui/toast.js';
import { fyLabel, fyList, currentFyBE } from './format.js';
import { syncHelpbot } from './helpbot/panel.js';
import {
  getSession, clearSession, hasCap, getFy, setFy, getUnmaskUntil, setUnmaskUntil, unmaskRemainingSec,
} from './session.js';

const ROLE_TH = { VIEWER: 'ผู้ดู', EXECUTIVE: 'ผู้บริหาร', AUDITOR: 'ผู้ตรวจสอบเวชระเบียน', CLAIM_STAFF: 'เจ้าหน้าที่ประกัน', ADMIN: 'ผู้ดูแลระบบ' };
const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

let cfg = null; // meta.config result, or null when unavailable
let online = true;
let menuFilter = '';
const subState = {}; // submenu label -> true/false once the user toggled it; untouched ones open only around the current page
let rootEl = null;

export function setShellConfig(c) { cfg = c; }
export function getContentEl() { return document.getElementById('content'); }

const caps = () => getSession()?.caps ?? ['view.summary'];

function fyOptions() {
  if (cfg?.fyOptions?.length) return cfg.fyOptions;
  return fyList(); // the backend did not answer: the filter still works from the device's date
}

function currentFy() {
  const opts = fyOptions();
  const stored = getFy();
  if (stored !== null && opts.includes(stored)) return stored;
  return cfg?.currentFy ?? currentFyBE();
}

function pdpaText() {
  const s = unmaskRemainingSec();
  if (s === 0) return 'PDPA Masked';
  return 'เปิดข้อมูล ' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}

// Tag, class and clickability all depend on (masked?, may unmask?), so the whole element is rebuilt.
function pdpaHtml() {
  const masked = unmaskRemainingSec() === 0;
  const cls = masked ? 'badge-warn' : 'badge-ok';
  return masked && hasCap('unmask')
    ? html`<button type="button" id="pdpa" class="badge ${cls} badge-btn" title="ขอเปิดข้อมูลชื่อและเลขบัตร">${pdpaText()}</button>`
    : html`<span id="pdpa" class="badge ${cls}">${pdpaText()}</span>`;
}

function renderPdpa() {
  const old = document.getElementById('pdpa');
  if (!old) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = pdpaHtml().toString();
  const el = tmp.firstElementChild;
  old.replaceWith(el);
  bindPdpa();
}

function bindPdpa() {
  const el = document.getElementById('pdpa');
  if (el?.tagName === 'BUTTON') el.addEventListener('click', () => { if (unmaskRemainingSec() === 0 && hasCap('unmask')) openUnmaskModal(); });
}

const APP_TITLE = 'Intelligent Revenue Insight System · รพ.เสลภูมิ';
const pageTitle = () => pageTitleFor(menuHashFor(globalThis.location?.hash), navFor(caps())).title;

function crumbHtml() {
  const title = pageTitle();
  return html`<span class="muted">IRIS</span>${title ? html`<span class="sep">/</span><b id="crumb-title">${title}</b>` : ''}`;
}

function topbarHtml() {
  const sess = getSession();
  const opts = fyOptions();
  const fy = currentFy();
  const fySel = html`<select id="fy" aria-label="ปีงบประมาณ" title="กรองข้อมูลตามปีงบประมาณ" ${opts.length ? '' : 'disabled'}>${opts.map((o) => html`<option value="${o}" ${o === fy ? 'selected' : ''}>${fyLabel(o)}</option>`)}</select>`;
  const who = sess?.user ? `${sess.user.displayName} · ${ROLE_TH[sess.user.role] ?? sess.user.role}` : '';
  const initial = Array.from(String(sess?.user?.displayName ?? '').trim())[0] || '?';
  const user = sess?.user
    ? html`<span class="user"><a href="#/account" class="user-link" title="${who}"><span class="avatar" aria-hidden="true">${initial}</span><span class="user-name">${who}</span></a><button type="button" id="logout" class="btn btn-ghost">ออก</button></span>`
    : html`<a class="btn btn-primary" href="#/login">เข้าสู่ระบบ</a>`;
  return html`<button type="button" id="menu-toggle" class="iconbtn" aria-label="เปิดเมนูหลัก" aria-expanded="false" aria-controls="side"><i data-lucide="menu"></i><span class="fb">เมนู</span></button>
    <div class="crumb" id="crumb">${crumbHtml()}</div><div class="spacer"></div>
    <div class="top-actions">${fySel}
      <button type="button" id="cmdk" class="btn btn-ghost" aria-label="ค้นหา (Ctrl+K)"><i data-lucide="search"></i><span class="t">ค้นหา</span> <kbd>Ctrl+K</kbd></button>
      <span id="online" class="badge ${online ? 'badge-ok' : 'badge-error'}">${online ? '● ออนไลน์' : '● ออฟไลน์'}</span>
      ${pdpaHtml()}${user}</div>`;
}

// Pure: the sidebar menu for these groups, the current hash and the menu-search text.
// Neighbouring items with the same `parent` fold into one submenu; `subs` holds the user's open/closed choices.
export function menuHtmlFor(groups, activeHash, filter, subs = {}) {
  // Hidden items (pages opened from cards on another page) are never drawn, not even in menu search.
  const shown = groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.hidden) })).filter((g) => g.items.length);
  const visible = filter
    ? [{ group: 'ผลการค้นหา', items: searchItems(shown.flatMap((g) => g.items).map((i) => ({ ...i, keywords: [] })), filter) }]
    : shown;
  const active = activeHash || '#/';
  const icon = (i) => html`<i class="ic" data-lucide="${i.icon || 'circle'}"></i>`;
  const isActive = (i) => !i.soon && !i.external && (i.href === '#/' ? active === '#/' || active === '#' || active === '' : active.split('?')[0] === i.href);
  // A page with no menu entry (a DMIS fund page) belongs to the menu page whose path is its longest prefix,
  // and a hidden page to the menu page its card is on, so the submenu holding that page stays open there.
  const links = groups.flatMap((g) => g.items).filter((i) => !i.soon && !i.external && i.href !== '#/');
  const path = active.split('?')[0];
  const near = links.find(isActive)
    || links.filter((i) => path.startsWith(i.href + '/')).reduce((a, i) => (a && a.href.length >= i.href.length ? a : i), null);
  const owner = near?.hidden ? links.find((i) => !i.hidden && i.href === near.cardOn) || null
    : near && !isActive(near) ? near : null;
  const item = (i, text = i.label) => {
    if (i.soon) return html`<span class="tab soon" title="${i.label}">${icon(i)}<span class="lbl">${text}</span><span class="badge badge-muted">ยังไม่เปิด</span></span>`;
    const on = isActive(i);
    return html`<a class="tab ${on ? 'active' : ''} ${i.locked ? 'locked' : ''}" href="${i.href}" title="${i.label}" data-locked="${i.locked ? '1' : ''}" ${i.external ? html`target="_blank" rel="noopener"` : ''} ${on ? html`aria-current="page"` : ''}>${icon(i)}<span class="lbl">${text}</span>${i.locked ? html`<i data-lucide="lock"></i>` : ''}${i.external ? html`<i data-lucide="external-link"></i>` : ''}</a>`;
  };
  // Neighbouring children with the same `section` sit together under its heading; children without one stay bare.
  const sectionsOf = (items) => {
    const out = [];
    for (const i of items) {
      const last = out[out.length - 1];
      if (last && last.name === (i.section || '')) last.items.push(i);
      else out.push({ name: i.section || '', items: [i] });
    }
    return out;
  };
  const submenu = (r) => {
    const current = r.items.some((i) => isActive(i) || i === owner);
    const open = Object.hasOwn(subs, r.parent) ? !!subs[r.parent] : current;
    const kids = (items) => items.map((i) => item(i, i.short || i.label));
    return html`<div class="sub ${open ? 'open' : ''}"><button type="button" class="tab sub-head ${current ? 'has-active' : ''}" data-sub="${r.parent}" aria-expanded="${open ? 'true' : 'false'}" title="${r.parent}"><i class="ic" data-lucide="${r.icon || 'circle'}"></i><span class="lbl">${r.parent}</span><span class="caret" aria-hidden="true"></span></button>
      <div class="sub-items" ${open ? '' : html`hidden`}>${sectionsOf(r.items).map((s) => (s.name
    ? html`<div class="sub-sec" role="group" aria-label="${s.name}"><div class="sub-sec-h" aria-hidden="true">${s.name}</div>${kids(s.items)}</div>`
    : kids(s.items)))}</div></div>`;
  };
  // Search results stay a flat list with full labels.
  const rowsOf = (items) => {
    const rows = [];
    for (const i of items) {
      const last = rows[rows.length - 1];
      if (!i.parent || filter) rows.push(i);
      else if (last && last.items && last.parent === i.parent) last.items.push(i);
      else rows.push({ parent: i.parent, icon: i.parentIcon, items: [i] });
    }
    return rows;
  };
  return html`<div class="side-search"><input id="menu-search" type="search" placeholder="ค้นหาเมนู" aria-label="ค้นหาเมนู" value="${filter}" autocomplete="off"></div>
    ${visible.map((g) => html`<div class="grp">${g.group}</div>${g.items.length ? rowsOf(g.items).map((r) => (r.items ? submenu(r) : item(r))) : html`<div class="nav-empty">ไม่พบเมนู</div>`}`)}`;
}

const menuHtml = () => menuHtmlFor(navFor(caps()), menuHashFor(globalThis.location?.hash), menuFilter, subState);
const hasIcons = () => true; // the icon set ships with the app (icons.js)

function setDrawer(open) {
  document.body.classList.toggle('side-open', open);
  document.getElementById('menu-toggle')?.setAttribute('aria-expanded', String(open));
}

function safeStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function toggleCollapsed() {
  if (!hasIcons()) return; // icons-only menu would be blank
  const on = !document.body.classList.contains('collapsed');
  document.body.classList.toggle('collapsed', on);
  writeCollapsed(safeStorage(), on);
}

function syncLocation() {
  const crumb = document.getElementById('crumb');
  if (crumb) crumb.innerHTML = crumbHtml().toString();
  const title = pageTitle();
  document.title = title ? title + ' · IRIS' : APP_TITLE;
}

function lockedClick(href) {
  if (!getSession()) globalThis.location.hash = '#/login?returnTo=' + encodeURIComponent(href);
  else toast('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้', 'error');
}

function openUnmaskModal() {
  openModal({
    title: 'ขอเปิดข้อมูลชื่อและเลขบัตร',
    bodyHtml: '<form id="unmask-form"><label for="unmask-reason">เหตุผลในการเปิดข้อมูล (จำเป็น)</label><textarea id="unmask-reason" required maxlength="200" rows="3" aria-describedby="unmask-reason-hint"></textarea><p id="unmask-reason-hint" class="muted">ห้ามใส่ชื่อหรือเลขบัตรผู้ป่วยในเหตุผล</p><p class="muted">ระบบจะเปิดข้อมูลเป็นเวลา 15 นาทีและบันทึกประวัติการใช้งาน</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="submit" class="btn btn-primary">เปิดข้อมูล</button></div><p class="form-error" role="alert"></p></form>',
    onMount(box, close) {
      box.querySelector('[data-close]').addEventListener('click', close);
      const form = box.querySelector('form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const reason = box.querySelector('textarea').value.trim();
        const err = box.querySelector('.form-error');
        if (!reason) { err.textContent = 'กรุณาระบุเหตุผล'; return; }
        const submit = form.querySelector('[type=submit]');
        if (submit.disabled) return;
        submit.disabled = true;
        err.textContent = '';
        try {
          await api('auth.unmask', { reason }); // api.js tracks meta.unmaskUntil and emits unmask-changed
          close();
        } catch (ex) {
          err.textContent = ex?.message || 'ขอเปิดข้อมูลไม่สำเร็จ กรุณาลองใหม่';
          submit.disabled = false;
        }
      });
    },
  });
}

async function logout() {
  try { await api('auth.logout'); } catch { /* ignore: always clear locally */ }
  clearSession();
  emit('unmask-changed', { unmaskUntil: null }); // the grant went with the session; lets app.js reset its masked state
  refreshShell();
  globalThis.location.hash = '#/';
}

let dmisItems = null; // dmis.codes -> palette items, loaded once per page load; stays null when unavailable

async function loadDmisItems() {
  if (dmisItems || !hasCap('view.summary')) return;
  try { dmisItems = dmisPaletteItems(await api('dmis.codes', {})); } catch { /* menu-only palette; no toast */ }
}

async function openCmdk() {
  await loadDmisItems();
  const onPick = (it) => {
    if (it.locked) lockedClick(it.href);
    else globalThis.location.hash = it.href;
  };
  const remote = hasCap('view.individual') ? async (q) => dmisRemoteResults(await api('dmis.search', { q })) : undefined;
  openPalette([...searchIndex(caps()), ...(dmisItems || [])], onPick, { remote });
}

function bindTopbar() {
  const $ = (id) => document.getElementById(id);
  $('fy')?.addEventListener('change', (e) => { setFy(Number(e.target.value)); emit('fy-changed', { fy: Number(e.target.value) }); });
  $('cmdk')?.addEventListener('click', openCmdk);
  bindPdpa();
  $('logout')?.addEventListener('click', logout);
  $('menu-toggle')?.addEventListener('click', () => setDrawer(!document.body.classList.contains('side-open')));
}

function bindMenu() {
  const input = document.getElementById('menu-search');
  input?.addEventListener('input', () => {
    menuFilter = input.value;
    const pos = input.selectionStart;
    renderMenu();
    const again = document.getElementById('menu-search');
    again.focus();
    again.setSelectionRange(pos, pos);
  });
}

// Bound once on #menu in renderShell: #menu outlives every renderMenu (only its innerHTML is replaced),
// so binding it per render would run this once per past render on a single click.
function onMenuClick(e) {
  const head = e.target.closest('button.sub-head');
  if (head) {
    const open = head.getAttribute('aria-expanded') !== 'true';
    subState[head.dataset.sub] = open;
    head.setAttribute('aria-expanded', String(open));
    head.parentElement.classList.toggle('open', open);
    head.nextElementSibling.hidden = !open;
    return;
  }
  const a = e.target.closest('a.tab');
  if (!a) return;
  if (a.dataset.locked) { e.preventDefault(); lockedClick(a.getAttribute('href')); }
  setDrawer(false);
}

function renderTopbar() {
  document.getElementById('topbar').innerHTML = topbarHtml().toString();
  bindTopbar();
  createIcons();
}
function renderMenu() {
  document.getElementById('menu').innerHTML = menuHtml().toString();
  bindMenu();
  createIcons();
}

export function refreshShell() {
  if (!rootEl) return;
  const fy = currentFy();
  if (fy !== null && getFy() !== fy) setFy(fy);
  const typing = document.activeElement?.id === 'menu-search'; // the hub's answers arrive while the page is in use
  renderTopbar();
  renderMenu();
  if (typing) document.getElementById('menu-search')?.focus();
  syncLocation();
  syncHelpbot(cfg); // IRIS: the button for the roles meta.config enables; another user or logout clears the chat
}

function updatePdpa() {
  const el = document.getElementById('pdpa');
  if (el) el.textContent = pdpaText();
}

let initialized = false;

// Global listeners and the countdown are registered exactly once.
function initOnce() {
  if (initialized) return;
  initialized = true;
  bus.addEventListener('online', (e) => {
    online = !!e.detail?.online;
    const el = document.getElementById('online');
    if (el) { el.textContent = online ? '● ออนไลน์' : '● ออฟไลน์'; el.className = 'badge ' + (online ? 'badge-ok' : 'badge-error'); }
  });
  bus.addEventListener('unmask-changed', () => renderPdpa());
  // A page asks for another fiscal year (bus.js selectFy): only one the filter offers, stored and shown as if picked there.
  bus.addEventListener('fy-select', (e) => {
    const fy = Number(e.detail?.fy);
    if (!fyOptions().includes(fy)) return;
    setFy(fy);
    const sel = document.getElementById('fy');
    if (sel) sel.value = String(fy);
    if (e.detail?.remount !== false) emit('fy-changed', { fy });
  });
  bus.addEventListener('auth-required', (e) => {
    clearSession(); // api.js has already cleared it; repeated so the order below never depends on the emitter
    emit('unmask-changed', { unmaskUntil: null });
    const returnTo = e.detail?.returnTo || '#/';
    if (String(returnTo).startsWith('#/login')) return;
    globalThis.location.hash = '#/login?returnTo=' + encodeURIComponent(returnTo);
    toast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง', 'error');
    refreshShell();
  });
  globalThis.addEventListener('hashchange', () => {
    for (const k of Object.keys(subState)) if (!subState[k]) delete subState[k]; // a closed submenu reopens when its page is entered
    renderMenu(); syncLocation(); setDrawer(false);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdk(); }
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleCollapsed(); }
    else if (e.key === 'Escape' && document.body.classList.contains('side-open')) setDrawer(false);
  });
  setInterval(() => {
    if (getUnmaskUntil() && unmaskRemainingSec() === 0) { setUnmaskUntil(null); emit('unmask-changed', { unmaskUntil: null }); return; }
    updatePdpa();
  }, 1000);
}

export function renderShell(root) {
  rootEl = root;
  root.innerHTML = html`<a class="skip-link" href="#content">ข้ามไปยังเนื้อหาหลัก</a>
    <aside id="side" class="side">
      <a class="side-brand" href="#/" title="Intelligent Revenue Insight System · รพ.เสลภูมิ"><img class="brand-logo" src="img/logo-mark.png" alt="" width="42" height="42">
        <div class="side-txt"><b>Intelligent Revenue Insight System</b><small>รพ.เสลภูมิ</small></div></a>
      <nav id="menu" class="side-nav" aria-label="เมนูหลัก"></nav>
      <div class="side-foot"><button type="button" id="side-collapse" class="side-collapse" title="ย่อ/ขยายเมนู (Ctrl+B)" aria-label="ย่อหรือขยายเมนู"><i data-lucide="chevrons-left"></i><span class="side-txt">ย่อเมนู</span></button><a class="side-credit side-txt" href="https://iconsaga.com" target="_blank" rel="noopener">Icons by IconSaga · iconsaga.com</a></div>
    </aside>
    <div id="side-scrim" class="side-scrim"></div>
    <main class="main"><header id="topbar" class="topbar"></header><div id="content" class="wrap" tabindex="-1"></div></main><div id="iris"></div>`.toString();
  document.body.classList.toggle('no-icons', !hasIcons());
  document.body.classList.toggle('collapsed', shouldCollapse(readCollapsed(safeStorage()), hasIcons()));
  document.getElementById('menu').addEventListener('click', onMenuClick);
  document.getElementById('side-collapse').addEventListener('click', toggleCollapsed);
  document.getElementById('side-scrim').addEventListener('click', () => setDrawer(false));
  // The app routes on the hash, so the skip link moves focus itself instead of navigating to #content.
  root.querySelector('.skip-link').addEventListener('click', (e) => { e.preventDefault(); getContentEl()?.focus(); });
  refreshShell();
  initOnce();
}
