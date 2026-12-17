import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { FAKE_NAME, FAKE_HN, dashBody, monthlySums, total, expectedTopOpComp, expectedTopIpComp, sheet1, equipment } from '../fixtures/inst.js';
const { ctx: G } = loadGas();

const DENIED = 'ระบบต้นทางปฏิเสธการเข้าถึง';
let svc, postCalls, cacheMap, mode;
const call = (action, p) => G.handle_({ action, ...(p || {}) }, svc);
const reply = (o) => ({ status: 200, text: JSON.stringify(o) });
const build = () => {
  mode = { dash: dashBody, sheet1: { data: sheet1 }, equip: { data: equipment } };
  ({ svc, postCalls, cacheMap } = makeFakeSvc({
    props: { PIN_PEPPER: 'pep' },
    fetch: (url, opt) => {
      const a = opt && opt.body && opt.body.action;
      if (a === 'getDashboardData') return typeof mode.dash === 'string' ? { status: 200, text: mode.dash } : reply(mode.dash);
      if (a === 'searchSheet1Data') return reply(mode.sheet1);
      if (a === 'searchEquipmentData') return reply(mode.equip);
      return reply({ error: 'unknown' });
    },
  }));
};
beforeEach(build);
const count = (a) => postCalls.filter((c) => c.body.action === a).length;

test('instDashSummary_ matches hand-computed values from the fixture', () => {
  const s = plain(G.instDashSummary_(dashBody));
  assert.equal(s.opCount, monthlySums.opCount); assert.equal(s.opComp, monthlySums.opComp);
  assert.equal(s.ipCount, monthlySums.ipCount); assert.equal(s.ipComp, monthlySums.ipComp);
  assert.deepEqual(s.monthly, { labels: ['ต.ค.69', 'พ.ย.69', 'ธ.ค.69'], op: [1000.5, 2000.25, 3000], ip: [2000, 3000, 4000.75] });
  assert.equal(s.topOpComp.labels.length, 10);
  assert.deepEqual(s.topOpComp.data, expectedTopOpComp.map((n) => n * 100));
  assert.deepEqual(s.topIpComp.data, expectedTopIpComp.map((n) => (13 - n) * 50));
  assert.equal(s.topOpComp.labels[0], total[11]['รายการ']); // full name, not truncated
  assert.ok(s.topOpComp.labels[0].length > 33);
});

test('instDashSummary_ usage ranking: 02 rows only, merged by name, top 10 desc, zero qty skipped', () => {
  const s = plain(G.instDashSummary_(dashBody));
  assert.equal(s.topOpUsage.labels.length, 10);
  assert.deepEqual(s.topOpUsage.data, [11, 10, 9, 8, 7, 6, 5, 5, 4, 3]);
  assert.equal(s.topOpUsage.labels[0], 'ชุดสายทดสอบ รุ่น 1');
  assert.ok(!s.topOpUsage.labels.some((l) => l.includes('หมวดอื่น') || l.includes('ศูนย์')));
  assert.deepEqual(s.topIpUsage, { labels: ['ลิ้นหัวใจเทียมทดสอบ', 'ข้อเข่าเทียมทดสอบ'], data: [10, 2] });
});

test('instDashSummary_ falls back to total when monthly is empty; null when both empty', () => {
  const s = plain(G.instDashSummary_({ monthly: [], total: [{ 'เดือน': 'ม.ค.70', 'OP(ครั้ง)': 2, 'OP(ชดเชย)': 5, 'IP(ครั้ง)': 1, 'IP(ชดเชย)': 7 }] }));
  assert.equal(s.opCount, 2); assert.equal(s.ipComp, 7);
  assert.equal(G.instDashSummary_({ monthly: [], total: [] }), null);
  assert.equal(G.instDashSummary_({}), null);
});

test('inst.dashboard: public, summary only, no raw row anywhere in reply or cache', () => {
  const r = call('inst.dashboard');
  assert.equal(r.ok, true);
  assert.equal(r.data.summary.opComp, monthlySums.opComp);
  const all = JSON.stringify(r) + JSON.stringify([...cacheMap.entries()]);
  assert.ok(!all.includes(FAKE_NAME)); assert.ok(!all.includes(FAKE_HN));
  assert.ok(!('ipUsage' in r.data) && !('opUsage' in r.data));
  const again = call('inst.dashboard');
  assert.equal(count('getDashboardData'), 1);
  assert.equal(again.data.summary.ipCount, monthlySums.ipCount);
  assert.ok(again.meta.cachedAt);
  assert.ok(cacheMap.has('up:INST:dash:n'));
});

test('upstream failures: forbidden, other error text, HTML; nothing stays cached', () => {
  mode.dash = { error: 'forbidden' };
  let r = call('inst.dashboard');
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.equal(r.error.message, DENIED);
  mode.dash = { error: 'อะไรก็ได้ SECRETTEXT' };
  r = call('inst.dashboard');
  assert.equal(r.error.code, 'UPSTREAM_FAILED'); assert.ok(!JSON.stringify(r).includes('SECRETTEXT'));
  mode.dash = '<html>login</html>';
  r = call('inst.dashboard');
  assert.equal(r.error.message, DENIED);
  assert.ok(!cacheMap.has('up:INST:dash:n'));
  mode.dash = dashBody;
  assert.equal(call('inst.dashboard').ok, true);
});

test('inst.table: filters, caches, validates', () => {
  let r = call('inst.table');
  assert.equal(r.ok, true); assert.equal(r.data.rows.length, 3);
  assert.deepEqual(Object.keys(plain(r.data.rows[0])), ['code', 'name', 'cat', 'unit', 'ofc', 'ucs', 'lgo', 'bkk', 'bmt', 'nhs', 'sss']);
  assert.equal(r.data.rows[0].ucs, 2000); assert.equal(typeof r.data.rows[0].ucs, 'number');
  r = call('inst.table', { code: '1002a' });
  assert.deepEqual(plain(r.data.rows.map((x) => x.code)), ['1002A']);
  r = call('inst.table', { name: 'ลิ้นหัวใจ' });
  assert.deepEqual(plain(r.data.rows.map((x) => x.code)), ['2001']);
  assert.equal(count('searchSheet1Data'), 1);
  assert.deepEqual(plain(postCalls.find((c) => c.body.action === 'searchSheet1Data').body), { action: 'searchSheet1Data', code: '', name: '' });
  assert.equal(call('inst.table', { name: 'ก'.repeat(101) }).error.code, 'INVALID_INPUT');
  assert.equal(call('inst.table', { code: 'a'.repeat(31) }).error.code, 'INVALID_INPUT');
  assert.equal(call('inst.table', { code: 5 }).error.code, 'INVALID_INPUT');
});

test('inst.table failure is not cached', () => {
  mode.sheet1 = { error: 'forbidden' };
  assert.equal(call('inst.table').error.message, DENIED);
  mode.sheet1 = { data: sheet1 };
  assert.equal(call('inst.table').data.rows.length, 3);
});

test('inst.search forwards keyword, trims fields, not cached, validates', () => {
  const r = call('inst.search', { keyword: 'เข่า' });
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.data.rows), [{ code: '1001', name: 'ข้อเข่าเทียมทดสอบ', unitcost: 1500.5, ofc: 1, ucs: 2, lgo: 3, bkk: 4, bmt: 5, nhs: 6, sss: 7 }]);
  assert.equal(postCalls[0].body.keyword, 'เข่า');
  call('inst.search', { keyword: 'เข่า' });
  assert.equal(count('searchEquipmentData'), 2);
  ['', '   ', undefined, 5, 'x'.repeat(101)].forEach((k) => assert.equal(call('inst.search', { keyword: k }).error.code, 'INVALID_INPUT'));
  mode.equip = { error: 'boom SECRETTEXT' };
  const f = call('inst.search', { keyword: 'a' });
  assert.equal(f.error.code, 'UPSTREAM_FAILED'); assert.ok(!JSON.stringify(f).includes('SECRETTEXT'));
});

test('home card INST: ok, nodata, error isolated', () => {
  let c = plain(G.instHomeCard_(svc, 2570));
  assert.equal(c.state, 'ok'); assert.equal(c.badge, null);
  assert.deepEqual(c.metrics, [{ label: 'ชดเชย OP', value: monthlySums.opComp, unit: 'บาท' }, { label: 'ชดเชย IP', value: monthlySums.ipComp, unit: 'บาท' }]);
  build(); mode.dash = { monthly: [], total: [], ipUsage: [], opUsage: [] };
  assert.deepEqual(plain(G.instHomeCard_(svc, 2570)), { state: 'nodata' });
  build(); mode.dash = { error: 'forbidden' };
  const h = call('home.summary', { fy: 2570 });
  assert.equal(h.data.cards.INST.state, 'error'); assert.equal(h.data.cards.INST.message, DENIED);
});

test('Setup helpers for INST', () => {
  const logs = []; G.Logger = { log: (m) => logs.push(String(m)) };
  G.makeServices_ = () => svc;
  try {
    G.makeUpstreamKeyInst();
    assert.ok(svc.props.get('UPSTREAM_KEY_INST'));
    call('inst.dashboard');
    assert.ok(cacheMap.has('up:INST:dash:n'));
    G.clearUpstreamCacheInst();
    assert.ok(!cacheMap.has('up:INST:dash:n'));
  } finally { delete G.Logger; delete G.makeServices_; }
});
