import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { finSource, pfSource } from '../fixtures/fin.js';
import fx from '../fixtures/tlm-upstream.js';
const { ctx: G } = loadGas();

const DENIED = 'ระบบต้นทางปฏิเสธการเข้าถึง';
const FAILED = 'ดึงข้อมูลการเงินไม่สำเร็จ';
const D70_URL = 'AKfycbyMOLe9Dv8tbAbDPlybZW0z1E8UekssbqQ1LMToivA_PvuGvKAIEcc9OF-qtxnQx2iPMA';
let svc, fetchCalls, cacheMap, reply;
const json = (o) => ({ status: 200, text: JSON.stringify(o) });
const body = (over) => ({
  success: true, fiscalYear: 2570, sources: { fin: 'x' }, fin: finSource(), planfin: pfSource(),
  hrd: { grandTotal: 9, staff: [{ name: 'ก' }] }, tps: { score: 1 }, debug: 'x', ...(over || {}),
});
const build = (props) => {
  reply = () => json(body());
  ({ svc, fetchCalls, cacheMap } = makeFakeSvc({ props: { PIN_PEPPER: 'pep', ...(props || {}) }, fetch: (url) => reply(url) }));
};
const call = (p) => G.handle_({ action: 'erp.fin', ...p }, svc);
beforeEach(() => build());

test('erp.fin: GET action=all (no fy), only fin and planfin, whitelist cache, TTL reuse, cachedAt', () => {
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(fetchCalls.length, 1);
  assert.ok(fetchCalls[0].includes(D70_URL));
  assert.match(fetchCalls[0], /[?&]action=all(&|$)/); assert.ok(!/fy=/.test(fetchCalls[0])); assert.ok(!/[?&]k=/.test(fetchCalls[0]));
  assert.deepEqual(Object.keys(plain(r.data)).sort(), ['fin', 'planfin']);
  assert.equal(r.data.fin.state, 'ok'); assert.equal(r.data.planfin.state, 'ok');
  const cached = Array.from(cacheMap.entries()).filter(([k]) => k.startsWith('up:D70:') && !k.endsWith(':n')).map(([, v]) => v.value).join('');
  const parsed = JSON.parse(cached);
  assert.deepEqual(Object.keys(parsed).sort(), ['fetchedAt', 'fin', 'fiscalYear', 'planfin', 'risk', 'tps', 'uc']);
  assert.equal(parsed.fiscalYear, 2570);
  // The cache holds the parsed TpsOut (the raw upstream `{ score: 1 }` is not parseable, so it is { state: 'nodata' }), never the raw object.
  assert.equal(parsed.tps.state, 'nodata'); assert.ok(!('score' in parsed.tps));
  [JSON.stringify(r.data), cached].forEach((t) => ['hrd', 'debug', 'sources', 'table', 'secretRows'].forEach((w) => assert.ok(!t.includes('"' + w + '"'), w)));
  assert.ok(r.meta.cachedAt);
  call({ fy: 2570 });
  assert.equal(fetchCalls.length, 1);
});

test('erp.fin: sends k= when UPSTREAM_KEY_D70 is set', () => {
  build({ UPSTREAM_KEY_D70: 'sekrit' });
  call({ fy: 2570 });
  assert.match(fetchCalls[0], /\?k=sekrit&action=all/);
});

test('erp.fin: bad fy -> INVALID_INPUT without upstream call; no token is fine', () => {
  ['abc', 2400, 'all', 2571].forEach((fy) => assert.equal(call({ fy }).error.code, 'INVALID_INPUT', String(fy)));
  assert.equal(fetchCalls.length, 0);
  assert.equal(call({ fy: 2570 }).ok, true);
});

test('erp.fin: call-level failures are fixed Thai text and never cached', () => {
  reply = () => json({ success: false, error: 'SECRETTEXT' });
  let r = call({ fy: 2570 });
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, FAILED);
  call({ fy: 2570 });
  assert.equal(fetchCalls.length, 2);
  [() => ({ status: 200, text: '<html>x</html>' }), () => json({ error: 'forbidden' })].forEach((f) => {
    build(); reply = f; r = call({ fy: 2570 });
    assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, DENIED);
    call({ fy: 2570 }); assert.equal(fetchCalls.length, 2);
  });
  build(); reply = () => json({ error: 'SECRETTEXT' });
  r = call({ fy: 2570 });
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.ok(!JSON.stringify(r).includes('SECRETTEXT'));
  build(); reply = () => ({ status: 500, text: 'x' });
  assert.equal(call({ fy: 2570 }).error.code, 'UPSTREAM_FAILED');
  assert.equal(cacheMap.size, 0);
});

test('erp.fin: fin.error makes only the fin section an error', () => {
  reply = () => json(body({ fin: { error: 'SECRETTEXT' } }));
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(r.data.fin.state, 'error'); assert.equal(r.data.planfin.state, 'ok');
  assert.ok(!JSON.stringify(r).includes('SECRETTEXT'));
});

test('home card: ok metrics, wrong fy / monthsFilled 0 -> nodata', () => {
  assert.deepEqual(plain(G.finHomeCard_(svc, 2570)), { state: 'ok', badge: null, metrics: [{ label: 'รายรับรวม', value: 45.35, unit: 'ล้านบาท', dp: 2 }, { label: 'รายจ่ายรวม', value: 34.8, unit: 'ล้านบาท', dp: 2 }] });
  const n = fetchCalls.length;
  assert.deepEqual(plain(G.finHomeCard_(svc, 2568)), { state: 'nodata' });
  assert.equal(fetchCalls.length, n);
  build(); reply = () => json(body({ fin: { ...finSource(), fy: 2569 } }));
  assert.deepEqual(plain(G.finHomeCard_(svc, 2570)), { state: 'nodata' });
  build(); reply = () => json(body({ fin: { ...finSource(), monthsFilled: 0 } }));
  assert.deepEqual(plain(G.finHomeCard_(svc, 2570)), { state: 'nodata' });
});

test('home.summary: fin.error or upstream failure makes only the FIN card an error', () => {
  const route = (alt) => (url) => (String(url).includes(D70_URL) ? alt() : json(fx));
  [() => json(body({ fin: { error: 'x' } })), () => json({ success: false })].forEach((alt) => {
    ({ svc, fetchCalls, cacheMap } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: route(alt) }));
    const r = G.handle_({ action: 'home.summary', fy: 2570 }, svc);
    assert.equal(r.ok, true); assert.equal(r.data.cards.FIN.state, 'error'); assert.ok(r.data.cards.FIN.message);
    assert.equal(r.data.cards.AR.state, 'nodata');
  });
});

test('setup: shareUpstreamKeyD70WithBill copies the key, clears cache, never logs it', () => {
  const logs = []; G.Logger = { log: (m) => logs.push(String(m)) };
  build({ UPSTREAM_KEY_BILL: 'billsecret99' });
  G.makeServices_ = () => svc;
  try {
    call({ fy: 2570 });
    assert.ok(cacheMap.has('up:D70:n'));
    G.shareUpstreamKeyD70WithBill();
    assert.equal(svc.props.get('UPSTREAM_KEY_D70'), 'billsecret99');
    assert.ok(!cacheMap.has('up:D70:n'));
    assert.ok(!logs.join('\n').includes('billsecret99'));
    G.clearUpstreamCacheD70();
    build(); G.makeServices_ = () => svc;
    G.shareUpstreamKeyD70WithBill();
    assert.equal(svc.props.get('UPSTREAM_KEY_D70'), null);
    assert.ok(logs[logs.length - 1].includes('makeUpstreamKeyBill'));
    G.makeUpstreamKeyD70();
    assert.ok(svc.props.get('UPSTREAM_KEY_D70'));
  } finally { delete G.Logger; delete G.makeServices_; }
});

test('d70Load_: top-level fiscalYear fills a missing section fy (ok and nodata states)', () => {
  const noFy = (o) => { const c = JSON.parse(JSON.stringify(o)); delete c.fy; return c; };
  reply = () => json(body({ fiscalYear: 2569, fin: noFy(finSource()), planfin: noFy(pfSource()) }));
  let r = call({ fy: 2570 });
  assert.equal(r.data.fin.fy, 2569); assert.equal(r.data.planfin.fy, 2569);
  // the home card treats the mismatched fallback year as nodata
  assert.deepEqual(plain(G.finHomeCard_(svc, 2570)), { state: 'nodata' });
  // nodata sections get the fallback too
  build(); reply = () => json(body({ fiscalYear: 2570, fin: { monthsFilled: 0, table: { rows: [] } }, planfin: { status: 'empty' } }));
  r = call({ fy: 2570 });
  assert.equal(r.data.fin.state, 'nodata'); assert.equal(r.data.fin.fy, 2570);
  assert.equal(r.data.planfin.state, 'nodata'); assert.equal(r.data.planfin.fy, 2570);
  // a section's own fy wins; no top-level year leaves null
  build(); reply = () => json(body({ fiscalYear: 2569 }));
  assert.equal(call({ fy: 2570 }).data.fin.fy, 2570);
  build(); reply = () => json(body({ fiscalYear: undefined, fin: { ...finSource(), fy: undefined } }));
  assert.equal(call({ fy: 2570 }).data.fin.fy, null);
});

test('erp.fin: forbidden and a bare { error } without success -> denied text, never cached', () => {
  [{ error: 'forbidden' }, { error: 'other' }, { success: false, error: 'forbidden' }].forEach((o) => {
    build(); reply = () => json(o);
    const r = call({ fy: 2570 });
    assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, DENIED);
    assert.equal(cacheMap.size, 0);
  });
});

test('erp.fin: HTTP 500 gives exactly the fixed failure text', () => {
  reply = () => ({ status: 500, text: 'x' });
  const r = call({ fy: 2570 });
  assert.equal(r.error.code, 'UPSTREAM_FAILED');
  assert.equal(r.error.message, 'ดึงข้อมูลการเงินไม่สำเร็จ');
});

test('setup: clearUpstreamCacheD70 makes erp.fin fetch again', () => {
  G.Logger = { log: () => {} };
  G.makeServices_ = () => svc;
  try {
    call({ fy: 2570 }); call({ fy: 2570 });
    assert.equal(fetchCalls.length, 1);
    G.clearUpstreamCacheD70();
    call({ fy: 2570 });
    assert.equal(fetchCalls.length, 2);
  } finally { delete G.Logger; delete G.makeServices_; }
});
