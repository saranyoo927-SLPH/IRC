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
test('homeProviders_ is fresh each call and has EXEC, TLM, DMIS, CHART, AR, INST, BILL, FIN, FKPI, STRAT and PP', () => {
  const a = G.homeProviders_(); a.X = 1;
  assert.deepEqual(Array.from(Object.keys(G.homeProviders_())), ['EXEC', 'TLM', 'DMIS', 'CHART', 'AR', 'INST', 'BILL', 'FIN', 'FKPI', 'STRAT', 'PP']);
});

test('home: PP card ok/nodata and home cache key includes the PP version', () => {
  assert.deepEqual(plain(call({ fy: 2570 }).data.cards.PP), { state: 'nodata' });
  // A synced slot: settings point at slot A, whose AGG row holds the cards.
  const agg = (cards) => [{ run_id: 'r1', kind: 'cards', key: '', value_json: JSON.stringify(cards) }];
  svc.store('pp').ensureSheet('AGG_2570_A', ['run_id', 'kind', 'key', 'value_json']);
  G.ppSetSettings_(svc, { 'fy.2570.slot': 'A', 'fy.2570.run_id': 'r1', 'fy.2570.synced_at': '2026-12-15T02:00:00+07:00' }, 'system');
  svc.props.set('PP_VER', 'r1');
  svc.store('pp:raw').writeAll('AGG_2570_A', agg({ expected: 2000, paid: 1500, atRisk: 300, matchRate: 80, critical: 1 }));
  let r = call({ fy: 2570 });
  assert.deepEqual(plain(r.data.cards.PP), {
    state: 'ok', badge: { label: 'ได้รับ', value: 75, unit: '%' },
    metrics: [{ label: 'PP(AI) ที่ได้รับ', value: 1500, unit: 'บาท' }, { label: 'Revenue at Risk', value: 300, unit: 'บาท' }],
  });
  // The cached home result is dropped once a new sync changes the PP version (the sync sets PP_VER as it flips the slot).
  svc.store('pp:raw').writeAll('AGG_2570_A', agg({ expected: 3, paid: 1, atRisk: 0, matchRate: 0, critical: 0 }));
  assert.equal(call({ fy: 2570 }).data.cards.PP.badge.value, 75, 'same version: cached');
  G.ppSetSettings_(svc, { 'fy.2570.run_id': 'r2' }, 'system');
  svc.props.set('PP_VER', 'r2');
  r = call({ fy: 2570 });
  assert.equal(r.data.cards.PP.badge.value, 33.3);
  // No expected amount: 0, not NaN.
  svc.store('pp:raw').writeAll('AGG_2570_A', agg({ expected: 0, paid: 5, atRisk: 0, matchRate: 0, critical: 0 }));
  G.ppSetSettings_(svc, { 'fy.2570.run_id': 'r3' }, 'system');
  svc.props.set('PP_VER', 'r3');
  assert.equal(call({ fy: 2570 }).data.cards.PP.badge.value, 0);
  // A PP failure never blanks the page.
  assert.equal(plain(call({ fy: 'all' }).data.cards.PP).state, 'nodata');
});

test('home: the page works when the PP store cannot open; the cache key follows the PP_VER property only', () => {
  const orig = svc.store;
  const opened = [];
  svc.store = (db) => {
    if (db === 'pp' || db === 'pp:raw') { opened.push(db); throw G.apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน PP Claim กรุณารัน setup อีกครั้ง'); }
    return orig.call(svc, db);
  };
  try {
    const r = call({ fy: 2570 });
    assert.equal(r.ok, true);
    assert.equal(r.data.cards.TLM.state, 'ok');
    assert.deepEqual(plain(r.data.cards.PP), { state: 'error', message: 'ยังไม่ได้ติดตั้งส่วน PP Claim กรุณารัน setup อีกครั้ง' });
    // A cache hit never opens IRC-PP: the version is a script property.
    opened.length = 0;
    assert.equal(G.ppVersion_(svc), '0');
    assert.deepEqual(opened, []);
  } finally { svc.store = orig; }
  const homeKeys = () => [...cacheMap.keys()].filter((k) => k.startsWith('home:2570:') && k.endsWith(':n'));
  call({ fy: 2570 });
  assert.deepEqual(homeKeys().map((k) => k.split(':')[4]), ['0']);
  svc.props.set('PP_VER', 'r9');
  call({ fy: 2570 });
  assert.deepEqual(homeKeys().map((k) => k.split(':')[4]).sort(), ['0', 'r9']);
  // A property that cannot be read reads as '0'.
  const get = svc.props.get;
  svc.props.get = (k) => { if (k === 'PP_VER') throw new Error('props down'); return get(k); };
  try { assert.equal(G.ppVersion_(svc), '0'); } finally { svc.props.get = get; }
});
