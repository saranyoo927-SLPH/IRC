// Pure logic for the BILL dashboard. Input is the whitelisted billing object from erp.billing; absent sections are null.
import { fmtNum, fmtBaht, fmtDateTimeBE } from '../format.js';

export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const arr = (v) => (Array.isArray(v) ? v : []);
export const n0 = (v) => (isNum(v) ? v : 0);
const millions = (v) => (isNum(v) ? `${(v / 1e6).toFixed(2)} ล้านบาท` : '—');
const pctOf = (part, base) => (isNum(part) && isNum(base) && base > 0 ? (part / base) * 100 : null);
const pctText = (p) => (p === null ? 'ไม่มีข้อมูล' : `${p.toFixed(2)}% ของยอดคงเหลือรวม`);

const smtFunds = (d) => arr(d && d.smt && d.smt.byFund);
const smtMonths = (d) => arr(d && d.smt && d.smt.byMonth);

const PIVOT_NAME = { OP: 'กองทุนผู้ป่วยนอก', IP: 'กองทุนผู้ป่วยใน', PP: 'กองทุนสร้างเสริมสุขภาพ' };

// Amount for OP/IP/PP: SMT fund code first, then the pivot fund by name. Null when neither has it.
function heroAmount(d, code) {
  const f = smtFunds(d).find((x) => x && x.code === code);
  if (f && isNum(f.remain) && f.remain > 0) return f.remain;
  const p = arr(d && d.pivot && d.pivot.funds).find((x) => x && typeof x.name === 'string' && x.name.includes(PIVOT_NAME[code]));
  return p && isNum(p.amount) ? p.amount : null;
}

export function billHeroTiles(d) {
  const sum = (d && d.smt && d.smt.summary) || {};
  const pivotFunds = d && d.pivot ? arr(d.pivot.funds) : null;
  const node = d && d.pivot && isNum(d.pivot.totalAmount) ? d.pivot.totalAmount : null;
  const remainSum = smtFunds(d).reduce((a, f) => a + n0(f && f.remain), 0);
  const base = remainSum > 0 ? remainSum : node;
  const share = (code) => { const a = heroAmount(d, code); return { value: millions(a), sub: pctText(pctOf(a, base)) }; };
  const op = share('OP');
  const ip = share('IP');
  const pp = share('PP');
  return [
    { icon: 'wallet', st: 'ok', label: 'ยอด SMT สุทธิ', value: fmtBaht(sum.totalNet), sub: 'ยอดโอนสุทธิจาก SMT' },
    { icon: 'list-checks', st: 'info', label: 'จำนวนกองทุน', value: pivotFunds ? fmtNum(pivotFunds.length) : '—', sub: 'กองทุนในชีต Pivot' },
    { icon: 'file-text', st: 'info', label: 'จำนวนรายการ', value: fmtNum(sum.totalRecords), sub: 'รายการโอนใน SMT' },
    { icon: 'banknote', st: 'ok', label: 'ยอดรวมกองทุน', value: millions(node), sub: 'ยอดรวมทุกกองทุนใน Pivot' },
    { icon: 'receipt', st: 'ok', label: 'ผู้ป่วยนอก (OP)', value: op.value, sub: op.sub },
    { icon: 'activity', st: 'ok', label: 'ผู้ป่วยใน (IP)', value: ip.value, sub: ip.sub },
    { icon: 'users', st: 'ok', label: 'สร้างเสริมสุขภาพ (PP)', value: pp.value, sub: pp.sub },
  ];
}

export function billFundCards(d) {
  const names = {};
  for (const m of arr(d && d.pivotMap && d.pivotMap.mappings)) {
    if (m && m.mainFund && !names[m.shortCode]) names[m.shortCode] = m.mainFund;
  }
  const funds = smtFunds(d).filter((f) => f && typeof f.code === 'string');
  const total = funds.reduce((a, f) => a + n0(f.remain), 0);
  return funds.map((f) => ({ code: f.code, name: names[f.code] || f.code, remain: isNum(f.remain) ? f.remain : null, pct: total > 0 ? (n0(f.remain) / total) * 100 : null }));
}

export const OP_FIELDS = ['opaeComp', 'erComp', 'ucepTotal', 'ambulComp', 'walkinTotal', 'ttmComp', 'pcTotal', 'prosTotal', 'rh'];
// LGO/OFC sheets carry a "รวม" month row; counting it again would double the total.
export const billIsTotalMonth = (m) => !!m && typeof m.month === 'string' && m.month.trim() === 'รวม';
const rows = (section, valueOf, skipTotal) => {
  const ms = arr(section && section.months).filter((m) => m && typeof m.month === 'string' && !(skipTotal && billIsTotalMonth(m)));
  return ms.length ? { labels: ms.map((m) => m.month), values: ms.map(valueOf) } : null;
};

// Monthly series for one fund code; null when there is none (never estimated).
// source: 'fund' = the fund's own section, 'smt' = smt.byMonth[].byFund (SMT transfers).
// OP reads OP เหมาจ่ายรายหัว (opFixed items summed by month; undated rows in a last "ไม่ระบุเดือน" bar), the OP part of the
// OP/PP เหมาจ่ายรายหัว table its "เปิดตาราง" opens (owner, 2026-12-21). The table's PP rows (ppFixed) stay out: the PP card has them. OP รายเดือน has its own card.
// IP falls back to compBeforeCut per month (a real figure, as legacy). LGO reads `total` on purpose: the legacy chart read
// fields LGO rows never carry. The hub sends no `amount` for HD/RH, so `comp` is the only field. TTM (แพทย์แผนไทย) has no
// table of its own (Telemedicine is a different fund), so it reads SMT.
const UNDATED = 'ไม่ระบุเดือน';
function opFixedByMonth(f) {
  const sums = new Map();
  for (const r of arr(f && f.items)) {
    if (!r || !isNum(r.amount)) continue;
    const m = typeof r.month === 'string' && r.month.trim() && r.month.trim() !== '—' ? r.month.trim() : UNDATED;
    sums.set(m, (sums.get(m) || 0) + r.amount);
  }
  if (!sums.size) return null;
  const labels = [...sums.keys()].filter((m) => m !== UNDATED).concat(sums.has(UNDATED) ? [UNDATED] : []);
  return { labels, values: labels.map((m) => sums.get(m)) };
}

export function billFundMonthly(d, code) {
  if (!d) return null;
  let own = null;
  if (code === 'OP') own = opFixedByMonth(d.opFixed);
  else if (code === 'IP') own = rows(d.ip, (m) => (isNum(m.compAfterCut) || isNum(m.compBeforeCut) ? n0(m.compAfterCut) || n0(m.compBeforeCut) : null)); // null: not entered yet
  else if (code === 'HD') own = rows(d.kidney, (m) => n0(m.comp));
  else if (code === 'LGO') own = rows(d.lgo, (m) => n0(m.total), true);
  else if (code === 'RH') own = rows(d.rh, (m) => n0(m.comp));
  if (own) return { ...own, source: 'fund' };
  const months = smtMonths(d);
  if (!months.some((m) => m && m.byFund && isNum(m.byFund[code]) && m.byFund[code] !== 0)) return null;
  return { labels: months.map((m) => m.month), values: months.map((m) => n0(m.byFund && m.byFund[code])), source: 'smt' };
}

export function billFundStats(values) {
  const v = arr(values).filter(isNum);
  if (!v.length) return null;
  const total = v.reduce((a, x) => a + x, 0);
  return { total, max: Math.max(...v), min: Math.min(...v), avg: total / v.length };
}

export function billSmtSeries(d) {
  const ms = smtMonths(d);
  const col = (k) => ms.map((m) => (isNum(m && m[k]) ? m[k] : null));
  return { labels: ms.map((m) => m.month), amount: col('amount'), deferred: col('deferred'), deducted: col('deducted'), remain: col('remain') };
}

export function billDqNote(d) {
  const q = d && d.smt && d.smt.quality;
  const s = d && d.smt && d.smt.summary;
  const out = [];
  if (q && n0(q.duplicateCount) > 0) out.push(`แถวซ้ำ ${fmtNum(q.duplicateCount)} แถว ยอด ${fmtNum(q.duplicateNet)} บาท`);
  if (q && n0(q.codeFixedCount) > 0) out.push(`แก้รหัส ${fmtNum(q.codeFixedCount)} รายการ`);
  if (s && n0(s.heldPendingCount) > 0) out.push(`รอดำเนินการ ${fmtNum(s.heldPendingCount)} รายการ ${fmtNum(s.heldPending)} บาท`);
  if (s && n0(s.heldReleased) > 0) out.push(`ชะลอแล้วโอนภายหลัง ${fmtNum(s.heldReleased)} บาท`);
  return out.join(' · ');
}

export function billFyNote(fy, fyReturned) {
  return isNum(fyReturned) && fyReturned !== Number(fy) ? 'ข้อมูลที่ได้เป็นของปีงบ ' + fyReturned : '';
}

// "ข้อมูล ณ …" of a Claim Center page. d.nhso is there only when the year is served from the figures pulled from สปสช.
const STALE_DAYS = 7;
export function billAsOf(d, meta) {
  const cached = meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : '';
  const at = d && d.timestamp ? `${d.nhso ? 'ข้อมูลจาก สปสช. ณ' : 'ข้อมูล ณ'} ${fmtDateTimeBE(d.timestamp)} น.` : '';
  return [at, cached].filter(Boolean).join(' · ');
}
export function billNhsoNotes(d, nowMs = Date.now()) {
  if (!d || !d.nhso) return [];
  const days = Math.floor((nowMs - Date.parse(d.timestamp)) / 86400000);
  return [
    days >= STALE_DAYS ? `ข้อมูลจาก สปสช. ไม่ได้อัปเดตมา ${fmtNum(days)} วัน กรุณาแจ้งผู้ดูแลระบบ` : '',
    d.nhso.sheetOk ? '' : 'อ่านชีทไม่ได้ในขณะนี้ ช่องที่มาจากชีท เช่น UCEP และชดเชย IP จึงว่าง',
  ].filter(Boolean);
}
export const BILL_BLANK_NOTE = '— = ยังไม่กรอกในชีท หรือเป็น 0';

export const clampPct = (v) => (isNum(v) ? Math.min(100, Math.max(0, v)) : 0);
