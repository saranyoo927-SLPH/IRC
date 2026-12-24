import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs } from '../helpers/dmis.js';
import { PP_PII, toTabs } from '../helpers/pp.js';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';
const { ctx: G } = loadGas();

const FEW = 'ข้อมูลของช่วงที่เลือกยังไม่พอให้ IRIS วิเคราะห์';
const SVC_FILE = 'S1b2C3d4E5f6G7h8I9j0K1l2';
const STM_FILE = 'T1b2C3d4E5f6G7h8I9j0K1l2';
const ALL_SVC = [...new Set(PP_SCENARIOS.flatMap((s) => s.services))];
const ALL_STM = [...new Set(PP_SCENARIOS.flatMap((s) => s.stm))];
const gem = (o) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
let f, aiCalls, tok;
const build = (sync) => {
  const sources = { [SVC_FILE]: toTabs(ALL_SVC, 'service'), [STM_FILE]: toTabs(ALL_STM, 'statement') };
  const r = makeFakeSvc({ gas: G, sources, props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: 'test-key-0123456789abcdefWXYZ' }, ai: () => gem({ summary: 'ทดสอบ', status: 'green' }) });
  r.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  G.ppSetSettings_(r.svc, { 'fy.2569.service_ids': JSON.stringify([SVC_FILE]), 'fy.2569.statement_ids': JSON.stringify([STM_FILE]) }, 'admin1');
  if (sync) G.ppSync_(r.svc, 2569, { trigger: 'manual', username: 'admin1' });
  f = r; aiCalls = r.aiCalls;
  tok = loginAs(f, G, 'VIEWER');
};
beforeEach(() => build(true));
const call = (p) => G.handle_({ action: 'erp.ai', kind: 'dashAnalysis', page: 'pp', fy: 2569, token: tok, ...p }, f.svc);
const promptOf = (i) => aiCalls[i].body.contents[0].parts[0].text;
const data = (month) => plain(G.irisDataPp_(f.svc, { user: { username: 'viewer1' } }, 2569, month));
const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thaiMonth = (k) => TH_MONTHS[Number(k.slice(5, 7)) - 1] + ' ' + (Number(k.slice(0, 4)) + 543);

test('pp data: cards, months, funds and the top services; asOf is the sync time', () => {
  const r = data('');
  assert.equal(r.usable, true);
  assert.equal(r.asOf, G.ppActiveSlot_(f.svc, 2569).syncedAt);
  assert.deepEqual(Object.keys(r.data), ['cards', 'months', 'funds', 'services']);
  assert.ok(r.data.cards.paid > 0);
  assert.ok(r.data.funds.length > 0);
  r.data.funds.forEach((x) => assert.deepEqual(Object.keys(x), ['fund', 'count', 'people', 'expected', 'paid', 'outstanding', 'recovery', 'alertLevel']));
  assert.ok(r.data.services.length > 0 && r.data.services.length <= 10);
  r.data.services.forEach((x) => assert.deepEqual(Object.keys(x), ['service', 'price', 'count', 'rate', 'expected', 'paid']));
  const ex = r.data.services.map((x) => x.expected);
  assert.deepEqual(ex, [...ex].sort((a, b) => b - a));
  assert.ok(!JSON.stringify(r.data).includes('reasons'));
});

test('pp data: one month recomputes from that month', () => {
  const month = plain(G.ppDashboard_({ fy: 2569 }, {}, f.svc)).months[0].month;
  const r = data(month);
  assert.equal(r.usable, true);
  const d = plain(G.ppDashboard_({ fy: 2569, month }, {}, f.svc));
  assert.deepEqual(r.data.cards, d.cards);
  r.data.funds.forEach((x) => assert.equal(x.alertLevel, ''));
});

test('empty (not synced) → IRIS_FEW and no Gemini call', () => {
  build(false);
  const r = call({});
  assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT'); assert.equal(r.error.message, FEW);
  assert.equal(aiCalls.length, 0);
});

test('a malformed month is INVALID_INPUT before any Gemini call', () => {
  [call({ month: 'nope' }), call({ month: '2026-1' }), call({ month: 5 })].forEach((r) => {
    assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT');
  });
  assert.equal(aiCalls.length, 0);
});

test('whole year and a month each analyse; the prompt names the month', () => {
  const month = plain(G.ppDashboard_({ fy: 2569 }, {}, f.svc)).months[0].month;
  const r = call({});
  assert.equal(r.ok, true);
  assert.equal(r.data.asOf, G.ppActiveSlot_(f.svc, 2569).syncedAt);
  Array.from(f.cacheMap.keys()).filter((k) => k.startsWith('iris:cool:')).forEach((k) => f.cacheMap.delete(k));
  assert.equal(call({ month }).ok, true);
  assert.equal(aiCalls.length, 2);
  assert.ok(promptOf(1).includes('เดือน ' + thaiMonth(month) + ' ของปีงบประมาณ 2569'), 'the prompt says the month in Thai');
  assert.ok(!promptOf(1).includes('เดือน ' + month));
  const keys = Array.from(f.cacheMap.keys()).filter((k) => k.startsWith('ai:dash:pp:'));
  assert.ok(keys.some((k) => k.includes(':2569:' + month + ':')) && keys.every((k) => /^[\x21-\x7e]+$/.test(k)));
});

test('payload months carry Thai labels (CE yyyy-mm keys never reach the prompt data)', () => {
  const raw = plain(G.ppDashboard_({ fy: 2569 }, {}, f.svc)).months;
  const r = data('');
  assert.equal(r.data.months.length, raw.length);
  r.data.months.forEach((m, i) => {
    assert.equal(m.month, thaiMonth(raw[i].month));
    assert.deepEqual({ ...m, month: raw[i].month }, raw[i]);
  });
});

test('syncedBy and the run log never reach the prompt', () => {
  const d = G.ppDashboard_;
  G.ppDashboard_ = (p, c, s) => ({ ...d(p, c, s), syncedBy: 'สมชาย ทดสอบ', lastRun: { status: 'ok', finished_at: 'สมชาย ทดสอบ' } });
  try {
    assert.equal(call({}).ok, true);
  } finally { G.ppDashboard_ = d; }
  assert.ok(!promptOf(0).includes('สมชาย ทดสอบ'));
});

test('prompt has no PII', () => {
  assert.equal(call({}).ok, true);
  const p = promptOf(0);
  PP_PII.forEach((x) => assert.ok(!p.includes(x), x));
  assert.ok(!/reasons|syncedBy|lastRun/.test(p));
});
