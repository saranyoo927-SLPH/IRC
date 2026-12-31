// One fund card per fund for the dashboard's "สรุปการชดเชยตามรายกองทุน" (spec 2026-12-21-irc-bill-fund-summary-design.md).
// Merges the SMT cards (billFundCards) with the fund-table cards (billTableCards); every figure still comes from those two.
import { isNum, billFundCards } from './model.js';
import { billTables, billTableCards } from './tables.js';

// SMT fund code -> the fund table that holds the same fund. TTM (แพทย์แผนไทย) is not Telemedicine: never paired.
const SMT_TABLE = { OP: 'opFixed', IP: 'ip', LGO: 'lgo', HD: 'kidney', RH: 'rh' };
const UC = new Set(['OP', 'IP', 'PP', 'table:op', 'table:opFixed', 'table:ip']);
const OTHER = new Set(['LGO', 'table:lgo', 'table:ofc', 'table:other']);
const groupOf = (k) => (UC.has(k) ? 'uc' : OTHER.has(k) ? 'other' : 'nhso');

export const BILL_GROUP_LABEL = { uc: 'กองทุนหลัก UC', nhso: 'บริการเฉพาะ สปสช.', other: 'สิทธิอื่น' };

// Full fund name shown under a table card's code, for codes a reader may not know. The card key keeps the table id only.
const NAME_BY_TABLE = { ofc: 'สิทธิสวัสดิการรักษาพยาบาลข้าราชการ' };

// The icon after a card's fund code (names in icons.js): an SMT card by its fund code, a table card by its table, and a
// กองทุนอื่น card by its fund (one table, one card per fund). A fund not listed here gets the money icon.
const ICON_BY_CODE = {
  IP: 'bed', OP: 'stethoscope', CR: 'refund', PP: 'shield-check', HD: 'kidneys', TTM: 'leaf', RH: 'wheelchair',
  DMHT: 'blood-pressure-cuff', PH: 'public-health-clinic', HIV: 'test-tube', LGO: 'city-hall', 'มติบอร์ด': 'meeting-table',
};
const ICON_BY_TABLE = {
  op: 'stethoscope', opFixed: 'stethoscope', ip: 'bed', anc: 'pregnant-person', ofc: 'bank-building', lgo: 'city-hall',
  telemed: 'video-conference', kidney: 'kidneys', rh: 'wheelchair', hcDrug: 'pill', ktp: 'syringe', moph: 'hospital',
};
const ICON_BY_OTHER = { ประกันสังคม: 'health-insurance', 'พรบ.': 'car', 'กทม.': 'city-hall', 'ขสมก.': 'city-bus', ครูเอกชน: 'teacher', 'รฟท.': 'passenger-train' };
const FUND_ICON = 'banknote';
const own = (map, k) => (typeof k === 'string' && Object.hasOwn(map, k) ? map[k] : null);

export function billFundIcon(c) {
  if (!c) return FUND_ICON;
  const hit = c.source === 'smt' ? own(ICON_BY_CODE, c.code)
    : c.tableId === 'other' ? own(ICON_BY_OTHER, c.name) : own(ICON_BY_TABLE, c.tableId);
  return hit || FUND_ICON;
}

const pairOf = (tables, code) => {
  const id = Object.hasOwn(SMT_TABLE, code) ? SMT_TABLE[code] : null;
  return id && tables.some((t) => t.id === id) ? id : null;
};

// The fund table paired with an SMT code, when that table is in the data; else null. billFundTable adds its tab title,
// so a link can name the table it opens (OP's pair is OP/PP เหมาจ่ายรายหัว, not the OP รายเดือน its chart is drawn from).
export const billFundTableId = (d, code) => pairOf(billTables(d), code);
export function billFundTable(d, code) {
  const tables = billTables(d);
  const id = pairOf(tables, code);
  return id ? { id, title: tables.find((t) => t.id === id).title } : null;
}

// An SMT card with a usable figure (a number, not 0) wins: its paired table card is left out. Without one, the SMT card
// is dropped and the table card (if any) stays. pct shares one base: the positive amounts of every card. Largest first.
export function billFundSummary(d) {
  const tables = billTables(d);
  const out = [];
  const taken = new Set();
  for (const f of billFundCards(d)) {
    if (!isNum(f.remain) || f.remain === 0) continue;
    const tableId = pairOf(tables, f.code);
    if (Object.hasOwn(SMT_TABLE, f.code)) taken.add(SMT_TABLE[f.code]);
    out.push({ key: 'smt:' + f.code, label: f.code, name: f.name === f.code ? null : f.name, amount: f.remain, source: 'smt', code: f.code, tableId, months: null, group: groupOf(f.code), pct: null });
  }
  for (const c of billTableCards(tables)) {
    if (taken.has(c.id)) continue;
    out.push({ key: 'table:' + c.id + (c.name === null ? '' : ':' + c.name), label: c.group, name: c.name ?? own(NAME_BY_TABLE, c.id), amount: c.amount, source: 'table', code: null, tableId: c.id, months: c.months, group: groupOf('table:' + c.id), pct: null });
  }
  const base = out.reduce((a, c) => a + (c.amount > 0 ? c.amount : 0), 0);
  for (const c of out) c.pct = c.amount > 0 && base > 0 ? (c.amount / base) * 100 : null;
  return out.sort((a, b) => b.amount - a.amount);
}
