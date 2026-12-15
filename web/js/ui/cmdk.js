import { html, esc } from '../html.js';
import { isHttpUrl } from '../nav.js';

export function searchItems(items, q) {
  const needle = String(q ?? '').trim().toLowerCase();
  if (!needle) return items.slice();
  return items.filter((it) => [it.label, ...(it.keywords || [])].some((s) => String(s).toLowerCase().includes(needle)));
}

let openEl = null;

// onPick(item) is called for non-external items; external ones open in a new tab here.
export function openPalette(items, onPick) {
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
  let results = [];
  let idx = 0;
  const draw = () => {
    results = searchItems(items, input.value);
    idx = Math.min(idx, Math.max(0, results.length - 1));
    list.innerHTML = results.length
      ? results.map((r, i) => `<li role="option" data-i="${i}" class="cmdk-item${i === idx ? ' active' : ''}">${esc(r.label)}${r.locked ? ' <i data-lucide="lock"></i>' : ''}${r.external ? ' <i data-lucide="external-link"></i>' : ''}</li>`).join('')
      : '<li class="cmdk-empty">ไม่พบเมนูที่ค้นหา</li>';
    globalThis.lucide?.createIcons();
  };
  const close = () => { el.remove(); openEl = null; document.removeEventListener('keydown', onKey, true); };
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
  input.addEventListener('input', () => { idx = 0; draw(); });
  list.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) pick(results[Number(li.dataset.i)]); });
  el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  draw();
  input.focus();
}
