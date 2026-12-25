import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { PP_PII, assertNoPpPii } from '../helpers/pp.js';
import { BH, visit, stmRow, seedPpData } from '../helpers/pp-data.js';

const { ctx: G, ev } = loadGas();
const fake = (o) => makeFakeSvc({ gas: G, ...o });
const staff = (f) => loginAs(f, G, 'CLAIM_STAFF');

// A raw visit row as the browser sends it.
let n = 0;
const raw = (o = {}) => ({
  vn: 'V' + String(++n).padStart(5, '0'), hn: '990000301', cid: '99003011', name: PP_PII[5], age: '30-00-00', date: '2026-10-05', time: '0900',
  right_main: 'UCS', rep: '', seq: '', clinic: 'ANC', lmp: '', gravida: '1', bh: BH.anc, pdx: '', sdx: '', op: '', labs: '',
  fp_drugs: [], fp_charge: false, ...o,
});
// A raw Statement row: cell values as read.
const sraw = (o = {}) => ({
  rep: '690000000001', tran: 1001.0, hn: '990000301', pid: '99003011', name: PP_PII[5], date: '2026-10-05', maininscl: 'UCS',
  pp: 360, total: 360, source: 'AI', seq: '55.0', file: 'stm.xlsx', sheet: 'S1', ppCol: 'AI', ...o,
});

const begin = (f, t, p) => call(f, G, t, 'pp.import.begin', { fileNames: ['a.xls'], ...p });
const chunk = (f, t, importId, seq, rows) => call(f, G, t, 'pp.import.chunk', { importId, seq, rows });
const preview = (f, t, importId) => call(f, G, t, 'pp.import.preview', { importId });
const commit = (f, t, importId) => call(f, G, t, 'pp.import.commit', { importId });

// Runs begin + one chunk + preview; returns { importId, pv }.
function stageVisits(f, t, rows, ranges, fileNames = ['v.xls']) {
  const b = begin(f, t, { kind: 'visits', fileNames, rowCount: rows.length, ranges });
  assert.equal(b.ok, true, JSON.stringify(b));
  if (rows.length) { const c = chunk(f, t, b.data.importId, 0, rows); assert.equal(c.ok, true, JSON.stringify(c)); }
  return { importId: b.data.importId, pv: preview(f, t, b.data.importId) };
}
function stageStm(f, t, rows) {
  const b = begin(f, t, { kind: 'statement', fileNames: ['s.xlsx'], rowCount: rows.length });
  assert.equal(b.ok, true, JSON.stringify(b));
  assert.equal(chunk(f, t, b.data.importId, 0, rows).ok, true);
  return { importId: b.data.importId, pv: preview(f, t, b.data.importId) };
}
const stored = (f, kind, fy) => plain(G.ppReadData_(f.svc, kind, fy));
const lease = (f, runId) => assert.equal(G.ppSyncTakeLease_(f.svc, 2570, runId), true);

test('visits preview: at most 50 unknown labels, the most frequent first, and the count of the rest', () => {
  const f = fake(); const t = staff(f);
  const label = (i) => 'PPFS-99_แปลก ' + String(i).padStart(2, '0') + ' (ZZZ)';
  const rows = Array.from({ length: 60 }, (_, i) => raw({ time: String(800 + i).padStart(4, '0'), bh: label(i) }));
  rows.push(raw({ date: '2026-10-06', bh: label(59) }));
  const { pv } = stageVisits(f, t, rows, [{ from: '2026-10-01', to: '2026-10-31' }]);
  assert.equal(pv.ok, true, JSON.stringify(pv));
  assert.equal(pv.data.unknown.length, 50);
  assert.deepEqual(pv.data.unknown[0], { label: label(59), count: 2 });
  assert.deepEqual(pv.data.unknown.slice(1, 3), [{ label: label(0), count: 1 }, { label: label(1), count: 1 }]);
  assert.equal(pv.data.unknownMore, 10);
  // a short list has nothing more
  const g = fake(); const u = staff(g);
  assert.equal(stageVisits(g, u, [raw({ bh: label(1) })], [{ from: '2026-10-01', to: '2026-10-31' }]).pv.data.unknownMore, 0);
});

test('visits: begin → chunk → preview → commit stores rows and reports counts', () => {
  const f = fake(); const t = staff(f);
  const rows = [raw(), raw({ time: '1000', bh: BH.lab1 + ',' + BH.us }), raw({ date: '2026-10-06', bh: 'PPFS-99_ไม่รู้จัก (ZZZ)' })];
  const { importId, pv } = stageVisits(f, t, rows, [{ from: '2026-10-01', to: '2026-10-31' }]);
  assert.equal(pv.ok, true);
  assert.equal(pv.data.kind, 'visits');
  assert.equal(pv.data.rows, 3);
  assert.deepEqual(pv.data.byFy, [{ fy: 2570, rows: 3, from: '2026-10-01', to: '2026-10-31', oldInRange: 0, oldKept: 0 }]);
  assert.deepEqual(pv.data.kinds.map((k) => [k.kind, k.count]).sort(), [['anc', 1], ['lab1', 1], ['us', 1]]);
  assert.equal(pv.data.kinds.find((k) => k.kind === 'anc').label, 'ฝากครรภ์');
  assert.deepEqual(pv.data.unknown, [{ label: 'PPFS-99_ไม่รู้จัก (ZZZ)', count: 1 }]);
  const c = commit(f, t, importId);
  assert.equal(c.ok, true, JSON.stringify(c));
  assert.deepEqual(c.data.fys, [{ fy: 2570, rows: 3, added: 3, replaced: 0, dup: 0, pp: 0 }]);
  const s = stored(f, 'VISITS', 2570);
  assert.equal(s.length, 3);
  assert.equal(s[0].visit_key, '990000301|2026-10-05|0900');
  assert.equal(s[0].import_id, importId);
  assert.equal(f.sheets['pp:data'].STAGE.length, 0);
  const imp = f.sheets.pp.IMPORTS.find((r) => r.import_id === importId);
  assert.equal(imp.state, 'committed');
  const aud = f.sheets.core.AUDIT.filter((r) => r.action === 'pp.import');
  assert.equal(aud.length, 1);
  assert.equal(JSON.parse(aud[0].detail).importId, importId);
  const l = call(f, G, t, 'pp.imports.list', {});
  assert.equal(l.data.rows.length, 1);
  assert.equal(l.data.rows[0].importId, importId);
  assert.deepEqual(l.data.rows[0].fys, [2570]);
});

test('replacement uses the file range: a stored visit inside the range but not in the file disappears; outside stays', () => {
  const f = fake(); const t = staff(f);
  seedPpData(f, G, { visits: [
    visit({ date: '2026-10-05', time: '0900', hn: '990000301' }), // in range, in file → replaced
    visit({ date: '2026-10-06', time: '0900', hn: '990000302' }), // in range, not in file → disappears
    visit({ date: '2026-11-20', time: '0900', hn: '990000303' }), // outside the range → stays
  ] });
  const { importId, pv } = stageVisits(f, t, [raw({ hn: '990000301', time: '0900', clinic: 'NEW' })], [{ from: '2026-10-01', to: '2026-10-31' }]);
  assert.deepEqual(pv.data.byFy, [{ fy: 2570, rows: 1, from: '2026-10-01', to: '2026-10-31', oldInRange: 2, oldKept: 1 }]);
  const c = commit(f, t, importId);
  assert.deepEqual(c.data.fys, [{ fy: 2570, rows: 1, added: 1, replaced: 2, dup: 0, pp: 0 }]);
  const s = stored(f, 'VISITS', 2570);
  assert.deepEqual(s.map((r) => r.visit_key).sort(), ['990000301|2026-10-05|0900', '990000303|2026-11-20|0900']);
  assert.equal(s.find((r) => r.hn === '990000301').clinic, 'NEW');
});

test('a file with no PP visits but a range over stored data shows oldInRange in preview and removes them on commit', () => { // Review Focus 1
  const f = fake(); const t = staff(f);
  seedPpData(f, G, { visits: [visit({ date: '2026-10-05' }), visit({ date: '2026-10-09', time: '1000' }), visit({ date: '2026-12-01' })] });
  const { importId, pv } = stageVisits(f, t, [], [{ from: '2026-10-01', to: '2026-10-31' }]);
  assert.equal(pv.ok, true, JSON.stringify(pv));
  assert.equal(pv.data.rows, 0);
  assert.equal(pv.data.byFy.length, 1);
  assert.equal(pv.data.byFy[0].fy, 2570);
  assert.equal(pv.data.byFy[0].rows, 0);
  assert.deepEqual([pv.data.byFy[0].from, pv.data.byFy[0].to], ['2026-10-01', '2026-10-31']);
  assert.equal(pv.data.byFy[0].oldInRange, 2);
  assert.equal(pv.data.byFy[0].oldKept, 1);
  const c = commit(f, t, importId);
  assert.equal(c.ok, true, JSON.stringify(c));
  assert.deepEqual(c.data.fys, [{ fy: 2570, rows: 0, added: 0, replaced: 2, dup: 0, pp: 0 }]);
  assert.deepEqual(stored(f, 'VISITS', 2570).map((r) => r.date), ['2026-12-01']);
});

test('two files in one import: the later row wins for the same HN+date+time', () => {
  const f = fake(); const t = staff(f);
  const { importId, pv } = stageVisits(f, t, [raw({ clinic: 'FIRST' }), raw({ clinic: 'SECOND' }), raw({ time: '1100' })], [{ from: '2026-10-01', to: '2026-10-31' }], ['a.xls', 'b.xls']);
  assert.equal(pv.data.rows, 2);
  assert.equal(commit(f, t, importId).ok, true);
  const s = stored(f, 'VISITS', 2570);
  assert.equal(s.length, 2);
  assert.equal(s.find((r) => r.time === '0900').clinic, 'SECOND');
});

test('a file across 30 Sep / 1 Oct lands in two FYs', () => {
  const f = fake(); const t = staff(f);
  const { importId, pv } = stageVisits(f, t, [raw({ date: '2026-09-30' }), raw({ date: '2026-10-01' })], [{ from: '2026-09-01', to: '2026-10-31' }]);
  assert.deepEqual(pv.data.byFy.map((r) => [r.fy, r.rows]), [[2569, 1], [2570, 1]]);
  const c = commit(f, t, importId);
  assert.deepEqual(c.data.fys.map((r) => [r.fy, r.rows]), [[2569, 1], [2570, 1]]);
  assert.equal(stored(f, 'VISITS', 2569).length, 1);
  assert.equal(stored(f, 'VISITS', 2570).length, 1);
});

test('statement: Excel serial and B.E. text dates read; empty date not stored, counted in preview.undated', () => { // Review Focus 3
  const f = fake(); const t = staff(f);
  // 46300 = 2026-10-05 as an Excel serial; '25691006' = 6 Oct 2026 as B.E. yyyymmdd.
  const { importId, pv } = stageStm(f, t, [
    sraw({ date: 46300, tran: 1 }), sraw({ date: '25691006', tran: 2 }), sraw({ date: '', tran: 3, pp: 120 }),
    sraw({ hn: '', pid: '', tran: 4 }),
  ]);
  assert.equal(pv.ok, true, JSON.stringify(pv));
  assert.deepEqual(pv.data.byFy, [{ fy: 2570, newRows: 2, dupRows: 0, ppNew: 720 }]);
  assert.deepEqual(pv.data.undated, { rows: 1, pp: 120 });
  assert.equal(pv.data.skipped, 1);
  assert.equal(pv.data.rows, 4);
  assert.equal(commit(f, t, importId).ok, true);
  const s = stored(f, 'STMROWS', 2570);
  assert.deepEqual(s.map((r) => r.date).sort(), ['2026-10-05', '2026-10-06']);
  assert.equal(s[0].tran === '1' || s[0].tran === '2', true); // trailing .0 cut
  assert.equal(s[0].seq, '55');
  assert.equal(s[0].cid.endsWith('99003011'), true); // normCID pads to 13 digits
});

test('statement: re-importing the same rows adds nothing (dupRows = rows)', () => {
  const f = fake(); const t = staff(f);
  const rows = [sraw({ tran: 1 }), sraw({ tran: 2 })];
  const first = stageStm(f, t, rows);
  assert.equal(commit(f, t, first.importId).ok, true);
  const second = stageStm(f, t, rows);
  assert.deepEqual(second.pv.data.byFy, [{ fy: 2570, newRows: 0, dupRows: 2, ppNew: 0 }]);
  const c = commit(f, t, second.importId);
  assert.deepEqual(c.data.fys, [{ fy: 2570, rows: 2, added: 0, replaced: 0, dup: 2, pp: 0 }]);
  assert.equal(stored(f, 'STMROWS', 2570).length, 2);
});

test('statement rows with PP 0 are stored (REP evidence for the engine)', () => {
  const f = fake(); const t = staff(f);
  const { importId } = stageStm(f, t, [sraw({ pp: 0, total: 0 })]);
  assert.equal(commit(f, t, importId).ok, true);
  const s = stored(f, 'STMROWS', 2570);
  assert.equal(s.length, 1);
  assert.equal(Number(s[0].pp_paid), 0);
});

test('commit while the sync lease is held → CONFLICT; stage kept; commit again after release succeeds', () => { // Review Focus 5
  const f = fake(); const t = staff(f);
  const { importId } = stageVisits(f, t, [raw()], [{ from: '2026-10-01', to: '2026-10-31' }]);
  lease(f, 'nightly1');
  const c1 = commit(f, t, importId);
  assert.equal(c1.ok, false);
  assert.equal(c1.error.code, 'CONFLICT');
  assert.equal(c1.error.message, 'PP กำลังซิงก์หรือนำเข้าอยู่ ลองใหม่อีกครั้งภายหลัง');
  assert.equal(f.sheets['pp:data'].STAGE.length, 1);
  assert.equal(f.sheets.pp.IMPORTS.find((r) => r.import_id === importId).state, 'staging');
  assert.equal(JSON.parse(f.svc.props.get('PP_SYNC_LEASE')).runId, 'nightly1'); // not stolen or released
  G.ppSyncReleaseLease_(f.svc, 'nightly1');
  const c2 = commit(f, t, importId);
  assert.equal(c2.ok, true, JSON.stringify(c2));
  assert.equal(f.svc.props.get('PP_SYNC_LEASE'), null); // released in finally
  assert.equal(stored(f, 'VISITS', 2570).length, 1);
});

test('cell limit refuses commit and keeps the old data', () => {
  const f = fake(); const t = staff(f);
  seedPpData(f, G, { visits: [visit({})] });
  const { importId } = stageVisits(f, t, [raw({ time: '1500' })], [{ from: '2026-10-01', to: '2026-10-31' }]);
  const CONFIG = ev('CONFIG');
  const was = CONFIG.PP_DATA_CELL_LIMIT;
  CONFIG.PP_DATA_CELL_LIMIT = 10;
  let c;
  try { c = commit(f, t, importId); } finally { CONFIG.PP_DATA_CELL_LIMIT = was; }
  assert.equal(c.ok, false);
  assert.equal(c.error.code, 'CONFLICT');
  assert.equal(c.error.message, 'ที่เก็บข้อมูล PP ใกล้เต็ม แจ้งผู้ดูแลระบบ');
  assert.deepEqual(stored(f, 'VISITS', 2570).map((r) => r.time), ['0900']);
  assert.equal(f.sheets['pp:data'].STAGE.length, 1);
  assert.equal(f.sheets.pp.IMPORTS.find((r) => r.import_id === importId).state, 'staging');
  assert.equal(f.svc.props.get('PP_SYNC_LEASE'), null); // lease released
  assert.equal(commit(f, t, importId).ok, true); // fits again
});

test('chunk retry with an old seq writes nothing; a gap is refused', () => {
  const f = fake(); const t = staff(f);
  const b = begin(f, t, { kind: 'visits', rowCount: 2, ranges: [{ from: '2026-10-01', to: '2026-10-31' }] });
  const id = b.data.importId;
  assert.deepEqual(chunk(f, t, id, 0, [raw()]).data, { received: 1 });
  assert.deepEqual(chunk(f, t, id, 0, [raw({ time: '1000' })]).data, { received: 1 }); // retry: ignored
  assert.equal(f.sheets['pp:data'].STAGE.length, 1);
  const gap = chunk(f, t, id, 5, [raw({ time: '1000' })]);
  assert.equal(gap.ok, false);
  assert.equal(gap.error.code, 'INVALID_INPUT');
  assert.equal(gap.error.message, 'ชุดข้อมูลขาดช่วง เริ่มนำเข้าใหม่');
  assert.deepEqual(chunk(f, t, id, 1, [raw({ time: '1000' })]).data, { received: 2 });
  assert.equal(f.sheets['pp:data'].STAGE.length, 2);
  const over = chunk(f, t, id, 2, [raw({ time: '1100' })]);
  assert.equal(over.ok, false);
});

test('preview before every row arrived is refused', () => {
  const f = fake(); const t = staff(f);
  const b = begin(f, t, { kind: 'visits', rowCount: 3, ranges: [{ from: '2026-10-01', to: '2026-10-31' }] });
  chunk(f, t, b.data.importId, 0, [raw()]);
  const p = preview(f, t, b.data.importId);
  assert.equal(p.ok, false);
  assert.equal(p.error.code, 'INVALID_INPUT');
});

test('another user cannot chunk or commit', () => {
  const f = fake(); const t = staff(f); const a = loginAs(f, G, 'ADMIN');
  const b = begin(f, t, { kind: 'visits', rowCount: 1, ranges: [{ from: '2026-10-01', to: '2026-10-31' }] });
  const id = b.data.importId;
  const c = chunk(f, a, id, 0, [raw()]);
  assert.equal(c.ok, false);
  assert.equal(c.error.message, 'การนำเข้านี้เป็นของผู้ใช้อื่น');
  chunk(f, t, id, 0, [raw()]);
  const m = commit(f, a, id);
  assert.equal(m.ok, false);
  assert.equal(m.error.message, 'การนำเข้านี้เป็นของผู้ใช้อื่น');
  assert.equal(preview(f, a, id).ok, false);
  assert.equal(call(f, G, a, 'pp.import.cancel', { importId: id }).ok, false);
  assert.equal(commit(f, t, id).ok, true);
});

test('bad row cites row number and column name only', () => {
  const f = fake(); const t = staff(f);
  const b = begin(f, t, { kind: 'visits', rowCount: 2, ranges: [{ from: '2026-10-01', to: '2026-10-31' }] });
  const bad = chunk(f, t, b.data.importId, 0, [raw(), raw({ hn: 'บ ad hn!', date: '2026-10-05' })]);
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'INVALID_INPUT');
  assert.match(bad.error.message, /^แถวที่ \d+: .+ ไม่ถูกต้อง$/);
  assert.equal(bad.error.message, 'แถวที่ 2: HN ไม่ถูกต้อง');
  assert.equal(bad.error.message.includes('990000301'), false);
  assert.equal(f.sheets['pp:data'].STAGE.length, 0);
  for (const [o, col] of [[{ date: '2026-02-30' }, 'วันที่รับบริการ'], [{ time: '2460' }, 'เวลา'], [{ vn: '' }, 'Visit No.'], [{ lmp: '10/10/2026' }, 'LMP'],
    [{ fp_drugs: [{ name: 'x', qty: -1 }] }, 'รายการยา / เวชภัณฑ์']]) {
    const r = chunk(f, t, b.data.importId, 0, [raw(o)]);
    assert.equal(r.error.message, 'แถวที่ 1: ' + col + ' ไม่ถูกต้อง');
  }
});

test('ppVisitIn_ takes up to PP_IMPORT_FP_MAX (30) drug entries; one more refuses the row', () => {
  assert.equal(ev('PP_IMPORT_FP_MAX'), 30);
  const drugs = (n) => Array.from({ length: n }, () => ({ name: 'DMPA', qty: 1 }));
  assert.equal(JSON.parse(G.ppVisitIn_(raw({ fp_drugs: drugs(30) }), 1).fp_drugs).length, 30);
  assert.throws(() => G.ppVisitIn_(raw({ fp_drugs: drugs(31) }), 1), (e) => e.message === 'INVALID_INPUT: แถวที่ 1: รายการยา / เวชภัณฑ์ ไม่ถูกต้อง');
});

test('ppVisitIn_ shapes the stored row; ppStmIn_ converts like the old parser', () => {
  const v = plain(G.ppVisitIn_(raw({ fp_drugs: [{ name: 'DMPA', qty: 1 }], fp_charge: true, labs: 'x'.repeat(9000), pdx: ' Z340 ' }), 1));
  assert.deepEqual(Object.keys(v), plain(ev('PP_VISIT_COLUMNS')));
  assert.equal(v.fp_charge, 'Y');
  assert.equal(v.fp_drugs, JSON.stringify([{ name: 'DMPA', qty: 1 }]));
  assert.equal(v.labs.length, 8000);
  assert.equal(v.pdx, 'Z340');
  assert.equal(v.fy, 2570);
  assert.equal(G.ppVisitIn_(raw({ fp_charge: false }), 1).fp_charge, '');
  // charge names: a list as sent (null or absent = the file has no charges column → '' = BH labels stand alone)
  assert.equal(G.ppVisitIn_(raw({ pp_bill: ['66 ค่าบริการดูเเลการฝากครรภ์'] }), 1).pp_bill, JSON.stringify(['66 ค่าบริการดูเเลการฝากครรภ์']));
  assert.equal(G.ppVisitIn_(raw({ pp_bill: [] }), 1).pp_bill, '[]');
  assert.equal(G.ppVisitIn_(raw({ pp_bill: null }), 1).pp_bill, '');
  assert.equal(G.ppVisitIn_(raw(), 1).pp_bill, '');
  const billBad = 'INVALID_INPUT: แถวที่ 1: รายการค่าใช้จ่ายทั่วไป / อุปกรณ์ และอวัยวะเทียมในการบำบัดโรค ไม่ถูกต้อง';
  for (const b of ['x', [1], ['x'.repeat(201)], Array(31).fill('x'), {}]) assert.throws(() => G.ppVisitIn_(raw({ pp_bill: b }), 1), (e) => e.message === billBad, JSON.stringify(b));
  assert.equal(JSON.parse(G.ppVisitIn_(raw({ pp_bill: Array(30).fill('x') }), 1).pp_bill).length, 30);
  const E = G.ppEngineBuild_({ fy: 2570, nowMs: 0, prices: [] });
  const s = plain(G.ppStmIn_(E, sraw({ tran: 12.0, seq: '9.0' }), 1));
  assert.deepEqual(Object.keys(s), plain(ev('PP_STMROW_COLUMNS')));
  assert.equal(s.tran, '12');
  assert.equal(s.seq, '9');
  assert.equal(s.pp_paid, 360);
  assert.equal(s.fy, 2570);
  assert.equal(s.stm_key, E.statementNaturalKey(s));
  assert.equal(G.ppStmIn_(E, sraw({ hn: '', pid: '' }), 1), null);
});

test('begin validates kind, rowCount, ranges and file names', () => {
  const f = fake(); const t = staff(f);
  const r = [{ from: '2026-10-01', to: '2026-10-31' }];
  assert.equal(begin(f, t, { kind: 'x', rowCount: 1 }).ok, false);
  assert.equal(begin(f, t, { kind: 'statement', rowCount: 0 }).ok, false);
  assert.equal(begin(f, t, { kind: 'visits', rowCount: 30001, ranges: r }).ok, false);
  assert.equal(begin(f, t, { kind: 'visits', rowCount: 1, ranges: [{ from: '2026-11-01', to: '2026-10-01' }] }).ok, false);
  assert.equal(begin(f, t, { kind: 'visits', rowCount: 1, ranges: [{ from: '2026-02-30', to: '2026-03-01' }] }).ok, false);
  assert.equal(begin(f, t, { kind: 'visits', rowCount: 0 }).ok, false); // zero rows need a range
  assert.equal(begin(f, t, { kind: 'visits', rowCount: 1, ranges: r, fileNames: [] }).ok, false);
  assert.equal(chunk(f, t, begin(f, t, { kind: 'visits', rowCount: 1, ranges: r }).data.importId, 0, []).ok, false);
});

test('begin refuses more than 30,000 rows with words that say how to split the file; 30,000 go through', () => {
  const f = fake(); const t = staff(f);
  const r = [{ from: '2026-10-01', to: '2026-10-31' }];
  const stm = begin(f, t, { kind: 'statement', rowCount: 30001 });
  assert.equal(stm.error.code, 'INVALID_INPUT');
  assert.equal(stm.error.message, 'นำเข้า Statement ได้ครั้งละไม่เกิน 30,000 แถว ให้แบ่งไฟล์ STM เป็นหลายรอบ (ประมาณ 3 เดือนต่อรอบ)');
  const vis = begin(f, t, { kind: 'visits', rowCount: 30001, ranges: r });
  assert.equal(vis.error.code, 'INVALID_INPUT');
  assert.equal(vis.error.message, 'นำเข้าครั้งบริการได้ครั้งละไม่เกิน 30,000 แถว ให้แบ่งไฟล์ HOSxP เป็นหลายรอบ');
  // a count that is not a whole number, or under the least, keeps the range words
  assert.equal(begin(f, t, { kind: 'statement', rowCount: 0 }).error.message, 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000');
  assert.equal(begin(f, t, { kind: 'visits', rowCount: 1.5, ranges: r }).error.message, 'จำนวนแถวต้องอยู่ระหว่าง 0 ถึง 30000');
  assert.equal(begin(f, t, { kind: 'statement', rowCount: 30000 }).ok, true);
});

test('begin clears the stage of finished, cancelled and stale imports', () => {
  const f = fake(); const t = staff(f);
  const a = stageVisits(f, t, [raw()], [{ from: '2026-10-01', to: '2026-10-31' }]);
  assert.equal(call(f, G, t, 'pp.import.cancel', { importId: a.importId }).data.cancelled, true);
  assert.equal(f.sheets['pp:data'].STAGE.length, 0);
  assert.equal(f.sheets.pp.IMPORTS.find((r) => r.import_id === a.importId).state, 'cancelled');
  // a staging import older than PP_STAGE_MAX_AGE_MS is dropped by the next begin
  const old = fake({ now: '2026-12-10T10:00:00+07:00' }); const to = staff(old);
  const s = stageVisits(old, to, [raw()], [{ from: '2026-10-01', to: '2026-10-31' }]);
  assert.equal(old.sheets['pp:data'].STAGE.length, 1);
  old.sheets.pp.IMPORTS.find((r) => r.import_id === s.importId).began_at = '2026-12-01T10:00:00+07:00';
  begin(old, to, { kind: 'statement', rowCount: 1 });
  assert.equal(old.sheets['pp:data'].STAGE.length, 0);
  assert.equal(old.sheets.pp.IMPORTS.find((r) => r.import_id === s.importId).state, 'cancelled');
  // a live staging import of the same user survives
  const live = stageVisits(f, t, [raw()], [{ from: '2026-10-01', to: '2026-10-31' }]);
  begin(f, t, { kind: 'statement', rowCount: 1 });
  assert.equal(f.sheets['pp:data'].STAGE.length, 1);
  assert.ok(live.importId);
});

test('imports.list: committed only, newest first, fy filter and limit', () => {
  const f = fake(); const t = staff(f);
  const r = [{ from: '2026-09-01', to: '2026-10-31' }];
  const a = stageVisits(f, t, [raw({ date: '2026-10-05' })], r); commit(f, t, a.importId);
  const b = stageVisits(f, t, [raw({ date: '2026-09-05' })], r); commit(f, t, b.importId);
  stageVisits(f, t, [raw()], r); // left staging
  const all = call(f, G, t, 'pp.imports.list', {}).data.rows;
  assert.deepEqual(all.map((x) => x.importId), [b.importId, a.importId]);
  assert.equal(all[0].kind, 'visits');
  assert.deepEqual(all[0].fileNames, ['v.xls']);
  assert.equal(all[0].by.length > 0, true);
  assert.deepEqual(call(f, G, t, 'pp.imports.list', { fy: 2569 }).data.rows.map((x) => x.importId), [b.importId]);
  assert.equal(call(f, G, t, 'pp.imports.list', { limit: 1 }).data.rows.length, 1);
  assert.equal(call(f, G, t, 'pp.imports.list', { limit: 31 }).ok, false);
});

test('VIEWER and AUDITOR get FORBIDDEN; CLAIM_STAFF and ADMIN may import', () => {
  const f = fake();
  const acts = ['pp.import.begin', 'pp.import.chunk', 'pp.import.preview', 'pp.import.commit', 'pp.import.cancel', 'pp.imports.list'];
  for (const role of ['VIEWER', 'AUDITOR']) {
    const t = loginAs(f, G, role);
    for (const a of acts) assert.equal(call(f, G, t, a, {}).error.code, 'FORBIDDEN', role + ' ' + a);
  }
  for (const role of ['CLAIM_STAFF', 'ADMIN']) {
    const t = loginAs(f, G, role);
    assert.equal(begin(f, t, { kind: 'statement', rowCount: 1 }).ok, true, role);
  }
});

test('no PII in results, IMPORTS, AUDIT', () => {
  const f = fake(); const t = staff(f);
  const out = [];
  const v = stageVisits(f, t, [raw(), raw({ time: '1000' })], [{ from: '2026-10-01', to: '2026-10-31' }]);
  out.push(v.pv, commit(f, t, v.importId));
  const s = stageStm(f, t, [sraw(), sraw({ date: '' })]);
  out.push(s.pv, commit(f, t, s.importId), call(f, G, t, 'pp.imports.list', {}));
  out.push(chunk(f, t, begin(f, t, { kind: 'visits', rowCount: 1, ranges: [{ from: '2026-10-01', to: '2026-10-31' }] }).data.importId, 0, [raw({ hn: 'bad hn' })]));
  assertNoPpPii([out, f.sheets.pp.IMPORTS, f.sheets.core.AUDIT]);
  assert.ok(f.sheets.core.AUDIT.some((r) => r.action === 'pp.import'));
});

test('preview from/to is the replaced span per FY, clipped to the FY', () => {
  const f = fake(); const t = staff(f);
  const { pv } = stageVisits(f, t, [raw({ date: '2026-09-30' }), raw({ date: '2026-10-01' })], [{ from: '2026-09-15', to: '2026-10-15' }]);
  assert.deepEqual(pv.data.byFy.map((r) => [r.fy, r.from, r.to]), [[2569, '2026-09-15', '2026-09-30'], [2570, '2026-10-01', '2026-10-15']]);
});

test('begin refuses a range longer than 366 days; a chunk refuses a visit dated outside the ranges', () => {
  const f = fake(); const t = staff(f);
  const long = begin(f, t, { kind: 'visits', rowCount: 1, ranges: [{ from: '2025-01-01', to: '2026-01-03' }] });
  assert.equal(long.ok, false);
  assert.equal(long.error.message, 'ช่วงวันที่ของไฟล์ยาวเกิน 366 วัน');
  assert.equal(begin(f, t, { kind: 'visits', rowCount: 1, ranges: [{ from: '2025-01-01', to: '2026-01-02' }] }).ok, true);
  const b = begin(f, t, { kind: 'visits', rowCount: 2, ranges: [{ from: '2026-10-01', to: '2026-10-31' }] });
  const out = chunk(f, t, b.data.importId, 0, [raw(), raw({ date: '2026-11-01' })]);
  assert.equal(out.ok, false);
  assert.equal(out.error.message, 'แถวที่ 2: วันที่รับบริการ ไม่ถูกต้อง');
  assert.equal(f.sheets['pp:data'].STAGE.length, 0);
});

test('cancel or begin of another import between two chunks keeps this import complete', () => {
  const f = fake(); const t = staff(f); const a = loginAs(f, G, 'ADMIN');
  const r = [{ from: '2026-10-01', to: '2026-10-31' }];
  const A = begin(f, a, { kind: 'visits', rowCount: 1, ranges: r }).data.importId;
  chunk(f, a, A, 0, [raw({ hn: '990000302' })]);
  const B = begin(f, t, { kind: 'visits', rowCount: 2, ranges: r }).data.importId;
  assert.equal(chunk(f, t, B, 0, [raw()]).ok, true);
  assert.equal(call(f, G, a, 'pp.import.cancel', { importId: A }).ok, true);
  assert.equal(begin(f, a, { kind: 'statement', rowCount: 1 }).ok, true);
  assert.equal(chunk(f, t, B, 1, [raw({ time: '1000' })]).ok, true);
  assert.equal(preview(f, t, B).data.rows, 2);
  assert.equal(commit(f, t, B).ok, true);
  assert.equal(stored(f, 'VISITS', 2570).length, 2);
});

test('a commit retried after success returns the stored result and writes nothing', () => {
  const f = fake(); const t = staff(f); const a = loginAs(f, G, 'ADMIN');
  const { importId } = stageVisits(f, t, [raw()], [{ from: '2026-10-01', to: '2026-10-31' }]);
  const c1 = commit(f, t, importId);
  const audits = f.sheets.core.AUDIT.length, data = JSON.stringify(f.sheets['pp:data']);
  const c2 = commit(f, t, importId);
  assert.deepEqual(c2.data, { fys: c1.data.fys, replay: true });
  assert.equal(f.sheets.core.AUDIT.length, audits);
  assert.equal(JSON.stringify(f.sheets['pp:data']), data);
  assert.equal(commit(f, a, importId).error.message, 'การนำเข้านี้เป็นของผู้ใช้อื่น');
});

// --- PR #61 deferred items ---

const R = [{ from: '2026-10-01', to: '2026-10-31' }];
const importRow = (f, id) => f.sheets.pp.IMPORTS.find((r) => r.import_id === id);
// Swaps f.svc.store for one whose stores pass through hook(db, store); returns the undo.
const wrapStore = (f, hook) => {
  const store = f.svc.store;
  f.svc.store = (db) => hook(db, store.call(f.svc, db));
  return () => { f.svc.store = store; };
};

test('chunks never read STAGE: the count of staged rows rides on the IMPORTS row', () => {
  const f = fake(); const t = staff(f);
  const id = begin(f, t, { kind: 'visits', rowCount: 3, ranges: R }).data.importId;
  assert.equal(importRow(f, id).rows_added, '0');
  let reads = 0;
  const undo = wrapStore(f, (db, s) => (db === 'pp:data' ? { ...s, read: (n) => { if (n === 'STAGE') reads++; return s.read(n); } } : s));
  try {
    ['0900', '1000', '1100'].forEach((time, seq) => assert.equal(chunk(f, t, id, seq, [raw({ time })]).ok, true));
  } finally { undo(); }
  assert.equal(reads, 0);
  assert.equal(importRow(f, id).rows_added, '3');
  assert.deepEqual(f.sheets['pp:data'].STAGE.map((r) => r.i), ['0', '1', '2']);
  assert.equal(preview(f, t, id).data.rows, 3);
});

test('a chunk whose counters were not saved is sent again: its rows count once', () => {
  const f = fake(); const t = staff(f);
  const id = begin(f, t, { kind: 'visits', rowCount: 2, ranges: R }).data.importId;
  const rows = [raw(), raw({ time: '1000' })];
  f.failUpdate.add('IMPORTS');
  const c = chunk(f, t, id, 0, rows);
  f.failUpdate.delete('IMPORTS');
  assert.equal(c.ok, false);
  assert.equal(c.error.code, 'INTERNAL');
  assert.deepEqual(chunk(f, t, id, 0, rows).data, { received: 1 });
  assert.equal(f.sheets['pp:data'].STAGE.length, 4); // the first copy is still in the sheet
  const pv = preview(f, t, id);
  assert.equal(pv.ok, true, JSON.stringify(pv));
  assert.equal(pv.data.rows, 2);
  assert.deepEqual(commit(f, t, id).data.fys, [{ fy: 2570, rows: 2, added: 2, replaced: 0, dup: 0, pp: 0 }]);
});

test('an import begun before the staged count was kept is counted from STAGE', () => {
  const f = fake(); const t = staff(f);
  const id = begin(f, t, { kind: 'visits', rowCount: 2, ranges: R }).data.importId;
  chunk(f, t, id, 0, [raw()]);
  importRow(f, id).rows_added = '';
  assert.equal(chunk(f, t, id, 1, [raw({ time: '1000' })]).ok, true);
  assert.deepEqual(f.sheets['pp:data'].STAGE.map((r) => r.i), ['0', '1']);
  assert.equal(preview(f, t, id).data.rows, 2);
});

test('finishing one import while another stages leaves STAGE alone; the last one to finish empties it', () => {
  const f = fake(); const t = staff(f); const a = loginAs(f, G, 'ADMIN');
  const A = begin(f, a, { kind: 'visits', rowCount: 1, ranges: R }).data.importId;
  chunk(f, a, A, 0, [raw({ hn: '990000302' })]);
  const B = begin(f, t, { kind: 'visits', rowCount: 1, ranges: R }).data.importId;
  chunk(f, t, B, 0, [raw()]);
  const from = f.appendLog.length;
  assert.equal(call(f, G, a, 'pp.import.cancel', { importId: A }).ok, true);
  assert.equal(f.appendLog.slice(from).filter((e) => e.sheet === 'STAGE').length, 0);
  assert.equal(f.sheets['pp:data'].STAGE.length, 2);
  // a begin while B stages keeps the rows too
  const C = begin(f, a, { kind: 'statement', rowCount: 1 }).data.importId;
  assert.equal(f.sheets['pp:data'].STAGE.length, 2);
  assert.equal(call(f, G, a, 'pp.import.cancel', { importId: C }).ok, true);
  assert.equal(commit(f, t, B).ok, true);
  assert.equal(f.sheets['pp:data'].STAGE.length, 0);
  assert.equal(f.appendLog.filter((e) => e.sheet === 'STAGE' && !e.held).length, 0); // every STAGE write under the lock
});

test('a preview with more rows staged than announced says so (not "ยังไม่ครบ")', () => {
  const f = fake(); const t = staff(f);
  const { importId } = stageVisits(f, t, [raw()], R);
  f.sheets['pp:data'].STAGE.push({ import_id: importId, i: '1', data: JSON.stringify(G.ppVisitIn_(raw({ time: '1000' }), 2)) });
  const p = preview(f, t, importId);
  assert.equal(p.ok, false);
  assert.equal(p.error.message, 'จำนวนแถวที่ส่งมาเกินจำนวนที่แจ้งไว้ กรุณานำเข้าใหม่');
});

// The IMPORTS update that marks the import committed reports "no row matched" once: a failure after the data flipped.
const failCommitMarkOnce = (f) => {
  let failed = false;
  return wrapStore(f, (db, s) => (db !== 'pp' ? s : {
    ...s,
    update: (sheet, keyCol, key, patch) => {
      if (!failed && sheet === 'IMPORTS' && patch.state === 'committed') { failed = true; return false; }
      return s.update(sheet, keyCol, key, patch);
    },
  }));
};

test('a visits commit that failed after its data flipped finishes on retry with the counts of the first try', () => {
  const f = fake(); const t = staff(f);
  seedPpData(f, G, { visits: [visit({ hn: '990000399', time: '0800' })] });
  const { importId } = stageVisits(f, t, [raw(), raw({ time: '1000' })], R);
  const undo = failCommitMarkOnce(f);
  let first;
  try { first = commit(f, t, importId); } finally { undo(); }
  assert.equal(first.ok, false);
  assert.equal(first.error.code, 'INTERNAL');
  assert.equal(importRow(f, importId).state, 'staging');
  assert.equal(stored(f, 'VISITS', 2570).length, 2); // flipped: the import's rows replaced the stored one
  const again = commit(f, t, importId);
  assert.equal(again.ok, true, JSON.stringify(again));
  assert.deepEqual(again.data.fys, [{ fy: 2570, rows: 2, added: 2, replaced: 1, dup: 0, pp: 0 }]);
  assert.equal(stored(f, 'VISITS', 2570).length, 2);
  const imp = importRow(f, importId);
  assert.deepEqual([imp.state, imp.rows_added, imp.rows_replaced], ['committed', '2', '1']);
});

test('a Statement commit that failed after its data flipped finishes on retry: its rows are added, not repeats', () => {
  const f = fake(); const t = staff(f);
  const { importId } = stageStm(f, t, [sraw(), sraw({ tran: 1002.0 })]);
  const undo = failCommitMarkOnce(f);
  try { assert.equal(commit(f, t, importId).ok, false); } finally { undo(); }
  const again = commit(f, t, importId);
  assert.equal(again.ok, true, JSON.stringify(again));
  assert.deepEqual(again.data.fys, [{ fy: 2570, rows: 2, added: 2, replaced: 0, dup: 0, pp: 720 }]);
  assert.equal(stored(f, 'STMROWS', 2570).length, 2);
});

test('a commit that failed before the flip plans again on retry', () => {
  const f = fake(); const t = staff(f);
  const { importId } = stageVisits(f, t, [raw()], R);
  f.failUpdate.add('IMPORTS'); // the result saved before the flip cannot be written
  const first = commit(f, t, importId);
  f.failUpdate.delete('IMPORTS');
  assert.equal(first.ok, false);
  assert.equal(stored(f, 'VISITS', 2570).length, 0); // nothing flipped
  assert.deepEqual(commit(f, t, importId).data.fys, [{ fy: 2570, rows: 1, added: 1, replaced: 0, dup: 0, pp: 0 }]);
});

test('cancel while a commit of the same import holds the lease is refused; the import stays', () => {
  const f = fake(); const t = staff(f);
  const { importId } = stageVisits(f, t, [raw()], R);
  assert.equal(G.ppSyncTakeLease_(f.svc, 0, importId), true);
  const c = call(f, G, t, 'pp.import.cancel', { importId });
  assert.equal(c.ok, false);
  assert.equal(c.error.code, 'CONFLICT');
  assert.equal(importRow(f, importId).state, 'staging');
  G.ppSyncReleaseLease_(f.svc, importId);
  assert.equal(call(f, G, t, 'pp.import.cancel', { importId }).ok, true);
  assert.equal(importRow(f, importId).state, 'cancelled');
});

test('Statement text cells are cut: the name to 200 characters, the others to 100', () => {
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] });
  const reps = Array.from({ length: 20 }, (_, i) => '6900000000' + String(10 + i)).join(',');
  const long = { name: 'ก'.repeat(300), maininscl: 'U'.repeat(300), source: 'S'.repeat(300), ppCol: 'P'.repeat(300), rep: reps, tran: '7'.repeat(300), seq: '8'.repeat(300) };
  const s = plain(G.ppStmIn_(E, sraw(long), 1));
  assert.equal(s.name.length, 200);
  ['maininscl', 'source', 'pp_col', 'tran', 'seq'].forEach((k) => assert.equal(s[k].length, 100, k));
  // a long REP list keeps whole numbers: 7 of 12 digits and their commas fit in 100
  assert.equal(s.rep, reps.split(',').slice(0, 7).join(','));
  assert.equal(s.stm_key, E.statementNaturalKey(s));
});

test('a visits import of more than 20 files (date ranges) says how to split it', () => {
  const f = fake(); const t = staff(f);
  const day = (i) => '2026-10-' + String(i + 1).padStart(2, '0');
  const ranges = Array.from({ length: 21 }, (_, i) => ({ from: day(i), to: day(i) }));
  const b = begin(f, t, { kind: 'visits', rowCount: 1, ranges });
  assert.equal(b.ok, false);
  assert.equal(b.error.message, 'ส่งไฟล์ HOSxP เข้า PP ได้ครั้งละไม่เกิน 20 ไฟล์ ให้แบ่งนำเข้าเป็นหลายรอบ');
  assert.equal(begin(f, t, { kind: 'visits', rowCount: 1, ranges: ranges.slice(0, 20) }).ok, true);
});
