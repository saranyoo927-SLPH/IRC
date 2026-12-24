// Import hub: recognise a workbook by the templates saved in the OPD registers (pure, no DOM).
import { fileCandidates } from '../ar/opd-forms.js';
import { autoCandidate, applySetupTemplate, applyCrTemplate, applyOpdRepTemplate } from '../ar/opd-map.js';
import { OPD_REGS, AR_REGS } from '../ar/registers.js';
import { fmtDateTimeBE } from '../format.js';

// Where a recognised file can go. One file may go to several destinations; a destination the user lacks `cap` for is
// shown as "ข้าม (ไม่มีสิทธิ์)".
export const DESTINATIONS = [
  { id: 'ar-opd-setup', cap: 'ar.import', types: ['SETUP', 'CR'], label: () => 'ตั้งหนี้ OPD ทุกกลุ่ม' },
  { id: 'ar-opd-rep', cap: 'ar.import', types: ['REP'], label: (o) => `REP ทะเบียน ${AR_REGS[o.reg].short}` },
  // PP Claim (import/hub-pp-step.js): the HOSxP export, and the OP UC STM only (regs: no other STM holds PP at column AI)
  { id: 'pp-visits', cap: 'pp.import', types: ['SETUP'], label: () => 'PP Claim: ทะเบียนบริการ' },
  { id: 'pp-statement', cap: 'pp.import', types: ['REP'], regs: ['OPD_UC'], label: () => 'PP Claim: Statement' },
];
// The destinations of an option, each with skip: the user (caps) lacks its cap.
export const destinationsOf = (option, caps = []) => DESTINATIONS
  .filter((d) => d.types.includes(option.type) && (!d.regs || d.regs.includes(option.reg)))
  .map((d) => ({ ...d, skip: !caps.includes(d.cap) }));

// The option types step 1 takes (setup files and the CR files placed on their visits).
export const SETUP_TYPES = ['SETUP', 'CR'];
const SEP = '\u0001';

// The saved templates of the OPD registers installed (`regs`, in OPD_REGS order; every OPD register when it is not
// known), asked at once. setup = SETUP/CR templates of OPD_UC only; rep[reg] = REP templates; failed = the registers
// asked whose list could not be read. A register not installed is not asked, so it is never failed.
export async function loadHubTemplates(api, regs = null) {
  const asked = Array.isArray(regs) ? OPD_REGS.filter((reg) => regs.includes(reg)) : OPD_REGS;
  // null: the load failed. Only installed registers are asked, so a refusal, a network failure or an answer that
  // cannot be read all mean the same: this register's templates are unknown now.
  const listOf = async (reg) => {
    try { return (await api('ar.templates.list', { reg })).templates || []; } catch { return null; }
  };
  const got = await Promise.all(asked.map(async (reg) => ({ reg, list: await listOf(reg) })));
  const out = { setup: [], rep: Object.fromEntries(OPD_REGS.map((reg) => [reg, []])), failed: [] };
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
  // Picked by itself only when every register's templates loaded: a register that failed may hold a template that fits
  // this file too, and a file that fits two must be picked by the clerk (spec 6.2).
  const loaded = !(templates.failed || []).length;
  let pick = null;
  if (loaded && !reps) {
    const auto = autoCandidate(setupOptions);
    pick = auto ? setupOptions.indexOf(auto) : null;
  } else if (loaded && reps === 1 && options.length === 1) pick = 0;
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

// The backend keeps an import's file names joined with ", " (cut at 500 characters), and a file's own name may hold ", ":
// a name is in the list when ", name, " is inside ", list, ".
const namesHold = (joined, name) => `, ${String(joined || '')}, `.includes(`, ${name}, `);

// A warning when the newest finished import of this option's destination already took a file of this name, else ''.
export function priorImportText(option, history, fileName) {
  const isRep = option.type === 'REP';
  const label = isRep ? `REP ทะเบียน ${AR_REGS[option.reg].short}` : 'ตั้งหนี้ OPD';
  let best = null;
  for (const h of history || []) {
    if (h.state !== 'done' || !namesHold(h.file_names, fileName)) continue;
    if (isRep ? !(h.kind === 'REP' && h.reg === option.reg) : h.kind !== 'SETUP') continue;
    if (!best || String(h.started_at) > String(best.started_at)) best = h;
  }
  return best ? `เคยนำเข้า ${label} แล้วเมื่อ ${fmtDateTimeBE(best.started_at)}` : '';
}
