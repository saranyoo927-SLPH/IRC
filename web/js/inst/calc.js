import { fmtNum } from '../format.js';

// Order and names follow the legacy price-estimate page (UCS first).
export const INST_RIGHTS = ['ucs', 'ofc', 'lgo', 'bkk', 'bmt', 'nhs', 'sss'];
export const INST_RIGHT_LABELS = {
  ucs: 'หลักประกันสุขภาพแห่งชาติ (UCS)', ofc: 'ข้าราชการ (OFC)', lgo: 'องค์กรปกครองส่วนท้องถิ่น (LGO)',
  bkk: 'กรุงเทพมหานคร (BKK)', bmt: 'เมืองพัทยา (BMT)', nhs: 'รัฐวิสาหกิจ (NHS)', sss: 'ประกันสังคม (SSS)',
};

const n = (v) => Number(v) || 0;

// Cart lines priced for one right: covered = the right's price (0 when it has none), excess per unit = max(cost - covered, 0); all x qty.
export function instCartRows(cart, right) {
  const totals = { qty: 0, cost: 0, covered: 0, excess: 0 };
  const rows = (cart || []).map((it) => {
    const qty = n(it.qty);
    const unit = n(it.unitcost);
    const c = n(it[right]);
    const row = { code: it.code, name: it.name, qty, cost: unit * qty, covered: c * qty, excess: Math.max(unit - c, 0) * qty };
    totals.qty += row.qty; totals.cost += row.cost; totals.covered += row.covered; totals.excess += row.excess;
    return row;
  });
  return { rows, totals };
}

// Four KPI tiles for the dashboard; null summary (no data) gives none.
export function instDashTiles(s) {
  if (!s) return [];
  return [
    { icon: 'stethoscope', st: 'info', label: 'รวมจำนวนครั้ง OP', value: fmtNum(s.opCount), sub: 'ผู้ป่วยนอก ครั้งที่ใช้อุปกรณ์' },
    { icon: 'wallet', st: 'ok', label: 'ยอดชดเชย OP (บาท)', value: fmtNum(s.opComp), sub: 'ผู้ป่วยนอก ยอดชดเชยรวม' },
    { icon: 'bed', st: 'info', label: 'รวมจำนวนครั้ง IP', value: fmtNum(s.ipCount), sub: 'ผู้ป่วยใน ครั้งที่ใช้อุปกรณ์' },
    { icon: 'wallet', st: 'ok', label: 'ยอดชดเชย IP (บาท)', value: fmtNum(s.ipComp), sub: 'ผู้ป่วยใน ยอดชดเชยรวม' },
  ];
}

// Chart axis label: first 30 characters; the full name goes in the tooltip.
export const instShortLabel = (name) => (String(name ?? '').length > 30 ? String(name).slice(0, 30) + '…' : String(name ?? ''));
