import { test } from 'node:test'; import assert from 'node:assert/strict';
import { makeFakeSvc } from '../helpers/fakes.js';

test('fake cache rejects value over 100 KB (UTF-8 bytes)', () => {
  const { svc } = makeFakeSvc();
  svc.cache.put('a', 'x'.repeat(102400), 60);
  assert.throws(() => svc.cache.put('a', 'x'.repeat(102401), 60));
  // 34000 Thai chars = 102000 bytes ok; 35000 = 105000 bytes too big though < 100000 chars
  svc.cache.put('b', 'ก'.repeat(34000), 60);
  assert.throws(() => svc.cache.put('b', 'ก'.repeat(35000), 60));
  assert.throws(() => svc.cache.putAll({ c: 'ก'.repeat(35000) }, 60));
});
test('fake cache rejects key over 250 chars', () => {
  const { svc } = makeFakeSvc();
  svc.cache.put('k'.repeat(250), 'v', 60);
  assert.throws(() => svc.cache.put('k'.repeat(251), 'v', 60));
  assert.throws(() => svc.cache.putAll({ ['k'.repeat(251)]: 'v' }, 60));
});
test('fake cache rejects ttl over 21600 s', () => {
  const { svc } = makeFakeSvc();
  svc.cache.put('a', 'v', 21600);
  assert.throws(() => svc.cache.put('a', 'v', 21601));
  assert.throws(() => svc.cache.putAll({ a: 'v' }, 21601));
});
test('fake cache rejects lone surrogates', () => {
  const { svc } = makeFakeSvc();
  svc.cache.put('a', '😀', 60);
  assert.throws(() => svc.cache.put('a', '😀'.slice(0, 1), 60));
  assert.throws(() => svc.cache.putAll({ a: 'x' + '😀'.slice(1) }, 60));
});

test('fake dmis store: writeAll / ensureSheet / cellCount under the lock', async () => {
  const { loadGas } = await import('../helpers/gas.js');
  const { ev } = loadGas();
  const cols = JSON.parse(JSON.stringify(ev('DMIS_ITEM_COLUMNS')));
  const f = makeFakeSvc(); const st = f.svc.store('dmis');
  assert.equal(st.ensureSheet('ITEMS_DMTB', cols), true);
  assert.equal(st.ensureSheet('ITEMS_DMTB', cols), false);
  st.append('ITEMS_DMTB', [{ rep_no: 'X', claim: 20 }]);
  st.writeAll('ITEMS_DMTB', [{ rep_no: 'Y', claim: 5 }, { rep_no: 'Z' }]);
  assert.deepEqual(st.read('ITEMS_DMTB').map(r => [r.rep_no, r.claim]), [['Y', '5'], ['Z', '']]);
  assert.ok(f.appendLog.filter(a => a.sheet === 'ITEMS_DMTB').length >= 3);
  assert.ok(f.appendLog.filter(a => a.sheet === 'ITEMS_DMTB').every(a => a.held));
  assert.equal(typeof st.cellCount(), 'number');
  st.writeAll('ITEMS_DMTB', []);
  assert.deepEqual(st.read('ITEMS_DMTB'), []);
  assert.throws(() => f.svc.store('nope'));
  assert.equal(makeFakeSvc({ cellCountOverride: 9000000 }).svc.store('core').cellCount(), 9000000);
  assert.deepEqual(Object.keys(makeFakeSvc().sheets.dmis), ['REPS', 'CASES', 'CASE_LOG', 'DENY_CODES', 'FUNDS', 'AGG', 'IMPORTS']);
});

test('fake svc has an empty ar sheet set for every register', async () => {
  const { loadGas } = await import('../helpers/gas.js');
  const { ev } = loadGas();
  const f = makeFakeSvc();
  const names = Object.keys(JSON.parse(JSON.stringify(ev('SCHEMA.ar'))));
  assert.equal(names.length, 9);
  assert.deepEqual(Object.keys(f.sheets['ar:OPD_UC']), names);
  assert.deepEqual(f.svc.store('ar:OPD_UC').read('CASES'), []);
});

test('seedAr writes to the named register only', async () => {
  const { seedAr } = await import('../helpers/ar.js');
  const f = makeFakeSvc();
  seedAr(f, { cases: [{ case_id: 'C1', an: '990000101' }] }, 'OPD_UC');
  assert.equal(f.sheets['ar:OPD_UC'].CASES.length, 1);
  assert.equal(f.sheets['ar:IPD'].CASES.length, 0);
});

test('fake ar:IPD store has every SCHEMA.ar sheet empty and patchMany runs under the lock', async () => {
  const { loadGas } = await import('../helpers/gas.js');
  const { ev } = loadGas();
  const f = makeFakeSvc(); const st = f.svc.store('ar:IPD');
  assert.deepEqual(st.read('CASES'), []);
  assert.deepEqual(Object.keys(f.sheets['ar:IPD']), Object.keys(JSON.parse(JSON.stringify(ev('SCHEMA.ar')))));
  st.append('CASES', [{ case_key: 'K1', comp: '1' }, { case_key: 'K2', comp: '2' }]);
  f.appendLog.length = 0;
  assert.equal(st.patchMany('CASES', 'case_key', { K2: { comp: 7, ghost: 'x' }, NOPE: { comp: 1 } }), 1);
  assert.equal(st.read('CASES')[1].comp, '7');
  assert.equal(st.read('CASES')[0].comp, '1');
  assert.ok(f.appendLog.length >= 1 && f.appendLog.every((a) => a.held));
  assert.equal(st.read('CASES')[1].ghost, undefined);
});

test('fakes: pp and pp:raw share rows; pp:raw writes do not take the lock', async () => {
  const { makeFakeSvc: mk } = await import('../helpers/fakes.js');
  const { loadGas } = await import('../helpers/gas.js');
  const { ev } = loadGas();
  const f = mk();
  assert.deepEqual(Object.keys(f.sheets.pp), Object.keys(JSON.parse(JSON.stringify(ev('SCHEMA.pp')))));
  f.svc.store('pp').append('SETTINGS', [{ key: 'a', value: '1' }]);
  assert.deepEqual(f.appendLog.at(-1), { sheet: 'SETTINGS', depth: 1, held: true });
  assert.equal(f.svc.store('pp:raw').read('SETTINGS').length, 1);
  f.svc.store('pp:raw').append('SETTINGS', [{ key: 'b', value: '2' }]);
  assert.deepEqual(f.appendLog.at(-1), { sheet: 'SETTINGS', depth: 0, held: false });
  assert.equal(f.svc.store('pp').read('SETTINGS').length, 2);
  f.svc.store('pp:raw').writeAll('SETTINGS', [{ key: 'c', value: '3' }]);
  assert.deepEqual(f.appendLog.at(-1), { sheet: 'SETTINGS', depth: 0, held: false });
  f.svc.store('pp:raw').ensureSheet('PP_X', ['q']);
  assert.deepEqual(f.appendLog.at(-1), { sheet: 'PP_X', depth: 0, held: false });
  assert.equal(f.lockAcquires, 1);
  f.failAppend.add('SETTINGS');
  assert.throws(() => f.svc.store('pp:raw').append('SETTINGS', [{ key: 'd' }]), /append failed/);
  assert.throws(() => f.svc.store('pp:raw').writeAll('SETTINGS', []), /writeAll failed/);
});

test('fakes: a sheet pp:raw creates keeps its header, so writeAll cuts rows to it for both pp stores', async () => {
  const { makeFakeSvc: mk } = await import('../helpers/fakes.js');
  const f = mk();
  const raw = f.svc.store('pp:raw');
  assert.equal(raw.ensureSheet('AGG_2569_A', ['run_id', 'kind']), true);
  raw.writeAll('AGG_2569_A', [{ run_id: 'r1', kind: 'cards', extra: 'x' }, { kind: 'refs' }]);
  const want = [{ run_id: 'r1', kind: 'cards' }, { run_id: '', kind: 'refs' }];
  assert.deepEqual(raw.read('AGG_2569_A'), want);
  assert.deepEqual(f.svc.store('pp').read('AGG_2569_A'), want);
  assert.equal(raw.ensureSheet('AGG_2569_A', ['other']), false);
  raw.writeAll('AGG_2569_A', [{ run_id: 'r2', kind: 'months', other: 'y' }]);
  assert.deepEqual(f.svc.store('pp').read('AGG_2569_A'), [{ run_id: 'r2', kind: 'months' }]);
});

test('fakes: ensureSheet exactHeader gives a sheet of another header the new one (rows dropped); the same header is kept', async () => {
  const { makeFakeSvc: mk } = await import('../helpers/fakes.js');
  const f = mk();
  const raw = f.svc.store('pp:raw');
  raw.ensureSheet('AGG_2569_A', ['run_id', 'kind']);
  raw.writeAll('AGG_2569_A', [{ run_id: 'r1', kind: 'cards' }]);
  assert.equal(raw.ensureSheet('AGG_2569_A', ['run_id', 'kind', 'key'], { exactHeader: true }), true);
  assert.deepEqual(raw.read('AGG_2569_A'), []);
  raw.writeAll('AGG_2569_A', [{ run_id: 'r2', kind: 'refs', key: 'k' }]);
  assert.deepEqual(f.svc.store('pp').read('AGG_2569_A'), [{ run_id: 'r2', kind: 'refs', key: 'k' }]);
  assert.equal(raw.ensureSheet('AGG_2569_A', ['run_id', 'kind', 'key'], { exactHeader: true }), false);
  assert.equal(raw.read('AGG_2569_A').length, 1);
  // pp:data the same way.
  const data = f.svc.store('pp:data');
  data.ensureSheet('VISITS_2570_A', ['visit_key']);
  assert.equal(data.ensureSheet('VISITS_2570_A', ['visit_key', 'fy'], { exactHeader: true }), true);
  data.writeAll('VISITS_2570_A', [{ visit_key: 'k', fy: '2570' }]);
  assert.deepEqual(data.read('VISITS_2570_A'), [{ visit_key: 'k', fy: '2570' }]);
});
