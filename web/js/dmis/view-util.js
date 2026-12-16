import { html } from '../html.js';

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

export const noteBox = (msg) => html`<div class="card" role="alert"><p>${msg}</p></div>`.toString();

export const loginBox = (returnHash) => html`<div class="card" role="alert"><p>กรุณาเข้าสู่ระบบเพื่อดูข้อมูลรายบุคคล</p>
  <a class="btn btn-primary" href="${'#/login?returnTo=' + encodeURIComponent(returnHash)}">เข้าสู่ระบบ</a></div>`.toString();
