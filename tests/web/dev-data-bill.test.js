import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makeBillUpstream, makeGeminiFake, makeLegacyFetch, BILL_DEV_GEMINI_KEY } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
const url = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);
const legacy = () => makeLegacyFetch({ tlmUrl: url('TLM'), chartUrl: url('CHART'), arUrl: url('AR'), instUrl: url('INST'), billUrl: url('BILL') });
const build = () => {
  const { svc } = makeFakeSvc({
    props: { PIN_PEPPER: 'dev', GEMINI_API_KEY: BILL_DEV_GEMINI_KEY },
    fetch: legacy(),
    ai: makeGeminiFake(),
  });
  G.createUser_(svc, { username: 'admin', role: 'ADMIN', pin: '123456', displayName: 'admin' });
  const token = G.handle_({ action: 'auth.login', username: 'admin', pin: '123456' }, svc).data.token;
  return { svc, call: (action, p) => plain(G.handle_({ action, token, ...(p || {}) }, svc)) };
};
const FUNDS = ['OP', 'IP', 'PP', 'HD', 'TTM', 'LGO', 'RH', 'CR', 'INVS', 'DMHT', 'PH', 'HIV'];

test('bill upstream: 17 data keys, FY 2570 Oct-Mar only, >= 12 funds, duplicates, LGO total row', () => {
  const u = makeBillUpstream();
  assert.equal(u.success, true);
  assert.equal(u.fiscalYear, 2570);
  const keys = ['pivot', 'pivotMap', 'smt', 'op', 'opFixed', 'ip', 'ipSum', 'anc', 'ofc', 'lgo', 'telemed', 'kidney', 'rh', 'hcDrug', 'otherFunds', 'ktpClaim', 'mophClaim'];
  keys.forEach((k) => assert.ok(u[k], k));
  assert.equal(u.smt.byMonth.length, 6);
  assert.equal(u.smt.byMonth[0].month, 'ต.ค. 69');
  assert.equal(u.smt.byMonth[5].month, 'มี.ค. 70');
  FUNDS.forEach((c) => assert.ok(u.smt.byFund.some((f) => f.code === c), c));
  assert.equal(u.smt.quality.duplicateRows.length, 2);
  assert.ok(u.lgo.months.some((m) => m.month === 'รวม'));
  assert.ok(['totalTlm' in u.op.summary, 'totalTeacher' in u.otherFunds.summary, 'totalSrt' in u.otherFunds.summary].every(Boolean));
  assert.deepEqual(makeBillUpstream(), makeBillUpstream());
});

test('bill upstream holds no 13-digit number and no HN-like value', () => {
  const s = JSON.stringify(makeBillUpstream());
  assert.doesNotMatch(s, /\d{13}/);
  assert.doesNotMatch(s, /"hn"/i);
});

test('legacy fake GET: FY 2570 payload, other FY empty shape, bad action', () => {
  const f = legacy();
  const ok = JSON.parse(f(url('BILL') + '?action=all&fy=2570').text);
  assert.equal(ok.fiscalYear, 2570);
  assert.ok(ok.smt.byFund.length >= 12);
  const e = JSON.parse(f(url('BILL') + '?action=all&fy=2569').text);
  assert.equal(e.success, true);
  assert.equal(e.fiscalYear, 2569);
  assert.deepEqual(e.smt.byFund, []);
  assert.deepEqual(e.smt.byMonth, []);
  assert.equal(e.smt.summary.totalAmount, 0);
  assert.deepEqual(JSON.parse(f(url('BILL') + '?fy=2570').text), { success: false, error: 'bad action' });
});

test('erp.billing: 2570 ok with >= 12 funds; 2569 ok but empty', () => {
  const { call } = build();
  const out = call('erp.billing', { fy: 2570 });
  assert.equal(out.ok, true);
  assert.ok(out.data.data.smt.byFund.length >= 12);
  assert.equal(out.data.data.smt.byMonth.length, 6);
  assert.equal(out.data.data.smt.quality.duplicateCount, 2);
  const e = call('erp.billing', { fy: 2569 });
  assert.equal(e.ok, true);
  assert.equal(e.data.data.smt.byMonth.length, 0);
});

test('erp.ai returns the fixed sample text', () => {
  const { call } = build();
  const out = call('erp.ai', { kind: 'billReport', mode: 'summary', fy: 2570 });
  assert.equal(out.ok, true);
  assert.ok(out.data.text.startsWith('[ตัวอย่างจากระบบทดลอง]'));
  assert.ok(out.data.text.split('\n').length >= 3);
});

test('home.summary: BILL card ok for 2570, nodata for 2569', () => {
  const { call } = build();
  assert.equal(call('home.summary', { fy: 2570 }).data.cards.BILL.state, 'ok');
  assert.equal(call('home.summary', { fy: 2569 }).data.cards.BILL.state, 'nodata');
});

test('gemini fake: any URL gets a 200 reply whose first part is the sample text', () => {
  const r = makeGeminiFake()('https://generativelanguage.googleapis.com/x', {});
  assert.equal(r.status, 200);
  assert.ok(JSON.parse(r.text).candidates[0].content.parts[0].text.startsWith('[ตัวอย่างจากระบบทดลอง]'));
});

test('bill upstream: seed reaches the generator; RH, INVS and PH names match the report labels', () => {
  assert.notDeepEqual(makeBillUpstream({ seed: 2 }).smt.byMonth, makeBillUpstream({ seed: 1 }).smt.byMonth);
  const f = makeLegacyFetch({ billUrl: 'https://bill.example/exec', seed: 3 });
  assert.deepEqual(JSON.parse(f('https://bill.example/exec?action=all&fy=2570').text).smt.byMonth, makeBillUpstream({ seed: 3 }).smt.byMonth);
  const names = Object.fromEntries(makeBillUpstream().smt.byFund.map((x) => [x.code, x.name]));
  assert.match(names.RH, /ฟื้นฟูสมรรถภาพ/); assert.match(names.INVS, /งบลงทุน/); assert.match(names.PH, /ปฐมภูมิเพิ่มเติม/);
});
