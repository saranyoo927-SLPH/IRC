import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makeChartUpstream, makeArUpstream, makeLegacyFetch, CHART_ASOF, CHART_DEV_USER, CHART_DEV_PIN } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
const url = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);
const build = () => {
  const { svc } = makeFakeSvc({
    props: { PIN_PEPPER: 'dev', CHART_SVC_USER: CHART_DEV_USER, CHART_SVC_PIN: CHART_DEV_PIN },
    fetch: makeLegacyFetch({ tlmUrl: url('TLM'), chartUrl: url('CHART'), arUrl: url('AR') }),
  });
  G.createUser_(svc, { username: 'admin', role: 'ADMIN', pin: '123456', displayName: 'admin' });
  const token = G.handle_({ action: 'auth.login', username: 'admin', pin: '123456' }, svc).data.token;
  return { svc, call: (action, p) => plain(G.handle_({ action, token, ...(p || {}) }, svc)) };
};

test('chart upstream: >= 400 synthetic patients over 2 FY x 12 months, all states present', () => {
  const { summary, patients } = makeChartUpstream();
  assert.ok(patients.length >= 400);
  assert.deepEqual(summary.fiscalYears, [2569, 2570]);
  assert.equal(summary.months.length, 24);
  for (const fy of [2569, 2570]) assert.equal(summary.months.filter((m) => summary.monthFY[m] === fy).length, 12);
  assert.ok(patients.every((r) => /^99\d{6}$/.test(r.hn) && /^9\d{12}$/.test(r.cid) && r.an.startsWith('AN99')));
  assert.ok(patients.some((r) => r.isSent) && patients.some((r) => r.isOverdue) && patients.some((r) => !r.isSent && !r.isOverdue));
  assert.ok(patients.every((r) => !(r.isSent && r.isOverdue)));
  assert.deepEqual(makeChartUpstream(), makeChartUpstream());
});

test('chart summary is computed from the patients', () => {
  const { summary, patients } = makeChartUpstream();
  const asof = Date.parse(CHART_ASOF + 'T00:00:00Z');
  const stat = (rows) => {
    const s = { patients: rows.length, due: 0, notDue: 0, insSent: 0, dueNotSent: 0, onTime: 0, late: 0, lateDaysDist: {} };
    for (const r of rows) {
      if (Date.parse(r.dueDate + 'T00:00:00Z') < asof) s.due++; else s.notDue++;
      if (r.isSent) { s.insSent++; if (r.lateDays > 0) { s.late++; s.lateDaysDist[r.lateDays] = (s.lateDaysDist[r.lateDays] || 0) + 1; } else s.onTime++; }
      if (r.isOverdue) s.dueNotSent++;
    }
    return s;
  };
  assert.deepEqual(summary.overall, stat(patients));
  for (const fy of [2569, 2570]) assert.deepEqual(summary.overallByFY[fy], stat(patients.filter((r) => r.fy === fy)));
  for (const m of summary.months) assert.deepEqual(summary.monthlyDetails[m], stat(patients.filter((r) => r.month === m)));
  const s = summary.overall;
  assert.equal(s.due + s.notDue, s.patients);
  assert.equal(s.onTime + s.late, s.insSent);
  assert.equal(summary.overallByFY[2569].patients + summary.overallByFY[2570].patients, s.patients);
});

test('ar upstream: summary row, header row 2, >= 150 rows, every age bucket and one #REF!', () => {
  const g = makeArUpstream();
  assert.equal(g[0][0], 'สรุปยอด');
  assert.ok(g[1].includes('ภาระหนี้ รอชำระ') && g[1].includes('จำนวนวัน'));
  const body = g.slice(2);
  assert.ok(body.length >= 150);
  const ag = g[1].indexOf('จำนวนวัน');
  const ages = new Set(body.map((r) => r[ag]));
  for (const a of ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี']) assert.ok(ages.has(a), a);
  assert.equal(body.filter((r) => r[ag] === '#REF!').length, 1);
  assert.ok(body.every((r) => /^99\d{6}$/.test(r[1])));
});

test('dev data flows through chart.summary, chart.patients and ar.data', () => {
  const { call } = build();
  const sum = call('chart.summary', { fy: 2570 });
  assert.equal(sum.ok, true);
  assert.equal(sum.data.months.length, 12);
  assert.equal(sum.data.overall.patients, makeChartUpstream().summary.overallByFY[2570].patients);
  const pat = call('chart.patients', { fy: 2570 });
  assert.equal(pat.ok, true);
  assert.equal(pat.data.total, sum.data.overall.patients);
  const ar = call('ar.data');
  assert.equal(ar.ok, true);
  assert.ok(ar.data.rows.length >= 150);
  assert.ok(ar.data.rows.every((r) => Object.keys(r).length === 9));
  assert.ok(ar.data.rows.some((r) => r.ag === 'ต้องตรวจสอบสูตรอายุหนี้'));
});

test('legacy fake: login checks user and pin, patients checks the token', () => {
  const f = makeLegacyFetch({ tlmUrl: url('TLM'), chartUrl: url('CHART'), arUrl: url('AR') });
  const post = (body) => JSON.parse(f(url('CHART'), { method: 'POST', body }).text);
  assert.equal(post({ action: 'login', username: CHART_DEV_USER, pin: 'wrong' }).status, 'error');
  assert.equal(post({ action: 'login', username: 'other', pin: CHART_DEV_PIN }).status, 'error');
  assert.equal(post({ action: 'patients', token: 'nope' }).status, 'unauthorized');
  const ok = post({ action: 'login', username: CHART_DEV_USER, pin: CHART_DEV_PIN });
  assert.equal(ok.status, 'ok');
  const rows = post({ action: 'patients', token: ok.token });
  assert.equal(rows.status, 'ok');
  assert.ok(rows.rawData.length >= 400);
});
