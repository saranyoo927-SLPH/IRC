import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G } = loadGas();

const ok = (obj) => () => ({ status: 200, text: JSON.stringify(obj) });
const code = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('expected throw'); };

test('newUpstreamKey_ returns 64 lowercase hex chars and stores it in props', () => {
  const f = makeFakeSvc({ fetch: ok({ data: [] }) });
  const secret = G.newUpstreamKey_(f.svc, 'TLM');
  assert.match(secret, /^[0-9a-f]{64}$/);
  assert.ok(!secret.includes('-'));
  assert.equal(f.propsMap.get('UPSTREAM_KEY_TLM'), secret);
});

test('newUpstreamKey_ clears the cached upstream, and the next fetch carries ?k=<secret>', () => {
  const f = makeFakeSvc({ fetch: ok({ data: [1] }) });
  G.fetchUpstream_(f.svc, 'TLM');
  assert.ok(f.cacheMap.has('up:TLM:n'));
  assert.ok(f.cacheMap.has('up:TLM:0'));
  const secret = G.newUpstreamKey_(f.svc, 'TLM');
  assert.ok(!f.cacheMap.has('up:TLM:n'));
  assert.ok(!f.cacheMap.has('up:TLM:0'));
  G.fetchUpstream_(f.svc, 'TLM');
  assert.equal(f.fetchCalls.length, 2);
  assert.ok(f.fetchCalls[1].endsWith('/exec?k=' + secret));
});

test('newUpstreamKey_ rejects an unknown upstream', () => {
  const f = makeFakeSvc({ fetch: ok({ data: [] }) });
  assert.equal(code(() => G.newUpstreamKey_(f.svc, 'NOPE')).apiCode, 'INVALID_INPUT');
  assert.equal(code(() => G.newUpstreamKey_(f.svc, 'toString')).apiCode, 'INVALID_INPUT');
  assert.equal(f.propsMap.size, 0);
});

test('calling twice rotates the secret', () => {
  const f = makeFakeSvc({ fetch: ok({ data: [] }) });
  const a = G.newUpstreamKey_(f.svc, 'TLM');
  const b = G.newUpstreamKey_(f.svc, 'TLM');
  assert.notEqual(a, b);
  assert.equal(f.propsMap.get('UPSTREAM_KEY_TLM'), b);
});

test('locked legacy endpoint ({"error":"forbidden"}, 200) -> UPSTREAM_FAILED and nothing cached', () => {
  const f = makeFakeSvc({ fetch: ok({ error: 'forbidden' }) });
  G.newUpstreamKey_(f.svc, 'TLM');
  const e = code(() => G.fetchUpstream_(f.svc, 'TLM'));
  assert.equal(e.apiCode, 'UPSTREAM_FAILED');
  assert.equal(e.apiMessage, 'ระบบต้นทางปฏิเสธการเข้าถึง');
  assert.equal(f.cacheMap.size, 0);
});
