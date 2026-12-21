import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { grid, header, names, objects } from '../fixtures/ar.js';
const { ctx: G } = loadGas();

const KEYS = ['ag', 'cl', 'cp', 'db', 'fn', 'md', 'ou', 'pd', 'st'];
let svc, fetchCalls, body;
const call = (action, p) => G.handle_({ action, ...(p || {}) }, svc);
const setup = (b) => {
  body = b;
  ({ svc, fetchCalls } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: () => ({ status: 200, text: JSON.stringify(body) }) }));
};
beforeEach(() => setup(grid));

test('arNormalize_ 2D array with summary row above header', () => {
  const r = plain(G.arNormalize_(grid));
  assert.equal(r.rows.length, 3);
  r.rows.forEach((x) => assert.deepEqual(Object.keys(x).sort(), KEYS));
  assert.deepEqual(r.rows[0], { fn: 'UCS', db: 1234.5, cp: 1000, pd: 400, ou: 600, md: 'ต.ค.69', st: 'ค้างชำระ', ag: '45', cl: 'ส่งแล้ว' });
  assert.equal(r.rows[1].db, -500);
  assert.equal(r.rows[1].ag, 'ต้องตรวจสอบสูตรอายุหนี้');
  assert.deepEqual(r.rows[2], { fn: 'ไม่ระบุ', db: 2000, cp: 0, pd: 0, ou: 0, md: 'ไม่ระบุ', st: 'ไม่ระบุ', ag: 'ไม่ระบุ', cl: 'ไม่ระบุ' });
  assert.equal(r.asOf, null);
});

test('arNormalize_ object rows with alternate header names, {data:[...]}, asOf', () => {
  const a = plain(G.arNormalize_(objects));
  assert.equal(a.rows.length, 2);
  a.rows.forEach((x) => assert.deepEqual(Object.keys(x).sort(), KEYS));
  assert.deepEqual(a.rows[0], { fn: 'UCS', db: 1000, cp: 800, pd: 300, ou: 500, md: 'ต.ค.69', st: 'ค้างชำระ', ag: '30', cl: 'ส่งแล้ว' });
  const b = plain(G.arNormalize_({ data: objects, asOf: '16/12/2569' }));
  assert.equal(b.rows.length, 2); assert.equal(b.asOf, '16/12/2569');
  assert.equal(plain(G.arNormalize_({ items: objects, updatedAt: 'x' })).asOf, 'x');
  assert.equal(plain(G.arNormalize_({ rows: objects, timestamp: 5 })).asOf, null);
});

test('arNormalize_ no header row / junk -> empty rows', () => {
  assert.deepEqual(plain(G.arNormalize_([['a', 'b'], ['c', 'd']])), { asOf: null, rows: [] });
  assert.deepEqual(plain(G.arNormalize_([header.slice(0, 2), ['x', 'y']])).rows, []);
  assert.deepEqual(plain(G.arNormalize_(null)), { asOf: null, rows: [] });
  assert.deepEqual(plain(G.arNormalize_({ foo: 1 })), { asOf: null, rows: [] });
});

test('arCanon_ and arNum_', () => {
  assert.equal(G.arCanon_('  ภาระหนี้\u00A0 รอชำระ\n'), 'ภาระหนี้ รอชำระ');
  assert.equal(G.arCanon_(null), '');
  assert.equal(G.arNum_('1,234.50 บาท'), 1234.5);
  assert.equal(G.arNum_('(500)'), -500);
  assert.equal(G.arNum_('abc'), 0);
  assert.equal(G.arNum_(7), 7);
  assert.equal(G.arNum_(undefined), 0);
});

test('ar.data: public, 9 keys per row, no personal value anywhere in the response', () => {
  const r = call('ar.data');
  assert.equal(r.ok, true);
  assert.equal(r.data.rows.length, 3);
  plain(r.data.rows).forEach((x) => assert.deepEqual(Object.keys(x).sort(), KEYS));
  assert.equal(r.data.asOf, null);
  const text = JSON.stringify(plain(r));
  names.forEach((n) => assert.equal(text.includes(n), false, 'leak'));
});

test('ar.data: upstream failure -> UPSTREAM_FAILED, no personal value in error, recovers after', () => {
  setup({ ok: false });
  const r = call('ar.data');
  assert.equal(r.ok, false); assert.equal(r.error.code, 'UPSTREAM_FAILED');
  const text = JSON.stringify(plain(r));
  names.forEach((n) => assert.equal(text.includes(n), false));
  body = grid; // source recovers: the failure body must not have stayed cached
  const r2 = call('ar.data');
  assert.equal(r2.ok, true); assert.equal(r2.data.rows.length, 3);
});

test('ar.data: non-json upstream -> UPSTREAM_FAILED; no header row -> rows []', () => {
  ({ svc } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: () => ({ status: 200, text: '<html>x</html>' }) }));
  assert.equal(call('ar.data').error.code, 'UPSTREAM_FAILED');
  setup([['a', 'b'], ['c', 'd']]);
  const r = call('ar.data');
  assert.equal(r.ok, true); assert.deepEqual(plain(r.data), { asOf: null, rows: [] });
});

test('ar.data is cached for the upstream TTL', () => {
  call('ar.data'); const n = fetchCalls.length; call('ar.data');
  assert.equal(fetchCalls.length, n);
});

test('arHomeCard_: ok badge and metrics', () => {
  const c = plain(G.arHomeCard_(svc, 2570));
  assert.equal(c.state, 'ok');
  // FR1: the card also names OPD UC, so its figures (IPD only) say IPD
  assert.deepEqual(c.badge, { label: 'เก็บได้ (IPD)', value: (700 / 1800) * 100, unit: '%' });
  assert.deepEqual(c.metrics, [{ label: 'ลูกหนี้คงเหลือ (IPD)', value: 1100, unit: 'บาท' }, { label: 'จำนวนราย (IPD)', value: 3, unit: 'ราย' }]);
});

test('arHomeCard_: cp sum 0 -> badge null; no rows -> nodata; failure throws', () => {
  setup([{ fn: 'UCS', db: 10, ou: 10 }]);
  const c = plain(G.arHomeCard_(svc, 'all'));
  assert.equal(c.state, 'ok'); assert.equal(c.badge, null);
  setup([['a'], ['b']]);
  assert.deepEqual(plain(G.arHomeCard_(svc, 2570)), { state: 'nodata' });
  setup({ ok: false });
  assert.throws(() => G.arHomeCard_(svc, 2570), (e) => e.apiCode === 'UPSTREAM_FAILED');
});

test('home.summary carries the AR card, isolated', () => {
  const r = call('home.summary', { fy: 2570 });
  assert.equal(r.ok, true); assert.equal(r.data.cards.AR.state, 'ok');
});
