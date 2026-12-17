import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE, fyLabel, fyList } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';
import { openModal } from '../ui/modal.js';
import { skeletonRows } from '../auth-ui.js';
import { collectAllPages, loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';

export const STATE_LABEL = { TODO: 'รอแก้', IN_PROGRESS: 'กำลังแก้', RESUBMITTED: 'ส่งใหม่แล้ว', PAID: 'ได้ชดเชยแล้ว', WONT_FIX: 'ไม่แก้', NO_ACTION: 'ไม่ต้องแก้' };
export const MANUAL_STATES = ['TODO', 'IN_PROGRESS', 'RESUBMITTED', 'WONT_FIX'];
const STATE_CLASS = { TODO: 'st-todo', IN_PROGRESS: 'st-progress', RESUBMITTED: 'st-resub', PAID: 'st-paid', WONT_FIX: 'st-wont', NO_ACTION: 'st-none' };

const PAGE_SIZE = 100;
const MAX_EXPORT_PAGES = 50;
const Q_MAX = 100;
const FY_RE = /^\d{4}$/;
const FUND_RE = /^(OVERVIEW|[A-Z]{2,8})$/;
const NO_ASSIGNEE = '~none'; // select sentinel for "clear the assignee"
const NOTE_MIN_WONT_FIX = 3;

export const CASE_EXPORT_HEADERS = ['กองทุน', 'รหัส', 'PID', 'ชื่อ-สกุล', 'วันที่รับบริการ', 'รายการ', 'ยอดเรียกเก็บ', 'สถานะ',
  'ส่งใหม่ไม่ผ่าน (ครั้ง)', 'ผู้รับผิดชอบ', 'หมายเหตุ', 'ค้างมา (วัน)', 'เหลือเวลา (วัน)'];

const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);

export function remainingClass(days) {
  if (days === null || days === undefined || !Number.isFinite(days)) return '';
  if (days < 0) return 'over';
  if (days <= 30) return 'warn';
  return '';
}

export function caseRowsHtml(rows, { selectable = false } = {}) {
  const head = html`<tr>${selectable ? html`<th class="sel-col"><span class="sr-only">เลือก</span></th>` : ''}<th>กองทุน</th><th>รหัส/เหตุผล</th><th>PID</th>
    <th>วันบริการ</th><th>รายการ</th><th class="num">฿</th><th>สถานะ</th><th class="num">ค้างมา (วัน)</th><th class="num">เหลือเวลา</th><th><span class="sr-only">ประวัติ</span></th></tr>`;
  const body = (rows || []).map((r) => {
    const rem = r.remaining_days;
    const remText = rem === null || rem === undefined ? '-' : (rem < 0 ? `เกิน ${fmtNum(-rem)} วัน` : `${fmtNum(rem)} วัน`);
    return html`<tr class="case-row" data-id="${r.id}">${selectable ? html`<td class="sel-col"><input type="checkbox" class="case-sel" data-id="${r.id}" aria-label="เลือกรายการ"></td>` : ''}
      <td>${dash(r.fund)}</td><td>${dash(r.code)}</td><td>${dash(r.pid)}</td><td>${r.service_date ? fmtDateBE(r.service_date) : '-'}</td>
      <td>${dash(r.item)}${r.note ? html`<div class="muted case-note">${r.note}</div>` : ''}</td><td class="num">${fmtBaht(r.claim_amount)}</td>
      <td><span class="badge ${STATE_CLASS[r.state] || 'badge-muted'}">${STATE_LABEL[r.state] || dash(r.state)}</span>${r.failed_n > 0 ? html` <span class="badge badge-error">ส่งใหม่ไม่ผ่าน (ครั้งที่ ${r.failed_n})</span>` : ''}</td>
      <td class="num">${fmtNum(r.age_days)}</td><td class="num"><span class="remain ${remainingClass(rem)}">${remText}</span></td><td><button type="button" class="btn case-hist">ประวัติ</button></td></tr>`;
  });
  return html`<div class="table-wrap"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`.toString();
}

export function caseExportRows(rows) {
  return (rows || []).map((r) => [
    r.fund ?? '', r.code ?? '', r.pid ?? '', r.name ?? '', r.service_date ? fmtDateBE(r.service_date) : '', r.item ?? '',
    Number.isFinite(Number(r.claim_amount)) ? Number(r.claim_amount) : '', STATE_LABEL[r.state] || r.state || '',
    r.failed_n || 0, r.assignee ?? '', r.note ?? '', r.age_days ?? '', r.remaining_days ?? '',
  ]);
}

// list params minus page; the same shape serves list, bulk "select all filtered" and export.
export function listParams(f) {
  return { fund: f.fund, code: f.code, state: f.state, assignee: f.assignee, failedOnly: !!f.failedOnly, fy: f.fy, q: f.q };
}

// selectAll -> { filter } only; otherwise { ids } only. edit = { state?, assignee?, note? }.
export function bulkPayload({ selectAll, filter, ids, edit }) {
  const base = selectAll ? { filter: { ...listParams(filter) } } : { ids: [...ids] };
  return { ...base, ...edit };
}

export async function collectCases(apiFn, filter, { maxPages = MAX_EXPORT_PAGES } = {}) {
  const { rows, masked } = await collectAllPages(apiFn, 'dmis.cases.list', listParams(filter), { maxPages });
  return { rows, masked };
}

// Only what the user changed: never sends state/assignee/note that equal the current values.
export function changedEdit(cur, next) {
  const out = {};
  if (next.state !== undefined && next.state !== cur.state) out.state = next.state;
  if (next.assignee !== undefined && next.assignee !== (cur.assignee || '')) out.assignee = next.assignee;
  if (next.note !== undefined && next.note !== (cur.note || '')) out.note = next.note;
  return out;
}
const stateOptions = (sel) => MANUAL_STATES.map((s) => html`<option value="${s}" ${s === sel ? raw('selected') : ''}>${STATE_LABEL[s]}</option>`);

function historyBody(h, canEdit, assignees) {
  const c = h.case || {};
  const reps = (h.reps || []).map((g) => html`<div class="hist-rep"><strong>${g.rep_no}</strong> <span class="muted">${g.rep_date ? fmtDateBE(g.rep_date) : ''}</span>
    <ul>${(g.rows || []).map((r) => html`<li>${dash(r.trans_id)} · ${dash(r.status)} ${r.deny_code ? html`(${r.deny_code})` : ''} · เรียกเก็บ ${fmtBaht(r.claim)} · ชดเชย ${fmtBaht(r.pay)} · ไม่ชดเชย ${fmtBaht(r.deny)}</li>`)}</ul></div>`);
  const log = (h.log || []).map((l) => html`<li>${l.ts} · ${dash(l.username)} · ${STATE_LABEL[l.from_state] || dash(l.from_state)} → ${STATE_LABEL[l.to_state] || dash(l.to_state)}${l.note ? html` · ${l.note}` : ''}</li>`);
  const editable = canEdit && c.state !== 'PAID';
  const editForm = editable ? html`<form id="h-form" class="filters">
      <div class="field"><label for="h-state">สถานะ</label><select id="h-state">${MANUAL_STATES.includes(c.state) ? '' : html`<option value="${c.state}" selected disabled>${STATE_LABEL[c.state] || dash(c.state)}</option>`}${stateOptions(c.state)}</select></div>
      <div class="field"><label for="h-assignee">ผู้รับผิดชอบ</label><select id="h-assignee"><option value="" ${c.assignee ? '' : raw('selected')}>-</option>${c.assignee && !(assignees || []).some((a) => a.username === c.assignee) ? html`<option value="${c.assignee}" selected>${c.assignee}</option>` : ''}${(assignees || []).map((a) => html`<option value="${a.username}" ${a.username === c.assignee ? raw('selected') : ''}>${a.displayName || a.username}</option>`)}</select></div>
      <div class="field"><label for="h-note">หมายเหตุ</label><textarea id="h-note" maxlength="300" rows="2">${c.note || ''}</textarea></div>
      <button class="btn btn-primary" type="submit">บันทึก</button></form>` : '';
  return html`<p>${dash(c.fund)} · ${dash(c.code)} · ${dash(c.pid)} · ${dash(c.item)} · ${fmtBaht(c.claim_amount)} · <span class="badge ${STATE_CLASS[c.state] || 'badge-muted'}">${STATE_LABEL[c.state] || dash(c.state)}</span></p>
    ${editForm}<h3>ประวัติ REP</h3>${reps.length ? reps : html`<p class="muted">ยังไม่มีข้อมูล</p>`}
    <h3>บันทึกการเปลี่ยนแปลง</h3>${log.length ? html`<ul>${log}</ul>` : html`<p class="muted">ยังไม่มีข้อมูล</p>`}`.toString();
}

export async function mount(root, { query = {} } = {}) {
  if (!getSession()) {
    root.innerHTML = loginBox('#/dmis/cases');
    return;
  }
  if (!hasCap('view.individual')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const canEdit = hasCap('dmis.cases.edit');

  const state = { page: Math.max(1, Math.floor(Number(query.page)) || 1), total: 0,
    f: { fund: 'OVERVIEW', code: '', state: 'TODO', assignee: '', failedOnly: false, fy: '', q: '' }, selected: new Set(), all: false };
  root.innerHTML = html`${pageHead({ eyebrow: 'Seamless For DMIS', title: 'ติดตามรายการไม่ชดเชย' })}<p id="c-head" class="muted case-head" aria-live="polite"></p>
    <div class="card">
      <form id="c-form" class="filters">
        <div class="field"><label for="c-fund">กองทุน</label><select id="c-fund"><option value="OVERVIEW">ทุกกองทุน</option></select></div>
        <div class="field"><label for="c-code">รหัส</label><select id="c-code"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label for="c-state">สถานะ</label><select id="c-state"><option value="">ทั้งหมด</option>${Object.keys(STATE_LABEL).map((s) => html`<option value="${s}" ${s === 'TODO' ? raw('selected') : ''}>${STATE_LABEL[s]}</option>`)}</select></div>
        <div class="field"><label for="c-assignee">ผู้รับผิดชอบ</label><input id="c-assignee" maxlength="32" autocomplete="off"></div>
        <div class="field"><label for="c-fy">ปีงบ</label><select id="c-fy"><option value="">ทุกปี</option>${fyList().map((y) => html`<option value="${y}">${fyLabel(y)}</option>`)}</select></div>
        <div class="field"><label><input type="checkbox" id="c-failed"> ส่งใหม่ไม่ผ่าน</label></div>
        <div class="field"><label for="c-q">ค้นหา PID / Trans ID</label><input id="c-q" type="search" maxlength="${Q_MAX}" autocomplete="off"></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
        <button class="btn" type="button" id="c-export">ส่งออก Excel</button>
      </form>
      <div id="c-bulk" class="filters" hidden>
        <label class="sel-all"><input type="checkbox" id="c-selall"> <span id="c-selall-t"></span></label>
        <select id="c-bstate" aria-label="เปลี่ยนสถานะ"><option value="">เปลี่ยนสถานะเป็น...</option>${stateOptions('')}</select>
        <select id="c-bassign" aria-label="มอบหมาย"><option value="">มอบหมายให้...</option><option value="${NO_ASSIGNEE}">ไม่มีผู้รับผิดชอบ</option></select>
        <span id="c-selcount" class="muted"></span>
      </div>
      <p id="c-mask" class="muted"></p>
      <div id="c-list" aria-busy="true">${skeletonRows(5)}</div>
      <div id="c-pager"></div>
    </div>`.toString();
  const $ = (s) => root.querySelector(s);
  const listEl = $('#c-list'), pagerEl = $('#c-pager'), headEl = $('#c-head'), maskEl = $('#c-mask'), exportBtn = $('#c-export');
  const form = $('#c-form'), submitBtn = form.querySelector('button[type=submit]'), bulkEl = $('#c-bulk');
  const inputs = { fund: $('#c-fund'), code: $('#c-code'), state: $('#c-state'), assignee: $('#c-assignee'), fy: $('#c-fy'), failed: $('#c-failed'), q: $('#c-q') };
  let assignees = [];

  const syncHash = () => { globalThis.history?.replaceState(null, '', '#/dmis/cases' + (state.page > 1 ? `?page=${state.page}` : '')); };
  let loadSeq = 0, loading = true, exporting = false, busy = false;
  const updateButtons = () => {
    const off = loading || exporting || busy;
    submitBtn.disabled = off; exportBtn.disabled = off;
    bulkEl.querySelectorAll('select,input').forEach((el) => { el.disabled = off; });
  };
  updateButtons();
  const setPagerDisabled = (d) => pagerEl.querySelectorAll('button').forEach((b) => { b.disabled = d; });
  const clearSel = () => { state.selected.clear(); state.all = false; };
  const refreshSel = () => {
    const n = state.all ? state.total : state.selected.size;
    $('#c-selcount').textContent = n ? `เลือก ${fmtNum(n)} รายการ` : '';
    $('#c-selall').checked = state.all;
    $('#c-selall-t').textContent = `เลือกทั้งหมดที่กรอง (${fmtNum(state.total)})`;
    listEl.querySelectorAll('.case-sel').forEach((cb) => { cb.checked = state.all || state.selected.has(cb.dataset.id); cb.disabled = state.all; });
  };

  const load = async (clamped = false) => {
    const seq = ++loadSeq;
    loading = true; updateButtons(); setPagerDisabled(true);
    listEl.setAttribute('aria-busy', 'true');
    try {
      const { data, meta } = await api('dmis.cases.list', { ...listParams(state.f), page: state.page }, { withMeta: true });
      if (seq !== loadSeq) return;
      const total = data.total || 0;
      const pages = Math.max(1, Math.ceil(total / (data.pageSize || PAGE_SIZE)));
      if (state.page > pages && !clamped) { state.page = pages; syncHash(); return load(true); }
      state.total = total;
      headEl.textContent = `ปีงบ ${state.f.fy || 'ทุกปี'} · ค้างแก้ ${fmtNum(data.openCount || 0)} รายการ · ${fmtBaht(data.openAmount || 0)}`;
      maskEl.textContent = meta.masked !== false ? 'ข้อมูลถูกปิดบางส่วนตาม PDPA' : '';
      if (Array.isArray(data.codes) && inputs.code.options.length <= 1) {
        inputs.code.innerHTML = html`<option value="">ทั้งหมด</option>${data.codes.map((c) => html`<option value="${c.code ?? c}">${c.code ?? c}</option>`)}`.toString();
        inputs.code.value = state.f.code;
      }
      listEl.innerHTML = (data.rows || []).length ? caseRowsHtml(data.rows, { selectable: canEdit }) : '<p class="muted">ยังไม่มีข้อมูล</p>';
      bulkEl.hidden = !canEdit || !(data.rows || []).length;
      pagerEl.innerHTML = html`<div class="pager"><button class="btn" type="button" data-pg="-1" ${state.page > 1 ? '' : raw('disabled')}>ก่อนหน้า</button>
        <span>หน้า ${fmtNum(state.page)} / ${fmtNum(pages)} · ${fmtNum(total)} รายการ</span>
        <button class="btn" type="button" data-pg="1" ${state.page < pages ? '' : raw('disabled')}>ถัดไป</button></div>`.toString();
      refreshSel();
    } catch (err) {
      if (seq !== loadSeq) return;
      headEl.textContent = '';
      listEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
      pagerEl.innerHTML = ''; bulkEl.hidden = true;
    }
    loading = false; updateButtons();
    listEl.removeAttribute('aria-busy');
  };

  pagerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled || loading || exporting || busy) return;
    state.page = Math.max(1, state.page + Number(b.dataset.pg));
    state.selected.clear(); syncHash(); load();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (loading || exporting || busy) return;
    const fy = String(inputs.fy.value || '').trim();
    state.f = { fund: FUND_RE.test(inputs.fund.value) ? inputs.fund.value : 'OVERVIEW', code: inputs.code.value, state: inputs.state.value,
      assignee: String(inputs.assignee.value || '').trim().slice(0, 32), failedOnly: inputs.failed.checked, fy: FY_RE.test(fy) ? fy : '',
      q: String(inputs.q.value || '').trim().slice(0, Q_MAX) };
    state.page = 1; clearSel(); syncHash(); load();
  });

  listEl.addEventListener('change', (e) => {
    const cb = e.target.closest?.('.case-sel');
    if (!cb) return;
    if (cb.checked) state.selected.add(cb.dataset.id); else state.selected.delete(cb.dataset.id);
    refreshSel();
  });
  $('#c-selall').addEventListener('change', (e) => { state.all = e.target.checked; refreshSel(); });

  const afterWrite = async (res, bulk) => {
    const skipped = res.skipped || 0;
    toast(bulk ? `เปลี่ยน ${fmtNum(res.updated || 0)} รายการ${skipped > 0 ? ` (ข้าม ${fmtNum(skipped)} รายการ)` : ''}` : 'บันทึกแล้ว');
    clearSel();
    await load();
  };
  const runBulk = async (edit) => {
    if (busy) return;
    if (!state.all && !state.selected.size) { toast('กรุณาเลือกรายการก่อน', 'error'); return; }
    busy = true; updateButtons();
    try {
      const res = await api('dmis.cases.bulkUpdate', bulkPayload({ selectAll: state.all, filter: state.f, ids: [...state.selected], edit }));
      busy = false; updateButtons();
      await afterWrite(res, true);
    } catch (err) {
      toast(err.message || 'บันทึกไม่สำเร็จ', 'error');
    } finally { busy = false; updateButtons(); }
  };
  const askReason = (onOk) => openModal({ title: 'เหตุผลที่ไม่แก้', bodyHtml: html`<form id="r-form"><div class="field"><label for="r-note">เหตุผล (อย่างน้อย ${NOTE_MIN_WONT_FIX} ตัวอักษร)</label>
      <textarea id="r-note" maxlength="300" rows="3"></textarea></div><button class="btn btn-primary" type="submit">ยืนยัน</button></form>`.toString(),
  onMount: (box, close) => {
    box.querySelector('#r-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const n = box.querySelector('#r-note').value.trim();
      if (n.length < NOTE_MIN_WONT_FIX) { toast(`กรุณาระบุเหตุผลอย่างน้อย ${NOTE_MIN_WONT_FIX} ตัวอักษร`, 'error'); return; }
      close(); onOk(n);
    });
  } });
  $('#c-bstate').addEventListener('change', (e) => {
    const s = e.target.value; e.target.value = '';
    if (!MANUAL_STATES.includes(s)) return;
    if (s === 'WONT_FIX') askReason((n) => runBulk({ state: s, note: n })); else runBulk({ state: s });
  });
  $('#c-bassign').addEventListener('change', (e) => {
    const v = e.target.value; e.target.value = '';
    if (v) runBulk({ assignee: v === NO_ASSIGNEE ? '' : v });
  });

  let histBusy = false;
  listEl.addEventListener('click', async (e) => {
    if (e.target.closest('.sel-col')) return;
    const tr = e.target.closest('.case-row');
    if (!tr || busy || histBusy) return;
    const id = tr.dataset.id;
    let h;
    histBusy = true;
    try { h = await api('dmis.cases.history', { id }); } catch (err) { toast(err.message || 'โหลดประวัติไม่สำเร็จ', 'error'); return; } finally { histBusy = false; }
    openModal({ title: 'ประวัติรายการ', bodyHtml: historyBody(h, canEdit, assignees), onMount: (box, close) => {
      const f = box.querySelector('#h-form');
      if (!f) return;
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const cur = h.case || {};
        const edit = changedEdit(cur, { state: box.querySelector('#h-state').value, assignee: box.querySelector('#h-assignee').value, note: box.querySelector('#h-note').value.trim() });
        if (!Object.keys(edit).length) { toast('ไม่มีข้อมูลที่เปลี่ยน', 'error'); return; }
        const st = edit.state, nt = edit.note !== undefined ? edit.note : (cur.note || '');
        if (st === 'WONT_FIX' && nt.length < NOTE_MIN_WONT_FIX) { toast(`กรุณาระบุเหตุผลอย่างน้อย ${NOTE_MIN_WONT_FIX} ตัวอักษร`, 'error'); return; }
        const btn = f.querySelector('button'); btn.disabled = true;
        try {
          const res = await api('dmis.cases.update', { id, ...edit });
          close(); await afterWrite(res || {}, false);
        } catch (err) { toast(err.message || 'บันทึกไม่สำเร็จ', 'error'); btn.disabled = false; }
      });
    } });
  });

  exportBtn.addEventListener('click', async () => {
    if (exporting || loading || busy) return;
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; }
    exporting = true; updateButtons();
    const snap = Object.freeze({ ...state.f });
    try {
      const { rows, masked } = await collectCases(api, snap);
      await api('audit.export', { module: 'dmis.cases', rowCount: rows.length, masked }); // audit first: no file without a record
      exportXlsx(`dmis-cases-${snap.fund}.xlsx`, CASE_EXPORT_HEADERS, caseExportRows(rows));
    } catch (err) {
      toast(err.message || 'ส่งออกไม่สำเร็จ', 'error');
    } finally { exporting = false; updateButtons(); }
  });

  load();
  api('dmis.codes', {}).then((d) => {
    const funds = Array.isArray(d.funds) ? d.funds : [];
    inputs.fund.innerHTML = html`<option value="OVERVIEW">ทุกกองทุน</option>${funds.map((x) => html`<option value="${x.code}">${x.code} ${x.name}</option>`)}`.toString();
  }).catch(() => { /* fund filter stays at "all" */ });
  if (canEdit) {
    api('dmis.assignees', {}).then((list) => {
      assignees = Array.isArray(list) ? list : [];
      $('#c-bassign').insertAdjacentHTML('beforeend', assignees.map((a) => html`<option value="${a.username}">${a.displayName || a.username}</option>`).join(''));
    }).catch(() => { /* assignment menu stays minimal */ });
  }
}
