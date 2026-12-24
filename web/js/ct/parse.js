// Reads the CT report (HOSxP raw export or the staff's legacy Excel) by header name. Pure, no DOM. CID, name, age and PID
// are never read into a row; a row carries only the keys of the backend's CT_ROW_KEYS.
import { normText, toYmd, toAmount, toNum } from '../ar/util.js';
import { parseTime } from '../ar/opd-map.js';

export const CT_HEADERS = {
  type: ['ประเภท'], date: ['วันที่'], time: ['เวลา'], hn: ['hn'], ep: ['an/vn', 'an'], order: ['ct order'],
  qty: ['จำนวน'], price: ['ราคา'], billed: ['เรียกเก็บ'], right: ['สิทธิ'],
  main_right: ['สิทธิหลัก'], billing: ['การเรียกเก็บ'], cost: ['ต้นทุน'], comp: ['จ่ายชดเชย'], total: ['ค่าใช้จ่ายรวม'],
};
export const CT_REQUIRED = ['date', 'hn', 'ep', 'order', 'qty', 'price', 'billed', 'right'];

const SHOWN = { date: 'วันที่', hn: 'HN', ep: 'AN/VN', order: 'CT order', qty: 'จำนวน', price: 'ราคา', billed: 'เรียกเก็บ', right: 'สิทธิ' };
const TEXT_MAX = 200;
const ID_RE = /^[0-9A-Za-z-]{1,20}$/;
const LEGACY_TEXT = ['main_right', 'billing'];
const LEGACY_NUM = ['cost', 'comp', 'total'];
const norm = (v) => normText(v).toLowerCase();

// Day fraction (0.4375), datetime serial (46000.5) or a time text the AR reader accepts -> 'HH:MM'; blank or unreadable -> ''.
export function ctTime(v) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v < 0) return '';
    const mins = Math.round((v - Math.floor(v)) * 1440) % 1440;
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  }
  const t = parseTime(normText(v)); // the AR reader: 9:05, 09.05, 0905, '9.05 น.', a date-time text
  return t ? `${t.slice(0, 2)}:${t.slice(2)}` : '';
}

// Type column (IP/IPD/OP/OPD/ผู้ป่วยใน/ผู้ป่วยนอก); else the AN/VN length: 9 digits IP, 12 digits OP; else null.
export function ctType(typeCell, ep) {
  const t = norm(typeCell);
  if (t === 'ip' || t === 'ipd' || t === 'ผู้ป่วยใน') return 'IP';
  if (t === 'op' || t === 'opd' || t === 'ผู้ป่วยนอก') return 'OP';
  const e = normText(ep);
  if (/^\d{9}$/.test(e)) return 'IP';
  if (/^\d{12}$/.test(e)) return 'OP';
  return null;
}

// Column index per field for one sheet, or { missing } naming the required headers it lacks.
function locate(rows) {
  let best = null;
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const cells = (rows[r] || []).map(norm);
    const col = {};
    for (const [field, names] of Object.entries(CT_HEADERS)) {
      if (field === 'ep') {
        const i = cells.indexOf('an/vn');
        const j = i >= 0 ? i : cells.indexOf('an');
        if (j >= 0) col.ep = j;
      } else {
        const j = cells.findIndex((c) => names.includes(c));
        if (j >= 0) col[field] = j;
      }
    }
    const missing = CT_REQUIRED.filter((f) => col[f] === undefined).map((f) => SHOWN[f]);
    if (!missing.length) return { headerRow: r, col };
    if (!best || missing.length < best.length) best = missing;
  }
  return { missing: best || CT_REQUIRED.map((f) => SHOWN[f]) };
}

export function parseCtModel(model) {
  let least = null;
  for (const name of (model && model.sheetNames) || []) {
    const rows = (model.sheets[name] && model.sheets[name].rows) || [];
    const loc = locate(rows);
    if (loc.missing) {
      if (!least || loc.missing.length < least.length) least = loc.missing;
      continue;
    }
    return readSheet(name, rows, loc);
  }
  return { ok: false, error: 'ไม่รู้จักไฟล์นี้', missing: least || CT_REQUIRED.map((f) => SHOWN[f]) };
}

function readSheet(sheet, data, { headerRow, col }) {
  const rows = [];
  const errors = [];
  const byType = {};
  for (let i = headerRow + 1; i < data.length; i++) {
    const cells = data[i] || [];
    const first = cells.map(normText).find((c) => c !== '');
    if (first === undefined || first.startsWith('รวม')) continue;
    const at = (f) => (col[f] === undefined ? undefined : cells[col[f]]);
    const ep = normText(at('ep'));
    if (!ep) continue;
    const n = i + 1;
    const fail = (msg) => errors.push({ n, msg });

    const type = ctType(at('type'), ep);
    if (!type) { fail('ไม่รู้ว่าเป็น IP หรือ OP'); continue; }
    if (!ID_RE.test(ep)) { fail('AN/VN ไม่ถูกต้อง'); continue; }
    const hn = normText(at('hn'));
    if (!hn) { fail('HN ว่าง'); continue; }
    if (!ID_RE.test(hn)) { fail('HN ไม่ถูกต้อง'); continue; }
    const date = toYmd(at('date'));
    if (!date) { fail('วันที่อ่านไม่ได้'); continue; }
    const order = normText(at('order'));
    if (!order) { fail('ชนิด CT ว่าง'); continue; }
    if (order.length > TEXT_MAX) { fail('ชนิด CT ยาวเกินไป'); continue; }
    const right = normText(at('right'));
    if (!right) { fail('สิทธิว่าง'); continue; }
    if (right.length > TEXT_MAX) { fail('สิทธิยาวเกินไป'); continue; }
    const nums = {};
    let bad = '';
    for (const [f, label] of [['qty', 'จำนวน'], ['price', 'ราคา'], ['billed', 'เรียกเก็บ']]) {
      const v = toAmount(at(f));
      if (v === null) { bad = label + 'อ่านไม่ได้'; break; }
      if (v < 0) { bad = label + 'ติดลบ'; break; }
      nums[f] = v;
    }
    if (bad) { fail(bad); continue; }

    const row = { n, type, ep, hn, date, time: col.time === undefined ? '' : ctTime(at('time')), order, ...nums, right };
    let tooLong = '';
    for (const f of LEGACY_TEXT) {
      if (col[f] === undefined) continue;
      row[f] = normText(at(f));
      if (row[f].length > TEXT_MAX) tooLong = SHOWN_LEGACY[f] + 'ยาวเกินไป';
    }
    if (tooLong) { fail(tooLong); continue; }
    for (const f of LEGACY_NUM) {
      if (col[f] === undefined) continue;
      const v = toNum(at(f));
      row[f] = v === null ? '' : v;
    }
    rows.push(row);
    const t = byType[type] || (byType[type] = { n: 0, min: date, max: date });
    t.n++;
    if (date < t.min) t.min = date;
    if (date > t.max) t.max = date;
  }
  const hasLegacy = rows.some((r) => [...LEGACY_TEXT, ...LEGACY_NUM].some((k) => k in r));
  return { ok: true, sheet, rows, errors, hasLegacy, byType };
}

const SHOWN_LEGACY = { main_right: 'สิทธิหลัก', billing: 'การเรียกเก็บ' };
