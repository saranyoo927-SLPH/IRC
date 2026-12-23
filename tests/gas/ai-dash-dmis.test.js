import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, importRep, seedDmis } from '../helpers/dmis.js';
import { PEOPLE, REPS } from '../fixtures/dmis/reps.js';
import { AR_PII } from '../helpers/ar.js';
import tlmFx from '../fixtures/tlm-upstream.js';
const { ctx: G } = loadGas();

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
  assert.equal(r.asOf, null);
  assert.equal(r.data.cards[0].code, 'OVERVIEW');
  r.data.cards.forEach((c) => assert.deepEqual(Object.keys(c), KEEP));
  const o = r.data.cards[0];
  assert.deepEqual([o.repCount, o.itemCount, o.claim, o.pay, o.deny], [2, 5, 1920, 820, 1100]);
  assert.ok(r.data.tlm && typeof r.data.tlm.totalClaim === 'number');
  assert.ok(Object.values(r.data.tlm).every((v) => typeof v === 'number'));
  assert.ok(!('tlmMissing' in r.data) || r.data.tlmMissing === false);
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
  [...AR_PII, ...Object.values(PEOPLE).flatMap((x) => [x.pid, x.name]).filter(Boolean), 'ทดสอบ หนึ่ง', '1103700000011'].forEach((w) => assert.ok(!p.includes(w), w));
  assert.ok(p.includes('OVERVIEW') && p.includes('วัณโรค'));
});
