// Readers for the three HOSxP setup files (main list, INSTRUMENT, REFER) and the merge into one row per AN.
import { normText, toYmd, toNum, round2, findHeaderRow } from './util.js';

const BAD_FILE = 'ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก';
const OPD_FILE = 'ไฟล์นี้เป็นทะเบียนตั้งหนี้ผู้ป่วยนอก (OPD) — หน้านี้รับเฉพาะไฟล์ผู้ป่วยใน';

export function detectSetupKind(headers) {
  const h = new Set(headers.map(normText));
  const has = (...n) => n.every((x) => h.has(x));
  // INSTRUMENT and REFER files also carry the right name and burden columns, so they are tested before MAIN.
  if (has('AN', 'Instrument')) return 'INST';
  if (has('AN', '50 กม.แรก', 'เกิน 50 กม.')) return 'REFER';
  // the OPD setup export has the same columns but no discharge date; it must not be read as IPD MAIN
  if (has('AN', 'วันจำหน่าย', 'ชื่อสิทธิ', 'ภาระหนี้')) return 'MAIN';
  return null;
}

// first column index per header text (the first of repeated headers is HOSxP's own)
function firstIndex(headers) {
  const map = new Map();
  headers.forEach((h, c) => { const k = normText(h); if (k && !map.has(k)) map.set(k, c); });
  return (name) => (map.has(name) ? map.get(name) : -1);
}

export function parseSetupFile(model) {
  for (const name of model.sheetNames) {
    const rows = model.sheets[name].rows || [];
    const hr = findHeaderRow(rows, ['AN']);
    if (hr < 0) continue;
    const headers = (rows[hr] || []).map(normText);
    const kind = detectSetupKind(headers);
    if (!kind) {
      if (headers.includes('AN') && headers.includes('ชื่อสิทธิ') && headers.includes('ภาระหนี้') && !headers.includes('วันจำหน่าย')) return { error: OPD_FILE };
      continue;
    }
    const col = firstIndex(headers);
    const cell = (row, name) => { const c = col(name); return c < 0 ? undefined : row[c]; };
    const out = [];
    let skipped = 0;
    for (let r = hr + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (!row.some((v) => normText(v) !== '')) continue;
      const an = normText(cell(row, 'AN'));
      if (!an || normText(cell(row, 'ที่')) === 'รวม') { skipped++; continue; }
      if (kind === 'MAIN') {
        let gross = toNum(cell(row, 'ภาระหนี้'));
        if (gross === null) gross = round2((toNum(cell(row, 'ค่าใช้จ่าย')) || 0) - (toNum(cell(row, 'ส่วนลด')) || 0) - (toNum(cell(row, 'ชำระแล้ว')) || 0));
        out.push({
          an, hn: normText(cell(row, 'HN')), name: normText(cell(row, 'ชื่อผู้ป่วย')),
          admit_date: toYmd(cell(row, 'วันรับรักษา')), disch_date: toYmd(cell(row, 'วันจำหน่าย')),
          right_name: normText(cell(row, 'ชื่อสิทธิ')), gross,
        });
      } else if (kind === 'INST') {
        out.push({ an, amount: toNum(cell(row, 'Instrument')) || 0 });
      } else {
        out.push({ an, amount: round2((toNum(cell(row, '50 กม.แรก')) || 0) + (toNum(cell(row, 'เกิน 50 กม.')) || 0)) });
      }
    }
    return { kind, rows: out, skipped };
  }
  return { error: BAD_FILE };
}

// Drops a file whose rows are exactly those of an earlier file of the same kind (a copied file). Partial overlaps stay.
export function dedupeSetupFiles(files) {
  const seen = new Set();
  const kept = [];
  let dupFiles = 0;
  for (const f of files) {
    const key = `${f.kind}|${JSON.stringify(f.rows.map((r) => JSON.stringify(Object.keys(r).sort().map((k) => [k, r[k]]))).sort())}`;
    if (seen.has(key)) { dupFiles++; continue; }
    seen.add(key);
    kept.push(f);
  }
  return { files: kept, dupFiles };
}

// INST / REFER rows of one kind where an AN seen in several files counts only from the last of them (a re-export
// replaces, not adds). Returns the rows kept and the number of ANs that were in more than one file.
export function lastFileCrRows(files, kind) {
  const last = new Map();
  const seen = new Map();
  files.forEach((f, i) => {
    if (f.kind !== kind) return;
    for (const r of f.rows) {
      if (last.has(r.an) && last.get(r.an) !== i) seen.set(r.an, true);
      last.set(r.an, i);
    }
  });
  const rows = [];
  files.forEach((f, i) => { if (f.kind === kind) for (const r of f.rows) if (last.get(r.an) === i) rows.push(r); });
  return { rows, dup: seen.size };
}

// files: results of parseSetupFile in file-name order. A later MAIN file wins for an AN seen before.
export function combineSetup(allFiles) {
  const { files, dupFiles } = dedupeSetupFiles(allFiles);
  const stats = { zero: 0, negative: 0, crOverGross: 0, crNoMain: 0, dupAcross: 0, dupFiles, dupAcrossCr: 0 };
  const main = new Map();
  files.forEach((f, i) => {
    if (f.kind !== 'MAIN') return;
    for (const r of f.rows) {
      const prev = main.get(r.an);
      if (prev && prev.file !== i) stats.dupAcross++;
      main.set(r.an, { file: i, row: r });
    }
  });
  const cr = new Map();
  for (const kind of ['INST', 'REFER']) {
    const { rows: kept, dup } = lastFileCrRows(files, kind);
    stats.dupAcrossCr += dup;
    for (const r of kept) cr.set(r.an, (cr.get(r.an) || 0) + r.amount);
  }
  for (const an of cr.keys()) if (!main.has(an)) stats.crNoMain++;
  const rows = [];
  for (const { row } of main.values()) {
    let c = round2(cr.get(row.an) || 0);
    if (c > 0 && c > row.gross) { c = 0; stats.crOverGross++; }
    if (row.gross === 0) stats.zero++;
    if (row.gross < 0) stats.negative++;
    rows.push({ an: row.an, hn: row.hn, name: row.name, admit_date: row.admit_date, disch_date: row.disch_date, right_name: row.right_name, gross: row.gross, cr: c });
  }
  return { rows, stats };
}
