// Reads the PP columns out of an already-parsed HOSxP OPD export and NHSO Statement workbook (model from
// readWorkbookModel: { sheetNames, sheets: { [name]: { rows } } }). Pure: no DOM, no network. The rows it returns are
// what the backend's pp.import.* actions take (ppVisitIn_ / ppStmIn_ in gas/src/PpImport.js); where the two differ the
// backend wins.
import { normText, toYmd, findHeaderRow } from '../ar/util.js';
import { parseTime, visitKey } from '../ar/opd-map.js';

export const PP_VISIT_HEADERS = {
  rep: 'สถานะ | REP No.', seq: 'NHSO SEQ No.', date: 'วันที่รับบริการ', time: 'เวลา', vn: 'Visit No.', hn: 'HN', name: 'ชื่อ-สกุล',
  age: 'อายุ (ป-ด-ว)', cid: 'เลขบัตร ปปช.', clinic: 'ห้องตรวจ | แผนก', lmp: 'LMP', gravida: 'ครรภ์ที่', pdx: 'PDx', sdx: 'SDx', op: 'Op',
  right: 'สิทธิหลัก', bh: 'PP Fee shedule', labs: 'รายการตรวจ Lab', drugs: 'รายการยา / เวชภัณฑ์',
  charges: 'รายการค่าใช้จ่ายทั่วไป / อุปกรณ์ และอวัยวะเทียมในการบำบัดโรค',
};
const REQUIRED = ['vn', 'hn', 'date', 'time', 'bh'];

// Mirror PP_FP_DRUGS_ / PP_PREG_LAB_RE_ in gas/src/PpVisit.js (a test pins them), all matched case-insensitively.
// fp_drugs carries the drugs the backend reads: these FP drugs and the iron drugs below.
export const PP_FP_DRUG_PATTERNS = ['\\bDMPA\\b', '\\bANNA\\b', '\\bEXLUTON\\b'];
export const PP_PREG_LAB_PATTERN = 'pregnancy\\s*test';
// Mirror PP_IRON_DRUG_RE_ in gas/src/PpVisit.js (a test pins it): the iron drugs a child's iron syrup item needs.
export const PP_IRON_DRUG_PATTERN = 'ferr(?!iox|iprox)|\\biron|fer[- ]?in[- ]?sol|ธาตุเหล็ก';

// Mirror PP_BILL_ITEMS_ in gas/src/PpVisit.js (a test pins them): the charge names that confirm an ANC, pregnancy-test
// or iron label. HOSxP tags those labels from diagnosis codes, so the backend counts one only with its charge.
export const PP_BILL_PATTERNS = ['ฝากครรภ์', 'ทดสอบการตั้งครรภ์', 'ยาเม็ดเสริมธาตุเหล็ก'];

const FP_RES = PP_FP_DRUG_PATTERNS.map((s) => new RegExp(s, 'i'));
const IRON_RE = new RegExp(PP_IRON_DRUG_PATTERN, 'i');
const BILL_RES = PP_BILL_PATTERNS.map((s) => new RegExp(s));
const PREG_RE = new RegExp(PP_PREG_LAB_PATTERN, 'i');
const FP_CHARGE = 'ค่าฉีดคุมกำเนิด';
// The backend's HN pattern (ppVisitIn_); opd-map.js does not export its own. A test pins this one.
export const PP_HN_PATTERN = '^[0-9A-Za-z-]{1,20}$';
const HN_RE = new RegExp(PP_HN_PATTERN);
// The most drug entries (FP and iron) one visit sends: the backend refuses a row with more (PP_IMPORT_FP_MAX).
export const MAX_FP_DRUGS = 30;
const HEADER_LIMIT = 15;

// Each `[ a | b | c ]` of a cell → its trimmed parts.
export function ppBracketEntries(text) {
  const out = [];
  for (const m of String(text ?? '').matchAll(/\[([^\]]*)\]/g)) out.push(m[1].split('|').map((p) => p.trim()));
  return out;
}

const codesOf = (v) => normText(v).split(/[,;\s]+/).map((c) => c.replace(/\./g, '').toUpperCase()).filter(Boolean);
const isBlankRow = (row) => !row || row.every((c) => normText(c) === '');

// Header row and column indexes of the first sheet that has every required header; else the missing names of the
// sheet/row that came closest.
function findVisitSheet(model) {
  let best = { have: -1, missing: REQUIRED.map((k) => PP_VISIT_HEADERS[k]) };
  for (const sheet of model.sheetNames || []) {
    const rows = model.sheets?.[sheet]?.rows || [];
    const hr = findHeaderRow(rows, REQUIRED.map((k) => PP_VISIT_HEADERS[k]), HEADER_LIMIT);
    if (hr >= 0) {
      const cells = rows[hr].map(normText);
      const col = {};
      for (const [k, h] of Object.entries(PP_VISIT_HEADERS)) { const i = cells.indexOf(normText(h)); if (i >= 0) col[k] = i; }
      return { sheet, rows, hr, col };
    }
    for (const row of rows.slice(0, HEADER_LIMIT)) {
      const cells = new Set((row || []).map(normText));
      const missing = REQUIRED.map((k) => PP_VISIT_HEADERS[k]).filter((h) => !cells.has(normText(h)));
      const have = REQUIRED.length - missing.length;
      if (have > best.have) best = { have, missing };
    }
  }
  return { missing: best.missing };
}

export function ppVisitsFromModel(model) {
  const found = findVisitSheet(model);
  if (!found.sheet) return { ok: false, missing: found.missing };
  const { sheet, rows, hr, col } = found;
  const cell = (row, k) => (k in col ? row[col[k]] : '');
  const out = [];
  let total = 0, skipped = 0, from = '', to = '';
  for (let r = hr + 1; r < rows.length; r++) {
    const row = rows[r];
    if (isBlankRow(row)) continue;
    total++;
    const date = toYmd(cell(row, 'date'));
    if (date) { if (!from || date < from) from = date; if (!to || date > to) to = date; }

    const bh = normText(cell(row, 'bh'));
    const drugEntries = ppBracketEntries(cell(row, 'drugs'));
    const fpDrugs = drugEntries
      .filter((e) => FP_RES.some((re) => re.test(e[3] ?? '')) || IRON_RE.test(e[3] ?? ''))
      .slice(0, MAX_FP_DRUGS)
      .map((e) => { const q = Number(String(e[4] ?? '').replace(/,/g, '')); return { name: (e[3] ?? '').slice(0, 200), qty: Number.isFinite(q) && q >= 0 ? q : 0 }; });
    const fpCharge = normText(cell(row, 'charges')).includes(FP_CHARGE);
    // null when the file has no charges column: the backend then lets the labels stand alone.
    const ppBill = 'charges' in col
      ? [...new Set(ppBracketEntries(cell(row, 'charges')).map((e) => e[3] ?? '').filter((n) => n && BILL_RES.some((re) => re.test(n))))]
        .slice(0, MAX_FP_DRUGS).map((n) => n.slice(0, 200))
      : null;
    const labNames = [...new Set(ppBracketEntries(cell(row, 'labs')).map((e) => e[2] ?? '').filter(Boolean))];
    const dx = [...codesOf(cell(row, 'pdx')), ...codesOf(cell(row, 'sdx'))];
    const ops = codesOf(cell(row, 'op'));
    // An iron drug alone keeps no visit: only a child's 14001 label (in bh) makes an iron syrup item.
    const keep = bh !== '' || drugEntries.some((e) => FP_RES.some((re) => re.test(e[3] ?? ''))) || fpCharge || ppBill?.length > 0 || dx.includes('Z121') || dx.includes('Z392')
      || labNames.some((n) => PREG_RE.test(n)) || ops.includes('2724') || ops.includes('2411');
    if (!keep) continue;

    const hn = normText(cell(row, 'hn')), vn = normText(cell(row, 'vn')), time = parseTime(cell(row, 'time'));
    if (!date || !HN_RE.test(hn) || !time || vn.length < 1 || vn.length > 30) { skipped++; continue; }
    const repText = normText(cell(row, 'rep'));
    out.push({
      vn, hn, cid: normText(cell(row, 'cid')), name: normText(cell(row, 'name')), age: normText(cell(row, 'age')), date, time,
      right_main: normText(cell(row, 'right')), rep: repText.slice(repText.lastIndexOf('|') + 1).trim(), seq: normText(cell(row, 'seq')),
      clinic: normText(cell(row, 'clinic')), lmp: toYmd(cell(row, 'lmp')), gravida: normText(cell(row, 'gravida')), bh,
      pdx: normText(cell(row, 'pdx')), sdx: normText(cell(row, 'sdx')), op: normText(cell(row, 'op')),
      labs: labNames.join(' | '), fp_drugs: fpDrugs, fp_charge: fpCharge, pp_bill: ppBill,
    });
  }
  return { ok: true, sheet, rows: out, range: from ? { from, to } : null, total, skipped };
}

// Later file wins when the same visit (HN + date + time) is in two files.
export function ppMergeVisitFiles(files) {
  const byKey = new Map();
  const ranges = [];
  for (const f of files) {
    if (f.range) ranges.push({ name: f.name, from: f.range.from, to: f.range.to });
    for (const row of f.rows || []) byKey.set(visitKey(row.hn, row.date, row.time), row);
  }
  return { rows: [...byKey.values()], ranges };
}

// ---- Statement ----

// Each column by its header text, or at its place in the e-Claim STM layout when no header names it.
const STM_COLUMNS = {
  rep: [[/^REP$/i], 0], tran: [[/TRAN_ID/i], 2], hn: [[/^HN$/i], 3], pid: [[/^PID$/i, /ประชาชน/i], 5], name: [[/ชื่อ.*สกุล/i], 6],
  date: [[/วันเข้ารักษา/i], 7], maininscl: [[/MAININSCL/i], 9], total: [[/ยอดชดเชยทั้งสิ้น|ยอดชดเชย$/], 37],
  source: [[/แหล่งข้อมูล/i], -1], seq: [[/^SEQ(?:\s*NO)?$/i, /NHSO SEQ/i], 38],
};
const STM_HEADER_TESTS = [/^REP$/i, /^HN$/i, /^PID$/i];
const STM_HEADER_LIMIT = 12;
const PP_INDEX = 34; // column AI
const PP_WIDE = 35;

const idxOf = (cells, tests, fallback) => {
  const i = cells.findIndex((h) => tests.some((re) => re.test(h)));
  return i >= 0 ? i : fallback;
};
const excelName = (n) => { let s = ''; while (n > 0) { n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); } return s; };
const raw = (row, i) => (i >= 0 && i < row.length && row[i] != null ? row[i] : '');

export function ppStatementFromModel(model, { name = '' } = {}) {
  const sheets = [], skipped = [];
  for (const sheet of model.sheetNames || []) {
    const rows = model.sheets?.[sheet]?.rows || [];
    const width = rows.reduce((w, r) => Math.max(w, (r || []).length), 0);
    let hr = -1;
    for (let r = 0; r < Math.min(rows.length, STM_HEADER_LIMIT) && hr < 0; r++) {
      const cells = (rows[r] || []).map(normText);
      if (STM_HEADER_TESTS.filter((re) => cells.some((c) => re.test(c))).length >= 2) hr = r; // the first row naming two key columns
    }
    if (rows.length < 2 || width < 6 || hr < 0) { skipped.push(sheet); continue; }
    const h1 = rows[hr].map(normText), h2 = (rows[hr + 1] || []).map(normText);
    const m = {};
    for (const [k, [tests, fb]] of Object.entries(STM_COLUMNS)) m[k] = idxOf(h1, tests, fb);
    let ppIndex = PP_INDEX, ppCol = 'AI';
    if (width < PP_WIDE) {
      let last = -1;
      for (let i = 0; i < Math.max(h1.length, h2.length); i++) if (/^PP$/i.test(h1[i] || '') || /^PP$/i.test(h2[i] || '')) last = i;
      if (last < 0) { skipped.push(sheet); continue; }
      ppIndex = last; ppCol = excelName(last + 1) + '(PP)';
    }
    const out = [];
    for (let r = hr + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (normText(raw(row, m.hn)) === '' && normText(raw(row, m.pid)) === '') continue;
      out.push({
        rep: raw(row, m.rep), tran: raw(row, m.tran), hn: raw(row, m.hn), pid: raw(row, m.pid), name: raw(row, m.name), date: raw(row, m.date),
        maininscl: raw(row, m.maininscl), pp: raw(row, ppIndex), total: raw(row, m.total), source: raw(row, m.source), seq: raw(row, m.seq),
        file: name, sheet, ppCol,
      });
    }
    sheets.push({ sheet, rows: out });
  }
  return { sheets, skipped };
}
