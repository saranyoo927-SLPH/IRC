import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { billBody } from '../fixtures/bill.js';
const { ctx: G } = loadGas();

const DENIED = 'ระบบต้นทางปฏิเสธการเข้าถึง';
const FAILED = 'ดึงข้อมูลการเรียกเก็บไม่สำเร็จ';
let svc, fetchCalls, cacheMap, reply;
const json = (o) => ({ status: 200, text: JSON.stringify(o) });
const build = (props, now) => {
  reply = () => json(billBody);
  ({ svc, fetchCalls, cacheMap } = makeFakeSvc({ ...(now ? { now } : {}), props: { PIN_PEPPER: 'pep', ...(props || {}) }, fetch: (url) => reply(url) }));
};
const call = (p) => G.handle_({ action: 'erp.billing', ...p }, svc);
beforeEach(() => build());

test('erp.billing: GET with action=all and fy, public, whitelisted reply', () => {
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(fetchCalls.length, 1);
  assert.match(fetchCalls[0], /[?&]action=all(&|$)/); assert.match(fetchCalls[0], /[?&]fy=2570(&|$)/);
  assert.ok(!/[?&]k=/.test(fetchCalls[0]));
  assert.equal(r.data.fyReturned, 2570);
  const d = r.data.data;
  assert.deepEqual(Object.keys(plain(d)).sort(), ['anc', 'hcDrug', 'ip', 'ipSum', 'kidney', 'lgo', 'mophClaim', 'ktpClaim', 'ofc', 'op', 'opFixed', 'ppFixed', 'otherFunds', 'pivot', 'pivotMap', 'rh', 'smt', 'telemed', 'timestamp'].sort());
  assert.equal(d.smt.summary.totalNet, 3000); assert.equal(d.smt.summary.heldReleased, 70);
  assert.equal(d.smt.byFund[0].remain, 700);
  assert.equal(d.op.summary.totalTlm, 9); assert.equal(d.op.months.length, 3);
  assert.equal(d.anc.months[0].labPreCnt, 8);
  assert.equal(d.rh.source, 'SMT');
  assert.equal(d.kidney.items[0].comp, 300);
  assert.equal(d.mophClaim.items[0].code, 'MORPROM_DM');
});

test('erp.billing: ppFixed passes with the opFixed whitelist; an old source without it gives null', () => {
  assert.equal(G.billClean_({}).ppFixed, null);
  const p = G.billClean_({ ppFixed: { totalIn: 5, totalOut: 0, net: 5, extra: 1, items: [{ month: 'ต.ค. 69', item: 'PP', amount: 5, note: 'รับโอน', hn: '990001' }] } }).ppFixed;
  assert.deepEqual(plain(p), { totalIn: 5, totalOut: 0, net: 5, items: [{ month: 'ต.ค. 69', item: 'PP', amount: 5, note: 'รับโอน' }] });
});

test('erp.billing: sends k= when UPSTREAM_KEY_BILL is set, as the first query parameter, before action', () => {
  build({ UPSTREAM_KEY_BILL: 'sekrit' });
  call({ fy: 2570 });
  assert.match(fetchCalls[0], /\?k=sekrit&action=all/);
  assert.equal((fetchCalls[0].match(/\?/g) || []).length, 1);
});

test('erp.billing: odd keys, patient rows and duplicate rows reach neither reply nor cache', () => {
  const r = call({ fy: 2570 });
  const out = JSON.stringify(plain(r));
  const cached = Array.from(cacheMap.entries()).map(([k, v]) => k + v.value).join('');
  [out, cached].forEach((t) => {
    ['patients', 'debug', 'duplicateRows', 'codeFixedItems', '"hn"', '990001', '990002', 'SHEET_SECRET_ID', 'bad key', 'extra'].forEach((s) => assert.ok(!t.includes(s), s));
  });
  assert.deepEqual(plain(r.data.data.smt.quality), { duplicateCount: 2, duplicateNet: 123.45, codeFixedCount: 3 });
  assert.deepEqual(plain(r.data.data.smt.byMonth[0].byFund), { OP: 300, IP: 550 });
  assert.ok(cacheMap.has('up:BILL:2570:n'));
});

test('erp.billing: second call within TTL does not hit upstream; other fy does', () => {
  call({ fy: 2570 }); call({ fy: '2570' });
  assert.equal(fetchCalls.length, 1);
  call({ fy: 2569 });
  assert.equal(fetchCalls.length, 2);
});

test('erp.billing: invalid fy and all are INVALID_INPUT, no upstream call', () => {
  ['abc', 2400, 'all', undefined, null, 2570.5].forEach((fy) => assert.equal(call({ fy }).error.code, 'INVALID_INPUT', String(fy)));
  assert.equal(fetchCalls.length, 0);
});

test('erp.billing: success:false -> fixed message, not cached', () => {
  reply = () => json({ success: false, error: 'SECRETTEXT stack' });
  const r = call({ fy: 2570 });
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, FAILED);
  assert.ok(!JSON.stringify(plain(r)).includes('SECRETTEXT'));
  call({ fy: 2570 });
  assert.equal(fetchCalls.length, 2);
  assert.equal(cacheMap.size, 0);
});

test('erp.billing: HTML page, forbidden and bare error -> denied text without upstream text', () => {
  [() => ({ status: 200, text: '<html>login</html>' }), () => json({ error: 'forbidden' }), () => json({ error: 'SECRETTEXT' }), () => json({ success: false, error: 'forbidden' })].forEach((fn) => {
    reply = fn;
    const r = call({ fy: 2570 });
    assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, DENIED);
    assert.ok(!JSON.stringify(plain(r)).includes('SECRETTEXT'));
  });
  assert.equal(cacheMap.size, 0);
});

test('erp.billing: non-200, bad JSON and thrown fetch -> UPSTREAM_FAILED', () => {
  [() => ({ status: 500, text: '' }), () => ({ status: 200, text: '{oops' }), () => { throw new Error('boom SECRETTEXT'); }].forEach((fn) => {
    reply = fn;
    const r = call({ fy: 2570 });
    assert.equal(r.error.code, 'UPSTREAM_FAILED');
    assert.ok(!JSON.stringify(plain(r)).includes('SECRETTEXT'));
  });
});

test('erp.billing: upstream fiscalYear differing from the request is reported as fyReturned', () => {
  reply = () => json({ ...billBody, fiscalYear: 2569 });
  assert.equal(call({ fy: 2570 }).data.fyReturned, 2569);
  reply = () => json({ ...billBody, fiscalYear: 'x' });
  assert.equal(call({ fy: 2569 }).data.fyReturned, null);
  build(undefined, '2028-12-15T10:00:00+07:00'); // current FY 2572, so 2571 and 2572 are in range
  reply = () => json({ ...billBody, fiscalYear: '2568' });
  assert.equal(call({ fy: 2572 }).data.fyReturned, 2568);
});

test('fyReturned: true, [2570] and blank string are null', () => {
  [true, [2570], ' ', '', null, '25 70', 2570.5 / 0].forEach((v) => {
    build();
    reply = () => json({ ...billBody, fiscalYear: v });
    assert.equal(call({ fy: 2570 }).data.fyReturned, null, JSON.stringify(v));
  });
});

test('whitelist: numbers coerced, strings capped, arrays capped, totalTlm stays null when absent', () => {
  const big = Array.from({ length: 400 }, (_, i) => ({ code: 'C' + i, name: 'n'.repeat(500), count: 'x', comp: '12.5' }));
  const body = { success: true, fiscalYear: 2570, ktpClaim: { summary: { totalComp: NaN }, items: big }, op: { summary: { totalCases: '7' }, months: Array.from({ length: 30 }, () => ({ month: 1 })) } };
  reply = () => json(body);
  const d = call({ fy: 2570 }).data.data;
  assert.equal(d.ktpClaim.items.length, 300);
  assert.equal(d.ktpClaim.items[0].name.length, 200); assert.equal(d.ktpClaim.items[0].count, 0); assert.equal(d.ktpClaim.items[0].comp, 12.5);
  assert.equal(d.ktpClaim.summary.totalComp, 0);
  assert.equal(d.op.months.length, 24); assert.equal(d.op.months[0].month, '1');
  assert.equal(d.op.summary.totalCases, 7); assert.equal(d.op.summary.totalTlm, null);
  assert.equal(d.smt, null);
});

test('whitelist: otherFunds totalTeacher/totalSrt stay null when absent, kept when present', () => {
  reply = () => json({ success: true, otherFunds: { summary: { totalSso: '3' }, months: [] } });
  let d = call({ fy: 2570 }).data.data;
  assert.equal(d.otherFunds.summary.totalSso, 3);
  assert.equal(d.otherFunds.summary.totalTeacher, null); assert.equal(d.otherFunds.summary.totalSrt, null);
  reply = () => json({ success: true, otherFunds: { summary: { totalTeacher: 0, totalSrt: '5' }, months: [] } });
  d = call({ fy: 2569 }).data.data;
  assert.equal(d.otherFunds.summary.totalTeacher, 0); assert.equal(d.otherFunds.summary.totalSrt, 5);
});

test('smt.byMonth.byFund keeps at most 60 well-formed keys', () => {
  const byFund = {}; for (let i = 0; i < 80; i++) byFund['F' + i] = i;
  reply = () => json({ success: true, smt: { byMonth: [{ month: 'ต.ค. 69', byFund }] } });
  assert.equal(Object.keys(plain(call({ fy: 2570 }).data.data.smt.byMonth[0].byFund)).length, 60);
});

test('fetchUpstreamQuery_: encodes values, uses & after an existing ?, never caches', () => {
  const body = plain(G.fetchUpstreamQuery_(svc, 'BILL', { action: 'all', fy: 'a b&c' }));
  assert.equal(body.success, true);
  assert.match(fetchCalls[0], /action=all&fy=a%20b%26c$/);
  assert.equal(cacheMap.size, 0);
});

test('home card: ok badge/metrics, public fy; fund count from pivot', () => {
  const c = plain(G.billHomeCard_(svc, 2570));
  assert.equal(c.state, 'ok');
  assert.deepEqual(c.badge, { label: 'ชดเชย', value: 76.3, unit: '%' }); // 3000 / (4000 - 70 paid later)
  assert.deepEqual(c.metrics, [{ label: 'ยอดชดเชย', value: 3000, unit: 'บาท' }, { label: 'จำนวนกองทุน', value: 2, unit: 'กองทุน' }]);
});

const withSmtSum = (o) => json({ ...billBody, smt: { ...billBody.smt, summary: { ...billBody.smt.summary, ...o } } });

test('home card: a transfer held and paid later counts once in the percentage base', () => {
  // 1,000 billed, 400 of it held first and paid in a later row: the sheet lists 1,400 but all of it was paid.
  reply = () => withSmtSum({ totalAmount: 1400, totalNet: 1000, heldPending: 0, heldReleased: 400 });
  assert.equal(plain(G.billHomeCard_(svc, 2570)).badge.value, 100);
});

test('home card: a transfer still held stays in the percentage base', () => {
  reply = () => withSmtSum({ totalAmount: 1000, totalNet: 600, heldPending: 400, heldReleased: 0 });
  assert.equal(plain(G.billHomeCard_(svc, 2570)).badge.value, 60);
});

test('home card: source without heldReleased keeps the plain percentage', () => {
  reply = () => withSmtSum({ totalAmount: 1000, totalNet: 600, heldReleased: undefined });
  assert.equal(plain(G.billHomeCard_(svc, 2570)).badge.value, 60);
});

test('home card: totalAmount <= 0 -> no badge; fund count falls back to smt.byFund', () => {
  reply = () => json({ ...billBody, pivot: { funds: [], totalAmount: 0 }, smt: { ...billBody.smt, summary: { ...billBody.smt.summary, totalAmount: 0 } } });
  const c = plain(G.billHomeCard_(svc, 2570));
  assert.equal(c.badge, null); assert.equal(c.metrics[1].value, 2);
});

test('home card: fy all or empty byMonth -> nodata (all makes no upstream call)', () => {
  assert.deepEqual(plain(G.billHomeCard_(svc, 'all')), { state: 'nodata' });
  assert.equal(fetchCalls.length, 0);
  reply = () => json({ ...billBody, smt: { ...billBody.smt, byMonth: [] } });
  assert.deepEqual(plain(G.billHomeCard_(svc, 2570)), { state: 'nodata' });
});

test('home.summary: upstream failure makes only the BILL card an error', () => {
  reply = (url) => (url.includes('action=all') && url.includes('fy=') ? json({ success: false }) : url.includes('action=all') ? json({ success: true, fiscalYear: 2570 }) : json({}));
  const r = G.handle_({ action: 'home.summary', fy: 2570 }, svc);
  assert.equal(r.ok, true);
  assert.equal(r.data.cards.BILL.state, 'error'); assert.equal(r.data.cards.BILL.message, FAILED);
  assert.ok(Object.keys(r.data.cards).length > 1);
  Object.keys(r.data.cards).filter((k) => k !== 'BILL').forEach((k) => assert.notEqual(r.data.cards[k].state, 'error', k));
});

test('setup: clearUpstreamCacheBill with no fy clears the current and previous year only', () => {
  const logs = []; G.Logger = { log: (m) => logs.push(String(m)) };
  build(undefined, '2027-12-15T10:00:00+07:00'); // current FY 2571
  G.makeServices_ = () => svc;
  try {
    G.makeUpstreamKeyBill();
    assert.ok(svc.props.get('UPSTREAM_KEY_BILL'));
    call({ fy: 2571 }); call({ fy: 2570 }); call({ fy: 2569 });
    assert.ok(cacheMap.has('up:BILL:2571:n')); assert.ok(cacheMap.has('up:BILL:2570:n'));
    G.clearUpstreamCacheBill();
    assert.ok(!cacheMap.has('up:BILL:2571:n')); assert.ok(!cacheMap.has('up:BILL:2570:n'));
    assert.ok(cacheMap.has('up:BILL:2569:n'));
    G.clearUpstreamCacheBill(2569);
    assert.ok(!cacheMap.has('up:BILL:2569:n'));
  } finally { delete G.Logger; delete G.makeServices_; }
});

test('home card: upstream answers another fiscal year -> nodata, loaded once', () => {
  reply = () => json({ ...billBody, fiscalYear: 2569 });
  assert.deepEqual(plain(G.billHomeCard_(svc, 2570)), { state: 'nodata' });
  assert.equal(fetchCalls.length, 1);
  build();
  reply = () => json({ ...billBody, fiscalYear: null });
  assert.equal(plain(G.billHomeCard_(svc, 2570)).state, 'ok'); // unknown data year is not a mismatch
});

test('erp.billing and home card: fy outside [FIRST_FY, current FY] -> INVALID_INPUT / nodata, no upstream call', () => {
  [2568, 2571, 2600].forEach((fy) => assert.equal(call({ fy }).error.code, 'INVALID_INPUT', String(fy)));
  assert.equal(call({ fy: 2569 }).ok, true); assert.equal(call({ fy: 2570 }).ok, true);
  const n = fetchCalls.length;
  [2568, 2571].forEach((fy) => assert.deepEqual(plain(G.billHomeCard_(svc, fy)), { state: 'nodata' }));
  assert.equal(fetchCalls.length, n);
});

test('whitelist: control characters are stripped from strings, tab/LF/CR and Thai text stay', () => {
  reply = () => json({ ...billBody, ktpClaim: { summary: {}, items: [{ code: 'K1', name: 'a\u0000b\u000Bc\u000Cd\u001Fe\u007Ff\u0008g\tห\nี\r', count: 1, comp: 2 }] } });
  assert.equal(call({ fy: 2570 }).data.data.ktpClaim.items[0].name, 'abcdefg\tห\nี\r');
});

test('erp.billing: { error:"other" } without success -> denied text; HTTP 500 -> exact fixed text', () => {
  reply = () => json({ error: 'other' });
  let r = call({ fy: 2570 });
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, DENIED);
  reply = () => ({ status: 500, text: '' });
  r = call({ fy: 2570 });
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, FAILED);
});
