import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { billBody } from '../fixtures/bill.js';
import { smtPull, misPull } from '../fixtures/bill-nhso.js';
const { ctx: G } = loadGas();
const admin = { user: { username: 'admin' }, role: 'ADMIN' };
let f, reply, body;
const load = () => plain(G.billLoad_(f.svc, 2570));
const start = (source = 'nhso') => {
  G.billNhsoSave_({ fy: 2570, smt: smtPull(), mis: misPull() }, admin, f.svc);
  if (source) G.billNhsoSource_({ fy: 2570, source }, admin, f.svc);
};
beforeEach(() => {
  body = structuredClone(billBody);
  reply = () => ({ status: 200, text: JSON.stringify(body) });
  f = makeFakeSvc({ props: { PIN_PEPPER: 'p', BILL_SPREADSHEET_ID: 'x', GEMINI_API_KEY: 'k' }, fetch: () => reply() });
});

test('source sheet: the reply is the sheet reply, field for field', () => {
  const g = makeFakeSvc({ props: { PIN_PEPPER: 'p' }, fetch: () => reply() });
  const plainSheet = plain(G.billLoad_(g.svc, 2570));
  start('sheet');
  assert.deepEqual(load(), plainSheet);
  assert.equal('nhso' in load().data, false);
});

test('figures only the sheet has: a value stays, 0 and a missing month become null', () => {
  body.op.months[1].ucepTotal = 0; body.op.months.splice(2, 1);
  body.ip.months.forEach((m) => { m.compAfterCut = 0; });
  start();
  const d = load().data;
  assert.deepEqual(d.op.months.map((m) => [m.month, m.totalCases, m.ucepTotal]), [['ต.ค. 69', 100, 3], ['พ.ย. 69', 0, null]]);
  assert.equal(d.op.summary.totalUcep, 3);
  assert.equal(d.ip.summary.totalCompAfter, null); assert.equal(d.ip.months[0].sumAdjRW, 25.13);
  assert.equal(d.ip.months[0].baseRate, 8350); // the sheet's own quotient, not over the site's AdjRW
  assert.deepEqual([d.otherFunds.months[0].bkk, d.otherFunds.months[0].sso, d.otherFunds.months[0].total], [80, 1, 83]);
  assert.deepEqual(d.ipSum, plain(G.billClean_(body).ipSum));
});

test('the sheet is down or answers for another year: the pulled sections still show', () => {
  start();
  for (const r of [() => { throw new Error('down'); }, () => ({ status: 200, text: JSON.stringify({ ...body, fiscalYear: 2569 }) })]) {
    f.cacheMap.clear(); reply = r;
    const l = load();
    assert.equal(l.fyReturned, 2570); assert.equal(l.data.nhso.sheetOk, false);
    assert.equal(l.data.smt.summary.totalNet, 1520); assert.equal(l.data.op.months[0].ucepTotal, null); assert.equal(l.data.pivotMap, null);
  }
});

test('the date shown is that of the older part', () => {
  start();
  f.setNow('2026-12-20T10:00:00+07:00');
  G.billNhsoSave_({ fy: 2570, smt: smtPull() }, admin, f.svc);
  assert.equal(load().data.timestamp, '2026-12-15T10:00:00+07:00');
});

test('the home card and the AI report follow a switch at once', () => {
  start('sheet');
  const home = () => JSON.stringify(plain(G.handle_({ action: 'home.summary', fy: 2570 }, f.svc)).data);
  const a = home();
  const ai = () => G.aiErp_({ kind: 'billReport', mode: 'summary', fy: 2570 }, admin, f.svc);
  ai(); ai();
  assert.equal(f.aiCalls.length, 1);
  G.billNhsoSource_({ fy: 2570, source: 'nhso' }, admin, f.svc);
  assert.notEqual(home(), a);
  ai(); ai();
  assert.equal(f.aiCalls.length, 2);
  assert.match(f.aiCalls[1].body.contents[0].parts[0].text, /ไม่ใช่ศูนย์/);
});
