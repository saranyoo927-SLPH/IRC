// 100% synthetic IP Dashboard payloads (fake names, HN 99..., CID starting with 9).
export const stats = {
  fiscalYears: [2570, 2569],
  months: ['ต.ค.69', 'พ.ย.69', 'ก.ย.68'],
  monthFY: { 'ต.ค.69': 2570, 'พ.ย.69': 2570, 'ก.ย.68': 2569 },
  overall: { patients: 5, due: 3, notDue: 2, insSent: 3, dueNotSent: 2, onTime: 2, late: 1, lateDaysDist: { '10': 1 } },
  overallByFY: {
    2570: { patients: 4, due: 3, notDue: 1, insSent: 2, dueNotSent: 2, onTime: 1, late: 1, lateDaysDist: { '10': 1 } },
    2569: { total: 1, due: 0, notDue: 1, insSent: 1, dueNotSent: 0, onTime: 1, late: 0, lateDaysDist: {} },
    2568: { patients: 0, due: 0, notDue: 0, insSent: 0, dueNotSent: 0, onTime: 0, late: 0 },
  },
  monthlyDetails: {
    'ต.ค.69': { patients: 2, due: 1, notDue: 1, insSent: 1, dueNotSent: 1, onTime: 1, late: 0, lateDaysDist: {} },
    'พ.ย.69': { patients: 2, due: 2, notDue: 0, insSent: 1, dueNotSent: 1, onTime: 0, late: 1, lateDaysDist: { '10': 1 } },
    'ก.ย.68': { total: 1, due: 0, notDue: 1, insSent: 1, dueNotSent: 0, onTime: 1, late: 0, lateDaysDist: {} },
  },
};

const row = (o) => ({ admitDate: '2026-10-01', dcDate: '2026-10-05', dueDate: '2026-11-04', status: '', isSent: false, isOverdue: false, lateDays: 0, extra: 'x', ...o });
export const patients = [
  row({ an: 'AN6600001', hn: '990001', name: 'นาย ทดสอบ หนึ่ง', cid: '9100000000011', isSent: true, month: 'ต.ค.69', fy: 2570 }),
  row({ an: 'AN6600002', hn: '990002', name: 'นาง ทดสอบ สอง', cid: '9100000000029', isOverdue: true, lateDays: 30, month: 'ต.ค.69', fy: 2570 }),
  row({ an: 'AN6600003', hn: '990003', name: 'นางสาว ทดสอบ สาม', cid: '9100000000037', status: 'ตรวจสอบเอกสาร', month: 'พ.ย.69', fy: 2570 }),
  row({ an: 'AN6600004', hn: '990004', name: 'นาย ทดสอบ สี่', cid: '9100000000045', isOverdue: true, lateDays: 50, month: 'พ.ย.69', fy: 2570 }),
  row({ an: 'AN6500005', hn: '990005', name: 'นาย ทดสอบ ห้า', cid: '9100000000053', isSent: true, month: 'ก.ย.68', fy: 2569 }),
];
export const secrets = patients.flatMap((p) => [p.an, p.hn, p.cid, p.name]);
