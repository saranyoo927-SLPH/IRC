import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makeGeminiFake, makeLegacyFetch, BILL_DEV_GEMINI_KEY } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
const url = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);
const build = () => {
  const { svc } = makeFakeSvc({
    props: { PIN_PEPPER: 'dev', GEMINI_API_KEY: BILL_DEV_GEMINI_KEY },
    fetch: makeLegacyFetch({ billUrl: url('BILL'), d70Url: url('D70'), kpiUrl: url('KPI') }),
    ai: makeGeminiFake(),
  });
  G.createUser_(svc, { username: 'admin', role: 'ADMIN', pin: '123456', displayName: 'admin' });
  const token = G.handle_({ action: 'auth.login', username: 'admin', pin: '123456' }, svc).data.token;
  return { call: (action, p) => plain(G.handle_({ action, token, fy: 2570, ...(p || {}) }, svc)) };
};

test('exec dev data: erp.exec returns 8 sections all ok for FY 2570', () => {
  const r = build().call('erp.exec');
  assert.equal(r.ok, true);
  const keys = ['smt', 'planfin', 'fin', 'tps', 'risk', 'uc', 'kpi', 'budget'];
  keys.forEach((k) => assert.equal(r.data[k].state, 'ok', k));
});

test('exec dev data: execAnalysis through the Gemini fake gives the synthetic JSON result', () => {
  const r = build().call('erp.ai', { kind: 'execAnalysis' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.result.overallStatus, 'yellow');
  assert.equal(r.data.result.scorePercent, 68);
  assert.equal(r.data.result.anomalies.length, 2);
  assert.deepEqual(r.data.result.anomalies.map((x) => x.level), ['medium', 'info']);
  assert.equal(r.data.result.strengths.length, 2);
  assert.equal(r.data.result.risks.length, 3);
  assert.equal(r.data.result.recommendations.length, 2);
  assert.ok(r.data.result.executiveSummary.startsWith('[ตัวอย่างจากระบบทดลอง] '));
});

test('exec dev data: billReport still gets the plain sample text', () => {
  const r = build().call('erp.ai', { kind: 'billReport', mode: 'summary' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.data.text.startsWith('[ตัวอย่างจากระบบทดลอง]'));
});
