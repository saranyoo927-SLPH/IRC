import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { billBody as rawBody } from '../fixtures/bill.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const billBody = plain(G.billClean_(JSON.parse(JSON.stringify(rawBody)))); // hub-shaped, as erp.billing returns it

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/bill', hostname: 'example.org' };

const { billFundSummary, billFundTableId } = await import('../../web/js/bill/summary.js');

const clone = (o) => JSON.parse(JSON.stringify(o));
const S = billFundSummary(billBody);

test('one card per fund: SMT wins its pair, other tables stay', () => {
  assert.equal(S.length, 18);
  assert.deepEqual(S.slice(0, 4).map((c) => c.key), ['smt:IP', 'smt:OP', 'table:kidney', 'table:moph']);
  assert.ok(!S.some((c) => c.key === 'table:ip' || c.key === 'table:opFixed'));
  const ip = S.find((c) => c.key === 'smt:IP');
  assert.deepEqual([ip.amount, ip.source, ip.code, ip.tableId, ip.months, ip.name, ip.label], [2000, 'smt', 'IP', 'ip', null, null, 'IP']);
  assert.equal(S.find((c) => c.key === 'smt:OP').name, 'กองทุนผู้ป่วยนอก');
  assert.equal(S.find((c) => c.key === 'smt:OP').tableId, 'opFixed');
  assert.equal(S.find((c) => c.key === 'table:op').months, 3);
  assert.equal(new Set(S.map((c) => c.key)).size, S.length);
});

test('pct shares one base and sums to 100', () => {
  assert.ok(Math.abs(S.reduce((a, c) => a + c.pct, 0) - 100) < 0.01);
  assert.equal(S[0].pct.toFixed(2), (2000 / 3723 * 100).toFixed(2));
});

test('HD absorbs ไตวาย, LGO absorbs LGO, TTM never absorbs Telemedicine', () => {
  const d = clone(billBody);
  d.smt.byFund.push({ code: 'HD', remain: 900 }, { code: 'LGO', remain: 50 }, { code: 'TTM', remain: 500 }, { code: 'RH', remain: 70 });
  const c = billFundSummary(d);
  for (const k of ['table:kidney', 'table:lgo', 'table:rh']) assert.ok(!c.some((x) => x.key === k), k);
  assert.ok(c.some((x) => x.key === 'table:telemed'));
  assert.equal(c.find((x) => x.key === 'smt:TTM').tableId, null);
  assert.equal(c.find((x) => x.key === 'smt:HD').tableId, 'kidney');
});

test('an SMT figure of 0 or absent leaves the table card in place', () => {
  const d = clone(billBody);
  d.smt.byFund.find((f) => f.code === 'IP').remain = 0;
  const c = billFundSummary(d);
  assert.ok(!c.some((x) => x.key === 'smt:IP'));
  assert.equal(c.find((x) => x.key === 'table:ip').amount, 270);
});

test('negative SMT figure keeps its card and pair, no pct, sorted last', () => {
  const d = clone(billBody);
  d.smt.byFund.find((f) => f.code === 'OP').remain = -40;
  const c = billFundSummary(d);
  assert.equal(c.at(-1).key, 'smt:OP');
  assert.equal(c.at(-1).pct, null);
  assert.ok(!c.some((x) => x.key === 'table:opFixed'));
});

test('groups', () => {
  const g = Object.fromEntries(S.map((c) => [c.key, c.group]));
  assert.equal(g['smt:IP'], 'uc'); assert.equal(g['smt:OP'], 'uc'); assert.equal(g['table:op'], 'uc');
  assert.equal(g['table:ofc'], 'other'); assert.equal(g['table:lgo'], 'other'); assert.equal(g['table:other:ประกันสังคม'], 'other');
  assert.equal(g['table:kidney'], 'nhso'); assert.equal(g['table:moph'], 'nhso');
  const d = clone(billBody);
  d.smt.byFund.push({ code: 'LGO', remain: 5 }, { code: 'CR', remain: 5 }, { code: 'PP', remain: 5 });
  const g2 = Object.fromEntries(billFundSummary(d).map((c) => [c.key, c.group]));
  assert.deepEqual([g2['smt:LGO'], g2['smt:CR'], g2['smt:PP']], ['other', 'nhso', 'uc']);
});

test('billFundTableId: null when the pair table is absent; empty input', () => {
  const d = clone(billBody);
  delete d.ip;
  assert.equal(billFundTableId(d, 'IP'), null);
  assert.equal(billFundTableId(billBody, 'IP'), 'ip');
  assert.equal(billFundTableId(billBody, 'TTM'), null);
  assert.deepEqual(billFundSummary(null), []);
});
