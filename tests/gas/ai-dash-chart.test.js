import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs } from '../helpers/dmis.js';
import { AR_PII } from '../helpers/ar.js';
import { stats } from '../fixtures/chart.js';
const { ctx: G } = loadGas();

const FEW = 'ข้อมูลของช่วงที่เลือกยังไม่พอให้ IRIS วิเคราะห์';
const gem = (o) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
let f, aiCalls, tok, fx;
const build = (over) => {
  fx = over || stats;
  const r = makeFakeSvc({ props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: 'test-key-0123456789abcdefWXYZ' },
    fetch: () => ({ status: 200, text: JSON.stringify(fx) }), ai: () => gem({ summary: 'ทดสอบ', status: 'green' }) });
  f = r; aiCalls = r.aiCalls;
  tok = loginAs(f, G, 'VIEWER');
};
beforeEach(() => build());
const call = (p) => G.handle_({ action: 'erp.ai', kind: 'dashAnalysis', page: 'chart', fy: 2570, token: tok, ...p }, f.svc);
const promptOf = (i) => aiCalls[i].body.contents[0].parts[0].text;
const data = (fy, month) => plain(G.irisDataChart_(f.svc, { user: { username: 'viewer1' } }, fy, month));

test('whole fy: overall stat, every month, per-month stats', () => {
  const r = data(2570, '');
  assert.equal(r.usable, true);
  assert.equal(r.asOf, f.svc.clock.nowIso()); // when the hub fetched the stats: the card's "ข้อมูล ณ"
  assert.deepEqual(r.data.stat, { patients: 4, due: 3, notDue: 1, insSent: 2, dueNotSent: 2, onTime: 1, late: 1, lateDaysDist: { '10': 1 } });
  assert.deepEqual(r.data.months, ['ต.ค.69', 'พ.ย.69']);
  assert.deepEqual(Object.keys(r.data.monthly), ['ต.ค.69', 'พ.ย.69']);
});

test('asOf: a cached stats fetch keeps the time it was fetched', () => {
  const first = f.svc.clock.nowIso();
  data(2570, '');
  f.setNow(new Date(f.svc.clock.nowMs() + 60 * 1000).toISOString());
  assert.equal(data(2570, '').asOf, first);
});

test('a histogram key that is not a whole number of days: its count goes in lateDaysOther, its text never does', () => {
  const odd = JSON.parse(JSON.stringify(stats));
  odd.overallByFY[2570].lateDaysDist = { '10': 1, '30+': 2, 'สมชาย ทดสอบ': 3, '2.5': 4 };
  build(odd);
  const r = data(2570, '');
  assert.deepEqual(r.data.stat.lateDaysDist, { '10': 1 });
  assert.equal(r.data.stat.lateDaysOther, 9);
  assert.equal(call().ok, true);
  const p = promptOf(0);
  assert.ok(p.includes('lateDaysOther') && !p.includes('30+') && !p.includes('สมชาย'));
  // none of them: no lateDaysOther at all
  build();
  assert.ok(!('lateDaysOther' in data(2570, '').data.stat));
});

test('one month: only that month', () => {
  const r = data(2570, 'พ.ย.69');
  assert.equal(r.usable, true);
  assert.equal(r.data.stat.patients, 2);
  assert.deepEqual(r.data.months, ['พ.ย.69']);
  assert.deepEqual(Object.keys(r.data.monthly), ['พ.ย.69']);
});

test('a month outside the list is INVALID_INPUT, and so is a non-string month', () => {
  [call({ month: 'ม.ค.99' }), call({ month: 'ก.ย.68' }), call({ month: 5 })].forEach((r) => {
    assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT');
  });
  assert.equal(aiCalls.length, 0);
});

test('no patients for the fy → not usable', () => {
  const r = call({ fy: 2568 });
  assert.equal(r.ok, false); assert.equal(r.error.message, FEW);
  assert.equal(aiCalls.length, 0);
});

test('bad fy is refused', () => {
  const r = call({ fy: 1999 });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT');
});

test('each month has its own cache key; the same scope is served from cache', () => {
  const keys = () => Array.from(f.cacheMap.keys()).filter((k) => k.startsWith('ai:dash:chart:'));
  const coolOff = () => Array.from(f.cacheMap.keys()).filter((k) => k.startsWith('iris:cool:')).forEach((k) => f.cacheMap.delete(k));
  assert.equal(call({}).ok, true);
  assert.equal(call({}).ok, true);
  assert.equal(aiCalls.length, 1);
  coolOff();
  assert.equal(call({ month: 'ต.ค.69' }).ok, true);
  coolOff();
  assert.equal(call({ month: 'พ.ย.69' }).ok, true);
  assert.equal(aiCalls.length, 3);
  assert.equal(new Set(keys().map((k) => k.replace(/:(0|n)$/, ''))).size, 3);
  assert.ok(keys().some((k) => k.includes(':2570:all:')));
  assert.ok(keys().some((k) => k.includes(':2570:' + encodeURIComponent('ต.ค.69') + ':')));
  assert.ok(keys().every((k) => /^[\x21-\x7e]+$/.test(k)), 'cache keys are ASCII');
  assert.ok(promptOf(1).includes('เดือน ต.ค.69 ของปีงบประมาณ 2570'));
});

test('prompt has no PII', () => {
  const FAKE_CID = '91' + '0'.repeat(9) + '11'; // a 13-digit ID built at run time, so the repo holds no 13-digit literal
  build({
    ...stats,
    note: 'สมชาย ทดสอบ HN 990000101',
    patients: [{ an: 'AN6600001', hn: '990000102', name: 'วิชัย สมมติ', cid: FAKE_CID }],
    monthlyDetails: { ...stats.monthlyDetails, 'ต.ค.69': { ...stats.monthlyDetails['ต.ค.69'], name: 'สมหญิง ตัวอย่าง', hn: '990000103', lateDaysDist: { 'สมชาย ทดสอบ': 4, '3': 2 } } },
    overall: { ...stats.overall, rows: [{ hn: '990100201', name: 'สมชาย ทดสอบ' }] },
    overallByFY: { ...stats.overallByFY, 2570: { ...stats.overallByFY[2570], cid: FAKE_CID, owner: 'สมหญิง ตัวอย่าง' } },
  });
  assert.equal(call({}).ok, true);
  const p = promptOf(0);
  [...AR_PII, FAKE_CID, 'AN6600001', 'owner'].forEach((w) => assert.ok(!p.includes(w), w));
  assert.ok(p.includes('ต.ค.69') && p.includes('พ.ย.69'));
});
