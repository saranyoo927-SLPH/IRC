import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { openModal } from '../ui/modal.js';
import { skeletonRows } from '../auth-ui.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { arRegOf } from '../ar/view-util.js';
import { AR_REGS, regTabsHtml } from '../ar/registers.js';

const msgOf = (e, fallback) => (e && e.message) || fallback;
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);
const fail = (error) => ({ error });

// Receive form -> params of ar.refs.receive without reg ({ error } when the form is not valid).
export function receivePayload(values) {
  const v = values || {};
  const received_date = String(v.received_date ?? '').trim();
  const receipt_no = String(v.receipt_no ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(received_date)) return fail('กรุณาระบุวันที่รับเงิน');
  if (!receipt_no) return fail('กรุณาระบุเลขที่ใบเสร็จ');
  return { ref: String(v.ref ?? ''), received_date, receipt_no, voucher_no: String(v.voucher_no ?? '').trim(), note: String(v.note ?? '').trim() };
}

export function refsRowsHtml(rows, { canEdit = false, isAdmin = false, rule = 'IPD' } = {}) {
  const opd = rule === 'OPD';
  const body = (rows || []).map((r) => {
    const done = !!r.receipt_no;
    const btns = [
      canEdit && !done && Number(r.n_cases) > 0 ? html`<button type="button" class="btn ref-receive">ลงรับเงิน</button>` : '',
      isAdmin && done ? html`<button type="button" class="btn ref-unreceive">ยกเลิกการลงรับ</button>` : '',
      isAdmin && !done && Number(r.n_cases) > 0 ? html`<button type="button" class="btn ref-void">ยกเลิกผลงวดนี้</button>` : '',
    ];
    return html`<tr data-ref="${r.ref}"><td>${dash(r.ref)}</td><td>${dash(r.payer)}</td><td class="num">${fmtNum(r.n_cases)}</td>
      <td class="num">${fmtBaht(r.total_comp)}</td><td class="num">${fmtBaht(r.net)}</td>${opd ? '' : html`<td class="num">${fmtBaht(r.accrued)}</td>`}
      <td><span class="badge ${done ? 'badge-ok' : 'st-todo'}">${dash(r.status)}</span></td>
      <td>${r.received_date ? fmtDateBE(r.received_date) : '-'}</td><td>${dash(r.receipt_no)}</td><td>${dash(r.voucher_no)}</td><td>${dash(r.note)}</td>
      ${canEdit || isAdmin ? html`<td class="row-actions">${btns}</td>` : ''}</tr>`;
  });
  return html`<div class="table-wrap"><table><thead><tr><th>งวด</th><th>ผู้จ่าย</th><th class="num">ราย</th><th class="num">ยอดชดเชย</th><th class="num">ลูกหนี้รอชำระ</th>
    ${opd ? '' : html`<th class="num">รายได้ค้างรับ</th>`}<th>สถานะ</th><th>วันที่รับเงิน</th><th>เลขที่ใบเสร็จ</th><th>เลขที่ใบสำคัญ</th><th>หมายเหตุ</th>${canEdit || isAdmin ? html`<th><span class="sr-only">ดำเนินการ</span></th>` : ''}</tr></thead>
    <tbody>${body}</tbody></table></div>`.toString();
}

const field = (id, label, control) => html`<div class="field"><label for="${id}">${label}</label>${control}</div>`;

export async function mount(root, { params = {} } = {}) {
  const reg = arRegOf(params);
  if (!reg) { root.innerHTML = note('ไม่พบทะเบียนนี้'); return; }
  if (!getSession()) { root.innerHTML = loginBox(`#/ar/${reg}/receipts`); return; }
  if (!hasCap('view.reports')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const canEdit = hasCap('ar.edit'), isAdmin = hasCap('admin'), rule = AR_REGS[reg].rule;
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: 'ลงรับเงินต่องวด' + (rule === 'OPD' ? ' ' + AR_REGS[reg].short : '') })}${regTabsHtml(reg, 'receipts')}
    <div class="card"><div class="filters"><label class="ar-check"><input type="checkbox" id="f-open" checked> เฉพาะงวดที่ยังไม่ลงรับเงิน</label></div>
      <div id="f-list" aria-live="polite">${skeletonRows(5)}</div></div>`.toString();
  const listEl = root.querySelector('#f-list'), openEl = root.querySelector('#f-open');
  let seq = 0;

  async function load() {
    const my = ++seq;
    listEl.innerHTML = skeletonRows(5).toString();
    try {
      const { rows } = await api('ar.refs.list', { reg, ...(openEl.checked ? { open: true } : {}) });
      if (my !== seq) return;
      listEl.innerHTML = rows.length ? refsRowsHtml(rows, { canEdit, isAdmin, rule }) : '<p class="muted">ยังไม่มีข้อมูล</p>';
    } catch (e) {
      if (my === seq) listEl.innerHTML = note(msgOf(e, 'โหลดข้อมูลไม่สำเร็จ'));
    }
  }

  function receiveModal(ref) {
    openModal({ title: `ลงรับเงิน งวด ${ref}`, bodyHtml: html`<form id="rc-form">
      ${field('rc-date', 'วันที่รับเงิน', html`<input id="rc-date" type="date" required>`)}
      ${field('rc-no', 'เลขที่ใบเสร็จ', html`<input id="rc-no" maxlength="40" required>`)}
      ${field('rc-vo', 'เลขที่ใบสำคัญ', html`<input id="rc-vo" maxlength="40">`)}
      ${field('rc-note', 'หมายเหตุ', html`<input id="rc-note" maxlength="200">`)}
      <p id="rc-err" class="imp-warn" role="alert"></p>
      <button type="submit" class="btn btn-primary">บันทึก</button></form>`.toString(),
    onMount(box, close) {
      const q = (s) => box.querySelector(s);
      box.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const p = receivePayload({ ref, received_date: q('#rc-date').value, receipt_no: q('#rc-no').value, voucher_no: q('#rc-vo').value, note: q('#rc-note').value });
        if (p.error) { q('#rc-err').textContent = p.error; return; }
        const btn = q('button[type=submit]'); btn.disabled = true;
        try {
          await api('ar.refs.receive', { reg, ...p });
          toast('ลงรับเงินแล้ว', 'success'); close(); load();
        } catch (err) { q('#rc-err').textContent = msgOf(err, 'บันทึกไม่สำเร็จ'); btn.disabled = false; }
      });
    } });
  }

  // Admin actions: a reason is required and the user confirms before anything is sent.
  function reasonModal(ref, { title, warn, action, done }) {
    openModal({ title: `${title} งวด ${ref}`, bodyHtml: html`<form id="rs-form"><p class="imp-warn">${warn}</p>
      ${field('rs-reason', 'เหตุผล', html`<textarea id="rs-reason" maxlength="200" rows="3" required></textarea>`)}
      <label class="ar-check"><input type="checkbox" id="rs-ok"> ยืนยัน${title}</label>
      <p id="rs-err" class="imp-warn" role="alert"></p>
      <button type="submit" class="btn btn-primary">${title}</button></form>`.toString(),
    onMount(box, close) {
      const q = (s) => box.querySelector(s);
      box.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const reason = q('#rs-reason').value.trim();
        if (!reason) { q('#rs-err').textContent = 'กรุณาระบุเหตุผล'; return; }
        if (!q('#rs-ok').checked) { q('#rs-err').textContent = 'กรุณาติ๊กยืนยันก่อน'; return; }
        const btn = q('button[type=submit]'); btn.disabled = true;
        try {
          await api(action, { reg, ref, reason });
          toast(done, 'success'); close(); load();
        } catch (err) { q('#rs-err').textContent = msgOf(err, 'ดำเนินการไม่สำเร็จ'); btn.disabled = false; }
      });
    } });
  }

  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    const ref = btn?.closest('tr')?.dataset.ref;
    if (!ref) return;
    if (btn.classList.contains('ref-receive')) receiveModal(ref);
    else if (btn.classList.contains('ref-unreceive')) reasonModal(ref, { title: 'ยกเลิกการลงรับ', warn: 'งวดนี้จะกลับเป็นรอรับเงิน และรายที่เกี่ยวข้องกลับเป็นค้างชำระ', action: 'ar.refs.unreceive', done: 'ยกเลิกการลงรับแล้ว' });
    else if (btn.classList.contains('ref-void')) reasonModal(ref, { title: 'ยกเลิกผลงวดนี้', warn: 'ผลชดเชยของงวดนี้ทุกรายจะถูกยกเลิกและคำนวณใหม่', action: 'ar.refs.void', done: 'ยกเลิกผลงวดนี้แล้ว' });
  });
  openEl.addEventListener('change', load);
  load();
}
