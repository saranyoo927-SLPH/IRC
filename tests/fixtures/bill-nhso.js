// Made-up pulls in the shape web/js/bill/nhso-fetch.js sends to the hub. Nothing here is real.
export const MM = ['10', '11', '12', '01', '02', '03', '04', '05', '06', '07', '08', '09'];
const KEYS = { op: ['sent', 'failed', 'opae', 'er', 'ambul', 'walkin', 'ttm', 'pc', 'pros'], ip: ['sent', 'failed', 'adjrw'],
  anc: ['family', 'prt', 'iron', 'dental', 'scan', 'anc', 'postnatal'], telemed: ['telemed'], hcDrug: ['stroke', 'stemi'],
  ofc: ['total', 'op', 'ip'], lgo: ['total', 'op', 'ip'], other: ['bkk', 'bmta', 'teacher', 'srt'] };

export const OP_FUND = ['กองทุนผู้ป่วยนอก', 'งบบริการผู้ป่วยนอกจ่ายแบบเหมาจ่ายต่อผู้มีสิทธิ'];
export const IP_FUND = ['กองทุนผู้ป่วยใน', 'กองทุนผู้ป่วยใน CAP'];
const RH = 'ค่าบริการฟื้นฟูสมรรถภาพด้านการแพทย์';

export const smtRow = (o = {}) => ({ postingDate: '25691005', batchNo: 'B1', refDocNo: 'LOT-1', mophId: 'M1', fundDescr: OP_FUND[0], efundDesc: OP_FUND[1], amount: 100, wait: 0, debt: 0, bond: 0, vat: 0, total: 100, odbt: 0, ...o });
export const smtOf = (rows) => {
  const s = (k) => Math.round(rows.reduce((a, r) => a + r[k], 0) * 100) / 100;
  return { hcode: '11069', sums: { amount: s('amount'), wait: s('wait'), debt: s('debt'), total: s('total') }, rows };
};
// OP 1,000 held then paid, OP 200 held and still waiting, IP 500 with a 50 deduction in November, RH 70.
export const smtPull = () => smtOf([
  smtRow({ amount: 1000, wait: 1000, total: 0 }),
  smtRow({ postingDate: '25691020', batchNo: 'B2', amount: 1000, total: 1000 }),
  smtRow({ postingDate: '25691021', refDocNo: 'LOT-2', amount: 200, wait: 200, total: 0 }),
  smtRow({ postingDate: '25691103', refDocNo: 'LOT-3', fundDescr: IP_FUND[0], efundDesc: IP_FUND[1], amount: 500, debt: 50, total: 450 }),
  smtRow({ postingDate: '25691104', refDocNo: 'LOT-4', fundDescr: RH, efundDesc: RH, amount: 70, total: 70 }),
]);

// set: { 'op.sent.10': [n, v] }; every other month is 0.
export const misPull = (set = {}) => {
  const all = { 'op.sent.10': [100, 0], 'op.failed.10': [4, 0], 'op.opae.10': [2, 900], 'ip.sent.10': [20, 0], 'ip.failed.10': [1, 0], 'ip.adjrw.10': [19, 25.125],
    'anc.anc.10': [3, 300], 'telemed.telemed.10': [5, 250], 'ofc.total.10': [6, 600], 'ofc.op.10': [4, 400], 'ofc.ip.10': [2, 200], 'other.bkk.10': [1, 80], ...set };
  const out = [];
  for (const [s, keys] of Object.entries(KEYS)) for (const k of keys) for (const m of MM) { const [n, v] = all[`${s}.${k}.${m}`] || [0, 0]; out.push({ s, k, m, label: '', n, v }); }
  return out.concat([{ s: 'kidney', k: 'HD', m: '', label: 'ล้างไตทดสอบ', n: 3, v: 4500 }, { s: 'ktp', k: 'S03', m: '', label: 'คัดกรองทดสอบ', n: 2, v: 80 }, { s: 'moph', k: 'X1', m: '', label: 'รายการทดสอบ', n: 1, v: 10 }]);
};
