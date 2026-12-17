// Synthetic Smart Instruments fixtures. The patient name and HN inside the raw usage rows are fake and must never reach a reply or cache.
export const FAKE_NAME = 'นายทดสอบ อุปกรณ์';
export const FAKE_HN = '990001';

export const monthly = [
  { 'เดือน': 'ต.ค.69', 'OP(ครั้ง)': 10, 'OP(ชดเชย)': 1000.5, 'IP(ครั้ง)': 5, 'IP(ชดเชย)': 2000 },
  { 'เดือน': 'พ.ย.69', 'OP(ครั้ง)': '20', 'OP(ชดเชย)': '2000.25', 'IP(ครั้ง)': 6, 'IP(ชดเชย)': 3000 },
  { 'เดือน': 'ธ.ค.69', 'OP(ครั้ง)': 30, 'OP(ชดเชย)': 3000, 'IP(ครั้ง)': 7, 'IP(ชดเชย)': 4000.75 },
];
export const monthlySums = { opCount: 60, opComp: 6000.75, ipCount: 18, ipComp: 9000.75 };

// 12 items; item 5 has no OP comp and item 3 no IP comp, so each ranking has 11 positives and the 11th is cut.
export const total = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1;
  return { 'รายการ': 'อุปกรณ์ทดสอบ ลำดับที่ ' + n + ' ชื่อยาวเกินสามสิบตัวอักษรเพื่อทดสอบการไม่ตัดชื่อ', 'OP-ชดเชย': n === 5 ? 0 : n * 100, 'IP-ชดเชย': n === 3 ? 0 : (13 - n) * 50 };
});
export const expectedTopOpComp = [12, 11, 10, 9, 8, 7, 6, 4, 3, 2];
export const expectedTopIpComp = [1, 2, 4, 5, 6, 7, 8, 9, 10, 11];

const rawRow = (name, qty, cat = '02') => ({
  hn: FAKE_HN, patient: FAKE_NAME,
  detail: '[2569-10-01 | ' + cat + ' | 9901 | A' + String(qty).padStart(3, '0') + ' ' + name + ' | ' + qty + ' | 100]',
});
// 11 distinct names, quantities 11..1, plus one name split over two rows, a non-02 row and a zero-quantity row.
export const opUsage = [
  ...Array.from({ length: 11 }, (_, i) => rawRow('ชุดสายทดสอบ รุ่น ' + (i + 1), 11 - i)),
  rawRow('ชุดสายทดสอบ รุ่น 11', 4),
  rawRow('ชุดสายหมวดอื่น', 99, '03'),
  rawRow('ชุดสายศูนย์', 0),
];
export const ipUsage = [rawRow('ลิ้นหัวใจเทียมทดสอบ', 7), rawRow('ลิ้นหัวใจเทียมทดสอบ', 3), rawRow('ข้อเข่าเทียมทดสอบ', 2)];

export const dashBody = { monthly, total, ipUsage, opUsage };

export const sheet1 = [
  { code: '1001', name: 'ข้อเข่าเทียมทดสอบ', cat: 'ก', unit: 'ชิ้น', ofc: 1000, ucs: '2000', lgo: 3000, bkk: 4000, bmt: 5000, nhs: 6000, sss: 7000, secret: 'x' },
  { code: '1002A', name: 'สายสวนทดสอบ', cat: 'ข', unit: 'เส้น', ofc: 10, ucs: 20, lgo: 30, bkk: 40, bmt: 50, nhs: 60, sss: 70 },
  { code: '2001', name: 'ลิ้นหัวใจเทียมทดสอบ', cat: 'ก', unit: 'ชิ้น', ofc: 0, ucs: 0, lgo: 0, bkk: 0, bmt: 0, nhs: 0, sss: 0 },
];
export const equipment = [
  { code: '1001', name: 'ข้อเข่าเทียมทดสอบ', unitcost: '1500.5', ofc: 1, ucs: 2, lgo: 3, bkk: 4, bmt: 5, nhs: 6, sss: 7, extra: 'drop' },
];
