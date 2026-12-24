import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE } from '../format.js';
import { getSession, getFy, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { openModal } from '../ui/modal.js';
import { skeletonRows } from '../auth-ui.js';
import { collectAllPages, loginBox, noteBox as note, pagerHtml } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { currentFyBE } from './home.js';
import { toCsv, downloadCsv } from '../pp/csv.js';
import { dash, monthName, setFacet, emptyStateHtml, emptyCaps, bindFyHints } from '../pp/view-util.js';
import { asOfText } from '../pp/model.js';
import { STATUS_LABEL, REF_SOURCE_LABEL, QUERY_HINT, normalizeQuery, listParams, CSV_HEADERS, csvRows, csvFilename } from '../pp/audit-model.js';

const money = (v) => (v === null || v === undefined ? '—' : fmtBaht(v));
const statusName = (s) => STATUS_LABEL[s] || dash(s);
const refName = (s) => REF_SOURCE_LABEL[s] || dash(s);
// A Krungthai-route row's paid amount is KTB money, counted in DMIS: it never shows as PP(AI).
const ppPaid = (r) => (r.route === 'ktb' ? '—' : money(r.paid));
// Only money KTB paid gets a line of its own: a KT099 (ktb-sso) row's money is collected from the SSO, and a row with
// none (waiting, missing, denied, outside the criteria) is told by its status.
const ktbPaidLine = (d) => d.route === 'ktb' && d.status !== 'ktb-sso' && Number(d.paid) > 0;

// The reason of a row; a KTB denial is followed up on the DMIS page, so its row links there.
const reasonHtml = (r) => {
  const link = r.status === 'ktb-denied' ? html`<a href="#/dmis/cases">ติดตามที่ DMIS</a>` : '';
  return r.reason ? html`${r.reason}${link ? html` ${link}` : ''}` : link || '—';
};

export function rowsHtml(rows) {
  const body = rows.map((r) => html`<tr class="svc-row" data-id="${r.id}" tabindex="0">
    <td>${r.date ? fmtDateBE(r.date) : '—'}</td><td>${dash(r.fund)}</td><td>${dash(r.service)}</td><td>${dash(r.name)}</td><td>${dash(r.hn)}</td>
    <td>${dash(r.rep)} / ${dash(r.seq)} <span class="muted">(${refName(r.refSource)})</span></td>
    <td class="num">${money(r.expected)}</td><td class="num">${ppPaid(r)}</td><td>${statusName(r.status)}</td><td>${reasonHtml(r)}</td></tr>`);
  return html`<div class="table-wrap"><table><thead><tr><th>วันที่</th><th>กองทุน</th><th>บริการ</th><th>ผู้รับบริการ</th><th>HN</th><th>REP/SEQ (ที่มา)</th>
    <th class="num">ตามสิทธิ</th><th class="num">PP(AI) ที่ได้รับ</th><th>สถานะ</th><th>เหตุผล</th></tr></thead><tbody>${body}</tbody></table></div>`.toString();
}

export function detailHtml(d) {
  const stms = (d.statements || []).map((s) => html`<tr><td>${dash(s.rep)}</td><td>${s.date ? fmtDateBE(s.date) : '—'}</td><td class="num">${money(s.pp)}</td><td class="num">${money(s.amount)}</td></tr>`);
  return html`<p><strong>${dash(d.service)}</strong> · ${dash(d.fund)} · ${d.date ? fmtDateBE(d.date) : '—'} · ${dash(d.name)} · HN ${dash(d.hn)}</p>
    <p>ตามสิทธิ ${money(d.expected)} · PP(AI) ที่ได้รับ ${ppPaid(d)} · ${statusName(d.status)}</p>
    ${ktbPaidLine(d) ? html`<p>KTB จ่าย ${money(d.paid)} (นับใน DMIS)</p>` : ''}
    ${d.reason ? html`<p>เหตุผล: ${d.reason}</p>` : ''}
    <h3>แถว Statement ที่จัดสรรให้</h3>${stms.length ? html`<div class="table-wrap"><table><thead><tr><th>REP</th><th>วันที่</th><th class="num">PP(AI)</th><th class="num">ยอดที่บริการนี้ได้รับ</th></tr></thead><tbody>${stms}</tbody></table></div>` : html`<p class="muted">ไม่มีแถว Statement</p>`}
    <h3>กฎที่ใช้</h3><p>${dash(d.rule)}</p>
    <h3>ที่มาของ REP/SEQ</h3><p>${refName(d.refSource)}</p>`.toString();
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/pp/audit'); return; }
  if (!hasCap('view.individual')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const fy = getFy() ?? currentFyBE();
  const st = { f: { fund: '', month: '', status: '', q: '' }, page: 1, total: 0, pages: 1 };
  root.innerHTML = html`${pageHead({ eyebrow: 'PP Claim', title: `ตรวจรายกองทุน/รายคน · ปีงบ ${fy}`,
    desc: 'ตรวจรายการบริการเทียบกับ Statement ตามกองทุน เดือน สถานะ หรือค้นหารายคนด้วย HN หรือเลขบัตร' })}
    <div class="card">
      <p id="a-asof" class="muted"></p>
      <form id="a-form" class="filters">
        <div class="field"><label for="a-fund">กองทุน</label><select id="a-fund"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label for="a-month">เดือน</label><select id="a-month"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label for="a-status">สถานะ</label><select id="a-status"><option value="">ทั้งหมด</option>${Object.entries(STATUS_LABEL).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></div>
        <div class="field"><label for="a-q">ค้นหา</label><input id="a-q" type="search" inputmode="search" maxlength="40" autocomplete="off" placeholder="HN หรือเลขบัตร"></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
        <button class="btn" type="button" id="a-export">ส่งออก CSV</button>
      </form>
      <p id="a-hint" class="muted" role="status" hidden>${QUERY_HINT}</p>
      <p id="a-total" class="muted" aria-live="polite"></p>
      <div id="a-list" aria-busy="true">${skeletonRows(5)}</div>
      <div id="a-pager"></div>
    </div>`.toString();
  bindFyHints(root); // the empty state's other-FY buttons
  const $ = (s) => root.querySelector(s);
  const listEl = $('#a-list'), pagerEl = $('#a-pager'), totalEl = $('#a-total'), exportBtn = $('#a-export'), hintEl = $('#a-hint'), asOfEl = $('#a-asof');
  const form = $('#a-form'), submitBtn = form.querySelector('button[type=submit]');
  const sel = { fund: $('#a-fund'), month: $('#a-month'), status: $('#a-status'), q: $('#a-q') };
  let loadSeq = 0, loading = true, exporting = false, busy = false;

  const updateButtons = () => { const off = loading || exporting || busy; submitBtn.disabled = off; exportBtn.disabled = off; };
  updateButtons();

  const load = async () => {
    const seq = ++loadSeq;
    loading = true; updateButtons();
    pagerEl.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    listEl.setAttribute('aria-busy', 'true');
    try {
      const data = await api('pp.services.list', { ...listParams(st.f, fy), page: st.page });
      if (seq !== loadSeq) return;
      asOfEl.textContent = asOfText(data.syncedAt, data.syncedBy);
      if (data.empty) {
        totalEl.textContent = ''; pagerEl.innerHTML = '';
        listEl.innerHTML = emptyStateHtml(data.empty, fy, emptyCaps(), data.dataFys);
        loading = false; updateButtons(); listEl.removeAttribute('aria-busy');
        return;
      }
      st.total = data.total || 0; st.pages = data.pages || 1;
      if (st.page > st.pages) { st.page = st.pages; loading = false; return load(); }
      setFacet(sel.fund, data.funds, (v) => v); setFacet(sel.month, data.months, monthName);
      totalEl.textContent = `พบ ${fmtNum(st.total)} รายการ`;
      listEl.innerHTML = (data.rows || []).length ? rowsHtml(data.rows) : '<p class="muted">ไม่พบรายการตามเงื่อนไขนี้</p>';
      pagerEl.innerHTML = st.pages > 1 ? pagerHtml(st.page, st.pages) : '';
    } catch (err) {
      if (seq !== loadSeq) return;
      totalEl.textContent = '';
      listEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
      pagerEl.innerHTML = '';
    }
    loading = false; updateButtons();
    listEl.removeAttribute('aria-busy');
  };

  // Reads the form; false (and a hint, no API call) when the search text is not an HN or ID number.
  const readFilters = () => {
    const raw = sel.q.value.trim();
    const q = normalizeQuery(raw);
    hintEl.hidden = !(raw && !q);
    if (raw && !q) return false;
    st.f = { fund: sel.fund.value, month: sel.month.value, status: sel.status.value, q };
    return true;
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (loading || exporting || busy) return;
    if (!readFilters()) return;
    st.page = 1; load();
  });
  pagerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled || loading || exporting || busy) return;
    st.page = Math.max(1, st.page + Number(b.dataset.pg)); load();
  });

  const openRow = async (tr) => {
    if (!tr || busy) return;
    busy = true;
    try {
      const d = await api('pp.services.get', { fy, id: tr.dataset.id });
      openModal({ title: 'รายละเอียดบริการ', bodyHtml: detailHtml(d) });
    } catch (err) { toast(err.message || 'โหลดรายละเอียดไม่สำเร็จ', 'error'); } finally { busy = false; }
  };
  listEl.addEventListener('click', (e) => { if (!e.target.closest('a')) openRow(e.target.closest('.svc-row')); });
  listEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('.svc-row')) openRow(e.target); });

  exportBtn.addEventListener('click', async () => {
    if (exporting || loading || busy) return;
    exporting = true; updateButtons();
    const snap = Object.freeze(listParams(st.f, fy));
    try {
      const { rows, masked } = await collectAllPages(api, 'pp.services.list', snap);
      await api('audit.export', { module: 'pp.services', rowCount: rows.length, masked }); // audit first: no file without a record
      downloadCsv(csvFilename(fy), toCsv(CSV_HEADERS, csvRows(rows)));
    } catch (err) { toast(err.message || 'ส่งออกไม่สำเร็จ', 'error'); } finally { exporting = false; updateButtons(); }
  });

  load();
}
