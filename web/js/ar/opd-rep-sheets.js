// The sheets one OPD REP mapping reads (pure, no DOM). An NHSO OP STM keeps its visits on three detail sheets with the
// same header (ข้อมูลปกติ, ข้อมูลอุทธรณ์, ผู้พิการ D1) after summary sheets, so the REP page opens the first sheet with an
// HN column and reads every sheet whose header holds the mapped columns, as one import. A visit + period that an
// earlier sheet already holds is not sent again: combineRepFiles of the import hub decides, so both pages send the same.
// Nothing here carries an HN out: refs name the sheet and row only.
import { normText } from './util.js';
import { guessHeaderRow, HEADER_ROW_MAX } from './opd-forms.js';
import { applyOpdRepTemplate, findHeaderBySpec, specColumnsOf } from './opd-map.js';
import { combineRepFiles } from '../import/hub-rep.js';

// Backend positions (1-based into the rows sent) -> the refs of those rows (the hub's helper).
export { refsAt } from '../import/hub-rep.js';

const isHn = (v) => normText(v).toLowerCase() === 'hn';

// The first row (within the first 15) with an HN column, else the guessed header row.
export function repHeaderRowOf(rows) {
  const list = rows || [];
  for (let r = 0; r < Math.min(list.length, HEADER_ROW_MAX); r++) if ((list[r] || []).some(isHn)) return r;
  return guessHeaderRow(list);
}

// The sheet and header row a file opens on before any template fits: the first sheet with an HN column, else the first
// sheet with rows (at its guessed header row), else the first sheet.
export function repSourceOf(model) {
  const names = model.sheetNames || [];
  const rowsOf = (n) => model.sheets[n]?.rows || [];
  for (const n of names) {
    const rows = rowsOf(n);
    for (let r = 0; r < Math.min(rows.length, HEADER_ROW_MAX); r++) if ((rows[r] || []).some(isHn)) return { sheet: n, headerRow: r };
  }
  const sheet = names.find((n) => rowsOf(n).length) || names[0];
  return { sheet, headerRow: guessHeaderRow(rowsOf(sheet)) };
}

// The sheets the spec reads, in workbook order: the shown sheet at the header row the user set, and every other sheet
// whose header (within the first 15 rows) holds every column the spec uses.
function sheetsOf(model, spec, { sheet, headerRow }) {
  const cols = specColumnsOf(spec);
  const out = [];
  for (const n of model.sheetNames || []) {
    const h = n === sheet ? headerRow : findHeaderBySpec(model.sheets[n]?.rows || [], cols);
    if (h >= 0) out.push({ sheet: n, headerRow: h });
  }
  return out;
}

// Every sheet the spec reads -> { rows, refs: [{ file, sheet, row }] (refs[i] is where rows[i] came from), skipped,
// errors, sheets: [{ sheet, rows: rows read there }], dupInRound: { n, refs } }. rows of one sheet are all kept (the backend sums them, as before); across sheets the rules
// of combineRepFiles apply. A row error names its sheet when more than one sheet was read.
export function readOpdRepSheets(model, spec, { sheet, headerRow, fileName = '', fixedRef = '', reg, payer = '' }) {
  const list = sheetsOf(model, spec, { sheet, headerRow }).map((s) => ({
    ...s, read: applyOpdRepTemplate(model.sheets[s.sheet]?.rows || [], s.headerRow, spec, { fileName, fixedRef }),
  }));
  const many = list.length > 1;
  const errors = list.flatMap((s) => (many ? s.read.errors.map((e) => `ชีต ${s.sheet}: ${e}`) : s.read.errors));
  const skipped = list.reduce((t, s) => t + s.read.skipped, 0);
  const option = { type: 'REP', reg, payer, name: '', needsRef: false, sheets: list.map((s) => ({ sheet: s.sheet, read: s.read })) };
  const { groups, repeatsOnly } = combineRepFiles([{ name: fileName, option }]);
  const g = groups[0] || { rows: [], refs: [], dupInRound: repeatsOnly[0]?.dupInRound || { n: 0, refs: [] } };
  // per sheet: the rows read there (the repeats among them are in dupInRound), so each count can be checked in Excel
  return { rows: g.rows, refs: g.refs, skipped, errors, dupInRound: g.dupInRound, sheets: list.map((s) => ({ sheet: s.sheet, rows: s.read.rows.length })) };
}

// Where rows are: 'แถวที่ 4, 8' when one sheet was read, else 'ชีต A แถวที่ 4, 8 · ชีต B แถวที่ 3' (runs of one sheet joined).
export function rowsWhere(refs, many) {
  const parts = [];
  for (const r of refs || []) {
    const last = parts[parts.length - 1];
    if (last && last.sheet === r.sheet) last.rows.push(r.row);
    else parts.push({ sheet: r.sheet, rows: [r.row] });
  }
  return parts.map((p) => `${many ? `ชีต ${p.sheet} ` : ''}แถวที่ ${p.rows.join(', ')}`).join(' · ');
}

// Template candidates (fileCandidates: one per template and sheet) -> one per template, on its first sheet, in order.
// A borrowed template is told apart by the register it comes from.
export function onePerTemplate(candidates) {
  const seen = new Set();
  return (candidates || []).filter((c) => {
    const k = `${c.from || ''}\u0001${c.name}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
