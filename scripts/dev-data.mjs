// 100% synthetic TLM upstream payload for the local dev hub. Deterministic per seed.
function mulberry32(a) {
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PREFIXES = ['นาย', 'นาง', 'นางสาว', 'เด็กชาย', 'เด็กหญิง'];
const SURNAMES = ['ทดสอบ', 'สมมุติ'];
const GROUPS = ['A', 'B', 'C', ''];
const REMARKS = ['', '', '', 'C438', 'C101', 'รอเอกสาร'];
const ITEMS = ['Telemed visit', 'ยาส่งทางไปรษณีย์', 'ตรวจติดตามทางไกล'];

const pad = (n, w = 2) => String(n).padStart(w, '0');

export function makeTlmUpstream({ seed = 1, n = 320 } = {}) {
  const rnd = mulberry32(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const people = Math.max(1, Math.round(n / 3));
  const cidOf = (p) => '99' + pad(seed % 100) + pad(p, 9) ;
  const data = [];
  const statement = [];
  for (let i = 1; i <= n; i++) {
    const p = Math.floor(rnd() * people) + 1;
    const cid = cidOf(p);
    // Oct 2025 .. Dec 2026 = 15 months
    const monthIdx = Math.floor(rnd() * 15);
    const year = 2025 + Math.floor((9 + monthIdx) / 12);
    const month = ((9 + monthIdx) % 12) + 1;
    const day = 1 + Math.floor(rnd() * 28);
    const date = rnd() < 0.5 ? `${pad(day)}/${pad(month)}/${year}` : `${year}-${pad(month)}-${pad(day)}`;
    const claim = (1 + Math.floor(rnd() * 20)) * 50;
    const r = rnd();
    const paid = r < 0.15 ? '#N/A' : r < 0.3 ? 0 : r < 0.4 ? '' : Math.round(claim * (0.5 + rnd() * 0.5));
    const row = {
      id: i,
      cid,
      name: `${pick(PREFIXES)} ${pick(SURNAMES)} คนที่${p}`,
      date,
      claim,
      paid,
      groupL: pick(GROUPS),
    };
    const remark = pick(REMARKS);
    if (remark) row.remark = remark;
    data.push(row);
    if (rnd() < 0.6) {
      statement.push({ cid, hn: pad(p, 6), date, item: pick(ITEMS) });
    }
  }
  return { data, statement };
}

// ---- Synthetic DMIS REPs for the local dev hub (same shape as tests/fixtures/dmis/reps.js) ----
const REP_DATES = ['2025-10-31', '2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30', '2026-12-15'];
const FUND_PLAN = {
  DMTB: { items: ['ตรวจเสมหะ AFB', 'ค่ายา', 'ค่าบริการ'], codes: ['TB301', 'TB305', 'TB332', 'TB104'], rights: ['UCS', 'SSS', 'WEL'] },
  DKTP: { items: ['ตรวจเลือด', 'ค่าบริการ', 'ค่ายา'], codes: ['KT001', 'KT002', 'KT005', 'KT099'], rights: ['UCS', 'WEL'] },
  DNAP: { items: ['ยาต้านไวรัส', 'ตรวจ CD4', 'ตรวจ Viral load'], codes: ['NA040', 'NA041', 'NA002'], rights: ['UCS'] },
};
const DENY_DESC = {
  TB301: 'ข้อมูลไม่ครบ', TB305: 'ไม่พบผลตรวจ', TB332: 'ส่งข้อมูลซ้ำซ้อน', TB104: 'เคยจ่ายแล้ว',
  KT001: 'ข้อมูลไม่ครบ', KT002: 'ไม่พบสิทธิ', KT005: 'ไม่อยู่ในเงื่อนไข', KT099: 'กองทุนอื่นจ่าย',
  NA040: 'ไม่พบการลงทะเบียน', NA041: 'ข้อมูลไม่ครบ', NA002: 'เกินเงื่อนไข',
};
const r2 = (n) => Math.round(n * 100) / 100;

function addDays(ymd, d) {
  const [y, m, dd] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd + d)).toISOString().slice(0, 10);
}

export function makeDmisReps({ seed = 2 } = {}) {
  const rnd = mulberry32(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  let trans = 0;
  const out = [];
  for (const fund of Object.keys(FUND_PLAN)) {
    const plan = FUND_PLAN[fund];
    const people = Array.from({ length: 24 }, (_, i) => ({
      pid: fund === 'DNAP' ? 'ANTIHIV-99999-' + pad(i + 1, 4) + '-' + pad(seed, 7) : '99' + pad(seed % 100) + pad(i + 1, 9),
      name: fund === 'DNAP' ? '' : pick(PREFIXES) + ' ทดสอบ ' + (i + 1),
    }));
    const perRep = REP_DATES.map(() => []);
    const used = new Set();
    for (let n = 0; n < 75; n++) {
      const person = pick(people);
      const first = Math.floor(rnd() * 5);
      const service = addDays(REP_DATES[first], -(5 + Math.floor(rnd() * 30)));
      const item = pick(plan.items);
      const key = person.pid + service + item;
      if (used.has(key)) continue;
      used.add(key);
      const claim = (1 + Math.floor(rnd() * 20)) * 50;
      const right = pick(plan.rights);
      let idx = first;
      let paidNow = rnd() < 0.5;
      for (;;) {
        const code = paidNow ? '' : pick(plan.codes);
        perRep[idx].push([person, service, item, right, claim, paidNow, code]);
        if (paidNow) break;
        idx += 1;
        if (idx >= REP_DATES.length) break;
        const r = rnd();
        if (r < 0.3) paidNow = true;
        else if (r < 0.7) paidNow = false;
        else break;
      }
    }
    perRep.forEach((rows, i) => {
      const rep_date = REP_DATES[i];
      const [y, m, d] = rep_date.split('-');
      const rep_no = fund + pad((Number(y) + 543) % 100) + m + d + pad(i + 1, 5);
      const items = rows.map(([person, service_date, item, right, claim, paid, code], k) => {
        trans += 1;
        return {
          rep_no, trans_id: '9' + pad(trans, 11), hn: '', an: '', pid: person.pid, name: person.name, right, hmain: '11069',
          date_j: '', service_date, item_seq: String(k + 1), item, qty: '1', unit_price: String(claim), ceiling: '',
          claim, ps_code: '', ps_pct: '', pay: paid ? claim : 0, deny: paid ? 0 : claim, add: 0, recall: 0,
          status: paid ? 'ชดเชย' : 'ไม่ชดเชย', deny_code: code, stm_note: '', hsend: '',
        };
      });
      const paidRows = items.filter((x) => x.status === 'ชดเชย');
      const pay = r2(items.reduce((s, x) => s + x.pay, 0));
      const deny = r2(items.reduce((s, x) => s + x.deny, 0));
      const codes = [...new Set(items.map((x) => x.deny_code).filter(Boolean))].sort();
      out.push({
        rep: {
          rep_no, fund, period: 'งวดทดสอบ ' + (i + 1), rep_date, fy: Number(y) + 543 + (Number(m) >= 10 ? 1 : 0),
          rep_month: rep_date.slice(0, 7), hcode: '11069',
          normal_claim_n: items.length, normal_claim: r2(pay + deny), normal_pay_n: paidRows.length, normal_pay: pay,
          normal_deny_n: items.length - paidRows.length, normal_deny: deny,
          appeal_orig_claim_n: 0, appeal_orig_claim: 0, appeal_orig_pay_n: 0, appeal_orig_pay: 0,
          appeal_new_claim_n: 0, appeal_new_claim: 0, appeal_new_pay_n: 0, appeal_new_pay: 0,
          appeal_add_n: 0, appeal_add: 0, appeal_recall_n: 0, appeal_recall: 0, row_count: items.length,
        },
        items,
        denyCodes: codes.map((c) => ({ code: c, description: DENY_DESC[c] || '' })),
      });
    });
  }
  return out;
}

// ---- Synthetic CHART (IP Dashboard) upstream for the local dev hub ----
// Everything is invented: HN 99..., CID starting with 9, made-up names. Deterministic per seed.
export const CHART_ASOF = '2026-12-15';
export const CHART_DEV_USER = 'dev-chart';
export const CHART_DEV_PIN = '246810'; // dev server only, never a real secret
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const WAIT_TEXT = ['รอส่ง', 'ตรวจสอบเอกสาร', 'รอแพทย์สรุปชาร์ต'];
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);

export function makeChartUpstream({ seed = 1, perMonth = 18 } = {}) {
  const rnd = mulberry32(seed + 7000);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const asof = Date.parse(CHART_ASOF + 'T00:00:00Z');
  const DAY = 86400000;
  const months = [];
  const monthFY = {};
  const patients = [];
  let k = 0;
  // FY 2569 = Oct 2025 .. Sep 2026, FY 2570 = Oct 2026 .. Sep 2027 (CE); month label uses BE 2 digits.
  for (const fy of [2569, 2570]) {
    for (let i = 0; i < 12; i++) {
      const calMonth = (9 + i) % 12; // 0-based, starts in October
      const ceYear = fy - 543 - 1 + (i >= 3 ? 1 : 0);
      const label = TH_MONTHS[calMonth] + String((ceYear + 543) % 100).padStart(2, '0');
      months.push(label);
      monthFY[label] = fy;
      for (let j = 0; j < perMonth; j++) {
        k += 1;
        const day = 1 + Math.floor(rnd() * 28);
        const dc = Date.UTC(ceYear, calMonth, day);
        const admit = dc - (2 + Math.floor(rnd() * 9)) * DAY;
        const due = dc + 30 * DAY;
        let isSent = false;
        let isOverdue = false;
        let lateDays = 0;
        let status = '';
        if (due >= asof) {
          if (rnd() < 0.2 && dc <= asof) isSent = true; else status = pick(WAIT_TEXT);
        } else if (rnd() < 0.8) {
          isSent = true;
          lateDays = rnd() < 0.25 ? 1 + Math.floor(rnd() * 20) : 0;
        } else {
          isOverdue = true;
          lateDays = Math.round((asof - due) / DAY);
        }
        patients.push({
          an: 'AN99' + pad(k, 6),
          hn: '99' + pad(k, 6),
          name: `${pick(PREFIXES)} ${pick(SURNAMES)} ผู้ป่วยที่${k}`,
          cid: '9' + pad(k, 12),
          admitDate: isoOf(admit), dcDate: isoOf(dc), dueDate: isoOf(due),
          status, isSent, isOverdue, lateDays, month: label, fy,
        });
      }
    }
  }
  const stat = (rows) => {
    const s = { patients: rows.length, due: 0, notDue: 0, insSent: 0, dueNotSent: 0, onTime: 0, late: 0, lateDaysDist: {} };
    for (const r of rows) {
      if (Date.parse(r.dueDate + 'T00:00:00Z') < asof) s.due += 1; else s.notDue += 1;
      if (r.isSent) {
        s.insSent += 1;
        if (r.lateDays > 0) { s.late += 1; s.lateDaysDist[r.lateDays] = (s.lateDaysDist[r.lateDays] || 0) + 1; } else s.onTime += 1;
      }
      if (r.isOverdue) s.dueNotSent += 1;
    }
    return s;
  };
  const monthlyDetails = {};
  for (const m of months) monthlyDetails[m] = stat(patients.filter((r) => r.month === m));
  const overallByFY = {};
  for (const fy of [2569, 2570]) overallByFY[fy] = stat(patients.filter((r) => r.fy === fy));
  return { summary: { fiscalYears: [2569, 2570], months, monthFY, overall: stat(patients), overallByFY, monthlyDetails }, patients };
}

// ---- Synthetic AR (IPD receivables) register: summary row, header on row 2, personal columns on purpose ----
export const AR_HEADER = ['ชื่อ-สกุล', 'HN', 'AN', 'สิทธรักษา', 'ภาระหนี้ รอชำระ', 'ประมาณการชดเชย', 'รับชำระลูกหนี้', 'ลูกหนี้คงเหลือ', 'เดือนตั้งหนี้', 'สถานะการชำระเงิน', 'จำนวนวัน', 'สถานะการเคลม (ส่งผ่าน eclaim.)'];
const AR_FUNDS = ['UCS', 'SSS', 'OFC', 'LGO', 'WEL', 'UCS-พิเศษ'];
const AR_AGES = ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี'];
const AR_STATUS = ['ค้างชำระ', 'ชำระบางส่วน', 'ชำระครบ'];
const AR_CLAIM = ['ส่งแล้ว', 'รอส่ง', 'รอ REP', 'ติด C'];

export function makeArUpstream({ seed = 1, n = 180 } = {}) {
  const rnd = mulberry32(seed + 9000);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const rows = [];
  for (let i = 1; i <= n; i++) {
    const db = (5 + Math.floor(rnd() * 200)) * 100;
    const cp = Math.round(db * (0.6 + rnd() * 0.4));
    const st = pick(AR_STATUS);
    const pd = st === 'ชำระครบ' ? cp : st === 'ชำระบางส่วน' ? Math.round(cp * rnd() * 0.8) : 0;
    const ag = i === 7 ? '#REF!' : AR_AGES[i % AR_AGES.length]; // every bucket, plus one broken formula
    const month = 1 + Math.floor(rnd() * 12);
    rows.push([
      `${pick(PREFIXES)} ${pick(SURNAMES)} ลูกหนี้ที่${i}`, '99' + pad(i, 6), 'AN99' + pad(i, 6), pick(AR_FUNDS),
      db, cp, pd, cp - pd, `${month}/${month >= 10 ? 2568 : 2569}`, st, ag, pick(AR_CLAIM),
    ]);
  }
  const sum = (c) => rows.reduce((a, r) => a + r[c], 0);
  return [['สรุปยอด', '', '', '', sum(4), sum(5), sum(6), sum(7), '', '', '', ''], AR_HEADER, ...rows];
}

// ---- Synthetic Smart Instruments (INST): reference price table, dashboard bodies, patients for the right lookup ----
const INST_RIGHTS = ['ofc', 'ucs', 'lgo', 'bkk', 'bmt', 'nhs', 'sss'];
const INST_FY_MONTHS = ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69', 'ม.ค.70', 'ก.พ.70', 'มี.ค.70', 'เม.ย.70', 'พ.ค.70', 'มิ.ย.70', 'ก.ค.70', 'ส.ค.70', 'ก.ย.70'];
const INST_KINDS = ['ข้อเข่าเทียม', 'สะโพกเทียม', 'ลิ้นหัวใจเทียม', 'สายสวนหลอดเลือด', 'เลนส์แก้วตาเทียม', 'แผ่นดามกระดูก', 'สกรูยึดกระดูก', 'ขดลวดถ่างหลอดเลือด', 'เครื่องกระตุ้นหัวใจ', 'ตาข่ายซ่อมผนังหน้าท้อง'];
const INST_CATS = ['ก', 'ข', 'ค'];
const INST_UNITS = ['ชิ้น', 'เส้น', 'ชุด'];

export function makeInstUpstream({ seed = 1, n = 130 } = {}) {
  const rnd = mulberry32(seed + 11000);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const table = [];
  for (let i = 0; i < n; i++) {
    const base = (2 + Math.floor(rnd() * 400)) * 100;
    const row = { code: String(1001 + i), name: `${INST_KINDS[i % INST_KINDS.length]}ทดสอบ รุ่น ${i + 1}`, cat: pick(INST_CATS), unit: pick(INST_UNITS) };
    INST_RIGHTS.forEach((k, j) => { row[k] = Math.round(base * (1 + j * 0.05) / 10) * 10; });
    table.push(row);
  }
  const monthly = INST_FY_MONTHS.map((m) => ({
    'เดือน': m,
    'OP(ครั้ง)': 40 + Math.floor(rnd() * 60), 'OP(ชดเชย)': (20 + Math.floor(rnd() * 80)) * 1000,
    'IP(ครั้ง)': 10 + Math.floor(rnd() * 40), 'IP(ชดเชย)': (50 + Math.floor(rnd() * 150)) * 1000,
  }));
  const total = table.slice(0, 40).map((r) => ({ 'รายการ': r.name, 'OP-ชดเชย': Math.floor(rnd() * 90) * 500, 'IP-ชดเชย': Math.floor(rnd() * 90) * 700 }));
  // Raw usage rows: HN plus one "[date | category | code | code name | qty | price]" detail. No patient name on purpose.
  const usage = (rows, tag) => Array.from({ length: rows }, (_, i) => {
    const d = pick(table);
    const cat = rnd() < 0.85 ? '02' : '03';
    const qty = 1 + Math.floor(rnd() * 3);
    return { hn: '99' + pad(i + 1, 4), detail: `[2569-10-${pad(1 + (i % 28))} | ${cat} | 99${tag} | ${d.code} ${d.name} | ${qty} | ${d.ucs}]` };
  });
  const patients = Array.from({ length: 21 }, (_, i) => ({ hn: '99' + pad(i + 1, 4), right: INST_RIGHTS[i % INST_RIGHTS.length] }));
  return { table, dash: { monthly, total, ipUsage: usage(260, 1), opUsage: usage(280, 2) }, patients };
}

// Fake of the legacy Smart Instruments POST endpoint. Prices are looked up in the live (editable) table.
function makeInstPost(seed) {
  const up = makeInstUpstream({ seed });
  const table = up.table;
  const byCode = new Map(table.map((r) => [r.code, r]));
  const rightOf = (str) => {
    const k = String(str || '').toLowerCase().slice(0, 3);
    return INST_RIGHTS.includes(k) ? k : 'ucs';
  };
  const covered = (code, right) => (byCode.has(code) ? byCode.get(code)[right] : 0);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return (b) => {
    switch (b.action) {
      case 'getDashboardData': return JSON.parse(JSON.stringify(up.dash));
      case 'searchSheet1Data': {
        const c = String(b.code || '').toLowerCase();
        const nm = String(b.name || '').toLowerCase();
        return { data: table.filter((r) => (!c || r.code.toLowerCase().includes(c)) && (!nm || r.name.toLowerCase().includes(nm))).map((r) => ({ ...r })) };
      }
      case 'searchEquipmentData': {
        const k = String(b.keyword || '').toLowerCase();
        return { data: table.filter((r) => r.name.toLowerCase().includes(k) || r.code.includes(k)).slice(0, 50).map((r) => ({ code: r.code, name: r.name, unitcost: r.ucs, ...Object.fromEntries(INST_RIGHTS.map((x) => [x, r[x]])) })) };
      }
      case 'checkPatientRight': {
        const p = up.patients.find((x) => x.hn === b.hn);
        return { right: p ? p.right : '' };
      }
      case 'analyzeUploadedData': {
        const data = (Array.isArray(b.items) ? b.items : []).map((it) => {
          const right = rightOf(it.rightStr);
          const cu = covered(it.adpCode, right);
          const totalPrice = num(it.qty) * num(it.unitPrice);
          const totalCovered = num(it.qty) * Math.min(num(it.unitPrice), cu);
          return { name: it.name, adpCode: it.adpCode, rightUsed: right.toUpperCase(), qty: num(it.qty), unit: it.unit, unitPrice: num(it.unitPrice), coveredUnitPrice: cu, totalPrice, totalCovered, excess: totalPrice - totalCovered };
        });
        const sum = (k) => data.reduce((a, r) => a + r[k], 0);
        return { data, summary: { totalCost: sum('totalPrice'), totalCovered: sum('totalCovered'), totalExcess: sum('excess') } };
      }
      case 'analyzeBatchData': {
        const data = (Array.isArray(b.patients) ? b.patients : []).map((p) => {
          const right = rightOf(p.rightStr);
          const devices = (Array.isArray(p.devices) ? p.devices : []).map((d) => {
            const cu = covered(d.adpCode, right);
            const isMismatch = num(d.unitPrice) > cu;
            const totalCovered = num(d.qty) * Math.min(num(d.unitPrice), cu);
            return { name: d.name, adpCode: d.adpCode, qty: num(d.qty), unitPrice: num(d.unitPrice), totalPrice: num(d.totalPrice), coveredUnitPrice: cu, isMismatch, excess: num(d.totalPrice) - totalCovered };
          });
          const mismatchCount = devices.filter((d) => d.isMismatch).length;
          const sum = (k) => devices.reduce((a, d) => a + d[k], 0);
          return {
            an: p.an, hn: p.hn, date: p.date, rightStr: p.rightStr, mappedRight: right.toUpperCase(), totalClaim: num(p.totalClaim),
            status: mismatchCount > 0 ? 'ผิดปกติ' : 'ปกติ', mismatchCount, isPorRorBor: p.isPorRorBor === true, devices,
            totalCost: sum('totalPrice'), totalCovered: sum('totalPrice') - sum('excess'), totalExcess: sum('excess'),
          };
        });
        return { data };
      }
      case 'analyzeAnomalyWithAI': return { result: 'ผลวิเคราะห์ตัวอย่าง (ข้อมูลทดลอง)\n1. ราคาที่เบิกสูงกว่าราคาอ้างอิงของสิทธิ\n2. ควรตรวจรหัส ADP และจำนวนที่ใช้\n3. ตรวจเอกสารประกอบก่อนส่งเบิก' };
      case 'generateAIResponse': return { result: 'สรุปการตรวจรายเดือน (ข้อมูลทดลอง)\n- รายที่ผิดปกติควรตรวจซ้ำก่อนส่งเบิก\n- ตรวจสิทธิและราคาอ้างอิงให้ตรงกัน' };
      case 'updateSheet1Prices': {
        const rights = (Array.isArray(b.rights) ? b.rights : []).filter((r) => INST_RIGHTS.includes(r));
        for (const u of Array.isArray(b.updates) ? b.updates : []) {
          const row = byCode.get(u.code);
          if (row) for (const r of rights) row[r] = u.newPrice;
        }
        return { success: true };
      }
      default: return { error: 'unknown action' };
    }
  };
}

// ---- Synthetic NHSO billing (BILL): FY 2570, Oct 69 - Mar 70 filled, later months not yet reported ----
export const BILL_DEV_GEMINI_KEY = 'dev-placeholder-not-a-key'; // dev server only
const BILL_MONTHS = ['ต.ค. 69', 'พ.ย. 69', 'ธ.ค. 69', 'ม.ค. 70', 'ก.พ. 70', 'มี.ค. 70'];
const BILL_FUNDS = [
  ['OP', 'ผู้ป่วยนอก (OP)'], ['IP', 'ผู้ป่วยใน (IP)'], ['PP', 'ส่งเสริมป้องกัน (PP)'], ['HD', 'ล้างไต (HD)'],
  ['TTM', 'แพทย์แผนไทย (TTM)'], ['LGO', 'อปท. (LGO)'], ['RH', 'ฟื้นฟูสมรรถภาพ (RH)'], ['CR', 'บริการเฉพาะ (CR)'],
  ['INVS', 'งบลงทุน (INVS)'], ['DMHT', 'เบาหวานความดัน (DMHT)'], ['PH', 'ปฐมภูมิเพิ่มเติม (PH)'], ['HIV', 'เอชไอวี (HIV)'],
];
const BILL_EMPTY_SUM = { totalAmount: 0, totalNet: 0, totalDeferred: 0, totalDeducted: 0, totalRecords: 0, heldPending: 0, heldPendingCount: 0, heldReleased: 0 };

export function makeBillUpstream({ seed = 1 } = {}) {
  const rnd = mulberry32(seed * 7919 + 31);
  const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const money = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 100) / 100;
  const sum = (rows, k) => Math.round(rows.reduce((a, r) => a + r[k], 0) * 100) / 100;
  const monthly = (make) => BILL_MONTHS.map((month, i) => ({ month, ...make(i) }));

  const fundBase = BILL_FUNDS.map(([code], j) => ({ code, base: 60000 + j * 45000 }));
  const byMonth = monthly(() => ({}));
  const byFund = BILL_FUNDS.map(([code, name]) => ({ code, name, count: 0, amount: 0, net: 0 }));
  byMonth.forEach((m) => {
    m.byFund = {};
    fundBase.forEach(({ code, base }, j) => {
      const v = Math.round(base * (0.8 + rnd() * 0.5));
      m.byFund[code] = v;
      byFund[j].amount += v;
      byFund[j].count += int(8, 60);
    });
    m.amount = Object.values(m.byFund).reduce((a, b) => a + b, 0);
    m.deferred = Math.round(m.amount * 0.03);
    m.deducted = Math.round(m.amount * 0.02);
    m.net = m.amount - m.deferred - m.deducted;
    m.remain = Math.round(m.net * 0.1);
  });
  byFund.forEach((f) => {
    f.net = Math.round(f.amount * 0.95);
    f.totalAmt = f.amount;
    f.totalNet = f.net;
    f.records = f.count;
    f.remain = Math.round(f.net * 0.1);
  });
  const smt = {
    summary: {
      totalAmount: sum(byMonth, 'amount'), totalNet: sum(byMonth, 'net'), totalDeferred: sum(byMonth, 'deferred'),
      totalDeducted: sum(byMonth, 'deducted'), totalRecords: byFund.reduce((a, f) => a + f.records, 0),
      heldPending: 120000, heldPendingCount: 14, heldReleased: 80000,
    },
    byFund,
    byMonth,
    quality: {
      duplicateRows: [{ row: 12, fund: 'OP', note: 'แถวซ้ำทดสอบ' }, { row: 40, fund: 'IP', note: 'แถวซ้ำทดสอบ' }],
      duplicateNet: 2345.5,
      codeFixedItems: [{ row: 7, note: 'แก้รหัสทดสอบ' }],
    },
  };

  const op = monthly(() => {
    const totalCases = int(900, 1400);
    const notPassed = int(10, 60);
    return { totalCases, passed: totalCases - notPassed, notPassed, opaeComp: money(20000, 40000), erComp: money(15000, 30000), ucepTotal: money(8000, 20000), ucepOpComp: money(4000, 9000), ucepIpComp: money(4000, 9000), ambulComp: money(3000, 9000), walkinTotal: money(5000, 15000), ttmComp: money(4000, 12000), pcTotal: money(10000, 25000), prosTotal: money(6000, 15000), thalassemia: money(2000, 8000), rh: money(30000, 60000) };
  });
  const opSum = { totalCases: sum(op, 'totalCases'), totalPassed: sum(op, 'passed'), totalNotPassed: sum(op, 'notPassed'), totalOpae: sum(op, 'opaeComp'), totalEr: sum(op, 'erComp'), totalUcep: sum(op, 'ucepTotal'), totalAmbul: sum(op, 'ambulComp'), totalWalkin: sum(op, 'walkinTotal'), totalTtm: sum(op, 'ttmComp'), totalPc: sum(op, 'pcTotal'), totalPros: sum(op, 'prosTotal'), totalTlm: sum(op, 'thalassemia') };

  const ip = monthly(() => {
    const totalCases = int(150, 260);
    const notPassed = int(2, 15);
    const compBeforeCut = money(900000, 1600000);
    const laborCut = money(10000, 40000);
    return { totalCases, passed: totalCases - notPassed, notPassed, pctNotPassed: Math.round(notPassed / totalCases * 1000) / 10, sumAdjRW: money(180, 330), compBeforeCut, laborCut, compAfterCut: Math.round((compBeforeCut - laborCut) * 100) / 100, baseRate: 8350 };
  });
  const ipSum = { totalCases: sum(ip, 'totalCases'), totalPassed: sum(ip, 'passed'), totalNotPassed: sum(ip, 'notPassed'), totalAdjRW: sum(ip, 'sumAdjRW'), totalCompBefore: sum(ip, 'compBeforeCut'), totalLaborCut: sum(ip, 'laborCut'), totalCompAfter: sum(ip, 'compAfterCut') };

  const ancCnt = ['familyCnt', 'prtCnt', 'ironCnt', 'dentalCnt', 'scanCnt', 'ancCnt', 'labCnt', 'labPreCnt', 'postnatalCnt'];
  const ancComp = ['familyComp', 'prtComp', 'ironComp', 'dentalComp', 'scanComp', 'ancComp', 'labComp', 'postnatalComp'];
  const anc = monthly(() => {
    const r = {};
    ancCnt.forEach((k) => { r[k] = int(5, 40); });
    ancComp.forEach((k) => { r[k] = money(2000, 12000); });
    r.totalAll = Math.round(ancComp.reduce((a, k) => a + r[k], 0) * 100) / 100;
    return r;
  });
  const ancSum = { totalFamily: sum(anc, 'familyComp'), totalPrt: sum(anc, 'prtComp'), totalIron: sum(anc, 'ironComp'), totalDental: sum(anc, 'dentalComp'), totalScan: sum(anc, 'scanComp'), totalAnc: sum(anc, 'ancComp'), totalLab: sum(anc, 'labComp'), totalLabPre: sum(anc, 'labPreCnt'), totalPostnatal: sum(anc, 'postnatalComp'), totalAll: sum(anc, 'totalAll') };

  const opIp = (withTotalRow) => {
    const months = monthly(() => {
      const r = { opCnt: int(20, 90), opComp: money(20000, 90000), ipCnt: int(3, 20), ipComp: money(40000, 200000) };
      r.total = Math.round((r.opComp + r.ipComp) * 100) / 100;
      return r;
    });
    const summary = { totalOpCnt: sum(months, 'opCnt'), totalOpComp: sum(months, 'opComp'), totalIpCnt: sum(months, 'ipCnt'), totalIpComp: sum(months, 'ipComp'), totalAll: sum(months, 'total') };
    if (withTotalRow) months.push({ month: 'รวม', opCnt: summary.totalOpCnt, opComp: summary.totalOpComp, ipCnt: summary.totalIpCnt, ipComp: summary.totalIpComp, total: summary.totalAll });
    return { summary, months };
  };

  const telemedMonths = monthly(() => ({ count: int(30, 120), comp: money(9000, 36000) }));
  const rhMonths = monthly(() => ({ comp: money(30000, 60000) }));
  const hcMonths = monthly(() => {
    const r = { strokeCnt: int(1, 6), strokeComp: money(20000, 90000), stemiCnt: int(0, 4), stemiComp: money(15000, 80000) };
    r.total = Math.round((r.strokeComp + r.stemiComp) * 100) / 100;
    return r;
  });
  const ofMonths = monthly(() => {
    const r = { sso: money(100000, 300000), prb: money(20000, 80000), bkk: money(10000, 50000), bmta: money(5000, 30000), teacher: money(8000, 40000), srt: money(3000, 20000) };
    r.total = Math.round(Object.values(r).reduce((a, b) => a + b, 0) * 100) / 100;
    return r;
  });
  const ktpItems = [['KTP01', 'บริการทดสอบ KTP รายการ 1'], ['KTP02', 'บริการทดสอบ KTP รายการ 2'], ['KTP03', 'บริการทดสอบ KTP รายการ 3']].map(([code, name]) => ({ code, name, count: int(10, 90), comp: money(8000, 60000) }));
  const mophItems = [['MORPROM_DM', 'รายการทดสอบ MOPH เบาหวาน'], ['MORPROM_HT', 'รายการทดสอบ MOPH ความดัน'], ['MORPROM_VAC', 'รายการทดสอบ MOPH วัคซีน']].map(([code, name]) => ({ code, name, count: int(10, 90), comp: money(8000, 60000) }));
  const claim = (items) => ({ summary: { totalComp: sum(items, 'comp'), totalCount: sum(items, 'count'), totalItems: items.length }, items });
  const kidneyItems = [['HD01', 'ล้างไตทดสอบ รายการ 1'], ['HD02', 'ล้างไตทดสอบ รายการ 2']].map(([code, name]) => ({ code, name, count: int(10, 60), comp: money(30000, 120000) }));

  const pivotFunds = BILL_FUNDS.map(([, name], j) => ({ name, amount: byFund[j].amount, count: byFund[j].count }));
  return {
    success: true,
    fiscalYear: 2570,
    timestamp: '2026-12-15T09:00:00.000Z',
    pivot: { funds: pivotFunds, totalAmount: sum(pivotFunds, 'amount') },
    pivotMap: { mappings: BILL_FUNDS.map(([code, name]) => ({ shortCode: code, mainFund: name, subFund: name })) },
    smt,
    op: { summary: opSum, months: op },
    opFixed: { totalIn: 50000, totalOut: 12000, net: 38000, items: [{ month: 'ต.ค. 69', item: 'เหมาจ่ายทดสอบ', amount: 50000, note: 'ข้อมูลทดลอง' }, { month: 'พ.ย. 69', item: 'หักปรับทดสอบ', amount: -12000, note: 'ข้อมูลทดลอง' }] },
    ip: { summary: ipSum, months: ip },
    ipSum: { laborCut68: 15000, laborCutCum: 90000, laborCutRemain: 60000 },
    anc: { summary: ancSum, months: anc },
    ofc: opIp(false),
    lgo: opIp(true),
    telemed: { summary: { totalCount: sum(telemedMonths, 'count'), totalComp: sum(telemedMonths, 'comp') }, months: telemedMonths },
    kidney: { summary: { totalComp: sum(kidneyItems, 'comp'), totalCount: sum(kidneyItems, 'count') }, months: [], items: kidneyItems },
    rh: { summary: { totalComp: sum(rhMonths, 'comp') }, months: rhMonths, source: 'SMT' },
    hcDrug: { summary: { totalAll: sum(hcMonths, 'total'), totalStrokeCnt: sum(hcMonths, 'strokeCnt'), totalStrokeComp: sum(hcMonths, 'strokeComp'), totalStemiCnt: sum(hcMonths, 'stemiCnt'), totalStemiComp: sum(hcMonths, 'stemiComp') }, months: hcMonths },
    otherFunds: { summary: { totalSso: sum(ofMonths, 'sso'), totalPrb: sum(ofMonths, 'prb'), totalBkk: sum(ofMonths, 'bkk'), totalBmta: sum(ofMonths, 'bmta'), totalTeacher: sum(ofMonths, 'teacher'), totalSrt: sum(ofMonths, 'srt'), totalAll: sum(ofMonths, 'total') }, months: ofMonths },
    ktpClaim: claim(ktpItems),
    mophClaim: claim(mophItems),
  };
}

// Dev-only Gemini: a fixed multi-line answer, whatever the prompt is.
export function makeGeminiFake() {
  const text = '[ตัวอย่างจากระบบทดลอง]\nสรุปผู้บริหาร (ข้อมูลสมมติ)\n- ยอดชดเชยรวมเป็นข้อมูลทดลอง ไม่ใช่ตัวเลขจริง\n- กองทุนที่มียอดสูงสุดคือตัวอย่างจากข้อมูลทดลอง\n- ข้อเสนอแนะ: ตรวจเทียบกับข้อมูลจริงก่อนนำไปใช้';
  return () => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }) });
}

function billFakeGet(url, seed) {
  const q = url.indexOf('?') === -1 ? '' : url.slice(url.indexOf('?') + 1);
  const params = new URLSearchParams(q);
  if (params.get('action') !== 'all') return { success: false, error: 'bad action' };
  const fy = Number(params.get('fy'));
  if (fy === 2570) return makeBillUpstream({ seed });
  return { success: true, fiscalYear: fy, smt: { summary: { ...BILL_EMPTY_SUM }, byFund: [], byMonth: [] } };
}

// Legacy-endpoint fake shared by the dev hub and the tests: GET stats / register, POST login + patients.
export function makeLegacyFetch({ tlmUrl, chartUrl, arUrl, instUrl, billUrl, seed = 1 }) {
  const instPost = instUrl ? makeInstPost(seed) : null;
  const chart = makeChartUpstream({ seed });
  const json = (o) => ({ status: 200, text: JSON.stringify(o) });
  const tokens = new Set();
  let issued = 0;
  return (url, init) => {
    if (init && init.method === 'POST') {
      if (instPost && url === instUrl) return json(instPost(init.body && typeof init.body === 'object' ? init.body : {}));
      if (url !== chartUrl) return { status: 404, text: '' };
      const b = init.body && typeof init.body === 'object' ? init.body : {};
      if (b.action === 'login') {
        if (b.username !== CHART_DEV_USER || b.pin !== CHART_DEV_PIN) return json({ status: 'error' });
        issued += 1;
        const token = 'dev-token-' + issued;
        tokens.add(token);
        return json({ status: 'ok', token });
      }
      if (b.action === 'patients') return tokens.has(b.token) ? json({ status: 'ok', rawData: chart.patients }) : json({ status: 'unauthorized' });
      return json({ status: 'error' });
    }
    if (billUrl && (url === billUrl || url.startsWith(billUrl + '?'))) return json(billFakeGet(url, seed));
    if (url === tlmUrl) return json(makeTlmUpstream({ seed }));
    if (url === chartUrl) return json(chart.summary);
    if (url === arUrl) return json(makeArUpstream({ seed }));
    return { status: 404, text: '' };
  };
}

// ---- Synthetic IPD receivables register (the legacy sheet's rows + its MAPPING) for the local dev hub ----
// All invented: AN 99xxxxx (7 digits), HN 99xxxx (6 digits), made-up names. Rows follow the legacy sheet layout that
// web/js/ar/migrate-parse.js reads and its formulas (I = G+H; L, N, R, T as the sheet computes them), so the
// migration compare (verifyRegister) checks IRC's own calculation. The names below equal AR_SETTING_DEFAULTS in Config.js.
export const AR_DEV_CR_RIGHT = 'กองทุนย่อยCENTRAL REIMBURSE';
export const AR_DEV_PRB_RIGHT = '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)';
export const AR_DEV_REG_SHEET = 'ทะเบียนคุมลูกหนี้ '; // trailing space, as the real sheet
const AR_DEV_RIGHTS = [ // [right, group, ar_account, rev_account]
  ['UC ใน จังหวัด', 'UC', '1102.01', '4101.01'], ['UC นอก จังหวัด', 'UC', '1102.01', '4101.01'],
  ['ประกันสังคม', 'SSS', '1102.02', '4101.02'], ['ประกันสังคม กองทุนทดแทน', 'SSS', '1102.02', '4101.02'],
  ['จ่ายตรง กรมบัญชีกลาง', 'จ่ายตรง', '1102.03', '4101.03'], ['จ่ายตรง ตำรวจ', 'จ่ายตรง', '1102.03', '4101.03'],
  ['อปท. เทศบาล', 'อปท.', '1102.04', '4101.04'], ['อปท. อบต.', 'อปท.', '1102.04', '4101.04'],
  [AR_DEV_CR_RIGHT, 'CR', '1102.05', '4101.05'],
  [AR_DEV_PRB_RIGHT, 'อื่น ๆ', '1102.06', '4101.06'], ['ชำระเงินเอง', 'อื่น ๆ', '1102.06', '4101.06'], ['ประกันเอกชน', 'อื่น ๆ', '1102.06', '4101.06'],
];
const AR_DEV_MAIN_RIGHTS = AR_DEV_RIGHTS.filter((r) => r[0] !== AR_DEV_CR_RIGHT && r[0] !== AR_DEV_PRB_RIGHT).map((r) => r[0]);
const AR_DEV_HEAD = ['Key', 'HN', 'ชื่อ-สกุล', 'วันรับรักษา', 'วันจำหน่าย', 'สิทธิรักษา', 'ภาระหนี้', 'ปรับปรุง', 'ภาระหนี้ รอชำระ', 'งวด REP', 'ประมาณการชดเชย',
  'ชดเชยต่ำกว่า', 'ชดเชยสูงกว่า', 'ชดเชยสุทธิ', 'หมายเหตุ', 'วันที่รับเงิน', 'เลขที่ใบเสร็จ', 'รับชำระลูกหนี้', 'หมายเหตุ 2', 'ลูกหนี้คงเหลือ', '', '', '', '', 'กลุ่ม'];

const arSerial = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;

// Four shapes, as the real sheet has: B.E. serial (year 25xx), B.E. text dd/mm/yyyy, C.E. serial with a time fraction.
function arDevDateCell(ymd, mode) {
  const [y, m, d] = ymd.split('-').map(Number);
  if (mode === 2) return arSerial(y, m, d) + 0.4375;
  if (mode === 1 || (m === 2 && d === 29)) return `${pad(d)}/${pad(m)}/${y + 543}`;
  return arSerial(y + 543, m, d);
}

export function makeArIpdDev({ today = '2026-12-15', seed = 11, n = 300 } = {}) {
  const rnd = mulberry32(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const group = Object.fromEntries(AR_DEV_RIGHTS.map((r) => [r[0], r[1]]));
  const mapping = [['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ IPD', 'รายรับ IPD'], ...AR_DEV_RIGHTS.map((r) => r.slice())];
  const registerRows = [['ทะเบียนคุมลูกหนี้ผู้ป่วยใน (ข้อมูลทดลอง)'], [], AR_DEV_HEAD];
  // the sheet's own formulas
  const line = ({ key, hn, name, admit, disch, right, g, h = 0, ref, comp = 0, rcvDate = '', receipt = '', mode }) => {
    const real = ref !== '';
    const due = r2(g + h);
    const high = real ? r2(Math.max(due - comp, 0)) : 0;
    const low = real ? r2(Math.max(comp - due, 0)) : 0;
    const net = r2(due - high);
    const got = receipt !== '' ? net : 0;
    const row = new Array(25).fill('');
    Object.assign(row, {
      0: key, 1: hn, 2: name, 3: arDevDateCell(admit, mode), 4: arDevDateCell(disch, mode), 5: right, 6: g, 7: h, 8: due,
      9: real ? ref : ' รอ REP ', 10: real ? comp : 0, 11: high, 12: low, 13: net,
      15: rcvDate ? arDevDateCell(rcvDate, mode) : '', 16: receipt, 17: got, 19: r2(net - got), 24: group[right],
    });
    return row;
  };
  const ym = (ymd) => ymd.slice(2, 4) + ymd.slice(5, 7);
  for (let i = 1; i <= n; i++) {
    const an = String(9900000 + i);
    const personNo = 1 + Math.floor(rnd() * Math.round(n * 0.8));
    const hn = 990000 + personNo; // a 6-digit number
    const name = `${pick(PREFIXES)} ${pick(SURNAMES)} ${personNo}`;
    const age = Math.floor(rnd() * 424); // days back: about 14 months
    const disch = addDays(today, -age);
    const admit = addDays(disch, -(1 + Math.floor(rnd() * 9)));
    const mode = rnd() < 0.6 ? 0 : rnd() < 0.62 ? 1 : 2;
    const right = pick(AR_DEV_MAIN_RIGHTS);
    const waiting = rnd() < (age < 60 ? 0.55 : 0.07);
    const g = r2((2 + Math.floor(rnd() * 60)) * 500 + (rnd() < 0.3 ? Math.floor(rnd() * 100) / 100 : 0));
    const h = rnd() < 0.2 ? -r2((1 + Math.floor(rnd() * 20)) * 50) : 0;
    const settle = (due) => { // ref, comp, receipt for one row of this case
      if (waiting) return { ref: '' };
      const ref = `R${ym(disch)}-${1 + Math.floor(rnd() * 3)}`;
      const f = rnd() < 0.15 ? 1.06 : rnd() < 0.5 ? 1 : 0.7 + rnd() * 0.3;
      const out = { ref, comp: r2(Math.max(due, 0) * f) };
      if (age > 45 && rnd() < 0.7) {
        out.rcvDate = addDays(disch, Math.min(age, 40 + Math.floor(rnd() * 30)));
        out.receipt = `RC${ym(disch)}${pad(1 + Math.floor(rnd() * 99))}`;
      }
      return out;
    };
    const base = { admit, disch, mode };
    const asNumber = i % 3 === 0; // some keys and HNs are numeric cells, others text
    registerRows.push(line({ ...base, key: asNumber ? Number(an) : an, hn: i % 2 ? hn : String(hn), name, right, g, h, ...settle(g + h) }));
    const cr = i % 97 === 5 ? 'split' : i % 8 === 0 ? 'row' : '';
    if (cr) {
      const cg = r2((1 + Math.floor(rnd() * 6)) * 1000);
      const key = cr === 'split' ? `${an}  ${disch.slice(8)}/${disch.slice(5, 7)}/${Number(disch.slice(0, 4)) + 543}-1` : `${an}  ${disch.slice(8)}/${disch.slice(5, 7)}/${Number(disch.slice(0, 4)) + 543}`;
      registerRows.push(line({ ...base, key, hn: '', name, right: AR_DEV_CR_RIGHT, g: cg, ...settle(cg) }));
    }
    let nextSplit = 1;
    if (i % 17 === 3) { // PRB split: waiting for the payer most of the time
      const pg = r2((2 + Math.floor(rnd() * 8)) * 1000);
      registerRows.push(line({ ...base, key: `${an}-${nextSplit++}`, hn, name, right: AR_DEV_PRB_RIGHT, g: pg, ...(rnd() < 0.7 ? { ref: '' } : settle(pg)) }));
    }
    if (i % 13 === 4) { // EXTRA split with another right
      const eg = r2((1 + Math.floor(rnd() * 4)) * 1000);
      registerRows.push(line({ ...base, key: `${an}-${nextSplit++}`, hn, name, right: pick(AR_DEV_MAIN_RIGHTS), g: eg, ...settle(eg) }));
    }
  }
  registerRows.push([]);
  registerRows.push(['', '', 'รวม']);
  return { mapping, registerRows };
}

// The workbook model parseMapping / parseRegister read (same shape as web/js/dmis/xlsx-model.js).
export function arIpdDevModel(dev) {
  return {
    sheetNames: [AR_DEV_REG_SHEET, 'MAPPING'],
    sheets: { [AR_DEV_REG_SHEET]: { rows: dev.registerRows, merges: [] }, MAPPING: { rows: dev.mapping, merges: [] } },
  };
}

// ---- Synthetic OPD UC receivables register (a legacy OPD sheet's rows + its MAPPING) for the local dev hub ----
// All invented: HN 99xxxx, VN 12 digits starting 69 (yymmddhhmmss, B.E. year), made-up names. The sheet's computed
// columns follow the OPD rule (dec = REP ? max(due-comp,0) : 0, inc = REP ? max(comp-due,0) : 0, net = due-dec+inc,
// received = net with a receipt), so the migration compare (arOpdDevSpec) checks IRC's own calculation.
export const AR_OPD_DEV_REG_SHEET = 'ทะเบียน OPD UC';
const AR_OPD_DEV_RIGHTS = [ // [right, group, ar_account, rev_account]
  ['UC ใน จังหวัด', 'UC', '1102.11', '4101.11'], ['UC นอก จังหวัด', 'UC', '1102.11', '4101.11'],
  ['UC ต่างด้าว', 'UC-ต่างด้าว', '1102.12', '4101.12'], [AR_DEV_CR_RIGHT, 'CR', '1102.05', '4101.05'],
];
// Synthetic rights of the other OPD registers: no name repeats across registers or with OPD UC (the save rule refuses it).
export const AR_OPD_OTHER_DEV_RIGHTS = {
  OPD_OFC: [['จ่ายตรง ข้าราชการ', 'OFC', '1102.21', '4101.21'], ['จ่ายตรง ข้าราชการบำนาญ', 'OFC', '1102.21', '4101.21'], ['จ่ายตรง เบิกต้นสังกัด', 'OFC-ต้นสังกัด', '1102.22', '4101.22']],
  OPD_LGO: [['อปท. เทศบาล', 'LGO', '1102.31', '4101.31'], ['อปท. อบต.', 'LGO', '1102.31', '4101.31'], ['กทม. ข้าราชการ', 'BMA', '1102.32', '4101.32']],
  OPD_SSS: [['ประกันสังคม กรณีทั่วไป', 'SSS', '1102.41', '4101.41'], ['ประกันสังคม อุบัติเหตุ', 'SSS', '1102.41', '4101.41']],
  OPD_OTH: [['พรบ. รถ', 'OTH-พรบ', '1102.51', '4101.51'], ['ชำระเงินเอง แปลงยอด', 'OTH', '1102.52', '4101.52']],
};
const AR_OPD_DEV_HEAD = ['VN', 'HN', 'ชื่อ-สกุล', 'วันที่รับบริการ', 'เวลา', 'สิทธิ', 'ภาระหนี้', 'ปรับปรุง', 'ภาระหนี้รวม', 'งวด REP', 'ชดเชย',
  'ปรับปรุงลดลูกหนี้', 'ปรับปรุงเพิ่มรายได้และลูกหนี้', 'ลูกหนี้สุทธิ', 'วันที่รับเงิน', 'เลขที่ใบเสร็จ', 'รับชำระ', 'คงเหลือ', 'กลุ่ม'];

// The MIGRATE column template that reads the sheet above (each field one column name).
export const arOpdDevSpec = {
  type: 'MIGRATE', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, vn: 'VN', name: 'ชื่อ-สกุล', right: 'สิทธิ',
  setup: 'ภาระหนี้', adj: 'ปรับปรุง', ref: 'งวด REP', comp: 'ชดเชย', received: 'วันที่รับเงิน', receipt: 'เลขที่ใบเสร็จ',
  due: 'ภาระหนี้รวม', net: 'ลูกหนี้สุทธิ', paidAmt: 'รับชำระ', outstanding: 'คงเหลือ',
};

export function makeArOpdDev({ today = '2026-12-15', seed = 21, n = 400, rights = AR_OPD_DEV_RIGHTS, cr = true, title = 'ทะเบียนคุมลูกหนี้ผู้ป่วยนอก UC (ข้อมูลทดลอง)' } = {}) {
  const mainRights = rights.filter((r) => r[0] !== AR_DEV_CR_RIGHT).map((r) => r[0]);
  const rnd = mulberry32(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const mapping = [['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ OPD', 'รายรับ OPD'], ...rights.map((r) => r.slice())];
  const group = Object.fromEntries(rights.map((r) => [r[0], r[1]]));
  const registerRows = [[title], [], AR_OPD_DEV_HEAD];
  const vnOf = (ymd, hh, mm) => String(Number(ymd.slice(0, 4)) + 543).slice(2) + ymd.slice(5, 7) + ymd.slice(8, 10) + pad(hh) + pad(mm) + pad(Math.floor(rnd() * 60));
  // date shapes: B.E. serial, B.E. text dd/mm/yyyy; time shapes: 'HH:MM' text, Excel day fraction, 'H.MM' text
  const dateCell = (ymd, mode) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return mode === 1 ? `${pad(d)}/${pad(m)}/${y + 543}` : arSerial(y + 543, m, d);
  };
  const timeCell = (hh, mm, mode) => (mode === 0 ? `${pad(hh)}:${pad(mm)}` : mode === 1 ? Math.round(((hh * 60 + mm) / 1440) * 1e6) / 1e6 : `${hh}.${pad(mm)}`);
  const line = ({ vn, hn, name, ymd, hh, mm, right, setup, adj = 0, ref = '', comp = 0, rcvDate = '', receipt = '', dm, tm }) => {
    const real = ref !== '';
    const due = r2(setup + adj);
    const dec = real ? r2(Math.max(due - comp, 0)) : 0;
    const inc = real ? r2(Math.max(comp - due, 0)) : 0;
    const net = r2(due - dec + inc);
    const got = receipt !== '' ? net : 0;
    return [vn, hn, name, dateCell(ymd, dm), timeCell(hh, mm, tm), right, setup, adj, due, real ? ref : ' รอ REP ', real ? comp : 0, dec, inc, net,
      rcvDate ? dateCell(rcvDate, dm) : '', receipt, got, r2(net - got), group[right]];
  };
  const ym = (ymd) => ymd.slice(2, 4) + ymd.slice(5, 7);
  for (let i = 1; i <= n; i++) {
    const personNo = 1 + Math.floor(rnd() * Math.round(n * 0.7));
    const hn = 990000 + personNo;
    const name = `${pick(PREFIXES)} ${pick(SURNAMES)} ${personNo}`;
    const age = Math.floor(rnd() * 270); // days back: about 9 months
    const ymd = addDays(today, -age);
    const dm = rnd() < 0.6 ? 0 : 1;
    const tm = Math.floor(rnd() * 3);
    const right = pick(mainRights);
    const waiting = rnd() < (age < 30 ? 0.6 : 0.08);
    const settle = (due) => {
      if (waiting) return { ref: '' };
      const f = rnd() < 0.2 ? 1.08 : rnd() < 0.45 ? 1 : 0.6 + rnd() * 0.4; // comp above, equal to or below the due
      const out = { ref: `R${ym(ymd)}-${1 + Math.floor(rnd() * 3)}`, comp: r2(Math.max(due, 0) * f) };
      if (age > 30 && rnd() < 0.7) {
        out.rcvDate = addDays(ymd, Math.min(age, 25 + Math.floor(rnd() * 25)));
        out.receipt = `RC${ym(ymd)}${pad(1 + Math.floor(rnd() * 99))}`;
      }
      return out;
    };
    const visit = (hh, mm, extra = {}) => {
      const setup = r2((1 + Math.floor(rnd() * 30)) * 100 + (rnd() < 0.3 ? Math.floor(rnd() * 100) / 100 : 0));
      const adj = rnd() < 0.1 ? -r2((1 + Math.floor(rnd() * 5)) * 20) : 0;
      registerRows.push(line({ vn: vnOf(ymd, hh, mm), hn: String(hn), name, ymd, hh, mm, right, setup, adj, dm, tm, ...settle(setup + adj), ...extra }));
      return setup;
    };
    const hh = 7 + Math.floor(rnd() * 9);
    const mm = Math.floor(rnd() * 60);
    visit(hh, mm);
    if (i % 11 === 0) visit(hh + 1 + Math.floor(rnd() * 2), mm); // the same HN again that day, at another time
    if (cr && i % 7 === 2) { // a CR row on the visit: same HN, date and time, its own right
      const cg = r2((1 + Math.floor(rnd() * 5)) * 200);
      registerRows.push(line({ vn: vnOf(ymd, hh, mm), hn: String(hn), name, ymd, hh, mm, right: AR_DEV_CR_RIGHT, setup: cg, dm, tm, ...settle(cg) }));
    }
  }
  registerRows.push([]);
  registerRows.push(['', '', 'รวม']);
  return { mapping, registerRows };
}

export function arOpdDevModel(dev, sheetName = AR_OPD_DEV_REG_SHEET) {
  return {
    sheetNames: [sheetName, 'MAPPING'],
    sheets: { [sheetName]: { rows: dev.registerRows, merges: [] }, MAPPING: { rows: dev.mapping, merges: [] } },
  };
}
