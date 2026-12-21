import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makeKpiUpstream, makeLegacyFetch } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
const url = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);
const build = (seed) => {
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'dev' }, fetch: makeLegacyFetch({ kpiUrl: url('KPI'), seed }) });
  G.createUser_(svc, { username: 'viewer1', displayName: 'viewer1', role: 'VIEWER', pin: '123456' });
  const tok = G.authLogin_({ username: 'viewer1', pin: '123456' }, G.publicCtx_(), svc).token;
  return { svc, tok };
};
const call = (svc, action, extra) => plain(G.handle_({ action, fy: 2570, ...extra }, svc));

test('strat dev data: 82 KPIs, five strategies, all four latest statuses', () => {
  const { svc } = build(1);
  const r = call(svc, 'erp.kpi');
  assert.equal(r.ok, true);
  assert.equal(r.data.kpi.state, 'ok');
  assert.equal(r.data.fyReturned, 2570);
  const items = r.data.kpi.items;
  assert.equal(items.length, 82);
  for (let s = 1; s <= 5; s++) assert.ok(items.some((i) => i.strategy === s), 'strategy ' + s);
  const st = new Set(items.map((i) => i.latestSt));
  for (const w of ['pass', 'fail', 'wait', 'notarget']) assert.ok(st.has(w), w);
  assert.ok(items.filter((i) => i.latestSt === 'notarget').length >= 3);
  assert.equal(new Set(items.map((i) => i.targetOp)).size >= 5, true);
  assert.ok(items.every((i) => /^ตัวชี้วัดทดสอบ \d+$/.test(i.name)));
});

test('strat dev data: budget has 30 projects with mixed statuses', () => {
  const { svc } = build(1);
  const r = call(svc, 'erp.budget');
  assert.equal(r.ok, true);
  assert.equal(r.data.budget.state, 'ok');
  const ps = r.data.budget.projects;
  assert.equal(ps.length, 30);
  assert.equal(new Set(ps.map((p) => p.status)).size, 5);
  assert.ok(ps.some((p) => p.projectType === 'ในแผน') && ps.some((p) => p.projectType === 'นอกแผน'));
  assert.ok(ps.every((p) => /^โครงการทดสอบ \d+$/.test(p.name)));
});

test('strat dev data: names hidden when public, shown when logged in', () => {
  const { svc, tok } = build(1);
  const pub = call(svc, 'erp.kpi');
  assert.equal(pub.data.namesHidden, true);
  assert.ok(pub.data.kpi.items.every((i) => i.owner === null));
  assert.equal(call(svc, 'erp.budget').data.budget.projects.every((p) => p.responsible === null), true);
  const me = call(svc, 'erp.kpi', { token: tok });
  assert.equal(me.data.namesHidden, false);
  assert.ok(me.data.kpi.items.some((i) => /^กลุ่มงานทดสอบ \d+$/.test(i.owner)));
  const b = call(svc, 'erp.budget', { token: tok });
  assert.ok(b.data.budget.projects.some((p) => /^ผู้รับผิดชอบ ทดสอบ \d+$/.test(p.responsible)));
});

test('strat dev data: home card has the KPI badge and two numeric metrics', () => {
  const { svc } = build(1);
  const c = call(svc, 'home.summary').data.cards.STRAT;
  assert.equal(c.state, 'ok');
  assert.equal(c.badge.label, '% KPI ผ่าน');
  assert.equal(typeof c.badge.value, 'number');
  assert.equal(c.metrics.length, 2);
  assert.ok(c.metrics.every((m) => typeof m.value === 'number'));
});

test('strat dev data: deterministic per seed', () => {
  assert.deepEqual(makeKpiUpstream({ seed: 3 }), makeKpiUpstream({ seed: 3 }));
  assert.notDeepEqual(makeKpiUpstream({ seed: 3 }).budget, makeKpiUpstream({ seed: 4 }).budget);
  assert.equal(makeKpiUpstream().fiscalYear, 2570);
});
