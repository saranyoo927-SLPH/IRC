// Shared STRAT constants (display rules carried over from the legacy strategy tab; no data values here).
export const STRAT_NAMES = ['PP&P Excellence', 'Service Excellence', 'People Excellence', 'Governance Excellence', 'Health Economic'];
export const STRAT_COLORS = ['#6366f1', '#10b981', '#f97316', '#ec4899', '#8b5cf6'];
export const ST_PASS = '#10b981';
export const ST_FAIL = '#f43f5e';
export const ST_WAIT = '#64748b';
export const NAMES_NOTE = 'เข้าสู่ระบบเพื่อดูชื่อผู้รับผิดชอบ';

const TH_MONTHS = ['ต.ค.', 'พ.ย.', 'ธ.ค.', 'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.'];

// The 12 fiscal-year month labels for a Buddhist-era fiscal year (Oct-Dec belong to the previous year), like stratMonths_ in the hub.
export function fyMonths(fy) {
  const y = Number(fy);
  if (fy === null || fy === undefined || fy === '' || !Number.isFinite(y)) return null;
  const yy = Math.floor(y) % 100;
  return TH_MONTHS.map((m, i) => m + String((i < 3 ? yy + 99 : yy) % 100).padStart(2, '0'));
}
