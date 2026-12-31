// Synthetic NHSO billing reply (all 17 data keys plus keys the hub must drop). Nothing here is real.
const month = (m, extra) => ({ month: m, ...extra });
const MONTHS = ['ต.ค. 69', 'พ.ย. 69', 'ธ.ค. 69'];

export const billBody = {
  success: true,
  fiscalYear: 2570,
  timestamp: '2026-12-15T09:00:00.000Z',
  patients: [{ hn: '990001', name: 'ผู้ป่วยทดสอบ' }],
  debug: { sheetId: 'SHEET_SECRET_ID', trace: 'x' },
  pivot: { funds: [{ name: 'กองทุนผู้ป่วยนอก', amount: 1000, count: 10, extra: 'drop' }, { name: 'กองทุนผู้ป่วยใน', amount: 3000, count: 20 }], totalAmount: 4000, hn: '990001' },
  pivotMap: { mappings: [{ shortCode: 'OP', mainFund: 'กองทุนผู้ป่วยนอก', subFund: 'OP ทั่วไป', hn: '990001' }] },
  smt: {
    summary: { totalAmount: 4000, totalNet: 3000, totalDeferred: 200, totalDeducted: 100, totalRecords: 30, heldPending: 50, heldPendingCount: 2, heldReleased: 70, hn: '990001' },
    byFund: [
      { code: 'OP', name: 'ผู้ป่วยนอก', count: 10, amount: 1000, net: 800, totalAmt: 1000, totalNet: 800, records: 10, remain: 700, hn: '990001' },
      { code: 'IP', name: 'ผู้ป่วยใน', count: 20, amount: 3000, net: 2200, totalAmt: 3000, totalNet: 2200, records: 20, remain: 2000 },
    ],
    byMonth: [
      { month: 'ต.ค. 69', amount: 1000, deferred: 100, deducted: 50, remain: 850, net: 900, byFund: { OP: 300, IP: 550, 'bad key!': 9 }, hn: '990001' },
      { month: 'พ.ย. 69', amount: 3000, deferred: 100, deducted: 50, remain: 2150, net: 2100, byFund: { OP: 400, IP: 1750 } },
    ],
    quality: { duplicateRows: [{ hn: '990001', row: 5 }, { hn: '990002', row: 6 }], duplicateNet: 123.45, codeFixedItems: [{ hn: '990003' }, { hn: '990004' }, { hn: '990005' }] },
    monthly: [{ hn: '990001' }],
  },
  op: {
    summary: { totalCases: 100, totalPassed: 90, totalNotPassed: 10, totalOpae: 1, totalEr: 2, totalUcep: 3, totalAmbul: 4, totalWalkin: 5, totalTtm: 6, totalPc: 7, totalPros: 8, totalTlm: 9 },
    months: MONTHS.map((m, i) => month(m, { totalCases: 10 + i, passed: 9, notPassed: 1, opaeComp: 1, erComp: 2, ucepTotal: 3, ucepOpComp: 1, ucepIpComp: 2, ambulComp: 4, walkinTotal: 5, ttmComp: 6, pcTotal: 7, prosTotal: 8, thalassemia: 9, rh: 1, hn: '990001' })),
  },
  opFixed: { totalIn: 500, totalOut: 100, net: 400, items: [{ month: 'ต.ค. 69', item: 'เหมาจ่ายทดสอบ', amount: -100, note: 'หมายเหตุ', hn: '990001' }] },
  ppFixed: null,
  ip: {
    summary: { totalCases: 50, totalPassed: 45, totalNotPassed: 5, totalAdjRW: 60.5, totalCompBefore: 1000, totalLaborCut: 100, totalCompAfter: 900 },
    months: MONTHS.map((m, i) => month(m, { totalCases: 5 + i, passed: 4, notPassed: 1, pctNotPassed: 20, sumAdjRW: 7.5, compBeforeCut: 100, laborCut: 10, compAfterCut: 90, baseRate: 8350 })),
  },
  ipSum: { laborCut68: 10, laborCutCum: 20, laborCutRemain: 30 },
  anc: {
    summary: { totalFamily: 1, totalPrt: 2, totalIron: 3, totalDental: 4, totalScan: 5, totalAnc: 6, totalLab: 7, totalLabPre: 8, totalPostnatal: 9, totalAll: 45 },
    months: MONTHS.map((m) => month(m, { familyComp: 1, prtComp: 2, ironComp: 3, dentalComp: 4, scanComp: 5, ancComp: 6, labComp: 7, postnatalComp: 9, totalAll: 37, familyCnt: 1, prtCnt: 2, ironCnt: 3, dentalCnt: 4, scanCnt: 5, ancCnt: 6, labCnt: 7, labPreCnt: 8, postnatalCnt: 9 })),
  },
  ofc: { summary: { totalOpCnt: 1, totalOpComp: 2, totalIpCnt: 3, totalIpComp: 4, totalAll: 6 }, months: [month('ต.ค. 69', { opCnt: 1, opComp: 2, ipCnt: 3, ipComp: 4, total: 6 })] },
  lgo: { summary: { totalOpCnt: 1, totalOpComp: 2, totalIpCnt: 3, totalIpComp: 4, totalAll: 6 }, months: [month('ต.ค. 69', { opCnt: 1, opComp: 2, ipCnt: 3, ipComp: 4, total: 6 }), month('รวม', { total: 6 })] },
  telemed: { summary: { totalCount: 5, totalComp: 50 }, months: [month('ต.ค. 69', { count: 5, comp: 50 })] },
  kidney: { summary: { totalComp: 300, totalCount: 3 }, months: [], items: [{ code: 'K1', name: 'ล้างไตทดสอบ', count: 3, comp: 300 }] },
  rh: { summary: { totalComp: 70 }, months: [month('ต.ค. 69', { comp: 70 })], source: 'SMT' },
  hcDrug: { summary: { totalAll: 90, totalStrokeCnt: 1, totalStrokeComp: 40, totalStemiCnt: 2, totalStemiComp: 50 }, months: [month('ต.ค. 69', { strokeCnt: 1, strokeComp: 40, stemiCnt: 2, stemiComp: 50, total: 90 })] },
  otherFunds: { summary: { totalSso: 1, totalPrb: 2, totalBkk: 3, totalBmta: 4, totalTeacher: 5, totalSrt: 6, totalAll: 21 }, months: [month('ต.ค. 69', { sso: 1, prb: 2, bkk: 3, bmta: 4, teacher: 5, srt: 6, total: 21 })] },
  ktpClaim: { summary: { totalComp: 100, totalCount: 4, totalItems: 1 }, items: [{ code: 'KTP1', name: 'รายการ KTP ทดสอบ', count: 4, comp: 100 }] },
  mophClaim: { summary: { totalComp: 200, totalCount: 8, totalItems: 1 }, items: [{ code: 'MORPROM_DM', name: 'รายการ MOPH ทดสอบ', count: 8, comp: 200 }] },
};
