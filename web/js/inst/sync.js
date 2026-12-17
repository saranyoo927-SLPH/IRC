// Pure helpers for the INST price-sync page: read prices out of an announcement and diff them against the table.
const SKIP_CODES = new Set(['2566', '2567', '2568', '2569', '1000', '2000', '3000', '4000', '5000', '6000', '7000', '8000', '9000']);
const CODE_RE = /^[A-Za-z0-9-]{1,20}$/;
const MAX_PRICE = 10000000;

export const INST_SYNC_GROUPS = [
  { value: 'ucs', label: 'สปสช. (UCS)', rights: ['ucs'] },
  { value: 'ofc,lgo,bkk,bmt', label: 'กรมบัญชีกลาง (OFC, LGO, BKK, BMT)', rights: ['ofc', 'lgo', 'bkk', 'bmt'] },
  { value: 'sss', label: 'ประกันสังคม (SSS)', rights: ['sss'] },
  { value: 'nhs', label: 'รัฐวิสาหกิจ (NHS)', rights: ['nhs'] },
];

const num = (s) => parseFloat(String(s).replace(/,/g, ''));

export function instPdfPrices(text) {
  const ft = String(text || '').replace(/\s+/g, ' ');
  const hits = [...ft.matchAll(/\b([0-9]{4}[A-Z]?)\b/g)].filter((m) => !SKIP_CODES.has(m[1]));
  const out = [];
  hits.forEach((m, i) => {
    const code = m[1];
    const block = ft.substring(m.index + code.length, i + 1 < hits.length ? hits[i + 1].index : ft.length);
    const commas = [...block.matchAll(/\b([1-9][0-9]{0,2}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?)\b/g)];
    let price = null;
    if (commas.length) price = num(commas[commas.length - 1][1]);
    else {
      const um = block.match(/(?:ชุด|แผ่น|อัน|เส้น|ข้อ|หลอด|ครั้ง|ชิ้น|คู่|ซีซี|ซม\.?|ถุง|ระดับ|ขวด|เครื่อง)\s*ละ\s*([1-9][0-9]*(?:\.[0-9]{1,2})?)/);
      if (um) price = num(um[1]);
    }
    if (price && price > 0 && !out.some((x) => x.code === code)) out.push({ code, price });
  });
  return out;
}

export function instSheetPrices(rows) {
  const list = Array.isArray(rows) ? rows : [];
  let ci = -1, pi = -1;
  for (let i = 0; i < Math.min(10, list.length); i++) {
    const r = Array.isArray(list[i]) ? list[i] : [];
    for (let j = 0; j < r.length; j++) {
      const v = String(r[j] ?? '').replace(/\s/g, '');
      if (v.includes('รหัส')) ci = j;
      if (v.includes('อัตรา') || v.includes('ราคา')) pi = j;
    }
    if (ci !== -1 && pi !== -1) {
      const out = [];
      for (let x = i + 1; x < list.length; x++) {
        const row = list[x] || [];
        const c = row[ci], p = row[pi];
        if (!c || p === undefined || p === null || p === '') continue;
        out.push({ code: String(c).trim(), price: num(p) || 0 });
      }
      return out;
    }
  }
  return [];
}

function instSyncScan(prices, table, rights) {
  const right = rights?.[0];
  const byCode = new Map();
  for (const t of table || []) if (t && typeof t.code === 'string') byCode.set(t.code.toLowerCase(), t);
  const seen = new Set(), out = [];
  let skipped = 0;
  for (const u of prices || []) {
    const key = String(u?.code ?? '').toLowerCase();
    const t = byCode.get(key);
    if (!t || seen.has(key)) continue;
    if (!Number.isFinite(u.price) || u.price <= 0 || u.price > MAX_PRICE) continue;
    if (t[right] === u.price) continue;
    seen.add(key);
    if (!CODE_RE.test(t.code)) { skipped++; continue; }
    out.push({ code: t.code, name: t.name, oldPrice: t[right], newPrice: u.price });
  }
  return { diffs: out, skipped };
}

export const instSyncDiff = (prices, table, rights) => instSyncScan(prices, table, rights).diffs;
// Table rows whose price differs but whose code the hub would refuse (not updatable here).
export const instSyncSkipped = (prices, table, rights) => instSyncScan(prices, table, rights).skipped;
