import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { toCsv, safeCell } = await import('../../web/js/pp/csv.js');
const M = await import('../../web/js/pp/work-model.js');

test('pp csv: BOM, CRLF and quoting', () => {
  const s = toCsv(['ก', 'b'], [['a,b', 'he said "x"'], ['บรรทัด\nใหม่', null]]);
  assert.equal(s, '\uFEFFก,b\r\n"a,b","he said ""x"""\r\n"บรรทัด\nใหม่",\r\n');
  assert.equal(toCsv(['a'], [['x\ry'], [undefined]]), '\uFEFFa\r\n"x\ry"\r\n\r\n');
});

test('pp csv: safeCell quotes a text cell that a spreadsheet could read as a formula', () => {
  for (const s of ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1']) assert.equal(safeCell(s), "'" + s, JSON.stringify(s));
  for (const v of ['ปกติ', 'a=b', ' =1', '', 12, -3, null, undefined]) assert.equal(safeCell(v), v, JSON.stringify(v));
});

test('pp work model: every csv cell is formula-safe', () => {
  const evil = { level: 'high', score: 84, type: '=t()', fund: '+f', month: '-1', service: '@s', hn: '\t=h', cid: '\r=c', name: '=n',
    risk: 360, days: 74, state: '=st', assignee: '-a', note: '=HYPERLINK("x")', reason: '+r', recommendation: '@x' };
  const [r] = M.csvRows([evil]);
  const at = (h) => r[M.CSV_HEADERS.indexOf(h)];
  assert.deepEqual(['ประเภท', 'กองทุน', 'เดือน', 'บริการ', 'เลข HN', 'เลขบัตร', 'ชื่อ-สกุล', 'สถานะติดตาม', 'ผู้รับผิดชอบ', 'หมายเหตุ', 'เหตุผล', 'คำแนะนำ'].map(at),
    ["'=t()", "'+f", "'-1", "'@s", "'\t=h", "'\r=c", "'=n", "'=st", "'-a", '\'=HYPERLINK("x")', "'+r", "'@x"]);
  assert.deepEqual([at('คะแนน'), at('ยอดเสี่ยง'), at('อายุ (วัน)')], [84, 360, 74]);
  assert.ok(r.every((c) => typeof c !== 'string' || !/^[=+\-@\t\r]/.test(c)));
});

test('pp work model: TYPE_LABEL equals EXCEPTION_META labels incl. ktb-missing and pp-candidate; no source-conflict', () => {
  const { ev } = loadGas();
  const meta = ev('ppEngineBuild_')({ fy: 2569, nowMs: 0, prices: [] }).EXCEPTION_META;
  assert.deepEqual(Object.keys(M.TYPE_LABEL).sort(), Object.keys(meta).sort());
  for (const k of Object.keys(meta)) assert.equal(M.TYPE_LABEL[k], meta[k].label, k);
  assert.deepEqual([M.TYPE_LABEL['ktb-missing'], M.TYPE_LABEL['pp-candidate']], ['ยังไม่พบใน KTB', 'อาจตกหล่นจาก PP Fee schedule']);
  assert.ok(!('source-conflict' in M.TYPE_LABEL));
  assert.deepEqual(M.LEVEL_LABEL, { critical: 'วิกฤต', high: 'สูง', medium: 'กลาง', low: 'ต่ำ' });
  assert.equal(M.STATE_LABEL.CLOSED, 'ปิดจากข้อมูลต้นทาง');
  assert.equal(M.STATE_LABEL.WONT_FIX, 'ไม่ดำเนินการ');
});

test('pp work model: verifyCheck compares in satang (0.1 + 0.2 vs 0.3 is ok)', () => {
  assert.deepEqual(M.verifyCheck([{ amount: 0.1 }, { amount: 0.2 }], 0.3), { ok: true, diff: 0 });
  const r = M.verifyCheck([{ amount: 100 }, { amount: 50.5 }], 160);
  assert.equal(r.ok, false);
  assert.equal(r.diff, -9.5);
  assert.equal(M.verifyCheck([], 10).ok, false);
  assert.equal(M.verifyCheck([{ amount: 'x' }], 10).ok, false);
});

test('pp work model: listParams drops empties; closed state ignores level', () => {
  const f = { type: 'unpaid', level: 'high', fund: '', month: '', state: 'open', assignee: '', mine: false };
  assert.deepEqual(M.listParams(f, 2569), { fy: 2569, type: 'unpaid', level: 'high', state: 'open' });
  assert.deepEqual(M.listParams({ ...f, state: 'closed', mine: true }, 2569), { fy: 2569, type: 'unpaid', state: 'closed', mine: true });
  assert.equal(M.levelApplies('closed'), false);
  assert.equal(M.levelApplies('open'), true);
});

test('pp work model: csv rows use masked values as returned, dash-free, Thai headers', () => {
  const row = { level: 'high', score: 84, type: 'ambiguous', fund: 'ANC', month: '2025-11', service: 'ฝากครรภ์', hn: '99***1', cid: '1*****9', name: 'สม***', risk: 360, days: 74, state: 'TODO', assignee: '', note: 'a,b', reason: 'r', recommendation: 'x' };
  const closed = { level: '', score: 0, type: 'unpaid', fund: 'ANC', month: '2025-10', service: 's', state: 'WONT_FIX', assignee: 'u', note: '' };
  const rows = M.csvRows([row, closed]);
  assert.equal(rows[0].length, M.CSV_HEADERS.length);
  assert.ok(M.CSV_HEADERS.every((h) => /[ก-๙]/.test(h)));
  assert.equal(rows[0][M.CSV_HEADERS.indexOf('เลข HN')], '99***1');
  assert.equal(rows[0][M.CSV_HEADERS.indexOf('ระดับ')], 'สูง');
  assert.equal(rows[1][M.CSV_HEADERS.indexOf('ระดับ')], '');
  assert.equal(M.csvFilename(2569), 'pp-work-2569.csv');
});

test('pp work model: verify lines from picks', () => {
  const lines = M.verifyLines([{ svcId: 'a', on: true, qty: '2', amount: '100.50' }, { svcId: 'b', on: false, qty: '1', amount: '5' }, { svcId: 'c', on: true, qty: '0', amount: '5' }]);
  assert.deepEqual(lines.alloc, [{ svcId: 'a', qty: 2, amount: 100.5 }, { svcId: 'c', qty: 0, amount: 5 }]);
  assert.equal(lines.invalid, true);
  assert.equal(M.verifyLines([{ svcId: 'a', on: true, qty: '1', amount: '3' }]).invalid, false);
});

const V = await import('../../web/js/views/pp-work.js');
const wrow = (o = {}) => ({ id: 'c1', type: 'unpaid', level: 'critical', score: 97, risk: 360, days: 74, reason: '', recommendation: '', fund: 'ANC', month: '2025-10',
  service: 'ฝากครรภ์', state: 'TODO', assignee: '', note: '', open: true, hn: '99***1', name: 'สม***', ...o });

test('pp work view: rows escape text; closed rows show dashes; checkbox only when selectable', () => {
  const out = V.rowsHtml([wrow({ note: '<img src=x onerror=1>', service: '<script>1</script>' }),
    wrow({ id: 'c2', level: '', score: 0, open: false, hn: undefined, name: undefined })], true);
  assert.ok(!out.includes('<script>') && !out.includes('<img'));
  assert.ok(out.includes('&lt;img src=x onerror=1&gt;'));
  assert.ok(out.includes('ปิดจากข้อมูลต้นทาง'));
  assert.equal((out.match(/class="case-sel"/g) || []).length, 2);
  assert.ok(!V.rowsHtml([wrow()], false).includes('case-sel'));
});

const detail = (o = {}) => ({ case: wrow(), services: [{ id: 's1', service: 'A', date: '2025-10-02', fund: 'ANC', expected: 100, paid: 0, status: 'unpaid' }],
  statements: [{ id: 't1', rep: 'R1', date: '2025-11-03', pp: 100, status: 'x' }], history: [], related: [], ...o });

test('pp work view: verify box only with pp.verify and a statement; edit form only with pp.cases.edit', () => {
  assert.ok(V.detailHtml(detail(), true, [], true).includes('id="v-box"'));
  assert.ok(V.detailHtml(detail(), true, [], true).includes('id="v-note"'));
  assert.ok(!V.detailHtml(detail(), true, [], false).includes('v-box'));
  assert.ok(!V.detailHtml(detail({ statements: [] }), true, [], true).includes('v-box'));
  assert.ok(V.detailHtml(detail(), true, [], false).includes('id="h-form"'));
  assert.ok(!V.detailHtml(detail(), false, [], true).includes('h-form'));
  assert.ok(!V.detailHtml(detail({ case: wrow({ open: false }) }), true, [], false).includes('h-form'));
  assert.equal(V.VERIFY_SAVED_TEXT, 'บันทึกแล้ว จะเห็นผลหลังซิงก์รอบถัดไป');
});
