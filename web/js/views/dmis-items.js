import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE, fyLabel, fyList, currentFyBE } from '../format.js';
import { getSession, hasCap, getFy } from '../session.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';
import { skeletonRows } from '../auth-ui.js';
import { collectAllPages, loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';

const FUND_RE = /^(OVERVIEW|[A-Z]{2,8})$/;
const PAGE_SIZE = 100;
const MAX_EXPORT_PAGES = 50;
const Q_MAX = 100;
const ITEM_MAX = 100;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const REP_NO_RE = /^[A-Z]{2,8}\d{2}\d{2}\d{2}\d{5}$/;
const FY_RE = /^\d{4}$/;
const FILTER_KEYS = ['fy', 'rep', 'status', 'code', 'right', 'item', 'from', 'to', 'q'];

export const ITEM_HEADERS = ['เลข REP', 'Trans ID', 'PID', 'ชื่อ-สกุล', 'HN', 'AN', 'สิทธิ', 'วันที่รับบริการ', 'รายการ',
  'เรียกเก็บ', 'ชดเชย', 'ไม่ชดเชย', 'จ่ายเพิ่ม', 'เรียกคืน', 'สถานะ', 'รหัส', 'หมายเหตุ STM'];

// The REP filter takes only a REP number (never free text that could carry a name or ID).
export const repFilterError = (v) => (v === '' || REP_NO_RE.test(v) ? '' : 'เลข REP ไม่ถูกต้อง');
// fy '' = every fiscal year: the file name then carries none.
export const itemsExportName = (fund, fy = '') => `dmis-items-${fund}${fy ? '-' + fy : ''}.xlsx`;
// A year with no match is not proof of no match: say which year was searched.
export const itemsEmptyText = (fy) => (fy ? `ไม่พบรายการในปีงบ ${fy} ลองเลือก "ทุกปีงบ" แล้วกดค้นหา` : 'ยังไม่มีข้อมูล');

const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);
const numOrBlank = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : ''));

// Values leave exactly as the server masked them.
export function itemExportRows(rows) {
  return (rows || []).map((r) => [
    r.rep_no ?? '', r.trans_id ?? '', r.pid ?? '', r.name ?? '', r.hn ?? '', r.an ?? '', r.right ?? '',
    r.service_date ? fmtDateBE(r.service_date) : '', r.item ?? '',
    numOrBlank(r.claim), numOrBlank(r.pay), numOrBlank(r.deny), numOrBlank(r.add), numOrBlank(r.recall),
    r.status ?? '', r.deny_code ?? '', r.stm_note ?? '',
  ]);
}

// Fetches every page of one frozen filter. Throws before fetching further pages when there are too many.
export async function collectDmisItems(apiFn, filter, { maxPages = MAX_EXPORT_PAGES } = {}) {
  const snap = { fund: filter.fund };
  for (const k of FILTER_KEYS) if (filter[k] !== undefined) snap[k] = filter[k];
  return collectAllPages(apiFn, 'dmis.items', snap, { maxPages });
}

function tableHtml(rows) {
  return html`<div class="table-wrap"><table><thead><tr>${ITEM_HEADERS.map((h) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><td>${dash(r.rep_no)}</td><td>${dash(r.trans_id)}</td><td>${dash(r.pid)}</td><td>${dash(r.name)}</td>
      <td>${dash(r.hn)}</td><td>${dash(r.an)}</td><td>${dash(r.right)}</td><td>${r.service_date ? fmtDateBE(r.service_date) : '-'}</td><td>${dash(r.item)}</td>
      <td>${fmtBaht(r.claim)}</td><td>${fmtBaht(r.pay)}</td><td>${fmtBaht(r.deny)}</td><td>${fmtBaht(r.add)}</td><td>${fmtBaht(r.recall)}</td>
      <td>${dash(r.status)}</td><td>${dash(r.deny_code)}</td><td>${dash(r.stm_note)}</td></tr>`)}</tbody></table></div>`.toString();
}

export async function mount(root, { params = {}, query = {} } = {}) {
  const fund = params.fund;
  if (!FUND_RE.test(String(fund ?? ''))) {
    root.innerHTML = html`<div class="card"><h1>ไม่พบกองทุนนี้</h1><p><a href="#/dmis">กลับหน้ากองทุน</a></p></div>`.toString();
    return;
  }
  if (!getSession()) {
    root.innerHTML = loginBox('#/dmis/' + fund + '/items');
    return;
  }
  if (!hasCap('view.individual')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }

  // The year starts at the top bar's, so the list agrees with the fund cards; a Trans ID from the search box may be of any year.
  const trans = typeof query.trans === 'string' ? query.trans.slice(0, Q_MAX) : '';
  // q (may be a PID) lives only in state; the hash keeps just the page number.
  const state = {
    page: Math.max(1, Math.floor(Number(query.page)) || 1), masked: true,
    f: { fy: trans ? '' : String(getFy() ?? currentFyBE()), rep: '', status: '', code: '', right: '', item: typeof query.item === 'string' ? query.item.slice(0, ITEM_MAX) : '', from: '', to: '', q: trans },
  };
  root.innerHTML = html`${pageHead({ eyebrow: fund === 'OVERVIEW' ? 'Seamless For DMIS' : fund,
    title: `รายงานรายบุคคล · ${fund === 'OVERVIEW' ? 'ภาพรวมทุกกองทุน' : fund}`,
    actions: html`<a class="btn" href="#/dmis">← กองทุนทั้งหมด</a>` })}
    <div class="card">
      <form id="i-form" class="filters">
        <div class="field"><label for="i-fy">ปีงบ</label><select id="i-fy"><option value="">ทุกปีงบ</option>${fyList().map((y) => html`<option value="${y}" ${String(y) === state.f.fy ? raw('selected') : ''}>${fyLabel(y)}</option>`)}</select></div>
        <div class="field"><label for="i-rep">เลข REP</label><input id="i-rep" maxlength="40" autocomplete="off"></div>
        <div class="field"><label for="i-status">สถานะ</label><select id="i-status"><option value="">ทั้งหมด</option><option value="ชดเชย">ชดเชย</option><option value="ไม่ชดเชย">ไม่ชดเชย</option></select></div>
        <div class="field"><label for="i-code">รหัส</label><select id="i-code"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label for="i-right">สิทธิ</label><input id="i-right" maxlength="40" autocomplete="off"></div>
        <div class="field"><label for="i-item">รายการ</label><input id="i-item" list="i-item-list" maxlength="${ITEM_MAX}" autocomplete="off" value="${state.f.item}"><datalist id="i-item-list"></datalist></div>
        <div class="field-pair"><div class="field"><label for="i-from">วันรับบริการ ตั้งแต่</label><input id="i-from" type="date"></div>
          <div class="field"><label for="i-to">ถึง</label><input id="i-to" type="date"></div></div>
        <div class="field"><label for="i-q">ค้นหา PID / Trans ID</label><input id="i-q" type="search" maxlength="${Q_MAX}" autocomplete="off" value="${state.f.q}"></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
        <button class="btn" type="button" id="i-export">ส่งออก Excel</button>
      </form>
      <p id="i-mask" class="muted"></p>
      <div id="i-list" aria-busy="true">${skeletonRows(5)}</div>
      <div id="i-pager"></div>
    </div>`.toString();
  const $ = (s) => root.querySelector(s);
  const listEl = $('#i-list'), pagerEl = $('#i-pager'), maskEl = $('#i-mask'), exportBtn = $('#i-export');
  const form = $('#i-form'), submitBtn = form.querySelector('button[type=submit]');
  const inputs = { fy: $('#i-fy'), rep: $('#i-rep'), status: $('#i-status'), code: $('#i-code'), right: $('#i-right'), item: $('#i-item'), from: $('#i-from'), to: $('#i-to'), q: $('#i-q') };

  const syncHash = () => {
    globalThis.history?.replaceState(null, '', `#/dmis/${fund}/items` + (state.page > 1 ? `?page=${state.page}` : ''));
  };
  const filterNow = () => ({ fund, ...state.f });
  let loadSeq = 0, loading = true, exporting = false;
  exportBtn.disabled = true;
  const setPagerDisabled = (d) => pagerEl.querySelectorAll('button').forEach((b) => { b.disabled = d; });
  const updateButtons = () => { submitBtn.disabled = loading || exporting; exportBtn.disabled = loading || exporting; };

  const load = async (clamped = false) => {
    const seq = ++loadSeq;
    loading = true; updateButtons(); setPagerDisabled(true);
    listEl.setAttribute('aria-busy', 'true');
    try {
      const { data, meta } = await api('dmis.items', { ...filterNow(), page: state.page }, { withMeta: true });
      if (seq !== loadSeq) return;
      const total = data.total || 0;
      const pages = Math.max(1, Math.ceil(total / (data.pageSize || PAGE_SIZE)));
      if (state.page > pages && !clamped) { state.page = pages; syncHash(); return load(true); }
      state.masked = meta.masked !== false;
      maskEl.textContent = state.masked ? 'ข้อมูลถูกปิดบางส่วนตาม PDPA' : '';
      listEl.innerHTML = (data.rows || []).length ? tableHtml(data.rows) : html`<p class="muted">${itemsEmptyText(state.f.fy)}</p>`.toString();
      pagerEl.innerHTML = html`<div class="pager"><button class="btn" type="button" data-pg="-1" ${state.page > 1 ? '' : raw('disabled')}>ก่อนหน้า</button>
        <span>หน้า ${fmtNum(state.page)} / ${fmtNum(pages)} · ${fmtNum(total)} รายการ</span>
        <button class="btn" type="button" data-pg="1" ${state.page < pages ? '' : raw('disabled')}>ถัดไป</button></div>`.toString();
    } catch (err) {
      if (seq !== loadSeq) return;
      listEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
      pagerEl.innerHTML = '';
    }
    loading = false; updateButtons();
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
    const v = (k) => String(inputs[k].value || '').trim();
    const repErr = repFilterError(v('rep'));
    if (repErr) { toast(repErr, 'error'); return; }
    state.f = { fy: FY_RE.test(v('fy')) ? v('fy') : '', rep: v('rep'), status: v('status'), code: v('code'), right: v('right'), item: v('item').slice(0, ITEM_MAX),
      from: YMD_RE.test(v('from')) ? v('from') : '', to: YMD_RE.test(v('to')) ? v('to') : '', q: v('q').slice(0, Q_MAX) };
    state.page = 1;
    syncHash(); load();
  });

  exportBtn.addEventListener('click', async () => {
    if (exporting || loading) return;
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; } // before any fetch: no false audit rows
    exporting = true; updateButtons();
    form.querySelectorAll('input,select').forEach((el) => { el.disabled = true; });
    const snap = Object.freeze(filterNow());
    try {
      const { rows, masked } = await collectDmisItems(api, snap);
      await api('audit.export', { module: 'dmis.items', rowCount: rows.length, masked }); // audit first: no file without a record
      exportXlsx(itemsExportName(fund, snap.fy), ITEM_HEADERS, itemExportRows(rows));
    } catch (err) {
      toast(err.message || 'ส่งออกไม่สำเร็จ', 'error');
    } finally {
      exporting = false; updateButtons();
      form.querySelectorAll('input,select').forEach((el) => { el.disabled = false; });
    }
  });

  load();
  api('dmis.codes', {}).then((d) => {
    const codes = Array.isArray(d.codes) ? d.codes : [];
    inputs.code.innerHTML = html`<option value="">ทั้งหมด</option>${codes.map((c) => html`<option value="${c.code}">${c.code}</option>`)}`.toString();
  }).catch(() => { /* code filter stays at "all" */ });
  api('dmis.itemNames', { fund }).then((d) => {
    const names = Array.isArray(d.names) ? d.names : [];
    $('#i-item-list').innerHTML = html`${names.map((n) => html`<option value="${n}"></option>`)}`.toString();
  }).catch(() => { /* no suggestions; the box still filters */ });
}
