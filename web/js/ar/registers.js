// The AR registers the web app serves, and the figure labels each register rule uses.
export const AR_REGS = {
  IPD: { label: 'ผู้ป่วยใน', short: 'IPD', rule: 'IPD' },
  OPD_UC: { label: 'ผู้ป่วยนอก UC', short: 'OPD UC', rule: 'OPD' },
};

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
