// Import hub, step 2 (pure): the REP rows of every sheet of every file, combined into one group per register and payer.
// Nothing here carries an HN: refs name file, sheet and row only.
import { OPD_REGS } from '../ar/registers.js';
import { TEMPLATE_NAME_MAX, visitLabelBE } from '../ar/opd-forms.js';
import { normText } from '../ar/util.js';

export const HUB_NOT_FOUND_HEADER = ['ไฟล์', 'ชีต', 'แถวที่', 'ครั้งบริการ', 'งวด', 'ยอดชดเชย'];

const visitId = (r) => (r.key ?? `${r.hn}|${r.date}`) + '\u0001' + r.ref;

// files: { name, option (REP option of hub-files), ref? }[] in the order dropped.
// Returns { groups, missingRef, repeatsOnly }; a repeat is judged inside one register (all payers): the first sheet, in
// file then sheet order, keeps the visit + period. A group whose rows are all repeats is not in groups (it has nothing
// to send: the backend refuses 0 rows); repeatsOnly keeps its repeats ({ id, reg, payer, dupInRound }) to report them,
// in the same order. The option's own rows are never changed (later rounds combine again).
export function combineRepFiles(files) {
  const byId = new Map();
  const seen = Object.fromEntries(OPD_REGS.map((r) => [r, new Set()]));
  const missingRef = [];
  const groupOf = (opt) => {
    const id = `${opt.reg}|${opt.payer}`;
    if (!byId.has(id)) byId.set(id, { id, reg: opt.reg, payer: opt.payer, templates: [], fileNames: [], rows: [], refs: [], dupInRound: { n: 0, refs: [] } });
    const g = byId.get(id);
    if (!g.templates.includes(opt.name)) g.templates.push(opt.name);
    return g;
  };
  for (const file of files || []) {
    const opt = file.option;
    if (!opt || opt.type !== 'REP') continue;
    const typed = normText(file.ref);
    if (opt.needsRef && !typed) {
      if (!missingRef.includes(opt.name)) missingRef.push(opt.name);
      continue;
    }
    for (const sh of opt.sheets || []) {
      const rows = sh.read?.rows || [];
      const nos = sh.read?.rowNos || [];
      const thisSheet = new Set(); // rows of one sheet are all sent (the backend sums them); only earlier sheets win
      rows.forEach((raw, i) => {
        const r = opt.needsRef ? { ...raw, ref: typed } : raw;
        const g = groupOf(opt);
        const at = { file: file.name, sheet: sh.sheet, row: nos[i] };
        const id = visitId(r);
        const set = seen[opt.reg] || (seen[opt.reg] = new Set());
        if (set.has(id) && !thisSheet.has(id)) {
          g.dupInRound.n++;
          g.dupInRound.refs.push(at);
          return;
        }
        set.add(id);
        thisSheet.add(id);
        g.rows.push(r);
        g.refs.push(at);
        if (!g.fileNames.includes(file.name)) g.fileNames.push(file.name);
      });
    }
  }
  const rank = (reg) => { const k = OPD_REGS.indexOf(reg); return k < 0 ? OPD_REGS.length : k; };
  const ordered = [...byId.values()]
    .map((g, k) => ({ g, k }))
    .sort((a, b) => rank(a.g.reg) - rank(b.g.reg) || a.k - b.k)
    .map(({ g }) => g);
  const groups = ordered.filter((g) => g.rows.length > 0).map((g) => {
    const { templates, ...rest } = g;
    return { ...rest, template: templates.join(', ').slice(0, TEMPLATE_NAME_MAX) };
  });
  const repeatsOnly = ordered.filter((g) => !g.rows.length)
    .map(({ id, reg, payer, dupInRound }) => ({ id, reg, payer, dupInRound }));
  return { groups, missingRef, repeatsOnly };
}

// Backend positions (1-based into the rows sent) -> the refs of those rows; outside the rows sent is dropped.
export function refsAt(positions, refs) {
  const list = refs || [];
  return (positions || []).map((p) => list[p - 1]).filter(Boolean);
}

// 'S1.xls ชีต ข้อมูลปกติ แถวที่ 14, 20 · S2.xls ชีต ... แถวที่ 3' — consecutive refs of one file + sheet are joined.
export function refsText(refs, max = 100) {
  const all = refs || [];
  const shown = all.slice(0, max);
  const parts = [];
  for (const r of shown) {
    const last = parts[parts.length - 1];
    if (last && last.file === r.file && last.sheet === r.sheet) last.rows.push(r.row);
    else parts.push({ file: r.file, sheet: r.sheet, rows: [r.row] });
  }
  const text = parts.map((p) => `${p.file} ชีต ${p.sheet} แถวที่ ${p.rows.join(', ')}`).join(' · ');
  return all.length > max ? `${text} (แสดง ${max} แถวแรก)` : text;
}

// The not-found rows of a REP preview (nf.i is 0-based into the rows sent) -> table rows under HUB_NOT_FOUND_HEADER.
export function hubNotFoundRows(sent, notFound) {
  const out = [];
  for (const nf of notFound || []) {
    const r = sent.rows[nf.i];
    const at = sent.refs[nf.i];
    if (r && at) out.push([at.file, at.sheet, at.row, visitLabelBE(nf.an), r.ref, r.comp]);
  }
  return out;
}
