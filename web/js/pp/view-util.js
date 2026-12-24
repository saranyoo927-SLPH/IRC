import { html } from '../html.js';
import { hasCap } from '../session.js';
import { selectFy } from '../bus.js';
import { ppEmptyText, emptyHref, monthName } from './model.js';

export { monthName };
export const dash = (v) => (v === null || v === undefined || v === '' ? '—' : v);

// The capabilities of the signed-in user that decide the empty state's link (emptyHref).
export const emptyCaps = () => ['admin', 'pp.import'].filter((c) => hasCap(c));

const EMPTY_LINK_TEXT = { '#/import': 'ไปศูนย์นำเข้าไฟล์', '#/pp/settings': 'ตั้งค่า PP Claim' };

// A PP page with no slot yet (the dashboard and the list pages): why, the link that fixes it for this user, and the
// other FYs that hold data (the answer's dataFys), each with a button that opens this page for it (bindFyHints).
export function emptyStateHtml(empty, fy, caps, dataFys = []) {
  const href = emptyHref(empty, caps);
  const fys = otherFys(dataFys, fy);
  return html`<p class="muted">${ppEmptyText(empty, fy)}</p>${href ? html`<p><a class="btn" href="${href}">${EMPTY_LINK_TEXT[href]}</a></p>` : ''}${
    fys.length ? html`<p>มีข้อมูลนำเข้าในปีงบ ${fys.join(', ')}</p><p>${fys.map((y) => html`<button type="button" class="btn" data-pp-fy="${y}">ดูปีงบ ${y}</button>`)}</p>` : ''}`.toString();
}

// The FYs of a dataFys answer worth a button: whole years other than the one shown, once each.
const otherFys = (list, fy) => [...new Set((Array.isArray(list) ? list : []).filter((y) => Number.isInteger(y) && y > 0 && y !== Number(fy)))];

// One click listener on a page's root for the buttons of emptyStateHtml: it asks the shell for that FY (selectFy),
// which shows it in the year filter and mounts the page again. Bind once per mount.
export function bindFyHints(root) {
  root.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('button[data-pp-fy]');
    if (btn) selectFy(Number(btn.dataset.ppFy));
  });
}

// Refills a filter <select> from server facets, keeping the current selection even when it is not in the list.
export function setFacet(el, values, labeler) {
  const cur = el.value;
  const list = [...new Set([...(values || []), ...(cur ? [cur] : [])])];
  el.innerHTML = html`<option value="">ทั้งหมด</option>${list.map((v) => html`<option value="${v}">${labeler(v)}</option>`)}`.toString();
  el.value = cur;
}
