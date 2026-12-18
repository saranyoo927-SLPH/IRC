import { esc } from '../html.js';

// openModal({title, bodyHtml, onMount(box, close), focus}) -> close(). bodyHtml must be built with html``/esc.
// focus: 'title' focuses the heading instead of the first control, for long read-only dialogs whose only
// control sits at the bottom: focusing it would open the dialog scrolled down, past its title and content.
export function openModal({ title, bodyHtml, onMount, focus }) {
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
  if (focus === 'title') {
    const h = box.querySelector('h2');
    h.tabIndex = -1;
    h.focus();
  } else {
    box.querySelector('input,textarea,button,select')?.focus();
  }
  return close;
}
