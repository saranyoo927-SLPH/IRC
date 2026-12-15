import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G } = loadGas();

const ok = (obj) => () => ({ status: 200, text: JSON.stringify(obj) });
const code = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('expected throw'); };

test('caches within TTL, refetches after', () => {
  const f = makeFakeSvc({ fetch: ok({ data: [1] }) });
  G.fetchUpstream_(f.svc, 'TLM'); G.fetchUpstream_(f.svc, 'TLM');
  assert.equal(f.fetchCalls.length, 1);
  f.setNow('2026-12-15T10:05:01+07:00');
  G.fetchUpstream_(f.svc, 'TLM');
  assert.equal(f.fetchCalls.length, 2);
});

test('HTML / 500 / not-json / {"error":"forbidden"} -> UPSTREAM_FAILED', () => {
  const cases = [
    [() => ({ status: 200, text: '  <!DOCTYPE html><html>' }), 'ระบบต้นทางปฏิเสธการเข้าถึง'],
    [() => ({ status: 500, text: '{"data":[]}' }), 'ดึงข้อมูลจากระบบต้นทางไม่สำเร็จ'],
    [() => ({ status: 200, text: 'not json' }), 'ดึงข้อมูลจากระบบต้นทางไม่สำเร็จ'],
    [() => ({ status: 200, text: '{"error":"forbidden"}' }), 'ระบบต้นทางปฏิเสธการเข้าถึง'],
    [() => { throw new Error('https://secret.example/exec?k=zzz'); }, 'ดึงข้อมูลจากระบบต้นทางไม่สำเร็จ'],
  ];
  for (const [fetch, msg] of cases) {
    const f = makeFakeSvc({ fetch });
    const e = code(() => G.fetchUpstream_(f.svc, 'TLM'));
    assert.equal(e.apiCode, 'UPSTREAM_FAILED'); assert.equal(e.apiMessage, msg);
    assert.equal(f.cacheMap.size, 0);
  }
  const f = makeFakeSvc({ fetch: ok({ error: 'x', data: [] }) });
  assert.equal(G.fetchUpstream_(f.svc, 'TLM').body.data.length, 0);
});

test('large Thai payload split into chunks; missing chunk -> refetch', () => {
  const payload = { data: Array.from({ length: 1500 }, (_, i) => ({ n: 'ผู้ป่วยทดสอบรายการที่ ' + i, note: 'หมายเหตุภาษาไทยยาวมากพอสมควร' })) };
  assert.ok(JSON.stringify(payload).length > 90000);
  const f = makeFakeSvc({ fetch: ok(payload) });
  G.fetchUpstream_(f.svc, 'TLM');
  const n = Number(f.cacheMap.get('up:TLM:n').value);
  assert.ok(n >= 4);
  for (let i = 0; i < n; i++) assert.ok(f.cacheMap.get('up:TLM:' + i).value.length <= 30000);
  assert.equal(G.fetchUpstream_(f.svc, 'TLM').body.data.length, 1500);
  assert.equal(f.fetchCalls.length, 1);
  f.cacheMap.delete('up:TLM:1');
  const r = G.fetchUpstream_(f.svc, 'TLM');
  assert.equal(f.fetchCalls.length, 2);
  assert.deepEqual(plain(r.body), payload);
});

test('corrupt chunk -> refetch; cache write failure still returns data; clear removes keys', () => {
  const f = makeFakeSvc({ fetch: ok({ data: [1] }) });
  G.fetchUpstream_(f.svc, 'TLM');
  f.cacheMap.get('up:TLM:0').value = '{broken';
  G.fetchUpstream_(f.svc, 'TLM');
  assert.equal(f.fetchCalls.length, 2);
  G.clearUpstreamCache_(f.svc, 'TLM');
  assert.equal(f.cacheMap.size, 0);

  const g = makeFakeSvc({ fetch: ok({ data: [1] }) });
  g.svc.cache.putAll = () => { throw new Error('too big'); };
  assert.deepEqual(plain(G.fetchUpstream_(g.svc, 'TLM').body), { data: [1] });
});

test('fetchedAt kept from first fetch', () => {
  const f = makeFakeSvc({ fetch: ok({ data: [] }) });
  G.fetchUpstream_(f.svc, 'TLM');
  f.setNow('2026-12-15T10:03:00+07:00');
  assert.equal(G.fetchUpstream_(f.svc, 'TLM').fetchedAt, '2026-12-15T10:00:00+07:00');
});

test('secret key and url override', () => {
  const f = makeFakeSvc({ fetch: ok({ data: [] }), props: { UPSTREAM_KEY_TLM: 's3cr3t' } });
  G.fetchUpstream_(f.svc, 'TLM');
  assert.ok(f.fetchCalls[0].endsWith('/exec?k=s3cr3t'));
  const g = makeFakeSvc({ fetch: ok({ data: [] }), props: { UPSTREAM_KEY_TLM: 's3cr3t', UPSTREAM_URL_TLM: 'https://x/exec?a=1' } });
  G.fetchUpstream_(g.svc, 'TLM');
  assert.equal(g.fetchCalls[0], 'https://x/exec?a=1&k=s3cr3t');
});

test('error text leaks neither url nor key', () => {
  const f = makeFakeSvc({ fetch: () => ({ status: 200, text: '<html>s3cr3t</html>' }), props: { UPSTREAM_KEY_TLM: 's3cr3t' } });
  const table = { 'test.up': { cap: 'view.summary', fn: (p, c, svc) => G.fetchUpstream_(svc, 'TLM') } };
  const r = G.handle_({ action: 'test.up' }, f.svc, table);
  assert.equal(r.error.code, 'UPSTREAM_FAILED');
  const s = JSON.stringify(r);
  assert.ok(!s.includes('s3cr3t') && !s.includes('AKfycb'));
});

test('emoji across a chunk boundary round-trips', () => {
  // stored JSON starts with {"body":{"data":" (17 units); emoji occupies units 29999-30000
  const payload = { data: 'a'.repeat(29982) + '😀' + 'b'.repeat(100) };
  const f = makeFakeSvc({ fetch: ok(payload) });
  G.fetchUpstream_(f.svc, 'TLM');
  assert.ok(Number(f.cacheMap.get('up:TLM:n').value) >= 2);
  const r = G.fetchUpstream_(f.svc, 'TLM');
  assert.equal(f.fetchCalls.length, 1);
  assert.deepEqual(plain(r.body), payload);
});
