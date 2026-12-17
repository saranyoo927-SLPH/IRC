import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap, getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { pageHead } from '../ui/page.js';
import { loginBox, noteBox, PAGE_SIZE } from '../dmis/view-util.js';

export const CHART_Q_MAX = 40;
const Q_MAX = CHART_Q_MAX;
const STATUSES = [['all', 'ทั้งหมด'], ['overdue', 'เกินกำหนด'], ['sent', 'ส่งแล้ว'], ['waiting', 'รอส่ง']];
const BADGE = { sent: 'badge-ok', overdue: 'badge-error', waiting: 'badge-warn' };
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);

// Hint under the search box: the backend matches HN/AN only; a hidden HN needs the whole value.
export const chartSearchHint = (masked) => (masked ? 'ค้นหาด้วย AN หรือ HN เต็ม (ขณะข้อมูลถูกปิด HN ต้องพิมพ์ให้ครบ)' : 'ค้นหาด้วย HN หรือ AN');

// Empty-list text: a filter or search that matches nothing is not the same as no data at all.
export const chartEmptyText = (s) => (s.q || s.status !== 'all' || s.month !== 'all' ? 'ไม่พบข้อมูลตามเงื่อนไขที่เลือก' : 'ยังไม่มีข้อมูล');

export function chartRowsHtml(rows) {
  return html`${rows.map((r) => html`<tr>
    <td>${dash(r.an)}</td><td>${dash(r.hn)}</td><td>${dash(r.name)}</td><td>${dash(r.cid)}</td>
    <td>${dash(r.admitDate)}</td><td>${dash(r.dcDate)}</td><td>${dash(r.dueDate)}</td>
    <td><span class="badge ${BADGE[r.state] || 'badge-muted'}">${dash(r.statusText)}</span></td>
    <td>${Number(r.lateDays) > 0 ? fmtNum(r.lateDays) : '-'}</td>
  </tr>`)}`;
}

export async function mount(root, { query = {} } = {}) {
  if (!getSession()) { root.innerHTML = loginBox('#/chart/patients'); return; }
  if (!hasCap('view.individual')) { root.innerHTML = noteBox('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }

  const fy = getFy() ?? currentFyBE();
  // q lives only here (never the hash/URL/history): it may be a full HN.
  const state = { month: 'all', status: STATUSES.some(([k]) => k === query.status) ? query.status : 'all', page: Math.max(1, Math.floor(Number(query.page)) || 1), q: '' };

  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: `รายชื่อผู้ป่วย IP · ปีงบ ${fy}`, desc: 'สถานะการส่งชาร์ตรายราย',
    actions: html`<a class="btn" href="#/chart">← แดชบอร์ด</a><a class="btn" href="#/chart/report">รายงานส่งกลุ่ม LINE</a>` })}
    <div class="card">
      <form id="p-form" class="filters">
        <div class="field"><label for="p-month">เดือน</label><select id="p-month"><option value="all">ทุกเดือน</option></select></div>
        <div class="field"><label for="p-status">สถานะ</label><select id="p-status">${STATUSES.map(([k, l]) => html`<option value="${k}" ${k === state.status ? raw('selected') : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="p-q">ค้นหา</label><input id="p-q" type="search" maxlength="${Q_MAX}" placeholder="ค้นหา HN / AN" autocomplete="off" aria-describedby="p-q-hint">
          <small id="p-q-hint" class="muted">${chartSearchHint(true)}</small></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
      </form>
      <p id="p-mask" class="muted"></p>
      <div id="p-list" aria-busy="true"><div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div><div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div></div>
      <div id="p-pager"></div>
    </div>`.toString();
  const $ = (id) => root.querySelector(id);
  const listEl = $('#p-list'), pagerEl = $('#p-pager'), maskEl = $('#p-mask'), monthEl = $('#p-month'), statusEl = $('#p-status'), qEl = $('#p-q'), hintEl = $('#p-q-hint');
  const form = $('#p-form'), submitBtn = form.querySelector('button[type=submit]');
  let loadSeq = 0;
  let loading = false;

  const syncHash = () => {
    const p = new URLSearchParams();
    if (state.status !== 'all') p.set('status', state.status);
    if (state.page > 1) p.set('page', String(state.page));
    const qs = p.toString();
    globalThis.history?.replaceState(null, '', '#/chart/patients' + (qs ? '?' + qs : ''));
  };

  const load = async (clamped = false) => {
    const seq = ++loadSeq;
    loading = true;
    submitBtn.disabled = true;
    pagerEl.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    listEl.setAttribute('aria-busy', 'true');
    try {
      const { data, meta } = await api('chart.patients', { fy, month: state.month, status: state.status, q: state.q, page: state.page }, { withMeta: true });
      if (seq !== loadSeq) return;
      const total = data.total || 0;
      const pages = Math.max(1, Math.ceil(total / (data.pageSize || PAGE_SIZE)));
      if (state.page > pages && !clamped) { state.page = pages; syncHash(); return load(true); }
      const masked = meta.masked !== false;
      maskEl.textContent = masked ? 'ข้อมูลถูกปิดบางส่วนตาม PDPA' : '';
      hintEl.textContent = chartSearchHint(masked && !hasCap('view.hn'));
      listEl.innerHTML = (data.rows || []).length
        ? html`<div class="table-wrap"><table><thead><tr><th>AN</th><th>HN</th><th>ชื่อ - นามสกุล</th><th>เลขบัตร</th><th>Admit</th><th>DC</th><th>กำหนดส่ง</th><th>สถานะ</th><th>วันเกินกำหนด</th></tr></thead><tbody>${chartRowsHtml(data.rows)}</tbody></table></div>
          <p class="muted">ทั้งหมด ${fmtNum(total)} ราย</p>`.toString()
        : html`<p class="muted">${chartEmptyText(state)}</p>`.toString();
      pagerEl.innerHTML = html`<div class="pager"><button class="btn" type="button" data-pg="-1" ${state.page > 1 ? '' : raw('disabled')}>ก่อนหน้า</button>
        <span>หน้า ${fmtNum(state.page)} / ${fmtNum(pages)}</span>
        <button class="btn" type="button" data-pg="1" ${state.page < pages ? '' : raw('disabled')}>ถัดไป</button></div>`.toString();
    } catch (err) {
      if (seq !== loadSeq) return;
      listEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
      pagerEl.innerHTML = '';
    }
    loading = false;
    submitBtn.disabled = false;
    listEl.removeAttribute('aria-busy');
  };

  pagerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled || loading) return;
    state.page = Math.max(1, state.page + Number(b.dataset.pg));
    syncHash(); load();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (loading) return;
    state.q = qEl.value.trim().slice(0, Q_MAX);
    state.month = monthEl.value || 'all';
    state.status = statusEl.value || 'all';
    state.page = 1;
    syncHash(); load();
  });

  monthEl.addEventListener('change', () => { if (!loading) { state.month = monthEl.value || 'all'; state.page = 1; syncHash(); load(); } });
  statusEl.addEventListener('change', () => { if (!loading) { state.status = statusEl.value || 'all'; state.page = 1; syncHash(); load(); } });

  load();
  api('chart.summary', { fy }).then((s) => {
    const months = Array.isArray(s.months) ? s.months : [];
    monthEl.innerHTML = html`<option value="all">ทุกเดือน</option>${months.map((m) => html`<option value="${m}">${m}</option>`)}`.toString();
  }).catch(() => { /* the month filter stays at "ทุกเดือน"; the list shows its own error */ });
}
