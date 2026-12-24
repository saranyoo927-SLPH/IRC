import { html } from '../html.js';
import { monthLabelBE } from '../format.js';
import { hasCap } from '../session.js';
import { ppEmptyText, emptyHref } from './model.js';

export const dash = (v) => (v === null || v === undefined || v === '' ? '—' : v);
export const monthName = (k) => { const l = monthLabelBE(k); return l === '—' ? String(k || '—') : l; };

// The capabilities of the signed-in user that decide the empty state's link (emptyHref).
export const emptyCaps = () => ['admin', 'pp.import'].filter((c) => hasCap(c));

const EMPTY_LINK_TEXT = { '#/import': 'ไปศูนย์นำเข้าไฟล์', '#/pp/settings': 'ตั้งค่า PP Claim' };

// A PP page with no slot yet (the dashboard and the list pages): why, and the link that fixes it for this user.
export function emptyStateHtml(empty, fy, caps) {
  const href = emptyHref(empty, caps);
  return html`<p class="muted">${ppEmptyText(empty, fy)}</p>${href ? html`<p><a class="btn" href="${href}">${EMPTY_LINK_TEXT[href]}</a></p>` : ''}`.toString();
}

// Refills a filter <select> from server facets, keeping the current selection even when it is not in the list.
export function setFacet(el, values, labeler) {
  const cur = el.value;
  const list = [...new Set([...(values || []), ...(cur ? [cur] : [])])];
  el.innerHTML = html`<option value="">ทั้งหมด</option>${list.map((v) => html`<option value="${v}">${labeler(v)}</option>`)}`.toString();
  el.value = cur;
}
