// Pure parser for e-Claim / DMIS "REP" workbooks (as a Model from xlsx-model.js).
// No DOM, no network. Error strings never carry patient data: rows are cited as "แถวที่ n" only.

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase();
const tidy = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

// Summary: header (composed rows 6-11) -> field; field null = recognised but not kept.
export const SUMMARY_FIELDS = [
  { field: null, header: 'เขต' },
  { field: null, header: 'จังหวัด' },
  { field: 'hcode', header: 'รหัสหน่วยบริการ' },
  { field: null, header: 'ชื่อหน่วยบริการ' },
  { field: 'period', header: 'งวด/เลขที่เบิกจ่าย' },
  { field: 'rep_no', header: 'REP NO.' },
  { field: 'rep_date', header: 'REP Date' },
  ...[['normal', 'ข้อมูลปกติ / '], ['appeal_orig', 'ข้อมูลอุทธรณ์ / ข้อมูลเดิม / '], ['appeal_new', 'ข้อมูลอุทธรณ์ / ข้อมูลที่ขออุทธรณ์ใหม่ / ']].flatMap(([p, h]) =>
    [['claim', 'เรียกเก็บ'], ['pay', 'ชดเชย'], ...(p === 'normal' ? [['deny', 'ไม่ชดเชย']] : [])].flatMap(([k, t]) =>
      [{ field: `${p}_${k}_n`, header: `${h}${t} / รายการ` }, { field: `${p}_${k}`, header: `${h}${t} / บาท` }])),
  ...[['add', 'จ่ายเพิ่ม'], ['recall', 'เรียกคืน']].flatMap(([k, t]) =>
    [{ field: `appeal_${k}_n`, header: `ข้อมูลอุทธรณ์ / ชดเชยสุทธิ / ${t} / รายการ` }, { field: `appeal_${k}`, header: `ข้อมูลอุทธรณ์ / ชดเชยสุทธิ / ${t} / บาท` }]),
];

// Individual: header (composed rows 6-8) -> field. `nth` picks the n-th matching column (0-based);
// the first 'ลำดับที่' is the running row number and is not kept.
export const ITEM_FIELDS = [
  { field: 'rep_no', headers: ['REP No.'] },
  { field: 'trans_id', headers: ['Trans ID'] },
  { field: 'hn', headers: ['HN'] },
  { field: 'an', headers: ['AN'] },
  { field: 'pid', headers: ['VCTID,NAPNumber,PID'] },
  { field: 'name', headers: ['ชื่อ-สกุล'] },
  { field: 'right', headers: ['สิทธิการรักษาพยาบาล'] },
  { field: 'hmain', headers: ['หน่วยบริการแม่ข่าย (HmainOP)', 'HMAIN_OP', 'HCODE'] },
  { field: 'date_j', headers: ['วันที่ส่งข้อมูล', 'วันที่ลงทะเบียน'] },
  { field: 'service_date', headers: ['วันที่เข้ารักษา/วันที่รับบริการ', 'วันที่รับบริการ'] },
  { field: 'item_seq', headers: ['ลำดับที่'], nth: 1 },
  { field: 'item', headers: ['รายการประเภทที่ขอเบิก'] },
  { field: 'qty', headers: ['เรียกเก็บ / จำนวน'] },
  { field: 'unit_price', headers: ['เรียกเก็บ / ราคาต่อหน่วย'] },
  { field: 'ceiling', headers: ['เรียกเก็บ / ราคาเพดาน'] },
  { field: 'claim', headers: ['เรียกเก็บ / รวมเงินที่ขอเบิก'] },
  { field: 'ps_code', headers: ['ล่าช้า (PS) / PS CODE'] },
  { field: 'ps_pct', headers: ['ล่าช้า (PS) / %'] },
  { field: 'pay', headers: ['ชดเชย'] },
  { field: 'deny', headers: ['ชดเชย / ไม่ชดเชย'] },
  { field: 'add', headers: ['ชดเชย / จ่ายเพิ่ม'] },
  { field: 'recall', headers: ['ชดเชย / เรียกคืน'] },
  { field: 'status', headers: ['สถานะ'] },
  { field: 'deny_code', headers: ['หมายเหตุ'] },
  { field: 'stm_note', headers: ['หมายเหตุอื่นๆ (STMID)', 'หมายเหตุอื่นๆ'] },
  { field: 'hsend', headers: ['หน่วยบริการที่ส่งข้อมูล (HSEND)'] },
];
export const REQUIRED_ITEM_FIELDS = ['rep_no', 'trans_id', 'pid', 'service_date', 'item', 'claim', 'pay', 'deny', 'status', 'deny_code'];

const MONEY_FIELDS = ['claim', 'pay', 'deny', 'add', 'recall'];
const TEXT_FIELDS = ['trans_id', 'hn', 'an', 'pid', 'name', 'right', 'hmain', 'item_seq', 'item', 'qty', 'unit_price', 'ceiling', 'ps_code', 'ps_pct', 'status', 'deny_code', 'stm_note', 'hsend'];
// Some NHSO recall rows (DNAP) name no item; the backend refuses a blank one, so they get this name.
const NO_ITEM = '(ไม่ระบุรายการ)';
const REP_NO_RE = /^([A-Z]{2,8})(\d{2})(\d{2})(\d{2})(\d{5})$/;
const SUMMARY_NUMBER_FIELDS = SUMMARY_FIELDS.filter((f) => f.field && /^(normal|appeal)_/.test(f.field)).map((f) => f.field);
// Summary columns that must exist (an absent money column would otherwise read as 0): the identity fields and every number field.
const REQUIRED_SUMMARY_FIELDS = ['rep_no', 'rep_date', 'hcode', ...SUMMARY_NUMBER_FIELDS];

// --- headers ---------------------------------------------------------------

// Header text per column from Excel rows fromRow1..toRow1 (1-based). A cell inside a merge takes the
// merge's top-left value; empty and immediately repeated parts are dropped; parts join with ' / '.
export function composeHeaders(sheet, fromRow1, toRow1) {
  const { rows, merges = [] } = sheet;
  let width = 0;
  for (let r = fromRow1 - 1; r <= toRow1 - 1; r++) width = Math.max(width, (rows[r] || []).length);
  for (const m of merges) if (m.s.r <= toRow1 - 1 && m.e.r >= fromRow1 - 1) width = Math.max(width, m.e.c + 1);
  const cellAt = (r, c) => {
    for (const m of merges) if (r >= m.s.r && r <= m.e.r && c >= m.s.c && c <= m.e.c) { r = m.s.r; c = m.s.c; break; }
    const v = (rows[r] || [])[c];
    return v == null ? '' : tidy(v);
  };
  const out = [];
  for (let c = 0; c < width; c++) {
    const parts = [];
    for (let r = fromRow1 - 1; r <= toRow1 - 1; r++) {
      const p = cellAt(r, c);
      if (p && p !== parts[parts.length - 1]) parts.push(p);
    }
    out.push(parts.join(' / '));
  }
  return out;
}

function columnsByHeader(headers) {
  const map = new Map();
  headers.forEach((h, c) => { const k = norm(h); if (k) { if (!map.has(k)) map.set(k, []); map.get(k).push(c); } });
  return map;
}

function findColumn(map, entry) {
  const hits = [];
  for (const h of entry.headers) for (const c of map.get(norm(h)) || []) hits.push(c);
  hits.sort((a, b) => a - b);
  return hits[entry.nth || 0];
}

// --- cell readers ----------------------------------------------------------

function text(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? BigInt(v).toString() : String(v);
  if (v instanceof Date) return '';
  return String(v).trim();
}

// returns a number, or null when the cell is not numeric (empty -> 0)
function money(v) {
  if (v == null) return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.replace(/[,\s]/g, '');
  if (s === '') return 0;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

const pad2 = (n) => String(n).padStart(2, '0');
function iso(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;
}

// 'dd/mm/yyyy' (year > 2400 = BE), Excel serial, Date or 'yyyy-mm-dd' -> 'YYYY-MM-DD' | null
function parseDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : iso(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  if (typeof v === 'number') {
    if (!(v >= 1 && v < 100000)) return null;
    const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
    return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
  }
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return iso(Number(m[3]) > 2400 ? Number(m[3]) - 543 : Number(m[3]), Number(m[2]), Number(m[1]));
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return iso(Number(m[1]) > 2400 ? Number(m[1]) - 543 : Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

const isIntCell = (v) => (typeof v === 'number' && Number.isInteger(v)) || (typeof v === 'string' && /^\d+$/.test(v.trim()));
const round2 = (n) => Math.round(n * 100) / 100;
const fail = (error) => ({ ok: false, error });

function findSheet(model, name) {
  const key = norm(name);
  const found = model.sheetNames.find((n) => norm(n) === key);
  return found === undefined ? null : model.sheets[found];
}

// --- parseRep --------------------------------------------------------------

export function parseRep(model, { hcode = '11069' } = {}) {
  const warnings = [];
  const ind = findSheet(model, 'Individual');
  if (!ind) return fail('ไฟล์นี้ไม่มีชีต Individual กรุณาดาวน์โหลดแบบเต็ม');
  const sum = findSheet(model, 'Summary');
  if (!sum) return fail('ไฟล์นี้ไม่มีชีต Summary กรุณาดาวน์โหลดแบบเต็ม');

  // Summary
  const sMap = columnsByHeader(composeHeaders(sum, 6, 11));
  const sCol = {};
  for (const f of SUMMARY_FIELDS) {
    if (!f.field) continue;
    const c = (sMap.get(norm(f.header)) || [])[0];
    if (c !== undefined) sCol[f.field] = c;
  }
  const missingSummary = REQUIRED_SUMMARY_FIELDS.filter((f) => sCol[f] === undefined);
  if (missingSummary.length) return fail('ไฟล์นี้ขาดคอลัมน์ในชีต Summary: ' + missingSummary.map((f) => SUMMARY_FIELDS.find((e) => e.field === f).header).join(', '));
  const sRow = sum.rows[11] || [];
  const sv = (f) => (sCol[f] === undefined ? null : sRow[sCol[f]]);

  const fileHcode = text(sv('hcode'));
  // hcode: null skips the check (the import page learns the configured code from dmis.precheck afterwards).
  if (hcode !== null && fileHcode !== hcode) return fail(`รหัสหน่วยบริการในไฟล์ (${fileHcode}) ไม่ใช่ ${hcode}`);
  const repNo = text(sv('rep_no'));
  const repDate = parseDate(sv('rep_date'));
  if (!repDate) return fail('อ่านวันที่ REP Date ในชีต Summary ไม่ได้');
  const m = repNo.match(REP_NO_RE);
  if (!m) return fail('เลข REP ไม่ตรงรูปแบบ');
  const [ry, rm, rd] = [Number(repDate.slice(0, 4)), Number(repDate.slice(5, 7)), Number(repDate.slice(8, 10))];
  if (Number(m[2]) !== (ry + 543) % 100 || Number(m[3]) !== rm || Number(m[4]) !== rd) return fail('วันที่ในเลข REP ไม่ตรงกับ REP Date');

  const nums = {};
  for (const f of SUMMARY_NUMBER_FIELDS) {
    const n = money(sv(f));
    if (n === null) return fail(`ค่าตัวเลขในชีต Summary อ่านไม่ได้ (${f})`);
    nums[f] = n;
  }

  // Individual headers
  const iMap = columnsByHeader(composeHeaders(ind, 6, 8));
  const iCol = {};
  for (const e of ITEM_FIELDS) { const c = findColumn(iMap, e); if (c !== undefined) iCol[e.field] = c; }
  const missing = REQUIRED_ITEM_FIELDS.filter((f) => iCol[f] === undefined);
  if (missing.length) return fail('ไฟล์นี้ขาดคอลัมน์: ' + missing.map((f) => ITEM_FIELDS.find((e) => e.field === f).headers[0]).join(', '));

  // Individual rows
  let last = -1;
  for (let r = ind.rows.length - 1; r >= 8; r--) if (isIntCell((ind.rows[r] || [])[0])) { last = r; break; }
  const items = [];
  let sumPay = 0; let sumDeny = 0; let noItem = 0;
  let netPay = 0; let netDeny = 0; // จ่ายเพิ่ม by row status; เรียกคืน always lowers ชดเชย
  for (let r = 8; r <= last; r++) {
    const row = ind.rows[r] || [];
    const n = r + 1;
    if (!isIntCell(row[0])) { warnings.push(`แถวที่ ${n}: ไม่มีเลขลำดับ จึงข้ามแถวนี้`); continue; }
    const it = {};
    for (const f of ['rep_no', ...TEXT_FIELDS]) it[f] = iCol[f] === undefined ? '' : text(row[iCol[f]]);
    if (it.rep_no !== repNo) return fail(`แถวที่ ${n}: เลข REP ไม่ตรงกับ Summary`);
    if (!it.item) { it.item = NO_ITEM; noItem++; }
    it.service_date = parseDate(row[iCol.service_date]);
    if (!it.service_date) return fail(`แถวที่ ${n}: อ่านวันรับบริการไม่ได้`);
    it.date_j = iCol.date_j === undefined ? '' : (parseDate(row[iCol.date_j]) || '');
    for (const f of MONEY_FIELDS) {
      const v = money(iCol[f] === undefined ? null : row[iCol[f]]);
      if (v === null) return fail(`แถวที่ ${n}: ค่าเงินในคอลัมน์ ${ITEM_FIELDS.find((e) => e.field === f).headers[0]} ไม่ใช่ตัวเลข`);
      it[f] = v;
    }
    if (it.status !== 'ชดเชย' && it.status !== 'ไม่ชดเชย') return fail(`แถวที่ ${n}: สถานะต้องเป็น ชดเชย หรือ ไม่ชดเชย`);
    items.push(ITEM_FIELDS.reduce((o, e) => { o[e.field] = it[e.field]; return o; }, {}));
    sumPay += it.pay; sumDeny += it.deny;
    if (it.status === 'ชดเชย') netPay += it.add; else netDeny += it.add;
    netPay -= it.recall;
  }

  if (noItem) warnings.push(`ไฟล์ไม่มีชื่อรายการ ${noItem} แถว บันทึกเป็น "${NO_ITEM}"`);

  const checks = { sumPay: round2(sumPay), sumDeny: round2(sumDeny) };
  // Some REPs hold the money of a row in จ่ายเพิ่ม, which Summary counts as ชดเชย (or as ไม่ชดเชย on a refused row), or in
  // เรียกคืน, which Summary takes off ชดเชย even though those rows say ไม่ชดเชย. Summary also has a separate appeal part,
  // so a file whose plain sum already matches is fine as it is.
  const same = (a, b) => Math.round(a * 100) === Math.round(b * 100);
  const check = (label, sum, net, want) => {
    if (same(sum, want) || same(sum + net, want)) return true;
    const got = same(net, 0) ? round2(sum) : `${round2(sum + net)} รวมช่องจ่ายเพิ่มและเรียกคืนแล้ว`;
    warnings.push(`ยอด${label}ในรายการ (${got}) ไม่ตรงกับ Summary (${want})`);
    return false;
  };
  checks.sumPayOk = check('ชดเชย', sumPay, netPay, nums.normal_pay);
  checks.sumDenyOk = check('ไม่ชดเชย', sumDeny, netDeny, nums.normal_deny);

  const rep = {
    rep_no: repNo, fund: m[1], period: text(sv('period')), rep_date: repDate,
    fy: ry + 543 + (rm >= 10 ? 1 : 0), rep_month: repDate.slice(0, 7), hcode: fileHcode,
    ...nums, row_count: items.length,
  };

  // DENY CODE
  const denyCodes = [];
  const dc = findSheet(model, 'DENY CODE');
  if (!dc) warnings.push('ไม่พบชีต DENY CODE');
  else {
    for (let r = 1; r < dc.rows.length; r++) {
      const row = dc.rows[r] || [];
      const code = text(row[0]);
      if (code) denyCodes.push({ code, description: text(row[1]) });
    }
  }

  return { ok: true, rep, items, denyCodes, checks, warnings };
}
