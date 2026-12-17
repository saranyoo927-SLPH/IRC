// Date / fiscal-year / number helpers. Pure functions, no Google services.

function pad2_(n) {
  return String(n).padStart(2, '0');
}

// Fiscal year (Buddhist era) of a 'YYYY-MM-DD' string; FY starts 1 Oct. No Date use (timezone-safe).
function fyOfYmd_(ymd) {
  const parts = String(ymd).split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  return y + 543 + (m >= 10 ? 1 : 0);
}

// Newest first, back to the first fiscal year the system holds data for.
function fyOptions_(currentFy) {
  const out = [];
  for (let fy = Math.max(currentFy, CONFIG.FIRST_FY); fy >= CONFIG.FIRST_FY; fy--) out.push(fy);
  return out;
}

function dateParts_(y, m, d) {
  return { y: y, m: m, d: d, ymd: y + '-' + pad2_(m) + '-' + pad2_(d), monthKey: y + '-' + pad2_(m) };
}

// Accepts dd/mm/yyyy, yyyy-mm-dd, ISO strings, Buddhist-era years and Excel serial dates. Returns Gregorian parts or null.
function parseDateLoose_(v) {
  if (v === null || v === undefined || v === '') return null;
  const raw = String(v).trim();
  if (!raw) return null;

  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    const serial = Number(raw);
    if (serial > 20000 && serial < 100000) {
      const utc = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000); // the fraction is the time of day
      return dateParts_(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
    }
  }

  // A full timestamp carrying Z or a +-hh:mm offset is an instant: take its Bangkok (UTC+7) calendar date.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    const t = Date.parse(raw);
    if (Number.isFinite(t)) {
      const b = new Date(t + 7 * 3600000);
      return dateParts_(b.getUTCFullYear(), b.getUTCMonth() + 1, b.getUTCDate());
    }
  }

  const clean = raw.split('T')[0].replace(/\./g, '/').replace(/-/g, '/');
  const parts = clean.split('/').map(function (s) { return s.trim(); });
  if (parts.length !== 3) return null;

  let y, m, d;
  if (parts[0].length === 4) {
    y = Number(parts[0]); m = Number(parts[1]); d = Number(parts[2]);
  } else {
    d = Number(parts[0]); m = Number(parts[1]); y = Number(parts[2]);
  }
  if (y > 2500) y -= 543;
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return dateParts_(y, m, d);
}

function toNumeric_(v) {
  if (v === null || v === undefined) return null;
  const raw = String(v).trim();
  if (!raw || raw.toUpperCase() === '#N/A') return null;
  const num = Number(raw.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}

// Expands scientific notation (e.g. 1.10012345678E+12) back to a digit string.
function normalizeLongNumber_(v) {
  if (v === null || v === undefined) return '';
  const raw = String(v).trim();
  if (!raw) return '';
  if (/^\d+$/.test(raw)) return raw;
  if (/^\d+(?:\.\d+)?E[+-]?\d+$/i.test(raw)) {
    const pieces = raw.toUpperCase().split('E');
    const exponent = Number(pieces[1]);
    if (Number.isFinite(exponent)) {
      const ip = pieces[0].split('.');
      const decimalPart = ip[1] || '';
      const digits = (ip[0] + decimalPart).replace(/^0+/, '') || '0';
      const shift = exponent - decimalPart.length;
      if (shift >= 0) return digits + '0'.repeat(shift);
    }
  }
  return raw;
}

function pickFirst_(obj, keys) {
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!obj || !(key in obj)) continue;
    const value = obj[key];
    if (value !== null && value !== undefined && String(value).trim() !== '') return value;
  }
  return '';
}

// Epoch ms -> 'YYYY-MM-DDTHH:mm:ss+07:00' (Bangkok is UTC+7, no DST).
function toBangkokIso_(ms) {
  return new Date(ms + 7 * 3600000).toISOString().slice(0, 19) + '+07:00';
}
