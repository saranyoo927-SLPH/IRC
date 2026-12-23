// Per-page data for IRIS (aiDash). Every entry is the one place a page is registered: what it is called, how its
// year is parsed and how its figures are cut down to aggregates. Names, HN, AN, CID, phones and rows never go in.

const IRIS_PAGE_INFO_ = {
  bill: {
    name: 'Claim Center — รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์',
    about: 'ยอดชดเชยค่าบริการทางการแพทย์ที่ได้รับตามกองทุน (SMT, OP, IP, ANC, Telemedicine, ไต, HC-Drug, OFC, LGO และอื่น ๆ) รายเดือนตั้งแต่ ต.ค. ถึงเดือนล่าสุดที่มีข้อมูล',
    units: 'ยอดเงินเป็นบาท; จำนวนเป็นราย/รายการ; totalNet คือยอดสุทธิหลังหัก',
  },
};

const IRIS_FY_ = {
  bill: function (svc, v) { return billParseFy_(svc, v); },
};

// aggregates of the Claim Center: the sections of billAiData_ plus the fund pivot as names and amounts only
function irisDataBill_(svc, ctx, fy) {
  const loaded = billLoad_(svc, fy);
  const d = loaded.data || {};
  const data = billAiData_(d);
  const funds = d.pivot && Array.isArray(d.pivot.funds) ? d.pivot.funds : [];
  data.pivot = {
    totalAmount: d.pivot ? d.pivot.totalAmount : null,
    funds: funds.map(function (f) { return { name: f.name, amount: f.amount }; }),
  };
  const months = d.smt && Array.isArray(d.smt.byMonth) ? d.smt.byMonth.length : 0;
  const sameFy = typeof loaded.fyReturned !== 'number' || loaded.fyReturned === fy;
  const stamp = typeof d.timestamp === 'string' && d.timestamp !== '' ? d.timestamp : loaded.fetchedAt;
  return { usable: months > 0 && sameFy, data: data, asOf: stamp || null };
}

const IRIS_DATA_ = {
  bill: irisDataBill_,
};
