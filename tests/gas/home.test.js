import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import fx from '../fixtures/tlm-upstream.js';
import { billBody } from '../fixtures/bill.js';
import { kpiBody } from '../fixtures/strat.js';
const { ctx: G } = loadGas();

let svc, fetchCalls, cacheMap;
const call = (p) => G.handle_({ action: 'home.summary', ...(p || {}) }, svc);
const setup = (fetch) => ({ svc, fetchCalls, cacheMap } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch }));
const route = (url) => ({ status: 200, text: JSON.stringify(String(url).includes('action=kpi') ? kpiBody() : String(url).includes('action=all') ? billBody : fx) });
beforeEach(() => setup(route));

test('home.summary ok: TLM card ok, public', () => {
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true); assert.equal(r.data.fy, 2570);
  assert.equal(r.data.cards.TLM.state, 'ok');
  assert.equal(r.data.cards.TLM.metrics.length, 2);
});
test('home.summary upstream HTML: ok response, TLM card error', () => {
  setup(() => ({ status: 200, text: '<html>x</html>' }));
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(r.data.cards.TLM.state, 'error');
  assert.equal(r.data.cards.TLM.message, 'ระบบต้นทางปฏิเสธการเข้าถึง');
});
test('home.summary caches ok result 600 s; no extra fetch', () => {
  call({ fy: 2570 }); const n = fetchCalls.length; assert.ok(n > 0);
  const r = call({ fy: 2570 });
  assert.equal(fetchCalls.length, n); assert.equal(r.data.cards.TLM.state, 'ok');
});
test('home.summary cache expires after 600 s', () => {
  const s = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: route });
  svc = s.svc;
  call({ fy: 2570 }); const n = s.fetchCalls.length;
  s.setNow('2026-12-15T10:10:01+07:00');
  call({ fy: 2570 });
  assert.ok(s.fetchCalls.length > n);
});
test('home.summary does not cache error results', () => {
  setup(() => ({ status: 200, text: '<html>x</html>' }));
  call({ fy: 2570 }); const n = fetchCalls.length;
  call({ fy: 2570 });
  assert.ok(fetchCalls.length > n);
});
test('home.summary non-api provider error -> INTERNAL message, nothing logged', () => {
  const orig = G.homeProviders_; const origC = G.console; const logged = [];
  G.homeProviders_ = () => ({ TLM: () => { throw new Error('secret 1103700000011'); } });
  G.console = { error: (...a) => logged.push(a), log: (...a) => logged.push(a), warn: (...a) => logged.push(a) };
  try {
    const r = call({ fy: 2570 });
    assert.equal(r.ok, true);
    assert.deepEqual(plain(r.data.cards.TLM), { state: 'error', message: 'เกิดข้อผิดพลาดในระบบ' });
    assert.equal(logged.length, 0);
  } finally { G.homeProviders_ = orig; G.console = origC; }
});
test('home.summary validates fy like tlm.summary', () => {
  ['abc', 2499, 2701, 2570.5, undefined, null, '25 70', ''].forEach((fy) =>
    assert.equal(call({ fy }).error.code, 'INVALID_INPUT', String(fy)));
  assert.equal(call({ fy: 'all' }).data.fy, 'all');
  assert.equal(call({ fy: '2570' }).data.fy, 2570);
});
test('homeProviders_ is fresh each call and has EXEC, TLM, DMIS, CHART, AR, INST, BILL, FIN, FKPI and STRAT', () => {
  const a = G.homeProviders_(); a.X = 1;
  assert.deepEqual(Array.from(Object.keys(G.homeProviders_())), ['EXEC', 'TLM', 'DMIS', 'CHART', 'AR', 'INST', 'BILL', 'FIN', 'FKPI', 'STRAT']);
});
