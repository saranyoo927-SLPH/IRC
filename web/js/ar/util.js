// Cell readers shared by the AR file parsers. Pure, no DOM. Values are always returned as text/number/'' (never undefined).

const pad2 = (n) => String(n).padStart(2, '0');

export function normText(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? (Number.isInteger(v) ? BigInt(v).toString() : String(v)) : '';
  return String(v).replace(/\s+/g, ' ').trim();
}

function iso(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return '';
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;
}

// Serial -> date. Staff typed B.E. years that Excel stored as year 25xx (serial ~244000): y >= 2400 is shifted to C.E.;
// 29 Feb that does not exist in the C.E. year becomes 28 Feb.
const fromSerial = (n) => {
  const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
  let y = t.getUTCFullYear();
  const m = t.getUTCMonth() + 1, d = t.getUTCDate();
  if (y >= 2400) y -= 543;
  return iso(y, m, d) || iso(y, m, d - 1);
};

// Excel serial (20000 <= n < 300000, time fraction dropped), dd/mm/yyyy, yyyy-mm-dd or Date -> 'YYYY-MM-DD' (C.E.); years >= 2400 are B.E.; unreadable -> ''.
export function toYmd(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === 'number') return v >= 20000 && v < 300000 ? fromSerial(v) : '';
  const s = String(v).trim();
  if (/^\d{5,6}(\.\d+)?$/.test(s)) { const n = Number(s); return n >= 20000 && n < 300000 ? fromSerial(n) : ''; }
  const ce = (y) => (y >= 2400 ? y - 543 : y);
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/);
  if (m) return iso(ce(Number(m[3])), Number(m[2]), Number(m[1]));
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (m) return iso(ce(Number(m[1])), Number(m[2]), Number(m[3]));
  return '';
}

// Number from a number or text with ',', spaces and '฿'; empty or unreadable -> null.
export function toNum(v) {
  if (v == null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[,\s฿]/g, '');
  if (s === '' || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Index of the first row (within `limit` rows) holding every word of `required` as a cell, or -1.
export function findHeaderRow(rows, required, limit = 15) {
  const want = required.map(normText);
  for (let r = 0; r < Math.min(rows.length, limit); r++) {
    const cells = new Set((rows[r] || []).map(normText));
    if (want.every((w) => cells.has(w))) return r;
  }
  return -1;
}
