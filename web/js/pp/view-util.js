import { html } from '../html.js';
import { monthLabelBE } from '../format.js';
import { ppEmptyText, settingsHref } from './model.js';

export const dash = (v) => (v === null || v === undefined || v === '' ? '—' : v);
export const monthName = (k) => { const l = monthLabelBE(k); return l === '—' ? String(k || '—') : l; };

// A list page with no slot yet: why, and for an admin whose FY has no files, the link the dashboard shows too.
export function emptyStateHtml(empty, fy, caps) {
  const href = settingsHref(empty, caps);
  return html`<p class="muted">${ppEmptyText(empty, fy)}</p>${href ? html`<p><a class="btn" href="${href}">ตั้งค่า PP Claim</a></p>` : ''}`.toString();
}

// Refills a filter <select> from server facets, keeping the current selection even when it is not in the list.
export function setFacet(el, values, labeler) {
  const cur = el.value;
  const list = [...new Set([...(values || []), ...(cur ? [cur] : [])])];
  el.innerHTML = html`<option value="">ทั้งหมด</option>${list.map((v) => html`<option value="${v}">${labeler(v)}</option>`)}`.toString();
  el.value = cur;
}
