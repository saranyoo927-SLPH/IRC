import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { PP_FIXED_NOW_ISO, PP_PII, assertNoPpPii } from '../helpers/pp.js';

const { ev } = loadGas();
const G = Object.fromEntries(['ppEngineBuild_', 'ppParseServiceTabs_', 'ppParseStatementTabs_', 'ppAssignServiceKeys_'].map((n) => [n, ev(n)]));
const E = G.ppEngineBuild_({ fy: 2569, nowMs: Date.parse(PP_FIXED_NOW_ISO), prices: [] });
const CID = '0'.repeat(5) + '99003011';

const SVC_HEAD = ['VN', 'HN', 'CID', 'ชื่อผู้ป่วย', 'วันที่ตรวจ', 'เวลา', 'เลขที่หนังสือ', 'SEQ', 'เรียกเก็บ', 'ชื่อรายการ'];
const svcRow = (o = {}) => [o.vn ?? 'V1', o.hn ?? '990000301', o.cid ?? '99003011', o.name ?? 'สมปอง ทดสอบ', o.date ?? '01/10/2025', o.time ?? '2025-10-01 08:05', o.rep ?? '', o.seq ?? '7.0', o.amount ?? '300', o.detail ?? 'ANC', ...(o.aux || [])];
const svcTab = (rows, title = 'ฝากครรภ์ 69', above = [['รายงานทดสอบ'], []]) => ({ title, values: [...above, SVC_HEAD, ...rows], rowCount: above.length + 1 + rows.length, colCount: 12 });
const file = (tabs, title = 'ไฟล์ทดสอบ') => ({ title, tabs });
const parse = (tab) => G.ppParseServiceTabs_(E, file([tab]));

test('pp source: header on row 3, junk above, rows parsed like legacy', () => {
  const r = plain(parse(svcTab([svcRow()])));
  assert.equal(r.tabsRead, 1);
  assert.deepEqual(r.tabsSkipped, []);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.rows[0], {
    row: 4, date: '2025-10-01', time: '08:05:00', hn: '990000301', cid: CID, name: 'สมปอง ทดสอบ',
    fund_sub: 'ฝากครรภ์', right_main: '', right_sub: '', rep_ref: '', seq: '7',
    ppfs: 'ฝากครรภ์ — ANC', items: ['ฝากครรภ์ — ANC'], service_type: 'ฝากครรภ์', source_sheet: 'ฝากครรภ์ 69',
    claim_expected: 300, claim_reference: 'V1', item_detail: 'ANC', aux_service_text: '',
  });
});

test('pp source: tab without VN/HN/date header is skipped and named in tabsSkipped', () => {
  const junk = { title: 'สรุป', values: [['a', 'b'], ['1', '2'], ['3', '4']], rowCount: 3, colCount: 2 };
  const tiny = { title: 'ว่าง', values: [['x']], rowCount: 1, colCount: 1 };
  const r = plain(G.ppParseServiceTabs_(E, file([junk, tiny, svcTab([svcRow()])])));
  assert.deepEqual(r.tabsSkipped, ['สรุป', 'ว่าง']);
  assert.equal(r.tabsRead, 1);
  assert.equal(r.rows.length, 1);
  assert.equal(r.warnings.length, 1);
});

test('pp source: dates as Excel serial and BE text', () => {
  const r = plain(parse(svcTab([svcRow({ date: '45931', vn: 'V1' }), svcRow({ date: '01/10/2568', vn: 'V2' })])));
  assert.deepEqual(r.rows.map((x) => x.date), ['2025-10-01', '2025-10-01']);
});

test('pp source: aux tail columns go to aux_service_text', () => {
  const r = plain(parse(svcTab([svcRow({ aux: ['เอกสาร A', '', 'เอกสาร B'] })])));
  assert.equal(r.rows[0].aux_service_text, 'เอกสาร A | เอกสาร B');
});

const STM_HEAD = ['REP', '', 'TRAN_ID', 'HN', '', 'PID', 'ชื่อ-สกุล', 'วันเข้ารักษา', '', 'MAININSCL'];
const stmRow = (ppAt, pp, extra = {}) => {
  const row = ['R1', '', 'T9', '990000301', '', '99003011', 'มาลี ตัวอย่าง', '01/10/2568', '', 'UCS'];
  while (row.length <= ppAt) row.push('');
  row[ppAt] = pp;
  row[37] = extra.total ?? '500';
  row[38] = '12.0';
  return row;
};

test('pp source: statement PP from column AI, or the PP header when the tab has < 35 columns', () => {
  const wide = { title: 'รายละเอียด', values: [STM_HEAD, stmRow(34, '200')], rowCount: 2, colCount: 40 };
  const narrowHead = [...STM_HEAD, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', 'PP'];
  const narrow = { title: 'แคบ', values: [narrowHead, stmRow(32, '80')], rowCount: 2, colCount: 32 };
  const lost = { title: 'ไม่มีPP', values: [STM_HEAD, stmRow(5, '1')], rowCount: 2, colCount: 20 };
  const r = plain(G.ppParseStatementTabs_(E, file([wide, narrow, lost], 'ไฟล์ Statement')));
  assert.equal(r.rows.length, 2);
  const [a, b] = r.rows;
  assert.deepEqual([a.pp_paid, a.pp_col_index, a.pp_col_excel, a.pp_source], [200, 34, 'AI', 'AI']);
  assert.deepEqual([b.pp_paid, b.pp_col_index, b.pp_col_excel, b.pp_source], [80, 32, 'AG', 'AG(PP)']);
  assert.equal(a.file, 'ไฟล์ Statement');
  assert.equal(a.sheet, 'รายละเอียด');
  assert.equal(a.date, '2025-10-01');
  assert.equal(a.seq, '12');
  assert.equal(a.total_paid, 500);
  assert.deepEqual(r.tabsSkipped, ['ไม่มีPP']);
  assert.equal(r.tabsRead, 2);
});

const keys = (r) => r.rows.map((x) => x._key);
const keyed = (tab) => { const r = parse(tab); G.ppAssignServiceKeys_(r.rows); return plain(r); };

test('pp source: keys survive inserted rows and a REP filled in later; identical rows get #2', () => {
  const rows = [svcRow({ vn: 'V1' }), svcRow({ vn: 'V2', hn: '990000302' })];
  const k1 = keys(keyed(svcTab(rows)));
  const withRep = rows.map((r, i) => (i === 0 ? svcRow({ vn: 'V1', rep: 'R1' }) : r));
  const k2 = keys(keyed(svcTab([svcRow({ vn: 'V9', hn: '990000303' }), ...withRep])));
  assert.deepEqual(k2.filter((k) => k1.includes(k)), k1);
  const dup = keys(keyed(svcTab([svcRow(), svcRow(), svcRow()])));
  assert.equal(dup[1], dup[0] + '#2');
  assert.equal(dup[2], dup[0] + '#3');
  assert.equal(new Set(dup).size, 3);
});

test('pp source: serviceKeyBase falls back to the ID number without an HN', () => {
  const base = ev('ppServiceKeyBase_');
  assert.equal(base({ hn: '', cid: CID, date: 'D', time: 'T', claim_reference: 'V', service_type: 'S', item_detail: 'I', source_sheet: 'X' }), 'C' + CID + '|D|T|V|S|I|X');
});

test('pp source: warnings carry no cell values', () => {
  const lost = { title: 'ไม่มีPP', values: [STM_HEAD, stmRow(5, '1')], rowCount: 2, colCount: 20 };
  const a = G.ppParseStatementTabs_(E, file([lost]));
  const b = G.ppParseServiceTabs_(E, file([{ title: 'สรุป', values: [PP_PII, PP_PII, PP_PII], rowCount: 3, colCount: 8 }]));
  assert.ok(a.warnings.length && b.warnings.length);
  assertNoPpPii(plain(a.warnings));
  assertNoPpPii(plain(b.warnings));
});
