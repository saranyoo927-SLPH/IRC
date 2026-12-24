// Pure logic of the PP Claim work queue page (testable without a DOM).
import { safeCell } from './csv.js';
export const TYPE_LABEL = {
  unpaid: 'ยังไม่พบ Statement',
  partial: 'ชดเชยต่ำกว่าสิทธิ',
  'rep-confirmed': 'พบ REP · Evidence Gap',
  ambiguous: 'ยอดกำกวม · รอยืนยัน',
  'data-error': 'ข้อมูลไม่สมบูรณ์และยังจับคู่ไม่ได้',
  'price-mismatch': 'ราคา / Rule ต้องตรวจ',
  'statement-unmatched': 'Statement ผูกบริการไม่ได้',
  residual: 'ยอดคงเหลืออธิบายไม่ได้',
  'ktb-missing': 'ยังไม่พบใน KTB',
  'pp-candidate': 'อาจตกหล่นจาก PP Fee schedule',
};
export const LEVEL_LABEL = { critical: 'วิกฤต', high: 'สูง', medium: 'กลาง', low: 'ต่ำ' };
export const STATE_LABEL = { TODO: 'รอดำเนินการ', IN_PROGRESS: 'กำลังดำเนินการ', RESUBMITTED: 'ส่งเบิกแก้ไขแล้ว', WONT_FIX: 'ไม่ดำเนินการ', CLOSED: 'ปิดจากข้อมูลต้นทาง' };
export const MANUAL_STATES = ['TODO', 'IN_PROGRESS', 'RESUBMITTED', 'WONT_FIX'];

// The state filter: backend value -> label.
export const STATE_FILTER = [['open', 'งานที่ยังเปิด'], ...MANUAL_STATES.map((s) => [s, STATE_LABEL[s]]), ['closed', STATE_LABEL.CLOSED]];

const SATANG = (v) => Math.round(Number(v) * 100);

// Sum of the allocated amounts against the Statement's PP(AI), compared in satang. diff = allocated - pp (baht).
export function verifyCheck(lines, pp) {
  let sum = 0, valid = Array.isArray(lines) && lines.length > 0;
  for (const l of lines || []) {
    const s = SATANG(l && l.amount);
    if (!Number.isFinite(s)) valid = false; else sum += s;
  }
  const target = SATANG(pp);
  if (!Number.isFinite(target)) return { ok: false, diff: NaN };
  const d = sum - target;
  return { ok: valid && d === 0, diff: d / 100 };
}

// Picks from the form -> the alloc to send. invalid: a ticked line has a non-integer/<1 qty or an amount that is not > 0, or none is ticked.
export function verifyLines(picks) {
  const alloc = [];
  let invalid = false;
  for (const p of picks || []) {
    if (!p.on) continue;
    const qty = Number(p.qty), amount = Number(p.amount);
    if (!Number.isInteger(qty) || qty < 1 || !Number.isFinite(amount) || !(amount > 0) || String(p.amount).trim() === '') invalid = true;
    alloc.push({ svcId: p.svcId, qty, amount });
  }
  if (!alloc.length) invalid = true;
  return { alloc, invalid };
}

// Closed cases have no level, so the level filter does not apply to them.
export const levelApplies = (state) => state !== 'closed';

// Filter form -> pp.work.list params (without page); empty values are left out.
export function listParams(f, fy) {
  const p = { fy };
  for (const k of ['type', 'level', 'fund', 'month', 'state', 'assignee']) if (f[k]) p[k] = f[k];
  if (!levelApplies(f.state)) delete p.level;
  if (f.mine) p.mine = true;
  return p;
}

export const CSV_HEADERS = ['ระดับ', 'คะแนน', 'ประเภท', 'กองทุน', 'เดือน', 'บริการ', 'เลข HN', 'เลขบัตร', 'ชื่อ-สกุล', 'ยอดเสี่ยง', 'อายุ (วัน)',
  'สถานะติดตาม', 'ผู้รับผิดชอบ', 'หมายเหตุ', 'เหตุผล', 'คำแนะนำ'];

// Masked values are exported exactly as the server returned them. A closed row has no level/score/person: those cells stay empty.
// Every cell goes through safeCell: notes, reasons and service names are free text.
export function csvRows(rows) {
  return (rows || []).map((r) => {
    const open = !!r.level;
    return [LEVEL_LABEL[r.level] || '', open ? r.score : '', TYPE_LABEL[r.type] || r.type, r.fund, r.month, r.service, r.hn, r.cid, r.name,
      open ? r.risk : '', open ? r.days : '', STATE_LABEL[r.state] || r.state, r.assignee, r.note, r.reason, r.recommendation].map(safeCell);
  });
}

export const csvFilename = (fy) => `pp-work-${fy}.csv`;
