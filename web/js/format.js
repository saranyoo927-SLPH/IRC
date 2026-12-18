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

// Like fmtNum but always two decimals (a whole number shows .00).
export function fmtNum2(n) {
  const x = num(n);
  return x === null ? DASH : signed(x, dec2.format(Math.abs(x)));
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

// "ปีงบ 2570 (ต.ค.69–ก.ย.70)": the fiscal year runs 1 Oct of the year before to 30 Sep.
export function fyLabel(fy) {
  const y = Number(fy);
  if (!Number.isInteger(y)) return DASH;
  return `ปีงบ ${y} (ต.ค.${String(y - 1).slice(-2)}–ก.ย.${String(y).slice(-2)})`;
}

export const FIRST_FY = 2569;

// Current Thai fiscal year (BE): 1 Oct - 30 Sep, Bangkok time (UTC+7).
export function currentFyBE(nowMs = Date.now()) {
  const d = new Date(nowMs + 7 * 3600 * 1000);
  const y = d.getUTCFullYear();
  return d.getUTCMonth() + 1 >= 10 ? y + 544 : y + 543;
}

// Fiscal years offered in a year filter, newest first, back to FIRST_FY.
export function fyList(current = currentFyBE()) {
  const out = [];
  for (let fy = Math.max(current, FIRST_FY); fy >= FIRST_FY; fy--) out.push(fy);
  return out;
}

export function monthLabelBE(monthKey) {
  if (typeof monthKey !== 'string') return DASH;
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return DASH;
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return DASH;
  return `${MONTHS[mo - 1]} ${Number(m[1]) + 543}`;
}
