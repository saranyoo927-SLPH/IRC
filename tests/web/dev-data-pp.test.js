import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { loginAs, call } from '../helpers/dmis.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makePpDevSources, seedPpDev } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
// 'data-error' is in EXCEPTION_META but the engine only emits it for a row that is paid, partial or rep-confirmed and still has no Statement
// evidence, which cannot happen (each of those states is set from evidence), so no input can open one. Reported as a concern in Task 20.
// 'ktb-missing' and 'pp-candidate' come from the registry and KTB steps (Tasks 7-8); the dev data is rebuilt for them in a later task, so drop this entry then.
const NEVER_EMITTED = ['data-error', 'ktb-missing', 'pp-candidate'];
const TYPES = Object.keys(plain(ev('ppEngineBuild_')({ fy: 2569, nowMs: 0, prices: [] }).EXCEPTION_META)).filter((t) => !NEVER_EMITTED.includes(t));

function build() {
  const dev = makePpDevSources();
  const f = makeFakeSvc({ gas: G, props: { PIN_PEPPER: 'dev' }, sources: dev.sources });
  return { dev, f };
}

test('dev pp: HN 99…, no 13-digit numbers, fake names only', () => {
  const { files, sources } = makePpDevSources();
  const ids = Object.values(files).flatMap((x) => [...x.service, ...x.statement]);
  assert.deepEqual([2569, 2570], Object.keys(files).map(Number));
  assert.ok(ids.length >= 4);
  ids.forEach((id) => { assert.match(id, /^devpp[A-Za-z0-9_-]{19}$/); assert.ok(sources[id], 'source for ' + id); });
  assert.doesNotMatch(JSON.stringify(sources), /\d{13}/);
  const svcTabs = new Set();
  let seen = 0;
  for (const [fy, x] of Object.entries(files)) {
    x.service.forEach((id) => sources[id].tabs.forEach((t) => {
      svcTabs.add(t.title);
      t.values.slice(1).forEach((r) => { seen++; assert.match(r[1], /^99\d+$/); assert.match(r[3], /^(ทดสอบ|สมมติ) /); assert.ok(r[2].length <= 9); });
    }));
    x.statement.forEach((id) => sources[id].tabs.forEach((t) => {
      assert.equal(t.title, 'Statement', 'FY ' + fy);
      t.values.slice(1).forEach((r) => { seen++; assert.match(r[3], /^99\d+$/); assert.match(r[6], /^(ทดสอบ|สมมติ) /); assert.ok(r[5].length <= 9); });
    }));
  }
  ['ทันตกรรม', 'ฝากครรภ์', 'วางแผนครอบครัว'].forEach((n) => assert.ok(svcTabs.has(n), n));
  assert.ok(seen > 30);
});

test('dev pp: syncing both FYs gives non-empty AGG, open cases of every type, and no baht counted twice', () => {
  const { dev, f } = build();
  const out = seedPpDev(f, G, dev);
  assert.deepEqual(Object.keys(out).map(Number), [2569, 2570]);
  const token = loginAs(f, G, 'ADMIN');
  const api = (action, p) => call(f, G, token, action, p);
  const open = new Set();
  let paid = 0;
  for (const fy of [2569, 2570]) {
    assert.equal(out[fy].status, 'ok', 'FY ' + fy);
    assert.ok(out[fy].svcRows > 0 && out[fy].stmRows > 0);
    const d = api('pp.dashboard', { fy });
    assert.equal(d.ok, true, JSON.stringify(d.error));
    assert.ok(d.data.cards, 'cards ' + fy);
    paid += d.data.cards.paid;
    const sheets = Object.keys(f.sheets.pp).filter((n) => n.startsWith('AGG_' + fy));
    assert.ok(sheets.some((n) => f.sheets.pp[n].length > 0), 'AGG ' + fy);
    const w = api('pp.work.list', { fy });
    assert.equal(w.ok, true, JSON.stringify(w.error));
    assert.ok(w.data.total > 0, 'open cases ' + fy);
    w.data.facets.types.forEach((t) => open.add(t));
  }
  assert.deepEqual(TYPES.filter((t) => !open.has(t)), [], 'job types with no open case');
  // Every Statement row of the dev files once, by natural key (the boundary row sits in both years' files).
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: 0, prices: [] });
  const byKey = new Map();
  Object.values(dev.files).flatMap((x) => x.statement).forEach((id) => {
    plain(G.ppParseStatementTabs_(E, dev.sources[id]).rows).forEach((r) => byKey.set(E.statementNaturalKey(r), r));
  });
  const total = [...byKey.values()].reduce((a, r) => a + r.pp_paid, 0);
  assert.ok(total > 0);
  assert.equal(paid, total);
});
