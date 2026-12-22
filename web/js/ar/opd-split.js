// Splits one HOSxP OPD setup file into the OPD registers that own each right (pure: no DOM, no api).
// Each register is read with combineOpdSetup over its own rights, so every register gets exactly what its own setup
// page would; rights no register has, or several have, are reported and not imported.
import { combineOpdSetup } from './opd-map.js';
import { OPD_REGS, normRight } from './registers.js';

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ar.mappings answer { regs: { [reg]: string[] } } -> { regs: installed OPD registers in OPD_REGS order,
// owner: normRight(name) -> its only register, multi: normRight(name) -> every register having it (more than one) }.
export function rightOwnership(data) {
  const out = { regs: [], owner: new Map(), multi: new Map() };
  const regsObj = data && typeof data.regs === 'object' && data.regs ? data.regs : null;
  if (!regsObj) return out;
  const names = new Map();
  for (const reg of OPD_REGS) {
    if (!own(regsObj, reg) || !Array.isArray(regsObj[reg])) continue;
    out.regs.push(reg);
    for (const raw of regsObj[reg]) {
      const name = normRight(raw);
      if (!name) continue;
      const list = names.get(name) || [];
      if (!list.includes(reg)) list.push(reg);
      names.set(name, list);
    }
  }
  for (const [name, list] of names) {
    if (list.length === 1) out.owner.set(name, list[0]);
    else out.multi.set(name, list);
  }
  return out;
}

const asMapping = (names) => names.map((right_name) => ({ right_name }));

// { setupFiles, crFiles } + the ar.mappings answer -> rows per register plus the counts for the page (spec 2026-12-21
// section 6.4).
export function splitOpdSetup({ setupFiles = [], crFiles = [] }, data) {
  const { regs, owner, multi } = rightOwnership(data);
  const byReg = {};
  const runs = {};
  for (const reg of regs) {
    const mine = [...owner].filter(([, r]) => r === reg).map(([name]) => name);
    runs[reg] = combineOpdSetup({ setupFiles, crFiles: reg === 'OPD_UC' ? crFiles : [] }, asMapping(mine));
    byReg[reg] = runs[reg].rows;
  }
  const union = combineOpdSetup({ setupFiles, crFiles: [] }, asMapping([...owner.keys()]));
  const noOwner = union.skippedRights.filter((s) => !multi.has(s.right));
  const multiOwner = union.skippedRights.filter((s) => multi.has(s.right)).map((s) => ({ right: s.right, regs: multi.get(s.right), n: s.n }));
  const seen = new Map();
  for (const reg of regs) for (const r of byReg[reg]) seen.set(r.key, (seen.get(r.key) || 0) + 1);
  const multiRightVisits = [...seen.values()].filter((n) => n > 1).length;
  const sum = (k) => regs.reduce((t, reg) => t + runs[reg].stats[k], 0);
  const uc = runs.OPD_UC;
  const crStat = (k) => (uc ? uc.stats[k] : 0);
  const stats = {
    dupAcross: union.stats.dupAcross, dupWithin: sum('dupWithin'), zero: sum('zero'), negative: sum('negative'),
    dupCrFiles: crStat('dupCrFiles'), crDupAcross: crStat('crDupAcross'), crOverGross: crStat('crOverGross'),
    crNegative: crStat('crNegative'), crAmbiguous: crStat('crAmbiguous'), crNotFound: crStat('crNotFound'),
  };
  return {
    byReg, noOwner, multiOwner, multiRightVisits, stats, winners: union.winners,
    crAmbiguousRows: uc ? uc.crAmbiguousRows : [], crNotFoundRows: uc ? uc.crNotFoundRows : [],
  };
}
