import { html } from '../html.js';
import { fmtNum, fmtBaht, fmtDateTimeBE } from '../format.js';
import { workbookToModel } from '../dmis/xlsx-model.js';
import { MAX_FILE_BYTES } from '../dmis/import-run.js';

import { arRegOf } from './registers.js';

// A register key the build serves, else null ("not found").
export { arRegOf };

// Money/count with an explicit '+' on positive values (for before/after differences).
export const fmtSigned = (n) => (Number(n) > 0 ? '+' : '') + fmtNum(n);

export const NO_ROWS_MSG = 'ไม่พบแถวข้อมูลที่นำเข้าได้';

// The CR cell of a setup conflict row: old cr → new cr. With a staff CR split the file's cr replaces (crSplit), the old
// side is the CR row as it is now (setup-time cr + split) and a note says the split goes back to the MAIN row.
export function conflictCrCell(c) {
  const split = Number(c.crSplit) > 0 ? Number(c.crSplit) : 0;
  const note = split ? html`<div class="imp-warn">คืนยอดที่แยก CR ไว้ ${fmtBaht(split)} ให้แถวหลัก</div>` : '';
  return html`${fmtBaht(c.old.cr + split)} → ${fmtBaht(c.new.cr)}${note}`;
}

// Spec 6.2: every AR page that loads ar.meta warns while some cases have a right missing from MAPPING (count only).
export function unmappedBannerHtml(meta) {
  const n = Number(meta?.counts?.unmapped) || 0;
  if (n <= 0) return '';
  return html`<div class="imp-warn" role="status">มี ${fmtNum(n)} รายที่สิทธิยังไม่จับคู่ ยอดอยู่ในกลุ่ม "ยังไม่จับคู่สิทธิ" — ผู้ดูแลระบบจับคู่สิทธิได้ที่หน้าตั้งค่าลูกหนี้</div>`.toString();
}
const KIND_TEXT = { SETUP: 'ตั้งหนี้', REP: 'REP/Statement', MIGRATE: 'ย้ายทะเบียนเดิม' };
// The result word of an import (ar.imports.list's state); any other state reads 'ยังไม่เสร็จ'. The all-registers OPD
// setup page draws its history with these words too.
export const IMPORT_STATE_TEXT = Object.freeze({ done: 'สำเร็จ', cancelled: 'ยกเลิก' });

// The HOSxP visit exports of one month reach about 30 MB, so the debt setup pages take more than a REP file's 25 MB.
export const SETUP_MAX_FILE_BYTES = 50 * 1024 * 1024;

// A picked Excel file -> the sheet model the AR parsers read. Throws an Error whose message is Thai and fit to show.
// No cellDates: toYmd expects raw serials or text.
export async function readWorkbookModel(file, { maxBytes = MAX_FILE_BYTES } = {}) {
  const XLSX = globalThis.XLSX;
  if (!XLSX) throw new Error('โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ตแล้วรีเฟรชหน้า');
  if (file.size > maxBytes) throw new Error(`ไฟล์ใหญ่เกิน ${maxBytes / (1024 * 1024)} MB`);
  try {
    return workbookToModel(XLSX, XLSX.read(await file.arrayBuffer(), { type: 'array' }));
  } catch {
    throw new Error('อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ไฟล์ Excel');
  }
}

// The cells of one import history row (an ar.imports.list import): when, then `lead` (cells a page adds there, as
// html), who, the files, the rows and the result word.
export const importHistoryCells = (r, lead = '') => html`<td>${r.started_at ? fmtDateTimeBE(r.started_at) : '-'}</td>
    ${lead}<td>${r.username || '-'}</td><td>${r.file_names || '-'}</td><td class="num">${fmtNum(r.row_count)}</td>
    <td>${Object.hasOwn(IMPORT_STATE_TEXT, r.state) ? IMPORT_STATE_TEXT[r.state] : 'ยังไม่เสร็จ'}</td>`;

// Import history table for one kind, from ar.imports.list's `imports`.
export function importHistoryHtml(imports, kind) {
  const rows = (imports || []).filter((r) => r.kind === kind).map((r) => html`<tr>${importHistoryCells(r)}</tr>`);
  return html`<h2>ประวัติการนำเข้า${kind in KIND_TEXT ? ' ' + KIND_TEXT[kind] : ''}</h2>${rows.length
    ? html`<div class="table-wrap"><table><thead><tr><th>เมื่อ</th><th>ผู้นำเข้า</th><th>ไฟล์</th><th class="num">แถว</th><th>ผล</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : html`<p class="muted">ยังไม่มีข้อมูล</p>`}`.toString();
}
