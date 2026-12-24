import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs } from '../helpers/dmis.js';
import { PP_PII } from '../helpers/pp.js';
import { seedPpData } from '../helpers/pp-data.js';
import { PP_VISITS, PP_STMROWS } from '../fixtures/pp/visits.js';
const { ctx: G, ev } = loadGas();

const FEW = 'ข้อมูลของช่วงที่เลือกยังไม่พอให้ IRIS วิเคราะห์';
const gem = (o) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
let f, aiCalls, tok;
// The fixture's visits and Statement rows stored in IRC-PP-DATA (as an import commit leaves them), FY 2569 seed prices.
const build = (sync) => {
  const r = makeFakeSvc({ gas: G, props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: 'test-key-0123456789abcdefWXYZ' }, ai: () => gem({ summary: 'ทดสอบ', status: 'green' }) });
  r.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  seedPpData(r, G, { visits: PP_VISITS, stm: PP_STMROWS });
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
  r.data.services.forEach((x) => assert.deepEqual(Object.keys(x), ['service', 'price', 'count', 'rate', 'expected', 'paid', 'paidIneligible']));
  // money paid for an item outside the criteria rides apart from paid, and the prompt's units say what it is
  assert.ok(r.data.services.every((x) => typeof x.paidIneligible === 'number'));
  assert.equal(plain(G.irisPpShape_({ funds: [], services: [{ service: 'x', expected: 0, paid: 0 }] })).data.services[0].paidIneligible, 0);
  assert.deepEqual(plain(G.irisPpShape_({ funds: [], services: [{ service: 'x', expected: 0, paid: 0, paidIneligible: 40 }] })).data.services.map((x) => x.paidIneligible), [40]);
  assert.ok(ev('IRIS_PAGE_INFO_.pp.units').includes('paidIneligible คือ PP(AI) ที่ได้รับของรายการที่ไม่อยู่ในเกณฑ์'));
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

test('cards and month rows send numbers only, whatever text the dashboard adds to them', () => {
  const d = plain(G.ppDashboard_({ fy: 2569 }, { user: { username: 'viewer1' } }, f.svc));
  assert.deepEqual(plain(G.irisPpShape_(d)), data('')); // irisDataPp_ is this cut of the real answer
  const r = plain(G.irisPpShape_({ ...d, cards: { ...d.cards, note: 'สมชาย ทดสอบ', bad: NaN }, months: d.months.map((m) => ({ ...m, who: 'สมชาย ทดสอบ' })) }));
  assert.ok(Object.values(r.data.cards).every((v) => typeof v === 'number' && Number.isFinite(v)));
  assert.deepEqual(Object.keys(r.data.cards), ['expected', 'paid', 'atRisk', 'matchRate', 'critical']);
  r.data.months.forEach((m) => {
    assert.equal(typeof m.month, 'string');
    assert.ok(Object.entries(m).every(([k, v]) => k === 'month' || typeof v === 'number'));
  });
  assert.ok(!JSON.stringify(r.data).includes('สมชาย'));
});

test('syncedBy and the run log never reach the prompt', () => {
  // the run log itself carries the name, so the real ppDashboard_ returns it (no stand-in for the function)
  const NAME = 'สมชาย ทดสอบ';
  f.sheets.pp.SYNC_LOG.forEach((r) => { r.trigger = NAME; r.finished_at = NAME; });
  const d = plain(G.ppDashboard_({ fy: 2569 }, { user: { username: 'viewer1' } }, f.svc));
  assert.equal(d.syncedBy, NAME);
  assert.equal(d.lastRun.finished_at, NAME);
  assert.equal(call({}).ok, true);
  assert.ok(!promptOf(0).includes(NAME));
});

test('prompt has no PII', () => {
  assert.equal(call({}).ok, true);
  const p = promptOf(0);
  PP_PII.forEach((x) => assert.ok(!p.includes(x), x));
  assert.ok(!/reasons|syncedBy|lastRun/.test(p));
});
