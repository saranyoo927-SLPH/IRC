import { html } from './html.js';
import { bus } from './bus.js';
import { api } from './api.js';
import { navFor, searchIndex } from './nav.js';
import { searchItems, openPalette } from './ui/cmdk.js';
import { dmisPaletteItems, dmisRemoteResults } from './dmis/palette.js';
import { openModal } from './ui/modal.js';
import { toast } from './ui/toast.js';
import {
  getSession, clearSession, hasCap, getFy, setFy, getUnmaskUntil, setUnmaskUntil, unmaskRemainingSec,
} from './session.js';

const ROLE_TH = { VIEWER: 'ผู้ดู', EXECUTIVE: 'ผู้บริหาร', AUDITOR: 'ผู้ตรวจสอบเวชระเบียน', CLAIM_STAFF: 'เจ้าหน้าที่ประกัน', ADMIN: 'ผู้ดูแลระบบ' };
const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

let cfg = null; // meta.config result, or null when unavailable
let online = true;
let menuFilter = '';
let rootEl = null;

export function setShellConfig(c) { cfg = c; }
export function getContentEl() { return document.getElementById('content'); }

const caps = () => getSession()?.caps ?? ['view.summary'];

function fyOptions() {
  if (cfg?.fyOptions?.length) return cfg.fyOptions;
  const fy = getFy();
  return fy ? [fy] : [];
}

function currentFy() {
  const opts = fyOptions();
  const stored = getFy();
  if (stored !== null && opts.includes(stored)) return stored;
  return cfg?.currentFy ?? opts[0] ?? null;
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

function topbarHtml() {
  const sess = getSession();
  const opts = fyOptions();
  const fy = currentFy();
  const fySel = html`<select id="fy" aria-label="ปีงบประมาณ" ${opts.length ? '' : 'disabled'}>${opts.map((o) => html`<option value="${o}" ${o === fy ? 'selected' : ''}>ปีงบ ${o}</option>`)}</select>`;
  const user = sess?.user
    ? html`<span class="user"><a href="#/account" class="user-link">${sess.user.displayName} · ${ROLE_TH[sess.user.role] ?? sess.user.role}</a><button type="button" id="logout" class="btn btn-ghost">ออก</button></span>`
    : html`<a class="btn btn-primary" href="#/login">เข้าสู่ระบบ</a>`;
  return html`<button type="button" id="menu-toggle" class="btn btn-ghost" aria-label="เมนู" aria-expanded="false"><i data-lucide="menu"></i></button>
    <a class="brand" href="#/"><img class="brand-logo" src="img/logo-mark.png" alt="" width="34" height="34"><span>Intelligence Revenue Center <small>· รพ.เสลภูมิ</small></span></a>
    <div class="top-actions">${fySel}
      <button type="button" id="cmdk" class="btn btn-ghost"><i data-lucide="search"></i> ค้นหา <kbd>Ctrl+K</kbd></button>
      <span id="online" class="badge ${online ? 'badge-ok' : 'badge-error'}">${online ? '● ออนไลน์' : '● ออฟไลน์'}</span>
      ${pdpaHtml()}${user}</div>`;
}

function menuHtml() {
  const groups = navFor(caps());
  const visible = menuFilter
    ? [{ group: 'ผลการค้นหา', items: searchItems(groups.flatMap((g) => g.items).map((i) => ({ ...i, keywords: [] })), menuFilter) }]
    : groups;
  const active = globalThis.location?.hash || '#/';
  const item = (i) => {
    if (i.soon) return html`<li><span class="nav-item nav-soon">${i.label} <span class="badge badge-muted">ยังไม่เปิด</span></span></li>`;
    const isActive = !i.external && (i.href === '#/' ? active === '#/' || active === '#' || active === '' : active.split('?')[0] === i.href);
    return html`<li><a class="nav-item ${isActive ? 'active' : ''} ${i.locked ? 'locked' : ''}" href="${i.href}" data-locked="${i.locked ? '1' : ''}" ${i.external ? html`target="_blank" rel="noopener"` : ''} ${isActive ? 'aria-current="page"' : ''}>${i.label}${i.locked ? html` <i data-lucide="lock"></i>` : ''}${i.external ? html` <i data-lucide="external-link"></i>` : ''}</a></li>`;
  };
  return html`<input id="menu-search" type="search" placeholder="ค้นหาเมนู" aria-label="ค้นหาเมนู" value="${menuFilter}" autocomplete="off">
    ${visible.map((g) => html`<div class="nav-group"><h3>${g.group}</h3><ul>${g.items.length ? g.items.map(item) : html`<li class="nav-empty">ไม่พบเมนู</li>`}</ul></div>`)}`;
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
  $('menu-toggle')?.addEventListener('click', () => {
    const open = rootEl.classList.toggle('menu-open');
    $('menu-toggle').setAttribute('aria-expanded', String(open));
  });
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
  document.getElementById('menu')?.addEventListener('click', (e) => {
    const a = e.target.closest('a.nav-item');
    if (!a) return;
    if (a.dataset.locked) { e.preventDefault(); lockedClick(a.getAttribute('href')); }
    rootEl.classList.remove('menu-open');
  });
}

function renderTopbar() {
  document.getElementById('topbar').innerHTML = topbarHtml().toString();
  bindTopbar();
  globalThis.lucide?.createIcons();
}
function renderMenu() {
  document.getElementById('menu').innerHTML = menuHtml().toString();
  bindMenu();
  globalThis.lucide?.createIcons();
}

export function refreshShell() {
  if (!rootEl) return;
  const fy = currentFy();
  if (fy !== null && getFy() !== fy) setFy(fy);
  renderTopbar();
  renderMenu();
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
  bus.addEventListener('auth-required', (e) => {
    clearSession(); // api.js has already cleared it; repeated so the order below never depends on the emitter
    emit('unmask-changed', { unmaskUntil: null });
    const returnTo = e.detail?.returnTo || '#/';
    if (String(returnTo).startsWith('#/login')) return;
    globalThis.location.hash = '#/login?returnTo=' + encodeURIComponent(returnTo);
    toast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง', 'error');
    refreshShell();
  });
  globalThis.addEventListener('hashchange', () => { renderMenu(); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdk(); }
  });
  setInterval(() => {
    if (getUnmaskUntil() && unmaskRemainingSec() === 0) { setUnmaskUntil(null); emit('unmask-changed', { unmaskUntil: null }); return; }
    updatePdpa();
  }, 1000);
}

export function renderShell(root) {
  rootEl = root;
  root.innerHTML = '<header id="topbar" class="topbar"></header><nav id="menu" class="menu" aria-label="เมนูหลัก"></nav><main id="content" class="content" tabindex="-1"></main>';
  refreshShell();
  initOnce();
}
