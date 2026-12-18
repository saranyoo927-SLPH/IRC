import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { finSource, pfSource } from '../fixtures/fin.js';
import { tpsSource, riskSource, ucSource } from '../fixtures/fkpi.js';
import fx from '../fixtures/tlm-upstream.js';
const { ctx: G } = loadGas();

const { ev } = loadGas();
const D70_URL = ev(`upstreamUrl_({ props: { get: function () { return null; } } }, 'D70')`);
let svc, fetchCalls, cacheMap, reply;
const json = (o) => ({ status: 200, text: JSON.stringify(o) });
const body = (over) => ({
  success: true, fiscalYear: 2570, sources: { fin: 'x' }, fin: finSource(), planfin: pfSource(),
  hrd: { grandTotal: 9, staff: [{ name: 'ก' }] }, tps: tpsSource(), risk: riskSource(), uc: ucSource(), ...(over || {}),
});
const build = () => {
  reply = () => json(body());
  ({ svc, fetchCalls, cacheMap } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: (url) => reply(url) }));
};
const call = (p, action = 'erp.fkpi') => G.handle_({ action, ...p }, svc);
const cachedText = () => Array.from(cacheMap.entries()).filter(([k]) => k.startsWith('up:D70:') && !k.endsWith(':n')).map(([, v]) => v.value).join('');
beforeEach(() => build());

test('erp.fkpi: one GET, three parsed sections, cache reuse, cachedAt', () => {
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(fetchCalls.length, 1);
  assert.ok(fetchCalls[0].includes(D70_URL));
  assert.deepEqual(Object.keys(plain(r.data)).sort(), ['risk', 'tps', 'uc']);
  assert.equal(r.data.tps.summary.grade, 'C');
  assert.ok(r.meta.cachedAt);
  call({ fy: 2570 });
  assert.equal(fetchCalls.length, 1);
  [JSON.stringify(r.data), cachedText()].forEach((t) => ['F', 'hrd', 'sources'].forEach((w) => assert.ok(!t.includes('"' + w + '":'), w)));
});

test('erp.fkpi: a Plan 6 cache entry without the new sections is refetched', () => {
  G.cachePutJson_(svc, 'up:D70', { fiscalYear: 2570, fin: { state: 'ok', fy: 2570 }, planfin: { state: 'ok', fy: 2570 }, fetchedAt: '2026-12-01T00:00:00Z' }, 600);
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.equal(fetchCalls.length, 1);
  assert.equal(r.data.tps.state, 'ok');
});

test('erp.fkpi: one broken section does not touch the others', () => {
  reply = () => json(body({ tps: { error: 'boom' } }));
  const r = call({ fy: 2570 });
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.data.tps), { state: 'error', message: 'อ่านชีต TPS ไม่สำเร็จ' });
  assert.equal(r.data.risk.state, 'ok');
  assert.ok(!JSON.stringify(plain(r)).includes('boom'));
  const f = call({ fy: 2570 }, 'erp.fin');
  assert.equal(f.data.fin.state, 'ok');
});

test('erp.fkpi: sections without fy take the workbook year', () => {
  const nf = (o) => { delete o.fy; return o; };
  reply = () => json(body({ tps: nf(tpsSource()), risk: nf(riskSource()), uc: nf(ucSource()) }));
  const r = call({ fy: 2570 });
  assert.equal(r.data.tps.fy, 2570); assert.equal(r.data.risk.fy, 2570); assert.equal(r.data.uc.fy, 2570);
});

test('erp.fkpi: public caller allowed; fy out of range -> INVALID_INPUT', () => {
  assert.equal(call({ fy: 2570 }).ok, true);
  ['abc', 2400, 'all', 2571].forEach((fy) => assert.equal(call({ fy }).error.code, 'INVALID_INPUT', String(fy)));
});

test('home FKPI card: grade badge, TPS score and latest Risk Score', () => {
  assert.deepEqual(plain(G.fkpiHomeCard_(svc, 2570)), {
    state: 'ok',
    badge: { label: 'เกรด TPS', value: 'C', unit: 'พอใช้' },
    metrics: [{ label: 'คะแนน TPS', value: 9.5, unit: '/ 15' }, { label: 'Risk Score (ธ.ค.69)', value: 3, unit: '/ 6' }],
  });
  assert.deepEqual(plain(G.fkpiHomeCard_(svc, 2568)), { state: 'nodata' });
});

test('home FKPI card: blank latest month gives the label without empty brackets', () => {
  const rs = riskSource(); rs.monthly = rs.monthly.map((m, i, all) => (i === all.length - 1 || typeof m !== 'object' ? m : m)).filter((m) => typeof m === 'object' && m);
  reply = () => json(body({ risk: { ...rs, monthly: rs.monthly.map((m) => ({ ...m, month: '' })) } }));
  const c = plain(G.fkpiHomeCard_(svc, 2570));
  assert.equal(c.metrics[1].label, 'Risk Score');
  assert.ok(!c.metrics[1].label.includes('()'));
});

test('home FKPI card: one side missing, year mismatch, both broken', () => {
  reply = () => json(body({ risk: { ...riskSource(), monthly: [], annual: [] } }));
  let c = plain(G.fkpiHomeCard_(svc, 2570));
  assert.equal(c.state, 'ok');
  assert.deepEqual(c.metrics[1], { label: 'Risk Score', value: null, unit: '' });
  assert.equal(c.metrics[0].value, 9.5);
  build(); reply = () => json(body({ tps: { ...tpsSource(), fy: 2569 }, risk: { ...riskSource(), monthly: [], annual: [] } }));
  assert.deepEqual(plain(G.fkpiHomeCard_(svc, 2570)), { state: 'nodata' });
  build(); reply = () => json(body({ tps: { error: 'a' }, risk: { error: 'b' } }));
  assert.throws(() => G.fkpiHomeCard_(svc, 2570), (e) => e.apiCode === 'UPSTREAM_FAILED' && e.apiMessage === 'อ่านชีต TPS ไม่สำเร็จ');
  const route = (alt) => (url) => (String(url).includes(D70_URL) ? alt() : json(fx));
  ({ svc, fetchCalls, cacheMap } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' }, fetch: route(() => ({ status: 500, text: 'x' })) }));
  const r = G.handle_({ action: 'home.summary', fy: 2570 }, svc);
  assert.equal(r.ok, true);
  assert.equal(r.data.cards.FKPI.state, 'error'); assert.equal(r.data.cards.FKPI.message, 'ดึงข้อมูลการเงินไม่สำเร็จ');
  assert.equal(r.data.cards.FIN.state, 'error'); assert.equal(r.data.cards.FIN.message, 'ดึงข้อมูลการเงินไม่สำเร็จ');
  assert.equal(Array.from(cacheMap.keys()).some((k) => k.startsWith('home')), false);
});
