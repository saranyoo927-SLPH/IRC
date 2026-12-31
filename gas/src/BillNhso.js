// Claim Center figures an admin pulled from the NHSO sites (smt.nhso.go.th and mishos.nhso.go.th). Pure functions: they check
// what the browser sent and turn it into the sections of billClean_. The hub cannot reach those sites itself, so it checks
// shape and sums, never the origin. Errors name a row or a figure, never a value from the request.

const BILL_NHSO_FIRST_FY = 2570; // the owner settled FY 2569 on the sheet
const BILL_NHSO_SMT_MAX = 6000;
const BILL_NHSO_FIG_MAX = 3000;
const BILL_NHSO_TOLERANCE = 0.05; // baht, for sums of floats
const BILL_TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const BILL_FY_MONTHS = ['10', '11', '12', '01', '02', '03', '04', '05', '06', '07', '08', '09'];

const BILL_SMT_TEXT = ['postingDate', 'batchNo', 'refDocNo', 'mophId', 'fundDescr', 'efundDesc'];
const BILL_SMT_NUM = ['amount', 'wait', 'debt', 'bond', 'vat', 'total', 'odbt'];

// Monthly figures: every key must come for all twelve months, so a part that is not whole cannot pass.
const BILL_FIG_KEYS = {
  op: ['sent', 'failed', 'opae', 'er', 'ambul', 'walkin', 'ttm', 'pc', 'pros'],
  ip: ['sent', 'failed', 'adjrw'],
  anc: ['family', 'prt', 'iron', 'dental', 'scan', 'anc', 'postnatal'],
  telemed: ['telemed'],
  hcDrug: ['stroke', 'stemi'],
  ofc: ['total', 'op', 'ip'],
  lgo: ['total', 'op', 'ip'],
  other: ['bkk', 'bmta', 'teacher', 'srt'],
};
const BILL_FIG_ITEMS = ['kidney', 'ktp', 'moph']; // one figure per item, no month
const BILL_FIG_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_.\/ -]{0,59}$/;

const BILL_FUND_CODES = ['OP', 'IP', 'PP', 'RH', 'PH', 'LGO', 'TTM', 'CR', 'DMHT', 'DCMH', 'HD', 'HIV', 'INVS', 'มติบอร์ด', 'อื่นๆ'];

// [fund, sub-fund, code]: the pairs of the FY 2570 transfers, equal to the sheet's Fund column on all 483 rows compared
// (2026-12-31). FUNDMAP in IRC-BILL adds to these and wins over them.
const BILL_FUNDMAP_BASE = [
  ['กองทุนผู้ป่วยนอก', 'งบบริการผู้ป่วยนอกจ่ายแบบเหมาจ่ายต่อผู้มีสิทธิ', 'OP'],
  ['ค่ารักษาพยาบาลผู้ประกันตนที่เป็นคนพิการ สิทธิประกันสังคม', 'ค่ารักษาพยาบาลผู้ประกันตนที่เป็นคนพิการ สิทธิประกันสังคม', 'OP'],
  ['กองทุนผู้ป่วยใน', 'กองทุนผู้ป่วยใน CAP', 'IP'],
  ['กองทุนสร้างเสริมสุขภาพและป้องกันโรค', 'บริการสร้างเสริมสุขภาพและป้องกันโรคสำหรับบริการพื้นฐาน (P&P BASIC SERVICE)', 'PP'],
  ['ค่าบริการฟื้นฟูสมรรถภาพด้านการแพทย์', 'ค่าบริการฟื้นฟูสมรรถภาพด้านการแพทย์', 'RH'],
  ['ค่าบริการสาธารณสุขเพิ่มเติมสำหรับบริการระดับปฐมภูมิ', 'ค่าบริการสาธารณสุขเพิ่มเติมสำหรับบริการระดับปฐมภูมิ', 'PH'],
  ['สวัสดิการรักษาพยาบาลของพนักงานส่วนท้องถิ่น', 'กรณีจ่ายตรงหน่วยบริการ', 'LGO'],
  ['งบแพทย์แผนไทย', 'งบค่าบริการเพิ่มเติม', 'TTM'],
  ['ค่าบริการการแพทย์แผนไทยและการแพทย์ทางเลือก', 'งบค่าบริการเพิ่มเติม', 'TTM'],
  ['ค่าบริการกรณีเฉพาะ', 'ค่าบริการกรณีเฉพาะ', 'CR'],
  ['กองทุน CENTRAL REIMBURSE', 'บริการกรณีเฉพาะ', 'CR'],
  ['บริการควบคุมป้องกันและรักษาผู้ป่วยโรคเบาหวานและความดันโลหิตสูง', 'บริการควบคุมป้องกันและรักษาผู้ป่วยโรคเบาหวานและความดันโลหิตสูง', 'DMHT'],
  ['บริการควบคุมป้องกันและรักษาผู้ป่วยโรคเบาหวานและความดันโลหิตสูง', 'ค่าบริการควบคุมความรุนแรงโรคหืดและโรคปอดอุดกั้นเรื้อรัง', 'DMHT'],
  ['ค่าบริการควบคุม ป้องกัน และรักษาโรคเรื้อรัง', 'การควบคุมป้องกันและรักษาผู้ป่วยโรคเบาหวานและความดันโลหิตสูง โดยเน้นการควบคุมป้องกันระดับทุติยภูมิ', 'DMHT'],
  ['บริการควบคุมป้องกันและรักษาผู้ป่วยโรคเบาหวานและความดันโลหิตสูง', 'ค่าบริการผู้ป่วยจิตเวชเรื้องรังในชุมชน', 'DCMH'],
  ['ค่าบริการผู้ป่วยไตวายเรื้อรัง', 'งบค่าบริการทดแทนไต', 'HD'],
  ['กองทุนไตวายเรื้อรัง', 'งบค่าบริการทดแทนไต', 'HD'],
  ['กองทุนเอดส์', 'งบค่าบริการดูแลรักษาด้วยยาต้านและบริการที่เกี่ยวข้อง', 'HIV'],
  ['ค่าบริการผู้ติดเชื้อเอชไอวีและผู้ป่วยเอดส์', 'ค่าบริการดูแลรักษาด้วยยาต้านไวรัสและบริการที่เกี่ยวข้อง', 'HIV'],
  ['ค่าบริการผู้ติดเชื้อเอชไอวีและผู้ป่วยเอดส์', 'ค่าบริการป้องกันการติดเชื้อเอชไอวี', 'HIV'],
  ['เงินจ่ายจากรายการรายได้สูง(ต่ำ)กว่าค่าใช้จ่ายสะสม(ตามมติบอร์ด)', 'ค่าบริการผู้ป่วยนอก', 'มติบอร์ด'],
];

// Keyword hints for a pair nobody has mapped yet (ERP70 resolveCode_). A hint only preselects the admin's choice.
const BILL_FUND_HINTS = [
  [/เอชไอวี|เอดส์|HIV/i, 'HIV'], [/เบาหวาน|ความดันโลหิต|โรคเรื้อรัง|หืด|ปอดอุดกั้น/, 'DMHT'], [/จิตเวช/, 'DCMH'],
  [/แพทย์แผนไทย/, 'TTM'], [/ฟื้นฟู/, 'RH'], [/ไต/, 'HD'], [/ปฐมภูมิ/, 'PH'], [/ส่งเสริมสุขภาพ|สร้างเสริมสุขภาพ/, 'PP'],
  [/ท้องถิ่น/, 'LGO'], [/กรณีเฉพาะ|CENTRAL REIMBURSE/i, 'CR'],
];

function billR2_(x) { return Math.round((Number(x) || 0) * 100) / 100; }
function billSum_(rows, k) { return rows.reduce(function (a, r) { return a + (typeof r[k] === 'number' ? r[k] : 0); }, 0); }
function billBad_(msg) { return apiError_('INVALID_INPUT', msg); }

function billPairKey_(fund, sub) {
  const n = function (s) { return String(s === null || s === undefined ? '' : s).replace(/\s+/g, '').toUpperCase(); };
  return n(fund) + '|' + n(sub);
}

// key -> code. rows = FUNDMAP rows { fund, sub, code }, later rows win.
function billCodeMap_(rows) {
  const map = Object.create(null);
  BILL_FUNDMAP_BASE.forEach(function (r) { map[billPairKey_(r[0], r[1])] = r[2]; });
  (rows || []).forEach(function (r) { if (r.code) map[billPairKey_(r.fund, r.sub)] = r.code; });
  return map;
}

function billFundHint_(fund, sub) {
  const t = fund + ' ' + sub;
  for (let i = 0; i < BILL_FUND_HINTS.length; i++) if (BILL_FUND_HINTS[i][0].test(t)) return BILL_FUND_HINTS[i][1];
  return '';
}

// '25691230' -> { ymd: '2026-12-30', month: 'ธ.ค. 69' }; null when it is no date.
function billPostingDate_(s) {
  if (typeof s !== 'string' || !/^25\d{6}$/.test(s)) return null;
  const y = Number(s.slice(0, 4)) - 543;
  const ymd = y + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
  if (!ctIsDate_(ymd)) return null;
  return { ymd: ymd, month: BILL_TH_MONTHS[Number(s.slice(4, 6)) - 1] + ' ' + s.slice(2, 4) };
}

// 'MM' of fiscal year fy -> 'ต.ค. 69'.
function billFyMonth_(fy, mm) {
  return BILL_TH_MONTHS[Number(mm) - 1] + ' ' + String(Number(mm) >= 10 ? fy - 1 : fy).slice(-2);
}

function billOnlyKeys_(o, keys) {
  return Object.keys(o).every(function (k) { return keys.indexOf(k) !== -1; });
}

// raw = { hcode, sums: { amount, wait, debt, total }, rows }. Returns { rows (each with its code, '' when unmapped), pairs, unmapped, sums, duplicates }.
function billNhsoSmt_(raw, fy, codeMap) {
  if (!billIsObj_(raw) || !billOnlyKeys_(raw, ['hcode', 'sums', 'rows']) || !billIsObj_(raw.sums) || !Array.isArray(raw.rows)) throw billBad_('ข้อมูล SMT ไม่ถูกต้อง');
  if (raw.hcode !== CONFIG.DMIS_HCODE) throw billBad_('ข้อมูล SMT ไม่ใช่ของโรงพยาบาลนี้');
  if (raw.rows.length === 0) throw billBad_('ไม่พบรายการโอนในข้อมูล SMT');
  if (raw.rows.length > BILL_NHSO_SMT_MAX) throw billBad_('ข้อมูล SMT มีมากกว่า ' + BILL_NHSO_SMT_MAX + ' แถว');
  const pairs = {};
  const order = [];
  const seen = Object.create(null);
  let duplicates = 0;
  const rows = raw.rows.map(function (r, i) {
    const fail = function (what) { return billBad_('SMT แถวที่ ' + (i + 1) + ': ' + what); };
    if (!billIsObj_(r) || !billOnlyKeys_(r, BILL_SMT_TEXT.concat(BILL_SMT_NUM))) throw fail('มีช่องที่ระบบไม่รับ');
    BILL_SMT_TEXT.forEach(function (k) { if (typeof r[k] !== 'string' || r[k].length > BILL_STR_MAX) throw fail('ข้อความไม่ถูกต้อง'); });
    BILL_SMT_NUM.forEach(function (k) { if (typeof r[k] !== 'number' || !isFinite(r[k])) throw fail('ตัวเลขไม่ถูกต้อง'); });
    const d = billPostingDate_(r.postingDate);
    if (!d) throw fail('วันที่ไม่ถูกต้อง');
    if (fyOfYmd_(d.ymd) !== fy) throw fail('วันที่อยู่นอกปีงบ ' + fy);
    if (!r.fundDescr.trim()) throw fail('ไม่มีชื่อกองทุน');
    const same = JSON.stringify(BILL_SMT_TEXT.concat(BILL_SMT_NUM).map(function (k) { return r[k]; }));
    if (seen[same]) duplicates++;
    seen[same] = true;
    const key = billPairKey_(r.fundDescr, r.efundDesc);
    const code = codeMap[key] || '';
    if (!pairs[key]) {
      pairs[key] = { fund: r.fundDescr, sub: r.efundDesc, code: code, hint: code ? '' : billFundHint_(r.fundDescr, r.efundDesc), n: 0, total: 0 };
      order.push(key);
    }
    pairs[key].n++;
    pairs[key].total = billR2_(pairs[key].total + r.total);
    const out = { code: code };
    BILL_SMT_TEXT.concat(BILL_SMT_NUM).forEach(function (k) { out[k] = r[k]; });
    return out;
  });
  const sums = {};
  [['amount', 'จำนวนเงิน'], ['wait', 'ชะลอการโอน'], ['debt', 'รายการหัก'], ['total', 'คงเหลือ']].forEach(function (s) {
    sums[s[0]] = billR2_(billSum_(rows, s[0]));
    const told = raw.sums[s[0]];
    if (typeof told !== 'number' || !isFinite(told) || Math.abs(told - sums[s[0]]) > BILL_NHSO_TOLERANCE) {
      throw billBad_('ผลรวม' + s[1] + 'ของรายการ SMT ไม่ตรงกับยอดรวมที่เว็บแจ้ง กรุณาดึงใหม่');
    }
  });
  const list = order.map(function (k) { return pairs[k]; });
  return { rows: rows, pairs: list, unmapped: list.filter(function (p) { return !p.code; }), sums: sums, duplicates: duplicates };
}

// The SMT sections in the shape of billClean_. Follows ERP70's buildSMT_, except that rows
// equal in every field are all counted (the sheet's repeats were pasting mistakes; here the site itself lists them).
function billNhsoSmtBuild_(rows) {
  const list = rows.map(function (r, i) {
    const d = billPostingDate_(r.postingDate);
    return { i: i, ymd: d.ymd, month: d.month, code: r.code, fund: r.fundDescr, item: r.refDocNo, amount: r.amount, hold: r.wait, deduct: r.debt, remain: r.total };
  });
  list.sort(function (a, b) { return a.ymd < b.ymd ? -1 : a.ymd > b.ymd ? 1 : a.i - b.i; });

  // A held row is released when a row of the same lot and amount was paid on that day or later.
  const paid = Object.create(null);
  list.forEach(function (x) {
    if (x.remain <= 0) return;
    const k = x.item + '|' + x.amount;
    if (!paid[k] || paid[k] < x.ymd) paid[k] = x.ymd;
  });
  let heldPending = 0, heldPendingCount = 0, heldReleased = 0;
  list.forEach(function (x) {
    if (!(x.hold > 0)) return;
    const p = paid[x.item + '|' + x.amount];
    if (p && p >= x.ymd) heldReleased += x.hold;
    else { heldPending += x.hold; heldPendingCount++; }
  });

  const funds = Object.create(null);
  const months = Object.create(null);
  const monthOrder = [];
  list.forEach(function (x) {
    const f = funds[x.code] || (funds[x.code] = { code: x.code, name: x.fund, count: 0, amount: 0, remain: 0 });
    f.count++; f.amount += x.amount; f.remain += x.remain;
    let m = months[x.month];
    if (!m) { m = months[x.month] = { month: x.month, amount: 0, deferred: 0, deducted: 0, remain: 0, byFund: {} }; monthOrder.push(x.month); }
    m.amount += x.amount; m.deferred += x.hold; m.deducted += x.deduct; m.remain += x.remain;
    m.byFund[x.code] = billR2_((m.byFund[x.code] || 0) + x.remain);
  });
  const byFund = Object.keys(funds).map(function (c) {
    const f = funds[c];
    const amount = billR2_(f.amount), remain = billR2_(f.remain);
    return { code: c, name: f.name, count: f.count, amount: amount, net: remain, totalAmt: amount, totalNet: remain, records: f.count, remain: remain };
  }).sort(function (a, b) { return b.remain - a.remain; });
  const byMonth = monthOrder.map(function (k) {
    const m = months[k];
    ['amount', 'deferred', 'deducted', 'remain'].forEach(function (c) { m[c] = billR2_(m[c]); });
    m.net = m.remain;
    return m;
  });
  const net = billR2_(billSum_(list, 'remain'));
  const smt = billSmt_({
    summary: {
      totalAmount: billR2_(billSum_(list, 'amount')), totalNet: net, totalDeferred: billR2_(billSum_(list, 'hold')),
      totalDeducted: billR2_(billSum_(list, 'deduct')), totalRecords: list.length,
      heldPending: billR2_(heldPending), heldPendingCount: heldPendingCount, heldReleased: billR2_(heldReleased),
    },
    byFund: byFund, byMonth: byMonth, quality: {},
  });

  const items = list.filter(function (x) { return x.code === 'OP' && (x.remain !== 0 || x.deduct !== 0); })
    .map(function (x) { return { month: x.month, item: x.item, amount: x.remain, note: x.remain >= 0 ? 'รับโอน' : 'หักคืน' }; });
  const totalIn = billR2_(billSum_(items.filter(function (r) { return r.amount > 0; }), 'amount'));
  const totalOut = billR2_(billSum_(items.filter(function (r) { return r.amount < 0; }), 'amount'));
  const rhMonths = byMonth.map(function (m) { return { month: m.month, comp: m.byFund.RH || 0 }; });
  return {
    smt: smt,
    opFixed: { totalIn: totalIn, totalOut: totalOut, net: billR2_(totalIn + totalOut), items: items }, // every row: a cap would cut the newest months
    rh: { summary: { totalComp: billR2_(billSum_(rhMonths, 'comp')) }, months: rhMonths, source: 'SMT' },
  };
}

// raw = [{ s, k, m, label, n, v }]. Every monthly key must be there once for each month; OFC and LGO must add up.
function billNhsoFigs_(raw) {
  if (!Array.isArray(raw) || raw.length === 0) throw billBad_('ข้อมูล MIS ไม่ถูกต้อง');
  if (raw.length > BILL_NHSO_FIG_MAX) throw billBad_('ข้อมูล MIS มีมากกว่า ' + BILL_NHSO_FIG_MAX + ' รายการ');
  const at = Object.create(null);
  const figs = raw.map(function (r, i) {
    const fail = function (what) { return billBad_('MIS รายการที่ ' + (i + 1) + ': ' + what); };
    if (!billIsObj_(r) || !billOnlyKeys_(r, ['s', 'k', 'm', 'label', 'n', 'v'])) throw fail('มีช่องที่ระบบไม่รับ');
    const item = BILL_FIG_ITEMS.indexOf(r.s) !== -1;
    const monthly = typeof r.s === 'string' && Object.prototype.hasOwnProperty.call(BILL_FIG_KEYS, r.s);
    if (!item && !monthly) throw fail('ไม่รู้จักหมวด');
    if (item ? !(typeof r.k === 'string' && BILL_FIG_CODE_RE.test(r.k) && r.m === '') : !(BILL_FIG_KEYS[r.s].indexOf(r.k) !== -1 && BILL_FY_MONTHS.indexOf(r.m) !== -1)) throw fail('รหัสหรือเดือนไม่ถูกต้อง');
    const label = r.label === undefined ? '' : r.label;
    if (typeof label !== 'string' || label.length > 500) throw fail('ชื่อรายการไม่ถูกต้อง');
    if (typeof r.n !== 'number' || !isFinite(r.n) || r.n < 0 || typeof r.v !== 'number' || !isFinite(r.v)) throw fail('ตัวเลขไม่ถูกต้อง');
    const key = r.s + '|' + r.k + '|' + r.m;
    if (at[key]) throw fail('รายการซ้ำ');
    const out = { s: r.s, k: r.k, m: r.m, label: label.slice(0, BILL_STR_MAX), n: r.n, v: r.v };
    at[key] = out;
    return out;
  });
  Object.keys(BILL_FIG_KEYS).forEach(function (s) {
    BILL_FY_MONTHS.forEach(function (m) {
      BILL_FIG_KEYS[s].forEach(function (k) { if (!at[s + '|' + k + '|' + m]) throw billBad_('ข้อมูล MIS ไม่ครบ กรุณาดึงใหม่'); });
    });
  });
  ['ofc', 'lgo'].forEach(function (s) {
    BILL_FY_MONTHS.forEach(function (m) {
      const f = function (k) { return at[s + '|' + k + '|' + m]; };
      if (Math.abs(f('op').v + f('ip').v - f('total').v) > BILL_NHSO_TOLERANCE) {
        throw billBad_('ยอด OP + IP ของ ' + s.toUpperCase() + ' เดือน ' + BILL_TH_MONTHS[Number(m) - 1] + ' ไม่เท่ากับยอดรวม กรุณาดึงใหม่');
      }
    });
  });
  return figs;
}

// The MIS sections as months and items. Months after the last one with a figure in the section are left out.
function billNhsoSections_(figs, fy) {
  const at = Object.create(null);
  figs.forEach(function (f) { at[f.s + '|' + f.k + '|' + f.m] = f; });
  const months = function (s, fn) {
    let last = -1;
    BILL_FY_MONTHS.forEach(function (m, i) {
      if (BILL_FIG_KEYS[s].some(function (k) { const f = at[s + '|' + k + '|' + m]; return f.n !== 0 || f.v !== 0; })) last = i;
    });
    return BILL_FY_MONTHS.slice(0, last + 1).map(function (m) {
      const o = fn(function (k) { return billR2_(at[s + '|' + k + '|' + m].v); }, function (k) { return at[s + '|' + k + '|' + m].n; });
      return Object.assign({ month: billFyMonth_(fy, m) }, o);
    });
  };
  const items = function (s) {
    const list = figs.filter(function (f) { return f.s === s && (f.n !== 0 || f.v !== 0); })
      .map(function (f) { return { code: f.k, name: f.label, count: f.n, comp: billR2_(f.v) }; });
    return { summary: { totalComp: billR2_(billSum_(list, 'comp')), totalCount: billSum_(list, 'count'), totalItems: list.length }, items: list };
  };
  const total = function (list, map) {
    const s = {};
    Object.keys(map).forEach(function (k) { s[k] = billR2_(billSum_(list, map[k])); });
    return s;
  };
  const opIp = function (s) {
    const list = months(s, function (v, n) { return { opCnt: n('op'), opComp: v('op'), ipCnt: n('ip'), ipComp: v('ip'), total: billR2_(v('op') + v('ip')) }; });
    return { summary: total(list, { totalOpCnt: 'opCnt', totalOpComp: 'opComp', totalIpCnt: 'ipCnt', totalIpComp: 'ipComp', totalAll: 'total' }), months: list };
  };
  const sent = function (n) {
    const all = n('sent'), bad = n('failed');
    return { totalCases: all, passed: all - bad, notPassed: bad };
  };
  const op = months('op', function (v, n) {
    return Object.assign(sent(n), { opaeComp: v('opae'), erComp: v('er'), ambulComp: v('ambul'), walkinTotal: v('walkin'), ttmComp: v('ttm'), pcTotal: v('pc'), prosTotal: v('pros') });
  });
  const ip = months('ip', function (v, n) {
    const o = sent(n);
    o.pctNotPassed = o.totalCases > 0 ? billR2_(o.notPassed / o.totalCases * 100) : 0;
    o.sumAdjRW = v('adjrw');
    return o;
  });
  const anc = months('anc', function (v, n) {
    const o = {
      familyComp: v('family'), prtComp: v('prt'), ironComp: v('iron'), dentalComp: v('dental'), scanComp: v('scan'), ancComp: v('anc'), labComp: 0, postnatalComp: v('postnatal'),
      familyCnt: n('family'), prtCnt: n('prt'), ironCnt: n('iron'), dentalCnt: n('dental'), scanCnt: n('scan'), ancCnt: n('anc'), labCnt: 0, labPreCnt: 0, postnatalCnt: n('postnatal'),
    };
    o.totalAll = billR2_(o.familyComp + o.prtComp + o.ironComp + o.dentalComp + o.scanComp + o.ancComp + o.postnatalComp);
    return o;
  });
  const telemed = months('telemed', function (v, n) { return { count: n('telemed'), comp: v('telemed') }; });
  const hc = months('hcDrug', function (v, n) {
    return { strokeCnt: n('stroke'), strokeComp: v('stroke'), stemiCnt: n('stemi'), stemiComp: v('stemi'), total: billR2_(v('stroke') + v('stemi')) };
  });
  const kidney = items('kidney');
  return {
    op: { summary: total(op, { totalCases: 'totalCases', totalPassed: 'passed', totalNotPassed: 'notPassed', totalOpae: 'opaeComp', totalEr: 'erComp', totalAmbul: 'ambulComp', totalWalkin: 'walkinTotal', totalTtm: 'ttmComp', totalPc: 'pcTotal', totalPros: 'prosTotal' }), months: op },
    ip: { summary: total(ip, { totalCases: 'totalCases', totalPassed: 'passed', totalNotPassed: 'notPassed', totalAdjRW: 'sumAdjRW' }), months: ip },
    anc: { summary: Object.assign(total(anc, { totalFamily: 'familyComp', totalPrt: 'prtComp', totalIron: 'ironComp', totalDental: 'dentalComp', totalScan: 'scanComp', totalAnc: 'ancComp', totalPostnatal: 'postnatalComp', totalAll: 'totalAll' }), { totalLab: 0, totalLabPre: 0 }), months: anc },
    telemed: { summary: total(telemed, { totalCount: 'count', totalComp: 'comp' }), months: telemed },
    hcDrug: { summary: total(hc, { totalAll: 'total', totalStrokeCnt: 'strokeCnt', totalStrokeComp: 'strokeComp', totalStemiCnt: 'stemiCnt', totalStemiComp: 'stemiComp' }), months: hc },
    ofc: opIp('ofc'),
    lgo: opIp('lgo'),
    other: months('other', function (v) { return { bkk: v('bkk'), bmta: v('bmta'), teacher: v('teacher'), srt: v('srt') }; }),
    kidney: { summary: { totalComp: kidney.summary.totalComp, totalCount: kidney.summary.totalCount }, months: [], items: kidney.items },
    ktpClaim: items('ktp'),
    mophClaim: items('moph'),
  };
}

const BILL_MIS_KEYS = ['op', 'ip', 'anc', 'telemed', 'hcDrug', 'ofc', 'lgo', 'kidney', 'ktpClaim', 'mophClaim'];

// The stored parts over the sheet's reply. sheet: billClean_ data, or null when the sheet could not be read.
// parts: { smt: billNhsoSmtBuild_ result, mis: billNhsoSections_ result }. A figure only the sheet has arrives from ERP70
// as 0 when its cell is blank, so 0 becomes null here: the pages show "—" for it, never a zero nobody entered.
function billNhsoMerge_(sheet, parts, info) {
  const s = sheet || {};
  const out = {};
  Object.keys(billClean_({})).forEach(function (k) { out[k] = s[k] === undefined ? null : s[k]; });
  // The sheet's fund names, by code; without the sheet the names of the transfers stay.
  const names = {};
  ((s.pivotMap && s.pivotMap.mappings) || []).forEach(function (m) { if (m.mainFund && !names[m.shortCode]) names[m.shortCode] = m.mainFund; });
  const byFund = parts.smt.smt.byFund.map(function (f) { return Object.assign({}, f, { name: names[f.code] || f.name }); });
  out.smt = Object.assign({}, parts.smt.smt, { byFund: byFund });
  out.pivot = { funds: byFund.map(function (f) { return { name: f.name, amount: f.remain, count: f.count }; }), totalAmount: parts.smt.smt.summary.totalNet };
  out.opFixed = parts.smt.opFixed;
  out.rh = parts.smt.rh;
  BILL_MIS_KEYS.forEach(function (k) { out[k] = parts.mis[k]; });

  const given = function (v) { return typeof v === 'number' && isFinite(v) && v !== 0 ? v : null; };
  const sumGiven = function (list, k) {
    const v = list.map(function (r) { return r[k]; }).filter(function (x) { return x !== null; });
    return v.length ? billR2_(v.reduce(function (a, x) { return a + x; }, 0)) : null;
  };
  const orderOf = function (label) {
    const p = String(label).split(' ');
    return Number(p[1]) * 12 + BILL_TH_MONTHS.indexOf(p[0]);
  };
  // Months of both sides by label; own: the figures the sheet keeps, blank: the site's figures for a month only the sheet has.
  const join = function (site, sheetSection, own, blank) {
    const rows = Object.create(null);
    site.forEach(function (m) { rows[m.month] = Object.assign({}, m); });
    const theirs = Object.create(null);
    (sheetSection && sheetSection.months ? sheetSection.months : []).forEach(function (m) {
      if (BILL_TH_MONTHS.indexOf(String(m.month).split(' ')[0]) === -1) return; // a "รวม" row
      theirs[m.month] = m;
      if (!rows[m.month] && own.some(function (k) { return given(m[k]) !== null; })) rows[m.month] = Object.assign({ month: m.month }, blank);
    });
    return Object.keys(rows).sort(function (a, b) { return orderOf(a) - orderOf(b); }).map(function (k) {
      const o = rows[k];
      own.forEach(function (f) { o[f] = theirs[k] ? given(theirs[k][f]) : null; });
      return o;
    });
  };

  const opMonths = join(parts.mis.op.months, s.op, ['ucepTotal', 'ucepOpComp', 'ucepIpComp', 'thalassemia'],
    { totalCases: 0, passed: 0, notPassed: 0, opaeComp: 0, erComp: 0, ambulComp: 0, walkinTotal: 0, ttmComp: 0, pcTotal: 0, prosTotal: 0 });
  opMonths.forEach(function (m) { m.rh = 0; }); // RH has its own table, from the transfers
  out.op = { summary: Object.assign({}, parts.mis.op.summary, { totalUcep: sumGiven(opMonths, 'ucepTotal'), totalTlm: sumGiven(opMonths, 'thalassemia') }), months: opMonths };

  // The base rate stays the sheet's own quotient: its compensation over its AdjRW.
  const ipMonths = join(parts.mis.ip.months, s.ip, ['compBeforeCut', 'laborCut', 'compAfterCut', 'baseRate'], { totalCases: 0, passed: 0, notPassed: 0, pctNotPassed: 0, sumAdjRW: 0 });
  out.ip = { summary: Object.assign({}, parts.mis.ip.summary, { totalCompBefore: sumGiven(ipMonths, 'compBeforeCut'), totalLaborCut: sumGiven(ipMonths, 'laborCut'), totalCompAfter: sumGiven(ipMonths, 'compAfterCut') }), months: ipMonths };

  const other = join(parts.mis.other, s.otherFunds, ['sso', 'prb'], { bkk: 0, bmta: 0, teacher: 0, srt: 0 });
  const PARTS = ['sso', 'prb', 'bkk', 'bmta', 'teacher', 'srt'];
  other.forEach(function (m) { m.total = billR2_(PARTS.reduce(function (a, k) { return a + (m[k] || 0); }, 0)); });
  out.otherFunds = {
    summary: { totalSso: sumGiven(other, 'sso'), totalPrb: sumGiven(other, 'prb'), totalBkk: billR2_(billSum_(other, 'bkk')), totalBmta: billR2_(billSum_(other, 'bmta')), totalTeacher: billR2_(billSum_(other, 'teacher')), totalSrt: billR2_(billSum_(other, 'srt')), totalAll: billR2_(billSum_(other, 'total')) },
    months: other,
  };
  out.timestamp = info.smtAt < info.misAt ? info.smtAt : info.misAt;
  out.nhso = { smtAt: info.smtAt, misAt: info.misAt, sheetOk: !!sheet, sheetAt: s.timestamp || null, version: info.version };
  return out;
}

// The figures the page compares, from billClean_-shaped data (a section may be null). unit: 'บาท' unless said.
function billNhsoMetrics_(d) {
  const out = [];
  const add = function (key, label, v, unit) { out.push({ key: key, label: label, value: typeof v === 'number' && isFinite(v) ? billR2_(v) : null, unit: unit || 'บาท' }); };
  const sum = function (k) { return (d && d[k] && d[k].summary) || {}; };
  const smt = sum('smt');
  add('smt.rows', 'เงินโอน SMT: จำนวนรายการ', smt.totalRecords, 'รายการ');
  add('smt.amount', 'เงินโอน SMT: จำนวนเงิน', smt.totalAmount);
  add('smt.wait', 'เงินโอน SMT: ชะลอการโอน', smt.totalDeferred);
  add('smt.debt', 'เงินโอน SMT: รายการหัก', smt.totalDeducted);
  add('smt.net', 'เงินโอน SMT: คงเหลือ', smt.totalNet);
  const op = sum('op');
  add('op.sent', 'OP: ส่งทั้งหมด', op.totalCases, 'ราย');
  add('op.failed', 'OP: ไม่ผ่าน', op.totalNotPassed, 'ราย');
  [['totalOpae', 'OPAE'], ['totalEr', 'ER คุณภาพ'], ['totalAmbul', 'พาหนะ'], ['totalWalkin', 'walk-in'], ['totalTtm', 'สมุนไพร/แพทย์แผนไทย'], ['totalPc', 'Palliative Care'], ['totalPros', 'อวัยวะเทียม']]
    .forEach(function (x) { add('op.' + x[0], 'OP: ' + x[1], op[x[0]]); });
  const ip = sum('ip');
  add('ip.sent', 'IP: ส่งทั้งหมด', ip.totalCases, 'ราย');
  add('ip.failed', 'IP: ไม่ผ่าน', ip.totalNotPassed, 'ราย');
  add('ip.adjrw', 'IP: AdjRW', ip.totalAdjRW, 'AdjRW');
  add('anc', 'ANC', sum('anc').totalAll);
  add('telemed', 'Telemedicine', sum('telemed').totalComp);
  add('hcDrug', 'HC-Drug', sum('hcDrug').totalAll);
  add('ofc', 'OFC', sum('ofc').totalAll);
  add('lgo', 'LGO', sum('lgo').totalAll);
  const o = sum('otherFunds');
  [['totalBkk', 'กทม.'], ['totalBmta', 'ขสมก.'], ['totalTeacher', 'ครูเอกชน'], ['totalSrt', 'รฟท.']].forEach(function (x) { add('other.' + x[0], x[1], o[x[0]]); });
  add('kidney', 'ไตวาย', sum('kidney').totalComp);
  add('ktp', 'KTP-Claim', sum('ktpClaim').totalComp);
  add('moph', 'MOPH-Claim', sum('mophClaim').totalComp);
  return out;
}
