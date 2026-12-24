import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { parseCtModel, ctTime, ctType, CT_HEADERS, CT_REQUIRED } from '../../web/js/ct/parse.js';
import { CT_MAIN_RIGHTS, CT_BILLINGS, CT_STATUSES, CT_WAITING, CT_STATUS_TEXT } from '../../web/js/ct/labels.js';

const model = (rows, name = 'Sheet1') => ({ sheetNames: [name], sheets: { [name]: { rows, merges: [] } } });
const LEGACY_HEAD = ['ลำดับ', 'ประเภท', 'วันที่', 'เวลา', 'HN', 'AN', 'CID', 'Name', 'Age', 'CT order', 'จำนวน', 'ราคา', 'เรียกเก็บ', 'สิทธิ',
  'สิทธิหลัก', 'การเรียกเก็บ', 'month', 'ต้นทุน', 'จ่ายชดเชย', 'ส่วนต่าง', 'ค่าใช้จ่ายรวม', 'คจช.-CT', 'ชดเชย-CT', 'สุทธิ'];
const legacyRow = (o = {}) => {
  const v = { seq: 1, type: 'IPD', date: 46000, time: 0.4375, hn: '9901', an: '990000001', cid: '9999999999', name: 'ทดสอบ สมมติ', age: 50,
    order: 'CT Brain', qty: 1, price: 3000, billed: 3000, right: 'UC ในเครือข่าย', mainRight: 'UC ในCUP', billing: 'เหมาจ่ายรายหัวใน CUP',
    month: 'ธ.ค.', cost: 1000, comp: 'รอ STM', diff: 0, total: 1000, a: 0, b: 0, c: 0, ...o };
  return [v.seq, v.type, v.date, v.time, v.hn, v.an, v.cid, v.name, v.age, v.order, v.qty, v.price, v.billed, v.right, v.mainRight, v.billing,
    v.month, v.cost, v.comp, v.diff, v.total, v.a, v.b, v.c];
};
const RAW_HEAD = ['วันที่', 'เวลา', 'HN', 'PID', 'ชื่อ-สกุล', 'AN', 'AN/VN', 'CT order', 'จำนวน', 'ราคา', 'เรียกเก็บ', 'สิทธิ'];
const rawRow = (o = {}) => {
  const v = { date: 46001, time: '9:05:00', hn: '9902', pid: '9999999999', name: 'ลองดู ชื่อ', an: 'x', epn: '990000002', order: 'CT Chest',
    qty: 1, price: 2500, billed: 0, right: 'ประกันสังคม', ...o };
  return [v.date, v.time, v.hn, v.pid, v.name, v.an, v.epn, v.order, v.qty, v.price, v.billed, v.right];
};
const KEYS = () => plain(loadGas().ev('CT_ROW_KEYS'));

test('legacy 24-column layout: fields by header name; CID/Name/Age never reach a row; legacy fields kept', () => {
  const r = parseCtModel(model([LEGACY_HEAD, legacyRow()]));
  assert.equal(r.ok, true);
  assert.equal(r.rows.length, 1);
  const row = r.rows[0];
  assert.deepEqual(row, { n: 2, type: 'IP', ep: '990000001', hn: '9901', date: '2025-12-09', time: '10:30', order: 'CT Brain', qty: 1, price: 3000,
    billed: 3000, right: 'UC ในเครือข่าย', main_right: 'UC ในCUP', billing: 'เหมาจ่ายรายหัวใน CUP', cost: 1000, comp: '', total: 1000 });
  const keys = KEYS();
  for (const k of Object.keys(row)) assert.ok(keys.includes(k), k);
  const json = JSON.stringify(r);
  assert.ok(!json.includes('ทดสอบ') && !json.includes('9999999999'));
  assert.equal(r.hasLegacy, true);
});

test('raw HOSxP layout with header on row 3: AN/VN wins over AN, PID and ชื่อ-สกุล dropped, no legacy keys', () => {
  const r = parseCtModel(model([['รายงาน CT'], [], RAW_HEAD, rawRow()]));
  assert.equal(r.ok, true);
  assert.equal(r.rows[0].ep, '990000002');
  assert.equal(r.rows[0].n, 4);
  assert.equal(r.rows[0].time, '09:05');
  assert.equal(r.rows[0].type, 'IP');
  for (const k of ['main_right', 'billing', 'cost', 'comp', 'total']) assert.ok(!(k in r.rows[0]), k);
  assert.equal(r.hasLegacy, false);
  const json = JSON.stringify(r);
  assert.ok(!json.includes('ลองดู') && !json.includes('9999999999'));
});

test('missing required headers -> ไม่รู้จักไฟล์นี้ with the missing names (from the sheet missing fewest)', () => {
  const m = { sheetNames: ['A', 'B'], sheets: {
    A: { rows: [['x', 'y']] },
    B: { rows: [['วันที่', 'HN', 'AN/VN', 'CT order', 'จำนวน', 'ราคา']] },
  } };
  const r = parseCtModel(m);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'ไม่รู้จักไฟล์นี้');
  assert.deepEqual(r.missing, ['เรียกเก็บ', 'สิทธิ']);
  assert.equal(parseCtModel({ sheetNames: [], sheets: {} }).ok, false);
});

test('first sheet with every required header is used', () => {
  const m = { sheetNames: ['cover', 'data', 'later'], sheets: {
    cover: { rows: [['ชื่อรายงาน']] },
    data: { rows: [RAW_HEAD, rawRow()] },
    later: { rows: [RAW_HEAD, rawRow({ hn: '9903' })] },
  } };
  const r = parseCtModel(m);
  assert.equal(r.sheet, 'data');
  assert.equal(r.rows[0].hn, '9902');
});

test('type: column IP/IPD/OP/OPD/ผู้ป่วยใน/ผู้ป่วยนอก; else 9 digits IP, 12 digits OP; else row error', () => {
  for (const [cell, want] of [['IP', 'IP'], ['ipd', 'IP'], ['ผู้ป่วยใน', 'IP'], ['OP', 'OP'], ['OPD', 'OP'], ['ผู้ป่วยนอก', 'OP']]) {
    assert.equal(ctType(cell, '990000001'), want, cell);
  }
  assert.equal(ctType('', '990000001'), 'IP');
  assert.equal(ctType(undefined, '690105103000'), 'OP');
  assert.equal(ctType('', '12345'), null);
  const r = parseCtModel(model([LEGACY_HEAD, legacyRow({ type: 'OPD', an: '690105103000' }), legacyRow({ type: '', an: '990012' })]));
  assert.equal(r.rows[0].type, 'OP');
  assert.deepEqual(r.errors, [{ n: 3, msg: 'ไม่รู้ว่าเป็น IP หรือ OP' }]);
});

test('dates: Excel serial, dd/mm/yyyy B.E. and C.E., yyyymmdd; unreadable -> row error วันที่อ่านไม่ได้', () => {
  const dates = [46000, '09/12/2568', '09/12/2025', '25681209', 'ไม่รู้'];
  const r = parseCtModel(model([LEGACY_HEAD, ...dates.map((d, i) => legacyRow({ date: d, an: `99000000${i}` }))]));
  assert.deepEqual(r.rows.map((x) => x.date), ['2025-12-09', '2025-12-09', '2025-12-09', '2025-12-09']);
  assert.deepEqual(r.errors, [{ n: 6, msg: 'วันที่อ่านไม่ได้' }]);
});

test('time: day fraction, datetime serial, HH:MM[:SS], blank -> ""', () => {
  assert.equal(ctTime(0.4375), '10:30');
  assert.equal(ctTime(46000.5), '12:00');
  assert.equal(ctTime('9:05:00'), '09:05');
  assert.equal(ctTime('14:30'), '14:30');
  assert.equal(ctTime(''), '');
  assert.equal(ctTime(null), '');
  assert.equal(ctTime('25:00'), '');
  assert.equal(ctTime('09.05'), '09:05');
  assert.equal(ctTime('0905'), '09:05');
  assert.equal(ctTime('9.05 น.'), '09:05');
  assert.equal(ctTime('2026-10-05 09:05:30'), '09:05');
  assert.equal(ctTime('abc'), '');
  assert.equal(ctTime(0.99999), '00:00');
});

test('skips blank rows, rows starting with รวม and rows without AN/VN; n is the Excel row number', () => {
  const r = parseCtModel(model([['x'], LEGACY_HEAD, legacyRow(), [], legacyRow({ an: '' }), legacyRow({ an: '990000003' }),
    ['รวม', '', '', '', '', '', '', '', '', '', 2, 6000, 6000]]));
  assert.deepEqual(r.rows.map((x) => x.n), [3, 6]);
  assert.deepEqual(r.errors, []);
});

test('row errors carry only the row number and a field message; failed rows never reach rows', () => {
  const bad = [
    legacyRow({ hn: '' }), legacyRow({ hn: 'ก ข' }), legacyRow({ an: '99 0000001' }), legacyRow({ order: '' }), legacyRow({ right: '' }),
    legacyRow({ qty: 'abc' }), legacyRow({ price: 'abc' }), legacyRow({ billed: 'abc' }), legacyRow({ qty: -1 }),
    legacyRow({ order: 'x'.repeat(201) }), legacyRow({ right: 'x'.repeat(201) }), legacyRow({ mainRight: 'x'.repeat(201) }),
  ];
  const r = parseCtModel(model([LEGACY_HEAD, ...bad, legacyRow()]));
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.errors.map((e) => e.msg), ['HN ว่าง', 'HN ไม่ถูกต้อง', 'AN/VN ไม่ถูกต้อง', 'ชนิด CT ว่าง', 'สิทธิว่าง',
    'จำนวนอ่านไม่ได้', 'ราคาอ่านไม่ได้', 'เรียกเก็บอ่านไม่ได้', 'จำนวนติดลบ', 'ชนิด CT ยาวเกินไป', 'สิทธิยาวเกินไป', 'สิทธิหลักยาวเกินไป']);
  for (const e of r.errors) {
    assert.deepEqual(Object.keys(e).sort(), ['msg', 'n']);
    assert.ok(!/\d{3,}/.test(e.msg), e.msg);
  }
  assert.ok(!JSON.stringify(r.errors).includes('9901') && !JSON.stringify(r.errors).includes('990000001'));
});

test('every row that reaches rows has only backend keys and valid shapes', () => {
  const keys = KEYS();
  const r = parseCtModel(model([LEGACY_HEAD, legacyRow(), legacyRow({ type: 'OP', an: '690105103000', cost: 'x', total: '', time: '' })]));
  for (const row of r.rows) {
    for (const k of Object.keys(row)) assert.ok(keys.includes(k), k);
    assert.match(row.ep, /^[0-9A-Za-z-]{1,20}$/);
    assert.match(row.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(row.time === '' || /^\d\d:\d\d$/.test(row.time));
    for (const k of ['qty', 'price', 'billed']) assert.ok(Number.isFinite(row[k]) && row[k] >= 0);
    for (const k of ['cost', 'comp', 'total']) assert.ok(row[k] === '' || Number.isFinite(row[k]));
  }
  assert.equal(r.rows[1].cost, '');
  assert.equal(r.rows[1].time, '');
});

test('byType ranges and counts; a type whose rows all failed is absent; no usable rows -> ok with rows []', () => {
  const r = parseCtModel(model([LEGACY_HEAD,
    legacyRow({ date: 46000 }), legacyRow({ date: 45990, an: '990000004' }),
    legacyRow({ type: 'OP', an: '690105103000', date: 'ไม่รู้' })]));
  assert.deepEqual(r.byType, { IP: { n: 2, min: '2025-11-29', max: '2025-12-09' } });
  assert.ok(!('OP' in r.byType));
  const none = parseCtModel(model([LEGACY_HEAD, legacyRow({ date: 'ไม่รู้' })]));
  assert.equal(none.ok, true);
  assert.deepEqual(none.rows, []);
  assert.deepEqual(none.byType, {});
  assert.equal(none.hasLegacy, false);
});

test('headers table is consistent', () => {
  for (const f of CT_REQUIRED) assert.ok(CT_HEADERS[f], f);
});

test('labels equal the backend constants', () => {
  const { ev } = loadGas();
  assert.deepEqual(CT_MAIN_RIGHTS, plain(ev('CT_MAIN_RIGHTS')));
  assert.deepEqual(CT_BILLINGS, plain(ev('CT_BILLINGS')));
  assert.deepEqual(CT_STATUSES, plain(ev('CT_STATUSES')));
  assert.deepEqual(CT_WAITING, plain(ev('CT_WAITING')));
  assert.deepEqual(Object.keys(CT_STATUS_TEXT), CT_STATUSES);
});
