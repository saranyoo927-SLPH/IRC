// Browser readers for the OPD register files (R2): typed column templates (REP, SETUP, CR, MIGRATE) turn sheet rows
// into import rows. Pure, no DOM, no network. Errors cite a column name and the 1-based sheet row only, never a value.
import { normText, toYmd, toAmount, amountError, round2, findHeaderRow } from './util.js';
import { columnIndex } from './rep-map.js';
import { orderSetupFiles } from './setup-parse.js';

const HN_RE = /^[0-9A-Za-z-]{1,20}$/;
const WAIT_REP = /รอ\s*REP/;
const pad2 = (n) => String(n).padStart(2, '0');
const hhmmOf = (h, m) => (h >= 0 && h <= 23 && m >= 0 && m <= 59 ? pad2(h) + pad2(m) : null);

// Time of a cell -> 'HHMM' or null. Text '8:30', '08.30', '0830', '08:30:15', '8.30 น.', a date-time text; a number is an
// Excel day fraction (0..1), a date-time serial (>= 20000 with a fraction) or hhmm typed as a number (830, at least 100:
// a bare 30 is not read as 00:30). Seconds drop.
export function parseTime(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return null;
    if (v >= 20000) {
      const frac = v - Math.floor(v);
      return frac > 0 ? parseTime(frac) : null;
    }
    if (v < 1) { const mins = Math.floor(v * 1440 + 1e-3); return hhmmOf(Math.floor(mins / 60), mins % 60); }
    return Number.isInteger(v) && v >= 100 && v <= 2359 ? hhmmOf(Math.floor(v / 100), v % 100) : null;
  }
  const s = String(v).replace(/น\.?\s*$/, '').trim();
  let m = s.match(/^\d{1,2}\/\d{1,2}\/\d{4}\s+(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/) || s.match(/^\d{4}-\d{1,2}-\d{1,2}[T\s]\s*(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/)
    || s.match(/^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/);
  if (m) return hhmmOf(Number(m[1]), Number(m[2]));
  m = s.match(/^(\d{1,2})(\d{2})$/);
  return m ? hhmmOf(Number(m[1]), Number(m[2])) : null;
}

// VN 'yymmddhhmmss' (yy = B.E. two digits) -> { ymd, hhmm } or null.
export function vnDateTime(vn) {
  const s = normText(vn);
  if (!/^\d{12}$/.test(s)) return null;
  const y = 2500 + Number(s.slice(0, 2)) - 543, mo = Number(s.slice(2, 4)), d = Number(s.slice(4, 6));
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  const hhmm = hhmmOf(Number(s.slice(6, 8)), Number(s.slice(8, 10)));
  if (hhmm === null || Number(s.slice(10, 12)) > 59) return null;
  return { ymd: `${y}-${pad2(mo)}-${pad2(d)}`, hhmm };
}

export const visitKey = (hn, ymd, hhmm) => `${hn}|${ymd}|${hhmm}`;

// First row (within limit) holding every column name (after normText), or -1.
export const findHeaderBySpec = (rows, columns, limit = 15) => findHeaderRow(rows, columns, limit);

// Every column name a typed spec uses, once each.
export function specColumnsOf(spec) {
  const k = spec.key || {};
  const out = [k.hn, k.date, k.time, k.vn, k.col];
  if (spec.type === 'REP') out.push(spec.ref && spec.ref.col, ...(spec.comp || []), ...(spec.cr || []));
  else if (spec.type === 'SETUP') {
    const a = spec.amount || {};
    out.push(spec.vn, spec.name, spec.right, a.col, a.cost, a.discount, a.paid);
  } else if (spec.type === 'CR') out.push(spec.amount && spec.amount.col);
  else if (spec.type === 'MIGRATE') {
    for (const f of ['vn', 'name', 'right', 'setup', 'adj', 'ref', 'comp', 'received', 'receipt', 'due', 'net', 'paidAmt', 'outstanding']) out.push(spec[f]);
  }
  return [...new Set(out.filter((c) => c !== undefined && c !== null && c !== '').map(normText))];
}

// A spec that reads no column beyond its visit key (a CR template with a fixed amount per row) fits any file that has
// those key columns, so its match says nothing about the file.
export function keyOnlySpec(spec) {
  const s = spec || {};
  const key = new Set(specColumnsOf({ type: s.type, key: s.key }));
  return specColumnsOf(s).every((c) => key.has(c));
}

// The candidate to use without asking: the only one whose spec is not key-only, else null. A key-only template is never
// picked automatically (the user picks it from the candidates) and does not stand in the way of the one other match.
export function autoCandidate(candidates) {
  const auto = (candidates || []).filter((c) => !keyOnlySpec(c.spec));
  return auto.length === 1 ? auto[0] : null;
}

// Templates of `type` whose columns are in the sheet's header row -> { template, candidates, headerRow }; the pick is
// automatic only for autoCandidate's one match. Each candidate is the template plus its own headerRow.
export function matchTypedTemplate(rows, templates, type) {
  const candidates = [];
  for (const t of templates || []) {
    if (!t.spec || t.spec.type !== type) continue;
    const headerRow = findHeaderBySpec(rows, specColumnsOf(t.spec));
    if (headerRow >= 0) candidates.push({ ...t, headerRow });
  }
  const auto = autoCandidate(candidates);
  return auto ? { template: auto, candidates, headerRow: auto.headerRow } : { template: null, candidates, headerRow: -1 };
}

// name -> column index for the names a spec uses.
const indexOf = (headers, spec) => Object.fromEntries(specColumnsOf(spec).map((c) => [c, columnIndex(headers, c)]));
const cell = (row, idx, name) => (name === undefined ? undefined : row[idx[name]]);
const COL_KEY = /^(\S+)\s+(\d{1,2}\/\d{1,2}\/\d{4})(?:\s+(\d{1,2}[:.]\d{2}(?::\d{2})?))?$/;

// Reads the visit key cells of one row -> { hn, ymd, hhmm } (+ vn for a VN key) or { error }. A blank or malformed HN
// (a total line) gives hn '' and is checked before the date, so such rows are skipped, not errors.
// hhmm is '' when the key has no time or its cell is blank; an unreadable time or date is an error.
export function readKey(row, idx, key) {
  let hn, ymd, hhmm = '', vn;
  if (key.col !== undefined) {
    const raw = normText(row[idx[key.col]]);
    if (!raw) return { hn: '' };
    const m = raw.match(COL_KEY);
    if (!m) return { error: 'key' };
    hn = m[1];
    if (!HN_RE.test(hn)) return { hn: '' };
    ymd = toYmd(m[2]);
    if (m[3] !== undefined) { hhmm = parseTime(m[3]); if (hhmm === null) return { error: 'time' }; }
  } else {
    hn = normText(cell(row, idx, key.hn));
    if (!HN_RE.test(hn)) return { hn: '' };
    if (key.vn !== undefined) {
      vn = normText(cell(row, idx, key.vn));
      const t = vnDateTime(vn);
      if (!t) return { error: 'time' };
      return { hn, ymd: t.ymd, hhmm: t.hhmm, vn };
    }
    ymd = toYmd(cell(row, idx, key.date));
    const tv = key.time === undefined ? '' : cell(row, idx, key.time);
    if (normText(tv) !== '') { hhmm = parseTime(tv); if (hhmm === null) return { error: 'time' }; }
  }
  if (!ymd) return { error: 'date' };
  return { hn, ymd, hhmm };
}

const KEY_ERR = { time: 'เวลาอ่านไม่ได้', date: 'วันที่อ่านไม่ได้', key: 'คีย์อ่านไม่ได้' };
const blankRow = (row) => !row.some((v) => normText(v) !== '');

// Shared row loop: reads the key, skips rows without a valid HN, records key errors. fn gets (row, key, rowNo, idx).
function eachVisitRow(rows, headerRow, spec, { needTime }, out, fn) {
  const idx = indexOf(rows[headerRow] || [], spec);
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (blankRow(row)) continue;
    const k = readKey(row, idx, spec.key);
    if (k.error) { out.errors.push(`${KEY_ERR[k.error]} แถวที่ ${r + 1}`); continue; }
    if (!k.hn || !HN_RE.test(k.hn)) { out.skipped++; continue; }
    if (needTime && !k.hhmm) { out.errors.push(`${KEY_ERR.time} แถวที่ ${r + 1}`); continue; }
    fn(row, k, r + 1, idx);
  }
}

// Amount of a cell by column name; null (and a row error) when unreadable.
const money = (row, idx, name, rowNo, errors) => {
  const v = toAmount(row[idx[name]]);
  if (v === null) { errors.push(amountError(name, rowNo)); return null; }
  return v;
};

// HOSxP's สิทธิย่อย cell is "AG | 77 | 77 ผู้สูงอายุ": two codes, then the right name MAPPING holds. Drops the codes; any
// other text is kept.
const setupRight = (v) => normText(v).replace(/^[A-Z0-9]{2} \| [A-Z0-9]{2} \| (?=\S)/, '');

// SETUP file -> { rows: [{ key, vn, hn, name, service_date, right_name, gross }], skipped, errors }
export function applySetupTemplate(rows, headerRow, spec) {
  const out = { rows: [], skipped: 0, errors: [] };
  const a = spec.amount || {};
  eachVisitRow(rows, headerRow, spec, { needTime: true }, out, (row, k, rowNo, idx) => {
    let gross;
    if (a.col !== undefined) gross = money(row, idx, a.col, rowNo, out.errors);
    else {
      const parts = [a.cost, a.discount, a.paid].map((c) => (c === undefined ? 0 : money(row, idx, c, rowNo, out.errors)));
      gross = parts.includes(null) ? null : parts[0] - parts[1] - parts[2];
    }
    if (gross === null) return;
    const vn = k.vn !== undefined ? k.vn : normText(cell(row, idx, spec.vn));
    if (vn.length > 20) { out.errors.push(`VN ยาวเกินไป แถวที่ ${rowNo}`); return; }
    out.rows.push({
      key: visitKey(k.hn, k.ymd, k.hhmm), vn, hn: k.hn, name: normText(cell(row, idx, spec.name)), service_date: k.ymd,
      right_name: setupRight(cell(row, idx, spec.right)), gross: round2(gross),
    });
  });
  return out;
}

// CR file -> { rows: [{ hn, ymd, hhmm, amount, row }], skipped, errors }; hhmm may be '', row is the 1-based sheet row
// (it names the rows combineOpdSetup cannot place). A zero amount row is skipped.
export function applyCrTemplate(rows, headerRow, spec) {
  const out = { rows: [], skipped: 0, errors: [] };
  const a = spec.amount || {};
  eachVisitRow(rows, headerRow, spec, { needTime: false }, out, (row, k, rowNo, idx) => {
    let amount;
    if (a.col !== undefined) {
      const v = money(row, idx, a.col, rowNo, out.errors);
      if (v === null) return;
      amount = round2(v * (Number(a.factor) || 0));
    } else amount = round2(Number(a.fixed) || 0);
    if (amount === 0) { out.skipped++; return; }
    out.rows.push({ hn: k.hn, ymd: k.ymd, hhmm: k.hhmm, amount, row: rowNo });
  });
  return out;
}

const crSignature = (f) => JSON.stringify(f.rows.map((r) => `${r.hn}|${r.ymd}|${r.hhmm}|${r.amount}`).sort());
const CR_ROWS_MAX = 100;

// CR rows not placed, per file: add(name, row) -> list() [{ name, n, rows: the first 100 sheet rows }].
function rowsByFile() {
  const m = new Map();
  return {
    add(name, row) {
      if (!m.has(name)) m.set(name, { name, n: 0, rows: [] });
      const e = m.get(name);
      e.n++;
      if (e.rows.length < CR_ROWS_MAX && Number.isInteger(row)) e.rows.push(row);
    },
    list: () => [...m.values()],
  };
}

// Setup files + CR files -> the rows to send. Setup files apply in R19 order (newest file wins a visit key); rows whose
// right is not in the register MAPPING are left out and counted per right.
// A CR row with a time matches that visit; without one it matches the HN's only visit that day, counting every visit of
// any right (several -> crAmbiguous; the only one outside this register -> crNotFound). Both are listed by file and sheet
// row. Per CR template (f.template), the newest file in R19 order wins each visit (its rows for the visit replace the older
// file's: crDupAcross counts them); a file holds several rows of a visit summed, and different templates add up. A file
// identical to one already read is skipped (dupCrFiles). A CR sum below 0 (crNegative) or above the gross (crOverGross)
// is not used.
export function combineOpdSetup({ setupFiles = [], crFiles = [] }, mappingRows = []) {
  const stats = { dupAcross: 0, crNotFound: 0, crAmbiguous: 0, crOverGross: 0, crNegative: 0, crDupAcross: 0, dupWithin: 0, zero: 0, negative: 0, dupCrFiles: 0 };
  // the latest file holding a visit key wins it, whatever the right; only that file's rows for the key are then used
  const byKey = new Map();
  orderSetupFiles(setupFiles).forEach((f, i) => {
    const mine = new Map();
    for (const r of f.rows) mine.set(r.key, [...(mine.get(r.key) || []), r]);
    for (const [key, list] of mine) byKey.set(key, { list, name: f.name, seen: new Set([...(byKey.get(key)?.seen || []), i]) });
  });
  const won = new Map();
  for (const v of byKey.values()) if (v.seen.size > 1) { stats.dupAcross++; won.set(v.name, (won.get(v.name) || 0) + 1); }
  const winners = [...won].map(([name, n]) => ({ name, n }));
  // rows outside the MAPPING drop out (counted per right); the winner's remaining rows of one key fold into the first
  const mapped = new Set(mappingRows.map((m) => normText(m.right_name)));
  const skippedMap = new Map();
  const rows = [];
  for (const v of byKey.values()) {
    let first = null;
    for (const r of v.list) {
      const right = normText(r.right_name);
      if (!mapped.has(right)) { skippedMap.set(right, (skippedMap.get(right) || 0) + 1); continue; }
      if (first) { first.gross = round2(first.gross + r.gross); stats.dupWithin++; } else { first = { ...r, cr: 0 }; rows.push(first); }
    }
  }
  const skippedRights = [...skippedMap].map(([right, n]) => ({ right, n })).sort((a, b) => b.n - a.n || a.right.localeCompare(b.right));
  const byVisit = new Map(rows.map((r) => [r.key, r]));
  // every visit the setup files hold that day, of any right (before the MAPPING filter)
  const byDay = new Map();
  for (const [key, v] of byKey) { const d = `${v.list[0].hn}|${v.list[0].service_date}`; byDay.set(d, [...(byDay.get(d) || []), key]); }
  const sig = new Set();
  const ambiguous = rowsByFile(), notFound = rowsByFile();
  const perTemplate = new Map(); // template -> Map(visit key -> CR of the newest file holding it)
  for (const f of orderSetupFiles(crFiles)) {
    const s = crSignature(f);
    if (sig.has(s)) { stats.dupCrFiles++; continue; }
    sig.add(s);
    const mine = new Map();
    for (const c of f.rows) {
      let key;
      if (c.hhmm) key = visitKey(c.hn, c.ymd, c.hhmm);
      else {
        const day = byDay.get(`${c.hn}|${c.ymd}`) || [];
        if (day.length > 1) { stats.crAmbiguous++; ambiguous.add(f.name, c.row); continue; }
        key = day[0];
      }
      if (!key || !byVisit.has(key)) { stats.crNotFound++; notFound.add(f.name, c.row); continue; }
      mine.set(key, round2((mine.get(key) || 0) + c.amount));
    }
    const tpl = f.template ?? '';
    const held = perTemplate.get(tpl) || new Map();
    for (const [key, amount] of mine) { if (held.has(key)) stats.crDupAcross++; held.set(key, amount); }
    perTemplate.set(tpl, held);
  }
  const cr = new Map();
  for (const held of perTemplate.values()) for (const [key, amount] of held) cr.set(key, round2((cr.get(key) || 0) + amount));
  for (const r of rows) {
    const c = cr.get(r.key);
    if (c !== undefined) { if (c < 0) stats.crNegative++; else if (c > r.gross) stats.crOverGross++; else if (c > 0) r.cr = c; }
    if (r.gross === 0) stats.zero++;
    if (r.gross < 0) stats.negative++;
  }
  return { rows, skippedRights, stats, winners, crAmbiguousRows: ambiguous.list(), crNotFoundRows: notFound.list() };
}

// REP file -> { rows: [{ key, ref, comp, cr } | { hn, date, ref, comp, cr }], rowNos, skipped, errors }. A row with a time
// has a key; without one it carries hn + date and no key property at all (the backend treats any key property as a key
// row). rowNos[i] is the 1-based sheet row of rows[i]: it stays in the browser, to name the rows the backend reports by
// position (ambiguous, not found).
export function applyOpdRepTemplate(rows, headerRow, spec, { fileName = '', fixedRef = '' } = {}) {
  const out = { rows: [], rowNos: [], skipped: 0, errors: [] };
  const sum = (row, idx, names, rowNo) => {
    let t = 0;
    for (const n of names) { const v = money(row, idx, n, rowNo, out.errors); if (v === null) return null; t += v; }
    return round2(t);
  };
  eachVisitRow(rows, headerRow, spec, { needTime: false }, out, (row, k, rowNo, idx) => {
    let ref = '';
    if (spec.ref.col !== undefined) ref = normText(row[idx[spec.ref.col]]);
    else if (spec.ref.fixed) ref = normText(fixedRef);
    else if (spec.ref.fileName) ref = normText(fileName).replace(/\.[^./\\]+$/, '');
    if (!ref) { out.errors.push(`ไม่มีงวด แถวที่ ${rowNo}`); return; }
    const comp = sum(row, idx, spec.comp || [], rowNo);
    if (comp === null) return;
    const hasCr = (spec.cr || []).length > 0;
    const cr = hasCr ? sum(row, idx, spec.cr, rowNo) : null;
    if (hasCr && cr === null) return;
    out.rows.push(k.hhmm ? { key: visitKey(k.hn, k.ymd, k.hhmm), ref, comp, cr } : { hn: k.hn, date: k.ymd, ref, comp, cr });
    out.rowNos.push(rowNo);
  });
  return out;
}

// The sheet's columns the migration compares with IRC: [sheetTotals field, spec field]. comp is also an import column.
const CHECK_FIELDS = [['due', 'due'], ['comp', 'comp'], ['net', 'net'], ['received', 'paidAmt'], ['outstanding', 'outstanding']];
const LISTED_ROWS = 20;
const listRow = (o, rowNo) => { o.n++; if (o.rows.length < LISTED_ROWS) o.rows.push(rowNo); };

// Legacy OPD register sheet -> { rows (Task 3 MIGRATE OPD rows), sheetTotals: { [right]: { n, ...compare columns the template
// has } }, renamed, vnTimes, errors, skipped, dropped: { n, setup, rows }, checkGaps: { n, rows } }.
// A blank time is taken from the row's VN (yymmddhhmmss) when the VN is of the row's own date (counted in vnTimes); without
// one the row is left out, since no time is made up.
// Every row with a cell in the template's columns counts in sheetTotals with the amounts that can be read, imported or
// not. A row the import cannot take (no HN = skipped, a key, date or time it cannot read, an unreadable setup, adj or comp
// of a row with a REP period) is counted in dropped: its readable setup amount and its sheet row (the first 20).
// An unreadable compare-only cell (due, net, paidAmt, outstanding, or comp of a row without a REP period) does not drop
// the row: it is imported and counted in checkGaps. comp of a row without a REP period (ref blank or "รอ REP") is 0.
export function applyMigrateTemplate(rows, headerRow, spec, { crRight = '' } = {}) {
  const out = { rows: [], errors: [] };
  const sheetTotals = {};
  const dropped = { n: 0, setup: 0, rows: [] };
  const checkGaps = { n: 0, rows: [] };
  const crr = normText(crRight);
  const used = new Set();
  let renamed = 0, skipped = 0, vnTimes = 0;
  const free = (base) => { for (let n = 2; ; n++) if (!used.has(`${base}:${n}`)) return `${base}:${n}`; };
  const idx = indexOf(rows[headerRow] || [], spec);
  const cols = Object.values(idx).filter((c) => c >= 0);
  const checks = CHECK_FIELDS.filter(([, f]) => spec[f] !== undefined);
  // one row into the import: true when taken, false (with its row error, if any) when left out
  const take = (row, rowNo, right) => {
    const k = readKey(row, idx, spec.key);
    if (k.error) { out.errors.push(`${KEY_ERR[k.error]} แถวที่ ${rowNo}`); return false; }
    if (!k.hn || !HN_RE.test(k.hn)) { skipped++; return false; }
    const vnAt = k.hhmm ? null : vnDateTime(cell(row, idx, spec.vn));
    const hhmm = k.hhmm || (vnAt && vnAt.ymd === k.ymd ? vnAt.hhmm : '');
    if (!hhmm) { out.errors.push(`ช่องเวลาว่าง แถวที่ ${rowNo}`); return false; }
    const ref = normText(cell(row, idx, spec.ref));
    const refs = ref && !WAIT_REP.test(ref) ? ref : '';
    const amt = (name) => (name === undefined ? 0 : money(row, idx, name, rowNo, out.errors));
    const setup = amt(spec.setup), adj = amt(spec.adj), comp = refs ? amt(spec.comp) : 0;
    if ([setup, adj, comp].includes(null)) return false;
    const base = visitKey(k.hn, k.ymd, hhmm);
    if (vnAt) vnTimes++;
    const isCr = !!crr && right === crr;
    let key = isCr ? `${base}:CR` : base;
    if (used.has(key)) { key = free(base); renamed++; }
    used.add(key);
    out.rows.push({
      key, vn: k.vn !== undefined ? k.vn : normText(cell(row, idx, spec.vn)), hn: k.hn, name: normText(cell(row, idx, spec.name)),
      service_date: k.ymd, right_name: right, origin_right: right, kind: isCr ? 'CR' : 'MAIN', setup_amount: round2(setup), gross_amount: '',
      adj_amount: round2(adj), comp: round2(comp), refs, received_date: toYmd(cell(row, idx, spec.received)),
      receipt_no: normText(cell(row, idx, spec.receipt)),
    });
    return true;
  };
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (!cols.some((c) => normText(row[c]) !== '')) continue;
    const rowNo = r + 1;
    const right = normText(cell(row, idx, spec.right));
    const t = sheetTotals[right] || (sheetTotals[right] = Object.fromEntries([['n', 0], ...checks.map(([name]) => [name, 0])]));
    t.n++;
    let gap = false;
    for (const [name, f] of checks) {
      const v = toAmount(row[idx[spec[f]]]);
      if (v === null) gap = true; else t[name] += v;
    }
    if (take(row, rowNo, right)) { if (gap) listRow(checkGaps, rowNo); continue; }
    listRow(dropped, rowNo);
    const s = toAmount(row[idx[spec.setup]]);
    if (s !== null) dropped.setup += s;
  }
  for (const t of Object.values(sheetTotals)) for (const f of Object.keys(t)) if (f !== 'n') t[f] = round2(t[f]);
  dropped.setup = round2(dropped.setup);
  return { rows: out.rows, sheetTotals, renamed, vnTimes, errors: out.errors, skipped, dropped, checkGaps };
}
