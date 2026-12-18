// Finds the header of a REP/Statement sheet and applies a column template to it.
import { composeHeaders } from '../dmis/rep-parse.js';
import { normText, toAmount, amountError, round2 } from './util.js';

const isAn = (v) => /^\d{6,}$/.test(normText(v));
// An AN has at least one digit, so footer words (Total, Sum) are never read as one.
const AN_RE = /^(?=[^\d]*\d)[0-9A-Za-z-]{1,20}$/;

// { headers, dataStart (0-based row), anIndex } or null
export function findRepHeader(sheet) {
  const rows = sheet.rows || [];
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const anIndex = (rows[r] || []).findIndex((v) => normText(v).toLowerCase() === 'an');
    if (anIndex < 0) continue;
    let dataStart = -1;
    for (let d = r + 1; d < rows.length; d++) if (isAn((rows[d] || [])[anIndex])) { dataStart = d; break; }
    if (dataStart < 0) dataStart = r + 1;
    return { headers: composeHeaders(sheet, r + 1, Math.max(dataStart, r + 1)), dataStart, anIndex };
  }
  return null;
}

export function pickRepSheet(model) {
  for (const name of model.sheetNames) {
    const block = findRepHeader(model.sheets[name]);
    if (block) return { name, block };
  }
  return null;
}

// exact match after normText, else a composed header ending in '/ name'
export function columnIndex(headers, name) {
  const want = normText(name);
  const hs = headers.map(normText);
  const exact = hs.indexOf(want);
  if (exact >= 0) return exact;
  return hs.findIndex((h) => h.endsWith('/ ' + want));
}

const specColumns = (spec) => [spec.an, ...(spec.ref && spec.ref.col !== undefined ? [spec.ref.col] : []), ...(spec.comp || []), ...(spec.cr || [])];

// Templates whose columns all exist in the headers -> { template, candidates }. template is set only when exactly one
// matches; with several (e.g. two payers on the same columns) the user has to choose, so there is no automatic pick.
export function matchTemplate(headers, templates) {
  const candidates = (templates || []).filter((t) => specColumns(t.spec).every((c) => columnIndex(headers, c) >= 0));
  return { template: candidates.length === 1 ? candidates[0] : null, candidates };
}

// -> { rows: [{ an, ref, comp, cr }], skipped, errors }. Rows are cited by number (1-based sheet row) only.
export function applyTemplate(sheet, block, spec, { fileName = '', fixedRef = '' } = {}) {
  const rows = sheet.rows || [];
  const anC = columnIndex(block.headers, spec.an);
  const refC = spec.ref.col !== undefined ? columnIndex(block.headers, spec.ref.col) : -1;
  const compCs = (spec.comp || []).map((c) => columnIndex(block.headers, c));
  const crCs = (spec.cr || []).map((c) => columnIndex(block.headers, c));
  const out = [];
  const errors = [];
  // R20: each amount cell through toAmount; the first unreadable one makes a row error (column and row number only).
  const sum = (row, cs, names, rowNo) => {
    let total = 0;
    for (let k = 0; k < cs.length; k++) {
      const v = toAmount(row[cs[k]]);
      if (v === null) { errors.push(amountError(names[k], rowNo)); return null; }
      total += v;
    }
    return round2(total);
  };
  let skipped = 0;
  for (let r = block.dataStart; r < rows.length; r++) {
    const row = rows[r] || [];
    if (!row.some((v) => normText(v) !== '')) continue;
    const an = normText(row[anC]);
    if (!an || !AN_RE.test(an)) { skipped++; continue; }
    let ref = '';
    if (refC >= 0) ref = normText(row[refC]);
    else if (spec.ref.fixed) ref = normText(fixedRef);
    else if (spec.ref.fileName) ref = normText(fileName).replace(/\.[^./\\]+$/, '');
    if (!ref) { errors.push(`ไม่มีงวด แถวที่ ${r + 1}`); continue; }
    const comp = sum(row, compCs, spec.comp || [], r + 1);
    if (comp === null) continue;
    const cr = crCs.length ? sum(row, crCs, spec.cr, r + 1) : null;
    if (crCs.length && cr === null) continue;
    out.push({ an, ref, comp, cr });
  }
  return { rows: out, skipped, errors };
}
