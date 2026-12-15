import { esc } from '../html.js';

// openModal({title, bodyHtml, onMount(box, close)}) -> close(). bodyHtml must be built with html``/esc.
export function openModal({ title, bodyHtml, onMount }) {
  const prev = document.activeElement;
  const el = document.createElement('div');
  el.className = 'overlay';
  el.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><div class="modal-body">${bodyHtml}</div></div>`;
  document.body.append(el);
  const close = () => {
    el.remove();
    document.removeEventListener('keydown', onKey, true);
    prev?.focus?.();
  };
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); close(); } }
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  const box = el.querySelector('.modal');
  onMount?.(box, close);
  box.querySelector('input,textarea,button,select')?.focus();
  return close;
}
