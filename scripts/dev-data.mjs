// 100% synthetic TLM upstream payload for the local dev hub. Deterministic per seed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BH, visit, stmRow, cid13 } from '../tests/helpers/pp-data.js';
import { importRep, loginAs, call } from '../tests/helpers/dmis.js';
import { plain } from '../tests/helpers/gas.js';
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
    // FY 2568, 2569 and (Oct-Dec only) 2570, like the real register; some months are CE date cells and two are
    // empty date cells (Sheets' zero date), as the real เดือนตั้งหนี้ column has them.
    const fy = i % 5 === 0 ? 2568 : i % 5 === 1 && month >= 10 ? 2570 : 2569;
    const year = month >= 10 ? fy - 1 : fy;
    const md = i % 41 === 13 ? '12/1899' : i % 9 === 4 ? `${pad(month, 2)}/${year - 543}` : `${month}/${year}`;
    rows.push([
      `${pick(PREFIXES)} ${pick(SURNAMES)} ลูกหนี้ที่${i}`, '99' + pad(i, 6), 'AN99' + pad(i, 6), pick(AR_FUNDS),
      db, cp, pd, cp - pd, md, st, ag, pick(AR_CLAIM),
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
  // JSON mode (execAnalysis) gets a synthetic structured answer; every other request keeps the plain text.
  const json = {
    executiveSummary: '[ตัวอย่างจากระบบทดลอง] สรุปภาพรวมผู้บริหารจากข้อมูลสมมติ ไม่ใช่ตัวเลขจริง',
    overallStatus: 'yellow',
    overallStatusText: 'ควรติดตาม (ข้อมูลทดลอง)',
    scorePercent: 68,
    anomalies: [
      { level: 'medium', title: 'ตัวอย่างข้อสังเกตที่ 1', description: 'ข้อความสังเคราะห์สำหรับทดสอบหน้าจอ', recommendation: 'ตรวจเทียบกับข้อมูลจริงก่อนนำไปใช้' },
      { level: 'info', title: 'ตัวอย่างข้อสังเกตที่ 2', description: 'ข้อความสังเคราะห์สำหรับทดสอบหน้าจอ', recommendation: 'ไม่ต้องดำเนินการ' },
    ],
    strengths: ['จุดแข็งตัวอย่างข้อ 1', 'จุดแข็งตัวอย่างข้อ 2'],
    risks: ['ความเสี่ยงตัวอย่างข้อ 1', 'ความเสี่ยงตัวอย่างข้อ 2', 'ความเสี่ยงตัวอย่างข้อ 3'],
    recommendations: ['ข้อเสนอแนะตัวอย่างข้อ 1', 'ข้อเสนอแนะตัวอย่างข้อ 2'],
    // fields of the dashboard analysis (dashAnalysis)
    summary: '[ตัวอย่างจากระบบทดลอง] สรุปภาพรวมของแดชบอร์ดจากข้อมูลสมมติ ไม่ใช่ตัวเลขจริง',
    status: 'yellow',
    statusText: 'ควรติดตาม (ข้อมูลทดลอง)',
    findings: [
      { level: 'medium', title: '[ตัวอย่างจากระบบทดลอง] ข้อสังเกตที่ 1', detail: 'ข้อความสังเคราะห์สำหรับทดสอบหน้าจอ', action: 'ตรวจเทียบกับข้อมูลจริงก่อนนำไปใช้' },
      { level: 'info', title: '[ตัวอย่างจากระบบทดลอง] ข้อสังเกตที่ 2', detail: 'ข้อความสังเคราะห์สำหรับทดสอบหน้าจอ', action: 'ไม่ต้องดำเนินการ' },
    ],
    reportText: ['[ตัวอย่างจากระบบทดลอง] ย่อหน้าตัวอย่างของรายงานจากข้อมูลสมมติ', '[ตัวอย่างจากระบบทดลอง] ย่อหน้าที่สองของรายงานตัวอย่าง'],
  };
  const ok = (t) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(t) }] }, finishReason: 'STOP' }] }) });
  return (url, body) => {
    const isJson = !!(body && body.generationConfig && body.generationConfig.responseMimeType === 'application/json');
    if (isJson) {
      // IRIS help bot: route step picks topic `start` + the first criteria section id shown in the prompt; answer step cites start card 0.
      const prompt = String(body.contents && body.contents[0] && body.contents[0].parts && body.contents[0].parts[0] && body.contents[0].parts[0].text || '');
      if (prompt.startsWith('IRIS-STEP: route')) {
        const m = /^- ([a-z0-9-]+:[^\s|]+) \|/m.exec(prompt);
        return ok({ topics: ['start'], sections: m ? [m[1]] : [], offTopic: false });
      }
      if (prompt.startsWith('IRIS-STEP: answer')) {
        return ok({ found: true, answer: '[ตัวอย่างจากระบบทดลอง] เข้าสู่ระบบด้วยชื่อผู้ใช้และรหัส PIN ของคุณที่หน้าแรกค่ะ', sources: [{ kind: 'manual', topic: 'start', card: 0 }] });
      }
    }
    const t = isJson ? JSON.stringify(json) : text;
    return { status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] }, finishReason: 'STOP' }] }) };
  };
}

// Serves web/kb/*.json for URLs under `base` (dev help bot knowledge base); every other URL goes to `inner`.
const KB_DIR_DEFAULT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/kb');
export function makeKbFetch(base, inner, dir = KB_DIR_DEFAULT) {
  return (url, init) => {
    const u = String(url);
    if (!u.startsWith(base)) return inner(url, init);
    const name = u.slice(base.length);
    if (!/^[a-z0-9-]+\.json$/.test(name)) return { status: 404, text: '' };
    try { return { status: 200, text: fs.readFileSync(path.join(dir, name), 'utf8') }; } catch { return { status: 404, text: '' }; }
  };
}

function billFakeGet(url, seed) {
  const q = url.indexOf('?') === -1 ? '' : url.slice(url.indexOf('?') + 1);
  const params = new URLSearchParams(q);
  if (params.get('action') !== 'all') return { success: false, error: 'bad action' };
  const fy = Number(params.get('fy'));
  if (fy === 2570) return makeBillUpstream({ seed });
  return { success: true, fiscalYear: fy, smt: { summary: { ...BILL_EMPTY_SUM }, byFund: [], byMonth: [] } };
}

// ---- Synthetic DATA70 (FIN): FY 2570, Oct 69 - Mar 70 filled, later months not yet reported ----
const D70_LABELS = ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69', 'ม.ค.70', 'ก.พ.70', 'มี.ค.70', 'เม.ย.70', 'พ.ค.70', 'มิ.ย.70', 'ก.ค.70', 'ส.ค.70', 'ก.ย.70'];
const D70_FILLED = 6;
// [name, planMonthly baht]; group order matters: income items, then expense items.
const D70_INCOME = [
  ['รายรับค่ารักษาพยาบาล UC สำหรับโครงการสุขภาพถ้วนหน้า', 10e6],
  ['รายรับค่ารักษาเบิกจ่ายตรงกรมบัญชีกลาง', 3e6],
  ['รายรับประกันสังคม', 1e6],
  ['รายรับค่ารักษาแรงงานต่างด้าว', 0.4e6],
  ['รายรับเงินบริจาค', 0.1e6],
  ['ดอกเบี้ยเงินฝาก', 0.05e6],
  ['รายรับเงินอุดหนุน', 0.2e6],
];
const D70_EXPENSE = [
  ['ค่าจ้างลูกจ้างชั่วคราว', 2e6],
  ['ค่าตอบแทนเวรผลัด', 1.5e6],
  ['ค่าล่วงเวลา', 0.6e6],
  ['ค่ายา', 4e6],
  ['ค่าวัสดุการแพทย์', 1e6],
  ['ค่าสาธารณูปโภค', 0.5e6],
  ['ค่าครุภัณฑ์', 0.5e6],
  ['ค่าสิ่งก่อสร้าง', 0.3e6],
  ['ค่าเสื่อมราคา', 0.2e6],
  ['ค่าใช้จ่ายอื่น', 0.2e6],
  ['ค่าธรรมเนียมธนาคาร', 0.05e6],
  ['ค่าประกันภัย', 0.1e6],
];

// [code, name, unit, criteria, maxScore, make(rnd) -> actual]. Headers (1.1, 1.3.1, 1.3.3, ...) carry no score.
const TPS_DEV_ROWS = [
  ['1.1', 'การบริหารแผน Planfin'],
  ['1.1.1', 'มิติรายได้', '%', '±5%', 1, (n) => n(-6, 6)],
  ['1.1.2', 'มิติค่าใช้จ่าย', '%', '±5%', 1, (n) => n(-6, 6)],
  ['1.2.1', 'ระยะเวลาชำระเจ้าหนี้การค้า', 'วัน', '≤ 90 วัน', 1, (n) => n(60, 130)],
  ['1.2.2', 'ระยะเรียกเก็บหนี้สิทธิ UC', 'วัน', '≤ 60 วัน', 0.5, (n) => n(30, 80)],
  ['1.2.3', 'ระยะเรียกเก็บหนี้สิทธิ OFC', 'วัน', '≤ 60 วัน', 0.5, (n) => n(30, 80)],
  ['1.2.4', 'การบริหารสินค้าคงคลัง', 'วัน', '≤ 60 วัน', 1, (n) => n(30, 80)],
  ['1.3.1', 'การบริหารต้นทุนและค่าใช้จ่าย'],
  ['1.3.1.1', 'OPD Unit Cost', 'บาท/ครั้ง', 'ค่ากลาง 1,010', 1, (n) => n(950, 1100)],
  ['1.3.1.2', 'IPD Unit Cost', 'บาท/AdjRW', 'ค่ากลาง 16,120', 1, (n) => n(14000, 17500)],
  ['1.3.1.3', 'LC ค่าแรงบุคลากร', '%', 'ค่ากลาง 49.09', 0, (n) => n(40, 55)],
  ['1.3.2', 'งบทดลองผ่านการตรวจ', 'คะแนน', 'ผ่าน', 1, (n) => n(250, 320)],
  ['1.3.3', 'ผลผลิต (PRODUCTIVITY)'],
  ['1.3.3.1', 'อัตราครองเตียง', '%', '≥ 80%', 1, (n) => n(70, 100)],
  ['1.3.3.2', 'SumAdjRW', '', 'ผ่านเกณฑ์', 1, (n) => n(3000, 4200)],
  ['2.1.1', 'Operating Margin', '%', '≥ ค่ากลาง 17.83', 1, (n) => n(8, 22)],
  ['2.1.2', 'ROA', '%', '≥ ค่ากลาง 3.02', 1, (n) => n(1, 6)],
  ['2.1.3', 'EBITDA', 'ล้านบาท', '≥ 0', 1, (n) => n(-3, 16)],
  ['2.2.1', 'NWC', 'ล้านบาท', '≥ 0', 1, (n) => n(-3, 12)],
  ['2.2.2', 'Cash Ratio', 'เท่า', '≥ 0.8', 1, (n) => n(0.2, 1.1)],
  ['2.2.3', 'ทุนสำรองสุทธิ', 'ล้านบาท', '≥ 0', 0, (n) => n(-4, 6)],
];

function makeTpsDev_(rnd) {
  const num = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 100) / 100;
  const indicators = TPS_DEV_ROWS.map(([code, name, unit, criteria, maxScore, make]) => {
    if (!make) return { code, name: code + ' ' + name, unit: '', criteria: '', actual: null, score: null, maxScore: null, result: '' };
    const pick = rnd();
    const score = maxScore === 0 ? 0 : pick < 0.6 ? maxScore : maxScore === 1 && pick < 0.8 ? 0.5 : 0;
    return { code, name, unit, criteria, actual: make(num), score, maxScore, result: maxScore === 0 ? '' : score >= maxScore ? 'ผ่าน' : 'ไม่ผ่าน' };
  });
  const scored = () => indicators.filter((i) => i.maxScore === 1);
  const total = () => Math.round(indicators.reduce((a, i) => a + (i.score || 0), 0) * 100) / 100;
  // The grade table covers exactly 7.5 in no row, so never produce it.
  if (total() === 7.5) { const t = scored()[0]; t.score = t.score === 1 ? 0 : 1; }
  const totalScore = total();
  const grade = totalScore > 12 ? 'A' : totalScore > 10.5 ? 'B' : totalScore > 9 ? 'C' : totalScore > 7.5 ? 'D' : 'F';
  return {
    fy: 2570, period: 'Q2/2570 (ม.ค.–มี.ค. 70)', quarter: 2, monthsFilled: D70_FILLED, warnings: [],
    summary: { totalScore, totalMax: 15, grade }, indicators,
  };
}

function makeRiskDev_(rnd) {
  const r2 = (x) => Math.round(x * 100) / 100;
  const monthly = D70_LABELS.map((month, i) => {
    if (i >= D70_FILLED) return { month, currentRatio: 0, quickRatio: 0, cashRatio: 0, nwc: 0, niDep: 0, ebitda: 0, netCash: 0, riskScore: 0 };
    const cr = r2(0.9 + rnd() * 0.7);
    return {
      month, currentRatio: cr, quickRatio: r2(cr * 0.75), cashRatio: r2(cr * 0.3), nwc: r2(-5 + rnd() * 25),
      niDep: r2(5 + rnd() * 20), ebitda: r2(8 + rnd() * 15), netCash: r2(-70 + rnd() * 30), riskScore: 2 + Math.floor(rnd() * 4),
    };
  });
  const annual = [2562, 2563, 2564, 2565, 2566, 2567, 2568, 2569].map((year) => {
    const cr = r2(0.8 + rnd() * 0.9);
    return { year, currentRatio: cr, quickRatio: r2(cr * 0.75), cashRatio: r2(cr * 0.3), riskScore: 1 + Math.floor(rnd() * 6) };
  });
  return { fy: 2570, period: 'ต.ค. 69 – มี.ค. 70', warnings: [], monthly, annual };
}

function makeUcDev_(rnd) {
  const row = (A, B, C, opdCost, opdMean, ipdCost, ipdMean) => {
    const visits = 500 + Math.floor(rnd() * 60000), adj = Math.round((50 + rnd() * 4000) * 100) / 100;
    return { A, B, C, D: Math.round(opdCost * visits), E: visits, F: opdCost, G: opdMean, H: Math.round(ipdCost * adj), I: adj, J: ipdCost, K: ipdMean };
  };
  const jit = (base, spread) => Math.round(base + (rnd() - 0.5) * spread);
  // Own row: OPD above its mean (fails), IPD below its mean (passes), so the page shows both verdicts.
  const rows = [row('ร้อยเอ็ด', '11069', 'รพ.เสลภูมิ', jit(1060, 20), 1010, jit(10800, 400), 16120)];
  for (let n = 1; n <= 14; n++) {
    const hasMean = n <= 5; // a few hospitals leave Mean+1SD empty
    rows.push(row(n <= 8 ? 'ร้อยเอ็ด' : 'ขอนแก่น', String(90000 + n), 'รพ.ทดสอบ ' + n, jit(1020, 300), hasMean ? 1010 : '', jit(14500, 5000), hasMean ? 16120 : ''));
  }
  return { status: 'ok', ok: true, fy: 2570, period: 'Q2/2570', quarter: 2, data: rows };
}

export function makeD70Upstream({ seed = 1 } = {}) {
  const rnd = mulberry32(seed * 104729 + 17);
  const r1k = (x) => Math.round(x / 1000) * 1000;
  const series = (plan) => Array.from({ length: D70_FILLED }, () => r1k(plan * (0.8 + rnd() * 0.4)));
  const inc = D70_INCOME.map(([name, plan]) => ({ name, plan, res: series(plan) }));
  const exp = D70_EXPENSE.map(([name, plan]) => ({ name, plan, res: series(plan) }));
  const tot = (items, i) => items.reduce((a, it) => a + it.res[i], 0);
  // Force one deficit month (month 3): a one-off equipment purchase larger than that month's income.
  const eq = exp.find((it) => it.name === 'ค่าครุภัณฑ์');
  eq.res[2] = tot(inc, 2);
  const incT = Array.from({ length: D70_FILLED }, (_, i) => tot(inc, i));
  const expT = Array.from({ length: D70_FILLED }, (_, i) => tot(exp, i));
  const diff = incT.map((v, i) => v - expT[i]);
  const savings = [], treasury = [], cash = [];
  let sv = 20e6;
  diff.forEach((d, i) => {
    sv += d;
    savings.push(sv);
    treasury.push(5e6);
    cash.push(sv + 5e6);
  });
  const planOf = (items) => items.reduce((a, it) => a + it.plan, 0);

  const mk = (name, planYear, planM, res) => {
    const c = Array.from({ length: 50 }, () => ({ v: null }));
    c[2] = { v: name };
    if (planYear !== null) c[3] = { v: planYear };
    for (let m = 0; m < 12; m++) {
      if (planM !== null) c[4 + 4 * m] = { v: planM };
      if (res && m < res.length) c[5 + 4 * m] = { v: res[m] };
    }
    return { c };
  };
  const rows = [
    mk('แผนเงินบำรุง', null, null, null),
    mk('รายรับ', null, null, null),
    ...inc.map((it) => mk(it.name, it.plan * 12, it.plan, it.res)),
    mk('รวมรายรับ', planOf(inc) * 12, planOf(inc), incT),
    mk('รายจ่าย', null, null, null),
    ...exp.map((it) => mk(it.name, it.plan * 12, it.plan, it.res)),
    mk('รวมรายจ่าย', planOf(exp) * 12, planOf(exp), expT),
    mk('รายรับสูง(ต่ำ)กว่ารายจ่าย', null, null, diff),
    mk('เงินฝากธนาคารประเภทออมทรัพย์', null, null, savings),
    mk('เงินฝากคลัง', null, null, treasury),
    mk('รวมเงินคงเหลือทั้งสิ้น', null, null, cash),
    mk('หักภาระผูกพัน', 30e6, null, null),
  ];
  const period = 'ต.ค. 69 – มี.ค. 70';
  const labels = D70_LABELS.slice(0, D70_FILLED);

  // PlanFin block, built from the same numbers (million baht, cumulative trends).
  const cum = (a) => { let s = 0; return a.map((v) => Math.round((s += v) / 1e4) / 100); };
  const pf2 = (x) => Math.round(x * 100) / 100;
  const revPlanC = cum(Array(D70_FILLED).fill(planOf(inc)));
  const expPlanC = cum(Array(D70_FILLED).fill(planOf(exp)));
  const revActC = cum(incT), expActC = cum(expT);
  const niC = revActC.map((v, i) => pf2(v - expActC[i]));
  const last = D70_FILLED - 1;
  const sumRes = (it) => it.res.reduce((a, b) => a + b, 0);
  const pfItem = (it) => ({ name: it.name, planYear: it.plan * 12, planMonth: it.plan * D70_FILLED, actual: sumRes(it) });
  const planfin = {
    status: 'ok', fy: 2570, period, monthCount: D70_FILLED, monthLabels: labels, lastMonthLabel: labels[last],
    revenue: { planYear: planOf(inc) * 12, planMonth: planOf(inc) * D70_FILLED, actual: incT.reduce((a, b) => a + b, 0), actualM: revActC[last] },
    expense: { planYear: planOf(exp) * 12, planMonth: planOf(exp) * D70_FILLED, actual: expT.reduce((a, b) => a + b, 0), actualM: expActC[last] },
    netIncome: { actualM: niC[last] },
    ebitda: { actualM: pf2(niC[last] + 3.2) },
    niMargin: pf2(niC[last] / revActC[last] * 100),
    assessment: { label: 'ผ่าน 4/6' },
    revItems: inc.map(pfItem),
    expItems: exp.map(pfItem),
    trend: { revPlan: revPlanC, revAct: revActC, expPlan: expPlanC, expAct: expActC, ni: niC },
    pctDiff: {
      rev: revActC.map((v, i) => pf2((v - revPlanC[i]) / revPlanC[i] * 100)),
      exp: expActC.map((v, i) => pf2((v - expPlanC[i]) / expPlanC[i] * 100)),
    },
  };
  return {
    success: true, fiscalYear: 2570, sources: { fin: 'dev', planfin: 'dev' },
    fin: { table: { rows }, monthLabels: D70_LABELS.slice(), monthsFilled: D70_FILLED, fy: 2570, period },
    planfin,
    tps: makeTpsDev_(rnd), risk: makeRiskDev_(rnd), uc: makeUcDev_(rnd),
  };
}

function d70FakeGet(url, seed) {
  const q = url.indexOf('?') === -1 ? '' : url.slice(url.indexOf('?') + 1);
  if (new URLSearchParams(q).get('action') !== 'all') return { success: false, error: 'bad action' };
  return makeD70Upstream({ seed });
}

const KPI_STRATEGIES = ['PP&P Excellence', 'Service Excellence', 'People Excellence', 'Governance Excellence', 'Health Economic'];
const KPI_MONTHS = ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69', 'ม.ค.70', 'ก.พ.70', 'มี.ค.70', 'เม.ย.70', 'พ.ค.70', 'มิ.ย.70', 'ก.ค.70', 'ส.ค.70', 'ก.ย.70'];
const KPI_OPS = ['>', '<', '>=', '<=', ''];
const KPI_NO_TARGET = [9, 29, 49, 69];
const PROJECT_STATUSES = ['ดำเนินโครงการ', 'เสร็จสิ้น', 'ปิดโครงการ', 'รอดำเนินการ', 'จัดทำโครงการ'];

// Synthetic KPI70 `action=kpi` answer: 82 KPIs over 5 strategies and 30 budget projects, six months filled.
export function makeKpiUpstream({ seed = 1 } = {}) {
  const rnd = mulberry32(seed * 7919 + 31);
  const r2 = (x) => Math.round(x * 100) / 100;
  const items = [];
  const kpiMonthly = {};
  const warnings = [];
  for (let i = 0; i < 82; i++) {
    const n = i + 1;
    const id = 'K' + String(n).padStart(2, '0');
    const op = KPI_OPS[i % 5];
    const noTarget = KPI_NO_TARGET.includes(i);
    const target = noTarget ? null : 10 * (1 + (i % 9));
    const lowerIsBetter = op === '' && i % 2 === 0;
    const sym = op === '' ? (lowerIsBetter ? '<=' : '>=') : op;
    items.push({
      id, strategy: (i % 5) + 1, name: 'ตัวชี้วัดทดสอบ ' + n, target, targetOp: op,
      targetText: noTarget ? '' : (sym === '>=' ? '≥ ' : sym === '<=' ? '≤ ' : sym + ' ') + target,
      unit: i % 3 === 0 ? 'ร้อยละ' : 'ครั้ง', lastYear: r2(target === null ? 5 + rnd() * 20 : target * (0.8 + rnd() * 0.4)),
      owner: 'กลุ่มงานทดสอบ ' + ((i % 7) + 1), lowerIsBetter,
    });
    if (noTarget) warnings.push('ตัวชี้วัด ' + id + ' ยังไม่มีเป้าหมาย');
    // Every 11th KPI with a target is still waiting for data; the rest fill the first six months (the last one stays blank for a few).
    if (i % 11 === 3 && !noTarget) continue;
    const base = target === null ? 20 : target;
    kpiMonthly[id] = Array.from({ length: 6 }, (_, m) => (i % 13 === 5 && m === 5 ? null : r2(base * (0.7 + rnd() * 0.6))));
  }
  const projects = Array.from({ length: 30 }, (_, i) => {
    const n = i + 1;
    const d = (i % 5) + 1;
    const budget = 50000 * (1 + (i % 12)) + (i % 4 === 0 ? 1234.5 : 0);
    const monthly = Array.from({ length: 6 }, () => r2(budget * rnd() * 0.12));
    const spent = r2(monthly.reduce((a, b) => a + b, 0));
    const p = {
      name: 'โครงการทดสอบ ' + n, strategy: d + ' ' + KPI_STRATEGIES[d - 1], responsible: 'ผู้รับผิดชอบ ทดสอบ ' + ((i % 9) + 1),
      budget, approved: budget, spent, monthly, projectType: i % 3 === 0 ? 'นอกแผน' : 'ในแผน',
      planType: i % 2 === 0 ? 'เงินบำรุง' : 'งบ สปสช.', status: PROJECT_STATUSES[i % 5],
    };
    if (i % 4 !== 3) p.remain = r2(budget - spent);
    return p;
  });
  return {
    success: true, fiscalYear: 2570,
    kpi: { months: KPI_MONTHS.slice(), lastYearLabel: '2569', warnings, items, kpiMonthly },
    budget: { fiscalYear: 2570, warnings: [], projects },
  };
}

function kpiFakeGet(url, seed) {
  const q = url.indexOf('?') === -1 ? '' : url.slice(url.indexOf('?') + 1);
  const p = new URLSearchParams(q);
  if (p.get('action') !== 'kpi' || !p.get('fy')) return { success: false, error: 'bad action' };
  return makeKpiUpstream({ seed });
}

// Legacy-endpoint fake shared by the dev hub and the tests: GET stats / register, POST login + patients.
export function makeLegacyFetch({ tlmUrl, chartUrl, arUrl, instUrl, billUrl, d70Url, kpiUrl, seed = 1 }) {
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
    if (d70Url && (url === d70Url || url.startsWith(d70Url + '?'))) return json(d70FakeGet(url, seed));
    if (kpiUrl && (url === kpiUrl || url.startsWith(kpiUrl + '?'))) return json(kpiFakeGet(url, seed));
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
  ['UC ใน จังหวัด', 'UC', '1102050101.202', '4301020105.202'], ['UC นอก จังหวัด', 'UC', '1102050101.202', '4301020105.202'],
  ['ประกันสังคม', 'SSS', '1102050101.302', '4301020106.306'], ['ประกันสังคม กองทุนทดแทน', 'SSS', '1102050101.302', '4301020106.306'],
  ['จ่ายตรง กรมบัญชีกลาง', 'จ่ายตรง', '1102050101.402', '4301020104.402'], ['จ่ายตรง ตำรวจ', 'จ่ายตรง', '1102050101.402', '4301020104.402'],
  ['อปท. เทศบาล', 'อปท.', '1102050102.802', '4301020104.802'], ['อปท. อบต.', 'อปท.', '1102050102.802', '4301020104.802'],
  [AR_DEV_CR_RIGHT, 'CR', '1102050101.217', '4301020105.245'],
  [AR_DEV_PRB_RIGHT, 'อื่น ๆ', '1102050102.107', '4301020104.107'], ['ชำระเงินเอง', 'อื่น ๆ', '1102050102.107', '4301020104.107'], ['ประกันเอกชน', 'อื่น ๆ', '1102050102.107', '4301020104.107'],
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
export const AR_OPD_DEV_RIGHTS = [ // [right, group, ar_account, rev_account]
  ['UC ใน จังหวัด', 'UC', '1102050101.201', '4301020105.201'], ['UC นอก จังหวัด', 'UC', '1102050101.201', '4301020105.201'],
  ['UC ต่างด้าว', 'UC-ต่างด้าว', '1102050101.501', '4301020106.503'], [AR_DEV_CR_RIGHT, 'CR', '1102050101.216', '4301020105.244'],
];
// Synthetic rights of the other OPD registers: no name repeats across registers or with OPD UC (the save rule refuses it).
export const AR_OPD_OTHER_DEV_RIGHTS = {
  OPD_OFC: [['จ่ายตรง ข้าราชการ', 'OFC', '1102050101.401', '4301020104.401'], ['จ่ายตรง ข้าราชการบำนาญ', 'OFC', '1102050101.401', '4301020104.401'], ['จ่ายตรง เบิกต้นสังกัด', 'OFC-ต้นสังกัด', '1102050102.108', '4301020104.104']],
  OPD_LGO: [['อปท. เทศบาล', 'LGO', '1102050102.801', '4301020104.801'], ['อปท. อบต.', 'LGO', '1102050102.801', '4301020104.801'], ['กทม. ข้าราชการ', 'BMA', '1102050102.803', '4301020104.805']],
  OPD_SSS: [['ประกันสังคม กรณีทั่วไป', 'SSS', '1102050101.301', '4301020106.305'], ['ประกันสังคม อุบัติเหตุ', 'SSS', '1102050101.301', '4301020106.305']],
  OPD_OTH: [['พรบ. รถ', 'OTH-พรบ', '1102050102.602', '4301020104.602'], ['ชำระเงินเอง แปลงยอด', 'OTH', '1102050102.106', '4301020104.106']],
};
const AR_OPD_DEV_HEAD = ['VN', 'HN', 'ชื่อ-สกุล', 'วันที่รับบริการ', 'เวลา', 'สิทธิ', 'ภาระหนี้', 'ปรับปรุง', 'ภาระหนี้รวม', 'งวด REP', 'ชดเชย',
  'ปรับปรุงลดลูกหนี้', 'ปรับปรุงเพิ่มรายได้และลูกหนี้', 'ลูกหนี้สุทธิ', 'วันที่รับเงิน', 'เลขที่ใบเสร็จ', 'รับชำระ', 'คงเหลือ', 'กลุ่ม'];

// The MIGRATE column template that reads the sheet above (each field one column name).
export const arOpdDevSpec = {
  type: 'MIGRATE', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, vn: 'VN', name: 'ชื่อ-สกุล', right: 'สิทธิ',
  setup: 'ภาระหนี้', adj: 'ปรับปรุง', ref: 'งวด REP', comp: 'ชดเชย', received: 'วันที่รับเงิน', receipt: 'เลขที่ใบเสร็จ',
  due: 'ภาระหนี้รวม', net: 'ลูกหนี้สุทธิ', paidAmt: 'รับชำระ', outstanding: 'คงเหลือ',
};

// The MAPPING sheet rows of an OPD dev register: the header and one row per right.
export const arOpdDevMapping = (rights) => [['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ OPD', 'รายรับ OPD'], ...rights.map((r) => r.slice())];

export function makeArOpdDev({ today = '2026-12-15', seed = 21, n = 400, rights = AR_OPD_DEV_RIGHTS, cr = true, title = 'ทะเบียนคุมลูกหนี้ผู้ป่วยนอก UC (ข้อมูลทดลอง)' } = {}) {
  const mainRights = rights.filter((r) => r[0] !== AR_DEV_CR_RIGHT).map((r) => r[0]);
  const rnd = mulberry32(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const mapping = arOpdDevMapping(rights);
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

// ---- One synthetic HOSxP OPD setup file (and CR file) for the all-registers setup page on the dev hub ----
// All invented: HN 99xxxx, VN 12 digits (yymmddhhmmss, B.E.), made-up names. Rows cycle the UC rights and every right of
// the other OPD registers, plus a right no register has and one visit that carries two rights (UC and direct pay).
export function makeArOpdSetupDev({ today = '2026-12-15', seed = 41 } = {}) {
  const rnd = mulberry32(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const ucRights = AR_OPD_DEV_RIGHTS.filter((r) => r[0] !== AR_DEV_CR_RIGHT).map((r) => r[0]);
  const otherRights = Object.values(AR_OPD_OTHER_DEV_RIGHTS).flatMap((list) => list.map((r) => r[0]));
  const NO_REG = 'สิทธิทดลอง ไม่มีทะเบียน';
  const cycle = [...ucRights, ...otherRights];
  const plan = [];
  for (let i = 0; i < 56; i++) plan.push(i < 52 ? cycle[i % cycle.length] : NO_REG);
  const dText = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return `${pad(d)}/${pad(m)}/${y + 543}`; };
  const setup = [['HN', 'VN', 'ชื่อ-สกุล', 'วันที่รับบริการ', 'เวลา', 'สิทธิ', 'ภาระหนี้']];
  const visits = [];
  const add = (hn, name, ymd, hh, mm, right) => {
    const vn = String(Number(ymd.slice(0, 4)) + 543).slice(2) + ymd.slice(5, 7) + ymd.slice(8, 10) + pad(hh) + pad(mm) + pad(Math.floor(rnd() * 60));
    const amount = r2((1 + Math.floor(rnd() * 30)) * 100);
    setup.push([String(hn), vn, name, dText(ymd), `${pad(hh)}:${pad(mm)}`, right, amount]);
    visits.push({ hn: String(hn), ymd, hh, mm, right });
  };
  plan.forEach((right, i) => {
    const hn = 990001 + i;
    add(hn, `${pick(PREFIXES)} ${pick(SURNAMES)} ${i + 1}`, addDays(today, -(3 + (i * 4) % 60)), 7 + (i % 9), (i * 7) % 60, right);
  });
  // one visit with two rights: same HN, date and time, a UC right and a direct-pay right
  const two = { hn: 990100, ymd: addDays(today, -5), hh: 10, mm: 20, name: `${pick(PREFIXES)} ${pick(SURNAMES)} 100` };
  add(two.hn, two.name, two.ymd, two.hh, two.mm, ucRights[0]);
  add(two.hn, two.name, two.ymd, two.hh, two.mm, AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC[0][0]);
  const cr = [['HN', 'วันที่', 'เวลา', 'ยอด CR']];
  const ucVisits = visits.filter((v) => ucRights.includes(v.right)).slice(0, 3);
  const directVisit = visits.find((v) => AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC.some((r) => r[0] === v.right) && v.hn !== String(two.hn));
  [...ucVisits, directVisit].forEach((v, i) => cr.push([v.hn, dText(v.ymd), `${pad(v.hh)}:${pad(v.mm)}`, (i + 1) * 200]));
  return { setup, cr };
}

// ---- PP Claim ----------------------------------------------------------------------------------------------------
// Synthetic HOSxP visits and STM Statement rows for FY 2569 and FY 2570, as IRC-PP-DATA keeps them after an import.
// Every patient is made up: HN 99… (9 digits), ID number of at most 9 digits in the visits but the KTB people's (the Statement rows hold it
// padded to 13 at run time, the way ppStmIn_ stores it), names "ทดสอบ/สมมติ …" without a title, BH labels as HOSxP
// writes them. Rows are built to land in every job type visits can raise (see the dev-data test for the others).
// Krungthai (KTB, DMIS DKTP) pays FPG and TC/HDL, not the Statement, and matches on a 13-digit ID number: the KTB
// people (15–19) get one built at run time by cid13(), and their ITEMS_DKTP rows go into one active DKTP REP.
const PP_DEV_NAMES = ['หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า', 'สิบ', 'สิบเอ็ด', 'สิบสอง', 'สิบสาม', 'สิบสี่',
  'สิบห้า', 'สิบหก', 'สิบเจ็ด', 'สิบแปด', 'สิบเก้า'];
const ppDevPerson = (n, { cid = true, ktb = false } = {}) => ({
  hn: String(990100000 + n), cid: ktb ? cid13('1', 200100 + n) : cid ? String(200100 + n) : '',
  name: `${n % 2 ? 'ทดสอบ' : 'สมมติ'} ${PP_DEV_NAMES[n - 1]}`,
});

// A visit at 09:00 with these BH labels; o = more visit columns (rep, seq, age, pdx, …).
const ppDevVisit = (p, date, bh, o = {}) => visit({ ...p, date, time: '0900', bh, ...o });
// A Statement row as ppStmIn_ stores it (HN 9 digits, ID number 13), PP(AI) = the total paid.
const ppDevStm = (p, date, rep, tran, pp, seq = '') => stmRow({
  hn: p.hn.padStart(9, '0'), cid: p.cid ? p.cid.padStart(13, '0') : '', name: p.name, date, rep, tran, maininscl: 'UCS',
  pp_paid: String(pp), total_paid: String(pp), seq, pp_col: 'AI', file: 'statement OP-UC (ข้อมูลทดลอง).xlsx', sheet: 'Statement',
});

// { visits69, stm69, visits70, stm70, ktb }: the stored rows of each FY (a Statement row belongs to the FY of its date),
// and the rows of the DKTP REP (ppDevKtbRep): { pid, name, service_date, code, claim, deny_code } ('' = paid).
export function ppDevRows() {
  const P = (n, o) => ppDevPerson(n, o);
  const K = (n) => ppDevPerson(n, { ktb: true });
  const noCid = P(13, { cid: false });
  // FY 2569 (2025-10-01 … 2026-09-30)
  const visits69 = [
    ppDevVisit(P(1), '2025-11-03', [BH.anc], { rep: '690000001', seq: '5001' }),          // paid, exact REP
    ppDevVisit(P(2), '2025-12-01', [BH.iron], { rep: '690000002' }),                      // unpaid: no Statement row
    ppDevVisit(P(3), '2026-01-12', [BH.anc], { rep: '690000004' }),                       // partial: pays 300 of 360
    ppDevVisit(P(4), '2026-05-11', [BH.anc, BH.iron], { rep: '690000011' }),              // rep-confirmed: REP pays 400 of 440
    ppDevVisit(P(5), '2026-02-10', [BH.ppExam, BH.pillProg]),                             // ambiguous: Statement 390 no rule explains
    ppDevVisit(P(6), '2026-07-08', [BH.iron], { rep: '690000014' }),                      // residual: pays 100, 80 explained
    ppDevVisit(P(7), '2026-03-02', [BH.anc, BH.iron], { rep: '690000009' }),              // paid: REP aggregate
    ppDevVisit(P(8), '2026-04-07', [BH.pillComb], { rep: '690000008' }),                  // paid: one pack
    ppDevVisit(P(9), '2026-08-12', [BH.dentalExam, BH.dentalClean]),                      // unpaid: the dental pair, no REP/SEQ
    ppDevVisit(P(9), '2026-05-20', [], { pdx: 'Z39.2' }),                                 // pp-candidate: Z39.2 with no postpartum label
    ppDevVisit(P(11), '2026-06-02', [BH.fpg], { age: '70-00-00' }),                       // not counted: FPG outside 35–59
    ppDevVisit(P(12), '2026-06-03', [BH.brca]),                                           // not counted: BRCA is switched off
    ppDevVisit(P(14), '2026-03-10', [BH.tchdl], { age: '50-00-00' }),                     // KTB, no 13-digit ID: not matched; counts against FY 2570's
    ppDevVisit(K(15), '2026-04-20', [BH.fpg], { age: '40-00-00' }),                       // ktb-paid: the DKTP REP pays 40
    ppDevVisit(K(16), '2026-05-18', [BH.tchdl], { age: '50-00-00' }),                     // ktb-denied: KT005
    ppDevVisit(K(18), '2026-02-16', [BH.fpg], { age: '45-00-00' }),                       // ktb-missing: not in KTB after 180 days
    // straddling the FY boundary: the Statement row below is dated in FY 2570
    ppDevVisit(P(10), '2026-09-28', [BH.anc, BH.iron], { rep: '690000020', seq: '5020' }),
    ppDevVisit(P(11), '2026-09-30', [BH.anc], { rep: '690000021' }),                      // last day of FY 2569, never paid
  ];
  const stm69 = [
    ppDevStm(P(1), '2025-11-03', '690000001', '710001', 360, '5001'),
    ppDevStm(P(3), '2026-01-12', '690000004', '710004', 300),
    ppDevStm(P(4), '2026-05-11', '690000011', '710011', 400),
    ppDevStm(P(5), '2026-02-10', '690000010', '710010', 390),
    ppDevStm(P(6), '2026-07-08', '690000014', '710014', 100),
    ppDevStm(P(7), '2026-03-16', '690000009', '710009', 440),
    ppDevStm(P(8), '2026-04-07', '690000008', '710008', 40),
    ppDevStm(P(12), '2026-06-15', '690000013', '710013', 360),                            // statement-unmatched: no visit
  ];
  // FY 2570 (2026-10-01 … 2027-09-30), up to the dev "today" in December 2026
  const visits70 = [
    ppDevVisit(P(10), '2026-10-01', [BH.anc], { rep: '700000001', seq: '6001' }),         // 1 Oct: first day of FY 2570, paid
    ppDevVisit(P(2), '2026-10-20', [BH.anc], { rep: '700000002' }),                       // unpaid
    ppDevVisit(P(3), '2026-11-05', [BH.anc], { rep: '700000003' }),                       // partial
    ppDevVisit(P(5), '2026-11-12', [BH.anc, BH.iron], { rep: '700000004' }),              // rep-confirmed
    ppDevVisit(noCid, '2026-11-20', [BH.dentalExam, BH.dentalClean]),                     // unpaid, no ID number in HOSxP
    ppDevVisit(P(6), '2026-12-01', [BH.ppExam, BH.pillProg]),                             // ambiguous
    ppDevVisit(P(8), '2026-12-08', [BH.iron], { rep: '700000005' }),                      // residual
    ppDevVisit(P(7), '2026-12-03', [], { pdx: 'Z39.2' }),                                 // pp-candidate
    ppDevVisit(P(14), '2026-11-10', [BH.tchdl], { age: '50-08-00' }),                     // not counted: TC/HDL every 5 years
    ppDevVisit(K(19), '2026-11-16', [BH.fpg], { age: '38-00-00' }),                       // ktb-waiting: not in KTB yet, under 180 days
  ];
  const stm70 = [
    ppDevStm(P(10), '2026-10-06', '690000020', '710020', 440, '5020'),                   // pays the 2026-09-28 services of FY 2569
    ppDevStm(P(10), '2026-10-01', '700000001', '720001', 360, '6001'),
    ppDevStm(P(3), '2026-11-05', '700000003', '720003', 300),
    ppDevStm(P(5), '2026-11-12', '700000004', '720004', 400),
    ppDevStm(P(6), '2026-12-01', '700000006', '720006', 390),
    ppDevStm(P(8), '2026-12-08', '700000005', '720005', 100),
    ppDevStm(P(12), '2026-12-10', '700000007', '720007', 360),                            // statement-unmatched
  ];
  const ktbOf = (p, service_date, code, claim, deny_code = '') => ({ pid: p.cid, name: p.name, service_date, code, claim, deny_code });
  const ktb = [
    ktbOf(K(15), '2026-04-20', 'PPFS-062', 40),
    ktbOf(K(16), '2026-05-18', 'PPFS-063', 160, 'KT005'),
    ktbOf(K(17), '2026-06-22', 'PPFS-062', 40, 'KT099'),                                 // ktb-sso, KTB only: no HOSxP visit
  ];
  return { visits69, stm69, visits70, stm70, ktb };
}

// The one DKTP REP of the PP dev data, in the shape makeDmisReps builds for the DMIS import actions. Item texts are the
// seed KTB_MAP's (G = the GAS realm), so every row maps to its PPFS code.
export const PP_DEV_KTB_REP_NO = 'DKTP69120100001';
export function ppDevKtbRep(G, rows = ppDevRows().ktb) {
  const textOf = Object.fromEntries(plain(G.ppKtbSeedRows_()).map((m) => [m.ppfs_code, m.item]));
  const rep_no = PP_DEV_KTB_REP_NO;
  const items = rows.map((x, k) => {
    const paid = !x.deny_code;
    return {
      rep_no, trans_id: '7' + pad(k + 1, 11), hn: '', an: '', pid: x.pid, name: x.name, right: 'UCS', hmain: '11069',
      date_j: '', service_date: x.service_date, item_seq: String(k + 1), item: textOf[x.code], qty: '1', unit_price: String(x.claim),
      ceiling: '', claim: x.claim, ps_code: '', ps_pct: '', pay: paid ? x.claim : 0, deny: paid ? 0 : x.claim, add: 0, recall: 0,
      status: paid ? 'ชดเชย' : 'ไม่ชดเชย', deny_code: x.deny_code, stm_note: '', hsend: '',
    };
  });
  const paidRows = items.filter((x) => x.status === 'ชดเชย');
  const pay = r2(paidRows.reduce((s, x) => s + x.pay, 0));
  const deny = r2(items.reduce((s, x) => s + x.deny, 0));
  const codes = [...new Set(items.map((x) => x.deny_code).filter(Boolean))].sort();
  return {
    rep: {
      rep_no, fund: 'DKTP', period: 'งวดทดสอบ PP', rep_date: '2026-12-01', fy: 2570, rep_month: '2026-12', hcode: '11069',
      normal_claim_n: items.length, normal_claim: r2(pay + deny), normal_pay_n: paidRows.length, normal_pay: pay,
      normal_deny_n: items.length - paidRows.length, normal_deny: deny,
      appeal_orig_claim_n: 0, appeal_orig_claim: 0, appeal_orig_pay_n: 0, appeal_orig_pay: 0,
      appeal_new_claim_n: 0, appeal_new_claim: 0, appeal_new_pay_n: 0, appeal_new_pay: 0,
      appeal_add_n: 0, appeal_add: 0, appeal_recall_n: 0, appeal_recall: 0, row_count: items.length,
    },
    items,
    denyCodes: codes.map((c) => ({ code: c, description: DENY_DESC[c] || '' })),
  };
}

// Prices (the 2569 seed, 2570 copied from it as admin), the seed KTB_MAP, the DKTP REP through the DMIS import actions
// (DMIS counted as installed), both years' rows into IRC-PP-DATA the way an import commit writes them, then one sync
// each. G = the GAS realm, f = makeFakeSvc(...). Returns { [fy]: { status, svcRows, stmRows } }.
export function seedPpDev(f, G, rows = ppDevRows()) {
  const token = loginAs(f, G, 'ADMIN');
  const api = (action, p) => call(f, G, token, action, p);
  if (!f.svc.store('pp').read('PRICES').length) f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  const r = api('pp.prices.copyFrom', { fy: 2570, fromFy: 2569 });
  if (!r.ok) throw new Error(`PP dev data: prices.copyFrom failed (${r.error.code})`);
  if (!f.svc.props.get('DMIS_SPREADSHEET_ID')) f.svc.props.set('DMIS_SPREADSHEET_ID', 'dev');
  if (!f.svc.store('pp').read('KTB_MAP').length) f.svc.store('pp').append('KTB_MAP', G.ppKtbSeedRows_());
  if (!f.svc.store('dmis').read('REPS').some((x) => x.rep_no === PP_DEV_KTB_REP_NO && x.state === 'active')) {
    const k = importRep(f, G, token, ppDevKtbRep(G, rows.ktb), { chunkSize: 500 });
    if (!k.ok) throw new Error(`PP dev data: DKTP REP import failed (${k.error.code})`);
  }
  G.ppDataCommitWrites_(f.svc, [
    { kind: 'VISITS', fy: 2569, rows: rows.visits69 }, { kind: 'STMROWS', fy: 2569, rows: rows.stm69 },
    { kind: 'VISITS', fy: 2570, rows: rows.visits70 }, { kind: 'STMROWS', fy: 2570, rows: rows.stm70 },
  ], 'admin');
  const out = {};
  for (const fy of [2569, 2570]) {
    const run = plain(G.ppSync_(f.svc, fy, { trigger: 'manual', username: 'admin' }));
    out[fy] = { status: run.status, svcRows: run.svcRows, stmRows: run.stmRows };
  }
  return out;
}

// CT Scan tracking: synthetic CT report rows (about 150) over the previous and the current fiscal year, shaped like web/js/ct/parse.js rows.
// IP rows reuse part of the IPD register's ANs (so some are found, some are not); OP rows carry a 12-digit VN that decodes
// to the row's own B.E. date and time. Legacy columns appear on some rows only.
const CT_DEV_ORDERS = [['CT Brain', 3100, 2000], ['CT Chest', 2800, 1800], ['CT Abdomen', 4200, 2600], ['CT Spine', 3900, null]];
const CT_DEV_RIGHTS = [ // [right name, main right, billing]
  ['UC ทดลอง ในเครือข่าย', 'UC ในCUP', 'เหมาจ่ายรายหัวใน CUP'],
  ['UC ทดลอง นอกเครือข่าย', 'UC นอกCUP', 'UC ในเครือข่ายจ.ร้อยเอ็ด'],
  ['จ่ายตรง ทดลอง', 'จ่ายตรง', 'เรียกเก็บได้'],
  ['ประกันสังคม ทดลอง', 'ประกันสังคม', 'เรียกเก็บได้'],
  ['ชำระเงินเอง ทดลอง', 'ชำระเงินเอง', 'เรียกเก็บได้'],
];

export function makeCtDev({ ipdAns = [], today = '2026-12-15', seed = 61, n = 150 } = {}) {
  const rnd = mulberry32(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const two = (v) => String(v).padStart(2, '0');
  const rows = [];
  let ipSeq = 0;
  let opSeq = 0;
  while (rows.length < n) {
    const age = Math.floor(rnd() * 420); // days back: about 14 months, so both fiscal years
    const date = addDays(today, -age);
    const time = `${two(8 + Math.floor(rnd() * 10))}:${two(Math.floor(rnd() * 12) * 5)}`;
    const right = pick(CT_DEV_RIGHTS);
    const hn = String(990000 + 1 + Math.floor(rnd() * 400));
    const isIp = rnd() < 0.45;
    let ep;
    if (isIp) {
      ipSeq++;
      ep = ipdAns.length && rnd() < 0.6 ? pick(ipdAns) : String(9980000 + ipSeq); // the rest are not in the register
    } else {
      opSeq++;
      const yy = two((Number(date.slice(0, 4)) + 543) % 100);
      ep = `${yy}${date.slice(5, 7)}${date.slice(8, 10)}${time.slice(0, 2)}${time.slice(3, 5)}${two(opSeq % 60)}`;
    }
    const legacy = rnd() < 0.3;
    const items = rnd() < 0.2 ? 2 : 1;
    for (let k = 0; k < items && rows.length < n; k++) {
      const [order, price, cost] = pick(CT_DEV_ORDERS);
      const billed = right[2] === 'เรียกเก็บได้' ? price : 0;
      const row = { n: rows.length + 2, type: isIp ? 'IP' : 'OP', ep, hn, date, time, order, qty: 1, price, billed, right: right[0] };
      row.cost = cost === null ? '' : cost; // CT Spine has no cost on purpose: the settings page lists it as missing
      if (legacy) {
        const comp = billed ? Math.round(billed * (0.6 + rnd() * 0.4)) : 0;
        Object.assign(row, { main_right: right[1], billing: right[2], comp, total: (cost || 0) + comp });
      }
      rows.push(row);
    }
  }
  return { rows, fileName: 'dev-ct-report.xlsx' };
}
