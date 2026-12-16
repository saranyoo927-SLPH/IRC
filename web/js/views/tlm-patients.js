import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE, monthLabelBE } from '../format.js';
import { getSession, hasCap, getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';
import { pageHead } from '../ui/page.js';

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

// While masked the server matches hidden fields only in full (CID 13 digits, exact HN, whole name words).
export function searchHintText(masked) {
  return masked ? 'ขณะข้อมูลถูกปิด ค้นหาด้วยเลขบัตร 13 หลักเต็ม, HN เต็ม หรือชื่อ/นามสกุลเต็มคำ' : '';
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


// Fetches every page of one frozen filter. Throws before fetching further pages when there are too many.
export async function collectExport(apiFn, filter, { maxPages = MAX_EXPORT_PAGES } = {}) {
  const snap = { fy: filter.fy, month: filter.month, q: filter.q };
  const fetchPage = (page) => apiFn('tlm.rows', { ...snap, page }, { withMeta: true });
  const first = await fetchPage(1);
  const totalPages = Math.max(1, Math.ceil((first.data.total || 0) / (first.data.pageSize || PAGE_SIZE)));
  if (totalPages > maxPages) throw new Error('ข้อมูลมากเกินไป กรุณากรองให้แคบลง');
  const pages = [first];
  for (let p = 2; p <= totalPages; p++) pages.push(await fetchPage(p));
  const rows = pages.flatMap((p) => p.data.rows || []);
  return { rows, masked: !pages.some((p) => p.meta?.masked === false), total: first.data.total || 0 };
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

  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'ตรวจสอบรายชื่อผู้ป่วย TLM', actions: html`<a class="btn" href="#/tlm">← แดชบอร์ด</a>` })}
    <div class="card">
      <form id="p-form" class="filters">
        <div class="field"><label for="p-month">เดือน</label><select id="p-month"><option value="all">ทุกเดือน</option></select></div>
        <div class="field"><label for="p-q">ค้นหา</label><input id="p-q" type="search" maxlength="${Q_MAX}" placeholder="ค้นหา CID / HN / ชื่อ" autocomplete="off" aria-describedby="p-q-hint">
          <small id="p-q-hint" class="muted">${searchHintText(true)}</small></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
        <button class="btn" type="button" id="p-export">ส่งออก Excel</button>
      </form>
      <p id="p-mask" class="muted"></p>
      <div id="p-list" aria-busy="true"><div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div><div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div></div>
      <div id="p-pager"></div>
    </div>`.toString();
  const $ = (id) => root.querySelector(id);
  const listEl = $('#p-list'), pagerEl = $('#p-pager'), maskEl = $('#p-mask'), monthEl = $('#p-month'), qEl = $('#p-q'), exportBtn = $('#p-export');
  const hintEl = $('#p-q-hint');

  const syncHash = () => {
    const p = new URLSearchParams();
    if (state.month !== 'all') p.set('month', state.month);
    if (state.page > 1) p.set('page', String(state.page));
    const qs = p.toString();
    globalThis.history?.replaceState(null, '', '#/tlm/patients' + (qs ? '?' + qs : '')); // no hashchange, so no re-mount
  };

  const params = (page) => ({ fy, month: state.month, page, q: state.q });
  const form = $('#p-form'), submitBtn = form.querySelector('button[type=submit]');
  let loadSeq = 0;
  let loading = false;
  let exporting = false;

  const setPagerDisabled = (d) => pagerEl.querySelectorAll('button').forEach((b) => { b.disabled = d; });

  const load = async (clamped = false) => {
    const seq = ++loadSeq;
    loading = true;
    submitBtn.disabled = true;
    setPagerDisabled(true);
    listEl.setAttribute('aria-busy', 'true');
    try {
      const { data, meta } = await api('tlm.rows', params(state.page), { withMeta: true });
      if (seq !== loadSeq) return; // a newer load owns the screen
      state.total = data.total || 0;
      const pages = Math.max(1, Math.ceil(state.total / (data.pageSize || PAGE_SIZE)));
      if (state.page > pages && !clamped) {
        state.page = pages;
        syncHash();
        return load(true);
      }
      state.masked = meta.masked !== false;
      maskEl.textContent = state.masked ? 'ข้อมูลถูกปิดบางส่วนตาม PDPA' : '';
      hintEl.textContent = searchHintText(state.masked);
      hintEl.hidden = !state.masked;
      listEl.innerHTML = (data.rows || []).length
        ? html`<div class="table-wrap"><table><thead><tr>${HEADERS.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${renderPatientRows(data.rows)}</tbody></table></div>`.toString()
        : '<p class="muted">ยังไม่มีข้อมูล</p>';
      pagerEl.innerHTML = html`<div class="pager"><button class="btn" type="button" data-pg="-1" ${state.page > 1 ? '' : raw('disabled')}>ก่อนหน้า</button>
        <span>หน้า ${fmtNum(state.page)} / ${fmtNum(pages)}</span>
        <button class="btn" type="button" data-pg="1" ${state.page < pages ? '' : raw('disabled')}>ถัดไป</button></div>`.toString();
    } catch (err) {
      if (seq !== loadSeq) return;
      listEl.innerHTML = html`<div class="card error-box" role="alert">${err.message || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
      pagerEl.innerHTML = '';
    }
    loading = false;
    submitBtn.disabled = exporting;
    listEl.removeAttribute('aria-busy');
  };

  pagerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled || loading || exporting) return;
    state.page = Math.max(1, state.page + Number(b.dataset.pg));
    syncHash(); load();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (loading || exporting) return;
    state.q = qEl.value.trim().slice(0, Q_MAX);
    state.month = monthEl.value || 'all';
    state.page = 1;
    syncHash(); load();
  });

  const setFormDisabled = (d) => form.querySelectorAll('input,select,button[type=submit]').forEach((el) => { el.disabled = d || (el === submitBtn && loading); });

  exportBtn.addEventListener('click', async () => {
    if (exporting) return;
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; } // before any fetch: no false audit rows
    exporting = true;
    exportBtn.disabled = true;
    setFormDisabled(true);
    const snap = Object.freeze({ fy, month: state.month, q: state.q });
    try {
      const { rows, masked } = await collectExport(api, snap);
      await api('audit.export', { module: 'tlm', rowCount: rows.length, masked }); // audit first: no file without a record
      exportXlsx(`tlm-${snap.fy}-${snap.month}-${ymdToday()}.xlsx`, HEADERS, rows.map(exportRow));
    } catch (err) {
      toast(err.message || 'ส่งออกไม่สำเร็จ', 'error');
    } finally {
      exporting = false;
      exportBtn.disabled = false;
      setFormDisabled(false);
    }
  });

  load();
  api('tlm.summary', { fy }).then((d) => {
    const opts = Array.isArray(d.monthOptions) ? [...d.monthOptions] : [];
    if (state.month !== 'all' && !opts.includes(state.month)) opts.unshift(state.month); // keep the real active filter visible
    monthEl.innerHTML = html`<option value="all">ทุกเดือน</option>${opts.map((m) =>
      html`<option value="${m}" ${m === state.month ? raw('selected') : ''}>${monthLabelBE(m)}</option>`)}`.toString();
    monthEl.value = state.month;
  }).catch(() => { /* month filter stays at 'ทุกเดือน'; the list shows its own error */ });
}
