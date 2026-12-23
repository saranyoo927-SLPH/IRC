// Import hub: recognise a workbook by the templates saved in the OPD registers (pure, no DOM).
import { fileCandidates } from '../ar/opd-forms.js';
import { autoCandidate, applySetupTemplate, applyCrTemplate, applyOpdRepTemplate } from '../ar/opd-map.js';
import { OPD_REGS, AR_REGS } from '../ar/registers.js';
import { fmtDateTimeBE } from '../format.js';

// Where a recognised file can go. One file may go to several destinations (a later phase adds PP here); a destination
// the user lacks `cap` for is shown as "ข้าม (ไม่มีสิทธิ์)".
export const DESTINATIONS = [
  { id: 'ar-opd-setup', cap: 'ar.import', types: ['SETUP', 'CR'], label: () => 'ตั้งหนี้ OPD ทุกกลุ่ม' },
  { id: 'ar-opd-rep', cap: 'ar.import', types: ['REP'], label: (o) => `REP ทะเบียน ${AR_REGS[o.reg].short}` },
];
export const destinationsOf = (option) => DESTINATIONS.filter((d) => d.types.includes(option.type));

const SETUP_TYPES = ['SETUP', 'CR'];
const SEP = '\u0001';

// Every OPD register's saved templates, asked at once. setup = SETUP/CR templates of OPD_UC only; rep[reg] = REP templates.
export async function loadHubTemplates(api) {
  const got = await Promise.all(OPD_REGS.map(async (reg) => {
    try { return { reg, list: (await api('ar.templates.list', { reg })).templates || [] }; } catch { return { reg, list: null }; }
  }));
  const out = { setup: [], rep: {}, failed: [] };
  for (const { reg, list } of got) {
    if (!list) out.failed.push(reg);
    out.rep[reg] = (list || []).filter((t) => t.spec?.type === 'REP');
    if (reg === 'OPD_UC') out.setup = (list || []).filter((t) => SETUP_TYPES.includes(t.spec?.type));
  }
  return out;
}

// A workbook model -> the file with every way the saved templates can read it (none = not recognised).
export function classifyWorkbook(model, templates, { name, size, lastModified }) {
  const options = [];
  const setupOptions = [];
  for (const c of fileCandidates(model, templates.setup || [], SETUP_TYPES)) {
    const rows = model.sheets[c.sheet]?.rows || [];
    const read = c.type === 'CR' ? applyCrTemplate(rows, c.headerRow, c.spec) : applySetupTemplate(rows, c.headerRow, c.spec);
    setupOptions.push(c);
    options.push({ id: `${c.type}|OPD_UC|${c.name}|${c.sheet}`, type: c.type, reg: 'OPD_UC', name: c.name, spec: c.spec, sheet: c.sheet, headerRow: c.headerRow, read });
  }
  let reps = 0;
  for (const reg of OPD_REGS) {
    const byTemplate = new Map();
    for (const c of fileCandidates(model, templates.rep?.[reg] || [], ['REP'])) {
      if (!byTemplate.has(c.name)) byTemplate.set(c.name, []);
      byTemplate.get(c.name).push(c);
    }
    for (const [tname, list] of byTemplate) {
      const spec = list[0].spec;
      const needsRef = !!spec.ref?.fixed;
      const sheets = list.map((c) => ({
        sheet: c.sheet, headerRow: c.headerRow,
        read: applyOpdRepTemplate(model.sheets[c.sheet]?.rows || [], c.headerRow, spec, { fileName: name, fixedRef: needsRef ? 'ชั่วคราว' : '' }),
      }));
      options.push({ id: `REP|${reg}|${tname}|`, type: 'REP', reg, name: tname, payer: list[0].payer || '', spec, needsRef, sheets });
      reps++;
    }
  }
  let pick = null;
  if (!reps) {
    const auto = autoCandidate(setupOptions);
    pick = auto ? setupOptions.indexOf(auto) : null;
  } else if (reps === 1 && options.length === 1) pick = 0;
  const allRep = options.length > 1 && options.every((o) => o.type === 'REP');
  const choiceKey = allRep ? options.map((o) => o.id).sort().join(SEP) : '';
  return { name, size, lastModified, options, pick, choiceKey };
}

// Files whose name and size are not listed yet (nor earlier in the same pick) -> { add, dup: names }.
export function newFiles(existing, picked) {
  const seen = new Set((existing || []).map((f) => `${f.name}\u0000${f.size}`));
  const add = [], dup = [];
  for (const f of picked || []) {
    const k = `${f.name}\u0000${f.size}`;
    if (seen.has(k)) dup.push(f.name);
    else { seen.add(k); add.push(f); }
  }
  return { add, dup };
}

// A warning when the newest finished import of this option's destination already took a file of this name, else ''.
export function priorImportText(option, history, fileName) {
  const isRep = option.type === 'REP';
  const label = isRep ? `REP ทะเบียน ${AR_REGS[option.reg].short}` : 'ตั้งหนี้ OPD';
  let best = null;
  for (const h of history || []) {
    if (h.state !== 'done' || !String(h.file_names || '').split(', ').includes(fileName)) continue;
    if (isRep ? !(h.kind === 'REP' && h.reg === option.reg) : h.kind !== 'SETUP') continue;
    if (!best || String(h.started_at) > String(best.started_at)) best = h;
  }
  return best ? `เคยนำเข้า${label}แล้วเมื่อ ${fmtDateTimeBE(best.started_at)}` : '';
}
