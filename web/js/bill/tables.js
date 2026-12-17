// Pure builder for the BILL per-fund detail tables (legacy tabs, index.html 4100-4632 and the OP/IP tables before them).
// Input is the whitelisted erp.billing object; absent sections are null. Sets without rows are left out.
import { billIsTotalMonth } from './model.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const clampPct = (v) => (isNum(v) ? Math.min(100, Math.max(0, v)) : 0);

// kind: text | int | baht | pct | bar (bar = 0-100 share drawn as a CSS width)
const T = (key, label) => ({ key, label, num: false, kind: 'text' });
const I = (key, label) => ({ key, label, num: true, kind: 'int' });
const B = (key, label) => ({ key, label, num: true, kind: 'baht' });
const P = (key, label) => ({ key, label, num: true, kind: 'pct' });

// Sum of a numeric key over rows; null when no row has a number (never a fake 0).
const sum = (rows, key) => {
  const v = rows.map((r) => r[key]).filter(isNum);
  return v.length ? v.reduce((a, x) => a + x, 0) : null;
};
const totalOf = (rows, cols, first, skip) => {
  const t = { [cols[0].key]: first || 'รวม' };
  for (const c of cols.slice(1)) if (c.num && !(skip || []).includes(c.key)) t[c.key] = sum(rows, c.key);
  return t;
};
const monthRows = (section, skipTotal) => arr(section && section.months).filter((m) => m && !(skipTotal && billIsTotalMonth(m)));

function monthly(id, title, section, cols, opts) {
  const rows = monthRows(section, opts && opts.skipTotal);
  return rows.length ? { id, title, columns: cols, rows, total: totalOf(rows, cols, 'รวม', opts && opts.noTotal) } : null;
}

const MONTH = T('month', 'เดือน');
const OPIP_COLS = [MONTH, I('opCnt', 'OP (ครั้ง)'), B('opComp', 'OP ชดเชย'), I('ipCnt', 'IP (ครั้ง)'), B('ipComp', 'IP ชดเชย'), B('total', 'รวมชดเชย')];

function claim(id, title, section, withBar) {
  const items = arr(section && section.items).filter((r) => r && typeof r === 'object');
  if (!items.length) return null;
  const totalComp = sum(items, 'comp');
  const max = Math.max(0, ...items.map((r) => (isNum(r.comp) ? r.comp : 0)));
  const cols = [T('code', 'รหัส'), T('name', 'รายการ'), I('count', 'ครั้ง'), B('comp', 'ชดเชย (บาท)')];
  let rows = items;
  if (withBar) {
    cols.push({ key: 'share', label: 'สัดส่วน', num: false, kind: 'bar' });
    cols.push(P('pct', '% ของยอดรวม'));
    rows = items.map((r) => ({
      ...r,
      share: max > 0 ? clampPct((r.comp / max) * 100) : 0, // bar length, relative to the largest item as legacy
      pct: totalComp > 0 && isNum(r.comp) ? (r.comp / totalComp) * 100 : null,
    }));
  }
  const total = { code: `รวม ${items.length} รายการ`, name: '', count: sum(items, 'count'), comp: totalComp };
  if (withBar) { total.pct = totalComp > 0 ? 100 : null; }
  return { id, title, columns: cols, rows, total };
}

function otherFunds(d) {
  const sec = d && d.otherFunds;
  const src = monthRows(sec);
  if (!src.length) return null;
  const parts = ['sso', 'prb', 'bkk', 'bmta', 'teacher', 'srt'];
  // The row/total sum is built from the parts, never from the upstream totalAll (legacy bug fixed in the v2 report).
  const rows = src.map((r) => ({ ...r, total: parts.reduce((a, k) => a + (isNum(r[k]) ? r[k] : 0), 0) }));
  const cols = [MONTH, B('sso', 'ประกันสังคม'), B('prb', 'พรบ.'), B('bkk', 'กทม.'), B('bmta', 'ขสมก.'), B('teacher', 'ครูเอกชน'), B('srt', 'รฟท.'), B('total', 'รวม')];
  const total = totalOf(rows, cols);
  const s = sec.summary;
  // Teacher/SRT totals absent upstream stay "—" rather than a made-up 0.
  for (const k of ['teacher', 'srt']) if (!s || !isNum(s['total' + (k === 'teacher' ? 'Teacher' : 'Srt')])) total[k] = null;
  return { id: 'other', title: 'กองทุนอื่น', columns: cols, rows, total };
}

function rh(d) {
  const ms = monthRows(d && d.rh);
  let last = 0;
  ms.forEach((m, i) => { if (isNum(m.comp) && m.comp > 0) last = i; });
  const rows = ms.slice(0, last + 1);
  if (!rows.length) return null;
  const label = d.rh.source === 'SMT' ? 'ยอดโอน SMT กองทุน RH (บาท)' : 'ชดเชย (บาท)';
  const cols = [MONTH, B('comp', label)];
  return { id: 'rh', title: 'RH', columns: cols, rows, total: totalOf(rows, cols) };
}

function kidney(d) {
  const k = d && d.kidney;
  const items = arr(k && k.items).filter((r) => r && typeof r === 'object');
  if (items.length) {
    const cols = [T('code', 'รหัส'), T('name', 'รายการ (ชีตไต)'), I('count', 'ครั้ง'), B('comp', 'ชดเชย (บาท)')];
    return { id: 'kidney', title: 'ไตวาย', columns: cols, rows: items, total: { code: 'รวม', name: '', count: sum(items, 'count'), comp: sum(items, 'comp') } };
  }
  return monthly('kidney', 'ไตวาย', k, [MONTH, I('count', 'ครั้ง'), B('comp', 'ชดเชย (บาท)')]);
}

function opFixed(d) {
  const f = d && d.opFixed;
  const rows = arr(f && f.items).filter((r) => r && typeof r === 'object');
  if (!rows.length) return null;
  const cols = [MONTH, T('item', 'รายการ'), B('amount', 'ยอดเงิน (บาท)'), T('note', 'หมายเหตุ')];
  return { id: 'opFixed', title: 'OP fixed-rate', columns: cols, rows, total: { month: 'รวม (สุทธิ)', item: '', amount: isNum(f.net) ? f.net : null, note: '' } };
}

function ipSum(d) {
  const s = d && d.ipSum;
  if (!s) return null;
  const rows = [['laborCut68', 'หักค่าแรง ปีงบ 68'], ['laborCutCum', 'หักค่าแรงสะสม'], ['laborCutRemain', 'หักค่าแรงคงเหลือ']]
    .map(([k, label]) => ({ item: label, amount: isNum(s[k]) ? s[k] : null }));
  if (rows.every((r) => r.amount === null)) return null;
  return { id: 'ipSum', title: 'IP ตัดค่าแรง', columns: [T('item', 'รายการ'), B('amount', 'ยอด (บาท)')], rows, total: null };
}

function smt(d) {
  const f = arr(d && d.smt && d.smt.byFund).filter((r) => r && typeof r.code === 'string');
  if (!f.length) return null;
  const totalNet = sum(f, 'net');
  const rows = f.map((r) => ({ ...r, pct: totalNet > 0 && isNum(r.net) ? (r.net / totalNet) * 100 : null }));
  const cols = [T('code', 'รหัสกองทุน'), I('count', 'จำนวนรายการ'), B('amount', 'ยอดเงิน (บาท)'), B('net', 'เงินโอนสุทธิ (บาท)'), P('pct', '% สุทธิ')];
  const total = totalOf(rows, cols, 'รวม', ['pct']);
  total.pct = totalNet > 0 ? 100 : null;
  return { id: 'smt', title: 'SMT รายกองทุน', columns: cols, rows, total };
}

function pivotMap(d) {
  const rows = arr(d && d.pivotMap && d.pivotMap.mappings).filter((r) => r && typeof r === 'object');
  if (!rows.length) return null;
  return { id: 'pivotMap', title: 'ตารางเทียบรหัสกองทุน', columns: [T('subFund', 'กองทุนย่อยเฉพาะด้าน'), T('shortCode', 'ชื่อย่อ'), T('mainFund', 'กองทุนหลัก')], rows, total: null };
}

export function billTables(d) {
  if (!d) return [];
  return [
    monthly('op', 'OP รายเดือน', d.op, [MONTH, I('totalCases', 'ทั้งหมด'), I('passed', 'ผ่าน'), I('notPassed', 'ไม่ผ่าน'), B('opaeComp', 'OPAE'), B('erComp', 'ER'), B('ucepTotal', 'UCEP'),
      B('ambulComp', 'พาหนะ'), B('walkinTotal', 'walkin'), B('ttmComp', 'TTM'), B('pcTotal', 'PC'), B('prosTotal', 'อวัยวะเทียม'), B('thalassemia', 'TLM')]),
    opFixed(d),
    monthly('ip', 'IP รายเดือน', d.ip, [MONTH, I('totalCases', 'Admit ทั้งหมด'), I('passed', 'ผ่าน'), I('notPassed', 'ไม่ผ่าน'), P('pctNotPassed', '% ไม่ผ่าน'), { ...B('sumAdjRW', 'AdjRW') },
      B('compBeforeCut', 'ชดเชยก่อนหัก'), B('laborCut', 'หักค่าแรง'), B('compAfterCut', 'ชดเชยหลังหัก'), B('baseRate', 'Base Rate')], { noTotal: ['pctNotPassed', 'baseRate'] }),
    ipSum(d),
    monthly('anc', 'ANC', d.anc, [MONTH, B('familyComp', 'วางแผน'), B('prtComp', 'PRT'), B('ironComp', 'ธาตุเหล็ก'), B('dentalComp', 'ทันตกรรม'), B('scanComp', 'อัลตราซาวด์'),
      B('ancComp', 'ฝากครรภ์'), B('labComp', 'LAB'), B('postnatalComp', 'หลังคลอด'), B('totalAll', 'รวม')]),
    monthly('ofc', 'OFC', d.ofc, OPIP_COLS, { skipTotal: true }),
    monthly('lgo', 'LGO', d.lgo, OPIP_COLS, { skipTotal: true }),
    monthly('telemed', 'Telemedicine', d.telemed, [MONTH, I('count', 'ครั้ง'), B('comp', 'ชดเชย')]),
    kidney(d),
    rh(d),
    monthly('hcDrug', 'HC-Drug', d.hcDrug, [MONTH, I('strokeCnt', 'Stroke (ครั้ง)'), B('strokeComp', 'Stroke ชดเชย'), I('stemiCnt', 'STEMI (ครั้ง)'), B('stemiComp', 'STEMI ชดเชย'), B('total', 'รวม')]),
    otherFunds(d),
    claim('ktp', 'KTP-Claim', d.ktpClaim, false),
    claim('moph', 'MOPH-Claim', d.mophClaim, true),
    smt(d),
    pivotMap(d),
  ].filter(Boolean);
}

// Unknown or missing id selects the first table.
export function billSelectTable(tables, id) {
  const list = arr(tables);
  return list.find((t) => t.id === id) || list[0] || null;
}
