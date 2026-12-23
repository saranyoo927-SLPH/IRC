// Column templates borrowed from another OPD register (R3 spec 6.4): read from the other registers' template lists,
// offered next to the register's own, and copied into this register when one is picked.
import { AR_REGS, OPD_REGS } from './registers.js';
import { TEMPLATE_NAME_MAX } from './opd-forms.js';

// Templates of every other OPD register, each tagged with the register it came from. A register that fails is skipped.
export async function loadBorrowed(api, reg) {
  if (!OPD_REGS.includes(reg)) return [];
  const out = [];
  for (const r of OPD_REGS) {
    if (r === reg) continue;
    try { for (const t of (await api('ar.templates.list', { reg: r })).templates || []) out.push({ ...t, from: r }); } catch { /* skip it */ }
  }
  return out;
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
export async function adoptTemplate(api, reg, t, ownNames) {
  const name = adoptName(t.name, ownNames, t.from);
  await api('ar.templates.save', { reg, name, payer: t.payer || '', spec: t.spec, createOnly: true });
  const { from, ...rest } = t; // eslint-disable-line no-unused-vars
  return { ...rest, name };
}

export const borrowLabel = (t) => `${t.name} (จากทะเบียน ${AR_REGS[t.from].short})`;

// Adopts against this register's list as it is right now (a stale or failed page list could hide a name). The create-only
// save protects the name: when it was taken meanwhile (CONFLICT) the next attempt re-reads the list and also treats the
// conflicting name as taken (a row the list hides still holds its name). At most 3 attempts, then the last CONFLICT is thrown.
// The list cannot be read -> throws and nothing is saved.
// -> { template, templates }: the copy under its saved name and the register's reloaded list.
export async function adoptFresh(api, reg, t) {
  const conflicted = [];
  let before;
  let template;
  for (let attempt = 1; ; attempt++) {
    before = (await api('ar.templates.list', { reg })).templates;
    if (!Array.isArray(before)) throw new Error('โหลดแม่แบบของทะเบียนนี้ไม่สำเร็จ');
    const name = adoptName(t.name, [...before.map((x) => x.name), ...conflicted], t.from);
    try {
      template = await adoptTemplate(api, reg, t, [...before.map((x) => x.name), ...conflicted]);
      break;
    } catch (e) {
      if (!e || e.code !== 'CONFLICT' || attempt >= 3) throw e;
      conflicted.push(name);
    }
  }
  let templates;
  try { templates = (await api('ar.templates.list', { reg })).templates || []; } catch { templates = [...before, { name: template.name, payer: template.payer || '', spec: template.spec }]; }
  return { template, templates };
}
