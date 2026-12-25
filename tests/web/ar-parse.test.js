import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toYmd, toNum, toAmount, normText, findHeaderRow, round2 } from '../../web/js/ar/util.js';
import { detectSetupKind, parseSetupFile, combineSetup } from '../../web/js/ar/setup-parse.js';
import { findRepHeader, pickRepSheet, columnIndex, matchTemplate, applyTemplate } from '../../web/js/ar/rep-map.js';
import { parseMapping, parseRegister } from '../../web/js/ar/migrate-parse.js';

const model = (sheets) => ({ sheetNames: Object.keys(sheets), sheets: Object.fromEntries(Object.entries(sheets).map(([k, v]) => [k, Array.isArray(v) ? { rows: v, merges: [] } : v])) });

test('util: toYmd, toNum, normText, findHeaderRow', () => {
  assert.equal(toYmd(45962), '2025-11-01');
  assert.equal(toYmd('15/11/2569'), '2026-11-15');
  assert.equal(toYmd('15/11/2026'), '2026-11-15');
  assert.equal(toYmd('2026-11-15'), '2026-11-15');
  assert.equal(toYmd('x'), '');
  assert.equal(toYmd(''), '');
  assert.equal(toYmd('31/02/2026'), '');
  assert.equal(toNum('1,234.50'), 1234.5);
  assert.equal(toNum(' ฿ 10 '), 10);
  assert.equal(toNum(''), null);
  assert.equal(toNum('abc'), null);
  assert.equal(toNum(7), 7);
  assert.equal(normText('  a   b '), 'a b');
  assert.equal(normText(9900001), '9900001');
  assert.equal(findHeaderRow([['t'], ['ที่', ' AN ', 'x']], ['AN', 'ที่']), 1);
  assert.equal(findHeaderRow([['t']], ['AN']), -1);
});

const MAIN_HEAD = ['ที่', 'AN', 'HN', 'ชื่อผู้ป่วย', 'วันรับรักษา', 'วันจำหน่าย', 'ชื่อสิทธิ', 'ค่าใช้จ่าย', 'ส่วนลด', 'ชำระแล้ว', 'ภาระหนี้'];

test('detectSetupKind', () => {
  assert.equal(detectSetupKind(MAIN_HEAD), 'MAIN');
  assert.equal(detectSetupKind(['AN', 'ชื่อสิทธิ', 'ภาระหนี้', 'Instrument']), 'INST');
  assert.equal(detectSetupKind(['AN', 'ชื่อสิทธิ', '50 กม.แรก', 'เกิน 50 กม.']), 'REFER');
  assert.equal(detectSetupKind(['HN', 'ชื่อ']), null);
});

test('parseSetupFile MAIN: title row, total row, empty burden computed, text numbers', () => {
  const m = model({ S: [
    ['รายงานตั้งหนี้'],
    MAIN_HEAD,
    ['รวม', '', '', '', '', '', '', 99999, 0, 0, 99999],
    [1, '9900001', '9900101', 'ผู้ป่วย ก', 45962, '15/11/2569', 'UCS  IP', '12,000.00', '', '', '11,000'],
    [2, 9900002, '9900102', 'ผู้ป่วย ข', '2026-11-02', '03/11/2026', 'SSS', 5000, 500, 1000, ''],
    ['', '', '', '', '', '', '', '', '', '', ''],
    [3, '', '9900103', 'x', '', '', 'SSS', 1, 0, 0, 1],
  ] });
  const r = parseSetupFile(m);
  assert.equal(r.kind, 'MAIN');
  assert.equal(r.skipped, 2);
  assert.deepEqual(r.rows, [
    { an: '9900001', hn: '9900101', name: 'ผู้ป่วย ก', admit_date: '2025-11-01', disch_date: '2026-11-15', right_name: 'UCS IP', gross: 11000 },
    { an: '9900002', hn: '9900102', name: 'ผู้ป่วย ข', admit_date: '2026-11-02', disch_date: '2026-11-03', right_name: 'SSS', gross: 3500 },
  ]);
});

test('parseSetupFile INST and REFER (first pair of repeated headers)', () => {
  const inst = parseSetupFile(model({ S: [['t'], ['ที่', 'AN', 'ชื่อสิทธิ', 'ภาระหนี้', 'Instrument'], [1, '9900001', 'x', 1, 3000], [2, '9900001', 'x', 1, '1,500']] }));
  assert.equal(inst.kind, 'INST');
  assert.deepEqual(inst.rows, [{ an: '9900001', amount: 3000 }, { an: '9900001', amount: 1500 }]);
  const ref = parseSetupFile(model({ S: [['', 'HOSxP', '', 'EClaim'], ['ที่', 'AN', 'ชื่อสิทธิ', '50 กม.แรก', 'เกิน 50 กม.', '50 กม.แรก', 'เกิน 50 กม.'], [1, '9900001', 'x', 500, 280, 1, 2]] }));
  assert.equal(ref.kind, 'REFER');
  assert.deepEqual(ref.rows, [{ an: '9900001', amount: 780 }]);
});

// Some REFER exports (the Oct and Dec 2569 ones among them) put HOSxP / EClaim2008 as merged group labels on the AN row
// and the "50 กม.แรก" / "เกิน 50 กม." pairs on the row below it; the data starts after that row.
test('parseSetupFile REFER with a two-row header (pairs on the row under the AN row)', () => {
  const ref = parseSetupFile(model({ S: [
    ['รายงานตรวจสอบบันทึกการใช้รถ REFER'],
    ['ที่', 'HN', 'AN', 'ชื่อผู้ป่วย', 'ชื่อสิทธิ', 'ค่าใช้จ่าย', 'HOSxP', null, 'EClaim2008', null, 'Staff'],
    [null, null, null, null, null, null, '50 กม.แรก', 'เกิน 50 กม.', '50 กม.แรก', 'เกิน 50 กม.', null],
    [1, '990001', '9900001', 'ผู้ป่วยทดสอบ', 'UC', 1200, 500, 280, 1, 2, 'x'],
    [2, '990002', '9900002', 'ผู้ป่วยทดสอบ', 'UC', 900, 500, null, null, null, 'x'],
  ] }));
  assert.equal(ref.kind, 'REFER');
  assert.deepEqual(ref.rows, [{ an: '9900001', amount: 780 }, { an: '9900002', amount: 500 }]);
  assert.deepEqual(ref.errors, []);
  assert.equal(ref.skipped, 0, 'the label row is not a data row');
  // the row under an ordinary one-row header is data, never labels
  const one = parseSetupFile(model({ S: [['ที่', 'AN', 'ชื่อสิทธิ', '50 กม.แรก', 'เกิน 50 กม.'], [1, '9900001', 'x', 500, 280]] }));
  assert.deepEqual(one.rows, [{ an: '9900001', amount: 780 }]);
});

test('parseSetupFile: file without AN is an error', () => {
  const r = parseSetupFile(model({ S: [['a', 'b'], [1, 2]] }));
  assert.equal(r.error, 'ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก');
  assert.equal(parseSetupFile(model({ S: [['ที่', 'AN', 'HN'], [1, '99', 'x']] })).error, 'ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก');
});

test('combineSetup: cr from INST + REFER, cr over gross, dup across files, no main', () => {
  const main = (rows) => ({ kind: 'MAIN', rows, skipped: 0 });
  const mk = (an, gross, extra = {}) => ({ an, hn: '99', name: 'n', admit_date: '', disch_date: '', right_name: 'R', gross, ...extra });
  const f1 = main([mk('9900001', 12000), mk('9900002', 700), mk('9900003', 0), mk('9900004', -5)]);
  const f2 = main([mk('9900001', 13000)]);
  const inst = { kind: 'INST', rows: [{ an: '9900001', amount: 3000 }, { an: '9900001', amount: 1500 }, { an: '9900009', amount: 1 }], skipped: 0 };
  const refer = { kind: 'REFER', rows: [{ an: '9900001', amount: 780 }, { an: '9900002', amount: 780 }], skipped: 0 };
  const out = combineSetup([f1, f2, inst, refer]);
  const by = Object.fromEntries(out.rows.map((r) => [r.an, r]));
  assert.equal(out.rows.length, 4);
  assert.equal(by['9900001'].gross, 13000);
  assert.equal(by['9900001'].cr, 5280);
  assert.equal(by['9900002'].cr, 0);
  assert.deepEqual(out.stats, { zero: 1, negative: 1, crOverGross: 1, crNoMain: 1, dupAcross: 1, dupFiles: 0, dupAcrossCr: 0 });
});

test('findRepHeader: two header rows with a merge; pickRepSheet; columnIndex', () => {
  const rows = [
    ['รายงาน'],
    ['ที่', ' an ', 'พึงรับ', ''],
    ['', '', 'IP', 'ทั้งหมด'],
    [1, '9900001', 100, 250],
    [2, '9900002', 0, 10],
  ];
  const sheet = { rows, merges: [{ s: { r: 1, c: 2 }, e: { r: 1, c: 3 } }, { s: { r: 1, c: 0 }, e: { r: 2, c: 0 } }, { s: { r: 1, c: 1 }, e: { r: 2, c: 1 } }] };
  const m = model({ Other: [['x']], S: sheet });
  const h = findRepHeader(sheet);
  assert.deepEqual(h.headers, ['ที่', 'an', 'พึงรับ / IP', 'พึงรับ / ทั้งหมด']);
  assert.equal(h.dataStart, 3);
  assert.equal(h.anIndex, 1);
  assert.equal(pickRepSheet(m).name, 'S');
  assert.equal(pickRepSheet(model({ A: [['x']] })), null);
  assert.equal(columnIndex(h.headers, 'ที่'), 0);
  assert.equal(columnIndex(h.headers, 'IP'), 2);
  assert.equal(columnIndex(h.headers, 'พึงรับ / ทั้งหมด'), 3);
  assert.equal(columnIndex(h.headers, 'nope'), -1);
});

test('matchTemplate: two templates on the same columns (จ่ายตรง IP / ประกันสังคม IP) give no automatic choice (I4)', () => {
  const headers = ['REP', 'AN', 'พึงรับทั้งหมด'];
  const spec = { an: 'AN', ref: { col: 'REP' }, comp: ['พึงรับทั้งหมด'], cr: [] };
  const ofc = { name: 'จ่ายตรง IP', payer: 'จ่ายตรง', spec };
  const sss = { name: 'ประกันสังคม IP', payer: 'ประกันสังคม', spec };
  const other = { name: 'อปท. IP', payer: 'อปท.', spec: { ...spec, comp: ['ชดเชยสุทธิ'] } };
  assert.deepEqual(matchTemplate(headers, [ofc, other, sss]), { template: null, candidates: [ofc, sss] });
  assert.deepEqual(matchTemplate(headers, [other, sss]), { template: sss, candidates: [sss] });
  assert.deepEqual(matchTemplate(headers, []), { template: null, candidates: [] });
  assert.deepEqual(matchTemplate(headers, null), { template: null, candidates: [] });
});

test('matchTemplate + applyTemplate (ref from file name, from column, fixed)', () => {
  const rows = [['ที่', 'AN', 'IP', 'CRcol'], [1, '9900001', '1,000', 200], [2, 9900002, 50, ''], ['รวม', '', 1050, 200], [3, '9900001', 5, 5]];
  const sheet = { rows, merges: [] };
  const block = findRepHeader(sheet);
  const t1 = { name: 'a', spec: { an: 'AN', ref: { fileName: true }, comp: ['ไม่มี'], cr: [] } };
  const t2 = { name: 'b', spec: { an: 'AN', ref: { fileName: true }, comp: ['IP'], cr: ['CRcol'] } };
  assert.deepEqual(matchTemplate(block.headers, [t1, t2]), { template: t2, candidates: [t2] });
  assert.deepEqual(matchTemplate(block.headers, [t1]), { template: null, candidates: [] });
  const r = applyTemplate(sheet, block, t2.spec, { fileName: 'REP_123.xls' });
  assert.deepEqual(r.rows, [
    { an: '9900001', ref: 'REP_123', comp: 1000, cr: 200 },
    { an: '9900002', ref: 'REP_123', comp: 50, cr: 0 },
    { an: '9900001', ref: 'REP_123', comp: 5, cr: 5 },
  ]);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.errors, []);
  const fx = applyTemplate(sheet, block, { an: 'AN', ref: { fixed: true }, comp: ['IP'], cr: [] }, { fixedRef: 'ST1' });
  assert.equal(fx.rows[0].ref, 'ST1');
  assert.equal(fx.rows[0].cr, null);
  const bad = applyTemplate(sheet, block, { an: 'AN', ref: { fixed: true }, comp: ['IP'], cr: [] }, {});
  assert.equal(bad.errors[0], 'ไม่มีงวด แถวที่ 2');
  const byCol = applyTemplate({ rows: [['AN', 'ง', 'IP'], ['9900001', 'R9', 5]], merges: [] }, { headers: ['AN', 'ง', 'IP'], dataStart: 1, anIndex: 0 }, { an: 'AN', ref: { col: 'ง' }, comp: ['IP'], cr: [] }, {});
  assert.equal(byCol.rows[0].ref, 'R9');
});

test('parseMapping', () => {
  const m = model({ MAPPING: [['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ IPD', 'รายรับ IPD'], ['UCS  IP', 'UC-IP', 1101, '4101'], ['', '', '', '']] });
  assert.deepEqual(parseMapping(m).rows, [{ right_name: 'UCS IP', group: 'UC-IP', ar_account: '1101', rev_account: '4101' }]);
  assert.equal(parseMapping(m).duplicates, 0);
  assert.ok(parseMapping(model({ X: [['a']] })).error);
});

const HEAD = ['AN', 'HN', 'ชื่อ', 'รับรักษา', 'จำหน่าย', 'สิทธิ', 'ภาระหนี้', 'ปรับปรุง', 'ภาระหนี้ รอชำระ', 'งวด', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y'];
function reg(F, G, H, I, J, K, N, R, T, Y, key, extra = {}) {
  const r = new Array(25).fill('');
  Object.assign(r, { 0: key, 1: '9900101', 2: 'ผู้ป่วย', 3: 45962, 4: '15/11/2026', 5: F, 6: G, 7: H, 8: I, 9: J, 10: K, 13: N, 15: extra.P ?? '', 16: extra.Q ?? '', 17: R, 19: T, 24: Y });
  return r;
}
const PRB = '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)';

test('parseRegister: key forms, collisions, folding PRB (R7), origin, totals', () => {
  const rows = [
    ['title'],
    HEAD,
    reg('UCS IP', 10000, -500, 9500, 'REP_1', 9000, 9000, 9000, 0, 'UC-IP', '9900001', { P: 45962, Q: 'RC1' }),
    reg('กองทุนย่อยCENTRAL REIMBURSE', 2000, 0, 2000, ' รอ REP ', 800, 800, 0, 800, 'CR', '9900001  15/11/2026'),
    reg(PRB, 3000, 0, 3000, '', 0, 0, 0, 0, 'PRB', '9900001-1'),
    reg('อื่นๆ', 700, 0, 700, '', 0, 0, 0, 0, 'X', '9900001-2'),
    reg('อื่นๆ', 100, 0, 100, '', 0, 0, 0, 0, 'X', '9900001-2'),
    reg('กองทุนย่อยCENTRAL REIMBURSE', 50, 0, 50, '', 0, 0, 0, 0, 'CR', '9900001  16/11/2026'),
    reg('UCS IP', 400, 0, 400, 'REP_2', 100, 100, 0, 100, 'UC-IP', '9900002'),
    ['', '', '', '', '', '', '', '', '', '', ''],
  ];
  const r = parseRegister(model({ ' ทะเบียนคุมลูกหนี้ ': rows }), { crRight: 'กองทุนย่อยCENTRAL REIMBURSE', prbRight: PRB });
  assert.equal(r.error, undefined);
  const k = Object.fromEntries(r.rows.map((x) => [x.key, x]));
  assert.deepEqual(r.rows.map((x) => x.key), ['9900001', '9900001:CR', '9900001:PRB', '9900001:2', '9900001:1', '9900001:3', '9900002']);
  assert.equal(r.renamed, 2);
  assert.equal(k['9900001:CR'].kind, 'CR');
  assert.equal(k['9900001:3'].kind, 'CR');
  assert.equal(k['9900001:PRB'].kind, 'PRB');
  assert.equal(k['9900001:2'].kind, 'EXTRA');
  assert.equal(k['9900001:1'].kind, 'EXTRA');
  // R7: AN with MAIN G=10000 H=-500, CR G=2000 (+50), PRB G=3000
  const main = k['9900001'];
  assert.equal(main.setup_amount, 13000);
  assert.equal(main.adj_amount, -3500);
  assert.equal(main.gross_amount, 15050);
  assert.equal(main.setup_amount + main.adj_amount, 9500);
  assert.equal(k['9900001:PRB'].setup_amount, 3000);
  assert.equal(k['9900001:PRB'].gross_amount, '');
  assert.equal(k['9900001:CR'].setup_amount, 2000);
  assert.equal(k['9900001:2'].gross_amount, '');
  // origin, refs, comp, dates
  assert.equal(k['9900001:CR'].origin_right, 'UCS IP');
  assert.equal(k['9900001:CR'].right_name, 'กองทุนย่อยCENTRAL REIMBURSE');
  assert.equal(k['9900001:CR'].refs, '');
  assert.equal(k['9900001:CR'].comp, 0);
  assert.equal(main.refs, 'REP_1');
  assert.equal(main.comp, 9000);
  assert.equal(main.received_date, '2025-11-01');
  assert.equal(main.receipt_no, 'RC1');
  assert.equal(main.admit_date, '2025-11-01');
  assert.equal(main.disch_date, '2026-11-15');
  assert.equal(k['9900002'].gross_amount, 400);
  assert.deepEqual(Object.keys(main).sort(), ['admit_date', 'adj_amount', 'an', 'comp', 'disch_date', 'gross_amount', 'hn', 'key', 'kind', 'name', 'origin_right', 'receipt_no', 'received_date', 'refs', 'right_name', 'setup_amount'].sort());
  // sheet totals come from the sheet columns as read
  assert.deepEqual(r.sheetTotals['UC-IP'], { n: 2, due: 9900, comp: 9100, net: 9100, received: 9000, outstanding: 100 });
  assert.equal(r.sheetTotals.CR.n, 2);
  assert.equal(r.sheetTotals.CR.due, 2050);
});

test('parseRegister: wrong sheet or header is a Thai error', () => {
  assert.ok(parseRegister(model({ X: [['a']] }), {}).error);
  assert.ok(parseRegister(model({ 'ทะเบียนคุมลูกหนี้': [['a', 'b']] }), {}).error);
});

test('parseRegister: CR-split key AN  dd/mm/yyyy-n follows F (R10)', () => {
  const CRR = 'กองทุนย่อยCENTRAL REIMBURSE';
  const rows = [
    ['title'], HEAD,
    reg('UCS IP', 10000, 0, 10000, '', 0, 0, 0, 0, 'UC-IP', '9900077'),
    reg(CRR, 2000, 0, 2000, '', 0, 0, 0, 0, 'CR', '9900077  15/11/2569'),
    reg(CRR, -500, 0, -500, '', 0, 0, 0, 0, 'CR', '9900077  15/11/2569-1'),
    reg('อื่นๆ', 300, 0, 300, '', 0, 0, 0, 0, 'X', '9900077-1'),
    reg(PRB, 40, 0, 40, '', 0, 0, 0, 0, 'PRB', '9900077  16/11/2569-2'),
  ];
  const r = parseRegister(model({ 'ทะเบียนคุมลูกหนี้': rows }), { crRight: CRR, prbRight: PRB });
  const by = (f) => r.rows.find(f);
  const split = by((x) => x.key === '9900077:1');
  assert.equal(split.kind, 'CR');
  assert.equal(split.an, '9900077');
  assert.equal(split.setup_amount, -500);
  assert.equal(split.origin_right, 'UCS IP');
  const extra = by((x) => x.kind === 'EXTRA');
  assert.equal(extra.key, '9900077:2');
  const prbRow = by((x) => x.kind === 'PRB');
  assert.equal(prbRow.key, '9900077:PRB');
  assert.equal(prbRow.an, '9900077');
  const main = by((x) => x.kind === 'MAIN');
  assert.equal(main.gross_amount, 10000 + 2000 - 500 + 40);
  assert.equal(main.setup_amount, 10040);
  assert.equal(main.adj_amount, -40);
  assert.equal(r.renamed, 2);
  for (const x of r.rows) assert.match(x.an, /^[0-9A-Za-z-]{1,20}$/);
});

test('toYmd: serials with a Buddhist-era year (R11)', () => {
  assert.equal(toYmd(244390), '2026-02-10');
  assert.equal(toYmd('244390'), '2026-02-10');
  assert.equal(toYmd(45650.4104), '2024-12-24');
  assert.equal(toYmd(244043), '2025-02-28');
  assert.equal(toYmd(300000), '');
  assert.equal(toYmd(45962), '2025-11-01');
});

test('toYmd: 8-digit yyyymmdd (the HOSxP OPD service export), B.E. or C.E., text or whole number', () => {
  assert.equal(toYmd('25691221'), '2026-12-21');
  assert.equal(toYmd(' 25691221 '), '2026-12-21');
  assert.equal(toYmd('20261221'), '2026-12-21');
  assert.equal(toYmd(25691221), '2026-12-21');
  assert.equal(toYmd('25670229'), '2024-02-29');
  assert.equal(toYmd('25690229'), '');
  assert.equal(toYmd('25691321'), '');
  assert.equal(toYmd('21122569'), '');
  assert.equal(toYmd(25691221.5), '');
  assert.equal(toYmd('2569122'), '');
});

test('parseRegister: admit and discharge dates stored as B.E. serials', () => {
  const r0 = reg('UCS IP', 100, 0, 100, '', 0, 0, 0, 0, 'UC-IP', '9900088');
  r0[3] = 244258; r0[4] = 244390;
  const r = parseRegister(model({ 'ทะเบียนคุมลูกหนี้': [['t'], HEAD, r0] }), {});
  assert.equal(r.rows[0].admit_date, '2025-10-01');
  assert.equal(r.rows[0].disch_date, '2026-02-10');
});

const MAP_HEAD = ['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ IPD', 'รายรับ IPD'];
test('parseMapping R13: first row of a right name wins; duplicates and conflicts are counted', () => {
  const a = parseMapping(model({ MAPPING: [MAP_HEAD, ['สิทธิ ก', 'ก', '1101', '4101'], ['สิทธิ ก', 'ก', '1101', '4101']] }));
  assert.equal(a.rows.length, 1);
  assert.equal(a.duplicates, 1);
  assert.equal(a.conflicts, 0);
  const b = parseMapping(model({ MAPPING: [MAP_HEAD, ['สิทธิ ก', 'กลุ่ม 1', '1101', '4101'], ['สิทธิ ข', 'ข', '1102', '4102'], ['สิทธิ ก', 'กลุ่ม 2', '1101', '4101']] }));
  assert.deepEqual(b.rows.map((r) => [r.right_name, r.group]), [['สิทธิ ก', 'กลุ่ม 1'], ['สิทธิ ข', 'ข']]);
  assert.equal(b.duplicates, 1);
  assert.equal(b.conflicts, 1);
  const c = parseMapping(model({ MAPPING: [MAP_HEAD, ['สิทธิ ก', 'ก', '1101', '4101'], ['  สิทธิ   ก ', 'ก', '1101', '4101']] }));
  assert.equal(c.rows.length, 1);
  assert.equal(c.duplicates, 1);
});

const OPD_HEAD = ['VN', 'AN', 'HN', 'ชื่อผู้ป่วย', 'วันที่ตรวจ', 'ชื่อสิทธิ', 'ค่าใช้จ่าย', 'ภาระหนี้'];
test('R14: an OPD setup file is not read as IPD MAIN', () => {
  assert.equal(detectSetupKind(OPD_HEAD), null);
  const r = parseSetupFile(model({ S: [['t'], OPD_HEAD, ['99', '9900001', '990001', 'x', '01/11/2569', 'R', 10, 10]] }));
  assert.equal(r.error, 'ไฟล์นี้เป็นทะเบียนตั้งหนี้ผู้ป่วยนอก (OPD) — หน้านี้รับเฉพาะไฟล์ผู้ป่วยใน');
  assert.equal(detectSetupKind(MAIN_HEAD), 'MAIN');
});

// HOSxP's "ข้อมูลรับบริการผู้ป่วยใน" export, headers as in the real file (shortened; synthetic row). It carries AN and an
// Instrument column, so it used to be read as an INSTRUMENT file; it is not a setup file at all.
const IPD_SERVICE_HEAD = ['FDH Online', 'สถานะ | REP No.', 'เลือก', 'AN', 'HN', 'ชื่อ-สกุล', 'รับไว้รักษา', 'เวลารับไว้รักษา', 'จำหน่าย',
  'เวลาจำหน่าย', 'สิทธิหลัก', 'สิทธิย่อย', 'รวมค่ารักษา', 'ต้องชำระ', 'ค้างชำระ', 'ชำระเงินแล้ว', 'ค่ารักษา พรบ.', 'Instrument', 'DRG'];
const IPD_SERVICE_ROW = ['', '', 'Y', '990000001', '990001', 'ผู้ป่วยทดสอบ', '25691001', '0900', '25691003', '1000', 'UCS', 'UC', 5000, 0, 0, 0, 0, 300, '00000'];
const IPD_SERVICE_TEXT = 'ไฟล์นี้เป็นรายงาน "ข้อมูลรับบริการผู้ป่วยใน" ไม่ใช่ไฟล์ตั้งหนี้ — ใช้รายงาน HOSxP 3 ฉบับ คือ '
  + '"2.1.2.3 รายชื่อผู้ป่วยใน จำหน่าย(ทะเบียนตั้งหนี้)" "11.29 INSTRUMENT IPD" และ "11.12 ตรวจสอบบันทึกการใช้รถ REFER ของ IPD"';
test('the IPD service export ("ข้อมูลรับบริการผู้ป่วยใน") is not read as an INSTRUMENT file and names the setup reports', () => {
  assert.equal(detectSetupKind(IPD_SERVICE_HEAD), null);
  const r = parseSetupFile(model({ Sheet: [['ข้อมูลรับบริการผู้ป่วยใน'], IPD_SERVICE_HEAD, IPD_SERVICE_ROW], Sheet2: [['x']] }));
  assert.equal(r.error, IPD_SERVICE_TEXT);
  assert.equal(r.rows, undefined);
  // the setup reports themselves still read as before
  assert.equal(detectSetupKind(['ที่', 'AN', 'ชื่อสิทธิ', 'ภาระหนี้', 'Instrument']), 'INST');
  assert.equal(detectSetupKind(MAIN_HEAD), 'MAIN');
  // a setup report that happens to carry the export's column names is still that report
  assert.equal(detectSetupKind([...MAIN_HEAD, 'รับไว้รักษา', 'จำหน่าย', 'รวมค่ารักษา']), 'MAIN');
});

test('combineSetup R15: an identical copy of a file is skipped, partial overlaps are not skipped', () => {
  const mk = (an, gross) => ({ an, hn: '99', name: 'n', admit_date: '', disch_date: '', right_name: 'R', gross });
  const main = { kind: 'MAIN', rows: [mk('9900001', 5000)], skipped: 0 };
  const inst = (rows) => ({ kind: 'INST', rows, skipped: 0 });
  const one = [{ an: '9900001', amount: 3000 }, { an: '9900001', amount: 1000 }];
  const a = combineSetup([main, inst(one), inst([...one].reverse())]);
  assert.equal(a.rows[0].cr, 4000);
  assert.equal(a.stats.dupFiles, 1);
  assert.equal(a.stats.crOverGross, 0);
  const b = combineSetup([main, inst([{ an: '9900001', amount: 1000 }]), inst([{ an: '9900001', amount: 2000 }])]);
  assert.equal(b.rows[0].cr, 2000); // R16: the later file replaces the AN
  assert.equal(b.stats.dupFiles, 0);
  assert.equal(combineSetup([main, { ...main }]).stats.dupFiles, 1);
});

test('combineSetup R16: a later INST / REFER file replaces the earlier one per AN', () => {
  const mk = (an, gross) => ({ an, hn: '99', name: 'n', admit_date: '', disch_date: '', right_name: 'R', gross });
  const main = { kind: 'MAIN', rows: [mk('9900001', 9000), mk('9900002', 9000)], skipped: 0 };
  const f = (kind, rows) => ({ kind, rows, skipped: 0 });
  const a = combineSetup([main, f('INST', [{ an: '9900001', amount: 3000 }, { an: '9900001', amount: 1500 }]), f('INST', [{ an: '9900001', amount: 3000 }, { an: '9900001', amount: 1200 }])]);
  assert.equal(a.rows.find((r) => r.an === '9900001').cr, 4200);
  assert.equal(a.stats.dupAcrossCr, 1);
  const b = combineSetup([main, f('INST', [{ an: '9900001', amount: 100 }]), f('INST', [{ an: '9900002', amount: 200 }])]);
  assert.deepEqual(b.rows.map((r) => r.cr), [100, 200]);
  assert.equal(b.stats.dupAcrossCr, 0);
  const c = combineSetup([main, f('REFER', [{ an: '9900001', amount: 780 }]), f('REFER', [{ an: '9900001', amount: 500 }])]);
  assert.equal(c.rows[0].cr, 500);
  assert.equal(c.stats.dupAcrossCr, 1);
});

test('combineSetup R19: same-kind files apply by lastModified then name; the newest wins and is named', () => {
  const mk = (an, gross) => ({ an, hn: '99', name: 'n', admit_date: '', disch_date: '', right_name: 'R', gross });
  // A is newer than B, but B's name sorts later: A's values must win.
  const A = { name: 'A.xlsx', lastModified: 2000, kind: 'MAIN', rows: [mk('9900001', 500), mk('9900002', 70)], skipped: 0 };
  const B = { name: 'B.xlsx', lastModified: 1000, kind: 'MAIN', rows: [mk('9900001', 300)], skipped: 0 };
  for (const files of [[A, B], [B, A]]) {
    const out = combineSetup(files);
    assert.equal(out.rows.find((r) => r.an === '9900001').gross, 500);
    assert.equal(out.stats.dupAcross, 1);
    assert.deepEqual(out.winners, { MAIN: ['A.xlsx'], INST: [], REFER: [] });
  }
  // same date: the name decides
  const out2 = combineSetup([{ ...B, lastModified: 2000 }, A]);
  assert.equal(out2.rows.find((r) => r.an === '9900001').gross, 300);
  assert.deepEqual(out2.winners.MAIN, ['B.xlsx']);
  // INST: the newer file replaces, whatever the names
  const instOld = { name: 'z-inst.xlsx', lastModified: 10, kind: 'INST', rows: [{ an: '9900001', amount: 40 }], skipped: 0 };
  const instNew = { name: 'a-inst.xlsx', lastModified: 20, kind: 'INST', rows: [{ an: '9900001', amount: 25 }], skipped: 0 };
  const out3 = combineSetup([A, instOld, instNew]);
  assert.equal(out3.rows.find((r) => r.an === '9900001').cr, 25);
  assert.deepEqual(out3.winners, { MAIN: [], INST: ['a-inst.xlsx'], REFER: [] });
});

test('toAmount (R20): blank and a lone "-" are 0, accounting brackets and Unicode minus are negative, the rest null', () => {
  for (const v of [null, undefined, '', '   ', '-', ' - ']) assert.equal(toAmount(v), 0, JSON.stringify(v));
  assert.equal(toAmount('(1,000)'), -1000);
  assert.equal(toAmount('(1,234.50)'), -1234.5);
  assert.equal(toAmount('\u2212500'), -500);
  assert.equal(toAmount('-500'), -500);
  assert.equal(toAmount('1,234.50'), 1234.5);
  assert.equal(toAmount('฿ 1,000'), 1000);
  assert.equal(toAmount(12.5), 12.5);
  assert.equal(toAmount(0), 0);
  for (const v of ['abc', '12x', '--', '(abc)', '()', '(-5)', '1.2.3', NaN, Infinity, true]) assert.equal(toAmount(v), null, String(v));
});

test('applyTemplate (R20): amount cells read by toAmount; an unreadable one is a row error naming the column and row only', () => {
  const rows = [['AN', 'IP', 'CRcol'], ['9900001', '(1,000)', '-'], ['9900002', '\u2212500', ''], ['9900003', 'abc', 5], ['9900004', 10, 'x1']];
  const out = applyTemplate({ rows, merges: [] }, { headers: rows[0], dataStart: 1, anIndex: 0 }, { an: 'AN', ref: { fixed: true }, comp: ['IP'], cr: ['CRcol'] }, { fixedRef: 'R1' });
  assert.deepEqual(out.rows, [{ an: '9900001', ref: 'R1', comp: -1000, cr: 0 }, { an: '9900002', ref: 'R1', comp: -500, cr: 0 }]);
  assert.deepEqual(out.errors, ['ยอดในคอลัมน์ "IP" อ่านไม่ได้ แถวที่ 4', 'ยอดในคอลัมน์ "CRcol" อ่านไม่ได้ แถวที่ 5']);
  assert.ok(!out.errors.join().includes('99000'));
});

test('parseSetupFile (R20): amounts read by toAmount, blank ภาระหนี้ still falls back, unreadable cells are row errors', () => {
  const m = model({ S: [
    MAIN_HEAD,
    [1, '9900001', '9900101', 'ผู้ป่วย ก', '', '15/11/2569', 'UC', '', '', '', '(1,000)'],
    [2, '9900002', '9900102', 'ผู้ป่วย ข', '', '15/11/2569', 'UC', 900, '-', '\u2212100', ''],
    [3, '9900003', '9900103', 'ผู้ป่วย ค', '', '15/11/2569', 'UC', '', '', '', '-'],
    [4, '9900004', '9900104', 'ผู้ป่วย ง', '', '15/11/2569', 'UC', '', '', '', '1O0'],
    [5, '9900005', '9900105', 'ผู้ป่วย จ', '', '15/11/2569', 'UC', 'x', '', '', ''],
  ] });
  const r = parseSetupFile(m);
  assert.deepEqual(r.rows.map((x) => [x.an, x.gross]), [['9900001', -1000], ['9900002', 1000], ['9900003', 0]]);
  assert.deepEqual(r.errors, ['ยอดในคอลัมน์ "ภาระหนี้" อ่านไม่ได้ แถวที่ 5', 'ยอดในคอลัมน์ "ค่าใช้จ่าย" อ่านไม่ได้ แถวที่ 6']);
  const inst = parseSetupFile(model({ S: [['ที่', 'AN', 'Instrument'], [1, '9900001', '(300)'], [2, '9900002', 'n/a'], [3, '9900003', '']] }));
  assert.deepEqual(inst.rows, [{ an: '9900001', amount: -300 }, { an: '9900003', amount: 0 }]);
  assert.deepEqual(inst.errors, ['ยอดในคอลัมน์ "Instrument" อ่านไม่ได้ แถวที่ 3']);
  const ref = parseSetupFile(model({ S: [['ที่', 'AN', '50 กม.แรก', 'เกิน 50 กม.'], [1, '9900001', '-', '\u221220'], [2, '9900002', 5, '?']] }));
  assert.deepEqual(ref.rows, [{ an: '9900001', amount: -20 }]);
  assert.deepEqual(ref.errors, ['ยอดในคอลัมน์ "เกิน 50 กม." อ่านไม่ได้ แถวที่ 3']);
  [...r.errors, ...inst.errors, ...ref.errors].forEach((e) => assert.ok(!/9900|ผู้ป่วย/.test(e)));
});

test('applyTemplate: footer words in the AN column are skipped, an AN needs a digit (M5)', () => {
  const rows = [['AN', 'IP'], ['9900001', 10], ['Total', 10], ['Sum', 10], ['รวม', 10], ['TOTAL-ALL', 5], ['AN-99A', 1]];
  const out = applyTemplate({ rows, merges: [] }, { headers: rows[0], dataStart: 1, anIndex: 0 }, { an: 'AN', ref: { fixed: true }, comp: ['IP'], cr: [] }, { fixedRef: 'R1' });
  assert.deepEqual(out.rows.map((r) => r.an), ['9900001', 'AN-99A']);
  assert.equal(out.skipped, 4);
});

test('round2 rounds like Excel ROUND, the same as the backend (M7)', () => {
  assert.equal(round2(8.575), 8.58);
  assert.equal(round2(-8.575), -8.58);
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(-1.005), -1.01);
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.ok(Object.is(round2(-0.001), 0));
});
