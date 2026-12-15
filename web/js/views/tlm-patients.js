import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE, monthLabelBE } from '../format.js';
import { getSession, hasCap, getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';

const PAGE_SIZE = 100;
const MAX_EXPORT_PAGES = 50;
const Q_MAX = 100;
const HEADERS = ['ID', 'CID', 'HN', 'ชื่อ - นามสกุล', 'วันที่รับบริการ', 'ขอเบิก', 'ชดเชย', 'สถานะ', 'หมายเหตุ', 'รายการ'];
const STATE_LABEL = { ERROR_C: 'ติด C', PENDING: 'รอรับชดเชย', PAID: 'ได้รับชดเชยแล้ว', UNKNOWN: 'ไม่ระบุ' };

export function paidCell(row) {
  if (row.paidState === 'PENDING') return '#N/A';
  if (row.paid === null || row.paid === undefined) return '-';
  return fmtBaht(row.paid);
}

export function statusLabel(row) {
  return row.status || STATE_LABEL[row.paidState] || STATE_LABEL.UNKNOWN;
}

const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);

export function renderPatientRows(rows) {
  return html`${rows.map((r) => html`<tr>
    <td>${dash(r.id)}</td><td>${dash(r.cid)}</td><td>${dash(r.hn)}</td><td>${dash(r.name)}</td>
    <td>${r.ymd ? fmtDateBE(r.ymd) : '-'}</td><td>${r.claim === null || r.claim === undefined ? '-' : fmtBaht(r.claim)}</td>
    <td>${paidCell(r)}</td><td>${statusLabel(r)}</td><td>${dash(r.remark)}</td><td>${dash(r.item)}</td>
  </tr>`)}`;
}

// Export cell values: BE date string, numeric claim, numeric paid / '#N/A' / ''.
function exportRow(r) {
  return [r.id ?? '', r.cid ?? '', r.hn ?? '', r.name ?? '', r.ymd ? fmtDateBE(r.ymd) : '',
    typeof r.claim === 'number' ? r.claim : '',
    r.paidState === 'PENDING' ? '#N/A' : (typeof r.paid === 'number' ? r.paid : ''),
    statusLabel(r), r.remark ?? '', r.item ?? ''];
}

const ymdToday = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10).replaceAll('-', '');
const note = (msg) => html`<div class="card" role="alert"><p>${msg}</p></div>`.toString();

export async function mount(root, { query = {} } = {}) {
  if (!getSession()) {
    root.innerHTML = html`<div class="card" role="alert"><p>กรุณาเข้าสู่ระบบเพื่อดูข้อมูลรายบุคคล</p>
      <a class="btn btn-primary" href="#/login?returnTo=%23%2Ftlm%2Fpatients">เข้าสู่ระบบ</a></div>`.toString();
    return;
  }
  if (!hasCap('view.individual')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }

  const fy = getFy() ?? currentFyBE();
  // q lives only here: it may be a full national ID and must never reach the hash/URL/history.
  const state = { month: /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : 'all', page: Math.max(1, Math.floor(Number(query.page)) || 1), q: '', total: 0, masked: true };

  root.innerHTML = html`<h1>ตรวจสอบรายชื่อผู้ป่วย TLM</h1>
    <div class="card">
      <form id="p-form" class="filters">
        <div class="field"><label for="p-month">เดือน</label><select id="p-month"><option value="all">ทุกเดือน</option></select></div>
        <div class="field"><label for="p-q">ค้นหา</label><input id="p-q" type="search" maxlength="${Q_MAX}" placeholder="ค้นหา CID / HN / ชื่อ" autocomplete="off"></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
        <button class="btn" type="button" id="p-export">ส่งออก Excel</button>
        <a class="btn" href="#/tlm">← แดชบอร์ด</a>
      </form>
      <p id="p-mask" class="muted"></p>
      <div id="p-list" aria-busy="true"><div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div><div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div></div>
      <div id="p-pager"></div>
    </div>`.toString();
  const $ = (id) => root.querySelector(id);
  const listEl = $('#p-list'), pagerEl = $('#p-pager'), maskEl = $('#p-mask'), monthEl = $('#p-month'), qEl = $('#p-q'), exportBtn = $('#p-export');

  const syncHash = () => {
    const p = new URLSearchParams();
    if (state.month !== 'all') p.set('month', state.month);
    if (state.page > 1) p.set('page', String(state.page));
    const qs = p.toString();
    globalThis.history?.replaceState(null, '', '#/tlm/patients' + (qs ? '?' + qs : '')); // no hashchange, so no re-mount
  };

  const params = (page) => ({ fy, month: state.month, page, q: state.q });

  const load = async () => {
    listEl.setAttribute('aria-busy', 'true');
    try {
      const { data, meta } = await api('tlm.rows', params(state.page), { withMeta: true });
      state.total = data.total || 0;
      state.masked = meta.masked !== false;
      maskEl.textContent = state.masked ? 'ข้อมูลถูกปิดบางส่วนตาม PDPA' : '';
      const pages = Math.max(1, Math.ceil(state.total / (data.pageSize || PAGE_SIZE)));
      listEl.innerHTML = (data.rows || []).length
        ? html`<div class="table-wrap"><table><thead><tr>${HEADERS.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${renderPatientRows(data.rows)}</tbody></table></div>`.toString()
        : '<p class="muted">ยังไม่มีข้อมูล</p>';
      pagerEl.innerHTML = html`<div class="pager"><button class="btn" type="button" data-pg="-1" ${state.page > 1 ? '' : raw('disabled')}>ก่อนหน้า</button>
        <span>หน้า ${fmtNum(state.page)} / ${fmtNum(pages)}</span>
        <button class="btn" type="button" data-pg="1" ${state.page < pages ? '' : raw('disabled')}>ถัดไป</button></div>`.toString();
    } catch (err) {
      listEl.innerHTML = html`<div class="card error-box" role="alert">${err.message || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
      pagerEl.innerHTML = '';
    }
    listEl.removeAttribute('aria-busy');
  };

  pagerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled) return;
    state.page = Math.max(1, state.page + Number(b.dataset.pg));
    syncHash(); load();
  });
  $('#p-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.q = qEl.value.trim().slice(0, Q_MAX);
    state.month = monthEl.value;
    state.page = 1;
    syncHash(); load();
  });

  exportBtn.addEventListener('click', async () => {
    exportBtn.disabled = true;
    try {
      const pages = [];
      let totalPages = 1;
      for (let p = 1; p <= totalPages; p++) {
        const r = await api('tlm.rows', params(p), { withMeta: true });
        totalPages = Math.ceil((r.data.total || 0) / (r.data.pageSize || PAGE_SIZE));
        if (totalPages > MAX_EXPORT_PAGES) { toast('ข้อมูลมากเกินไป กรุณากรองให้แคบลง', 'error'); return; }
        pages.push(r);
      }
      const rows = pages.flatMap((p) => p.data.rows || []);
      const masked = !pages.some((p) => p.meta.masked === false);
      await api('audit.export', { module: 'tlm', rowCount: rows.length, masked }); // audit first: no file without a record
      exportXlsx(`tlm-${fy}-${state.month}-${ymdToday()}.xlsx`, HEADERS, rows.map(exportRow));
    } catch (err) {
      toast(err.message || 'ส่งออกไม่สำเร็จ', 'error');
    } finally {
      exportBtn.disabled = false;
    }
  });

  load();
  api('tlm.summary', { fy }).then((d) => {
    monthEl.innerHTML = html`<option value="all">ทุกเดือน</option>${(d.monthOptions || []).map((m) =>
      html`<option value="${m}" ${m === state.month ? raw('selected') : ''}>${monthLabelBE(m)}</option>`)}`.toString();
    monthEl.value = state.month;
  }).catch(() => { /* month filter stays at 'ทุกเดือน'; the list shows its own error */ });
}
