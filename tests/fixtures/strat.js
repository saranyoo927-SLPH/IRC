// Synthetic STRAT fixtures (KPI + budget blocks of the KPI70 endpoint). Nothing here is real. Fresh objects on each call.
const MONTHS = ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69', 'ม.ค.70', 'ก.พ.70', 'มี.ค.70', 'เม.ย.70', 'พ.ค.70', 'มิ.ย.70', 'ก.ค.70', 'ส.ค.70', 'ก.ย.70'];

export function kpiBody() {
  return {
    success: true,
    fiscalYear: 2570,
    kpi: {
      months: MONTHS.slice(),
      lastYearLabel: '2569',
      warnings: ['ตัวชี้วัด K05 ยังไม่มีเป้าหมาย', 'ตัวชี้วัด K06 ยังไม่มีเป้าหมาย', 'ชีตบางแถวว่าง'],
      items: [
        { id: 'K01', strategy: 1, name: 'ตัวชี้วัดทดสอบ คัดกรอง', target: 90, targetOp: '>=', targetText: '≥ 90', unit: '%', lastYear: 88, owner: 'กลุ่มงานทดสอบ 1', weight: 10 },
        { id: 'K02', strategy: '2', name: 'ตัวชี้วัดทดสอบ รอคอย', target: '60', targetOp: '', targetText: '≤ 60', unit: 'นาที', lowerIsBetter: true, lastYear: 55, owner: 'กลุ่มงานทดสอบ 2' },
        { id: 'K03', strategy: 3, name: 'ตัวชี้วัดทดสอบ ลาออก', target: 5, targetOp: '<', targetText: '< 5', unit: '%', lastYear: null, owner: '' },
        { id: 'K04', strategy: 4, name: 'ตัวชี้วัดทดสอบ ตรวจสอบ', target: 3, targetOp: '>', targetText: '> 3', unit: 'คะแนน', lastYear: 2 },
        { id: 'K05', strategy: 5, name: 'ตัวชี้วัดทดสอบ กำไร', target: null, targetText: '', unit: 'ล้านบาท', lastYear: 10 },
        { id: 'K06', strategy: 5, name: 'ตัวชี้วัดทดสอบ ต้นทุน', target: '', targetText: '', unit: 'บาท' },
        { id: 'K07', strategy: 2, name: 'ตัวชี้วัดทดสอบ พึงพอใจลดลง', target: 85, targetOp: ' <= ', targetText: '≤ 85', unit: '%' },
        { id: 'K08', strategy: 9, name: 'ยุทธศาสตร์ผิด' },
        { id: '', strategy: 1, name: 'ไม่มีรหัส' },
        { id: 'K01', strategy: 1, name: 'ซ้ำ' },
        'x'
      ],
      kpiMonthly: {
        K01: [80, 92],
        K02: [70, 50, 45, null],
        K04: [3],
        K05: [5],
        K06: [100],
        K07: ['84.5']
      }
    },
    budget: {
      fiscalYear: 2570,
      totalBudget: 999999,
      warnings: ['ตัวอย่างคำเตือน'],
      projects: [
        { name: 'โครงการทดสอบ ก', strategy: '1 PP&P Excellence', responsible: 'ผู้รับผิดชอบ ทดสอบ 1', budget: 100000, projectType: 'ในแผน', planType: 'เงินบำรุง', status: 'ดำเนินโครงการ', approved: 100000, spent: '40,000', remain: 60000, monthly: [10000, 30000] },
        { name: 'โครงการทดสอบ ข', strategy: '2 Service Excellence', responsible: 'ผู้รับผิดชอบ ทดสอบ 2', budget: 50000, projectType: 'นอกแผน', planType: 'งบ สปสช.', status: 'ปิดโครงการ', approved: 50000, spent: 50000, monthly: [0, 0, 50000] },
        { name: 'โครงการทดสอบ ค', strategy: '', responsible: '', budget: 20000, projectType: '', planType: '', status: '', spent: null, monthly: null },
        { name: '' },
        'x'
      ]
    }
  };
}
export const kpiSource = () => kpiBody().kpi;
export const budgetSource = () => kpiBody().budget;
