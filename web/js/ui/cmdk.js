import { html, esc } from '../html.js';
import { createIcons } from '../icons.js';
import { isHttpUrl } from '../nav.js';

export function searchItems(items, q) {
  const needle = String(q ?? '').trim().toLowerCase();
  if (!needle) return items.slice();
  return items.filter((it) => [it.label, ...(it.keywords || [])].some((s) => String(s).toLowerCase().includes(needle)));
}

const REMOTE_MIN_LEN = 4;
const REMOTE_DELAY_MS = 350;

// Pure debounce/stale-drop controller for the optional remote search; timers are injectable for tests.
// state(): { status: 'idle'|'loading'|'done'|'error', items }
export function createSearchController({ remote, onUpdate, schedule = setTimeout, cancel = clearTimeout, delay = REMOTE_DELAY_MS, minLen = REMOTE_MIN_LEN }) {
  let st = { status: 'idle', items: [] };
  let timer = null;
  let ticket = 0;
  const set = (next) => { st = next; onUpdate?.(st); };
  return {
    state: () => st,
    input(q) {
      if (timer !== null) { cancel(timer); timer = null; }
      ticket += 1; // anything still in flight is now stale
      if (st.status !== 'idle' || st.items.length) set({ status: 'idle', items: [] });
      const query = String(q ?? '').trim();
      if (typeof remote !== 'function' || query.length < minLen) return;
      const mine = ticket;
      timer = schedule(() => {
        timer = null;
        set({ status: 'loading', items: [] });
        let p;
        try { p = Promise.resolve(remote(query)); } catch (err) { p = Promise.reject(err); }
        p.then(
          (items) => { if (mine === ticket) set({ status: 'done', items: Array.isArray(items) ? items : [] }); },
          () => { if (mine === ticket) set({ status: 'error', items: [] }); },
        );
      }, delay);
    },
    dispose() { if (timer !== null) cancel(timer); timer = null; ticket += 1; },
  };
}

// Rows to draw: menu results first, then the DMIS heading with remote items, or a status message.
export function composeRows(menu, remoteState) {
  const rows = menu.map((item) => ({ type: 'item', item }));
  const { status, items } = remoteState;
  if (status === 'error') rows.push({ type: 'msg', text: 'ค้นหาไม่สำเร็จ' });
  else if (status === 'loading') rows.push({ type: 'msg', text: 'กำลังค้นหา…' });
  else if (items.length) {
    rows.push({ type: 'heading', text: 'ข้อมูล DMIS' });
    for (const item of items) rows.push({ type: 'item', item });
  }
  return rows;
}

let openEl = null;

// onPick(item) is called for non-external items; external ones open in a new tab here.
// opts.remote(q) -> Promise<item[]> adds DMIS results (see createSearchController).
export function openPalette(items, onPick, { remote } = {}) {
  if (openEl) return;
  const el = document.createElement('div');
  el.className = 'overlay';
  el.innerHTML = html`<div class="cmdk" role="dialog" aria-modal="true" aria-label="ค้นหา">
    <input class="cmdk-input" type="text" placeholder="ค้นหาเมนู… (↑↓ เลือก, Enter เปิด, Esc ปิด)" aria-label="ค้นหาเมนู" autocomplete="off">
    <ul class="cmdk-list" role="listbox"></ul></div>`.toString();
  document.body.append(el);
  openEl = el;
  const input = el.querySelector('input');
  const list = el.querySelector('ul');
  let results = []; // selectable items only: menu results, then remote ones
  let idx = 0;
  const ctl = createSearchController({ remote, onUpdate: () => draw() });
  const draw = () => {
    const rows = composeRows(searchItems(items, input.value), ctl.state());
    results = rows.filter((r) => r.type === 'item').map((r) => r.item);
    idx = Math.min(idx, Math.max(0, results.length - 1));
    let n = 0;
    list.innerHTML = rows.length
      ? rows.map((r) => {
        if (r.type === 'heading') return `<li class="cmdk-heading" role="presentation">${esc(r.text)}</li>`;
        if (r.type === 'msg') return `<li class="cmdk-empty" role="status">${esc(r.text)}</li>`;
        const i = n++;
        return `<li role="option" data-i="${i}" class="cmdk-item${i === idx ? ' active' : ''}">${esc(r.item.label)}${r.item.locked ? ' <i data-lucide="lock"></i>' : ''}${r.item.external ? ' <i data-lucide="external-link"></i>' : ''}</li>`;
      }).join('')
      : '<li class="cmdk-empty">ไม่พบเมนูที่ค้นหา</li>';
    createIcons();
  };
  const close = () => { ctl.dispose(); el.remove(); openEl = null; document.removeEventListener('keydown', onKey, true); };
  const pick = (r) => {
    if (!r) return;
    close();
    if (r.external && !r.locked) { if (isHttpUrl(r.href)) globalThis.open(r.href, '_blank', 'noopener'); }
    else onPick(r);
  };
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(results.length - 1, idx + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(results[idx]); }
  }
  document.addEventListener('keydown', onKey, true);
  input.addEventListener('input', () => { idx = 0; ctl.input(input.value); draw(); });
  list.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) pick(results[Number(li.dataset.i)]); });
  el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  draw();
  input.focus();
}
