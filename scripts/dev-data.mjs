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
