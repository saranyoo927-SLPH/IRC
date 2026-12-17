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

// Legacy-endpoint fake shared by the dev hub and the tests: GET stats / register, POST login + patients.
export function makeLegacyFetch({ tlmUrl, chartUrl, arUrl, seed = 1 }) {
  const chart = makeChartUpstream({ seed });
  const json = (o) => ({ status: 200, text: JSON.stringify(o) });
  const tokens = new Set();
  let issued = 0;
  return (url, init) => {
    if (init && init.method === 'POST') {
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
    if (url === tlmUrl) return json(makeTlmUpstream({ seed }));
    if (url === chartUrl) return json(chart.summary);
    if (url === arUrl) return json(makeArUpstream({ seed }));
    return { status: 404, text: '' };
  };
}
