import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, importRep, seedDmis } from '../helpers/dmis.js';
import { PEOPLE, REPS } from '../fixtures/dmis/reps.js';
import { AR_PII } from '../helpers/ar.js';
import tlmFx from '../fixtures/tlm-upstream.js';
const { ctx: G } = loadGas();
const V = await import('../../web/js/views/dmis-funds.js');

const FEW = 'ข้อมูลของช่วงที่เลือกยังไม่พอให้ IRIS วิเคราะห์';
const KEEP = ['code', 'name', 'hasData', 'repCount', 'itemCount', 'claim', 'pay', 'deny', 'pct', 'openCount', 'openAmount', 'recovered'];
const gem = (o) => ({ status: 200, text: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }) });
let f, aiCalls, tok, tlmDown, imported;
const build = () => {
  tlmDown = false;
  ({ svc: f, aiCalls } = (() => {
    const r = makeFakeSvc({
      props: { PIN_PEPPER: 'pep', GEMINI_API_KEY: 'test-key-0123456789abcdefWXYZ' },
      fetch: (url) => (tlmDown ? { status: 500, text: 'down' } : { status: 200, text: JSON.stringify(tlmFx) }),
      ai: () => gem({ summary: 'ทดสอบ', status: 'green' }),
    });
    return { svc: r, aiCalls: r.aiCalls };
  })());
  seedDmis(f, G, []);
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  if (imported) ['A', 'B', 'C', 'D'].forEach((k) => assert.equal(importRep(f, G, claim, REPS[k]).ok, true));
  tok = loginAs(f, G, 'VIEWER');
};
beforeEach(() => { imported = true; build(); });
const call = (p) => G.handle_({ action: 'erp.ai', kind: 'dashAnalysis', page: 'dmis', fy: 2570, token: tok, ...p }, f.svc);
const promptOf = (i) => aiCalls[i].body.contents[0].parts[0].text;
const data = (fy = 2570) => plain(G.irisDataDmis_(f.svc, { user: { username: 'viewer1' } }, fy));

test('dmis data: cards cut to totals, tlm numeric stats only', () => {
  const r = data();
  assert.equal(r.usable, true);
  assert.equal(r.asOf, f.svc.clock.nowIso()); // worked out from the sheets now: the card's "ข้อมูล ณ"
  assert.equal(r.data.cards[0].code, 'OVERVIEW');
  r.data.cards.forEach((c) => assert.deepEqual(Object.keys(c), KEEP));
  const o = r.data.cards[0];
  assert.deepEqual([o.repCount, o.itemCount, o.claim, o.pay, o.deny], [2, 5, 1920, 820, 1100]);
  assert.ok(r.data.tlm && typeof r.data.tlm.totalClaim === 'number');
  assert.ok(Object.values(r.data.tlm).every((v) => typeof v === 'number'));
  assert.ok(!('tlmMissing' in r.data) || r.data.tlmMissing === false);
});

// The dashboard's OVERVIEW card adds the TLM treatment money to REP (overviewCardOf); the hub must send the same figures.
const webOverview = (fy) => {
  const ctx = { user: { username: 'viewer1' } };
  const funds = plain(G.dmisFunds_({ fy }, { ...ctx }, f.svc));
  const tlm = plain(G.tlmSummary_({ fy }, { ...ctx }, f.svc));
  return V.buildFundCards(funds, ['view.summary'], { tlm }).cards.find((c) => c.code === 'OVERVIEW');
};

test('parity: overviewShown equals the dashboard OVERVIEW card (REP + TLM); cards stay REP only', () => {
  const r = data();
  const card = webOverview(2570);
  assert.ok(r.data.tlm.totalRecords > 0 && card.treat && typeof card.treat === 'object');
  assert.deepEqual(r.data.overviewShown, { claim: card.claim, pay: card.pay, pct: card.pct });
  assert.deepEqual([r.data.overviewShown.claim, r.data.overviewShown.pay], [1920 + r.data.tlm.totalClaim, 820 + r.data.tlm.totalPaid]);
  assert.deepEqual([r.data.cards[0].claim, r.data.cards[0].pay], [1920, 820]);
});

test('TLM data but no REP for the year → usable, overviewShown is the TLM money', () => {
  imported = false; build();
  const r = data();
  const card = webOverview(2570);
  assert.equal(r.data.cards.some((c) => c.hasData === true), false);
  assert.equal(r.usable, true);
  assert.deepEqual(r.data.overviewShown, { claim: card.claim, pay: card.pay, pct: card.pct });
  assert.deepEqual([r.data.overviewShown.claim, r.data.overviewShown.pay], [r.data.tlm.totalClaim, r.data.tlm.totalPaid]);
  assert.equal(call().ok, true);
});

test('no TLM records or TLM down → no overviewShown', () => {
  assert.equal('overviewShown' in data(2575), false);
  tlmDown = true;
  assert.equal('overviewShown' in data(), false);
});

test('the prompt says the overview figure is REP + TLM', () => {
  assert.equal(call().ok, true);
  const p = promptOf(0);
  assert.ok(p.includes('overviewShown') && p.includes('REP + TLM'));
});

test('no REP for the year → not usable', () => {
  const r = call({ fy: 2575 });
  assert.equal(r.ok, false); assert.equal(r.error.message, FEW);
  assert.equal(aiCalls.length, 0);
});

test('tlm fails → still analysed with tlmMissing', () => {
  tlmDown = true;
  const r = data();
  assert.equal(r.usable, true); assert.equal(r.data.tlm, null); assert.equal(r.data.tlmMissing, true);
  const c = call();
  assert.equal(c.ok, true);
  assert.ok(promptOf(0).includes('tlmMissing'));
});

test('bad fy is refused', () => {
  const r = call({ fy: 1999 });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT');
  assert.equal(aiCalls.length, 0);
});

test('prompt has no PII', () => {
  f.sheets.dmis.FUNDS.forEach((row, i) => { row.description = 'สมชาย ทดสอบ HN 990000101 ' + i; });
  assert.equal(call().ok, true);
  const p = promptOf(0);
  // the DMIS people (PEOPLE) and the TLM people (the records of the TLM fixture): IDs and names
  const tlmPeople = tlmFx.data.filter((r) => typeof r.id === 'number').flatMap((r) => [r.cid, r.name]);
  assert.ok(tlmPeople.length >= 10);
  const words = [...AR_PII, ...Object.values(PEOPLE).flatMap((x) => [x.pid, x.name]).filter(Boolean), ...tlmPeople];
  words.forEach((w) => assert.ok(!p.includes(w), w));
  // each part of a Thai name on its own too, in the data (the fixed wording of the prompt has words like ห้าม)
  const dataText = p.slice(p.lastIndexOf('<DATA>\n') + 7, p.lastIndexOf('\n</DATA>'));
  const parts = words.filter((w) => typeof w === 'string' && /[ก-๙]/.test(w)).flatMap((w) => w.split(/\s+/)).filter((w) => w.length >= 2);
  assert.ok(parts.length >= 10);
  parts.forEach((w) => assert.ok(!dataText.includes(w), w));
  assert.ok(p.includes('OVERVIEW') && p.includes('วัณโรค'));
  // and the cards carry the fund fields only: no description, no row of any kind
  const body = JSON.parse(dataText);
  body.cards.forEach((c) => assert.deepEqual(Object.keys(c), KEEP));
  assert.deepEqual(Object.keys(body).filter((k) => !['cards', 'tlm', 'tlmMissing', 'overviewShown'].includes(k)), []);
});
