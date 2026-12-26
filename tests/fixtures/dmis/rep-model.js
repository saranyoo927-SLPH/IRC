// Builds a SheetJS-like Model (see web/js/dmis/xlsx-model.js) imitating a real e-Claim REP workbook.
import { RAW_CELL_OVERRIDES } from './reps.js';

const colIndex = (letters) => letters.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function put(rows, r, c, v) {
  while (rows.length <= r) rows.push([]);
  const row = rows[r];
  while (row.length <= c) row.push(null);
  row[c] = v;
}

// cols = [{ c, parts }]; writes header parts from firstRow..lastRow (Excel rows) with merges like the real files.
function layoutHeader(rows, merges, firstRow, lastRow, cols) {
  const depth = Math.max(0, ...cols.map((x) => x.parts.length));
  for (let level = 0; level < depth; level++) {
    let i = 0;
    while (i < cols.length) {
      const col = cols[i];
      if (level >= col.parts.length) { i++; continue; }
      const isLast = level === col.parts.length - 1;
      let j = i;
      if (!isLast) {
        const prefix = col.parts.slice(0, level + 1).join('\u0000');
        while (j + 1 < cols.length && cols[j + 1].c === cols[j].c + 1 && cols[j + 1].parts.length > level + 1 &&
               cols[j + 1].parts.slice(0, level + 1).join('\u0000') === prefix) j++;
      }
      const r1 = firstRow - 1 + level;
      const r2 = isLast ? lastRow - 1 : r1;
      put(rows, r1, col.c, col.parts[level]);
      if (r1 !== r2 || cols[j].c !== col.c) merges.push({ s: { r: r1, c: col.c }, e: { r: r2, c: cols[j].c } });
      i = j + 1;
    }
  }
}

function ddmmyyyy(iso) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }
function serial(iso) { const [y, m, d] = iso.split('-').map(Number); return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000; }

const SUMMARY_COLS = [
  ['A', ['เขต']], ['B', ['จังหวัด']], ['C', ['รหัสหน่วยบริการ']], ['D', ['ชื่อหน่วยบริการ']],
  ['E', ['งวด/เลขที่เบิกจ่าย']], ['F', ['REP NO.']], ['G', ['REP Date']],
  ['H', ['ข้อมูลปกติ', 'เรียกเก็บ', 'รายการ'], 'normal_claim_n'], ['I', ['ข้อมูลปกติ', 'เรียกเก็บ', 'บาท'], 'normal_claim'],
  ['J', ['ข้อมูลปกติ', 'ชดเชย', 'รายการ'], 'normal_pay_n'], ['K', ['ข้อมูลปกติ', 'ชดเชย', 'บาท'], 'normal_pay'],
  ['L', ['ข้อมูลปกติ', 'ไม่ชดเชย', 'รายการ'], 'normal_deny_n'], ['M', ['ข้อมูลปกติ', 'ไม่ชดเชย', 'บาท'], 'normal_deny'],
  ['N', ['ข้อมูลอุทธรณ์', 'ข้อมูลเดิม', 'เรียกเก็บ', 'รายการ'], 'appeal_orig_claim_n'], ['O', ['ข้อมูลอุทธรณ์', 'ข้อมูลเดิม', 'เรียกเก็บ', 'บาท'], 'appeal_orig_claim'],
  ['P', ['ข้อมูลอุทธรณ์', 'ข้อมูลเดิม', 'ชดเชย', 'รายการ'], 'appeal_orig_pay_n'], ['Q', ['ข้อมูลอุทธรณ์', 'ข้อมูลเดิม', 'ชดเชย', 'บาท'], 'appeal_orig_pay'],
  ['R', ['ข้อมูลอุทธรณ์', 'ข้อมูลที่ขออุทธรณ์ใหม่', 'เรียกเก็บ', 'รายการ'], 'appeal_new_claim_n'], ['S', ['ข้อมูลอุทธรณ์', 'ข้อมูลที่ขออุทธรณ์ใหม่', 'เรียกเก็บ', 'บาท'], 'appeal_new_claim'],
  ['T', ['ข้อมูลอุทธรณ์', 'ข้อมูลที่ขออุทธรณ์ใหม่', 'ชดเชย', 'รายการ'], 'appeal_new_pay_n'], ['U', ['ข้อมูลอุทธรณ์', 'ข้อมูลที่ขออุทธรณ์ใหม่', 'ชดเชย', 'บาท'], 'appeal_new_pay'],
  ['V', ['ข้อมูลอุทธรณ์', 'ชดเชยสุทธิ', 'จ่ายเพิ่ม', 'รายการ'], 'appeal_add_n'], ['W', ['ข้อมูลอุทธรณ์', 'ชดเชยสุทธิ', 'จ่ายเพิ่ม', 'บาท'], 'appeal_add'],
  ['X', ['ข้อมูลอุทธรณ์', 'ชดเชยสุทธิ', 'เรียกคืน', 'รายการ'], 'appeal_recall_n'], ['Y', ['ข้อมูลอุทธรณ์', 'ชดเชยสุทธิ', 'เรียกคืน', 'บาท'], 'appeal_recall'],
  ['Z', ['ATK', 'ค่าบริการแจกชุดตรวจโควิด-19', 'ข้อมูลปกติ', 'เรียกเก็บ', 'รายการ'], null],
];

// field = ITEM field; col = Excel column letters
const ITEM_COLS = [
  ['A', ['ลำดับที่'], 'seq'], ['B', ['REP No.'], 'rep_no'], ['C', ['Trans ID'], 'trans_id'], ['D', ['HN'], 'hn'], ['E', ['AN'], 'an'],
  ['F', ['VCTID,NAPNumber,PID'], 'pid'], ['G', ['ชื่อ-สกุล'], 'name'], ['H', ['สิทธิการรักษาพยาบาล'], 'right'],
  ['I', null, 'hmain'], ['J', null, 'date_j'], ['K', ['วันที่เข้ารักษา/วันที่รับบริการ'], 'service_date'],
  ['L', ['ลำดับที่'], 'item_seq'], ['M', ['รายการประเภทที่ขอเบิก'], 'item'],
  ['N', ['เรียกเก็บ', 'จำนวน'], 'qty'], ['O', ['เรียกเก็บ', 'ราคาต่อหน่วย'], 'unit_price'], ['P', ['เรียกเก็บ', 'ราคาเพดาน'], 'ceiling'],
  ['Q', ['เรียกเก็บ', 'รวมเงินที่ขอเบิก'], 'claim'],
  ['R', ['ล่าช้า (PS)', 'PS CODE'], 'ps_code'], ['S', ['ล่าช้า (PS)', '%'], 'ps_pct'],
  ['T', ['ชดเชย', 'ชดเชย'], 'pay'], ['U', ['ชดเชย', 'ไม่ชดเชย'], 'deny'], ['V', ['ชดเชย', 'จ่ายเพิ่ม'], 'add'], ['W', ['ชดเชย', 'เรียกคืน'], 'recall'],
  ['X', ['สถานะ'], 'status'], ['Y', ['หมายเหตุ'], 'deny_code'], ['Z', ['หมายเหตุอื่นๆ (STMID)'], 'stm_note'],
];
const MONEY = new Set(['claim', 'pay', 'deny', 'add', 'recall']);

export function makeRepModel(def, opts = {}) {
  const {
    iHeader = 'HCODE', jHeader = 'วันที่ลงทะเบียน', kHeader = null, zHeader = null, withAA = false, numbersAsText = false, serialDates = false,
    summaryPatch = {}, dropColumn = null, dropSummaryField = null, rowPatch = {}, hcode = def.rep.hcode,
  } = opts;
  const money = (n) => (numbersAsText ? n.toLocaleString('en-US') : n);
  const date = (iso) => (iso === '' ? null : serialDates ? serial(iso) : ddmmyyyy(iso));

  // --- Summary
  const sRows = []; const sMerges = [];
  put(sRows, 0, 0, 'รายงานสรุป REP (ข้อมูลสังเคราะห์)');
  layoutHeader(sRows, sMerges, 6, 11, SUMMARY_COLS.filter(([, , field]) => !field || field !== dropSummaryField).map(([L, parts]) => ({ c: colIndex(L), parts })));
  const rep = def.rep;
  const fixed = { A: '7', B: 'ร้อยเอ็ด', C: hcode, D: 'รพ.ทดสอบ', E: rep.period, F: rep.rep_no, G: date(rep.rep_date) };
  for (const [L, , field] of SUMMARY_COLS) {
    let v;
    if (field) v = money(rep[field]);
    else if (L === 'Z') v = 17;
    else v = fixed[L];
    put(sRows, 11, colIndex(L), v);
  }
  for (const [L, v] of Object.entries(summaryPatch)) put(sRows, 11, colIndex(L), v);

  // --- Individual
  const iRows = []; const iMerges = [];
  put(iRows, 0, 0, 'รายงานรายบุคคล (ข้อมูลสังเคราะห์)');
  const cols = ITEM_COLS.map(([L, parts, field]) => {
    let p = parts;
    if (L === 'I') p = [iHeader];
    if (L === 'J') p = [jHeader];
    if (L === 'K' && kHeader) p = [kHeader];
    if (L === 'Z' && zHeader) p = [zHeader];
    if (dropColumn && p.some((x) => x === dropColumn)) p = [];
    return { c: colIndex(L), parts: p, field };
  });
  if (withAA) cols.push({ c: colIndex('AA'), parts: ['หน่วยบริการที่ส่งข้อมูล (HSEND)'], field: 'hsend_aa' });
  layoutHeader(iRows, iMerges, 6, 8, cols.filter((x) => x.parts.length));
  def.items.forEach((it, i) => {
    const r = 8 + i;
    const raw = { ...it, seq: i + 1, item_seq: Number(it.item_seq), ...(RAW_CELL_OVERRIDES[it.trans_id] || {}), hsend_aa: it.hsend || rep.hcode };
    const patch = rowPatch[i] || {};
    for (const x of cols) {
      let v = x.field in patch ? patch[x.field] : raw[x.field];
      if (!(x.field in patch)) {
        if (MONEY.has(x.field)) v = money(v);
        else if (x.field === 'service_date') v = date(v);
        else if (x.field === 'date_j') v = date(v);
        else if (v === '') v = null;
      }
      put(iRows, r, x.c, v);
    }
  });
  const end = 8 + def.items.length;
  put(iRows, end + 1, 0, 'หมายเหตุ');
  def.denyCodes.slice(0, 3).forEach((d, i) => { put(iRows, end + 2 + i, 1, d.code); put(iRows, end + 2 + i, 2, d.description); });

  // --- DENY CODE
  const dRows = [['code', 'description'], ...def.denyCodes.map((d) => [d.code, d.description])];

  return {
    sheetNames: ['Summary', 'Detail', 'Individual', 'DENY CODE'],
    sheets: {
      Summary: { rows: sRows, merges: sMerges },
      Detail: { rows: [], merges: [] },
      Individual: { rows: iRows, merges: iMerges },
      'DENY CODE': { rows: dRows, merges: [] },
    },
  };
}

export function makeSheet1Model() {
  return { sheetNames: ['Sheet1'], sheets: { Sheet1: { rows: [['x']], merges: [] } } };
}
