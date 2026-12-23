// Per-page data for IRIS (aiDash). Every entry is the one place a page is registered: what it is called, how its
// year is parsed and how its figures are cut down to aggregates. Names, HN, AN, CID, phones and rows never go in.

const IRIS_PAGE_INFO_ = {
  bill: {
    name: 'Claim Center — รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์',
    about: 'ยอดชดเชยค่าบริการทางการแพทย์ที่ได้รับตามกองทุน (SMT, OP, IP, ANC, Telemedicine, ไต, HC-Drug, OFC, LGO และอื่น ๆ) รายเดือนตั้งแต่ ต.ค. ถึงเดือนล่าสุดที่มีข้อมูล',
    units: 'ยอดเงินเป็นบาท; จำนวนเป็นราย/รายการ; totalNet คือยอดสุทธิหลังหัก',
  },
  dmis: {
    name: 'Seamless For DMIS — ภาพรวมกองทุน DMIS',
    about: 'ยอดเรียกเก็บเทียบยอดชดเชยจากไฟล์ REP ของแต่ละกองทุน DMIS (cards; OVERVIEW คือยอดรวมทุกกองทุน) พร้อมรายการค้างแก้และยอดที่ได้คืน และข้อมูลการรักษาธาลัสซีเมียจากระบบ TLM (tlm; ถ้ามี tlmMissing แปลว่าโหลดไม่ได้)',
    units: 'ยอดเงินเป็นบาท; claim คือยอดเรียกเก็บ, pay คือยอดชดเชย, deny คือยอดไม่ชดเชย, pct คืออัตราชดเชยเป็นร้อยละ; repCount คือจำนวน REP, itemCount คือจำนวนรายการ; openCount และ openAmount คือรายการค้างแก้; recovered คือยอดที่ได้คืน',
  },
};

const IRIS_FY_ = {
  bill: function (svc, v) { return billParseFy_(svc, v); },
  dmis: function (svc, v) { return dmisParseFy_(v); },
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

// aggregates of the DMIS fund overview: per-fund totals plus the numeric TLM totals; no REP rows, cases or people
function irisDataDmis_(svc, ctx, fy) {
  const keep = ['code', 'name', 'hasData', 'repCount', 'itemCount', 'claim', 'pay', 'deny', 'pct', 'openCount', 'openAmount', 'recovered'];
  const funds = dmisFunds_({ fy: fy }, Object.assign({}, ctx), svc);
  const cards = (funds && Array.isArray(funds.cards) ? funds.cards : []).map(function (c) {
    const o = {};
    keep.forEach(function (k) { o[k] = c[k]; });
    return o;
  });
  let tlm = null;
  try {
    const stats = tlmSummary_({ fy: fy }, Object.assign({}, ctx), svc).stats || {};
    tlm = {};
    Object.keys(stats).forEach(function (k) {
      if (typeof stats[k] === 'number' && isFinite(stats[k])) tlm[k] = stats[k];
    });
  } catch (e) { tlm = null; }
  const data = { cards: cards, tlm: tlm };
  if (tlm === null) data.tlmMissing = true;
  return { usable: cards.some(function (c) { return c.hasData === true; }), data: data, asOf: null };
}

const IRIS_DATA_ = {
  bill: irisDataBill_,
  dmis: irisDataDmis_,
};
