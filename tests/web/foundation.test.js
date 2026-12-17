import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Fakes must exist before the modules are imported.
const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.location = { hash: '#/', hostname: 'example.org' };
globalThis.fetch = async () => { throw new Error('fetch not stubbed'); };

const { HUB_URL, LEGACY_URLS } = await import('../../web/js/config.js');
const { bus } = await import('../../web/js/bus.js');
const { esc, html, raw } = await import('../../web/js/html.js');
const { fmtNum, fmtBaht, fmtPct, fmtDateBE, monthLabelBE } = await import('../../web/js/format.js');
const S = await import('../../web/js/session.js');
const { api, ApiError } = await import('../../web/js/api.js');

const jsonRes = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj), json: async () => obj });
const listen = (name) => {
  const got = [];
  const fn = (e) => got.push(e.detail);
  bus.addEventListener(name, fn);
  return { got, stop: () => bus.removeEventListener(name, fn) };
};

beforeEach(() => {
  store.clear();
  globalThis.location = { hash: '#/', hostname: 'example.org' };
  globalThis.fetch = async () => { throw new Error('fetch not stubbed'); };
});

test('config exports', () => {
  assert.match(HUB_URL, /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/);
  assert.deepEqual(Object.keys(LEGACY_URLS), ['EXEC', 'BILL', 'FIN', 'FKPI', 'STRAT', 'AR', 'CHART', 'INST']);
});

test('html escapes values, keeps SafeHtml', () => {
  assert.equal(String(html`<b>${'<script>x</script>'}</b>`), '<b>&lt;script&gt;x&lt;/script&gt;</b>');
  assert.equal(String(html`<ul>${['a', '<i>'].map(x => html`<li>${x}</li>`)}</ul>`), '<ul><li>a</li><li>&lt;i&gt;</li></ul>');
  assert.equal(String(html`${null}${undefined}${false}`), '');
  assert.equal(esc(`"'&`), '&quot;&#39;&amp;');
  assert.equal(esc('<>'), '&lt;&gt;');
  assert.equal(String(html`${['<a>', raw('<b>'), 5, null]}`), '&lt;a&gt;<b>5');
  assert.equal(String(html`${raw('<u>')}${7}`), '<u>7');
});

test('format', () => {
  assert.equal(fmtNum(1234567), '1,234,567'); assert.equal(fmtBaht(1500), '฿1,500'); assert.equal(fmtBaht(43.5), '฿43.50');
  assert.equal(fmtPct(43.3333), '43.3%'); assert.equal(fmtDateBE('2026-10-31'), '31/10/2569');
  assert.equal(monthLabelBE('2026-10'), 'ต.ค. 2569'); assert.equal(fmtBaht(null), '—');
});

test('format edge cases', () => {
  assert.equal(fmtDateBE('2026-10-31T10:00:00+07:00'), '31/10/2569');
  assert.equal(monthLabelBE('2026-12'), 'ธ.ค. 2569');
  for (const bad of ['', null, undefined, NaN, 'abc']) {
    assert.equal(fmtDateBE(bad), '—');
    assert.equal(monthLabelBE(bad), '—');
    assert.equal(fmtNum(bad), '—');
    assert.equal(fmtPct(bad), '—');
  }
  assert.equal(fmtBaht(undefined), '—');
  assert.equal(fmtBaht(NaN), '—');
  assert.equal(fmtNum(0), '0');
});

test('session: hasCap, fy, unmask math', () => {
  assert.equal(S.getSession(), null);
  assert.equal(S.hasCap('view.summary'), true);
  assert.equal(S.hasCap('view.individual'), false);
  S.setSession({ token: 't', user: { username: 'u', displayName: 'U', role: 'X' }, caps: ['view.individual'] });
  assert.equal(S.getSession().token, 't');
  assert.equal(S.hasCap('view.individual'), true);
  assert.equal(S.hasCap('view.summary'), false);
  S.clearSession();
  assert.equal(S.getSession(), null);

  assert.equal(S.getFy(), null);
  S.setFy(2570);
  assert.equal(S.getFy(), 2570);
  store.set('irc.fy', 'abc');
  assert.equal(S.getFy(), null);

  assert.equal(S.unmaskRemainingSec(0), 0);
  S.setUnmaskUntil('2026-12-15T10:15:00+07:00');
  const end = Date.parse('2026-12-15T10:15:00+07:00');
  assert.equal(S.unmaskRemainingSec(end - 10000), 10);
  assert.equal(S.unmaskRemainingSec(end - 500), 1);
  assert.equal(S.unmaskRemainingSec(end + 5000), 0);
  S.setUnmaskUntil(null);
  assert.equal(S.unmaskRemainingSec(end - 10000), 0);
  store.set('irc.unmask', 'garbage');
  assert.equal(S.unmaskRemainingSec(0), 0);
});

test('api posts text/plain with token, returns data, tracks unmask', async () => {
  S.setSession({ token: 'tok1', user: {}, caps: [] });
  let seen;
  globalThis.fetch = async (url, opts) => {
    seen = { url, opts };
    return jsonRes({ ok: true, data: { x: 1 }, meta: { masked: false, unmaskUntil: '2026-12-15T10:15:00+07:00' } });
  };
  const changed = listen('unmask-changed');
  const online = listen('online');
  const data = await api('tlm.summary', { fy: 2570 });
  assert.deepEqual(data, { x: 1 });
  assert.equal(seen.url, HUB_URL);
  assert.equal(seen.opts.method, 'POST');
  assert.equal(seen.opts.headers['Content-Type'], 'text/plain;charset=utf-8');
  assert.notEqual(seen.opts.redirect, 'manual');
  assert.deepEqual(JSON.parse(seen.opts.body), { action: 'tlm.summary', token: 'tok1', fy: 2570 });
  assert.equal(store.get('irc.unmask'), '2026-12-15T10:15:00+07:00');
  assert.equal(changed.got.length, 1);
  assert.deepEqual(online.got, [{ online: true }]);

  // same value again: no further unmask-changed
  await api('tlm.summary');
  assert.equal(changed.got.length, 1);

  // null clears a stored grant and emits
  globalThis.fetch = async () => jsonRes({ ok: true, data: 1, meta: { masked: true, unmaskUntil: null } });
  await api('tlm.summary');
  assert.equal(store.has('irc.unmask'), false);
  assert.equal(changed.got.length, 2);
  changed.stop(); online.stop();
});

test('api without session sends no usable token', async () => {
  let body;
  globalThis.fetch = async (_u, o) => { body = JSON.parse(o.body); return jsonRes({ ok: true, data: 1, meta: {} }); };
  await api('home.summary');
  assert.equal(body.token ?? null, null);
  assert.equal(body.action, 'home.summary');
});

test('api AUTH_REQUIRED clears session and emits auth-required with returnTo', async () => {
  globalThis.location = { hash: '#/tlm/patients', hostname: 'x' };
  S.setSession({ token: 'old', user: {}, caps: [] });
  globalThis.fetch = async () => jsonRes({ ok: false, error: { code: 'AUTH_REQUIRED', message: 'กรุณาเข้าสู่ระบบ' } });
  const auth = listen('auth-required');
  await assert.rejects(api('tlm.patients'), (e) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.code, 'AUTH_REQUIRED');
    assert.equal(e.message, 'กรุณาเข้าสู่ระบบ');
    return true;
  });
  assert.equal(S.getSession(), null);
  assert.deepEqual(auth.got, [{ returnTo: '#/tlm/patients' }]);
  auth.stop();
});

test('api AUTH_REQUIRED returnTo falls back to #/', async () => {
  globalThis.location = { hash: '', hostname: 'x' };
  globalThis.fetch = async () => jsonRes({ ok: false, error: { code: 'AUTH_REQUIRED', message: 'm' } });
  const auth = listen('auth-required');
  await assert.rejects(api('a.b'));
  assert.deepEqual(auth.got, [{ returnTo: '#/' }]);
  auth.stop();
});

test('api non-auth server errors keep the session and report online', async () => {
  S.setSession({ token: 'keep', user: {}, caps: [] });
  globalThis.fetch = async () => jsonRes({ ok: false, error: { code: 'FORBIDDEN', message: 'ไม่มีสิทธิ์' } });
  const online = listen('online');
  const auth = listen('auth-required');
  await assert.rejects(api('admin.users'), (e) => e.code === 'FORBIDDEN' && e.message === 'ไม่มีสิทธิ์');
  assert.equal(S.getSession().token, 'keep');
  assert.deepEqual(online.got, [{ online: true }]);
  assert.equal(auth.got.length, 0);
  online.stop(); auth.stop();
});

test('api network failure → NETWORK and online=false; success → online=true', async () => {
  const online = listen('online');
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(api('home.summary', { pin: '123456' }), (e) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.code, 'NETWORK');
    assert.equal(e.message, 'ติดต่อเซิร์ฟเวอร์ไม่ได้');
    assert.ok(!e.message.includes('123456'));
    return true;
  });
  globalThis.fetch = async () => jsonRes({ ok: true, data: 1, meta: {} });
  await api('home.summary');
  assert.deepEqual(online.got, [{ online: false }, { online: true }]);
  online.stop();
});

test('api non-JSON response → NETWORK', async () => {
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<html>Google error</html>' });
  const online = listen('online');
  await assert.rejects(api('home.summary'), (e) => e.code === 'NETWORK' && e.message === 'ติดต่อเซิร์ฟเวอร์ไม่ได้');
  assert.deepEqual(online.got, [{ online: false }]);
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{"foo":1}' });
  await assert.rejects(api('home.summary'), (e) => e.code === 'NETWORK');
  online.stop();
});

test('api never logs params, tokens or bodies', async () => {
  const logged = [];
  const orig = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...a) => logged.push(a.join(' '));
  try {
    S.setSession({ token: 'SECRETTOKEN', user: {}, caps: [] });
    globalThis.fetch = async () => { throw new Error('boom'); };
    await assert.rejects(api('auth.login', { pin: '987654' }));
    globalThis.fetch = async () => jsonRes({ ok: false, error: { code: 'FORBIDDEN', message: 'x' } });
    await assert.rejects(api('auth.login', { pin: '987654' }));
  } finally { Object.assign(console, orig); }
  assert.equal(logged.join('\n').includes('987654'), false);
  assert.equal(logged.join('\n').includes('SECRETTOKEN'), false);
});

test('format: sign placement, zero edges, strict numeric parsing', () => {
  assert.equal(fmtBaht(-1500), '-฿1,500');
  assert.equal(fmtBaht(-43.5), '-฿43.50');
  assert.equal(fmtNum(-1234), '-1,234');
  assert.equal(fmtPct(-12.34), '-12.3%');
  assert.equal(fmtNum(-0), '0');
  assert.equal(fmtBaht(-0.001), '฿0.00');
  assert.equal(fmtPct(-0.04), '0.0%');
  assert.equal(fmtNum('1500'), '1,500');
  assert.equal(fmtNum(' 1500 '), '1,500');
  for (const bad of ['  ', '', true, false, [], {}, '1,234', Infinity, -Infinity, 'x']) {
    assert.equal(fmtNum(bad), '—');
    assert.equal(fmtBaht(bad), '—');
    assert.equal(fmtPct(bad), '—');
  }
});

test('api opts.withMeta resolves {data, meta}; default unchanged', async () => {
  globalThis.fetch = async () => jsonRes({ ok: true, data: { x: 1 }, meta: { masked: false, unmaskUntil: null } });
  const r = await api('tlm.rows', { fy: 2570 }, { withMeta: true });
  assert.deepEqual(r, { data: { x: 1 }, meta: { masked: false, unmaskUntil: null } });
  assert.deepEqual(await api('tlm.rows', { fy: 2570 }), { x: 1 });
});

test('fyLabel, fyList and pageSlice', async () => {
  const { fyLabel, fyList, currentFyBE } = await import('../../web/js/format.js');
  const { pageSlice, pagerHtml } = await import('../../web/js/dmis/view-util.js');
  assert.equal(fyLabel(2569), 'ปีงบ 2569 (ต.ค.68–ก.ย.69)');
  assert.equal(fyLabel(2570), 'ปีงบ 2570 (ต.ค.69–ก.ย.70)');
  assert.deepEqual(fyList(2570), [2570, 2569]);
  assert.deepEqual(fyList(2568), [2569]);
  assert.equal(currentFyBE(Date.parse('2026-12-17T05:00:00Z')), 2570);
  const rows = Array.from({ length: 250 }, (_, i) => i);
  assert.deepEqual([pageSlice(rows, 1).rows.length, pageSlice(rows, 3).rows.length, pageSlice(rows, 3).pages], [100, 50, 3]);
  assert.equal(pageSlice(rows, 9).page, 3);
  assert.equal(pageSlice([], 1).pages, 1);
  assert.ok(pagerHtml(1, 3).includes('data-pg="-1" disabled') && !pagerHtml(1, 3).includes('data-pg="1" disabled'));
});
