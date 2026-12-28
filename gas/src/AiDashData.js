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
    about: 'ยอดเรียกเก็บเทียบยอดชดเชยจากไฟล์ REP ของแต่ละกองทุน DMIS (cards; การ์ด OVERVIEW คือยอดรวม REP ของทุกกองทุน) พร้อมรายการค้างแก้และยอดที่ได้คืน และข้อมูลการรักษาธาลัสซีเมียจากระบบ TLM (tlm; ถ้ามี tlmMissing แปลว่าโหลดไม่ได้) ' +
      'ยอดภาพรวมที่แดชบอร์ดแสดงคือ REP + TLM: ถ้ามี overviewShown ให้ใช้ claim, pay, pct ของ overviewShown เป็นยอดภาพรวมของหน้า (ยอด REP ของ OVERVIEW รวมเงินรักษาธาลัสซีเมียจาก TLM แล้ว) ถ้าไม่มี overviewShown ยอดภาพรวมคือ OVERVIEW; deny, openCount, openAmount, recovered ของ OVERVIEW เป็นของ REP อย่างเดียว',
    units: 'ยอดเงินเป็นบาท; claim คือยอดเรียกเก็บ, pay คือยอดชดเชย, deny คือยอดไม่ชดเชย, pct คืออัตราชดเชยเป็นร้อยละ; repCount คือจำนวน REP, itemCount คือจำนวนรายการ; openCount และ openAmount คือรายการค้างแก้; recovered คือยอดที่ได้คืน',
  },
  'ar-ipd': {
    name: 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยใน (IPD)',
    about: 'ทะเบียนลูกหนี้ผู้ป่วยใน (IPD): ยอดเรียกเก็บ ประมาณการชดเชย รับชำระแล้ว และลูกหนี้คงเหลือ แยกตามกลุ่มสิทธิ ช่วงอายุหนี้ และสถานะการเคลม ปีงบนับจากเดือนตั้งหนี้ (ต.ค.–ก.ย.) ถ้าช่วงข้อมูลเป็น all คือสะสมทุกปีงบ',
    units: 'ยอดเงินเป็นบาท; db คือภาระหนี้ (เรียกเก็บ), cp คือประมาณการชดเชย, pd คือรับชำระแล้ว, ou คือลูกหนี้คงเหลือ; count คือจำนวนราย; pComp, pPaid, pOut คือร้อยละ',
  },
  'ar-opd': {
    name: 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยนอก (OPD)',
    about: 'ทะเบียนลูกหนี้ผู้ป่วยนอก (OPD) รวม 5 ทะเบียน (UC, จ่ายตรง, อปท./กทม./ขสมก., ประกันสังคม, อื่น ๆ): ยอดเรียกเก็บ ประมาณการชดเชย รับชำระแล้ว และลูกหนี้คงเหลือ แยกตามทะเบียน กลุ่มสิทธิ ช่วงอายุหนี้ และสถานะการเคลม ปีงบนับจากเดือนที่รับบริการ (ต.ค.–ก.ย.) ถ้าช่วงข้อมูลเป็น all คือสะสมทุกปีงบ',
    units: 'ยอดเงินเป็นบาท; db คือภาระหนี้ (เรียกเก็บ), cp คือประมาณการชดเชย, pd คือรับชำระแล้ว, ou คือลูกหนี้คงเหลือ; count คือจำนวนครั้งบริการ; pComp, pPaid, pOut คือร้อยละ',
  },
  chart: {
    name: 'ติดตามชาร์ต IP',
    about: 'การติดตามการส่งชาร์ตผู้ป่วยในที่จำหน่ายแล้วให้ประกัน: ส่งแล้ว รอส่ง ค้างส่งเกินกำหนด ส่งทันเวลาเทียบชาร์ตช้า และจำนวนวันที่เกินกำหนด ทั้งปีงบประมาณ (stat คือยอดรวมของช่วงที่เลือก, monthly คือยอดรายเดือน)',
    units: 'จำนวนเป็นราย (ชาร์ต); patients คือผู้ป่วยจำหน่าย, due คือถึงกำหนดส่ง, notDue คือยังไม่ถึงกำหนด, insSent คือส่งแล้ว, dueNotSent คือค้างส่ง (เกินกำหนดแต่ยังไม่ส่ง), onTime คือส่งทันเวลา, late คือส่งช้า; lateDaysDist คือจำนวนชาร์ตตามจำนวนวันที่เกินกำหนด (คีย์คือจำนวนวัน); lateDaysOther คือจำนวนชาร์ตที่จำนวนวันไม่ใช่จำนวนเต็ม (ไม่มีช่องนี้ถ้าไม่มี)',
  },
  inst: {
    name: 'อุปกรณ์/อวัยวะเทียม',
    about: 'การเบิกอุปกรณ์และอวัยวะเทียมจากระบบอุปกรณ์: จำนวนครั้งและยอดชดเชยผู้ป่วยนอก (OP) และผู้ป่วยใน (IP) แนวโน้มรายเดือน และรายการอุปกรณ์ 10 อันดับแรกตามยอดชดเชยและตามปริมาณการใช้ หน้านี้ไม่มีปีงบ แสดงข้อมูลล่าสุดจากระบบอุปกรณ์',
    units: 'ยอดชดเชยเป็นบาท; opCount/ipCount คือจำนวนครั้ง; monthly คืออนุกรมรายเดือน (labels, op, ip เป็นยอดชดเชย); topOpComp/topIpComp คืออุปกรณ์เรียงตามยอดชดเชย (บาท); topOpUsage/topIpUsage คืออุปกรณ์เรียงตามจำนวนที่ใช้ (ชิ้น)',
  },
  pp: {
    name: 'PP Claim — แดชบอร์ดเงินชดเชยบริการส่งเสริมสุขภาพและป้องกันโรค',
    about: 'การเบิกชดเชยบริการ PP Fee Schedule: มูลค่าตามสิทธิ (expected) เทียบกับ PP(AI) ที่ได้รับจริง (paid) แยกตามกองทุนและตามบริการ รายเดือนในปีงบประมาณ และ Revenue at Risk, อัตราจับคู่ (matchRate), งานวิกฤต (critical) ใน cards ใช้ตามเดือนที่เลือก ถ้าไม่ระบุเดือนคือทั้งปีงบ',
    units: 'ยอดเงินเป็นบาท; expected คือมูลค่าตามสิทธิ, paid คือ PP(AI) ที่ได้รับ, outstanding คือยอดค้างรับ, recovery คือร้อยละที่ได้รับ; paidIneligible คือ PP(AI) ที่ได้รับของรายการที่ไม่อยู่ในเกณฑ์ (ไม่นับรวมใน paid เพราะไม่มีมูลค่าตามสิทธิ); count คือจำนวนรายการ, people คือจำนวนคน; rate คืออัตราจับคู่เป็นร้อยละ; alertLevel คือระดับ Executive Alert ของกองทุน (critical, high, watch, normal; ว่างคือไม่มี); price คือราคา PPFS ต่อรายการ (null คือไม่มีราคาเดียว); months[].month คือเดือน (ชื่อเดือนย่อและปี พ.ศ.)',
  },
};

const IRIS_FY_ = {
  bill: function (svc, v) { return billParseFy_(svc, v); },
  dmis: function (svc, v) { return dmisParseFy_(v); },
  'ar-ipd': function (svc, v) { return v === 'all' || v === '' ? 'all' : tlmParseFy_(v); },
  'ar-opd': function (svc, v) { return v === 'all' || v === '' ? 'all' : tlmParseFy_(v); },
  chart: function (svc, v) { return tlmParseFy_(v); },
  inst: function (svc, v) { return 'all'; },
  pp: function (svc, v) { return ppSetFy_(v); },
};

// aggregates of the Claim Center: the sections of billAiData_ plus the fund pivot as names and amounts only
function irisDataBill_(svc, ctx, fy) {
  const loaded = billLoad_(svc, fy);
  const d = loaded.data || {};
  const data = billAiData_(d);
  // opFixed rows carry a free-text note typed into the sheet: IRIS gets month, item and amount only (billReport keeps its own prompt)
  if (data.opFixed && typeof data.opFixed === 'object') {
    const op = {};
    Object.keys(data.opFixed).forEach(function (k) { if (k !== 'items') op[k] = data.opFixed[k]; });
    op.items = (Array.isArray(data.opFixed.items) ? data.opFixed.items : []).map(function (r) {
      return { month: r && r.month, item: r && r.item, amount: r && r.amount };
    });
    data.opFixed = op;
  }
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

// The dashboard's OVERVIEW card adds the TLM treatment money to the REP totals (overviewCardOf in web/js/views/dmis-funds.js),
// only when TLM has records that year; tests/gas/ai-dash-dmis.test.js holds the two to the same answers.
function irisDmisOverviewShown_(cards, tlm) {
  if (!tlm || !(tlm.totalRecords > 0)) return null;
  let o = null;
  cards.forEach(function (c) { if (c.code === 'OVERVIEW') o = c; });
  if (!o) return null;
  const round2 = function (n) { return Math.round(n * 100) / 100; };
  const rep = o.hasData === true;
  const claim = round2((rep ? Number(o.claim) || 0 : 0) + (Number(tlm.totalClaim) || 0));
  const pay = round2((rep ? Number(o.pay) || 0 : 0) + (Number(tlm.totalPaid) || 0));
  return { claim: claim, pay: pay, pct: claim ? (pay / claim) * 100 : null };
}

// aggregates of the DMIS fund overview: per-fund totals plus the numeric TLM totals; no REP rows, cases or people
function irisDataDmis_(svc, ctx, fy) {
  const keep = ['code', 'name', 'hasData', 'repCount', 'itemCount', 'claim', 'pay', 'deny', 'pct', 'openCount', 'openAmount', 'recovered'];
  const c = Object.assign({}, ctx);
  const funds = dmisFunds_({ fy: fy }, c, svc); // a cached answer sets c.cachedAt; a fresh one is as of now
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
  const shown = irisDmisOverviewShown_(cards, tlm);
  if (shown) data.overviewShown = shown;
  return { usable: cards.some(function (x) { return x.hasData === true; }) || shown !== null, data: data, asOf: c.cachedAt || svc.clock.nowIso() };
}

// aggregates of the IP chart tracking: counts of one stat (the selected month, else the fiscal year) and the month stats.
// Counts only: no patient rows. A histogram key that is not a whole number of days never goes in as text (it is the
// upstream's free text), but its count does, summed in lateDaysOther, so the counts still add up to the page's.
function irisChartStat_(s) {
  const o = {};
  ['patients', 'due', 'notDue', 'insSent', 'dueNotSent', 'onTime', 'late'].forEach(function (k) { o[k] = Number(s[k]) || 0; });
  o.lateDaysDist = {};
  let other = 0;
  Object.keys(s.lateDaysDist || {}).forEach(function (k) {
    const n = Number(s.lateDaysDist[k]) || 0;
    if (/^\d{1,4}$/.test(k)) o.lateDaysDist[k] = n; else other += n;
  });
  if (other) o.lateDaysOther = other;
  return o;
}

function irisDataChart_(svc, ctx, fy, month) {
  const c = Object.assign({}, ctx);
  const s = chartSummary_({ fy: fy }, c, svc); // sets c.cachedAt, the time the hub fetched the stats
  if (month && s.months.indexOf(month) === -1) throw apiError_('INVALID_INPUT');
  const months = month ? [month] : s.months.slice();
  const monthly = {};
  months.forEach(function (m) {
    if (Object.prototype.hasOwnProperty.call(s.monthly, m)) monthly[m] = irisChartStat_(s.monthly[m]);
  });
  const src = month ? (Object.prototype.hasOwnProperty.call(s.monthly, month) ? s.monthly[month] : null) : s.overall;
  const stat = src ? irisChartStat_(src) : null;
  return { usable: !!stat && stat.patients > 0, data: { stat: stat, months: months, monthly: monthly }, asOf: c.cachedAt || null };
}

// aggregates of the equipment dashboard: the reduced summary only (item names and numbers); no fiscal year, no month
function irisDataInst_(svc, ctx, fy, month) {
  const loaded = instDashLoad_(svc);
  const s = loaded.summary;
  if (!s) return { usable: false, data: {}, asOf: loaded.fetchedAt || null };
  const data = {};
  ['opCount', 'opComp', 'ipCount', 'ipComp', 'monthly', 'topOpComp', 'topIpComp', 'topOpUsage', 'topIpUsage'].forEach(function (k) { data[k] = s[k]; });
  return { usable: true, data: data, asOf: loaded.fetchedAt || null };
}

// aggregates of the PP Claim dashboard for the fiscal year or one month: totals, fund totals and the ten services with the
// highest expected value. The sync trigger, the run log, alert reasons and every per-person field stay out.
function irisDataPp_(svc, ctx, fy, month) {
  return irisPpShape_(ppDashboard_({ fy: fy, month: month || '' }, Object.assign({}, ctx), svc));
}

// The cut of one pp.dashboard answer (pure, so tests can hand it any shape).
function irisPpShape_(d) {
  if (!d || d.empty) return { usable: false, data: {}, asOf: null };
  const num = function (v) { return Number(v) || 0; };
  const funds = (Array.isArray(d.funds) ? d.funds : []).map(function (f) {
    return {
      fund: f.fund, count: f.count, people: f.people, expected: f.expected, paid: f.paid, outstanding: f.outstanding,
      recovery: f.recovery, alertLevel: f.alert && typeof f.alert.level === 'string' ? f.alert.level : '',
    };
  });
  const services = (Array.isArray(d.services) ? d.services : []).slice().sort(function (a, b) { return num(b.expected) - num(a.expected); })
    .slice(0, 10).map(function (s) {
      return {
        service: s.service, price: s.price === undefined ? null : s.price, count: s.count, rate: s.rate, expected: s.expected, paid: s.paid,
        paidIneligible: num(s.paidIneligible),
      };
    });
  // cards and month rows carry numbers only: a text field added to them later never rides along to the model
  const nums = function (o) {
    const out = {};
    Object.keys(o || {}).forEach(function (k) { if (typeof o[k] === 'number' && isFinite(o[k])) out[k] = o[k]; });
    return out;
  };
  // months say their month in Thai ('พ.ย. 2568'), as the prompt's period does, not as CE 'yyyy-mm' keys
  const months = (Array.isArray(d.months) ? d.months : []).map(function (m) {
    const o = { month: irisMonthText_(m && m.month) };
    const n = nums(m);
    Object.keys(n).forEach(function (k) { o[k] = n[k]; });
    return o;
  });
  const data = { cards: nums(d.cards), months: months, funds: funds, services: services };
  return { usable: funds.length > 0 || services.length > 0, data: data, asOf: d.syncedAt || null };
}

const IRIS_DATA_ = {
  bill: irisDataBill_,
  dmis: irisDataDmis_,
  'ar-ipd': irisDataAr_,
  'ar-opd': irisDataArOpd_,
  chart: irisDataChart_,
  inst: irisDataInst_,
  pp: irisDataPp_,
};

// Ports of the AR dashboard's helpers (web/js/views/ar-dashboard.js); tests/gas/ai-dash-ar.test.js holds both to the same answers.
const IRIS_AR_AGE_ORDER = ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี'];

function irisArMonthNorm_(s) {
  const m = /^\s*(\d{1,2})\/(\d{4})\s*$/.exec(String(s === null || s === undefined ? '' : s));
  if (!m) return s;
  const mo = Number(m[1]);
  const y = Number(m[2]);
  if (mo < 1 || mo > 12) return s;
  if (y <= 1900) return 'ไม่ระบุ';
  return (mo < 10 ? '0' : '') + mo + '/' + (y < 2400 ? y + 543 : y);
}

function irisArFyOf_(md) {
  const m = /^(\d{1,2})\/(\d{4})$/.exec(String(md === null || md === undefined ? '' : md));
  if (!m) return null;
  const mo = Number(m[1]);
  if (mo < 1 || mo > 12) return null;
  return Number(m[2]) + (mo >= 10 ? 1 : 0);
}

function irisArNum_(v) { return Number(v) || 0; }

// Cases a row stands for: 1, or `n` for a summed OPD row.
function irisArCount_(r) { return r.n === undefined ? 1 : irisArNum_(r.n); }

function irisArPct1_(a, b) { return b > 0 ? Number(((a / b) * 100).toFixed(1)) : null; }

function irisArTotals_(rows) {
  const t = { db: 0, cp: 0, pd: 0, ou: 0, count: 0 };
  (rows || []).forEach(function (r) {
    t.db += irisArNum_(r.db); t.cp += irisArNum_(r.cp); t.pd += irisArNum_(r.pd); t.ou += irisArNum_(r.ou); t.count += irisArCount_(r);
  });
  return { db: t.db, cp: t.cp, pd: t.pd, ou: t.ou, count: t.count, pComp: irisArPct1_(t.cp, t.db), pPaid: irisArPct1_(t.pd, t.cp), pOut: irisArPct1_(t.ou, t.db) };
}

function irisArAgg_(rows, key, limit) {
  const order = [];
  const map = {};
  (rows || []).forEach(function (r) {
    const k = r[key];
    const mk = typeof k + ':' + String(k);
    if (!Object.prototype.hasOwnProperty.call(map, mk)) { map[mk] = { name: k, db: 0, cp: 0, pd: 0, ou: 0, count: 0 }; order.push(mk); }
    const m = map[mk];
    m.db += irisArNum_(r.db); m.cp += irisArNum_(r.cp); m.pd += irisArNum_(r.pd); m.ou += irisArNum_(r.ou); m.count += irisArCount_(r);
  });
  const arr = order.map(function (mk) { return map[mk]; }).sort(function (a, b) { return b.ou - a.ou; });
  return limit > 0 ? arr.slice(0, limit) : arr;
}

function irisArMonthRank_(s) {
  const parts = String(s === null || s === undefined ? '' : s).split('/');
  if (parts.length !== 2) return 0;
  const m = parseInt(parts[0], 10);
  const y = parseInt(parts[1], 10);
  return isNaN(m) || isNaN(y) ? 0 : y * 100 + m;
}

function irisArAgeRank_(v) {
  const i = IRIS_AR_AGE_ORDER.indexOf(String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim());
  return i >= 0 ? i : IRIS_AR_AGE_ORDER.length;
}

// aggregates of the IPD receivables register by fiscal year of the month the debt was set up ('all' = every row)
function irisDataAr_(svc, ctx, fy) {
  return irisArData_(arData_({}, Object.assign({}, ctx), svc), fy);
}

// the same of the five OPD registers together, plus one line per register
function irisDataArOpd_(svc, ctx, fy) {
  let rows = [];
  arOpdRegs_().forEach(function (reg) {
    const got = arOpdData_({ reg: reg }, Object.assign({}, ctx), svc).rows;
    rows = rows.concat(got.map(function (r) { return Object.assign({ reg: AR_REGISTERS[reg].label }, r); }));
  });
  return irisArData_({ asOf: arAsOfText_(svc.clock.today()), rows: rows }, fy, true);
}

function irisArData_(src, fy, byRegister) {
  const prepared = (src && Array.isArray(src.rows) ? src.rows : []).map(function (r) {
    const md = irisArMonthNorm_(r.md);
    const o = {};
    Object.keys(r).forEach(function (k) { o[k] = r[k]; });
    o.md = md;
    o.fy = irisArFyOf_(md);
    return o;
  });
  const rows = fy === 'all' ? prepared : prepared.filter(function (r) { return r.fy === fy; });
  const data = {
    totals: irisArTotals_(rows),
    byGroup: irisArAgg_(rows, 'fn', 10),
    // ages outside IRIS_AR_AGE_ORDER go last, in Thai order among themselves (the page's ageCompare)
    byAge: irisArAgg_(rows, 'ag', 0).sort(function (a, b) {
      return irisArAgeRank_(a.name) - irisArAgeRank_(b.name) || String(a.name).localeCompare(String(b.name), 'th');
    }),
    byClaim: irisArAgg_(rows, 'cl', 10),
    byMonth: irisArAgg_(rows, 'md', 0).sort(function (a, b) { return irisArMonthRank_(a.name) - irisArMonthRank_(b.name); }),
  };
  if (byRegister) data.byRegister = irisArAgg_(rows, 'reg', 0);
  return { usable: rows.length > 0, data: data, asOf: src && src.asOf !== undefined ? src.asOf : null };
}
