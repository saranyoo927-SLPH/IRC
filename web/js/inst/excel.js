// Pure parsers for the Smart Instruments Excel pages. `rows` = XLSX.utils.sheet_to_json(ws, { header: 1 }).
// Payload builders make every value pass the hub's format checks (odd cells in real files must not fail a call).

import { fmtDateBE } from '../format.js';

export const INST_FILE_RIGHTS = ['UCS', 'OFC', 'LGO', 'BKK', 'BMT', 'NHS', 'SSS'];
export const NO_02 = 'ไม่พบข้อมูลหมวด 02';
export const INST_MAX_VERIFY_ITEMS = 500;
export const INST_MAX_DEVICES = 100;

// Throw the Thai message before any hub call when a payload would exceed the hub caps.
export function instAssertVerifyCap(items) {
  if (items.length > INST_MAX_VERIFY_ITEMS) throw new Error(`ไฟล์มีรายการอุปกรณ์ ${items.length.toLocaleString('th-TH')} รายการ เกินที่วิเคราะห์ได้ครั้งละ ${INST_MAX_VERIFY_ITEMS} รายการ`);
}
export function instAssertDeviceCap(patients) {
  if (patients.some((p) => p.devices.length > INST_MAX_DEVICES)) throw new Error(`มีผู้ป่วยที่ใช้อุปกรณ์เกิน ${INST_MAX_DEVICES} รายการในครั้งเดียว ระบบตรวจรายนี้ไม่ได้ กรุณาแยกไฟล์แล้วตรวจใหม่`);
}

const text = (v) => (v === null || v === undefined ? '' : String(v));
const clip = (v, n) => text(v).slice(0, n);
const safeNum = (v) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : 0; };
const cellTrim = (v) => (v ? String(v).trim() : '');

// Legacy order: OFC, LGO, BKK, BMT, NHS, SSS; anything else is UCS.
export function instRightFromFileName(name) {
  const s = text(name).toUpperCase();
  return INST_FILE_RIGHTS.slice(1).find((k) => s.includes(k)) || 'UCS';
}

export function instParseVerify(rows, right) {
  if (!INST_FILE_RIGHTS.includes(right)) throw new Error('สิทธิไม่ถูกต้อง');
  let in02 = false;
  const out = [];
  for (const r of rows || []) {
    if (!r) continue;
    const a = cellTrim(r[0]);
    if (a.includes('[02] อวัยวะเทียม')) { in02 = true; continue; }
    if (in02 && a.includes('หมวดค่ารักษา:')) break;
    if (in02 && r[1]) {
      const name = String(r[1]);
      const m = name.match(/\[([^\]]+)\][^[\]]*$/);
      out.push({ name: name.slice(0, 300), unit: clip(r[2] || '-', 50), rightStr: right,
        qty: safeNum(r[6]), unitPrice: safeNum(r[7]), adpCode: (m ? m[1] : '').slice(0, 30) });
    }
  }
  if (!out.length) throw new Error(NO_02);
  return out;
}

// Parts of one "[...|...]" device block of the monthly file; null when it is not a category-02 block with >= 6 parts.
function deviceParts(block) {
  const p = block.replace(/\[|\]/g, '').split('|').map((s) => s.trim());
  return p.length >= 6 && p[1] === '02' ? p : null;
}

export function instParseAudit(rows) {
  const out = [];
  for (let i = 1; i < (rows || []).length; i++) {
    const r = rows[i];
    if (!r) continue;
    let rightStr = text(r[37]).slice(0, 100), isPorRorBor = false;
    const jr = text(r[39]);
    if (jr.includes('A9 | 32 | 32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)') || jr.includes('พ.ร.บ') || jr.includes('พรบ')) { rightStr = 'OFC'; isPorRorBor = true; }
    const ds = text(r[53]);
    if (!ds.includes('| 02 |')) continue;
    const blocks = ds.match(/\[(.*?)\]/g);
    if (!blocks) continue;
    const devices = [];
    for (const b of blocks) {
      const p = deviceParts(b);
      if (!p) continue;
      const cm = p[3].match(/^([A-Za-z0-9-]+)\s+(.*)$/);
      const qty = safeNum(parseFloat(p[4])), unitPrice = safeNum(parseFloat(p[5]));
      devices.push({ name: p[3].slice(0, 300), adpCode: (cm ? cm[1] : '-').slice(0, 30), qty, unitPrice,
        totalPrice: safeNum(parseFloat(p[6]) || qty * unitPrice) });
    }
    if (!devices.length) continue;
    const d = r[7];
    out.push({ an: text(r[0]) || '-', hn: text(r[1]) || '-',
      date: typeof d === 'number' && Number.isFinite(d) ? d : (typeof d === 'string' && d ? d.slice(0, 30) : '-'),
      rightStr, isPorRorBor, totalClaim: safeNum(parseFloat(r[54])), devices });
  }
  if (!out.length) throw new Error(NO_02);
  return out;
}

// Only reference number and non-identifying fields go to the hub (no an/hn).
export const instBatchPayload = (patients) => patients.map((p, ref) => ({
  ref, date: typeof p.date === 'number' && Number.isFinite(p.date) ? p.date : (typeof p.date === 'string' && p.date ? p.date.slice(0, 30) : '-'),
  rightStr: text(p.rightStr).slice(0, 100), isPorRorBor: p.isPorRorBor === true, totalClaim: safeNum(p.totalClaim),
  devices: (p.devices || []).map((d) => ({ name: clip(d.name, 300), adpCode: clip(d.adpCode, 30),
    qty: safeNum(d.qty), unitPrice: safeNum(d.unitPrice), totalPrice: safeNum(d.totalPrice) })),
}));

export function instChunk(list, size = 300) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// Hub rows are matched to the local patient by `ref`, so order does not matter.
export const instJoinBatch = (patients, rows) => (rows || []).flatMap((r) => {
  const p = patients[r.ref];
  return p ? [{ ...r, an: p.an, hn: p.hn, date: p.date, rightStr: p.rightStr }] : [];
});

export function instAggregateUsage(rows) {
  const agg = new Map();
  for (let i = 1; i < (rows || []).length; i++) {
    const r = rows[i];
    if (!r) continue;
    const blocks = Object.values(r).join(' ').match(/\[(.*?)\]/g);
    if (!blocks) continue;
    for (const b of blocks) {
      const p = deviceParts(b);
      if (!p) continue;
      const qty = parseFloat(p[4]) || 0, unitPrice = parseFloat(p[5]) || 0, total = parseFloat(p[6]) || qty * unitPrice;
      let code = '-', name = p[3];
      const cm = p[3].match(/^([A-Za-z0-9-]+)\s+(.*)$/);
      if (cm) { code = cm[1]; name = cm[2]; }
      const k = p[3] + '_' + unitPrice;
      const e = agg.get(k) || { code, name, rawName: p[3], qty: 0, unitPrice, total: 0 };
      e.qty += qty; e.total += total;
      agg.set(k, e);
    }
  }
  return [...agg.values()].sort((a, b) => b.total - a.total);
}

export const instFilterUsage = (list, code, name) => {
  const c = text(code).toLowerCase(), n = text(name).toLowerCase();
  return list.filter((i) => i.code.toLowerCase().includes(c) && i.rawName.toLowerCase().includes(n));
};

// Same shape as the backend maskHn_.
export function maskHnWeb(hn) {
  const s = text(hn).trim();
  if (!s || s === '-') return '-';
  return s.length <= 4 ? '*'.repeat(s.length) : s.slice(0, 2) + '*'.repeat(s.length - 4) + s.slice(-2);
}

// Devices sent to inst.aiItem: valid adpCode, qty 0..100000, first 100 only.
export const instAiDevices = (devices) => devices.slice(0, INST_MAX_DEVICES).map((d) => ({
  adpCode: /^[A-Za-z0-9-]{0,20}$/.test(text(d.adpCode)) ? text(d.adpCode) : '',
  name: text(d.name), qty: Math.min(100000, safeNum(d.qty)) }));

export const instReadMessage = 'โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ตแล้วรีเฟรชหน้า';

// First sheet of a picked file as rows; throws Thai messages.
export async function instReadRows(file) {
  const X = globalThis.XLSX;
  if (!X) throw new Error(instReadMessage);
  try {
    const wb = X.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
    return X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
  } catch {
    throw new Error('อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ไฟล์ Excel');
  }
}

// Display only (the hub payload keeps the raw cell): Excel serial or 'yyyy-mm-dd' -> dd/mm/yyyy BE; anything else as-is.
export function instDateBE(v) {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 1 && v < 2958466) {
    const t = Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000;
    return fmtDateBE(new Date(t).toISOString().slice(0, 10));
  }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const out = fmtDateBE(v);
    return out === '—' ? v : out;
  }
  return v === null || v === undefined ? '' : String(v);
}

// Count line for the audit result: "n ราย", or "ตรวจได้ x จาก y ราย" when the hub returned fewer than were sent.
export const instAuditCountText = (sent, got) => (got < sent ? `ตรวจได้ ${got.toLocaleString('th-TH')} จาก ${sent.toLocaleString('th-TH')} ราย` : `${got.toLocaleString('th-TH')} ราย`);
