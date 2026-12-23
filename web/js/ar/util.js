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

// Excel serial (20000 <= n < 300000, time fraction dropped), dd/mm/yyyy, yyyy-mm-dd, yyyymmdd (8 digits, text or a whole
// number: the HOSxP OPD service export) or Date -> 'YYYY-MM-DD' (C.E.); years >= 2400 are B.E.; unreadable -> ''.
export function toYmd(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === 'number') {
    if (v >= 20000 && v < 300000) return fromSerial(v);
    return Number.isInteger(v) && v >= 10000000 && v <= 99999999 ? toYmd(String(v)) : '';
  }
  const s = String(v).trim();
  if (/^\d{5,6}(\.\d+)?$/.test(s)) { const n = Number(s); return n >= 20000 && n < 300000 ? fromSerial(n) : ''; }
  const ce = (y) => (y >= 2400 ? y - 543 : y);
  let m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return iso(ce(Number(m[1])), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s.*)?$/);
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

// Ruling R20: an amount cell of a REP or setup file. Blank and a lone '-' (accounting zero) are 0; '(1,000)' is −1000;
// the Unicode minus '−' counts as '-'; ',', spaces and '฿' are ignored. Anything else that is not a number -> null,
// which the parsers turn into a row error naming the column and the row number.
export function toAmount(v) {
  if (v == null) return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/[,\s฿]/g, '').replace(/\u2212/g, '-');
  if (s === '' || s === '-') return 0;
  let sign = 1;
  const paren = /^\((.*)\)$/.exec(s);
  if (paren) { s = paren[1]; sign = -1; if (!/^\d/.test(s)) return null; }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = sign * Number(s);
  return n === 0 ? 0 : n;
}

// Text of the row error for an amount cell toAmount could not read.
export const amountError = (column, rowNo) => `ยอดในคอลัมน์ "${column}" อ่านไม่ได้ แถวที่ ${rowNo}`;

// Money to 2 decimals like Excel ROUND and the backend's arRound2_: half away from zero on the 15-significant-digit
// value (8.575 -> 8.58, -8.575 -> -8.58); never -0.
export const round2 = (n) => {
  const x = Number(n);
  const r = Math.sign(x) * Math.round(Number((Math.abs(x) * 100).toPrecision(15))) / 100;
  return r === 0 ? 0 : r;
};

// Index of the first row (within `limit` rows) holding every word of `required` as a cell, or -1.
export function findHeaderRow(rows, required, limit = 15) {
  const want = required.map(normText);
  for (let r = 0; r < Math.min(rows.length, limit); r++) {
    const cells = new Set((rows[r] || []).map(normText));
    if (want.every((w) => cells.has(w))) return r;
  }
  return -1;
}
