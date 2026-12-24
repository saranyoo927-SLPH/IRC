import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeSheetsStub } from '../helpers/sheets-stub.js';

function boot() {
  const stub = makeSheetsStub();
  const { ctx: G, ev } = loadGas({ SpreadsheetApp: stub.SpreadsheetApp });
  return { stub, G, ev };
}
function bookWith(stub, G, sheets) {
  const ss = stub.SpreadsheetApp.create('t');
  const tmp = ss.getSheets()[0];
  Object.entries(sheets).forEach(([n, cols]) => G.createSheetWithHeader_(ss, n, cols));
  ss.deleteSheet(tmp);
  return ss;
}

test('createSheetWithHeader_ widens a 26-column sheet for a 33-column schema', () => {
  const { stub, G, ev } = boot();
  const cols = plain(ev('SCHEMA.dmis.REPS'));
  assert.equal(cols.length, 33);
  const ss = stub.SpreadsheetApp.create('t');
  const sh = G.createSheetWithHeader_(ss, 'REPS', cols);
  assert.equal(sh.getMaxColumns(), 33);
  assert.deepEqual(sh.getRange(1, 1, 1, 33).getDisplayValues()[0], cols);
  assert.equal(sh.frozen, 1);
  const fmt = stub.calls.find((c) => c.op === 'setNumberFormat');
  assert.equal(fmt.nc, 33); assert.equal(fmt.f, '@');
});

test('makeSheetStore_ ensureSheet: 33 columns, true then false', () => {
  const { stub, G, ev } = boot();
  const ss = bookWith(stub, G, { A: ['x'] });
  const st = G.makeSheetStore_(ss.getId());
  const cols = plain(ev('SCHEMA.dmis.REPS'));
  assert.equal(st.ensureSheet('REPS', cols), true);
  assert.equal(st.ensureSheet('REPS', cols), false);
  assert.equal(ss.getSheetByName('REPS').getMaxColumns(), 33);
  assert.deepEqual(plain(st.read('REPS')), []);
});

test('makeSheetStore_ append grows rows and sets @ before setValues', () => {
  const { stub, G } = boot();
  const ss = bookWith(stub, G, { T: ['a', 'b'] });
  const st = G.makeSheetStore_(ss.getId());
  const sh = ss.getSheetByName('T');
  const rows = Array.from({ length: 1200 }, (_, i) => ({ a: '00' + i, b: '=x' }));
  stub.calls.length = 0;
  st.append('T', rows);
  assert.ok(sh.getMaxRows() >= 1201);
  const ix = stub.calls.map((c) => c.op);
  assert.ok(ix.indexOf('insertRowsAfter') < ix.indexOf('setNumberFormat'));
  assert.ok(ix.indexOf('setNumberFormat') < ix.indexOf('setValues'));
  assert.equal(stub.calls.find((c) => c.op === 'setValues').formatsAt, '@');
  const back = st.read('T');
  assert.equal(back.length, 1200); assert.equal(back[0].a, '000'); assert.equal(back[0].b, '=x');
});

test('makeSheetStore_ writeAll grows, shrinks (tail cleared) and clears', () => {
  const { stub, G } = boot();
  const ss = bookWith(stub, G, { T: ['a', 'b'] });
  const st = G.makeSheetStore_(ss.getId());
  const sh = ss.getSheetByName('T');
  st.writeAll('T', Array.from({ length: 1500 }, (_, i) => ({ a: String(i) })));
  assert.equal(st.read('T').length, 1500);
  assert.ok(sh.getMaxRows() >= 1501);
  st.writeAll('T', [{ a: 'p' }, { a: 'q', b: 'r' }]);
  assert.deepEqual(plain(st.read('T')).map((r) => [r.a, r.b]), [['p', ''], ['q', 'r']]);
  assert.equal(sh.getLastRow(), 3);
  stub.calls.length = 0;
  st.writeAll('T', []);
  assert.deepEqual(plain(st.read('T')), []);
  assert.equal(sh.getLastRow(), 1);
  assert.deepEqual(sh.getRange(1, 1, 1, 2).getDisplayValues()[0], ['a', 'b']);
  assert.ok(!stub.calls.some((c) => c.op === 'setValues'));
});

test('makeSheetStore_ fit (opt-in): a new sheet is sized to its schema; writeAll drops surplus rows and columns', () => {
  const { stub, G, ev } = boot();
  const ss = bookWith(stub, G, { A: ['x'] });
  const st = G.makeSheetStore_(ss.getId(), { fit: true });
  const cols = plain(ev('PP_RESULT_COLUMNS.STM'));
  const size = (n) => { const sh = ss.getSheetByName(n); return [sh.getMaxRows(), sh.getMaxColumns()]; };
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ run_id: 'r', stm_id: 's' + i, pp: '=1' }));
  assert.equal(st.ensureSheet('STM_2569_A', cols), true);
  assert.deepEqual(size('STM_2569_A'), [2, cols.length]);
  assert.deepEqual(ss.getSheetByName('STM_2569_A').getRange(1, 1, 1, cols.length).getDisplayValues()[0], cols);
  assert.equal(ss.getSheetByName('STM_2569_A').frozen, 1);
  st.writeAll('STM_2569_A', rows(3));
  assert.deepEqual(size('STM_2569_A'), [4, cols.length]);
  assert.deepEqual(plain(st.read('STM_2569_A')).map((r) => [r.stm_id, r.pp]), [['s0', '=1'], ['s1', '=1'], ['s2', '=1']]);
  st.writeAll('STM_2569_A', rows(1));
  assert.deepEqual(size('STM_2569_A'), [2, cols.length]);
  assert.equal(st.read('STM_2569_A').length, 1);
  st.writeAll('STM_2569_A', []);
  assert.deepEqual(size('STM_2569_A'), [2, cols.length]);
  assert.deepEqual(plain(st.read('STM_2569_A')), []);
  // A slot sheet made before (1000 x 26) is trimmed by its next writeAll.
  G.createSheetWithHeader_(ss, 'STM_2569_B', cols);
  assert.deepEqual(size('STM_2569_B'), [1000, 26]);
  st.writeAll('STM_2569_B', rows(2));
  assert.deepEqual(size('STM_2569_B'), [3, cols.length]);
  assert.equal(st.read('STM_2569_B').length, 2);
  // Without the option a store behaves as before.
  const other = G.makeSheetStore_(ss.getId());
  other.ensureSheet('X', ['a', 'b']);
  other.writeAll('X', [{ a: '1' }]);
  assert.deepEqual(size('X'), [1000, 26]);
});

test('makeSheetStore_ ensureSheet exactHeader: a sheet whose header differs is made again with the given one; a matching one is kept', () => {
  const { stub, G, ev } = boot();
  const ss = bookWith(stub, G, { A: ['x'] });
  const cols = plain(ev('PP_RESULT_COLUMNS.SVC'));
  const old = cols.filter((c) => c !== 'reason' && c !== 'route');
  const size = (n) => { const sh = ss.getSheetByName(n); return [sh.getMaxRows(), sh.getMaxColumns()]; };
  const head = (n) => ss.getSheetByName(n).getRange(1, 1, 1, size(n)[1]).getDisplayValues()[0];
  // A Sheets-era slot (1000 x 26, old header, data rows) and an empty sheet with no header at all.
  G.createSheetWithHeader_(ss, 'SVC_2569_A', old);
  const plainStore = G.makeSheetStore_(ss.getId());
  plainStore.writeAll('SVC_2569_A', [{ run_id: 'r0', svc_id: 's0', status: 'paid' }]);
  ss.insertSheet('SVC_2569_B');
  const st = G.makeSheetStore_(ss.getId(), { fit: true });
  // Without the option the old header stays, as before.
  assert.equal(st.ensureSheet('SVC_2569_A', cols), false);
  assert.deepEqual(head('SVC_2569_A').slice(0, old.length), old);
  assert.equal(st.ensureSheet('SVC_2569_A', cols, { exactHeader: true }), true);
  assert.deepEqual([size('SVC_2569_A'), head('SVC_2569_A')], [[2, cols.length], cols]);
  assert.deepEqual(plain(st.read('SVC_2569_A')), [], 'the old rows go with the old header');
  st.writeAll('SVC_2569_A', [{ run_id: 'r1', svc_id: 's1', reason: 'เหตุผล', route: 'ktb' }]);
  assert.deepEqual(plain(st.read('SVC_2569_A')).map((r) => [r.svc_id, r.reason, r.route]), [['s1', 'เหตุผล', 'ktb']]);
  // The header now matches: kept, rows and all.
  assert.equal(st.ensureSheet('SVC_2569_A', cols, { exactHeader: true }), false);
  assert.equal(st.read('SVC_2569_A').length, 1);
  assert.equal(st.ensureSheet('SVC_2569_B', cols, { exactHeader: true }), true);
  assert.deepEqual(head('SVC_2569_B'), cols);
  assert.equal(ss.getSheetByName('SVC_2569_B').frozen, 1);
});

test('makeSheetStore_ cellCount sums maxRows x maxColumns over sheets', () => {
  const { stub, G } = boot();
  const ss = bookWith(stub, G, { A: ['x'], B: Array.from({ length: 30 }, (_, i) => 'c' + i) });
  const st = G.makeSheetStore_(ss.getId());
  assert.equal(st.cellCount(), 1000 * 26 + 1000 * 30);
});

function fakeProps(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, getProperty: (k) => (m.has(k) ? m.get(k) : null), setProperty: (k, v) => m.set(k, v) };
}

test('provisionSpreadsheet_: fresh file gets schema, loses its default sheet, property saved last', () => {
  const { stub, G, ev } = boot();
  const props = fakeProps();
  const log = [];
  const r = G.provisionSpreadsheet_(props, 'DMIS_SPREADSHEET_ID', 'IRC-DMIS', ev('SCHEMA.dmis'), log);
  assert.deepEqual(r.ss.getSheets().map((s) => s.name), ['REPS', 'CASES', 'CASE_LOG', 'DENY_CODES', 'FUNDS', 'AGG', 'IMPORTS']);
  assert.equal(props.getProperty('DMIS_SPREADSHEET_ID'), r.ss.getId());
  // existing file: nothing deleted, no sheets recreated
  const again = G.provisionSpreadsheet_(props, 'DMIS_SPREADSHEET_ID', 'IRC-DMIS', ev('SCHEMA.dmis'), []);
  assert.deepEqual(plain(again.made), []);
  assert.equal(again.ss.getSheets().length, 7);
});

test('provisionSpreadsheet_: a failure leaves the property unset', () => {
  const { stub, G } = boot();
  const props = fakeProps();
  assert.throws(() => G.provisionSpreadsheet_(props, 'K', 'T', { BAD: null }, []));
  assert.equal(props.getProperty('K'), null);
});

test('seedIfEmpty_ seeds an empty sheet once and never overwrites data', () => {
  const { stub, G, ev } = boot();
  const props = fakeProps();
  const { ss } = G.provisionSpreadsheet_(props, 'K', 'T', ev('SCHEMA.dmis'), []);
  const seed = G.dmisSeedRows_();
  G.seedIfEmpty_(ss, 'FUNDS', seed.FUNDS, []);
  const sh = ss.getSheetByName('FUNDS');
  assert.equal(sh.getLastRow(), 9);
  assert.equal(sh.getRange(2, 1, 1, 8).getDisplayValues()[0][0], 'DCKD');
  sh.getRange(2, 2).setValue('edited');
  G.seedIfEmpty_(ss, 'FUNDS', seed.FUNDS, []);
  assert.equal(sh.getLastRow(), 9);
  assert.equal(sh.getRange(2, 2).getDisplayValues()[0][0], 'edited');
});

test('makeSheetStore_ patchMany patches matched keys, skips unknown columns, one setValues per touched column', () => {
  const { stub, G } = boot();
  const ss = bookWith(stub, G, { CASES: ['case_key', 'comp', 'refs', 'note'] });
  const st = G.makeSheetStore_(ss.getId());
  st.append('CASES', [
    { case_key: 'K1', comp: '1', refs: '', note: 'a' },
    { case_key: 'K2', comp: '=1+1', refs: '', note: 'b' },
    { case_key: 'K3', comp: '3', refs: '', note: 'c' },
  ]);
  stub.calls.length = 0;
  const n = st.patchMany('CASES', 'case_key', { K1: { comp: '5' }, K3: { refs: 'R1', ghost: 'x' }, NOPE: { comp: '1' } });
  assert.equal(n, 2);
  assert.equal(stub.calls.filter((c) => c.op === 'setValues').length, 2);
  const rows = plain(st.read('CASES'));
  assert.deepEqual(rows.map((r) => [r.case_key, r.comp, r.refs, r.note]), [['K1', '5', '', 'a'], ['K2', '=1+1', '', 'b'], ['K3', '3', 'R1', 'c']]);
  const raw = ss.getSheetByName('CASES').getRange(3, 2).getDisplayValues()[0][0];
  assert.equal(raw, "'=1+1");
});

test('makeSheetStore_ patchMany writes nothing for an empty sheet or no match', () => {
  const { stub, G } = boot();
  const ss = bookWith(stub, G, { CASES: ['case_key', 'comp'] });
  const st = G.makeSheetStore_(ss.getId());
  stub.calls.length = 0;
  assert.equal(st.patchMany('CASES', 'case_key', { K1: { comp: '1' } }), 0);
  st.append('CASES', [{ case_key: 'K1', comp: '1' }]);
  stub.calls.length = 0;
  assert.equal(st.patchMany('CASES', 'case_key', { X: { comp: '9' } }), 0);
  assert.equal(stub.calls.filter((c) => c.op === 'setValues').length, 0);
});
