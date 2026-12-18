import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { kpiBody } from '../fixtures/strat.js';
const { ctx: G, ev } = loadGas();

const DENIED = 'ระบบต้นทางปฏิเสธการเข้าถึง';
const FAILED = 'โหลดข้อมูลแผนยุทธศาสตร์ไม่สำเร็จ';
const KPI_URL = ev(`upstreamUrl_({ props: { get: function () { return null; } } }, 'KPI')`);
let svc, fetchCalls, cacheMap, reply, tok;
const json = (o) => ({ status: 200, text: JSON.stringify(o) });
const build = (now) => {
  reply = () => json(kpiBody());
  ({ svc, fetchCalls, cacheMap } = makeFakeSvc({ ...(now ? { now } : {}), props: { PIN_PEPPER: 'pep' }, fetch: (url) => reply(url) }));
  G.createUser_(svc, { username: 'viewer1', displayName: 'viewer1', role: 'VIEWER', pin: '123456' });
  tok = G.authLogin_({ username: 'viewer1', pin: '123456' }, G.publicCtx_(), svc).token;
};
const call = (p, action = 'erp.kpi', token) => G.handle_({ action, ...(token ? { token } : {}), ...p }, svc);
const cached = () => plain(G.cacheGetJson_(svc, 'up:KPI:2570'));
beforeEach(() => build());

test('erp.kpi: parsed KPI block, cached, raw keys never cached', () => {
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(fetchCalls.length, 1);
  assert.match(KPI_URL, /^https:\/\//);
  assert.ok(fetchCalls[0].startsWith(KPI_URL));
  assert.match(fetchCalls[0], /[?&]action=kpi(&|$)/); assert.match(fetchCalls[0], /[?&]fy=2570(&|$)/);
  assert.equal(r.data.kpi.state, 'ok');
  assert.equal(r.data.fyReturned, 2570);
  assert.ok(r.meta.cachedAt);
  call({ fy: 2570 });
  assert.equal(fetchCalls.length, 1);
  const c = cached();
  assert.equal(c.kpi.state, 'ok');
  assert.equal(c.budget.state, 'ok');
  const t = JSON.stringify(c);
  assert.ok(!t.includes('"weight"')); assert.ok(!t.includes('"totalBudget"')); assert.ok(!t.includes('"kpiMonthly"'));
  assert.ok(!JSON.stringify(plain(r)).includes('"weight"'));
});

test('erp.kpi and erp.budget: names only for logged-in roles', () => {
  const owners = (k) => k.items.map((i) => i.owner);
  const pk = call({ fy: 2570 });
  assert.equal(pk.data.namesHidden, true);
  assert.ok(owners(pk.data.kpi).every((o) => o === null));
  const pb = call({ fy: 2570 }, 'erp.budget');
  assert.equal(pb.data.namesHidden, true);
  assert.ok(pb.data.budget.projects.length > 0);
  assert.ok(pb.data.budget.projects.every((p) => p.responsible === null));
  const c = cached();
  assert.equal(c.kpi.items.find((i) => i.id === 'K01').owner, 'กลุ่มงานทดสอบ 1');
  assert.ok(c.budget.projects.some((p) => p.responsible !== null));
  const vk = call({ fy: 2570 }, 'erp.kpi', tok);
  assert.equal(vk.data.namesHidden, false);
  assert.equal(vk.data.kpi.items.find((i) => i.id === 'K01').owner, 'กลุ่มงานทดสอบ 1');
  const vb = call({ fy: 2570 }, 'erp.budget', tok);
  assert.equal(vb.data.namesHidden, false);
  assert.ok(vb.data.budget.projects.some((p) => p.responsible !== null));
  assert.equal(fetchCalls.length, 1);
});

test('erp.kpi: upstream failures', () => {
  [() => ({ status: 200, text: '<html>login</html>' }), () => json({ error: 'forbidden' })].forEach((fn) => {
    reply = fn;
    const r = call({ fy: 2570 });
    assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, DENIED);
  });
  reply = () => json({ success: false, error: 'boom' });
  let r = call({ fy: 2570 });
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, FAILED);
  assert.ok(!JSON.stringify(plain(r)).includes('boom'));
  reply = () => ({ status: 500, text: '' });
  r = call({ fy: 2570 });
  assert.equal(r.error.message, FAILED);
  assert.ok(!Array.from(cacheMap.keys()).some((k) => k.startsWith('up:KPI')));
  const n = fetchCalls.length;
  call({ fy: 2570 });
  assert.equal(fetchCalls.length, n + 1);
});

test('erp.kpi: fiscal year guard and fyReturned', () => {
  assert.equal(call({ fy: 2550 }).error.code, 'INVALID_INPUT');
  assert.equal(call({ fy: 'all' }).error.code, 'INVALID_INPUT');
  assert.equal(fetchCalls.length, 0);
  reply = () => json({ ...kpiBody(), fiscalYear: 2569 });
  assert.equal(call({ fy: 2570 }).data.fyReturned, 2569);
});

test('stratHomeCard_: badge and metrics', () => {
  const c = plain(G.stratHomeCard_(svc, 2570));
  assert.equal(c.state, 'ok');
  assert.deepEqual(c.badge, { label: '% KPI ผ่าน', value: 42.9, unit: '%' });
  assert.deepEqual(c.metrics, [{ label: 'KPI ผ่าน', value: 3, unit: '/ 7' }, { label: 'งบใช้ไป', value: 52.9, unit: '%' }]);
});

test('stratHomeCard_: partial, mismatch and failure', () => {
  reply = () => json({ ...kpiBody(), kpi: { error: 'x' } });
  let c = plain(G.stratHomeCard_(svc, 2570));
  assert.equal(c.state, 'ok'); assert.equal(c.badge, null);
  assert.deepEqual(c.metrics, [{ label: 'KPI ผ่าน', value: null, unit: '' }, { label: 'งบใช้ไป', value: 52.9, unit: '%' }]);
  build();
  reply = () => json({ ...kpiBody(), fiscalYear: 2569 });
  assert.deepEqual(plain(G.stratHomeCard_(svc, 2570)), { state: 'nodata' });
  build();
  reply = () => json({ ...kpiBody(), kpi: { error: 'x' }, budget: { error: 'y' } });
  assert.throws(() => G.stratHomeCard_(svc, 2570), (e) => e.apiCode === 'UPSTREAM_FAILED' && e.apiMessage === 'อ่านชีต KPI ไม่สำเร็จ' && e.apiMessage !== 'x' && e.apiMessage !== 'y');
  build();
  reply = () => json({ ...kpiBody(), kpi: null, budget: null });
  assert.deepEqual(plain(G.stratHomeCard_(svc, 2570)), { state: 'nodata' });
  build();
  assert.deepEqual(plain(G.stratHomeCard_(svc, 2550)), { state: 'nodata' });
  assert.equal(fetchCalls.length, 0);
});

test('stratBudgetTotals_ and stratKpiCounts_', () => {
  const b = { state: 'ok', projects: [{ budget: 5, spent: null }, { budget: null, spent: null }] };
  assert.deepEqual(plain(G.stratBudgetTotals_(b)), { budget: 5, spent: null });
  assert.deepEqual(plain(G.stratBudgetTotals_({ state: 'nodata' })), { budget: null, spent: null });
});

test('stratKpiCounts_: all five counts for the fixture', () => {
  const kpi = call({ fy: 2570 }).data.kpi;
  assert.deepEqual(plain(G.stratKpiCounts_(kpi)), { total: 7, pass: 3, fail: 1, wait: 1, notarget: 2 });
  assert.deepEqual(plain(G.stratKpiCounts_(null)), { total: 0, pass: 0, fail: 0, wait: 0, notarget: 0 });
});

test('setup: makeUpstreamKeyKpi writes UPSTREAM_KEY_KPI; clearUpstreamCacheKpi clears one year or current and previous', () => {
  const logs = []; G.Logger = { log: (m) => logs.push(String(m)) };
  build('2027-12-15T10:00:00+07:00'); // current FY 2571
  G.makeServices_ = () => svc;
  try {
    G.makeUpstreamKeyKpi();
    assert.ok(svc.props.get('UPSTREAM_KEY_KPI'));
    const has = (fy) => Array.from(cacheMap.keys()).some((k) => k.startsWith('up:KPI:' + fy));
    call({ fy: 2571 }); call({ fy: 2570 }); call({ fy: 2569 });
    assert.ok(has(2571) && has(2570) && has(2569));
    G.clearUpstreamCacheKpi();
    assert.ok(!has(2571) && !has(2570)); assert.ok(has(2569));
    G.clearUpstreamCacheKpi(2569);
    assert.ok(!has(2569));
  } finally { delete G.Logger; delete G.makeServices_; }
});

test('setup: shareUpstreamKeyKpiWithBill copies the BILL key, clears the KPI cache, never logs it', () => {
  const logs = []; G.Logger = { log: (m) => logs.push(String(m)) };
  build();
  svc.props.set('UPSTREAM_KEY_BILL', 'billsecret99');
  G.makeServices_ = () => svc;
  try {
    call({ fy: 2570 });
    assert.ok(Array.from(cacheMap.keys()).some((k) => k.startsWith('up:KPI:')));
    G.shareUpstreamKeyKpiWithBill();
    assert.equal(svc.props.get('UPSTREAM_KEY_KPI'), 'billsecret99');
    assert.ok(!Array.from(cacheMap.keys()).some((k) => k.startsWith('up:KPI:')));
    assert.ok(!logs.join('\n').includes('billsecret99'));
    build(); G.makeServices_ = () => svc;
    G.shareUpstreamKeyKpiWithBill();
    assert.equal(svc.props.get('UPSTREAM_KEY_KPI'), null);
    assert.ok(logs[logs.length - 1].includes('makeUpstreamKeyBill'));
  } finally { delete G.Logger; delete G.makeServices_; }
});
