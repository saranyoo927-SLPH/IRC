const DASH = '—';
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

const int = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
const dec2 = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function num(n) {
  if (n === null || n === undefined || n === '') return null;
  const x = typeof n === 'number' ? n : Number(n);
  return Number.isFinite(x) ? x : null;
}

export function fmtNum(n) {
  const x = num(n);
  return x === null ? DASH : (Number.isInteger(x) ? int : dec2).format(x);
}

export function fmtBaht(n) {
  const x = num(n);
  return x === null ? DASH : '฿' + (Number.isInteger(x) ? int : dec2).format(x);
}

// Takes a value already in percent (43.3333 -> '43.3%').
export function fmtPct(n) {
  const x = num(n);
  return x === null ? DASH : x.toFixed(1) + '%';
}

function validDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function fmtDateBE(ymd) {
  if (typeof ymd !== 'string') return DASH;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return DASH;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!validDate(y, mo, d)) return DASH;
  return `${m[3]}/${m[2]}/${y + 543}`;
}

export function monthLabelBE(monthKey) {
  if (typeof monthKey !== 'string') return DASH;
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return DASH;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return DASH;
  return `${MONTHS[mo - 1]} ${Number(m[1]) + 543}`;
}
