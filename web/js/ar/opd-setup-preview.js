// The preview of one staged OPD setup import (ar.import.preview of kind SETUP): visits new, same and in conflict, the
// amounts by account, the rights not mapped and the conflicts to tick. Drawn by the per-register setup page
// (views/ar-opd-setup.js) and by the all-registers setup step (ar/opd-setup-step.js, also step 1 of the import hub).
import { html, raw } from '../html.js';
import { fmtNum, fmtBaht } from '../format.js';
import { conflictCrCell, fmtSigned } from './view-util.js';
import { visitLabelBE } from './opd-forms.js';

const rightChange = (o, n) => (o.right !== n.right ? html`<div class="imp-warn">สิทธิ ${o.right || '-'} → ${n.right || '-'}</div>` : '');

// preview.conflicts: `an` is the backend's visit label (HN masked unless view.hn); selected: Set of ticked row indexes.
export function opdConflictTableHtml(conflicts, selected) {
  const body = (conflicts || []).map((c) => html`<tr><td><input type="checkbox" class="cf-sel" data-i="${c.i}" ${selected.has(c.i) ? raw('checked') : ''} aria-label="ปรับตามไฟล์ใหม่"></td>
    <td>${visitLabelBE(c.an)}</td><td>${c.name}</td><td class="num">${fmtBaht(c.old.setup)}</td><td class="num">${fmtBaht(c.new.setup)}</td>
    <td class="num">${fmtSigned(c.new.setup - c.old.setup)}</td><td class="num">${conflictCrCell(c)}${rightChange(c.old, c.new)}</td></tr>`);
  return html`<div class="table-wrap"><table><thead><tr><th><span class="sr-only">เลือก</span></th><th>ครั้งบริการ</th><th>ชื่อ-สกุล</th><th class="num">ยอดเดิม</th>
    <th class="num">ยอดใหม่</th><th class="num">ผลต่าง</th><th class="num">CR</th></tr></thead><tbody>${body}</tbody></table></div>`.toString();
}

// The defaults draw this page's own preview; the all-registers page draws one per register under its own heading, with
// the register in the ids (idPrefix) and no <h2>.
export function previewHtml(pv, selected, { idPrefix = 's-', heading = true } = {}) {
  const acc = (pv.byAccount || []).map((a) => html`<tr><td>${a.ar_account || '-'}</td><td>${a.group}</td><td class="num">${fmtNum(a.n)}</td>
    <td class="num">${fmtBaht(a.gross)}</td><td class="num">${fmtBaht(a.main)}</td><td class="num">${fmtBaht(a.cr)}</td></tr>`);
  const c = pv.counts || {};
  return html`${heading ? html`<h2>ตรวจก่อนนำเข้า</h2>` : ''}
    <p>ทั้งหมด ${fmtNum(pv.total)} ครั้งบริการ · ใหม่ ${fmtNum(c.new)} · ซ้ำยอดเท่าเดิม (ข้าม) ${fmtNum(c.same)} · ขัดแย้ง ${fmtNum(c.conflict)}</p>
    <h3>ยอดตามบัญชี (รายการใหม่)</h3>${acc.length ? html`<div class="table-wrap"><table><thead><tr><th>บัญชี</th><th>กลุ่ม</th><th class="num">ครั้ง</th><th class="num">ยอดตั้งหนี้</th><th class="num">หลัก</th><th class="num">CR</th></tr></thead><tbody>${acc}</tbody></table></div>` : html`<p class="muted">ยังไม่มีข้อมูล</p>`}
    ${(pv.unmapped || []).length ? html`<h3>สิทธิที่ยังไม่จับคู่</h3><p class="muted">ไปจับคู่สิทธิในหน้าตั้งค่าลูกหนี้ ยอดจะอยู่ในกลุ่ม "ยังไม่จับคู่" จนกว่าจะจับคู่</p>
      <ul>${pv.unmapped.map((u) => html`<li>${u.right_name || '(ไม่ระบุสิทธิ)'} · ${fmtNum(u.n)} ครั้ง</li>`)}</ul>` : ''}
    ${pv.conflictTotal ? html`<h3>รายการขัดแย้ง ${fmtNum(pv.conflictTotal)} รายการ</h3>
      <p class="muted">ยอดต่างจากที่ตั้งไว้ ติ๊กรายการที่ต้องการปรับตามไฟล์ใหม่ รายการที่ไม่ติ๊กจะคงเดิม</p>
      ${pv.conflictTotal > (pv.conflicts || []).length ? html`<div class="imp-warn">แสดง ${fmtNum(pv.conflicts.length)} รายการแรก ใช้ "ปรับทุกรายการที่ขัดแย้ง" เพื่อครอบคลุมทั้งหมด</div>` : ''}
      <label class="ar-check"><input type="checkbox" id="${idPrefix}all"> ปรับทุกรายการที่ขัดแย้ง (${fmtNum(pv.conflictTotal)})</label>
      <div id="${idPrefix}conf">${raw(opdConflictTableHtml(pv.conflicts, selected))}</div>` : ''}`.toString();
}
