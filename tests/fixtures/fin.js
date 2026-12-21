// Synthetic finance-sheet fixtures (gviz-style table). Nothing here is real. Fresh objects on each call.
export const FIN_MONTHS = ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69', 'ม.ค.70', 'ก.พ.70', 'มี.ค.70', 'เม.ย.70', 'พ.ค.70', 'มิ.ย.70', 'ก.ค.70', 'ส.ค.70', 'ก.ย.70'];

// [name, planYear, planMonthly (all months), results (first 3 months)] in baht; null = empty cell.
const SPEC = [
  ['แผนเงินบำรุง', null, null, null],
  ['รายรับ', null, null, null],
  ['รายรับค่ารักษาพยาบาล UC สำหรับโครงการสุขภาพถ้วนหน้า', 120e6, 10e6, [12e6, 9e6, 11e6]],
  ['รายรับค่ารักษาเบิกจ่ายตรงกรมบัญชีกลาง', 36e6, 3e6, [3e6, 2.5e6, 3.5e6]],
  ['รายรับประกันสังคม', 12e6, 1e6, [1e6, 1e6, 1e6]],
  ['รายรับเงินบริจาค', 1.2e6, 0.1e6, [0.2e6, 0, 0.1e6]],
  ['ดอกเบี้ยเงินฝาก', 0.6e6, 0.05e6, [0, 0, 0.15e6]],
  ['ค่าธรรมเนียมจอดรถ', 3.6e6, 0.3e6, [0.3e6, 0.3e6, 0.3e6]],
  ['รวมรายรับ', 173.4e6, 14.45e6, [16.5e6, 12.8e6, 16.05e6]],
  ['รายจ่าย', null, null, null],
  ['ค่าจ้างลูกจ้างชั่วคราว', 24e6, 2e6, [2e6, 2e6, 2.2e6]],
  ['ค่าตอบแทนเวรผลัด', 18e6, 1.5e6, [1.5e6, 1.5e6, 1.5e6]],
  ['ค่ายา', 48e6, 4e6, [5e6, 3e6, 6e6]],
  ['ค่าวัสดุการแพทย์', 12e6, 1e6, [1e6, 1e6, 1e6]],
  ['ค่าสาธารณูปโภค', 6e6, 0.5e6, [0.5e6, 0.5e6, 0.5e6]],
  ['ค่าครุภัณฑ์', 6e6, 0.5e6, [0, 5e6, 0]],
  ['ค่าใช้จ่ายอื่น', 2.4e6, 0.2e6, [0.2e6, 0.2e6, 0.2e6]],
  ['รวมรายจ่าย', 116.4e6, 9.7e6, [10.2e6, 13.2e6, 11.4e6]],
  ['รายรับสูง(ต่ำ)กว่ารายจ่าย', null, null, [6.3e6, -0.4e6, 4.65e6]],
  ['เงินฝากธนาคารประเภทออมทรัพย์', null, null, [20e6, 19.6e6, 24.25e6]],
  ['เงินฝากคลัง', null, null, [5e6, 5e6, 5e6]],
  ['รวมเงินคงเหลือทั้งสิ้น', null, null, [25e6, 24.6e6, 29.25e6]],
  ['หักภาระผูกพัน', 30e6, null, null],
];

export function finTableRows() {
  return SPEC.map(([name, planYear, planM, res]) => {
    const c = Array.from({ length: 50 }, () => ({ v: null }));
    c[2] = { v: name };
    if (planYear !== null) c[3] = { v: planYear };
    for (let m = 0; m < 12; m++) {
      if (planM !== null) c[4 + 4 * m] = { v: planM };
      const v = res && m < res.length ? res[m] : (res ? 0 : null);
      if (v !== null) c[5 + 4 * m] = { v };
    }
    return { c };
  });
}

export function finSource() {
  return { table: { rows: finTableRows() }, monthLabels: FIN_MONTHS.slice(), monthsFilled: 3, fy: 2570, period: 'ต.ค. 69 – ธ.ค. 69' };
}

export function pfSource() {
  return {
    status: 'ok', fy: 2570, period: 'ต.ค. 69 – ธ.ค. 69', monthCount: 3,
    monthLabels: ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69'], lastMonthLabel: 'ธ.ค.69',
    revenue: { planYear: 180e6, planMonth: 45e6, actual: 46.8e6, planYearM: 180, planMonthM: 45, actualM: 46.8 },
    expense: { planYear: 170e6, planMonth: 42.5e6, actual: 41e6 },
    netIncome: { actualM: 5.8 }, ebitda: { actualM: 7.1 }, niMargin: 12.39,
    assessment: { label: 'ผ่าน 2/3' },
    revItems: [
      { name: 'รายได้ค่ารักษา UC', planYear: 120e6, planMonth: 30e6, actual: 31.5e6, pct: 5 },
      { name: 'รายได้อื่น', planYear: 0, planMonth: 0, actual: 0.3e6 },
    ],
    expItems: [{ name: 'ค่าตอบแทน', planYear: 60e6, planMonth: 15e6, actual: 14e6 }],
    trend: { revPlan: [15, 30, 45], revAct: [16, 31, 46.8], expPlan: [14, 28.3, 42.5], expAct: [13.5, 27, 41], ni: [2.5, 4, 5.8] },
    pctDiff: { rev: [6.67, 3.33, 4], exp: [-3.57, -4.59, -3.53] },
    secretRows: [{ hn: '1' }],
  };
}
