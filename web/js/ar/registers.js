import { html } from '../html.js';
import { normText } from './util.js';

// The AR registers the web app serves, and the figure labels each register rule uses.
export const AR_REGS = {
  IPD: { label: 'ผู้ป่วยใน', short: 'IPD', rule: 'IPD' },
  OPD_UC: { label: 'ผู้ป่วยนอก UC', short: 'OPD UC', rule: 'OPD' },
  OPD_OFC: { label: 'ผู้ป่วยนอก จ่ายตรง', short: 'OPD จ่ายตรง', rule: 'OPD' },
  OPD_LGO: { label: 'ผู้ป่วยนอก อปท./กทม./ขสมก.', short: 'OPD อปท.', rule: 'OPD' },
  OPD_SSS: { label: 'ผู้ป่วยนอก ประกันสังคม', short: 'OPD ประกันสังคม', rule: 'OPD' },
  OPD_OTH: { label: 'ผู้ป่วยนอก สิทธิอื่น', short: 'OPD อื่น ๆ', rule: 'OPD' },
};

export const OPD_REGS = ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH'];

// A register key present in AR_REGS (exact match), else null.
export const arRegOf = (params) => {
  const reg = params && params.reg;
  return typeof reg === 'string' && Object.prototype.hasOwnProperty.call(AR_REGS, reg) ? reg : null;
};

const LABELS = {
  IPD: { high: 'ส่วนสูง', low: 'ส่วนต่ำ', accrued: 'รายได้ค้างรับ', accruedReceived: 'รับรายได้ค้างรับ', accruedLeft: 'รายได้ค้างรับคงเหลือ' },
  OPD: { high: 'ปรับปรุงลดลูกหนี้', low: 'ปรับปรุงเพิ่มรายได้และลูกหนี้', accrued: null, accruedReceived: null, accruedLeft: null },
};

// Labels of the high/low/accrued figures for a rule ('IPD' | 'OPD'); null means the column is not shown.
export const figureLabels = (rule) => ({ ...(LABELS[rule] || LABELS.IPD) });

export const TAB_LABELS = { OPD_UC: 'UC', OPD_OFC: 'จ่ายตรง', OPD_LGO: 'อปท./กทม./ขสมก.', OPD_SSS: 'ประกันสังคม', OPD_OTH: 'อื่น ๆ' };
const TAB_PAGES = ['cases', 'setup', 'rep', 'receipts', 'reports', 'settings'];

// Link bar that switches between the five OPD registers on the same page; setup pages lead with an all-registers
// link (reg 'OPD' = that all-registers page itself). Empty on every other page.
export function regTabsHtml(reg, page) {
  const all = reg === 'OPD' && page === 'setup';
  if (!(all || OPD_REGS.includes(reg)) || !TAB_PAGES.includes(page)) return '';
  const link = (href, label, current) => (current
    ? html`<a class="btn btn-primary" href="${href}" aria-current="page">${label}</a>`
    : html`<a class="btn" href="${href}">${label}</a>`);
  const links = OPD_REGS.map((r) => link(`#/ar/${r}/${page}`, TAB_LABELS[r], r === reg));
  const lead = page === 'setup' ? link('#/ar/OPD/setup', 'ทุกกลุ่ม', all) : '';
  return html`<nav class="filters ar-reg-tabs" aria-label="เลือกทะเบียน OPD">${lead}${links}</nav>`;
}

// A right name with runs of whitespace collapsed. Same as arNormRight_ (gas) for text, which right names always are; it
// differs only for numbers, which normText reads its own way.
export const normRight = (s) => normText(s);

// ar.mappings answer { regs: { [reg]: string[] } } -> Map of normRight(right) -> the register that has it, leaving out
// `reg` itself and keys that are not registers; null when the answer is not usable.
export function rightOwners(data, reg) {
  const regs = data && data.regs;
  if (!regs || typeof regs !== 'object') return null;
  const owners = new Map();
  for (const [r, names] of Object.entries(regs)) {
    if (r === reg || !Object.prototype.hasOwnProperty.call(AR_REGS, r) || !Array.isArray(names)) continue;
    for (const n of names) { const k = normRight(n); if (!owners.has(k)) owners.set(k, r); }
  }
  return owners;
}
