import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import fx from '../fixtures/tlm-upstream.js';
const { ctx: G } = loadGas();

let svc, sheets, tokens;
const call = (action, token, p) => G.handle_({ action, token, ...(p || {}) }, svc);
const login = (u) => G.authLogin_({ username: u, pin: '123456' }, G.publicCtx_(), svc).token;
beforeEach(() => {
  ({ svc, sheets } = makeFakeSvc({
    props: { PIN_PEPPER: 'pep' },
    fetch: () => ({ status: 200, text: JSON.stringify(fx) }),
  }));
  [['viewer1', 'VIEWER'], ['exec1', 'EXECUTIVE'], ['aud1', 'AUDITOR'], ['claim1', 'CLAIM_STAFF']].forEach(([u, role]) =>
    G.createUser_(svc, { username: u, displayName: u, role, pin: '123456' }));
  tokens = { viewer: login('viewer1'), exec: login('exec1'), aud: login('aud1'), claim: login('claim1') };
});

test('normalize: drops blank/header rows, resolves hn/item, scientific cid, paidState', () => {
  const rows = G.normalizeTlmRows_(fx);
  assert.equal(rows.length, 7);
  assert.equal(rows[3].cid, '1103700000030');
  assert.deepEqual(plain(rows.map(r => r.paidState)), ['PAID', 'PENDING', 'ERROR_C', 'PAID', 'PAID', 'UNKNOWN', 'PAID']);
  assert.equal(rows[0].hn, '000111'); assert.equal(rows[0].item, 'Telemed visit');
  assert.equal(rows[1].hn, '000111');
  assert.equal(rows[5].hn, '000555'); assert.equal(rows[5].group, 'ไม่ระบุ');
  assert.equal(rows[4].fy, 2569); assert.equal(rows[0].fy, 2570);
  assert.equal(rows[2].remark, 'C438'); assert.equal(rows[0].ymd, '2026-10-05'); assert.equal(rows[0].monthKey, '2026-10');
  assert.equal(rows[1].paid, null); assert.equal(rows[5].paid, null);
});
test('stats fy 2570', () => {
  const s = G.tlmStats_(G.tlmFilterFy_(G.normalizeTlmRows_(fx), 2570));
  assert.equal(s.totalRecords, 6); assert.equal(s.totalClaim, 1550); assert.equal(s.totalPaid, 700);
  assert.equal(s.successCount, 3); assert.equal(s.pendingCount, 1); assert.equal(s.pendingAmount, 300);
  assert.equal(s.errorCCount, 1); assert.equal(s.errorCAmount, 400); assert.equal(s.uniquePatientCount, 5);
  assert.equal(s.claimCountRate, 50); assert.ok(Math.abs(s.claimAmountRate - 45.16129) < 1e-4);
  assert.ok(Math.abs(s.errorCRate - 16.66667) < 1e-4); assert.ok(Math.abs(s.averagePaidPerVisit - 116.66667) < 1e-4);
  assert.equal(s.averagePaidPerPatient, 140);
  assert.deepEqual(plain(s.groupCounts), [{ group: 'A', count: 3 }, { group: 'B', count: 2 }, { group: 'ไม่ระบุ', count: 1 }]);
  assert.deepEqual(plain(s.monthly.map(m => [m.monthKey, m.claim, m.paid, m.serviceCount, m.uniquePatientCount])),
    [['2026-10', 800, 500, 2, 1], ['2026-11', 600, 150, 2, 2], ['2026-12', 150, 50, 2, 2]]);
});
test('stats on empty rows: rates 0', () => {
  const s = G.tlmStats_([]);
  assert.equal(s.totalRecords, 0); assert.equal(s.claimCountRate, 0); assert.equal(s.claimAmountRate, 0);
  assert.equal(s.errorCRate, 0); assert.equal(s.averagePaidPerVisit, 0); assert.equal(s.averagePaidPerPatient, 0);
  assert.deepEqual(plain(s.groupCounts), []); assert.deepEqual(plain(s.monthly), []);
});
test('tlmFilterFy_ all keeps undated rows; numeric drops them', () => {
  const rows = G.normalizeTlmRows_({ data: [{ id: 1, cid: '1103700000011', claim: 1, paid: 1 }], statement: [] });
  assert.equal(G.tlmFilterFy_(rows, 'all').length, 1);
  assert.equal(G.tlmFilterFy_(rows, 2570).length, 0);
});
test('tlm.summary public ok; fy all; string fy; bad fy; cachedAt', () => {
  const r = call('tlm.summary', undefined, { fy: 2570 });
  assert.equal(r.ok, true); assert.equal(r.data.fy, 2570); assert.equal(r.data.stats.totalRecords, 6);
  assert.deepEqual(plain(r.data.monthOptions), ['2026-12', '2026-11', '2026-10']);
  assert.equal(r.meta.cachedAt, '2026-12-15T10:00:00+07:00');
  const a = call('tlm.summary', undefined, { fy: 'all' });
  assert.equal(a.data.fy, 'all'); assert.equal(a.data.stats.totalRecords, 7);
  assert.deepEqual(plain(a.data.monthOptions), ['2026-12', '2026-11', '2026-10', '2026-09']);
  assert.equal(call('tlm.summary', undefined, { fy: '2570' }).data.fy, 2570);
  ['abc', 2499, 2701, 2570.5, undefined, null, '25 70', ''].forEach((fy) =>
    assert.equal(call('tlm.summary', undefined, { fy }).error.code, 'INVALID_INPUT', String(fy)));
  assert.equal(JSON.stringify(r).includes('1103700000011'), false);
});
test('tlm.summary upstream failure', () => {
  ({ svc } = makeFakeSvc({ fetch: () => ({ status: 200, text: '<html>x</html>' }) }));
  assert.equal(call('tlm.summary', undefined, { fy: 2570 }).error.code, 'UPSTREAM_FAILED');
});
test('tlm.rows permissions and masking', () => {
  assert.equal(call('tlm.rows', undefined, { fy: 2570 }).error.code, 'AUTH_REQUIRED');
  assert.equal(call('tlm.rows', tokens.viewer, { fy: 2570 }).error.code, 'FORBIDDEN');
  const r = call('tlm.rows', tokens.exec, { fy: 2570 });
  assert.equal(r.ok, true); assert.equal(r.data.total, 6); assert.equal(r.data.pageSize, 100); assert.equal(r.data.page, 1);
  assert.equal(r.data.rows[0].cid, '110******0011');
  assert.equal(r.data.rows[0].name, 'นาย ทดส*** หนึ่***');
  assert.equal(r.data.rows[0].hn, '00**11');
  assert.deepEqual(Object.keys(plain(r.data.rows[0])).sort(),
    ['claim', 'cid', 'hn', 'id', 'item', 'monthKey', 'name', 'paid', 'paidState', 'remark', 'status', 'ymd'].sort());
  assert.equal(r.meta.cachedAt, '2026-12-15T10:00:00+07:00');
  const a = call('tlm.rows', tokens.aud, { fy: 2570 });
  assert.equal(a.data.rows[0].hn, '000111'); assert.equal(a.data.rows[0].cid, '110******0011');
  assert.equal(call('auth.unmask', tokens.claim, { reason: 'ตรวจเคลม' }).ok, true);
  const c = call('tlm.rows', tokens.claim, { fy: 2570 });
  assert.equal(c.data.rows[0].cid, '1103700000011'); assert.equal(c.meta.masked, false);
});
test('tlm.rows search, month filter, paging, audit without query', () => {
  const q = call('tlm.rows', tokens.exec, { fy: 2570, q: '1103700000029' });
  assert.equal(q.data.total, 1); assert.equal(q.data.rows[0].id, '3');
  assert.equal(call('tlm.rows', tokens.exec, { fy: 2570, q: '  สอง ' }).data.total, 1);
  assert.equal(call('tlm.rows', tokens.exec, { fy: 2570, q: '000222' }).data.total, 1);
  assert.equal(call('tlm.rows', tokens.exec, { fy: 2570, month: '2026-11' }).data.total, 2);
  const p2 = call('tlm.rows', tokens.exec, { fy: 2570, page: 2 });
  assert.deepEqual(plain(p2.data.rows), []); assert.equal(p2.data.total, 6);
  ['x', 5, '2026-1'].forEach((m) => assert.equal(call('tlm.rows', tokens.exec, { fy: 2570, month: m }).error.code, 'INVALID_INPUT'));
  [0, -1, 1.5, 'a'].forEach((pg) => assert.equal(call('tlm.rows', tokens.exec, { fy: 2570, page: pg }).error.code, 'INVALID_INPUT'));
  assert.equal(call('tlm.rows', tokens.exec, { fy: 2570, q: 'x'.repeat(101) }).error.code, 'INVALID_INPUT');
  assert.equal(call('tlm.rows', tokens.exec, { fy: 2570, q: 5 }).error.code, 'INVALID_INPUT');
  assert.equal(call('tlm.rows', tokens.exec, { q: 'a' }).error.code, 'INVALID_INPUT');
  call('tlm.rows', tokens.exec, { fy: 2570, q: '1103700000029' });
  const row = sheets.core.AUDIT.filter((x) => x.action === 'view.individual').pop();
  assert.equal(row.module, 'tlm'); assert.equal(row.target, '-');
  assert.deepEqual(JSON.parse(row.detail), { fy: 2570, month: 'all', page: 1, hasQuery: true, unmasked: false });
  assert.ok(!JSON.stringify(sheets.core.AUDIT).includes('1103700000029'));
  assert.ok(!JSON.stringify(sheets.core.AUDIT).includes('ทดสอบ'));
});
test('masked response contains no raw identifiers; html passes through as data', () => {
  const r = call('tlm.rows', tokens.exec, { fy: 'all' });
  assert.equal(r.data.total, 7);
  const json = JSON.stringify(r);
  ['1103700000011', '1103700000029', '1103700000030', '1103700000048', '1103700000056', '1103700000064', 'ทดสอบ หนึ่ง', 'ทดสอบ สอง']
    .forEach((s) => assert.ok(!json.includes(s), s));
  assert.ok(!/\d{13}/.test(json));
  assert.equal(r.data.rows[6].remark, '<img src=x onerror=alert(1)>');
});
test('home card', () => {
  const c = plain(G.tlmHomeCard_(svc, 2570));
  assert.equal(c.state, 'ok'); assert.equal(c.badge.label, 'ได้ชดเชย'); assert.equal(c.badge.unit, '%');
  assert.ok(Math.abs(c.badge.value - 45.16129) < 1e-4);
  assert.deepEqual(c.metrics, [{ label: 'ติด C', value: 1, unit: 'รายการ' }, { label: 'รอรับชดเชย', value: 300, unit: 'บาท' }]);
  assert.deepEqual(plain(G.tlmHomeCard_(svc, 2566)), { state: 'nodata' });
});

const total = (token, q) => {
  const r = call('tlm.rows', token, { fy: 2570, q });
  assert.equal(r.ok, true, q);
  return r.data.total;
};
const ids = (token, q) => plain(call('tlm.rows', token, { fy: 2570, q }).data.rows).map((x) => x.id);

test('I1 masked CID search needs all 13 digits; prefixes never match', () => {
  ['110', '1103', '110370000002'].forEach((q) => assert.equal(total(tokens.exec, q), 0, q));
  assert.deepEqual(ids(tokens.exec, '1103700000029'), ['3']);
  assert.deepEqual(ids(tokens.exec, '1-1037-00000-02-9'), ['3']);
  assert.deepEqual(ids(tokens.exec, ' 1 1037 00000 02 9 '), ['3']);
  assert.equal(total(tokens.exec, '11037000000299'), 0);
});
test('I1 masked HN search: exact only without view.hn, substring with it', () => {
  assert.equal(total(tokens.exec, '0002'), 0);
  assert.equal(total(tokens.exec, '00022'), 0);
  assert.deepEqual(ids(tokens.exec, ' 000222 '), ['3']);
  assert.deepEqual(ids(tokens.aud, '0002'), ['3']);
  assert.deepEqual(ids(tokens.aud, '000222'), ['3']);
});
test('I1 masked name search: whole words or the whole name only', () => {
  ['สอ', 'ทดส', 'อง', 'นาง ทด', 'ทดสอบ สอง', 'b>x'].forEach((q) => assert.equal(total(tokens.exec, q), 0, q));
  assert.deepEqual(ids(tokens.exec, 'สอง'), ['3']);
  assert.deepEqual(ids(tokens.exec, '  นาง   ทดสอบ สอง '), ['3']);
  assert.equal(total(tokens.exec, 'ทดสอบ'), 6);
  assert.deepEqual(ids(tokens.exec, '<B>X</B>'), ['7']);
});
test('I1 unmasked search keeps substring matching on CID, HN and name', () => {
  assert.equal(call('auth.unmask', tokens.claim, { reason: 'ตรวจเคลม' }).ok, true);
  assert.deepEqual(ids(tokens.claim, '110370000002'), ['3']);
  assert.deepEqual(ids(tokens.claim, '0002'), ['3']);
  assert.deepEqual(ids(tokens.claim, 'อง'), ['3']);
  assert.equal(total(tokens.claim, 'สอ'), 6);
  const row = sheets.core.AUDIT.filter((x) => x.action === 'view.individual').pop();
  assert.equal(JSON.parse(row.detail).unmasked, true);
  assert.ok(!row.detail.includes('110370000002'));
});
test('I1 masked CLAIM_STAFF without a grant gets the masked rules', () => {
  assert.equal(total(tokens.claim, '110370000002'), 0);
  assert.deepEqual(ids(tokens.claim, '0002'), ['3']);
});
test('I5 tlm.summary reports undatedCount (valid rows of every FY with no parseable date)', () => {
  assert.equal(call('tlm.summary', undefined, { fy: 2570 }).data.undatedCount, 0);
  const withUndated = { ...fx, data: [...fx.data,
    { id: 8, cid: '1103700000072', name: 'นาย ทดสอบ แปด', date: 'ไม่ระบุวัน', claim: 10, paid: 10, groupL: 'A' },
    { id: 9, cid: '1103700000080', name: 'นาย ทดสอบ เก้า', date: '', claim: 20, paid: '#N/A', groupL: 'B' }] };
  ({ svc } = makeFakeSvc({ fetch: () => ({ status: 200, text: JSON.stringify(withUndated) }) }));
  const fy70 = call('tlm.summary', undefined, { fy: 2570 }).data;
  assert.equal(fy70.undatedCount, 2); assert.equal(fy70.stats.totalRecords, 6);
  const fy69 = call('tlm.summary', undefined, { fy: 2569 }).data;
  assert.equal(fy69.undatedCount, 2); assert.equal(fy69.stats.totalRecords, 1);
  const all = call('tlm.summary', undefined, { fy: 'all' }).data;
  assert.equal(all.undatedCount, 2); assert.equal(all.stats.totalRecords, 9);
  // Guide 03 acceptance identity: the FY totals plus the undated count equal the all-FY total.
  assert.equal(fy70.stats.totalRecords + fy69.stats.totalRecords + all.undatedCount, all.stats.totalRecords);
});
