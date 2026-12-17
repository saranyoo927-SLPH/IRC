const DASH = '—';
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

const int = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
const dec2 = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function num(n) {
  if (typeof n === 'number') return Number.isFinite(n) ? n : null;
  if (typeof n === 'string' && n.trim() !== '') {
    const x = Number(n);
    return Number.isFinite(x) ? x : null;
  }
  return null;
}

// Prefix '-' only when the displayed magnitude is non-zero; `body` is already formatted from |x|.
function signed(x, body, prefix = '') {
  return (x < 0 && /[1-9]/.test(body) ? '-' : '') + prefix + body;
}

const grouped = (x) => (Number.isInteger(x) ? int : dec2).format(Math.abs(x));

export function fmtNum(n) {
  const x = num(n);
  return x === null ? DASH : signed(x, grouped(x));
}

export function fmtBaht(n) {
  const x = num(n);
  return x === null ? DASH : signed(x, grouped(x), '฿');
}

// Takes a value already in percent (43.3333 -> '43.3%').
export function fmtPct(n) {
  const x = num(n);
  return x === null ? DASH : signed(x, Math.abs(x).toFixed(1)) + '%';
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

// ISO instant -> "dd/mm/yyyy(BE) HH:mm" in Bangkok time (UTC+7); DASH when unparseable.
export function fmtDateTimeBE(iso) {
  const t = new Date(iso).getTime();
  if (typeof iso !== 'string' || !Number.isFinite(t)) return DASH;
  const d = new Date(t + 7 * 3600 * 1000);
  const p = (v) => String(v).padStart(2, '0');
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear() + 543} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

export function monthLabelBE(monthKey) {
  if (typeof monthKey !== 'string') return DASH;
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return DASH;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return DASH;
  return `${MONTHS[mo - 1]} ${Number(m[1]) + 543}`;
}
