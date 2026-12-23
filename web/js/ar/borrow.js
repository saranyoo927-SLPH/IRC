// Column templates borrowed from another OPD register (R3 spec 6.4): read from the other registers' template lists,
// offered next to the register's own, and copied into this register when one is picked.
import { AR_REGS, OPD_REGS } from './registers.js';
import { TEMPLATE_NAME_MAX } from './opd-forms.js';

// Templates of every other OPD register, each tagged with the register it came from. A register that fails is skipped.
// All the registers are asked at once; the order is OPD_REGS order, and a template whose payer and spec equal an earlier one is left out.
export async function loadBorrowed(api, reg) {
  if (!OPD_REGS.includes(reg)) return [];
  const lists = await Promise.all(OPD_REGS.filter((r) => r !== reg).map(async (r) => {
    try { return ((await api('ar.templates.list', { reg: r })).templates || []).map((t) => ({ ...t, from: r })); } catch { return []; }
  }));
  const seen = new Set();
  return lists.flat().filter((t) => {
    const key = `${t.payer || ''}\u0000${JSON.stringify(t.spec)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// The name a copy is saved under: its own name when free, else with the source register, else numbered; always within max.
export function adoptName(name, ownNames, from, max = TEMPLATE_NAME_MAX) {
  const taken = new Set(ownNames || []);
  if (!taken.has(name)) return name;
  const fit = (tail) => name.slice(0, Math.max(0, max - tail.length)) + tail;
  const src = ` (${AR_REGS[from].short})`;
  const first = fit(src);
  if (!taken.has(first)) return first;
  for (let n = 2; ; n++) {
    const c = fit(`${src} ${n}`);
    if (!taken.has(c)) return c;
  }
}

// Saves a borrowed template into this register -> the template under its new name, no source tag. The save is create-only:
// the backend refuses (CONFLICT) a name that exists, so a copy never overwrites a template (an old backend ignores the flag).
export const adoptTemplate = (api, reg, t, ownNames) => saveCopy(api, reg, t, adoptName(t.name, ownNames, t.from));

// The create-only save of `t` under `name` -> the template under that name, no source tag.
async function saveCopy(api, reg, t, name) {
  await api('ar.templates.save', { reg, name, payer: t.payer || '', spec: t.spec, createOnly: true });
  const { from, ...rest } = t; // eslint-disable-line no-unused-vars
  return { ...rest, name };
}

// Said when a register's own template list could not be loaded, so "no template fits" is not known.
export const ownTemplatesFailed = (reg) => `โหลดแม่แบบของทะเบียน ${AR_REGS[reg].short} ไม่สำเร็จ จึงยังไม่รู้ว่ามีแม่แบบที่ตรงหรือไม่ — เลือกไฟล์อีกครั้ง หรือจับคอลัมน์`;

// The exact text arTemplatesSave_ throws (gas/src/ArRep.js) for a create-only save of a taken name; only this CONFLICT is a taken name.
export const TEMPLATE_NAME_TAKEN = 'มีแม่แบบชื่อนี้ในทะเบียนนี้แล้ว';

export const borrowLabel = (t) => `${t.name} (จากทะเบียน ${AR_REGS[t.from].short})`;

// Adopts against this register's list as it is right now (a stale or failed page list could hide a name). When the list
// already holds an identical template (same payer and spec) under any name, that one is reused and nothing is saved, so
// two users copying the same template do not leave two identical ones. Otherwise the create-only save protects the name:
// when it was taken meanwhile (the template-name CONFLICT) the next attempt re-reads the list and also treats the
// conflicting name as taken (a row the list hides still holds its name). Any other error is thrown at once. At most 3
// attempts, then the last CONFLICT is thrown. The list cannot be read -> throws and nothing is saved.
// -> { template, templates }: the copy (or the identical template reused) and the register's reloaded list.
export async function adoptFresh(api, reg, t) {
  const conflicted = [];
  const { from, ...rest } = t; // eslint-disable-line no-unused-vars
  const key = (x) => `${x.payer || ''}\u0000${JSON.stringify(x.spec)}`;
  let before;
  let template;
  for (let attempt = 1; ; attempt++) {
    before = (await api('ar.templates.list', { reg })).templates;
    if (!Array.isArray(before)) throw new Error(`โหลดแม่แบบของทะเบียน ${AR_REGS[reg].short} ไม่สำเร็จ`);
    const same = before.find((x) => key(x) === key(t));
    if (same) return { template: { ...rest, name: same.name }, templates: before };
    const name = adoptName(t.name, [...before.map((x) => x.name), ...conflicted], t.from);
    try {
      template = await saveCopy(api, reg, t, name);
      break;
    } catch (e) {
      if (!e || e.code !== 'CONFLICT' || e.message !== TEMPLATE_NAME_TAKEN || attempt >= 3) throw e;
      conflicted.push(name);
    }
  }
  let templates;
  try { templates = (await api('ar.templates.list', { reg })).templates || []; } catch { templates = [...before, { name: template.name, payer: template.payer || '', spec: template.spec }]; }
  return { template, templates };
}
