import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.location = { hash: '#/ar', hostname: 'example.org' };

const { arMonthNorm, arFyOf, arPrepRows, arFyOptions, arFyOptionsHtml, arApplyFilters, arFilterOptions, parseMonthYear } =
  await import('../../web/js/views/ar-dashboard.js');

const row = (o) => ({ fn: 'UC', db: 100, cp: 80, pd: 40, ou: 60, md: '01/2569', st: 'ค้างชำระ', ag: '30 วัน', cl: 'รอ REP', ...o });

test('arMonthNorm: BE stays, month padded, CE year becomes BE, the empty-date cell (12/1899) is ไม่ระบุ', () => {
  assert.equal(arMonthNorm('04/2567'), '04/2567');
  assert.equal(arMonthNorm('4/2567'), '04/2567');
  assert.equal(arMonthNorm(' 10/2569 '), '10/2569');
  assert.equal(arMonthNorm('10/2025'), '10/2568');
  assert.equal(arMonthNorm('3/2026'), '03/2569');
  assert.equal(arMonthNorm('12/1899'), 'ไม่ระบุ');
  assert.equal(arMonthNorm('1/1900'), 'ไม่ระบุ');
});

test('arMonthNorm: text that is not m/yyyy, or a month outside 1-12, is left as it is', () => {
  assert.equal(arMonthNorm('ไม่ระบุ'), 'ไม่ระบุ');
  assert.equal(arMonthNorm('ต.ค. 67'), 'ต.ค. 67');
  assert.equal(arMonthNorm('13/2567'), '13/2567');
  assert.equal(arMonthNorm('0/2567'), '0/2567');
});

test('arMonthNorm: a CE month and its BE twin now sort together', () => {
  const months = ['04/2567', '10/2025', '12/1899', '09/2569', '08/2026'].map(arMonthNorm);
  months.sort((a, b) => parseMonthYear(a) - parseMonthYear(b));
  assert.deepEqual(months, ['ไม่ระบุ', '04/2567', '10/2568', '08/2569', '09/2569']);
});

test('arFyOf: October to December belong to the next fiscal year; no month gives null', () => {
  assert.equal(arFyOf('09/2569'), 2569);
  assert.equal(arFyOf('10/2569'), 2570);
  assert.equal(arFyOf('12/2568'), 2569);
  assert.equal(arFyOf('01/2567'), 2567);
  assert.equal(arFyOf('ไม่ระบุ'), null);
  assert.equal(arFyOf('13/2567'), null);
  assert.equal(arFyOf(undefined), null);
});

test('arPrepRows: every row gets the normalised month and its fiscal year; other fields are kept', () => {
  const out = arPrepRows([row({ md: '10/2025' }), row({ md: '12/1899', fn: 'SSS' }), row({ md: '9/2569' })]);
  assert.deepEqual(out.map((r) => [r.md, r.fy]), [['10/2568', 2569], ['ไม่ระบุ', null], ['09/2569', 2569]]);
  assert.equal(out[1].fn, 'SSS');
  assert.equal(out[0].ou, 60);
  assert.deepEqual(arPrepRows(undefined), []);
});

test('arFyOptions: fiscal years found in the rows, newest first, plus the topbar year', () => {
  const rows = arPrepRows([row({ md: '04/2567' }), row({ md: '10/2025' }), row({ md: '11/2568' }), row({ md: '10/2569' }), row({ md: 'ไม่ระบุ' })]);
  assert.deepEqual(arFyOptions(rows), [2570, 2569, 2567]);
  assert.deepEqual(arFyOptions(rows, 2568), [2570, 2569, 2568, 2567]);
  assert.deepEqual(arFyOptions(rows, 2569), [2570, 2569, 2567]);
  assert.deepEqual(arFyOptions([], 2570), [2570]);
});

test('arFyOptionsHtml: all-years first with an empty value, each year labelled, the chosen one selected', () => {
  const h = arFyOptionsHtml([2570, 2569], 2569).toString();
  assert.match(h, /^<option value="">ทุกปีงบ \(สะสม\)<\/option>/);
  assert.match(h, /<option value="2570" >ปีงบ 2570 \(ต\.ค\.69–ก\.ย\.70\)<\/option>/);
  assert.match(h, /<option value="2569" selected>ปีงบ 2569 \(ต\.ค\.68–ก\.ย\.69\)<\/option>/);
  assert.doesNotMatch(arFyOptionsHtml([2570], null).toString(), /selected/);
});

test('arApplyFilters: fy keeps only that fiscal year (string or number); empty fy keeps every year and ไม่ระบุ', () => {
  const rows = arPrepRows([row({ md: '09/2569' }), row({ md: '10/2569' }), row({ md: '10/2025', fn: 'SSS' }), row({ md: '12/1899' })]);
  assert.equal(arApplyFilters(rows, { fy: '' }).length, 4);
  assert.deepEqual(arApplyFilters(rows, { fy: '2569' }).map((r) => r.md), ['09/2569', '10/2568']);
  assert.deepEqual(arApplyFilters(rows, { fy: 2570 }).map((r) => r.md), ['10/2569']);
  assert.deepEqual(arApplyFilters(rows, { fy: '2569', fn: 'SSS' }).map((r) => r.md), ['10/2568']);
  assert.equal(arApplyFilters(rows, { fy: '2568' }).length, 0);
});

test('dev legacy register through ar.data: three fiscal years, no CE month and no 1899 left on the page', async () => {
  const { loadGas, plain } = await import('../helpers/gas.js');
  const { makeFakeSvc } = await import('../helpers/fakes.js');
  const { makeLegacyFetch, makeArUpstream } = await import('../../scripts/dev-data.mjs');
  const { ctx: G, ev } = loadGas();
  const arUrl = ev(`upstreamUrl_({ props: { get: function () { return null; } } }, 'AR')`);
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'dev' }, fetch: makeLegacyFetch({ arUrl }) });
  G.createUser_(svc, { username: 'viewer', role: 'VIEWER', pin: '123456', displayName: 'viewer' });
  const token = G.handle_({ action: 'auth.login', username: 'viewer', pin: '123456' }, svc).data.token;
  const res = plain(G.handle_({ action: 'ar.data', token }, svc));
  assert.equal(res.ok, true);
  const raw = res.data.rows.map((r) => r.md);
  assert.ok(raw.some((m) => /\/20\d\d$/.test(m)), 'the fixture carries CE months');
  assert.ok(raw.includes('12/1899'), 'the fixture carries an empty date cell');
  const rows = arPrepRows(res.data.rows);
  assert.equal(rows.length, makeArUpstream().length - 2);
  assert.deepEqual(arFyOptions(rows), [2570, 2569, 2568]);
  assert.ok(rows.every((r) => r.md === 'ไม่ระบุ' || /^(0[1-9]|1[0-2])\/25\d\d$/.test(r.md)));
  const byYear = [2570, 2569, 2568].map((fy) => arApplyFilters(rows, { fy }).length);
  assert.equal(byYear.reduce((a, b) => a + b, 0) + rows.filter((r) => r.fy === null).length, rows.length);
});

test('month options of one fiscal year come from that year only, in date order', () => {
  const rows = arPrepRows([row({ md: '03/2569' }), row({ md: '10/2025' }), row({ md: '10/2569' }), row({ md: '11/2568' })]);
  assert.deepEqual(arFilterOptions(arApplyFilters(rows, { fy: '2569' })).md, ['10/2568', '11/2568', '03/2569']);
  assert.deepEqual(arFilterOptions(arApplyFilters(rows, { fy: '' })).md, ['10/2568', '11/2568', '03/2569', '10/2569']);
});
