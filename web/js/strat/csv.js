// Pure CSV reading for the budget page preview. The file never leaves the browser:
// no network call, no storage, nothing logged.
export const CSV_MAX_BYTES = 2 * 1024 * 1024;
export const CSV_MAX_ROWS = 500;
const TEXT_MAX = 200;
const RE_STRATEGY_NO = /^\s*([1-5])/;
const RE_NUM = /^[-+]?\d+(\.\d+)?$/;

export function parseCsv(text) {
  const s = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', quoted = false, any = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"' && cell === '') { quoted = true; any = true; }
    else if (c === ',') { row.push(cell); cell = ''; any = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      if (any || cell !== '') { row.push(cell); rows.push(row); }
      row = []; cell = ''; any = false;
    } else { cell += c; any = true; }
  }
  if (any || cell !== '') { row.push(cell); rows.push(row); }
  return rows;
}

export function csvNum(s) {
  let t = String(s ?? '').trim().replace(/[๐-๙]/g, (d) => String(d.charCodeAt(0) - 0x0E50))
    .replace(/[,\s฿]|บาท/g, '');
  if (t === '' || t === '-' || t === '—') return null;
  const m = /^\((.*)\)$/.exec(t);
  if (m) t = '-' + m[1];
  if (!RE_NUM.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

const text = (v) => String(v ?? '').trim().slice(0, TEXT_MAX);

export function projectsFromCsv(src) {
  const rows = parseCsv(src);
  const h = rows.findIndex((r) => r.some((c) => { const t = String(c).trim(); return t === 'โครงการ' || t === 'ลำดับ'; }));
  if (h < 0) return { projects: [], truncated: false };
  const projects = [];
  let truncated = false;
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i];
    const name = text(r[1]);
    if (name === '') continue;
    // A blank ลำดับ marks a total or group row (the legacy page skips it too).
    if (String(r[0] ?? '').trim() === '') continue;
    if (projects.length >= CSV_MAX_ROWS) { truncated = true; break; }
    const strategy = text(r[2]);
    const m = RE_STRATEGY_NO.exec(strategy);
    const responsible = text(r[3]);
    const budget = csvNum(r[4]);
    const spent = csvNum(r[9]);
    let remaining = csvNum(r[10]);
    if (remaining === null && budget !== null && spent !== null) remaining = Math.round((budget - spent) * 100) / 100;
    projects.push({
      id: projects.length + 1,
      name,
      strategy,
      strategyNo: m ? Number(m[1]) : null,
      responsible: responsible === '' ? null : responsible,
      budget,
      approved: csvNum(r[8]),
      spent,
      remaining,
      projectType: text(r[5]),
      planType: text(r[6]),
      status: text(r[7]),
      monthly: Array.from({ length: 12 }, (_, k) => csvNum(r[11 + k])),
    });
  }
  return { projects, truncated };
}

export function csvFileProblem(file) {
  if (!file || !/\.csv$/i.test(String(file.name ?? ''))) return 'รองรับเฉพาะไฟล์ .csv';
  if (!(file.size <= CSV_MAX_BYTES)) return 'ไฟล์ใหญ่เกิน 2 MB';
  return null;
}
