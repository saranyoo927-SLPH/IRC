import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { visit, stmRow, seedPpData } from '../helpers/pp-data.js';

const { ctx: G, ev } = loadGas();
const fake = (o) => makeFakeSvc({ gas: G, ...o });
const setting = (f, key) => (f.sheets.pp.SETTINGS.find((r) => r.key === key) || {}).value;

test('test helpers return exactly the store columns, in order', () => {
  assert.deepEqual(Object.keys(visit({})), plain(ev('PP_VISIT_COLUMNS')));
  assert.deepEqual(Object.keys(stmRow({})), plain(ev('PP_STMROW_COLUMNS')));
  assert.equal(stmRow({}).stm_key, G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] }).statementNaturalKey(stmRow({})));
  assert.equal(stmRow({}).fy, 2570); // 2026-10-05 is in FY 2570
});
test('first write goes to A, second to B, pointer flips once, old slot emptied', () => {
  const f = fake();
  G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [visit({})] }], 'claim1');
  assert.equal(G.ppDataOf_(G.ppSettings_(f.svc), 2570).visits, 'A');
  const res = plain(G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [visit({}), visit({ time: '1000' })] }], 'claim1'));
  assert.deepEqual(res, [{ kind: 'VISITS', fy: 2570, slot: 'B', rows: 2 }]);
  const d = plain(G.ppDataOf_(G.ppSettings_(f.svc), 2570));
  assert.deepEqual([d.visits, d.visitsN, d.months['2026-10']], ['B', 2, 2]);
  assert.equal(f.sheets['pp:data'].VISITS_2570_A.length, 0);
  assert.equal(G.ppReadData_(f.svc, 'VISITS', 2570).length, 2);
});
test('a Statement-only write keeps the visits pointer and months', () => {
  const f = fake();
  seedPpData(f, G, { visits: [visit({}), visit({ time: '1000', date: '2026-11-02' })] });
  const before = plain(G.ppDataOf_(G.ppSettings_(f.svc), 2570));
  seedPpData(f, G, { stm: [stmRow({})] });
  const d = plain(G.ppDataOf_(G.ppSettings_(f.svc), 2570));
  assert.deepEqual([d.visits, d.visitsN, d.stm, d.stmN], ['A', 2, 'A', 1]);
  assert.deepEqual(d.months, before.months);
  assert.deepEqual(d.months, { '2026-10': 1, '2026-11': 1 });
  assert.equal(G.ppReadData_(f.svc, 'STMROWS', 2570).length, 1);
});
test('writes for two FYs set both pointers; unwritten FY reads as empty', () => {
  const f = fake();
  seedPpData(f, G, { visits: [visit({}), visit({ date: '2026-08-01' })] });
  assert.equal(G.ppDataOf_(G.ppSettings_(f.svc), 2570).visitsN, 1);
  assert.equal(G.ppDataOf_(G.ppSettings_(f.svc), 2569).visitsN, 1);
  assert.deepEqual(plain(G.ppReadData_(f.svc, 'VISITS', 2571)), []);
  assert.deepEqual(plain(G.ppDataOf_({}, 2571)), { visits: '', stm: '', visitsN: 0, stmN: 0, months: {}, at: '', import: '' });
});
test('one commit of several FYs and kinds saves SETTINGS once, every pointer naming the import', () => {
  const f = fake();
  const real = G.ppSetSettings_;
  const calls = [];
  G.ppSetSettings_ = (svc, map, user) => { calls.push(Object.keys(map).sort()); return real(svc, map, user); };
  try {
    G.ppDataCommitWrites_(f.svc, [
      { kind: 'VISITS', fy: 2569, rows: [visit({ date: '2026-08-01' })] },
      { kind: 'VISITS', fy: 2570, rows: [visit({})] },
      { kind: 'STMROWS', fy: 2570, rows: [stmRow({})] },
    ], 'claim1', 'imp-1');
  } finally { G.ppSetSettings_ = real; }
  assert.deepEqual(calls, [['data.2569', 'data.2570']]);
  assert.deepEqual([2569, 2570].map((fy) => G.ppDataOf_(G.ppSettings_(f.svc), fy).import), ['imp-1', 'imp-1']);
  // a write without an import id (a test seed) names none
  G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [visit({})] }], 'claim1');
  assert.equal(G.ppDataOf_(G.ppSettings_(f.svc), 2570).import, '');
});
test('cell limit refuses before any write', () => {
  const f = fake({ cellCountOverride: 9999990 });
  assert.throws(() => G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [visit({})] }], 'claim1'),
    (e) => e.apiCode === 'CONFLICT' && e.apiMessage === 'ที่เก็บข้อมูล PP ใกล้เต็ม แจ้งผู้ดูแลระบบ');
  assert.equal(setting(f, 'data.2570'), undefined);
  assert.equal(f.sheets['pp:data'].VISITS_2570_A, undefined);
});
test('a failed slot write leaves the old pointer and rows', () => {
  const f = fake();
  G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [visit({})] }], 'claim1');
  const pointer = setting(f, 'data.2570');
  f.failAppend.add('VISITS_2570_B');
  assert.throws(() => G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [visit({}), visit({ time: '1000' })] }], 'claim1'), /writeAll failed/);
  assert.equal(setting(f, 'data.2570'), pointer);
  assert.equal(G.ppReadData_(f.svc, 'VISITS', 2570).length, 1);
});
test('a failed clear of the old slot does not fail the commit', () => {
  const f = fake();
  G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [visit({})] }], 'claim1');
  f.failAppend.add('VISITS_2570_A');
  const res = plain(G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2570, rows: [visit({}), visit({ time: '1000' })] }], 'claim1'));
  assert.equal(res[0].slot, 'B');
  assert.equal(G.ppDataOf_(G.ppSettings_(f.svc), 2570).visits, 'B');
});
test('ppDataFys_ lists FYs that hold visits or statement rows', () => {
  const f = fake();
  seedPpData(f, G, { visits: [visit({ date: '2026-08-01' })], stm: [stmRow({ date: '2027-01-05' })] });
  G.ppSetSettings_(f.svc, { 'data.2571': JSON.stringify({ visits: '', stm: '', visitsN: 0, stmN: 0, months: {}, at: '' }), 'data.x': 'junk', other: '1' }, 'u');
  assert.deepEqual(plain(G.ppDataFys_(G.ppSettings_(f.svc))), [2569, 2570]);
});
test('ppDataOf_ survives a broken pointer', () => {
  assert.equal(G.ppDataOf_({ 'data.2570': '{nope' }, 2570).visitsN, 0);
});
test('store pp:data holds the IRC-PP-DATA schema and has no lock', () => {
  const f = fake();
  assert.deepEqual(Object.keys(f.sheets['pp:data']), ['STAGE']);
  f.svc.store('pp:data').append('STAGE', [{ import_id: 'I1', i: '0', data: '[]' }]);
  assert.deepEqual(f.appendLog.at(-1), { sheet: 'STAGE', depth: 0, held: false });
  assert.deepEqual(plain(ev('SCHEMA.ppdata')), { STAGE: ['import_id', 'i', 'data'] });
});
