import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRep, composeHeaders } from '../../web/js/dmis/rep-parse.js';
import { workbookToModel } from '../../web/js/dmis/xlsx-model.js';
import { REPS, RAW_CELL_OVERRIDES } from '../fixtures/dmis/reps.js';
import { makeRepModel, makeSheet1Model } from '../fixtures/dmis/rep-model.js';

test('parses every synthetic REP exactly', () => {
  for (const k of ['A', 'B', 'C', 'D', 'E', 'F']) {
    const r = parseRep(makeRepModel(REPS[k]));
    assert.equal(r.ok, true, k + ' ' + r.error);
    assert.deepEqual(r.items, REPS[k].items, k);
    assert.deepEqual(r.rep, REPS[k].rep, k);
    assert.deepEqual(r.denyCodes, REPS[k].denyCodes, k);
    assert.deepEqual(r.warnings, [], k);
  }
});

test('string cells are trimmed but inner whitespace is kept', () => {
  const m = makeRepModel(REPS.A);
  const raw = m.sheets.Individual.rows[9][12];     // a2 item cell (Excel row 10, column M)
  assert.equal(raw, 'ตรวจเสมหะ  AFB ');
  assert.equal(RAW_CELL_OVERRIDES[REPS.A.items[1].trans_id].item, raw);
  assert.equal(parseRep(m).items[1].item, 'ตรวจเสมหะ  AFB');
});

test('header variants: HCODE vs HmainOP, both J names, optional AA', () => {
  for (const opts of [{ iHeader: 'หน่วยบริการแม่ข่าย (HmainOP)', jHeader: 'วันที่ส่งข้อมูล', withAA: true }, { iHeader: 'HCODE', jHeader: 'วันที่ลงทะเบียน' }]) {
    const r = parseRep(makeRepModel(REPS.C, opts));
    assert.equal(r.ok, true); assert.equal(r.items[0].hmain, '11069');
    assert.equal(r.items[0].hsend, opts.withAA ? '11069' : '');
  }
});

test('header variant of the DDSA files: HMAIN_OP, วันที่รับบริการ, หมายเหตุอื่นๆ', () => {
  const r = parseRep(makeRepModel(REPS.C, { iHeader: 'HMAIN_OP', jHeader: 'วันที่ส่งข้อมูล', kHeader: 'วันที่รับบริการ', zHeader: 'หมายเหตุอื่นๆ', rowPatch: { 0: { stm_note: 'STM-TEST' } } }));
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.items.map((i) => i.service_date), REPS.C.items.map((i) => i.service_date));
  assert.equal(r.items[0].hmain, '11069');
  assert.equal(r.items[0].stm_note, 'STM-TEST');
});

test('numbers as text with commas, serial dates', () => {
  const r = parseRep(makeRepModel(REPS.D, { numbersAsText: true, serialDates: true }));
  assert.equal(r.ok, true); assert.equal(r.items[0].claim, 1000); assert.equal(r.items[0].service_date, '2026-11-01');
  assert.equal(r.rep.rep_date, '2026-11-30');
  assert.equal(r.rep.normal_deny, 1000);
});

test('dd/mm/yyyy with a Buddhist year is converted to CE', () => {
  const r = parseRep(makeRepModel(REPS.C, { rowPatch: { 0: { service_date: '05/08/2569', date_j: '06/08/2026' } } }));
  assert.equal(r.ok, true);
  assert.equal(r.items[0].service_date, '2026-08-05');
  assert.equal(r.items[0].date_j, '2026-08-06');
  const bad = parseRep(makeRepModel(REPS.C, { rowPatch: { 0: { date_j: 'ไม่ใช่วันที่' } } }));
  assert.equal(bad.ok, true); assert.equal(bad.items[0].date_j, '');
});

test('rejects: Sheet1 file, missing column, wrong hcode, REP date mismatch, bad status', () => {
  assert.equal(parseRep(makeSheet1Model()).error, 'ไฟล์นี้ไม่มีชีต Individual กรุณาดาวน์โหลดแบบเต็ม');
  assert.match(parseRep(makeRepModel(REPS.C, { dropColumn: 'สถานะ' })).error, /ขาดคอลัมน์: .*สถานะ/);
  assert.match(parseRep(makeRepModel(REPS.C, { hcode: '10999' })).error, /10999/);
  assert.equal(parseRep(makeRepModel(REPS.C, { summaryPatch: { G: '30/10/2026' } })).ok, false);
});

test('missing Summary sheet and unreadable service date', () => {
  const m = makeRepModel(REPS.C);
  m.sheetNames = m.sheetNames.filter((n) => n !== 'Summary'); delete m.sheets.Summary;
  assert.equal(parseRep(m).error, 'ไฟล์นี้ไม่มีชีต Summary กรุณาดาวน์โหลดแบบเต็ม');
  assert.equal(parseRep(makeRepModel(REPS.C, { rowPatch: { 2: { service_date: 'xx' } } })).error, 'แถวที่ 11: อ่านวันรับบริการไม่ได้');
});

test('sum mismatch is a warning, never a block; KT099 claim excess is not checked', () => {
  const r = parseRep(makeRepModel(REPS.C, { summaryPatch: { K: 999 } }));
  assert.equal(r.ok, true); assert.equal(r.checks.sumPayOk, false); assert.equal(r.checks.sumDenyOk, true);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /^ยอดชดเชยในรายการ \(320\) ไม่ตรงกับ Summary \(999\)$/);
  assert.equal(parseRep(makeRepModel(REPS.B)).warnings.length, 0);   // B มี KT099 claim 160 ที่ไม่อยู่ใน normal_claim
});

// REPS.C: ชดเชย 320, ไม่ชดเชย 100.
const paidAt = REPS.C.items.findIndex((i) => i.status === 'ชดเชย' && i.pay > 0);
const deniedAt = REPS.C.items.findIndex((i) => i.status === 'ไม่ชดเชย' && i.deny > 0);
const sums = (r) => [r.checks.sumPayOk, r.checks.sumDenyOk, r.warnings.length];

test('จ่ายเพิ่ม counts by row status and เรียกคืน lowers ชดเชย', () => {
  const paid = REPS.C.items[paidAt].pay, denied = REPS.C.items[deniedAt].deny;
  // the money of a paid row, and of a refused row, sits in จ่ายเพิ่ม
  assert.deepEqual(sums(parseRep(makeRepModel(REPS.C, { rowPatch: { [paidAt]: { pay: 0, add: paid } } }))), [true, true, 0]);
  assert.deepEqual(sums(parseRep(makeRepModel(REPS.C, { rowPatch: { [deniedAt]: { deny: 0, add: denied } } }))), [true, true, 0]);
  // a recall lowers Summary's ชดเชย
  assert.deepEqual(sums(parseRep(makeRepModel(REPS.C, { rowPatch: { [paidAt]: { pay: 0, recall: 50 } }, summaryPatch: { K: 320 - paid - 50 } }))), [true, true, 0]);
  // the same on a row that says ไม่ชดเชย, as in the real recall files
  assert.deepEqual(sums(parseRep(makeRepModel(REPS.C, { rowPatch: { [deniedAt]: { deny: 0, recall: denied } }, summaryPatch: { K: 320 - denied, M: 0 } }))), [true, true, 0]);
  // an appeal REP: Summary's normal part leaves จ่ายเพิ่ม out
  assert.deepEqual(sums(parseRep(makeRepModel(REPS.C, { rowPatch: { [paidAt]: { add: 30 } } }))), [true, true, 0]);
});

test('a real mismatch still warns when there is จ่ายเพิ่ม, and names the sum it compared', () => {
  const r = parseRep(makeRepModel(REPS.C, { rowPatch: { [paidAt]: { add: 30 } }, summaryPatch: { K: 999 } }));
  assert.deepEqual(sums(r), [false, true, 1]);
  assert.equal(r.warnings[0], 'ยอดชดเชยในรายการ (350 รวมช่องจ่ายเพิ่มและเรียกคืนแล้ว) ไม่ตรงกับ Summary (999)');
  // money on the wrong side of the status is a mismatch
  assert.equal(parseRep(makeRepModel(REPS.C, { rowPatch: { [paidAt]: { pay: 0 }, [deniedAt]: { add: REPS.C.items[paidAt].pay } } })).checks.sumPayOk, false);
});

test('errors never contain patient data', () => {
  const r = parseRep(makeRepModel(REPS.C, { rowPatch: { 1: { status: 'อื่น ๆ' } } }));
  assert.equal(r.ok, false); assert.match(r.error, /^แถวที่ 10/); assert.ok(!r.error.includes('900000000'));
  const t = parseRep(makeRepModel(REPS.C, { rowPatch: { 1: { claim: 'abc' } } }));
  assert.equal(t.ok, false); assert.match(t.error, /^แถวที่ 10:/); assert.ok(!t.error.includes('abc')); assert.ok(!t.error.includes('900000000'));
  const x = parseRep(makeRepModel(REPS.C, { rowPatch: { 1: { rep_no: 'DMTB69103100999' } } }));
  assert.equal(x.ok, false); assert.match(x.error, /^แถวที่ 10:/);
});

test('a non-integer A cell inside the data range is skipped with a warning', () => {
  const m = makeRepModel(REPS.C);
  m.sheets.Individual.rows[9][0] = 'x';              // second data row
  const r = parseRep(m);
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 2);
  assert.equal(r.warnings.length, 2);                // skipped row + Σdeny no longer matches Summary
  assert.match(r.warnings[0], /^แถวที่ 10:/);
});

test('a row without an item name is kept as (ไม่ระบุรายการ), with one warning', () => {
  const r = parseRep(makeRepModel(REPS.C, { rowPatch: { 0: { item: '' }, 1: { item: '  ' } } }));
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.items.map((i) => i.item), ['(ไม่ระบุรายการ)', '(ไม่ระบุรายการ)', ...REPS.C.items.slice(2).map((i) => i.item)]);
  assert.deepEqual(r.warnings, ['ไฟล์ไม่มีชื่อรายการ 2 แถว บันทึกเป็น "(ไม่ระบุรายการ)"']);
  assert.deepEqual([r.checks.sumPayOk, r.checks.sumDenyOk], [true, true]);
});

test('missing DENY CODE sheet gives an empty list and a warning', () => {
  const m = makeRepModel(REPS.C);
  m.sheetNames = m.sheetNames.filter((n) => n !== 'DENY CODE'); delete m.sheets['DENY CODE'];
  const r = parseRep(m);
  assert.equal(r.ok, true); assert.deepEqual(r.denyCodes, []); assert.equal(r.warnings.length, 1);
});

test('hcode option and malformed REP number', () => {
  assert.equal(parseRep(makeRepModel(REPS.C, { hcode: '10999' }), { hcode: '10999' }).ok, true);
  assert.equal(parseRep(makeRepModel(REPS.C, { summaryPatch: { F: 'XX1' } })).ok, false);
});

test('composeHeaders merges, dedupes and collapses whitespace', () => {
  const sheet = {
    rows: [
      ['กลุ่ม', null, 'เดี่ยว'],
      ['ย่อย  ก', 'ย่อย ข', null],
      [null, null, null],
    ],
    merges: [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 2, c: 2 } },
    ],
  };
  assert.deepEqual(composeHeaders(sheet, 1, 3), ['กลุ่ม / ย่อย ก', 'กลุ่ม / ย่อย ข', 'เดี่ยว']);
});

test('workbookToModel keeps absolute positions', () => {
  const colName = (c) => { let s = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  const XLSX = {
    utils: {
      decode_range: (ref) => {
        assert.equal(ref, 'B2:C3');
        return { s: { r: 1, c: 1 }, e: { r: 2, c: 2 } };
      },
      encode_cell: ({ r, c }) => colName(c) + (r + 1),
    },
  };
  const merge = { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } };
  const wb = {
    SheetNames: ['Second', 'First'],
    Sheets: {
      Second: { '!ref': 'B2:C3', B2: { t: 's', v: 'x' }, C3: { t: 'n', v: 5 }, '!merges': [merge] },
      First: { '!ref': 'B2:C3', B2: { t: 's', v: 'y' } },
    },
  };
  const model = workbookToModel(XLSX, wb);
  assert.deepEqual(model.sheetNames, ['Second', 'First']);
  const s = model.sheets.Second;
  assert.equal(s.rows[1][1], 'x');
  assert.equal(s.rows[0][0], null);
  assert.equal(s.rows[2][2], 5);
  assert.equal(s.rows[1][2], null);
  assert.deepEqual(s.merges, [merge]);
  assert.deepEqual(model.sheets.First.merges, []);
});

test('FR5 workbookToModel: an Excel error cell reads as its error text, never its numeric code', () => {
  const XLSX = { utils: { decode_range: () => ({ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }), encode_cell: ({ c }) => 'ABCD'[c] + '1' } };
  // SheetJS keeps an error cell as t 'e' with v = the error code (#N/A 42, #DIV/0! 7) and w = the text
  const wb = { SheetNames: ['S'], Sheets: { S: { '!ref': 'A1:D1', A1: { t: 'e', v: 42, w: '#N/A' }, B1: { t: 'e', v: 7, w: '#DIV/0!' }, C1: { t: 'e', v: 15 }, D1: { t: 'n', v: 42 } } } };
  assert.deepEqual(workbookToModel(XLSX, wb).sheets.S.rows, [['#N/A', '#DIV/0!', '#ERROR', 42]]);
});

test('workbookToModel skips sheet names without a sheet object', () => {
  const XLSX = { utils: { decode_range: () => ({ e: { r: 0, c: 0 } }), encode_cell: () => 'A1' } };
  const wb = { SheetNames: ['Sheet1', 'Individual'], Sheets: { Sheet1: { '!ref': 'A1', A1: { v: 'x' } } } };
  const m = workbookToModel(XLSX, wb);
  assert.deepEqual(m.sheetNames, ['Sheet1']);
  assert.deepEqual(Object.keys(m.sheets), ['Sheet1']);
  const r = parseRep(m);
  assert.equal(r.ok, false);
  assert.ok(r.error.includes('Individual'));
});

test('hcode: null skips the hcode check; default still rejects', () => {
  const m = makeRepModel(REPS.A);
  assert.equal(parseRep(m, { hcode: null }).ok, true);
  assert.equal(parseRep(m, { hcode: '11070' }).ok, false);
  assert.equal(parseRep(m).ok, true);
});

test('Summary: a missing money column fails instead of reading as 0', () => {
  for (const field of ['normal_pay', 'normal_claim_n', 'normal_deny', 'appeal_orig_pay', 'appeal_recall']) {
    const r = parseRep(makeRepModel(REPS.C, { dropSummaryField: field }));
    assert.equal(r.ok, false, field);
    assert.match(r.error, /^ไฟล์นี้ขาดคอลัมน์ในชีต Summary: .+/, field);
  }
  const r = parseRep(makeRepModel(REPS.C, { dropSummaryField: 'normal_pay' }));
  assert.equal(r.error, 'ไฟล์นี้ขาดคอลัมน์ในชีต Summary: ข้อมูลปกติ / ชดเชย / บาท');
});
