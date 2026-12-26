import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE, fmtDateTimeBE } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { exportXlsx } from '../ui/export.js';
import { openModal } from '../ui/modal.js';
import { skeletonRows } from '../auth-ui.js';
import { collectAllPages, loginBox, noteBox as note, PAGE_SIZE, pagerHtml } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { toNum } from '../ar/util.js';
import { arRegOf, unmappedBannerHtml } from '../ar/view-util.js';
import { AR_REGS, figureLabels, regTabsHtml } from '../ar/registers.js';

const msgOf = (e, fallback) => (e && e.message) || fallback;
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);
const KIND_LABEL = { MAIN: 'หลัก', CR: 'CR', PRB: 'พ.ร.บ.', EXTRA: 'เพิ่มเติม' };
const AGE_CHOICES = ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี', 'ไม่ระบุ'];
const SPLIT_PRB_DEFAULT = 30000;
const REASON_MAX = 200;
const NOTE_MAX = 500;

export const OP_LABEL = { right: 'เปลี่ยนสิทธิ', amount: 'ปรับยอด', splitPrb: 'แยก พ.ร.บ.', splitCr: 'แยก CR', result: 'บันทึกผลงวด', note: 'หมายเหตุ' };
export const CASE_EXPORT_HEADERS = ['AN', 'HN', 'ชื่อ-สกุล', 'วันรับ', 'วันจำหน่าย', 'สิทธิ', 'กลุ่ม', 'ชนิด', 'ภาระหนี้', 'รับชำระลูกหนี้', 'ลูกหนี้คงเหลือ', 'สถานะ', 'อายุหนี้', 'งวด', 'หมายเหตุ'];

export const CASE_EXPORT_HEADERS_OPD = ['VN', 'HN', 'ชื่อ-สกุล', 'วันที่รับบริการ', 'เวลา', 'สิทธิ', 'กลุ่ม', 'ชนิด', 'ภาระหนี้', 'ประมาณการชดเชย',
  ...['high', 'low'].map((k) => figureLabels('OPD')[k]), 'ลูกหนี้รอชำระ', 'รับชำระลูกหนี้', 'ลูกหนี้คงเหลือ', 'งวด', 'วันที่รับเงิน', 'เลขที่ใบเสร็จ'];

// Adjustment kinds a register offers: an OPD register has no พ.ร.บ. split.
export const opsFor = (rule = 'IPD') => Object.keys(OP_LABEL).filter((op) => rule !== 'OPD' || op !== 'splitPrb');

// OPD service date: Buddhist-era date plus the visit time when the case has one.
const serviceWhen = (r) => (r.disch_date ? fmtDateBE(r.disch_date) + (r.service_time ? ' ' + r.service_time : '') : '-');

export function caseRowsHtml(rows, { canEdit = false, rule = 'IPD' } = {}) {
  const opd = rule === 'OPD';
  const head = html`<tr><th>${opd ? 'VN' : 'AN'}</th><th>HN</th><th>ชื่อ-สกุล</th><th>${opd ? 'วันที่รับบริการ' : 'จำหน่าย'}</th><th>สิทธิ</th><th>ชนิด</th><th class="num">ภาระหนี้</th>
    <th class="num">รับชำระลูกหนี้</th><th class="num">ลูกหนี้คงเหลือ</th><th>สถานะ</th><th>งวด</th>${canEdit ? html`<th><span class="sr-only">ปรับปรุง</span></th>` : ''}</tr>`;
  const body = (rows || []).map((r) => html`<tr class="case-row" data-id="${r.id}"><td>${dash(r.an)}</td><td>${dash(r.hn)}</td>
    <td>${dash(r.name)}${r.note ? html`<div class="muted case-note">${r.note}</div>` : ''}</td><td>${opd ? serviceWhen(r) : r.disch_date ? fmtDateBE(r.disch_date) : '-'}</td>
    <td class="cell-wrap">${dash(r.right_name)}</td><td>${KIND_LABEL[r.kind] || dash(r.kind)}</td><td class="num">${fmtBaht(r.due)}</td><td class="num">${fmtBaht(r.received)}</td>
    <td class="num">${fmtBaht(r.outstanding)}</td><td><span class="badge ${r.status === 'ชำระแล้ว' ? 'badge-ok' : 'st-todo'}">${dash(r.status)}</span></td>
    <td>${(r.refs || []).length ? (r.refs || []).join(', ') : '-'}</td>${canEdit ? html`<td><button type="button" class="btn case-adj">ปรับปรุง</button></td>` : ''}</tr>`);
  return html`<div class="table-wrap"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`.toString();
}

export function caseExportRows(rows, rule = 'IPD') {
  if (rule === 'OPD') {
    return (rows || []).map((r) => [r.an ?? '', r.hn ?? '', r.name ?? '', r.disch_date ? fmtDateBE(r.disch_date) : '', r.service_time ?? '',
      r.right_name ?? '', r.group ?? '', KIND_LABEL[r.kind] || r.kind || '', Number(r.due) || 0, Number(r.comp) || 0, Number(r.high) || 0, Number(r.low) || 0,
      Number(r.net) || 0, Number(r.received) || 0, Number(r.outstanding) || 0, (r.refs || []).join(', '),
      r.received_date ? fmtDateBE(r.received_date) : '', r.receipt_no ?? '']);
  }
  return (rows || []).map((r) => [r.an ?? '', r.hn ?? '', r.name ?? '', r.admit_date ? fmtDateBE(r.admit_date) : '', r.disch_date ? fmtDateBE(r.disch_date) : '',
    r.right_name ?? '', r.group ?? '', KIND_LABEL[r.kind] || r.kind || '', Number(r.due) || 0, Number(r.received) || 0, Number(r.outstanding) || 0,
    r.status ?? '', r.ageBucket ?? '', (r.refs || []).join(', '), r.note ?? '']);
}

// Filter values -> ar.cases.list params (without reg): empty values dropped, page a number.
export function listParams(v) {
  const out = {};
  for (const k of ['q', 'group', 'right', 'kind', 'status', 'rep', 'month', 'age', 'ref']) {
    const s = String(v[k] ?? '').trim();
    if (s) out[k] = s;
  }
  out.page = Math.max(1, Math.floor(Number(v.page)) || 1);
  return out;
}

const fail = (error) => ({ error });
const moneyOf = (v) => toNum(String(v ?? '').trim());

// One adjustment form -> params of ar.cases.adjust without reg/id ({ error } when the form is not valid).
// The kind travels in `op`: the server strips a param named `action`.
export function adjustPayload(op, values) {
  if (!Object.hasOwn(OP_LABEL, op)) return fail('รายการปรับปรุงไม่ถูกต้อง');
  const v = values || {};
  if (op === 'note') {
    const n = String(v.note ?? '').trim();
    if (!n) return fail('กรุณาระบุหมายเหตุ');
    if (n.length > NOTE_MAX) return fail(`หมายเหตุต้องไม่เกิน ${NOTE_MAX} ตัวอักษร`);
    return { op, note: n };
  }
  const reason = String(v.reason ?? '').trim();
  if (!reason) return fail('กรุณาระบุเหตุผล');
  if (reason.length > REASON_MAX) return fail(`เหตุผลต้องไม่เกิน ${REASON_MAX} ตัวอักษร`);
  const out = { op };
  if (op === 'right') {
    const right = String(v.right_name ?? '').trim();
    if (!right) return fail('กรุณาเลือกสิทธิใหม่');
    out.right_name = right;
    if (String(v.amount ?? '').trim() !== '') {
      const a = moneyOf(v.amount);
      if (a === null) return fail('ยอดต้องเป็นตัวเลข');
      out.amount = a;
    }
  } else {
    const a = moneyOf(v.amount);
    if (a === null) return fail('ยอดต้องเป็นตัวเลข');
    if (op === 'amount' && a === 0) return fail('ยอดปรับต้องไม่เป็นศูนย์');
    if ((op === 'splitPrb' || op === 'splitCr') && a <= 0) return fail('ยอดแยกต้องมากกว่าศูนย์');
    if (op === 'result') {
      const ref = String(v.ref ?? '').trim();
      if (!ref) return fail('กรุณาระบุเลขงวด');
      if (!String(v.payer ?? '').trim()) return fail('กรุณาเลือกผู้จ่าย');
      if (a === 0) return fail('ยอดต้องไม่เป็นศูนย์');
      out.ref = ref;
      out.payer = String(v.payer).trim();
    }
    out.amount = a;
  }
  out.reason = reason;
  return out;
}

// Why an adjustment cannot be offered yet ('' when it can): right and result need the lists from ar.meta.
// meta.status is 'loading' | 'ok' | 'failed' (missing counts as 'ok').
export function opBlocked(op, meta) {
  if (op !== 'right' && op !== 'result') return '';
  const m = meta || {};
  if (m.status === 'loading') return 'กำลังโหลดตัวเลือก…';
  if (m.status === 'failed') return 'โหลดตัวเลือกไม่สำเร็จ';
  if (op === 'right' && !(m.mapping || []).some((x) => x.right_name)) return 'ยังไม่มีรายการสิทธิ';
  if (op === 'result' && !(m.payers || []).length) return 'ยังไม่มีรายชื่อผู้จ่าย';
  return '';
}

const field = (id, label, control) => html`<div class="field"><label for="${id}">${label}</label>${control}</div>`;

// The form of one adjustment; splitCr starts blank (the CR part is never the whole due by default).
export function adjustForm(op, c, meta) {
  const reasonField = field('a-reason', 'เหตุผล (บังคับ)', html`<textarea id="a-reason" maxlength="${REASON_MAX}" rows="2"></textarea>`);
  const amountInput = (label, value = '') => field('a-amount', label, html`<input id="a-amount" inputmode="decimal" autocomplete="off" value="${value}">`);
  let fields;
  if (op === 'right') {
    const rights = [...new Set((meta.mapping || []).map((m) => m.right_name).filter(Boolean))];
    fields = html`${field('a-right', 'สิทธิใหม่', html`<select id="a-right">${rights.map((r) => html`<option value="${r}" ${r === c.right_name ? raw('disabled') : ''}>${r}</option>`)}</select>`)}
      ${amountInput('ยอดลูกหนี้ใหม่ (ไม่ใส่ = คงยอดเดิม)')}`;
  } else if (op === 'amount') fields = amountInput('ยอดปรับ (บวกเพิ่ม ลบลด)');
  else if (op === 'splitPrb') fields = amountInput('ยอดที่แยกเป็น พ.ร.บ.', String(Math.min(Number(c.due) || 0, SPLIT_PRB_DEFAULT)));
  else if (op === 'splitCr') fields = amountInput('ยอดที่แยกเป็น CR');
  else if (op === 'result') {
    fields = html`${field('a-ref', 'เลขงวด', html`<input id="a-ref" maxlength="64" autocomplete="off">`)}
      ${field('a-payer', 'ผู้จ่าย', html`<select id="a-payer">${(meta.payers || []).map((p) => html`<option value="${p}">${p}</option>`)}</select>`)}
      ${amountInput('ยอดชดเชย')}`;
  } else fields = field('a-note', 'หมายเหตุ', html`<textarea id="a-note" maxlength="${NOTE_MAX}" rows="3">${c.note || ''}</textarea>`);
  return html`<form id="a-form"><h3>${OP_LABEL[op]}</h3>${fields}${op === 'note' ? '' : reasonField}
    <button class="btn btn-primary" type="submit">บันทึก</button> <button class="btn" type="button" id="a-back">กลับ</button></form>`.toString();
}

function detailHtml(d, canEdit, meta, rule = 'IPD') {
  const c = d.case || {};
  const results = (d.results || []).map((r) => html`<tr><td>${dash(r.ref)}</td><td>${dash(r.payer)}</td><td class="num">${fmtBaht(r.comp)}</td><td>${r.void === 'Y' ? 'ยกเลิก' : ''}</td></tr>`);
  const log = (d.log || []).map((l) => html`<li>${fmtDateTimeBE(l.ts)} · ${dash(l.username)} · ${dash(l.action)} · ${dash(l.field)}: ${dash(l.before)} → ${dash(l.after)}${l.ref ? html` · งวด ${l.ref}` : ''}${l.reason ? html` · ${l.reason}` : ''}</li>`);
  return html`<div id="d-main"><p>${dash(c.an)}${rule === 'OPD' && c.service_time ? ' ' + c.service_time : ''} · ${dash(c.hn)} · ${dash(c.name)} · ${dash(c.right_name)} · ${KIND_LABEL[c.kind] || dash(c.kind)}</p>
    <p>ภาระหนี้ ${fmtBaht(c.due)} · รับชำระลูกหนี้ ${fmtBaht(c.received)} · ลูกหนี้คงเหลือ ${fmtBaht(c.outstanding)} · <span class="badge ${c.status === 'ชำระแล้ว' ? 'badge-ok' : 'st-todo'}">${dash(c.status)}</span></p>
    ${c.note ? html`<p class="muted">${c.note}</p>` : ''}
    ${canEdit ? html`<div class="filters">${opsFor(rule).map((op) => html`<button type="button" class="btn adj-op" data-op="${op}" ${opBlocked(op, meta) ? raw('disabled') : ''} title="${opBlocked(op, meta)}">${OP_LABEL[op]}</button>`)}</div>` : ''}
    <h3>ผล REP</h3>${results.length ? html`<div class="table-wrap"><table><thead><tr><th>งวด</th><th>ผู้จ่าย</th><th class="num">ชดเชย</th><th></th></tr></thead><tbody>${results}</tbody></table></div>` : html`<p class="muted">ยังไม่มีข้อมูล</p>`}
    <h3>ประวัติการเปลี่ยนแปลง</h3>${log.length ? html`<ul>${log}</ul>` : html`<p class="muted">ยังไม่มีข้อมูล</p>`}</div>`.toString();
}

export async function mount(root, { params = {}, query = {} } = {}) {
  const reg = arRegOf(params);
  if (!reg) { root.innerHTML = note('ไม่พบทะเบียนนี้'); return; }
  if (!getSession()) { root.innerHTML = loginBox(`#/ar/${reg}/cases`); return; }
  if (!hasCap('view.individual')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const canEdit = hasCap('ar.edit');
  const rule = AR_REGS[reg].rule;
  const state = { page: Math.max(1, Math.floor(Number(query.page)) || 1), f: {}, meta: { status: 'loading', mapping: [], payers: [], groups: [] }, refreshOps: null };
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: 'ทะเบียนลูกหนี้ ' + AR_REGS[reg].short })}${regTabsHtml(reg, 'cases')}<div id="ar-unmapped"></div><p id="c-head" class="muted" aria-live="polite"></p>
    <div class="card">
      <form id="c-form" class="filters">
        <div class="field"><label for="c-group">กลุ่ม</label><select id="c-group"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label for="c-right">สิทธิ</label><select id="c-right"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label for="c-kind">ชนิด</label><select id="c-kind"><option value="">ทั้งหมด</option>${Object.keys(KIND_LABEL).filter((k) => rule !== 'OPD' || k !== 'PRB').map((k) => html`<option value="${k}">${KIND_LABEL[k]}</option>`)}</select></div>
        <div class="field"><label for="c-status">สถานะ</label><select id="c-status"><option value="">ทั้งหมด</option><option value="unpaid">ค้างชำระ</option><option value="paid">ชำระแล้ว</option></select></div>
        <div class="field"><label for="c-rep">REP</label><select id="c-rep"><option value="">ทั้งหมด</option><option value="rep">มีผล REP</option><option value="norep">ยังไม่มีผล REP</option></select></div>
        <div class="field"><label for="c-month">เดือนตั้งหนี้</label><input id="c-month" type="month"></div>
        <div class="field"><label for="c-ref">งวด</label><input id="c-ref" maxlength="64" autocomplete="off"></div>
        <div class="field"><label for="c-age">อายุหนี้</label><select id="c-age"><option value="">ทั้งหมด</option>${AGE_CHOICES.map((a) => html`<option value="${a}">${a}</option>`)}</select></div>
        <div class="field"><label for="c-q">${rule === 'OPD' ? 'ค้นหา VN / HN' : 'ค้นหา AN / HN'}</label><input id="c-q" type="search" maxlength="100" autocomplete="off"></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
        <button class="btn" type="button" id="c-export">ส่งออก Excel</button>
      </form>
      <p id="c-mask" class="muted"></p>
      <div id="c-list" aria-busy="true">${skeletonRows(5)}</div>
      <div id="c-pager"></div>
    </div>`.toString();
  const $ = (s) => root.querySelector(s);
  const listEl = $('#c-list'), pagerEl = $('#c-pager'), headEl = $('#c-head'), maskEl = $('#c-mask'), exportBtn = $('#c-export');
  const form = $('#c-form'), submitBtn = form.querySelector('button[type=submit]');
  const ids = { q: 'c-q', group: 'c-group', right: 'c-right', kind: 'c-kind', status: 'c-status', rep: 'c-rep', month: 'c-month', age: 'c-age', ref: 'c-ref' };
  const syncHash = () => { globalThis.history?.replaceState(null, '', `#/ar/${reg}/cases` + (state.page > 1 ? `?page=${state.page}` : '')); };
  let loadSeq = 0, loading = true, exporting = false;
  const updateButtons = () => { submitBtn.disabled = loading || exporting; exportBtn.disabled = loading || exporting; };
  updateButtons();

  const load = async (clamped = false) => {
    const seq = ++loadSeq;
    loading = true; updateButtons();
    listEl.setAttribute('aria-busy', 'true');
    try {
      const { data, meta } = await api('ar.cases.list', { reg, ...listParams({ ...state.f, page: state.page }) }, { withMeta: true });
      if (seq !== loadSeq) return;
      const total = data.total || 0;
      const pages = Math.max(1, Math.ceil(total / (data.pageSize || PAGE_SIZE)));
      if (state.page > pages && !clamped) { state.page = pages; syncHash(); return load(true); }
      const t = data.totals || {};
      headEl.textContent = `ผลกรอง ${fmtNum(total)} รายการ · ภาระหนี้ ${fmtBaht(t.due)} · รับชำระลูกหนี้ ${fmtBaht(t.received)} · ลูกหนี้คงเหลือ ${fmtBaht(t.outstanding)}`;
      maskEl.textContent = meta && meta.masked === false ? '' : 'ข้อมูลถูกปิดบางส่วนตาม PDPA';
      listEl.innerHTML = (data.rows || []).length ? caseRowsHtml(data.rows, { canEdit, rule }) : '<p class="muted">ยังไม่มีข้อมูล</p>';
      pagerEl.innerHTML = pagerHtml(state.page, pages);
    } catch (err) {
      if (seq !== loadSeq) return;
      headEl.textContent = '';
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
    state.f = {};
    for (const [k, id] of Object.entries(ids)) state.f[k] = root.querySelector('#' + id).value;
    state.page = 1; syncHash(); load();
  });

  function openAdjust(id) {
    openModal({ title: 'รายละเอียดลูกหนี้', bodyHtml: '<p class="muted">กำลังโหลด...</p>', onMount: (box, close) => {
      const body = box.querySelector('.modal-body');
      api('ar.cases.get', { reg, id }).then((d) => {
        const c = d.case || {};
        const applyOps = () => body.querySelectorAll('.adj-op').forEach((b) => { const r = opBlocked(b.dataset.op, state.meta); b.disabled = !!r; b.title = r; });
        state.refreshOps = applyOps;
        const showMain = () => {
          body.innerHTML = detailHtml(d, canEdit, state.meta, rule);
          body.querySelectorAll('.adj-op').forEach((b) => b.addEventListener('click', () => showForm(b.dataset.op)));
        };
        const showForm = (op) => {
          body.innerHTML = adjustForm(op, c, state.meta);
          body.querySelector('#a-back').addEventListener('click', showMain);
          const f = body.querySelector('#a-form');
          f.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const val = (s) => body.querySelector(s)?.value ?? '';
            const p = adjustPayload(op, { reason: val('#a-reason'), amount: val('#a-amount'), right_name: val('#a-right'), ref: val('#a-ref'), payer: val('#a-payer'), note: val('#a-note') });
            if (p.error) { toast(p.error, 'error'); return; }
            const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
            try {
              await api('ar.cases.adjust', { reg, id, ...p });
              toast('บันทึกแล้ว', 'success');
              close(); load();
            } catch (err) { toast((err && err.message) || 'บันทึกไม่สำเร็จ', 'error'); btn.disabled = false; }
          });
          body.querySelector('input,textarea,select')?.focus();
        };
        showMain();
      }).catch((err) => { body.innerHTML = html`<p role="alert">${(err && err.message) || 'โหลดรายละเอียดไม่สำเร็จ'}</p>`.toString(); });
    } });
  }
  listEl.addEventListener('click', (e) => {
    const tr = e.target.closest('.case-row');
    if (tr) openAdjust(tr.dataset.id);
  });

  exportBtn.addEventListener('click', async () => {
    if (exporting || loading) return;
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; }
    exporting = true; updateButtons();
    const { page: _page, ...snap } = listParams({ ...state.f });
    try {
      const { rows, masked } = await collectAllPages(api, 'ar.cases.list', { reg, ...snap });
      await api('audit.export', { module: 'ar.cases', rowCount: rows.length, masked }); // audit first: no file without a record
      exportXlsx(`ar-${reg}-cases.xlsx`, rule === 'OPD' ? CASE_EXPORT_HEADERS_OPD : CASE_EXPORT_HEADERS, caseExportRows(rows, rule));
    } catch (err) {
      toast((err && err.message) || 'ส่งออกไม่สำเร็จ', 'error');
    } finally { exporting = false; updateButtons(); }
  });

  load();
  api('ar.meta', { reg }).then((m) => {
    state.meta = { status: 'ok', mapping: m.mapping || [], payers: m.payers || [], groups: m.groups || [] };
    const banner = $('#ar-unmapped');
    if (banner) banner.innerHTML = unmappedBannerHtml(m);
    state.refreshOps?.();
    $('#c-group').insertAdjacentHTML('beforeend', state.meta.groups.map((g) => html`<option value="${g}">${g}</option>`).join(''));
    const rights = [...new Set(state.meta.mapping.map((x) => x.right_name).filter(Boolean))].sort();
    $('#c-right').insertAdjacentHTML('beforeend', rights.map((r) => html`<option value="${r}">${r}</option>`).join(''));
  }).catch((err) => {
    state.meta = { ...state.meta, status: 'failed' };
    state.refreshOps?.();
    const msg = 'โหลดตัวเลือกตัวกรองไม่สำเร็จ — ' + msgOf(err, 'ไม่ทราบสาเหตุ');
    maskEl.insertAdjacentHTML('afterend', html`<p class="imp-warn" role="alert">${msg}</p>`.toString());
    toast(msg, 'error');
  });
}
