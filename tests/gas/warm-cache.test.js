import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makeLegacyFetch } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
const urlOf = (k) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${k}')`);
const legacy = () => makeLegacyFetch({ tlmUrl: urlOf('TLM'), chartUrl: urlOf('CHART'), arUrl: urlOf('AR'), instUrl: urlOf('INST'), billUrl: urlOf('BILL'), d70Url: urlOf('D70') });
const REG_PROPS = { AR_IPD_SPREADSHEET_ID: 'x', AR_OPD_UC_SPREADSHEET_ID: 'x', CT_SPREADSHEET_ID: 'x' };
const T0 = '2026-12-15T10:00:00+07:00'; // a Tuesday
const FY = 2570;
const world = (opts = {}) => {
  const w = makeFakeSvc({ now: T0, props: { PIN_PEPPER: 'p', ...REG_PROPS }, fetch: legacy(), ...opts });
  w.sheets.core.SETTINGS.push({ key: 'ar.IPD.source', value: 'irc' });
  return w;
};
const call = (w, action, p = {}) => G.handle_({ action, ...p }, w.svc);
const countReads = (w) => { // sheet reads of the registers
  const seen = [];
  const store = w.svc.store;
  w.svc.store = (db) => { const s = store(db); return { ...s, read: (n) => { seen.push(db + '/' + n); return s.read(n); } }; };
  return seen;
};

test('every step works, and afterwards the dashboards ask no legacy system for 40 minutes', () => {
  const w = world();
  const out = G.warmRun_(w.svc);
  assert.deepEqual(plain(out.failed), []);
  assert.deepEqual(plain(out.skipped), []);
  assert.deepEqual(Object.keys(plain(out.ok)), ['CHART', 'TLM', 'D70', 'BILL', 'DMIS', 'AR IPD', 'AR OPD_UC', 'PP', 'INST', 'CT', 'HOME', 'DMIS OVERVIEW']);
  w.setNow('2026-12-15T10:40:00+07:00');
  const asked = w.fetchCalls.length + w.postCalls.length;
  for (const [a, p] of [['chart.summary', { fy: FY }], ['tlm.summary', { fy: FY }], ['erp.fin', { fy: FY }], ['erp.billing', { fy: FY }], ['erp.exec', { fy: FY }], ['erp.fkpi', { fy: FY }], ['inst.dashboard'], ['home.summary', { fy: FY }]]) {
    assert.equal(call(w, a, p).ok, true, a);
  }
  assert.equal(w.fetchCalls.length + w.postCalls.length, asked);
});

test('a run asks the sources again instead of trusting what is cached, each once', () => {
  const w = world();
  G.warmRun_(w.svc);
  const first = w.fetchCalls.length;
  assert.equal(new Set(w.fetchCalls).size, first); // HOME reused the loads of the steps before it
  w.setNow('2026-12-15T10:30:00+07:00');
  G.warmRun_(w.svc);
  assert.equal(w.fetchCalls.length, first * 2);
  assert.equal(call(w, 'erp.billing', { fy: FY }).meta.cachedAt, '2026-12-15T10:30:00+07:00');
});

test('the answers are the ones a cold request gives', () => {
  const a = world(), b = world();
  G.warmRun_(a.svc);
  for (const [act, p] of [['tlm.summary', { fy: FY }], ['chart.summary', { fy: FY }], ['home.summary', { fy: FY }], ['ar.data', { reg: 'IPD' }]]) {
    assert.deepEqual(plain(call(a, act, p)), plain(call(b, act, p)), act);
  }
});

test('raw rows with person data, and what visitors write, are not kept longer', () => {
  const w = world();
  G.warmRun_(w.svc);
  const now = Date.parse(T0);
  const left = (k) => (w.cacheMap.get(k).exp - now) / 1000;
  assert.equal(left('up:TLM:n'), 300);
  assert.equal(left('up:TLM:0'), 300);
  assert.equal(left('up:TLM:sum:' + FY + ':n'), 2700);
  assert.equal(left('up:CHART:n'), 2700);
  for (const k of ['up:CHART:patients:n', 'up:AR:n', 'up:AR:0', 'chart:tok', 'sess:x', 'sessidx:x', 'unmask:x', 'up:TLM:3', 'pp:SVC:2570:r:n']) assert.equal(G.warmTtl_(k, 300), 300, k);
  const v = world();
  call(v, 'chart.summary', { fy: FY });
  assert.equal((v.cacheMap.get('up:CHART:n').exp - now) / 1000, 300);
});

test('an unchanged register is extended without a read; an edited or two-hour-old one is read again', () => {
  const w = world();
  G.warmRun_(w.svc);
  const seen = countReads(w);
  const reads = () => seen.splice(0).filter((s) => /^ar:(IPD|OPD_UC)\/CASES$/.test(s)).sort();
  w.setNow('2026-12-15T10:30:00+07:00'); G.warmRun_(w.svc);
  assert.deepEqual(reads(), []);
  w.setNow('2026-12-15T11:00:00+07:00'); // past the first entry's life: it was extended
  assert.equal(call(w, 'ar.data', { reg: 'IPD' }).ok, true);
  assert.deepEqual(reads(), []);
  G.arBumpVersion_(w.svc, 'IPD'); G.warmRun_(w.svc);
  assert.deepEqual(reads(), ['ar:IPD/CASES']);
  w.setNow('2026-12-15T11:30:00+07:00'); G.warmRun_(w.svc); reads();
  w.setNow('2026-12-15T12:00:00+07:00'); G.warmRun_(w.svc);
  assert.deepEqual(reads(), ['ar:OPD_UC/CASES']); // built at 10:00
});

test('a source that is down fails its own step and leaves the last good entry', () => {
  let down = false;
  const f = legacy();
  const w = world({ fetch: (url, init) => (down && url === urlOf('CHART') ? { status: 500, text: '' } : f(url, init)) });
  G.warmRun_(w.svc);
  down = true;
  w.setNow('2026-12-15T10:30:00+07:00');
  const out = plain(G.warmRun_(w.svc));
  assert.deepEqual(out.failed, ['CHART']);
  assert.ok('HOME' in out.ok);
  const r = call(w, 'chart.summary', { fy: FY });
  assert.equal(r.ok, true);
  assert.equal(r.meta.cachedAt, T0);
});

test('time limits: no step starts past the run limit, and warming stops for the day at the daily limit', () => {
  const w = world();
  const ran = [];
  const at = (iso, name) => [name, () => { ran.push(name); w.setNow(iso); }];
  const out = plain(G.warmRun_(w.svc, [at('2026-12-15T10:03:21+07:00', 'A'), at('2026-12-15T10:04:00+07:00', 'B')]));
  assert.deepEqual([ran, out.skipped, out.usedMs], [['A'], ['B'], 201000]);
  w.propsMap.set('WARM_STATE', JSON.stringify({ day: '2026-12-15', usedMs: 50 * 60000 }));
  assert.equal(G.warmRun_(w.svc), null);
  w.setNow('2026-12-16T07:00:00+07:00');
  assert.equal(plain(G.warmRun_(w.svc, [])).usedMs, 0);
  w.propsMap.set('WARM_STATE', 'broken');
  assert.ok(G.warmRun_(w.svc, []));
});

test('office hours only', () => {
  const w = world();
  const due = (iso) => { w.setNow(iso); return G.warmDue_(w.svc); };
  assert.equal(due('2026-12-15T06:59:00+07:00'), false);
  assert.equal(due('2026-12-15T07:00:00+07:00'), true);
  assert.equal(due('2026-12-18T16:29:00+07:00'), true);
  assert.equal(due('2026-12-18T16:30:00+07:00'), false);
  assert.equal(due('2026-12-19T10:00:00+07:00'), false); // Saturday
  assert.equal(due('2026-12-20T10:00:00+07:00'), false);
});

test('installing twice leaves one trigger; removing leaves the others alone', () => {
  const list = [{ h: 'ppNightlySync' }];
  const { ctx } = loadGas({
    Logger: { log() {} },
    ScriptApp: {
      getProjectTriggers: () => list.map((t) => ({ getHandlerFunction: () => t.h, t })),
      deleteTrigger: (x) => { list.splice(list.indexOf(x.t), 1); },
      newTrigger: (h) => ({ timeBased: () => ({ everyMinutes: (min) => ({ create: () => { list.push({ h, min }); } }) }) }),
    },
  });
  ctx.installWarmCache(); ctx.installWarmCache();
  assert.deepEqual(list, [{ h: 'ppNightlySync' }, { h: 'warmCaches', min: 30 }]);
  ctx.removeWarmCache();
  assert.deepEqual(list, [{ h: 'ppNightlySync' }]);
});
