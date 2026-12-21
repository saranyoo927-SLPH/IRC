// Synthetic FKPI section fixtures (TPS, Risk Score, Unit Cost). Nothing here is real. Fresh objects on each call.
const TPS_ROWS = [
  ['1.1', '1.1 การบริหารแผน Planfin', '', '', null, null, null, ''],
  ['1.1.1', '1.1.1 มิติรายได้', '%', '±5%', -1.5, 1, 1, 'ผ่าน'],
  ['1.1.2', 'มิติค่าใช้จ่าย', '%', '±5%', '-6.25', 0, 1, 'ไม่ผ่าน'],
  ['1.2.1', 'ระยะเวลาชำระเจ้าหนี้การค้า', 'วัน', '≤ 90 วัน', 120, 0, 1, ''],
  ['1.2.2', 'ระยะเรียกเก็บหนี้สิทธิ UC', 'วัน', '≤ 60 วัน', 45, 0.5, 0.5, ''],
  ['1.2.3', 'ระยะเรียกเก็บหนี้สิทธิ OFC', 'วัน', '≤ 60 วัน', 65, 0, 0.5, ''],
  ['1.2.4', 'การบริหารสินค้าคงคลัง', 'วัน', '≤ 60 วัน', 50, 1, 1, ''],
  ['1.3.1', 'การบริหารต้นทุนและค่าใช้จ่าย', '', '', null, null, null, ''],
  ['1.3.1.1', 'OPD Unit Cost', 'บาท/ครั้ง', 'ค่ากลาง 1,010', '1,038', 0, 1, ''],
  ['1.3.1.2', 'IPD Unit Cost', 'บาท/AdjRW', 'ค่ากลาง 16,120', 10743, 1, 1, ''],
  ['1.3.1.3', 'LC ค่าแรงบุคลากร', '%', 'ค่ากลาง 49.09', 45.2, null, 0, ''],
  ['1.3.2', 'งบทดลองผ่านการตรวจ', 'คะแนน', 'ผ่าน', 300, 1, 1, ''],
  ['1.3.3', 'ผลผลิต (PRODUCTIVITY)', '', '', null, null, null, ''],
  ['1.3.3.1', 'อัตราครองเตียง', '%', '≥ 80%', 98.1, 1, 1, ''],
  ['1.3.3.2', 'SumAdjRW', '', 'ผ่านเกณฑ์', 3808, 1, 1, ''],
  ['2.1.1', 'Operating Margin', '%', '≥ ค่ากลาง 17.83', 13.87, 0, 1, ''],
  ['2.1.2', 'ROA', '%', '≥ ค่ากลาง 3.02', 4.2, 1, 1, ''],
  ['2.1.3', 'EBITDA', 'ล้านบาท', '≥ 0', 14.08, 1, 1, ''],
  ['2.2.1', 'NWC', 'ล้านบาท', '≥ 0', 7.53, 1, 1, ''],
  ['2.2.2', 'Cash Ratio', 'เท่า', '≥ 0.8', 0.26, 0, 1, ''],
  [undefined, '2.2.3 ทุนสำรองสุทธิ', 'ล้านบาท', '≥ 0', -2, 0, 0, ''],
  'x',
  ['', 'หมายเหตุ', '', '', null, null, null, ''],
  ['3.1', 'ตัวชี้วัดอื่น', '', '', 5, 1, 1, ''],
];

export function tpsSource() {
  return {
    fy: 2570, period: 'Q1/2570 (ต.ค.–ธ.ค. 69)', quarter: '1', warnings: ['ตัวอย่างคำเตือน'],
    summary: { totalScore: 9.5, totalMax: 15, grade: ' c ' },
    indicators: TPS_ROWS.map((r) => {
      if (!Array.isArray(r)) return r;
      const [code, name, unit, criteria, actual, score, maxScore, result] = r;
      const o = { name, unit, criteria, actual, score, maxScore, result };
      if (code !== undefined) o.code = code;
      return o;
    }),
  };
}

export function riskSource() {
  const row = (month, a, b, c, d, e, f, g, h) => ({ month, currentRatio: a, quickRatio: b, cashRatio: c, nwc: d, niDep: e, ebitda: f, netCash: g, riskScore: h });
  return {
    fy: 2570, period: 'ต.ค.–ธ.ค. 69',
    monthly: [
      row('ต.ค.69', 1.2, 0.95, 0.46, 19.28, 22.66, 20.92, -51.4, 3),
      row('พ.ย.69', '1.10', 0.85, 0.3, -2.5, 11.13, 12.25, -60.1, 4),
      row('ธ.ค.69', 1.06, 0.79, 0.26, 7.53, 13.49, 14.08, -62.83, '3'),
      row('ม.ค.70', 0, 0, 0, 0, 0, 0, 0, 0),
      row('ก.พ.70', null, null, null, null, null, null, null, null),
      'x',
    ],
    annual: [
      { year: 2568, currentRatio: 0.9, quickRatio: 0.6, cashRatio: 0.2, riskScore: 6 },
      { year: '2569', currentRatio: 1.2, quickRatio: 0.95, cashRatio: 0.46, riskScore: 3 },
      { year: 'abc', currentRatio: 1, quickRatio: 1, cashRatio: 1, riskScore: 1 },
    ],
  };
}

export function ucSource() {
  const r = (A, B, C, D, E, F, G, H, I, J, K) => ({ A, B, C, D, E, F, G, H, I, J, K });
  return {
    status: 'ok', ok: true, fy: 2570, period: 'Q1/2570', quarter: 1,
    data: [
      r('ร้อยเอ็ด', 11069, 'รพ.เสลภูมิ', 59551810.74, 57366, 1038.2, 1010.4, 42464368.44, 3952.77, 10743.4, 16120),
      r('ร้อยเอ็ด', '90001', 'รพ.ทดสอบเหนือ', 1000000, 924, 1082, 1010, 2000000, 146.34, 13667, 16120),
      r('ร้อยเอ็ด', '90002', 'รพ.ทดสอบใต้', 2000000, 1869, '1,070', 1010, 3000000, 186.37, 16097, 16120),
      r('ขอนแก่น', '90003', 'รพ.ทดสอบตะวันออก', 500000, 577, 867, 950, 1000000, 60.14, 16628, 17000),
      { A: 'มหาสารคาม', B: '90004', C: 'รพ.ทดสอบตะวันตก', F: '', J: null },
      { A: '', B: '', C: '' },
      'x',
    ],
  };
}
