import { html, raw } from '../html.js';

export const PAGE_SIZE = 100;
export const MAX_EXPORT_PAGES = 50;

// Fetches every page of one frozen filter snapshot. Throws before fetching further pages when there are too many.
export async function collectAllPages(apiFn, action, snap, { maxPages = MAX_EXPORT_PAGES } = {}) {
  const fetchPage = (page) => apiFn(action, { ...snap, page }, { withMeta: true });
  const first = await fetchPage(1);
  const totalPages = Math.max(1, Math.ceil((first.data.total || 0) / (first.data.pageSize || PAGE_SIZE)));
  if (totalPages > maxPages) throw new Error('ข้อมูลมากเกินไป กรุณากรองให้แคบลง');
  const pages = [first];
  for (let p = 2; p <= totalPages; p++) pages.push(await fetchPage(p));
  return { rows: pages.flatMap((p) => p.data.rows || []), masked: !pages.some((p) => p.meta?.masked === false), total: first.data.total || 0 };
}

// One page of a list already held in the browser. An out-of-range page is clamped.
export function pageSlice(rows, page, size = PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(pages, Math.max(1, Math.floor(Number(page)) || 1));
  return { rows: rows.slice((p - 1) * size, p * size), page: p, pages };
}

export const pagerHtml = (page, pages) => html`<div class="pager"><button class="btn" type="button" data-pg="-1" ${page > 1 ? '' : raw('disabled')}>ก่อนหน้า</button>
  <span>หน้า ${page.toLocaleString('th-TH')} / ${pages.toLocaleString('th-TH')}</span>
  <button class="btn" type="button" data-pg="1" ${page < pages ? '' : raw('disabled')}>ถัดไป</button></div>`.toString();

export const noteBox = (msg) => html`<div class="card" role="alert"><p>${msg}</p></div>`.toString();

export const loginBox = (returnHash) => html`<div class="card" role="alert"><p>กรุณาเข้าสู่ระบบเพื่อดูข้อมูลรายบุคคล</p>
  <a class="btn btn-primary" href="${'#/login?returnTo=' + encodeURIComponent(returnHash)}">เข้าสู่ระบบ</a></div>`.toString();
