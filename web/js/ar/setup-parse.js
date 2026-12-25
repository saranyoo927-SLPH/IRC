// Readers for the three HOSxP setup files (main list, INSTRUMENT, REFER) and the merge into one row per AN.
import { normText, toYmd, toAmount, amountError, round2, findHeaderRow } from './util.js';

const BAD_FILE = 'ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก';
const OPD_FILE = 'ไฟล์นี้เป็นทะเบียนตั้งหนี้ผู้ป่วยนอก (OPD) — หน้านี้รับเฉพาะไฟล์ผู้ป่วยใน';
const IPD_SERVICE_FILE = 'ไฟล์นี้เป็นรายงาน "ข้อมูลรับบริการผู้ป่วยใน" ไม่ใช่ไฟล์ตั้งหนี้ — ใช้รายงาน HOSxP 3 ฉบับ คือ '
  + '"2.1.2.3 รายชื่อผู้ป่วยใน จำหน่าย(ทะเบียนตั้งหนี้)" "11.29 INSTRUMENT IPD" และ "11.12 ตรวจสอบบันทึกการใช้รถ REFER ของ IPD"';

// HOSxP's "ข้อมูลรับบริการผู้ป่วยใน" export: admission dates as รับไว้รักษา/จำหน่าย and a รวมค่ารักษา, but no ชื่อสิทธิ
// (every setup report has one). It also carries AN and an Instrument column, so it must be caught before INST.
const isIpdServiceExport = (h) => ['AN', 'รับไว้รักษา', 'จำหน่าย', 'รวมค่ารักษา'].every((x) => h.has(x)) && !h.has('ชื่อสิทธิ');

export function detectSetupKind(headers) {
  const h = new Set(headers.map(normText));
  const has = (...n) => n.every((x) => h.has(x));
  if (isIpdServiceExport(h)) return null;
  // INSTRUMENT and REFER files also carry the right name and burden columns, so they are tested before MAIN.
  if (has('AN', 'Instrument')) return 'INST';
  if (has('AN', '50 กม.แรก', 'เกิน 50 กม.')) return 'REFER';
  // the OPD setup export has the same columns but no discharge date; it must not be read as IPD MAIN
  if (has('AN', 'วันจำหน่าย', 'ชื่อสิทธิ', 'ภาระหนี้')) return 'MAIN';
  return null;
}

// The REFER pairs. Some REFER exports put HOSxP / EClaim2008 as merged group labels on the AN row and these pairs on
// the row below it; the header is then that row's label wherever it has one, and the data starts a row later.
const REFER_PAIR = ['50 กม.แรก', 'เกิน 50 กม.'];
function headerOf(rows, hr) {
  const top = (rows[hr] || []).map(normText);
  const sub = (rows[hr + 1] || []).map(normText);
  if (REFER_PAIR.some((x) => top.includes(x)) || !REFER_PAIR.every((x) => sub.includes(x))) return { headers: top, dataRow: hr + 1 };
  const width = Math.max(top.length, sub.length);
  return { headers: Array.from({ length: width }, (_, c) => (REFER_PAIR.includes(sub[c]) ? sub[c] : top[c] ?? '')), dataRow: hr + 2 };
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
    const { headers, dataRow } = headerOf(rows, hr);
    const kind = detectSetupKind(headers);
    if (!kind) {
      if (isIpdServiceExport(new Set(headers))) return { error: IPD_SERVICE_FILE };
      if (headers.includes('AN') && headers.includes('ชื่อสิทธิ') && headers.includes('ภาระหนี้') && !headers.includes('วันจำหน่าย')) return { error: OPD_FILE };
      continue;
    }
    const col = firstIndex(headers);
    const cell = (row, name) => { const c = col(name); return c < 0 ? undefined : row[c]; };
    const out = [];
    const errors = [];
    let skipped = 0;
    for (let r = dataRow; r < rows.length; r++) {
      const row = rows[r] || [];
      if (!row.some((v) => normText(v) !== '')) continue;
      const an = normText(cell(row, 'AN'));
      if (!an || normText(cell(row, 'ที่')) === 'รวม') { skipped++; continue; }
      // R20: amount cells through toAmount; an unreadable one drops the row with an error (column and row number only).
      let bad = false;
      const amount = (name) => {
        const v = toAmount(cell(row, name));
        if (v === null) { if (!bad) errors.push(amountError(name, r + 1)); bad = true; return 0; }
        return v;
      };
      if (kind === 'MAIN') {
        // A blank ภาระหนี้ is computed from ค่าใช้จ่าย − ส่วนลด − ชำระแล้ว (spec 6.3); a '-' is the accounting zero.
        const gross = normText(cell(row, 'ภาระหนี้')) === ''
          ? round2(amount('ค่าใช้จ่าย') - amount('ส่วนลด') - amount('ชำระแล้ว'))
          : amount('ภาระหนี้');
        if (bad) continue;
        out.push({
          an, hn: normText(cell(row, 'HN')), name: normText(cell(row, 'ชื่อผู้ป่วย')),
          admit_date: toYmd(cell(row, 'วันรับรักษา')), disch_date: toYmd(cell(row, 'วันจำหน่าย')),
          right_name: normText(cell(row, 'ชื่อสิทธิ')), gross,
        });
      } else if (kind === 'INST') {
        const v = amount('Instrument');
        if (!bad) out.push({ an, amount: v });
      } else {
        const v = round2(amount('50 กม.แรก') + amount('เกิน 50 กม.'));
        if (!bad) out.push({ an, amount: v });
      }
    }
    return { kind, rows: out, skipped, errors };
  }
  return { error: BAD_FILE };
}

// Ruling R19: files apply in File.lastModified order (ms, ascending), then by name; for an AN in several files of the
// same kind the last one wins. A file without lastModified counts as 0 (name order).
export function orderSetupFiles(files) {
  return [...files].sort((a, b) => (Number(a.lastModified) || 0) - (Number(b.lastModified) || 0)
    || String(a.name ?? '').localeCompare(String(b.name ?? '')));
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

// Names of the files (in order) that won at least one AN found in several files; last: AN -> file index.
const winnerNames = (files, last, seen) => [...new Set([...seen.keys()].map((an) => last.get(an)))].sort((a, b) => a - b)
  .map((i) => files[i].name ?? '');

// INST / REFER rows of one kind where an AN seen in several files counts only from the last of them (a re-export
// replaces, not adds). files must already be in order (orderSetupFiles). Returns the rows kept, the number of ANs that
// were in more than one file and the names of the files that won them.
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
  return { rows, dup: seen.size, winners: winnerNames(files, last, seen) };
}

// files: results of parseSetupFile, each with the file's name and lastModified (ms). They apply in orderSetupFiles
// order: for an AN in several files of one kind the newest file wins. winners names, per kind, the files that won an
// AN found in more than one file (for the page's warning; never sent to the backend).
export function combineSetup(allFiles) {
  const { files, dupFiles } = dedupeSetupFiles(orderSetupFiles(allFiles));
  const stats = { zero: 0, negative: 0, crOverGross: 0, crNoMain: 0, dupAcross: 0, dupFiles, dupAcrossCr: 0 };
  const main = new Map();
  const mainLast = new Map();
  const mainSeen = new Map();
  files.forEach((f, i) => {
    if (f.kind !== 'MAIN') return;
    for (const r of f.rows) {
      const prev = main.get(r.an);
      if (prev && prev.file !== i) { stats.dupAcross++; mainSeen.set(r.an, true); }
      main.set(r.an, { file: i, row: r });
      mainLast.set(r.an, i);
    }
  });
  const winners = { MAIN: winnerNames(files, mainLast, mainSeen), INST: [], REFER: [] };
  const cr = new Map();
  for (const kind of ['INST', 'REFER']) {
    const { rows: kept, dup, winners: won } = lastFileCrRows(files, kind);
    stats.dupAcrossCr += dup;
    winners[kind] = won;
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
  return { rows, stats, winners };
}
