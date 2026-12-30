// The OPD receivables dashboard: the IPD page's layout over the five OPD registers together. Each register comes as sums
// (ar.opd.data), one request each, so a slow or failing register does not hold the others back.
import { api } from '../api.js';
import { cachedApi } from '../data-cache.js';
import { AR_REGS, OPD_REGS, TAB_LABELS } from '../ar/registers.js';
import { arIrisReport } from '../iris/pages/ar-ipd.js';
import { FILTERS, mountArDashboard } from './ar-dashboard.js';

const TITLE = 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยนอก (OPD)';
const UNIT = 'จำนวนครั้ง';
const REPORT = { title: TITLE, shortName: 'ลูกหนี้OPD', moreHref: '#/ar/OPD', unit: UNIT, byReg: true };

// The rows of every register, each with `reg` = its tab name. Registers that failed are named in `warning`; when all of
// them failed the first error is thrown.
export async function loadOpdRows(call = api) {
  const got = await Promise.allSettled(OPD_REGS.map((reg) => call('ar.opd.data', { reg }, { withMeta: true })));
  const failed = OPD_REGS.filter((_, i) => got[i].status === 'rejected');
  if (failed.length === OPD_REGS.length) throw got[0].reason;
  const ok = got.map((g, i) => ({ reg: OPD_REGS[i], ...(g.value || {}) })).filter((g) => g.data);
  // The oldest build time: no figure on the page is older than what it says.
  const cachedAt = ok.map((g) => g.meta?.cachedAt).filter(Boolean).sort()[0];
  return {
    rows: ok.flatMap(({ reg, data }) => (Array.isArray(data.rows) ? data.rows : []).map((r) => ({ ...r, reg: TAB_LABELS[reg] }))),
    asOf: ok[0]?.data.asOf, cachedAt,
    warning: failed.length ? `โหลดไม่สำเร็จ: ${failed.map((r) => AR_REGS[r].short).join(', ')} ตัวเลขในหน้านี้จึงยังไม่ครบทุกทะเบียน กรุณาเปิดหน้านี้ใหม่อีกครั้ง` : '',
  };
}

export const mount = (root) => mountArDashboard(root, {
  title: TITLE, desc: 'ภาพรวมการเรียกเก็บและการรับชำระของ 5 ทะเบียน แยกตามทะเบียนและกลุ่มสิทธิ',
  page: 'ar-opd', href: '#/ar/OPD', unit: UNIT, byReg: true,
  filters: [['reg', 'ทะเบียน', 'a-reg'], ...FILTERS],
  report: (rows) => arIrisReport(rows, REPORT), load: () => loadOpdRows(cachedApi),
});
