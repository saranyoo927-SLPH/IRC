import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTime, vnDateTime, visitKey, findHeaderBySpec, specColumnsOf, matchTypedTemplate, readKey, keyOnlySpec, autoCandidate,
  applySetupTemplate, applyCrTemplate, combineOpdSetup, applyOpdRepTemplate, applyMigrateTemplate,
} from '../../web/js/ar/opd-map.js';
import { parseMapping } from '../../web/js/ar/migrate-parse.js';
import { workbookToModel } from '../../web/js/dmis/xlsx-model.js';

const HNS = ['990001', '990002', '990003', '990004'];
const model = (sheets) => ({ sheetNames: Object.keys(sheets), sheets: Object.fromEntries(Object.entries(sheets).map(([k, v]) => [k, { rows: v }])) });

test('parseTime: formats, fractions, date-times, invalid', () => {
  for (const v of ['08:30', '8:30', '0830', '08.30', '08:30:15', '8.30 น.', 830, '830', 0.3541666667, 0.35416666, '05/11/2569 08:30', '05/11/2026  08:30:59', '2026-11-05 08:30', '2026-11-05  8:30:10', 46000.35416666667])
    assert.equal(parseTime(v), '0830', String(v));
  assert.equal(parseTime(0.5), '1200');
  assert.equal(parseTime(0), '0000');
  for (const v of ['24:00', '08:60', 'abc', '', null, 46000, 2400, 860, 1.5]) assert.equal(parseTime(v), null, String(v));
  // FR4: a bare number below 100 (not a day fraction) is not a time: 30 is not read as 00:30
  for (const v of [1, 5, 30, 59, 99]) assert.equal(parseTime(v), null, String(v));
  assert.equal(parseTime(100), '0100');
  assert.equal(parseTime(2359), '2359');
});

test('vnDateTime and visitKey', () => {
  assert.deepEqual(vnDateTime('691105083012'), { ymd: '2026-11-05', hhmm: '0830' });
  assert.equal(vnDateTime('691331083012'), null);
  assert.equal(vnDateTime('691105253012'), null);
  assert.equal(vnDateTime('12345'), null);
  assert.equal(visitKey('990001', '2026-11-05', '0830'), '990001|2026-11-05|0830');
});

test('readKey: three shapes', () => {
  const idx = { HN: 0, วันที่: 1, เวลา: 2, VN: 3, 'HN วันที่': 4 };
  assert.deepEqual(readKey(['990001', '05/11/2569', '8:30'], idx, { hn: 'HN', date: 'วันที่', time: 'เวลา' }), { hn: '990001', ymd: '2026-11-05', hhmm: '0830' });
  assert.equal(readKey(['990001', '05/11/2569', ''], idx, { hn: 'HN', date: 'วันที่', time: 'เวลา' }).hhmm, '');
  assert.ok(readKey(['990001', '05/11/2569', '25:00'], idx, { hn: 'HN', date: 'วันที่', time: 'เวลา' }).error);
  assert.deepEqual(readKey(['990001', '', '', '691105083012'], idx, { hn: 'HN', vn: 'VN' }), { hn: '990001', ymd: '2026-11-05', hhmm: '0830', vn: '691105083012' });
  assert.deepEqual(readKey([0, 0, 0, 0, '990001  05/11/2569 08:30'], idx, { col: 'HN วันที่' }), { hn: '990001', ymd: '2026-11-05', hhmm: '0830' });
  assert.ok(readKey([0, 0, 0, 0, 'zzz'], idx, { col: 'HN วันที่' }).error);
});

test('findHeaderBySpec, specColumnsOf, matchTypedTemplate', () => {
  const rows = [['title'], [], [' HN ', 'วันที่', 'เวลา', 'สิทธิ', 'ค่ารักษา']];
  const spec = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ค่ารักษา' } };
  assert.deepEqual(specColumnsOf(spec), ['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ค่ารักษา']);
  assert.deepEqual(specColumnsOf({ type: 'SETUP', key: { hn: 'HN', vn: 'VN' }, vn: 'VN', right: 'R', amount: { cost: 'A', discount: 'B' } }), ['HN', 'VN', 'R', 'A', 'B']);
  assert.deepEqual(specColumnsOf({ type: 'REP', key: { col: 'K' }, ref: { fixed: true }, comp: ['a', 'b'], cr: [] }), ['K', 'a', 'b']);
  assert.equal(findHeaderBySpec(rows, specColumnsOf(spec)), 2);
  assert.equal(findHeaderBySpec(rows, ['ไม่มี']), -1);
  const tpls = [{ name: 'a', spec }, { name: 'b', spec: { ...spec, type: 'CR', amount: { col: 'ค่ารักษา', factor: 1 } } }];
  const m = matchTypedTemplate(rows, tpls, 'SETUP');
  assert.equal(m.template.name, 'a'); assert.equal(m.headerRow, 2); assert.equal(m.candidates.length, 1);
  const two = matchTypedTemplate(rows, [...tpls, { name: 'c', spec }], 'SETUP');
  assert.equal(two.template, null); assert.equal(two.headerRow, -1); assert.equal(two.candidates.length, 2);
  assert.equal(two.candidates[0].headerRow, 2);
});

const setupRows = [
  ['รายงาน'], [],
  ['HN', 'VN', 'ชื่อ', 'วันที่', 'เวลา', 'สิทธิ', 'ค่ารักษา', 'ส่วนลด', 'ชำระเอง'],
  ['990001', '691105083012', 'ผู้ป่วย ก', '05/11/2569', '08:30', 'UC', 1000, 100, 200],
  ['', 'x', 'y', '05/11/2569', '09:00', 'UC', 5, 0, 0],
  ['990002', '', 'ผู้ป่วย ข', '05/11/2569', '25:00', 'UC', 5, 0, 0],
  ['990003', '', 'ผู้ป่วย ค', 45962, 0.5, 'ข้าราชการ', 300, '-', ''],
];
const setupSpec = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, vn: 'VN', name: 'ชื่อ', right: 'สิทธิ', amount: { cost: 'ค่ารักษา', discount: 'ส่วนลด', paid: 'ชำระเอง' } };

test('applySetupTemplate', () => {
  const hr = findHeaderBySpec(setupRows, specColumnsOf(setupSpec));
  assert.equal(hr, 2);
  const r = applySetupTemplate(setupRows, hr, setupSpec);
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows[0], { key: '990001|2026-11-05|0830', vn: '691105083012', hn: '990001', name: 'ผู้ป่วย ก', service_date: '2026-11-05', right_name: 'UC', gross: 700 });
  assert.equal(r.rows[1].key, '990003|2025-11-01|1200');
  assert.equal(r.rows[1].gross, 300);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.errors, ['เวลาอ่านไม่ได้ แถวที่ 6']);
  const bad = applySetupTemplate([['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ยอด'], ['990001', '05/11/2569', '0830', 'UC', 'abc']], 0, { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ยอด' } });
  assert.deepEqual(bad.errors, ['ยอดในคอลัมน์ "ยอด" อ่านไม่ได้ แถวที่ 2']);
});

test('applySetupTemplate: the HOSxP OPD service export (date as B.E. yyyymmdd text, time as hhmm text)', () => {
  const head = ['วันที่รับบริการ', 'เวลา', 'Visit No.', 'HN', 'ชื่อ-สกุล', 'สิทธิหลัก', 'รวมค่ารักษา', 'ชำระเงินแล้ว'];
  const rows = [['title'], head,
    ['25691221', '0830', '691221083012', '990001', 'ผู้ป่วย ก', 'UC', '500', '100'],
    ['25691221', '1415', '691221141500', '990002', 'ผู้ป่วย ข', 'UC', 250, 0]];
  const spec = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, vn: 'Visit No.', name: 'ชื่อ-สกุล', right: 'สิทธิหลัก', amount: { cost: 'รวมค่ารักษา', paid: 'ชำระเงินแล้ว' } };
  const r = applySetupTemplate(rows, findHeaderBySpec(rows, specColumnsOf(spec)), spec);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows.map((x) => [x.key, x.vn, x.service_date, x.gross]), [
    ['990001|2026-12-21|0830', '691221083012', '2026-12-21', 400],
    ['990002|2026-12-21|1415', '691221141500', '2026-12-21', 250],
  ]);
});

test('applyCrTemplate', () => {
  const rows = [['HN', 'วันที่', 'เวลา', 'เม็ด'], ['990001', '05/11/2569', '', 4], ['', '05/11/2569', '', 4], ['990002', '05/11/2569', '08:30', 1.5]];
  const spec = { type: 'CR', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, amount: { col: 'เม็ด', factor: 3 } };
  const r = applyCrTemplate(rows, 0, spec);
  // I2: each row carries its 1-based sheet row, so the setup page can name CR rows it could not place
  assert.deepEqual(r.rows, [{ hn: '990001', ymd: '2026-11-05', hhmm: '', amount: 12, row: 2 }, { hn: '990002', ymd: '2026-11-05', hhmm: '0830', amount: 4.5, row: 4 }]);
  assert.equal(r.skipped, 1);
  const f = applyCrTemplate(rows, 0, { type: 'CR', key: spec.key, amount: { fixed: 10000 } });
  assert.equal(f.rows[0].amount, 10000);
});

const mapping = [{ right_name: 'UC' }, { right_name: 'UC  ใน จังหวัด' }];
const S = (hn, time, right, gross, vn = '') => ({ key: `${hn}|2026-11-05|${time}`, vn, hn, name: 'n', service_date: '2026-11-05', right_name: right, gross });

test('combineOpdSetup: skipped rights, CR matching, R19 winners', () => {
  const f1 = { name: 'a.xlsx', lastModified: 1, rows: [S('990001', '0830', 'UC', 1000), S('990002', '0900', 'UC', 500), S('990002', '1400', 'UC', 500), S('990003', '1000', 'ข้าราชการ', 50), S('990004', '1000', 'ข้าราชการ', 50), S('990005', '1100', 'UC', 0), S('990006', '1100', 'UC', -5)] };
  const f2 = { name: 'b.xlsx', lastModified: 2, rows: [S('990001', '0830', 'UC  ใน   จังหวัด', 1200)] };
  const c1 = { name: 'c1', lastModified: 1, template: 'A', rows: [{ hn: '990001', ymd: '2026-11-05', hhmm: '', amount: 12 }, { hn: '990002', ymd: '2026-11-05', hhmm: '', amount: 7 }, { hn: '990002', ymd: '2026-11-05', hhmm: '1400', amount: 100 }, { hn: '990009', ymd: '2026-11-05', hhmm: '', amount: 1 }, { hn: '990005', ymd: '2026-11-05', hhmm: '', amount: 9 }] };
  const c2 = { name: 'c2', lastModified: 2, template: 'B', rows: [{ hn: '990001', ymd: '2026-11-05', hhmm: '0830', amount: 8 }] };
  const c3 = { name: 'c3', lastModified: 3, template: 'B', rows: c2.rows.map((x) => ({ ...x })) };
  const out = combineOpdSetup({ setupFiles: [f2, f1], crFiles: [c3, c2, c1] }, mapping);
  assert.deepEqual(out.skippedRights, [{ right: 'ข้าราชการ', n: 2 }]);
  const by = Object.fromEntries(out.rows.map((r) => [r.key, r]));
  assert.equal(by['990001|2026-11-05|0830'].gross, 1200);
  assert.equal(by['990001|2026-11-05|0830'].right_name, 'UC  ใน   จังหวัด');
  assert.equal(by['990001|2026-11-05|0830'].cr, 20);
  assert.equal(by['990002|2026-11-05|0900'].cr, 0);
  assert.equal(by['990002|2026-11-05|1400'].cr, 100);
  assert.equal(by['990005|2026-11-05|1100'].cr, 0);
  assert.equal(out.stats.crAmbiguous, 1);
  assert.equal(out.stats.crNotFound, 1);
  assert.equal(out.stats.crOverGross, 1);
  assert.equal(out.stats.dupAcross, 1);
  assert.equal(out.stats.zero, 1); assert.equal(out.stats.negative, 1);
  assert.equal(out.stats.dupCrFiles, 1);
  assert.deepEqual(out.winners, [{ name: 'b.xlsx', n: 1 }]);
  assert.equal(out.rows.length, 5);
});

const C = (hn, hhmm, amount, row) => ({ hn, ymd: '2026-11-05', hhmm, amount, row });

test('I1 combineOpdSetup: a CR row without a time sees every visit of that HN and day, whatever the right', () => {
  // 990001: a UC visit and a ข้าราชการ visit that day; 990002: only a ข้าราชการ visit; 990003: only a UC visit
  const f = { name: 'opd.xlsx', lastModified: 1, rows: [S('990001', '0830', 'UC', 500), S('990001', '1400', 'ข้าราชการ', 300), S('990002', '0900', 'ข้าราชการ', 200), S('990003', '1000', 'UC', 400)] };
  const crf = { name: 'cr.xlsx', lastModified: 1, template: 'A', rows: [C('990001', '', 50, 2), C('990002', '', 60, 3), C('990003', '', 70, 4), C('990002', '0900', 80, 5)] };
  const out = combineOpdSetup({ setupFiles: [f], crFiles: [crf] }, mapping);
  const by = Object.fromEntries(out.rows.map((r) => [r.key, r]));
  assert.equal(by['990001|2026-11-05|0830'].cr, 0); // two visits that day: ambiguous, not put on the UC visit
  assert.equal(by['990003|2026-11-05|1000'].cr, 70);
  assert.equal(out.stats.crAmbiguous, 1);
  assert.equal(out.stats.crNotFound, 2); // the only visit that day is outside this register (no time / with a time)
});

test('I2 combineOpdSetup: ambiguous and not-found CR rows by file and sheet row, 100 at most per file', () => {
  const f = { name: 'opd.xlsx', lastModified: 1, rows: [S('990001', '0830', 'UC', 500), S('990001', '1400', 'UC', 300)] };
  const a = { name: 'a.xlsx', lastModified: 1, template: 'A', rows: [C('990001', '', 5, 4), C('990009', '', 5, 6), C('990001', '', 5, 9)] };
  const b = { name: 'b.xlsx', lastModified: 2, template: 'B', rows: Array.from({ length: 101 }, (_, i) => C('990008', '', 1, i + 2)) };
  const out = combineOpdSetup({ setupFiles: [f], crFiles: [a, b] }, mapping);
  assert.deepEqual([out.stats.crAmbiguous, out.stats.crNotFound], [2, 102]);
  assert.deepEqual(out.crAmbiguousRows, [{ name: 'a.xlsx', n: 2, rows: [4, 9] }]);
  assert.deepEqual(out.crNotFoundRows, [{ name: 'a.xlsx', n: 1, rows: [6] }, { name: 'b.xlsx', n: 101, rows: Array.from({ length: 100 }, (_, i) => i + 2) }]);
  assert.ok(!JSON.stringify([out.crAmbiguousRows, out.crNotFoundRows]).includes('99000'));
  const none = combineOpdSetup({ setupFiles: [f], crFiles: [] }, mapping);
  assert.deepEqual([none.crAmbiguousRows, none.crNotFoundRows], [[], []]);
});

test('I3 combineOpdSetup: overlapping files of one CR template: the newer file wins each visit; other templates add up', () => {
  const f = { name: 'opd.xlsx', lastModified: 1, rows: [S('990001', '0830', 'UC', 5000), S('990002', '0900', 'UC', 5000), S('990003', '1000', 'UC', 5000)] };
  // INSTRUMENT 1-15 Nov and 10-30 Nov: 990002 is in both (1,200 once, not 2,400); 990001 only in the old, 990003 only in the new
  const old = { name: 'inst-1-15.xlsx', lastModified: 1, template: 'INSTRUMENT', rows: [C('990001', '0830', 300, 2), C('990002', '0900', 700, 3), C('990002', '0900', 500, 4)] };
  const neu = { name: 'inst-10-30.xlsx', lastModified: 2, template: 'INSTRUMENT', rows: [C('990002', '0900', 1200, 2), C('990003', '1000', 400, 3)] };
  const clop = { name: 'clop.xlsx', lastModified: 3, template: 'CLOPIDOGREL', rows: [C('990002', '0900', 90, 2)] };
  const out = combineOpdSetup({ setupFiles: [f], crFiles: [neu, clop, old] }, mapping);
  const by = Object.fromEntries(out.rows.map((r) => [r.key, r.cr]));
  assert.deepEqual(by, { '990001|2026-11-05|0830': 300, '990002|2026-11-05|0900': 1290, '990003|2026-11-05|1000': 400 });
  assert.equal(out.stats.crDupAcross, 1);
  assert.equal(out.stats.dupCrFiles, 0);
});

test('FR4 combineOpdSetup: a negative CR sum is counted, not dropped quietly', () => {
  const f = { name: 'opd.xlsx', lastModified: 1, rows: [S('990001', '0830', 'UC', 500), S('990002', '0900', 'UC', 500)] };
  const crf = { name: 'cr.xlsx', lastModified: 1, template: 'A', rows: [C('990001', '0830', 100, 2), C('990001', '0830', -150, 3), C('990002', '0900', -10, 4), C('990002', '0900', 10, 5)] };
  const out = combineOpdSetup({ setupFiles: [f], crFiles: [crf] }, mapping);
  assert.deepEqual(out.rows.map((r) => r.cr), [0, 0]);
  assert.equal(out.stats.crNegative, 1);
  assert.equal(out.stats.crOverGross, 0);
});

test('I4 a CR template with a fixed amount (no column beyond the key) is never picked automatically', () => {
  const rows = [['HN', 'วันที่', 'เวลา', 'ยอด']];
  const key = { hn: 'HN', date: 'วันที่', time: 'เวลา' };
  const fixed = { name: 'Streptokinase', spec: { type: 'CR', key, amount: { fixed: 10000 } } };
  const inst = { name: 'INSTRUMENT', spec: { type: 'CR', key, amount: { col: 'ยอด', factor: 1 } } };
  assert.equal(keyOnlySpec(fixed.spec), true);
  assert.equal(keyOnlySpec(inst.spec), false);
  assert.equal(keyOnlySpec({ type: 'CR', key: { col: 'คีย์' }, amount: { fixed: 5 } }), true);
  assert.equal(keyOnlySpec({ type: 'SETUP', key, right: 'สิทธิ', amount: { col: 'ยอด' } }), false);
  const one = matchTypedTemplate(rows, [fixed], 'CR');
  assert.deepEqual([one.template, one.headerRow, one.candidates.map((c) => c.name)], [null, -1, ['Streptokinase']]);
  const two = matchTypedTemplate(rows, [fixed, inst], 'CR');
  assert.equal(two.template.name, 'INSTRUMENT'); // the key-only template fits any file: it does not block the other
  assert.equal(two.candidates.length, 2);
  assert.equal(autoCandidate([{ ...fixed, type: 'CR' }]), null);
  assert.equal(autoCandidate([{ ...fixed, type: 'CR' }, { name: 'S', type: 'SETUP', spec: { type: 'SETUP', key, right: 'R', amount: { col: 'ยอด' } } }]).name, 'S');
  assert.equal(autoCandidate([]), null);
});

test('combineOpdSetup: same key inside one file folds (gross summed); across files the later file wins', () => {
  const a = { name: 'a', lastModified: 1, rows: [S('990001', '0830', 'UC', 300, 'v1'), S('990001', '0830', 'ข้าราชการ', 999), S('990001', '0830', 'UC', 200, 'v2')] };
  const one = combineOpdSetup({ setupFiles: [a], crFiles: [] }, mapping);
  assert.equal(one.rows.length, 1);
  assert.equal(one.rows[0].gross, 500); assert.equal(one.rows[0].vn, 'v1');
  assert.equal(one.stats.dupWithin, 1); assert.equal(one.stats.dupAcross, 0);
  assert.deepEqual(one.skippedRights, [{ right: 'ข้าราชการ', n: 1 }]);
  const b = { name: 'b', lastModified: 2, rows: [S('990001', '0830', 'UC', 40), S('990001', '0830', 'UC', 60)] };
  const two = combineOpdSetup({ setupFiles: [a, b], crFiles: [] }, mapping);
  assert.equal(two.rows.length, 1); assert.equal(two.rows[0].gross, 100);
  assert.equal(two.stats.dupWithin, 1); assert.equal(two.stats.dupAcross, 1);
  assert.deepEqual(two.winners, [{ name: 'b', n: 1 }]);
});

test('combineOpdSetup: a newer file re-exporting a visit under an unmapped right removes it', () => {
  const old = { name: 'old', lastModified: 1, rows: [S('990001', '0830', 'UC', 300)] };
  const neu = { name: 'new', lastModified: 2, rows: [S('990001', '0830', 'ข้าราชการ', 300)] };
  const r = combineOpdSetup({ setupFiles: [old, neu], crFiles: [] }, mapping);
  assert.equal(r.rows.length, 0);
  assert.deepEqual(r.skippedRights, [{ right: 'ข้าราชการ', n: 1 }]);
  assert.deepEqual(r.winners, [{ name: 'new', n: 1 }]);
  assert.equal(r.stats.dupAcross, 1);
});

test('applyOpdRepTemplate', () => {
  const rows = [['HN', 'วันที่', 'เวลา', 'จ่าย', 'CR'], ['990001', '05/11/2569', '08:30', 800, 100], ['990002', '05/11/2569', '', '1,000', ''], ['รวม', '', '', 1800, 100], ['990003', '05/11/2569', '09:00', 'abc', 0]];
  const noTime = { type: 'REP', key: { hn: 'HN', date: 'วันที่' }, ref: { fixed: true }, comp: ['จ่าย'], cr: ['CR'] };
  const r = applyOpdRepTemplate(rows, 0, noTime, { fixedRef: 'REP-1' });
  assert.deepEqual(r.rows[0], { hn: '990001', date: '2026-11-05', ref: 'REP-1', comp: 800, cr: 100 });
  assert.ok(!('key' in r.rows[0]));
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.errors, ['ยอดในคอลัมน์ "จ่าย" อ่านไม่ได้ แถวที่ 5']);
  const withTime = applyOpdRepTemplate(rows, 0, { ...noTime, key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { fileName: true }, cr: [] }, { fileName: 'rep_68.xlsx' });
  assert.deepEqual(withTime.rows[0], { key: '990001|2026-11-05|0830', ref: 'rep_68', comp: 800, cr: null });
  assert.ok(!('hn' in withTime.rows[0]));
  assert.deepEqual(withTime.rows[1], { hn: '990002', date: '2026-11-05', ref: 'rep_68', comp: 1000, cr: null });
});

test('applyOpdRepTemplate rowNos: the 1-based sheet row of each output row, never inside a row', () => {
  const rows = [
    ['REP สังเคราะห์'], [],
    ['HN', 'วันที่', 'เวลา', 'จ่าย'], // header on sheet row 3
    ['990001', '05/11/2569', '08:30', 800], // row 4
    [], // row 5: blank
    ['รวม', '', '', 800], // row 6: total line without an HN (skipped)
    ['990002', '05/11/2569', '', 'abc'], // row 7: amount error
    ['990003', '06/11/2569', '', 50], // row 8
    ['990004', '06/11/2569', '25:00', 10], // row 9: time error
    ['990005', '07/11/2569', '10:15', 20], // row 10
  ];
  const r = applyOpdRepTemplate(rows, 2, { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { fixed: true }, comp: ['จ่าย'], cr: [] }, { fixedRef: 'R1' });
  assert.equal(r.rows.length, 3);
  assert.deepEqual(r.rowNos, [4, 8, 10]);
  assert.equal(r.skipped, 1);
  assert.equal(r.errors.length, 2);
  for (const x of r.rows) assert.ok(!('rowNo' in x) && !('rowNos' in x)); // the rows sent to the backend stay as they were
});

test('applyMigrateTemplate', () => {
  const rows = [
    ['HN', 'VN', 'ชื่อ', 'วันที่', 'เวลา', 'สิทธิ', 'ตั้งหนี้', 'ปรับ', 'REP', 'ชดเชย', 'รับ', 'ใบเสร็จ', 'หนี้', 'สุทธิ', 'รับเงิน', 'ค้าง'],
    ['990001', '', 'ก', '05/11/2569', '08:30', 'UC', 1000, -100, 'R1', 800, '10/12/2569', 'RC1', 900, 900, 800, 100],
    ['990001', '', 'ก', '05/11/2569', '08:30', 'UC', 50, 0, 'รอ REP', 40, '', '', 50, 50, 0, 50],
    ['990001', '', 'ก', '05/11/2569', '08:30', 'CR', 10, 0, '', 0, '', '', 10, 10, 0, 10],
    ['990001', '', 'ก', '05/11/2569', '08:30', 'CR', 5, 0, '', 0, '', '', 5, 5, 0, 5],
    ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
  ];
  const spec = { type: 'MIGRATE', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, vn: 'VN', name: 'ชื่อ', right: 'สิทธิ', setup: 'ตั้งหนี้', adj: 'ปรับ', ref: 'REP', comp: 'ชดเชย', received: 'รับ', receipt: 'ใบเสร็จ', due: 'หนี้', net: 'สุทธิ', paidAmt: 'รับเงิน', outstanding: 'ค้าง' };
  const r = applyMigrateTemplate(rows, 0, spec, { crRight: 'CR' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.rows.map((x) => [x.key, x.kind]), [['990001|2026-11-05|0830', 'MAIN'], ['990001|2026-11-05|0830:2', 'MAIN'], ['990001|2026-11-05|0830:CR', 'CR'], ['990001|2026-11-05|0830:3', 'CR']]);
  assert.equal(r.renamed, 2);
  assert.deepEqual(r.rows[0], { key: '990001|2026-11-05|0830', vn: '', hn: '990001', name: 'ก', service_date: '2026-11-05', right_name: 'UC', origin_right: 'UC', kind: 'MAIN', setup_amount: 1000, gross_amount: '', adj_amount: -100, comp: 800, refs: 'R1', received_date: '2026-12-10', receipt_no: 'RC1' });
  assert.equal(r.rows[1].refs, ''); assert.equal(r.rows[1].comp, 0);
  // FR4: the comp column is compared too when the template maps it (the sheet's whole column, as IPD reads it)
  assert.deepEqual(r.sheetTotals.UC, { n: 2, due: 950, comp: 840, net: 950, received: 800, outstanding: 150 });
  assert.deepEqual(r.sheetTotals.CR, { n: 2, due: 15, comp: 0, net: 15, received: 0, outstanding: 15 });
  const lean = applyMigrateTemplate(rows, 0, { type: 'MIGRATE', key: spec.key, right: 'สิทธิ', setup: 'ตั้งหนี้', due: 'หนี้' }, { crRight: '' });
  assert.deepEqual(lean.sheetTotals.UC, { n: 2, due: 950 });
  assert.deepEqual([r.skipped, r.dropped, r.checkGaps], [0, { n: 0, setup: 0, rows: [] }, { n: 0, rows: [] }]);
});

// C1: nothing the sheet holds goes missing quietly. Every row with a cell in the template's columns counts in the sheet
// totals; a row the import cannot take is listed as dropped (count, readable setup, sheet rows); a compare-only cell
// that cannot be read leaves its row imported and counts a check gap; comp of a row without a REP period is 0.
test('applyMigrateTemplate: rows left out still count in the sheet totals and are listed as dropped', () => {
  const rows = [
    ['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ตั้งหนี้', 'REP', 'ชดเชย', 'หนี้', 'สุทธิ', 'รับเงิน', 'ค้าง', 'หมายเหตุ'],
    ['990001', '05/11/2569', '08:30', 'UC', 1000, 'R1', 800, 1000, 800, 0, 800], // row 2: imported
    ['', '05/11/2569', '09:00', 'UC', 200, '', '', 200, 200, 0, 200], // row 3: no HN, has amounts -> dropped
    ['990002', '05/11/2569', '', 'UC', 300, '', '', 300, 300, 0, 300], // row 4: no time -> dropped
    ['990003', '06/11/2569', '10:00', 'UC', 100, 'รอ REP', 'ไม่มี', 'n/a', 100, 0, 100], // row 5: comp text with no REP, due unreadable -> imported, gap
    ['990004', '06/11/2569', '11:00', 'UC', 'abc', '', '-', 0, 0, 0, 0], // row 6: setup unreadable -> dropped
    ['990005', '06/11/2569', '12:00', 'UC', 50, '', '-', 50, 50, 0, 50], // row 7: comp '-' with no REP -> imported
    ['990006', '06/11/2569', '13:00', 'UC', 70, 'R2', 'zz', 70, 70, 0, 70], // row 8: comp text WITH a REP period -> dropped
    [null, null, null, null, null, null, null, null, null, null, null], // row 9: blank
    ['', '', '', '', '', '', '', '', '', '', '', 'นอกแม่แบบ'], // row 10: text outside the template's columns only
  ];
  const spec = { type: 'MIGRATE', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', setup: 'ตั้งหนี้', ref: 'REP', comp: 'ชดเชย', due: 'หนี้', net: 'สุทธิ', paidAmt: 'รับเงิน', outstanding: 'ค้าง' };
  const r = applyMigrateTemplate(rows, 0, spec, { crRight: '' });
  assert.deepEqual(r.rows.map((x) => [x.hn, x.comp, x.refs]), [['990001', 800, 'R1'], ['990003', 0, ''], ['990005', 0, '']]);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.dropped, { n: 4, setup: 570, rows: [3, 4, 6, 8] });
  assert.deepEqual(r.checkGaps, { n: 1, rows: [5] });
  assert.deepEqual(r.errors, ['เวลาอ่านไม่ได้ แถวที่ 4', 'ยอดในคอลัมน์ "ตั้งหนี้" อ่านไม่ได้ แถวที่ 6', 'ยอดในคอลัมน์ "ชดเชย" อ่านไม่ได้ แถวที่ 8']);
  // the sheet side: all 7 data rows, with whatever amounts can be read (row 5 due and comp unreadable, row 8 comp unreadable)
  assert.deepEqual(r.sheetTotals, { UC: { n: 7, due: 1620, comp: 800, net: 1520, received: 0, outstanding: 1520 } });
  for (const e of r.errors) for (const h of ['990002', '990004', '990006']) assert.ok(!e.includes(h), e);
});

test('applyMigrateTemplate: dropped lists the first 20 sheet rows and counts the rest', () => {
  const rows = [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ตั้งหนี้'], ...Array.from({ length: 25 }, () => ['', '05/11/2569', '08:30', 'UC', 10])];
  const r = applyMigrateTemplate(rows, 0, { type: 'MIGRATE', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', setup: 'ตั้งหนี้' }, { crRight: '' });
  assert.equal(r.rows.length, 0);
  assert.deepEqual(r.dropped, { n: 25, setup: 250, rows: Array.from({ length: 20 }, (_, i) => i + 2) });
  assert.deepEqual(r.sheetTotals, { UC: { n: 25 } });
});

test('parseMapping rule', () => {
  const m = model({ MAPPING: [['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ IPD', 'รายรับ IPD', 'ลูกหนี้ OPD', 'รายรับ OPD'], ['UC', 'G', 'i1', 'i2', 'o1', 'o2']] });
  assert.deepEqual(parseMapping(m).rows[0], { right_name: 'UC', group: 'G', ar_account: 'i1', rev_account: 'i2' });
  assert.deepEqual(parseMapping(m, { rule: 'OPD' }).rows[0], { right_name: 'UC', group: 'G', ar_account: 'o1', rev_account: 'o2' });
  assert.ok(parseMapping(model({ MAPPING: [['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ IPD', 'รายรับ IPD']] }), { rule: 'OPD' }).error);
});

test('I5 parseMapping OPD: the first heading may be "ชื่อสิทธิ" (the OPD workbook) or "ชื่อสิทธิ HOSxP"; IPD keeps its heading', () => {
  const opd = model({ MAPPING: [['ชื่อสิทธิ', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ OPD', 'รายรับ OPD'], ['UC ใน จังหวัด', 'UC', 'o1', 'o2'], ['', 'x', 'y', 'z']] });
  const r = parseMapping(opd, { rule: 'OPD' });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.rows, [{ right_name: 'UC ใน จังหวัด', group: 'UC', ar_account: 'o1', rev_account: 'o2' }]);
  const both = model({ MAPPING: [['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิ', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ OPD', 'รายรับ OPD'], ['UC', 'อื่น', 'G', 'o1', 'o2']] });
  assert.equal(parseMapping(both, { rule: 'OPD' }).rows[0].right_name, 'UC'); // the HOSxP heading first when both are there
  assert.ok(parseMapping(model({ MAPPING: [['ชื่อสิทธิ', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ IPD', 'รายรับ IPD'], ['UC', 'G', 'i1', 'i2']] })).error);
});

test('FR5 an Excel error cell (#N/A) in an amount column is a row error, not 42 baht', () => {
  const cols = 'ABCDE';
  const XLSX = { utils: { decode_range: () => ({ s: { r: 0, c: 0 }, e: { r: 2, c: 4 } }), encode_cell: ({ r, c }) => cols[c] + (r + 1) } };
  const head = { A1: 'HN', B1: 'วันที่', C1: 'เวลา', D1: 'สิทธิ', E1: 'ยอด' };
  const ws = { '!ref': 'A1:E3', ...Object.fromEntries(Object.entries(head).map(([k, v]) => [k, { t: 's', v }])),
    A2: { t: 's', v: '990001' }, B2: { t: 's', v: '05/11/2569' }, C2: { t: 's', v: '08:30' }, D2: { t: 's', v: 'UC' }, E2: { t: 'e', v: 42, w: '#N/A' },
    A3: { t: 's', v: '990002' }, B3: { t: 's', v: '05/11/2569' }, C3: { t: 's', v: '09:00' }, D3: { t: 's', v: 'UC' }, E3: { t: 'n', v: 300 } };
  const rows = workbookToModel(XLSX, { SheetNames: ['S'], Sheets: { S: ws } }).sheets.S.rows;
  const r = applySetupTemplate(rows, 0, { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ยอด' } });
  assert.deepEqual(r.rows.map((x) => [x.hn, x.gross]), [['990002', 300]]);
  assert.deepEqual(r.errors, ['ยอดในคอลัมน์ "ยอด" อ่านไม่ได้ แถวที่ 2']);
});

test('error messages never carry an HN, VN or name', () => {
  const hr = 2;
  const all = [
    ...applySetupTemplate(setupRows, hr, setupSpec).errors,
    ...applyOpdRepTemplate([['HN', 'วันที่', 'เวลา', 'จ่าย'], ['990001', 'x', '', 5], ['990002', '05/11/2569', '99:99', 5], ['990003', '05/11/2569', '', 'z']], 0, { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { fixed: true }, comp: ['จ่าย'], cr: [] }, { fixedRef: '' }).errors,
    ...applyCrTemplate([['HN', 'วันที่', 'ยอด'], ['990001', 'bad', 1], ['990002', '05/11/2569', 'q']], 0, { type: 'CR', key: { hn: 'HN', date: 'วันที่' }, amount: { col: 'ยอด', factor: 1 } }).errors,
    ...applyMigrateTemplate([['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ตั้ง'], ['990001', '05/11/2569', 'zz', 'UC', 1], ['990002', '05/11/2569', '08:30', 'UC', 'q']], 0, { type: 'MIGRATE', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', setup: 'ตั้ง' }, { crRight: '' }).errors,
  ];
  assert.ok(all.length >= 6, String(all.length));
  for (const e of all) { assert.match(e, /แถวที่ \d+/); for (const h of [...HNS, 'ผู้ป่วย']) assert.ok(!e.includes(h), e); }
});
