import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G } = loadGas();

const PIN = '987654321';
const props = { CHART_SVC_USER: 'svc.chart', CHART_SVC_PIN: PIN };
const reply = (o) => ({ status: 200, text: JSON.stringify(o) });
const code = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('expected throw'); };

// Fake IP Dashboard: login issues tokenN; patients answers per the `patients` callback.
function legacy(patients) {
  const state = { logins: 0, patientCalls: 0 };
  const fetch = (url, opt) => {
    const b = opt.body;
    if (b.action === 'login') {
      state.logins++;
      return b.pin === PIN ? reply({ status: 'ok', token: 'tok' + state.logins, fullName: 'ผู้ใช้บริการ', role: 'ADMIN' }) : reply({ status: 'error' });
    }
    state.patientCalls++;
    return patients(b, state);
  };
  return { state, fetch };
}

test('chartToken_ logs in once and caches', () => {
  const l = legacy(() => reply({ status: 'ok' }));
  const f = makeFakeSvc({ props, fetch: l.fetch });
  assert.equal(G.chartToken_(f.svc), 'tok1');
  assert.equal(G.chartToken_(f.svc), 'tok1');
  assert.equal(l.state.logins, 1);
});

test('chartPost_ re-logs in once on unauthorized', () => {
  const l = legacy((b, s) => (b.token === 'tok1' ? reply({ status: 'unauthorized' }) : reply({ status: 'ok', rows: [1] })));
  const f = makeFakeSvc({ props, fetch: l.fetch });
  const r = G.chartPost_(f.svc, { action: 'patients' });
  assert.deepEqual(plain(r), { status: 'ok', rows: [1] });
  assert.equal(l.state.logins, 2);

  const l2 = legacy(() => reply({ status: 'unauthorized' }));
  const f2 = makeFakeSvc({ props, fetch: l2.fetch });
  const e = code(() => G.chartPost_(f2.svc, { action: 'patients' }));
  assert.equal(e.apiCode, 'UPSTREAM_FAILED');
  assert.equal(l2.state.logins, 2);
  assert.equal(l2.state.patientCalls, 2);
});

test('chartPost_ non-ok status -> UPSTREAM_FAILED', () => {
  const l = legacy(() => reply({ status: 'error', message: 'x' }));
  const f = makeFakeSvc({ props, fetch: l.fetch });
  assert.equal(code(() => G.chartPost_(f.svc, { action: 'patients' })).apiCode, 'UPSTREAM_FAILED');
  assert.equal(l.state.logins, 1);
});

test('missing service user -> Thai error, no PIN anywhere', () => {
  const l = legacy(() => reply({ status: 'ok' }));
  const f = makeFakeSvc({ fetch: l.fetch });
  const e = code(() => G.chartToken_(f.svc));
  assert.equal(e.apiMessage, 'ยังไม่ได้ตั้งผู้ใช้บริการของ IP Dashboard');
  assert.equal(f.postCalls.length, 0);

  const bad = makeFakeSvc({ props: { CHART_SVC_USER: 'svc.chart', CHART_SVC_PIN: '111222333' }, fetch: l.fetch });
  const e2 = code(() => G.chartToken_(bad.svc));
  assert.equal(e2.apiMessage, 'ผู้ใช้บริการของ IP Dashboard เข้าสู่ระบบไม่ได้');
  for (const text of [e.message, e2.message, e2.apiMessage, JSON.stringify(bad.postCalls)]) {
    assert.ok(!text.includes('111222333') && !text.includes(PIN));
  }
  assert.equal(bad.postCalls[0].body.pin, '***');
  assert.equal(bad.cacheMap.size, 0);
});

test('postUpstream_ HTML -> ระบบต้นทางปฏิเสธการเข้าถึง; bad status / JSON -> UPSTREAM_FAILED', () => {
  const run = (fetch) => code(() => G.postUpstream_(makeFakeSvc({ fetch }).svc, 'CHART', { action: 'x' }));
  const h = run(() => ({ status: 200, text: ' <!DOCTYPE html><html>' }));
  assert.equal(h.apiCode, 'UPSTREAM_FAILED'); assert.equal(h.apiMessage, 'ระบบต้นทางปฏิเสธการเข้าถึง');
  assert.equal(run(() => ({ status: 500, text: '{}' })).apiCode, 'UPSTREAM_FAILED');
  assert.equal(run(() => ({ status: 200, text: 'nope' })).apiCode, 'UPSTREAM_FAILED');
  assert.equal(run(() => { throw new Error('boom'); }).apiCode, 'UPSTREAM_FAILED');
});

test('postUpstream_ posts to the configured URL and honours ?k=', () => {
  const f = makeFakeSvc({ props: { UPSTREAM_KEY_AR: 'sek' }, fetch: () => reply({ ok: 1 }) });
  assert.deepEqual(plain(G.postUpstream_(f.svc, 'AR', { action: 'a' })), { ok: 1 });
  assert.match(f.postCalls[0].url, /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec\?k=sek$/);
});
