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
