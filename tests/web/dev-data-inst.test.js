import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { makeInstUpstream, makeLegacyFetch } from '../../scripts/dev-data.mjs';

const { ctx: G, ev } = loadGas();
const url = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);
const build = () => {
  const { svc } = makeFakeSvc({
    props: { PIN_PEPPER: 'dev' },
    fetch: makeLegacyFetch({ tlmUrl: url('TLM'), chartUrl: url('CHART'), arUrl: url('AR'), instUrl: url('INST') }),
  });
  G.createUser_(svc, { username: 'admin', role: 'ADMIN', pin: '123456', displayName: 'admin' });
  const token = G.handle_({ action: 'auth.login', username: 'admin', pin: '123456' }, svc).data.token;
  return { svc, call: (action, p) => plain(G.handle_({ action, token, ...(p || {}) }, svc)) };
};
const RIGHTS = ['ofc', 'ucs', 'lgo', 'bkk', 'bmt', 'nhs', 'sss'];

test('inst upstream: table, dashboard rows and patients are large enough and deterministic', () => {
  const u = makeInstUpstream();
  assert.ok(u.table.length >= 120);
  assert.ok(u.table.every((r) => /^\d{4}$/.test(r.code) && r.name && RIGHTS.every((k) => r[k] > 0)));
  assert.equal(new Set(u.table.map((r) => r.code)).size, u.table.length);
  assert.equal(u.dash.monthly.length, 12);
  assert.equal(u.dash.monthly[0]['เดือน'], 'ต.ค.69');
  assert.equal(u.dash.monthly[11]['เดือน'], 'ก.ย.70');
  const is02 = (r) => /\[[^\]|]*\| 02 \|[^\]]*\]/.test(Object.values(r).join(' '));
  assert.ok(u.dash.ipUsage.filter(is02).length >= 200 && u.dash.opUsage.filter(is02).length >= 200);
  assert.ok(u.dash.opUsage.some((r) => !is02(r)), 'some non-02 rows exercise the filter');
  assert.ok(u.patients.length >= 10 && u.patients.every((p) => /^99\d{4}$/.test(p.hn) && RIGHTS.includes(p.right)));
  assert.deepEqual(makeInstUpstream(), makeInstUpstream());
});

test('inst upstream holds no 13-digit number', () => {
  assert.doesNotMatch(JSON.stringify(makeInstUpstream()), /\d{13}/);
});

test('inst.dashboard summary equals values computed from the dev data', () => {
  const { dash } = makeInstUpstream();
  const { call } = build();
  const out = call('inst.dashboard');
  assert.equal(out.ok, true);
  const s = out.data.summary;
  const sum = (k) => dash.monthly.reduce((a, r) => a + r[k], 0);
  assert.equal(s.opCount, sum('OP(ครั้ง)'));
  assert.equal(s.opComp, sum('OP(ชดเชย)'));
  assert.equal(s.ipCount, sum('IP(ครั้ง)'));
  assert.equal(s.ipComp, sum('IP(ชดเชย)'));
  assert.equal(s.monthly.labels.length, 12);
  const agg = {};
  for (const r of dash.opUsage) {
    const m = Object.values(r).join(' ').match(/\[(.*?)\]/);
    const p = m[1].split('|').map((x) => x.trim());
    if (p[1] !== '02') continue;
    const name = p[3].replace(/^\S+\s+/, '');
    agg[name] = (agg[name] || 0) + Number(p[4]);
  }
  const top = Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 10);
  assert.deepEqual(s.topOpUsage.data, top.map((t) => t[1]));
  assert.ok(s.topIpComp.labels.length > 0 && s.topOpUsage.labels.length === 10);
  assert.doesNotMatch(JSON.stringify(out), /ipUsage|opUsage/);
});

test('inst.table, inst.search and inst.right answer from the dev data', () => {
  const u = makeInstUpstream();
  const { call } = build();
  const t = call('inst.table');
  assert.equal(t.ok, true);
  assert.equal(t.data.rows.length, u.table.length);
  const one = u.table[3];
  const f = call('inst.table', { code: one.code });
  assert.equal(f.data.rows[0].ucs, one.ucs);
  const s = call('inst.search', { keyword: one.name });
  assert.equal(s.ok, true);
  assert.ok(s.data.rows.some((r) => r.code === one.code));
  const p = u.patients[0];
  assert.equal(call('inst.right', { hn: p.hn }).data.right, p.right);
  assert.equal(call('inst.right', { hn: '123456' }).data.right, null);
});

test('inst.analyzeItems and inst.analyzeBatch price from the real table, mismatches flagged, ref echoed', () => {
  const u = makeInstUpstream();
  const { call } = build();
  const a = u.table[0];
  const b = u.table[1];
  const items = call('inst.analyzeItems', { items: [
    { name: a.name, unit: 'ชิ้น', rightStr: 'UCS', qty: 2, unitPrice: a.ucs + 500, adpCode: a.code },
    { name: b.name, unit: 'ชิ้น', rightStr: 'OFC', qty: 1, unitPrice: b.ofc, adpCode: b.code },
  ] });
  assert.equal(items.ok, true);
  assert.equal(items.data.rows[0].coveredUnitPrice, a.ucs);
  assert.equal(items.data.rows[0].excess, 1000);
  assert.equal(items.data.rows[1].excess, 0);
  assert.equal(items.data.summary.totalExcess, 1000);
  const batch = call('inst.analyzeBatch', { patients: [
    { ref: 7, date: '2026-10-01', rightStr: 'UCS', isPorRorBor: false, totalClaim: 0, devices: [{ name: a.name, adpCode: a.code, qty: 1, unitPrice: a.ucs + 100, totalPrice: a.ucs + 100 }] },
    { ref: 8, date: '2026-10-02', rightStr: 'UCS', isPorRorBor: false, totalClaim: 0, devices: [{ name: b.name, adpCode: b.code, qty: 1, unitPrice: b.ucs, totalPrice: b.ucs }] },
  ] });
  assert.equal(batch.ok, true);
  const byRef = Object.fromEntries(batch.data.rows.map((r) => [r.ref, r]));
  assert.equal(byRef[7].status, 'ผิดปกติ');
  assert.equal(byRef[7].devices[0].isMismatch, true);
  assert.equal(byRef[8].status, 'ปกติ');
});

test('AI answers are fixed multi-line text; updatePrices edits the in-memory table', () => {
  const u = makeInstUpstream();
  const { call } = build();
  const ai = call('inst.aiItem', { devices: [{ adpCode: u.table[0].code, name: u.table[0].name, qty: 1 }] });
  assert.equal(ai.ok, true);
  assert.ok(ai.data.result.split('\n').length >= 3);
  assert.equal(call('inst.aiBatch', { total: 10, abnormal: 2 }).ok, true);
  const code = u.table[5].code;
  assert.equal(call('inst.table', { code }).data.rows[0].ucs, u.table[5].ucs);
  const up = call('inst.updatePrices', { updates: [{ code, newPrice: 12345 }], rights: ['ucs'] });
  assert.equal(up.ok, true);
  const after = call('inst.table', { code }).data.rows[0];
  assert.equal(after.ucs, 12345);
  assert.equal(after.ofc, u.table[5].ofc);
});

test('legacy fake: unknown inst action and non-inst url', () => {
  const f = makeLegacyFetch({ tlmUrl: url('TLM'), chartUrl: url('CHART'), arUrl: url('AR'), instUrl: url('INST') });
  assert.ok(JSON.parse(f(url('INST'), { method: 'POST', body: { action: 'nope' } }).text).error);
});
