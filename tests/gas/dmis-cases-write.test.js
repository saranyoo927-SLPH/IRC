// CASES grows to tens of thousands of rows, and a rewrite of the whole sheet once stopped midway (2026-12-28). These
// tests pin that bulk edits and imports write only what changed, and that a stopped import can be finished.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call, seedDmis, importRep } from '../helpers/dmis.js';
import { REPS } from '../fixtures/dmis/reps.js';

const { ctx: G } = loadGas();

// f with the DMIS store watched: a whole CASES rewrite throws; patches are recorded; stop.on = 'append' | 'patchMany'
// makes the next such CASES write fail once, as a run that stopped there.
function setup(repKeys) {
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  seedDmis(f, G, []);
  const admin = loginAs(f, G, 'ADMIN');
  repKeys.forEach((k) => assert.equal(importRep(f, G, admin, REPS[k]).ok, true, k));
  const store = f.svc.store;
  const patched = [];
  const stop = { on: '' };
  const guard = (name, sheet) => { if (sheet === 'CASES' && stop.on === name) { stop.on = ''; throw new Error('stopped'); } };
  f.svc.store = (db) => {
    const st = store(db);
    return db !== 'dmis' ? st : {
      ...st,
      writeAll: (sheet, rows) => { if (sheet === 'CASES') throw new Error('whole CASES rewrite'); return st.writeAll(sheet, rows); },
      append: (sheet, rows) => { guard('append', sheet); return st.append(sheet, rows); },
      patchMany: (sheet, key, patches) => { guard('patchMany', sheet); patched.push([sheet, key, patches]); return st.patchMany(sheet, key, patches); },
    };
  };
  return { f, admin, patched, stop };
}
// CASES without what differs between two runs by nature (random id, order of creation).
const casesOf = (f) => f.sheets.dmis.CASES.map(({ case_id, ...c }) => c).sort((a, b) => (a.case_key < b.case_key ? -1 : 1));
const expected = (keys) => casesOf(setup(keys).f);
const repState = (f, k) => f.sheets.dmis.REPS.filter((r) => r.rep_no === REPS[k].rep.rep_no).map((r) => r.state);

test('imports append new cases and patch changed ones, never rewriting CASES', () => {
  const { f, admin, patched } = setup(['A']);
  ['B', 'C'].forEach((k) => {
    const r = importRep(f, G, admin, REPS[k]);
    assert.equal(r.ok, true, JSON.stringify(r.error));
  });
  assert.deepEqual(casesOf(f), expected(['A', 'B', 'C']));
  const cases = patched.filter(([sheet]) => sheet === 'CASES');
  assert.ok(cases.length > 0);
  cases.forEach(([, key, patches]) => {
    assert.equal(key, 'case_key');
    Object.values(patches).forEach((p) => {
      assert.ok(!('pid' in p) && !('name' in p) && !('case_id' in p), 'unchanged columns are left alone');
      if ('state' in p) assert.equal(Object.keys(p).at(-1), 'state');
    });
  });
});

for (const [on, first, k] of [['append', ['A'], 'C'], ['patchMany', ['A'], 'B']]) {
  test(`an import that stops at the ${on} of CASES is not active, and committing or importing again finishes it`, () => {
    for (const again of ['commit', 'import']) {
      const { f, admin, stop } = setup(first);
      stop.on = on;
      const r = importRep(f, G, admin, REPS[k]);
      assert.equal(r.ok, false, 'the stop was reached');
      assert.deepEqual(repState(f, k), ['importing']);
      const importId = f.sheets.dmis.REPS.find((x) => x.state === 'importing').import_id;
      const r2 = again === 'commit' ? call(f, G, admin, 'dmis.importCommit', { importId }) : importRep(f, G, admin, REPS[k]);
      assert.equal(r2.ok, true, again + ': ' + JSON.stringify(r2.error));
      assert.deepEqual(repState(f, k), ['active']);
      assert.deepEqual(casesOf(f), expected([...first, k]), again);
    }
  });
}

test('bulkUpdate patches only the edited columns of the target cases, state last', () => {
  const { f, admin, patched } = setup(['A', 'B', 'C']);
  const before = casesOf(f);
  const open = f.sheets.dmis.CASES.filter((c) => c.state === 'TODO');
  assert.ok(open.length > 0);
  const r = call(f, G, admin, 'dmis.cases.bulkUpdate', { ids: open.map((c) => c.case_id), state: 'WONT_FIX', note: 'ไม่คุ้ม' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.updated, open.length);
  assert.equal(patched.length, 1);
  const [sheet, , patches] = patched[0];
  assert.equal(sheet, 'CASES');
  assert.deepEqual(Object.keys(patches).sort(), open.map((c) => c.case_key).sort());
  Object.values(patches).forEach((p) => {
    assert.equal(Object.keys(p).at(-1), 'state');
    assert.ok(!('pid' in p) && !('assignee' in p) && !('claim_amount' in p));
  });
  const keys = new Set(open.map((c) => c.case_key));
  casesOf(f).forEach((c, i) => {
    if (keys.has(c.case_key)) assert.deepEqual([c.state, c.manual_state, c.manual_by, c.note], ['WONT_FIX', 'WONT_FIX', 'admin1', 'ไม่คุ้ม']);
    else assert.deepEqual(c, before[i]);
  });
});
