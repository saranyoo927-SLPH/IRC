import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs } from '../helpers/dmis.js';
import { seedAr, assertNoPii } from '../helpers/ar.js';
const { ctx: G } = loadGas();
const V = await import('../../web/js/views/ar-dashboard.js');

const OPD = ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH'];
const MAP = [{ right_name: 'UC ใน', group: 'UC', ar_account: '1', rev_account: '2' }];
let seq = 0;
const visit = (o) => {
  const i = ++seq;
  return { case_id: 'c' + i, case_key: `990000101|2026-04-0${(i % 9) + 1}|0${i % 9}00`, kind: 'MAIN', an: '990100201', hn: '990000101', name: 'สมชาย ทดสอบ',
    admit_date: '2026-04-01', disch_date: '2026-04-01', right_name: 'UC ใน', setup_amount: 100, adj_amount: 0, comp: 0, refs: '', receipt_no: '', ...o };
};
const PAID = { comp: 70, refs: 'R1', receipt_no: 'B1' };
let f, tok;
beforeEach(() => {
  f = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  OPD.forEach((r) => f.propsMap.set('AR_' + r + '_SPREADSHEET_ID', 'x'));
  seedAr(f, { mapping: MAP, cases: [visit(), visit(), visit(PAID), visit({ comp: 150, refs: 'R1', receipt_no: 'B1' }), visit({ disch_date: '2025-10-02', right_name: 'ไม่รู้จัก' })] }, 'OPD_UC');
  seedAr(f, { cases: [visit({ setup_amount: 40 })] }, 'OPD_SSS');
  tok = loginAs(f, G, 'VIEWER');
});
const call = (p, action = 'ar.opd.data') => plain(G.handle_({ action, token: tok, ...p }, f.svc));

test('ar.opd.data: visits summed by group, month, age, status and claim; the OPD rule for low REP; no personal data', () => {
  const r = call({ reg: 'OPD_UC' });
  assert.equal(r.ok, true);
  assert.equal(r.data.installed, true);
  assert.ok(r.meta.cachedAt);
  assert.equal(r.data.rows.reduce((a, x) => a + x.n, 0), 5);
  const wait = r.data.rows.find((x) => x.md === '04/2569' && x.cl === 'รอ REP');
  assert.deepEqual([wait.n, wait.db, wait.ou, wait.fn, wait.st], [2, 200, 200, 'UC', 'ค้างชำระ']);
  const paid = r.data.rows.find((x) => x.st === 'ชำระแล้ว');
  // OPD: both paid visits count their real compensation, 70 + 150
  assert.deepEqual([paid.n, paid.db, paid.cp, paid.pd, paid.ou], [2, 200, 220, 220, 0]);
  assertNoPii(r);
  assert.deepEqual(Object.keys(paid).sort(), ['ag', 'cl', 'cp', 'db', 'fn', 'md', 'n', 'ou', 'pd', 'st']);
});

test('ar.opd.data equals the register outstanding report', () => {
  const rows = call({ reg: 'OPD_UC' }).data.rows;
  const rep = plain(G.arReportOutstanding_(G.arLoadCases_(f.svc, 'OPD_UC'))).rows;
  const sum = (l, k) => l.reduce((a, x) => a + x[k], 0);
  assert.equal(sum(rows, 'ou'), sum(rep, 'outstanding')); assert.equal(sum(rows, 'pd'), sum(rep, 'received')); assert.equal(sum(rows, 'n'), sum(rep, 'n'));
});

test('ar.opd.data: IPD, unknown and missing registers are refused; one not installed is empty, not an error', () => {
  for (const reg of ['IPD', 'OPD', 'x', undefined]) assert.equal(call({ reg }).error.code, 'INVALID_INPUT', String(reg));
  f.propsMap.delete('AR_OPD_LGO_SPREADSHEET_ID');
  const r = call({ reg: 'OPD_LGO' });
  assert.equal(r.ok, true); assert.equal(r.data.installed, false); assert.deepEqual(r.data.rows, []);
});

test('home card: totals of every installed register, stored until a register version changes', () => {
  const c = plain(G.arOpdHomeCard_(f.svc));
  assert.equal(c.state, 'ok');
  assert.deepEqual(c.metrics, [{ label: 'ลูกหนี้คงเหลือ (OPD)', value: 340, unit: 'บาท' }, { label: 'จำนวนครั้ง (OPD)', value: 6, unit: 'ครั้ง' }]);
  assert.equal(c.badge.value, 100);
  // a second card reads no CASES sheet at all
  const open = f.svc.store; f.svc.store = () => { throw new Error('read'); };
  assert.deepEqual(plain(G.arOpdHomeCard_(f.svc)), c);
  f.svc.store = open;
  seedAr(f, { cases: [visit({ setup_amount: 60 })] }, 'OPD_SSS');
  G.arBumpVersion_(f.svc, 'OPD_SSS');
  assert.equal(plain(G.arOpdHomeCard_(f.svc)).metrics[0].value, 400);
});

test('home card: no register installed, or all empty, is nodata; home.summary carries the card and follows a change', () => {
  const s = call({ fy: 2570 }, 'home.summary');
  assert.equal(s.data.cards.AROPD.metrics[0].value, 340);
  seedAr(f, { cases: [visit()] }, 'OPD_OTH'); G.arBumpVersion_(f.svc, 'OPD_OTH');
  assert.equal(call({ fy: 2570 }, 'home.summary').data.cards.AROPD.metrics[0].value, 440);
  OPD.forEach((r) => f.propsMap.delete('AR_' + r + '_SPREADSHEET_ID'));
  assert.deepEqual(plain(G.arOpdHomeCard_(f.svc)), { state: 'nodata' });
});

test('IRIS ar-opd: totals count visits like the page, with one line per register', () => {
  const r = plain(G.irisDataArOpd_(f.svc, {}, 'all'));
  assert.equal(r.usable, true);
  assert.equal(r.data.totals.count, 6); assert.equal(r.data.totals.ou, 340);
  assert.deepEqual(r.data.byRegister.map((x) => [x.name, x.count, x.ou]), [['ผู้ป่วยนอก UC', 5, 300], ['ผู้ป่วยนอก ประกันสังคม', 1, 40]]);
  const rows = V.arPrepRows(OPD.flatMap((reg) => call({ reg }).data.rows));
  assert.deepEqual(r.data.totals, V.arTotals(rows));
  assert.equal(plain(G.irisDataArOpd_(f.svc, {}, 2560)).usable, false);
  assertNoPii(r);
});
