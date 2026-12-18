import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeD70Upstream, makeLegacyFetch } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
const url = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);

test('d70 upstream: fin section parses ok with deficit month, obligation and detail groups', () => {
  const u = makeD70Upstream();
  assert.equal(u.success, true);
  assert.equal(u.fiscalYear, 2570);
  assert.equal(u.fin.monthLabels.length, 12);
  const f = plain(G.finParse_(u.fin));
  assert.equal(f.state, 'ok');
  assert.equal(f.monthCount, 6);
  assert.ok(f.overview.deficitMonths >= 1);
  assert.ok(f.balanceCards.slice(0, 6).some((c) => c.value > 0));
  assert.ok(f.overview.obligation > 0);
  const c = f.charts;
  for (const k of ['incOpsDetail', 'incOtherDetail', 'expPersDetail', 'expOpsDetail', 'expInvestDetail', 'expOtherDetail']) {
    assert.ok(c[k].length >= 3, k);
  }
});

test('d70 upstream: planfin section cleans ok with 6 months', () => {
  const p = plain(G.pfClean_(makeD70Upstream().planfin));
  assert.equal(p.state, 'ok');
  assert.equal(p.monthCount, 6);
  assert.equal(p.niMonthly.length, 6);
});

test('d70 upstream is deterministic per seed and differs across seeds', () => {
  assert.deepEqual(makeD70Upstream({ seed: 3 }), makeD70Upstream({ seed: 3 }));
  assert.notDeepEqual(makeD70Upstream({ seed: 3 }), makeD70Upstream({ seed: 4 }));
});

test('legacy fetch answers the d70 url with success JSON', () => {
  const U = url('D70');
  const f = makeLegacyFetch({ d70Url: U });
  const r = f(U + '?action=all');
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.text).success, true);
});
