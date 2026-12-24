// Import hub, step 2 (pure): the REP rows of every sheet of every file, combined into one group per register and payer.
// Nothing here carries an HN: refs name file, sheet and row only.
import { OPD_REGS } from '../ar/registers.js';
import { TEMPLATE_NAME_MAX, visitLabelBE } from '../ar/opd-forms.js';
import { normText } from '../ar/util.js';

export const HUB_NOT_FOUND_HEADER = ['ไฟล์', 'ชีต', 'แถวที่', 'ครั้งบริการ', 'งวด', 'ยอดชดเชย'];

// A row's visit: its key (HN|date|time), else HN|date (a row without a time); with the period. null when it has neither
// (never a repeat: applyOpdRepTemplate gives every row one or the other).
const visitOf = (r) => {
  const day = r.key ? r.key.slice(0, r.key.lastIndexOf('|')) : r.hn && r.date ? `${r.hn}|${r.date}` : null;
  if (!day) return null;
  return { id: (r.key ?? day) + '\u0001' + r.ref, day: day + '\u0001' + r.ref, timed: !!r.key };
};

// files: { name, option (REP option of hub-files), ref? }[] in the order dropped.
// Returns { groups, missingRef, repeatsOnly }; a repeat is judged inside one register (all payers), across sheets (the
// rows of one sheet are all sent: the backend sums them, as the per-register page does):
// - the same visit + period: the first sheet, in file then sheet order, keeps it;
// - a row without a time is the visit of its HN + date for the backend (or ambiguous when the day has two), so with a
//   row of the same HN + date + period that has a time, the row with the time is kept whichever sheet comes first, and
//   the other is a repeat. Sent together, the backend would add both to the same visit; sheet by sheet it marks the
//   second "ซ้ำ" (or the row without a time "กำกวม").
// A group whose rows are all repeats is not in groups (it has nothing to send: the backend refuses 0 rows); repeatsOnly
// keeps its repeats ({ id, reg, payer, dupInRound }) to report them, in the same order. The option's own rows are never
// changed (later rounds combine again).
export function combineRepFiles(files) {
  const byId = new Map();
  // per register: exact visit id -> sheet number; day id -> { timed: sheet numbers, untimed: items kept }
  const seen = new Map();
  const daysOf = new Map();
  const missingRef = [];
  const groupOf = (opt) => {
    const id = `${opt.reg}|${opt.payer}`;
    if (!byId.has(id)) byId.set(id, { id, reg: opt.reg, payer: opt.payer, templates: [], items: [], dupInRound: { n: 0, refs: [] } });
    const g = byId.get(id);
    if (!g.templates.includes(opt.name)) g.templates.push(opt.name);
    return g;
  };
  const repeat = (g, at) => { g.dupInRound.n++; g.dupInRound.refs.push(at); };
  let sheetNo = 0;
  for (const file of files || []) {
    const opt = file.option;
    if (!opt || opt.type !== 'REP') continue;
    const typed = normText(file.ref);
    if (opt.needsRef && !typed) {
      if (!missingRef.includes(opt.name)) missingRef.push(opt.name);
      continue;
    }
    if (!seen.has(opt.reg)) { seen.set(opt.reg, new Map()); daysOf.set(opt.reg, new Map()); }
    const ids = seen.get(opt.reg), days = daysOf.get(opt.reg);
    for (const sh of opt.sheets || []) {
      sheetNo++;
      const rows = sh.read?.rows || [];
      const nos = sh.read?.rowNos || [];
      rows.forEach((raw, i) => {
        const r = opt.needsRef ? { ...raw, ref: typed } : raw;
        const g = groupOf(opt);
        const at = { file: file.name, sheet: sh.sheet, row: nos[i] ?? '-' };
        const v = visitOf(r);
        if (!v) { g.items.push({ r, at, file: file.name }); return; }
        const earlier = (n) => n !== undefined && n < sheetNo;
        if (earlier(ids.get(v.id))) { repeat(g, at); return; }
        if (!days.has(v.day)) days.set(v.day, { timed: [], untimed: [] });
        const day = days.get(v.day);
        if (!v.timed && day.timed.some(earlier)) { repeat(g, at); return; }
        if (v.timed) {
          // the rows without a time of earlier sheets give way to this one
          day.untimed = day.untimed.filter((it) => {
            if (!earlier(it.sheetNo)) return true;
            it.dropped = true;
            repeat(it.group, it.at);
            return false;
          });
          day.timed.push(sheetNo);
        }
        if (!ids.has(v.id)) ids.set(v.id, sheetNo);
        const item = { r, at, file: file.name, sheetNo, group: g };
        if (!v.timed) day.untimed.push(item);
        g.items.push(item);
      });
    }
  }
  const rank = (reg) => { const k = OPD_REGS.indexOf(reg); return k < 0 ? OPD_REGS.length : k; };
  const ordered = [...byId.values()]
    .map((g, k) => ({ g, k }))
    .sort((a, b) => rank(a.g.reg) - rank(b.g.reg) || a.k - b.k)
    .map(({ g }) => {
      const kept = g.items.filter((it) => !it.dropped);
      return { ...g, rows: kept.map((it) => it.r), refs: kept.map((it) => it.at), fileNames: [...new Set(kept.map((it) => it.file))] };
    });
  const groups = ordered.filter((g) => g.rows.length > 0).map((g) => {
    const { templates, items, ...rest } = g;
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
