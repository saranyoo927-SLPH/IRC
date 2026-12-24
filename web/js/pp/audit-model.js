// Pure logic of the fund/person audit page (#/pp/audit).
import { safeCell } from './csv.js';

// Texts of the legacy statusBadge, one per status the engine emits.
export const STATUS_LABEL = {
  paid: 'ได้รับชดเชย',
  partial: 'ชดเชยบางส่วน',
  'rep-confirmed': 'พบ REP · ยังไม่มีหลักฐานพอจัดสรร',
  'evidence-only': 'ข้อมูลประกอบ · ไม่มีมูลค่าชดเชย',
  ambiguous: 'จับคู่หลายรายการ',
  unpaid: 'ยังไม่พบชดเชย',
  ineligible: 'ไม่ผ่านเกณฑ์',
  'paid-ineligible': 'ได้เงินแม้เกินเกณฑ์',
  'ktb-paid': 'จ่ายแล้วทาง KTB',
  'ktb-denied': 'KTB ไม่ชดเชย · ติดตามที่ DMIS',
  'ktb-sso': 'ประกันสังคมจ่าย (KT099)',
  'ktb-waiting': 'รอผล KTB',
  'ktb-missing': 'ยังไม่พบใน KTB',
};

export const REF_SOURCE_LABEL = { raw: 'ทะเบียน', sameDay: 'บริการวันเดียวกัน', backfill: 'Statement', none: 'ไม่มี' };

export const QUERY_HINT = 'ค้นหาด้วย HN (ไม่เกิน 9 หลัก) หรือเลขบัตร 13 หลัก';

// Only the digits of q, and only when they are an HN (1-9 digits) or an ID number (13); '' otherwise (names, odd lengths).
export function normalizeQuery(q) {
  const d = String(q ?? '').replace(/\D/g, '');
  return (d.length >= 1 && d.length <= 9) || d.length === 13 ? d : '';
}

// Filter state -> pp.services.list params (without page). Empty filters are left out.
export function listParams(f, fy) {
  const p = { fy };
  if (f.fund) p.fund = f.fund;
  if (f.month) p.month = f.month;
  if (f.status) p.status = f.status;
  if (f.q) p.q = f.q;
  return p;
}

export const CSV_HEADERS = ['วันที่', 'กองทุน', 'บริการ', 'ชื่อ-สกุล', 'เลข HN', 'เลขบัตร', 'เลข REP', 'ลำดับ SEQ', 'ที่มา REP/SEQ',
  'ตามสิทธิ', 'PP(AI) ที่ได้รับ', 'สถานะ', 'เหตุผล'];

// Masked values are exported exactly as the server returned them. A Krungthai-route row leaves PP(AI) empty: its
// paid amount is KTB money, counted in DMIS.
export function csvRows(rows) {
  return (rows || []).map((r) => [r.date, r.fund, r.service, r.name, r.hn, r.cid, r.rep, r.seq, REF_SOURCE_LABEL[r.refSource] || r.refSource,
    r.expected, r.route === 'ktb' ? '' : r.paid, STATUS_LABEL[r.status] || r.status, r.reason].map(safeCell));
}

export const csvFilename = (fy) => `pp-audit-${fy}.csv`;
