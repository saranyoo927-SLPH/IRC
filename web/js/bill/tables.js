// Pure builder for the BILL per-fund detail tables (legacy tabs, index.html 4100-4632 and the OP/IP tables before them).
// Input is the whitelisted erp.billing object; absent sections are null, but the hub turns missing numbers into 0.
// Sets without rows are left out.
import { billIsTotalMonth, isNum, arr, clampPct, n0, BILL_BLANK_NOTE } from './model.js';

// kind: text | int | baht | pct | bar (bar = 0-100 share drawn as a CSS width)
const T = (key, label) => ({ key, label, num: false, kind: 'text' });
// Long free text (item names, notes): may break lines so the table fits its card instead of scrolling sideways.
const W = (key, label) => ({ ...T(key, label), wrap: true });
const I = (key, label) => ({ key, label, num: true, kind: 'int' });
const B = (key, label) => ({ key, label, num: true, kind: 'baht' });
const P = (key, label) => ({ key, label, num: true, kind: 'pct' });

// Sum of a numeric key over rows; null when no row has a number (never a fake 0).
const sum = (rows, key) => {
  const v = rows.map((r) => r[key]).filter(isNum);
  return v.length ? v.reduce((a, x) => a + x, 0) : null;
};
// Legacy showed summary.* in the total row. The hub caps item lists, so a row sum can undercount: prefer a non-zero summary value.
const pick = (s, key, rowSum) => (s && isNum(s[key]) && s[key] !== 0 ? s[key] : rowSum);

// sumMap: column key -> summary key (preferred when non-zero). skip: columns with no total.
const totalOf = (rows, cols, { first = 'รวม', skip = [], summary = null, sumMap = {} } = {}) => {
  const t = { [cols[0].key]: first };
  for (const c of cols.slice(1)) {
    if (!c.num || skip.includes(c.key)) continue;
    t[c.key] = sumMap[c.key] ? pick(summary, sumMap[c.key], sum(rows, c.key)) : sum(rows, c.key);
  }
  return t;
};
const monthRows = (section, skipTotal) => arr(section && section.months).filter((m) => m && !(skipTotal && billIsTotalMonth(m)));

function monthly(id, title, section, cols, opts = {}) {
  const rows = monthRows(section, opts.skipTotal);
  return rows.length ? { id, title, columns: cols, rows, total: totalOf(rows, cols, { skip: opts.noTotal, summary: section.summary, sumMap: opts.sumMap }) } : null;
}

const MONTH = T('month', 'เดือน');
const OPIP_COLS = [MONTH, I('opCnt', 'OP (ครั้ง)'), B('opComp', 'OP ชดเชย'), I('ipCnt', 'IP (ครั้ง)'), B('ipComp', 'IP ชดเชย'), B('total', 'รวมชดเชย')];
const OPIP_MAP = { opCnt: 'totalOpCnt', opComp: 'totalOpComp', ipCnt: 'totalIpCnt', ipComp: 'totalIpComp', total: 'totalAll' };

function claim(id, title, section, withBar) {
  const items = arr(section && section.items).filter((r) => r && typeof r === 'object');
  if (!items.length) return null;
  const s = section.summary;
  const totalComp = pick(s, 'totalComp', sum(items, 'comp'));
  const max = Math.max(0, ...items.map((r) => (isNum(r.comp) ? r.comp : 0)));
  const cols = [T('code', 'รหัส'), W('name', 'รายการ'), I('count', 'ครั้ง'), B('comp', 'ชดเชย (บาท)')];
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
  const n = pick(s, 'totalItems', items.length);
  const total = { code: `รวม ${n} รายการ`, name: '', count: pick(s, 'totalCount', sum(items, 'count')), comp: totalComp };
  if (withBar) total.pct = totalComp > 0 ? 100 : null;
  return { id, title, columns: cols, rows, total };
}

function otherFunds(d) {
  const sec = d && d.otherFunds;
  const src = monthRows(sec);
  if (!src.length) return null;
  const s = sec.summary;
  // The hub turns an absent teacher/SRT figure into 0, so absent = summary null and every row 0 (v2 omits those lines too).
  const absent = (rk, sk) => !(s && isNum(s[sk])) && src.every((r) => !r[rk]);
  const parts = [['sso', 'ประกันสังคม'], ['prb', 'พรบ.'], ['bkk', 'กทม.'], ['bmta', 'ขสมก.'], ['teacher', 'ครูเอกชน', 'totalTeacher'], ['srt', 'รฟท.', 'totalSrt']]
    .filter(([k, , sk]) => !(sk && absent(k, sk)));
  // Row and grand totals are the sum of the visible parts, never upstream totalAll (legacy bug fixed in the v2 report).
  const rows = src.map((r) => ({ ...r, total: parts.reduce((a, [k]) => a + (isNum(r[k]) ? r[k] : 0), 0) }));
  const cols = [MONTH, ...parts.map(([k, label]) => B(k, label)), B('total', 'รวม')];
  return { id: 'other', title: 'กองทุนอื่น', columns: cols, rows, total: totalOf(rows, cols) };
}

function rh(d) {
  const ms = monthRows(d && d.rh);
  let last = -1;
  ms.forEach((m, i) => { if (isNum(m.comp) && m.comp > 0) last = i; });
  const rows = ms.slice(0, last + 1);
  if (!rows.length) return null;
  const cols = [MONTH, B('comp', d.rh.source === 'SMT' ? 'ยอดโอน SMT กองทุน RH (บาท)' : 'ชดเชย (บาท)')];
  return { id: 'rh', title: 'RH', columns: cols, rows, total: totalOf(rows, cols, { summary: d.rh.summary, sumMap: { comp: 'totalComp' } }) };
}

function kidney(d) {
  const k = d && d.kidney;
  const map = { count: 'totalCount', comp: 'totalComp' };
  // Legacy: the month table; the item table only when there are no months (4243).
  const m = monthly('kidney', 'ไตวาย', k, [MONTH, I('count', 'จำนวนรายการ'), B('comp', 'จำนวนเงิน (บาท)')], { sumMap: map });
  if (m) return m;
  const items = arr(k && k.items).filter((r) => r && typeof r === 'object');
  if (!items.length) return null;
  const cols = [T('code', 'รหัส'), W('name', 'รายการ (ชีตไต)'), I('count', 'ครั้ง'), B('comp', 'ชดเชย (บาท)')];
  return { id: 'kidney', title: 'ไตวาย', columns: cols, rows: items, total: { ...totalOf(items, cols, { summary: k.summary, sumMap: map }), name: '' } };
}

// Calendar order of a 'ต.ค. 69' label; anything else sorts last.
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const monthOrder = (label) => {
  const [m, y] = String(label).split(' ');
  const i = TH_MONTHS.indexOf(m);
  return i >= 0 && /^\d+$/.test(y || '') ? Number(y) * 12 + i : Number.MAX_SAFE_INTEGER;
};

// The table lists capitation allocations and OP ANYWHERE only (owner, 2026-12-31). SMT words an allocation in several ways:
// "OP จัดสรรพลางก่อน…", "OP สป.สธ. ปี 69…", "OP ครบประมาณการรายรับ…". REFER, appeals and D1/DDSA/DKTP lots are not listed.
const isAllocation = (item) => /พลางก่อน|เหมาจ่าย|สป\.\s*สธ\.|ประมาณการรายรับ|ANYWHERE/i.test(item) && !/REFER|อุทธรณ์/i.test(item);

// OP and PP capitation in one table. `op` carries the OP-only amount: the PP money is already inside the SMT PP card, so
// the OP fund card (CARD_RULES) and the OP chart (billFundMonthly) must not count the PP rows again. Those two keep every OP
// transfer (cardRows, f.net), refunds included, so they can differ from the total shown here.
function opFixed(d) {
  const f = (d && d.opFixed) || {};
  const p = (d && d.ppFixed) || {};
  const rowsOf = (s, isOp) => arr(s.items).filter((r) => r && typeof r === 'object')
    .map((r) => ({ ...r, month: r.month || '—', item: r.item || '—', note: r.note || '—', op: isOp ? r.amount : null }));
  const cardRows = rowsOf(f, true);
  const op = cardRows.filter((r) => isAllocation(r.item));
  const pp = rowsOf(p, false);
  if (!op.length && !pp.length) return null;
  const rows = pp.length ? [...op, ...pp].sort((a, b) => monthOrder(a.month) - monthOrder(b.month)) : op;
  const cols = [MONTH, W('item', 'รายการ'), B('amount', 'ยอดเงิน (บาท)'), W('note', 'หมายเหตุ')];
  const amt = (list) => sum(list, 'amount');
  const out = amt(rows.filter((r) => r.amount < 0));
  const figures = [{ label: 'รวมรับโอน', value: amt(rows.filter((r) => r.amount > 0)) }];
  if (out !== null) figures.push({ label: 'รวมหักคืน', value: out });
  if (pp.length) figures.push({ label: 'สุทธิ OP', value: amt(op) }, { label: 'สุทธิ PP', value: amt(pp) });
  return {
    id: 'opFixed', title: 'OP/PP เหมาจ่ายรายหัว', cardTitle: 'OP เหมาจ่ายรายหัว', columns: cols, rows, cardRows,
    total: { month: 'ยอดสุทธิ', item: '', amount: amt(rows), note: '', op: isNum(f.net) ? f.net : null },
    figures,
  };
}

function ipSum(d) {
  const s = d && d.ipSum;
  if (!s) return null;
  const rows = [['laborCut68', 'หักค่าแรง ปีงบ 68'], ['laborCutCum', 'หักค่าแรงสะสม'], ['laborCutRemain', 'หักค่าแรงคงเหลือ']]
    .map(([k, label]) => ({ item: label, amount: isNum(s[k]) ? s[k] : null }));
  if (rows.every((r) => !r.amount)) return null; // null or the hub's 0 for an absent figure
  return { id: 'ipSum', title: 'IP ตัดค่าแรง', columns: [T('item', 'รายการ'), B('amount', 'ยอด (บาท)')], rows, total: null };
}

function smt(d) {
  const f = arr(d && d.smt && d.smt.byFund).filter((r) => r && typeof r.code === 'string');
  if (!f.length) return null;
  const s = d.smt.summary;
  const totalNet = pick(s, 'totalNet', sum(f, 'net'));
  const rows = f.map((r) => ({ ...r, pct: totalNet > 0 && isNum(r.net) ? (r.net / totalNet) * 100 : null }));
  const cols = [T('code', 'รหัสกองทุน'), I('count', 'จำนวนรายการ'), B('amount', 'ยอดเงิน (บาท)'), B('net', 'เงินโอนสุทธิ (บาท)'), P('pct', '% สุทธิ')];
  const total = totalOf(rows, cols, { skip: ['pct'], summary: s, sumMap: { count: 'totalRecords', amount: 'totalAmount', net: 'totalNet' } });
  total.pct = totalNet > 0 ? 100 : null;
  const fig = (label, k) => ({ label, value: isNum(s && s[k]) ? s[k] : null });
  const figures = s ? [fig('ยอดรวม SMT', 'totalAmount'), fig('ยอดโอนสุทธิ', 'totalNet'), fig('ชะลอการโอน', 'totalDeferred'), fig('หักคืน', 'totalDeducted')] : [];
  return { id: 'smt', title: 'SMT รายกองทุน', columns: cols, rows, total, figures };
}

function pivotMap(d) {
  const rows = arr(d && d.pivotMap && d.pivotMap.mappings).filter((r) => r && typeof r === 'object');
  if (!rows.length) return null;
  return { id: 'pivotMap', title: 'ตารางเทียบรหัสกองทุน', columns: [W('subFund', 'กองทุนย่อยเฉพาะด้าน'), T('shortCode', 'ชื่อย่อ'), W('mainFund', 'กองทุนหลัก')], rows, total: null };
}

export function billTables(d) {
  if (!d) return [];
  const pulled = !!d.nhso; // figures from สปสช.: LAB is inside ฝากครรภ์, and a figure only the sheet has may be missing
  const list = tablesOf(d, pulled);
  if (pulled) list.forEach((t) => { if (t.id === 'op' || t.id === 'ip' || t.id === 'other') t.note = BILL_BLANK_NOTE; });
  return list;
}

function tablesOf(d, pulled) {
  return [
    monthly('op', 'OP รายเดือน', d.op, [MONTH, I('totalCases', 'ทั้งหมด'), I('passed', 'ผ่าน'), I('notPassed', 'ไม่ผ่าน'), B('opaeComp', 'OPAE'), B('erComp', 'ER'), B('ucepTotal', 'UCEP'),
      B('ambulComp', 'พาหนะ'), B('walkinTotal', 'walkin'), B('ttmComp', 'TTM'), B('pcTotal', 'PC'), B('prosTotal', 'อวัยวะเทียม'), B('thalassemia', 'TLM')]),
    opFixed(d),
    monthly('ip', 'IP รายเดือน', d.ip, [MONTH, I('totalCases', 'Admit ทั้งหมด'), I('passed', 'ผ่าน'), I('notPassed', 'ไม่ผ่าน'), P('pctNotPassed', '% ไม่ผ่าน'), I('sumAdjRW', 'AdjRW'),
      B('compBeforeCut', 'ชดเชยก่อนหัก'), B('laborCut', 'หักค่าแรง'), B('compAfterCut', 'ชดเชยหลังหัก'), B('baseRate', 'Base Rate')], { noTotal: ['pctNotPassed', 'baseRate'] }),
    ipSum(d),
    monthly('anc', 'ANC', d.anc, [MONTH, B('familyComp', 'วางแผน'), B('prtComp', 'PRT'), B('ironComp', 'ธาตุเหล็ก'), B('dentalComp', 'ทันตกรรม'), B('scanComp', 'อัลตราซาวด์'),
      B('ancComp', pulled ? 'ฝากครรภ์ (รวม LAB)' : 'ฝากครรภ์'), ...(pulled ? [] : [B('labComp', 'LAB')]), B('postnatalComp', 'หลังคลอด'), B('totalAll', 'รวม')],
    { sumMap: { familyComp: 'totalFamily', prtComp: 'totalPrt', ironComp: 'totalIron', dentalComp: 'totalDental', scanComp: 'totalScan', ancComp: 'totalAnc', labComp: 'totalLab', postnatalComp: 'totalPostnatal', totalAll: 'totalAll' } }),
    monthly('ofc', 'OFC', d.ofc, OPIP_COLS, { skipTotal: true, sumMap: OPIP_MAP }),
    monthly('lgo', 'LGO', d.lgo, OPIP_COLS, { skipTotal: true }), // sum of the real months: the legacy "รวม" row bug fix
    monthly('telemed', 'Telemedicine', d.telemed, [MONTH, I('count', 'ครั้ง'), B('comp', 'ชดเชย')], { sumMap: { count: 'totalCount', comp: 'totalComp' } }),
    kidney(d),
    rh(d),
    monthly('hcDrug', 'HC-Drug', d.hcDrug, [MONTH, I('strokeCnt', 'Stroke (ครั้ง)'), B('strokeComp', 'Stroke ชดเชย'), I('stemiCnt', 'STEMI (ครั้ง)'), B('stemiComp', 'STEMI ชดเชย'), B('total', 'รวม')],
    { sumMap: { strokeCnt: 'totalStrokeCnt', strokeComp: 'totalStrokeComp', stemiCnt: 'totalStemiCnt', stemiComp: 'totalStemiComp', total: 'totalAll' } }),
    otherFunds(d),
    claim('ktp', 'KTP-Claim', d.ktpClaim, false),
    claim('moph', 'MOPH-Claim', d.mophClaim, true),
    smt(d),
    pivotMap(d),
  ].filter(Boolean);
}

// pivotMap is a reference mapping, not billing data: on its own it is an empty year.
export const billHasData = (tables) => arr(tables).some((t) => t.id !== 'pivotMap');

// Dashboard fund cards, one per fund table, read from the same total rows as the fund-table page so the figures match.
// A rule reads one row (the total row for the amount, each data row to count months). `other` gets one card per fund column.
// Tables not listed (ipSum, smt, pivotMap, unknown ids) get no card.
const col = (key) => () => (r) => r[key];
// OP has no "รวม" column: its card is the sum of every money column, a missing one counting 0; none present → null.
function opMoney(t) {
  const keys = t.columns.filter((c) => c.kind === 'baht').map((c) => c.key);
  return (r) => {
    if (!keys.some((k) => isNum(r[k]))) return null;
    return keys.reduce((a, k) => a + n0(r[k]), 0);
  };
}
const CARD_RULES = {
  op: opMoney,
  opFixed: col('op'), // OP rows only
  // IP picks one column for the whole card (after-cut when its total has a figure) so the card equals a total-row cell;
  // the monthly chart (billFundMonthly) mixes the two month by month instead.
  ip: (t) => (isNum(t.total.compAfterCut) && t.total.compAfterCut > 0 ? (r) => r.compAfterCut : (r) => r.compBeforeCut),
  anc: col('totalAll'),
  ofc: col('total'), lgo: col('total'), hcDrug: col('total'),
  telemed: col('comp'), kidney: col('comp'), rh: col('comp'), ktp: col('comp'), moph: col('comp'),
};

function cardOf(t, group, name, valueOf) {
  const amount = valueOf(t.total);
  if (!isNum(amount) || amount === 0) return null;
  const hasMonth = t.columns[0] && t.columns[0].key === 'month';
  const counted = (r) => { const v = valueOf(r); return isNum(v) && v !== 0 && !!r.month && r.month !== '—'; };
  // 0 months next to a non-zero amount reads as a contradiction (amount from a summary, or undated rows): show no count.
  const n = hasMonth ? new Set((t.cardRows || t.rows).filter(counted).map((r) => r.month)).size : 0;
  return { id: t.id, group, name, amount, months: n > 0 ? n : null, pct: null };
}

export function billTableCards(tables) {
  const out = [];
  for (const t of arr(tables)) {
    if (!t || !t.total) continue;
    if (t.id === 'other') {
      for (const c of t.columns) {
        if (c.kind !== 'baht' || c.key === 'total') continue;
        out.push(cardOf(t, t.title, c.label, (r) => r[c.key]));
      }
    } else if (CARD_RULES[t.id]) {
      out.push(cardOf(t, t.cardTitle || t.title, null, CARD_RULES[t.id](t)));
    }
  }
  const cards = out.filter(Boolean);
  const base = cards.reduce((a, c) => a + (c.amount > 0 ? c.amount : 0), 0);
  for (const c of cards) c.pct = c.amount > 0 && base > 0 ? (c.amount / base) * 100 : null;
  return cards.sort((a, b) => b.amount - a.amount);
}

// Unknown or missing id selects the first table.
export function billSelectTable(tables, id) {
  const list = arr(tables);
  return list.find((t) => t.id === id) || list[0] || null;
}
