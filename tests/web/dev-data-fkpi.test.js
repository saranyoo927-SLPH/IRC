import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makeD70Upstream, makeLegacyFetch } from '../../scripts/dev-data.mjs';
import { TPS_GRADE_ROWS } from '../../web/js/fkpi/tps.js';

const { ctx: G, ev } = loadGas();
const url = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);
const load = (seed) => {
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'dev' }, fetch: makeLegacyFetch({ d70Url: url('D70'), seed }) });
  const r = plain(G.handle_({ action: 'erp.fkpi', fy: 2570 }, svc));
  assert.equal(r.ok, true);
  return r.data;
};
// Grade row whose range contains the total (> 12 A, > 10.5 B, > 9 C, > 7.5 D, < 7.5 F; exactly 7.5 is in no row).
const gradeOf = (t) => { assert.notEqual(t, 7.5); return t > 12 ? 'A' : t > 10.5 ? 'B' : t > 9 ? 'C' : t > 7.5 ? 'D' : 'F'; };

test('fkpi dev data: three sections parse ok through erp.fkpi', () => {
  const d = load(1);
  assert.equal(d.tps.state, 'ok');
  assert.equal(d.risk.state, 'ok');
  assert.equal(d.uc.state, 'ok');
  assert.equal(d.tps.fy, 2570);
});

test('fkpi dev data: tps total equals category sum, grade matches the grade table, 7 categories', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const t = load(seed).tps;
    assert.equal(t.cats.length, 7);
    assert.ok(t.cats.every((c) => c.score !== null && c.max !== null));
    const sum = Math.round(t.cats.reduce((a, c) => a + c.score, 0) * 100) / 100;
    assert.equal(t.summary.totalScore, sum);
    assert.equal(t.summary.totalMax, 15);
    assert.equal(t.summary.grade, gradeOf(t.summary.totalScore));
    assert.ok(TPS_GRADE_ROWS.some((r) => r[1] === t.summary.grade));
  }
  const raw = makeD70Upstream({ seed: 1 }).tps;
  assert.ok(raw.indicators.some((i) => i.code === '1.3.1'));
  assert.ok(raw.indicators.some((i) => i.code === '1.3.3'));
  assert.ok(raw.indicators.some((i) => i.maxScore === 0 || i.maxScore === null));
});

test('fkpi dev data: risk has 6 filled months, latest is มี.ค.70, annual 2562-2569', () => {
  const r = load(1).risk;
  assert.equal(r.monthly.length, 6);
  assert.equal(r.latest.month, 'มี.ค.70');
  assert.deepEqual(r.annual.map((a) => a.year), [2562, 2563, 2564, 2565, 2566, 2567, 2568, 2569]);
  assert.equal(makeD70Upstream().risk.monthly.length, 12);
});

test('fkpi dev data: unit cost has 15 hospitals, own row, two provinces, mixed verdict', () => {
  const u = load(1).uc;
  assert.equal(u.own.code, '11069');
  assert.equal(u.own.name, 'รพ.เสลภูมิ');
  assert.equal(u.own.province, 'ร้อยเอ็ด');
  assert.equal(u.hospitals.length, 15);
  assert.equal(new Set(u.hospitals.map((h) => h.province)).size, 2);
  const others = u.hospitals.filter((h) => !h.isOwn);
  assert.ok(others.every((h) => /^9\d{4}$/.test(h.code) && /^รพ\.ทดสอบ \d+$/.test(h.name)));
  assert.ok(others.some((h) => h.opdMean !== null));
  const own = u.own;
  const opdPass = own.opdCost <= own.opdMean, ipdPass = own.ipdCost <= own.ipdMean;
  assert.equal(opdPass, false);
  assert.equal(ipdPass, true);
  const blank = others.filter((h) => h.opdMean === null || h.ipdMean === null);
  assert.ok(blank.length > 0);
  assert.ok(blank.every((h) => h.opdMean === null && h.ipdMean === null));
});

test('fkpi dev data: deterministic per seed, differs across seeds', () => {
  assert.deepEqual(makeD70Upstream({ seed: 3 }), makeD70Upstream({ seed: 3 }));
  assert.notDeepEqual(makeD70Upstream({ seed: 3 }).tps, makeD70Upstream({ seed: 4 }).tps);
  assert.ok(makeD70Upstream().fin && makeD70Upstream().planfin);
});
