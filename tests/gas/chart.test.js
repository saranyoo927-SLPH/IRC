import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { stats, patients, secrets } from '../fixtures/chart.js';
const { ctx: G } = loadGas();

const reply = (o) => ({ status: 200, text: JSON.stringify(o) });
let svc, sheets, fx, postCalls;
const call = (action, token, p) => G.handle_({ action, token, ...(p || {}) }, svc);
const login = (u) => G.authLogin_({ username: u, pin: '123456' }, G.publicCtx_(), svc).token;
const build = (over = {}) => {
  fx = { stats, patients, ...over };
  ({ svc, sheets, postCalls } = makeFakeSvc({
    props: { PIN_PEPPER: 'pep', CHART_SVC_USER: 'svc.chart', CHART_SVC_PIN: '987654321' },
    fetch: (url, opt) => {
      if (!opt) return reply(fx.stats);
      return opt.body.action === 'login' ? reply({ status: 'ok', token: 'tk' }) : reply({ status: 'ok', rawData: fx.patients });
    },
  }));
  [['viewer1', 'VIEWER'], ['exec1', 'EXECUTIVE'], ['aud1', 'AUDITOR'], ['claim1', 'CLAIM_STAFF']].forEach(([u, role]) =>
    G.createUser_(svc, { username: u, displayName: u, role, pin: '123456' }));
  return { viewer: login('viewer1'), exec: login('exec1'), aud: login('aud1'), claim: login('claim1') };
};
let tokens;
beforeEach(() => { tokens = build(); });

test('chart.patients/overdue permissions', () => {
  for (const a of ['chart.patients', 'chart.overdue']) {
    assert.equal(call(a, undefined, { fy: 2570 }).error.code, 'AUTH_REQUIRED');
    assert.equal(call(a, tokens.viewer, { fy: 2570 }).error.code, 'FORBIDDEN');
  }
  assert.equal(call('chart.summary', undefined, { fy: 2570 }).ok, true);
});

test('chart.patients: row shape, masking per role, AN full, extra fields dropped', () => {
  const e = call('chart.patients', tokens.exec, { fy: 2570 });
  assert.equal(e.ok, true);
  assert.equal(e.data.total, 4); assert.equal(e.data.pageSize, 100); assert.equal(e.data.page, 1);
  const r = e.data.rows[0];
  assert.deepEqual(Object.keys(plain(r)).sort(), ['admitDate', 'an', 'cid', 'dcDate', 'dueDate', 'hn', 'lateDays', 'name', 'state', 'statusText']);
  assert.equal(r.an, 'AN6600001'); assert.equal(r.hn, '990001'); assert.equal(r.cid, '910******0011');
  assert.equal(r.admitDate, '01/10/2569'); assert.equal(r.dcDate, '05/10/2569'); assert.equal(r.dueDate, '04/11/2569');
  assert.notEqual(r.name, 'นาย ทดสอบ หนึ่ง'); assert.ok(r.name.includes('***'));
  assert.deepEqual(plain(e.data.rows.map((x) => [x.state, x.statusText])),
    [['sent', 'ชาร์ทส่งแล้ว'], ['overdue', 'ค้างส่ง'], ['waiting', 'ตรวจสอบเอกสาร'], ['overdue', 'ค้างส่ง']]);
  assert.equal(e.meta.cachedAt, '2026-12-15T10:00:00+07:00');
  const a = call('chart.patients', tokens.aud, { fy: 2570 }).data.rows[0];
  assert.equal(a.hn, '990001'); assert.equal(a.cid, '910******0011'); assert.ok(a.name.includes('***'));
  assert.equal(call('auth.unmask', tokens.aud, { reason: 'ตรวจสอบ' }).ok, true);
  const u = call('chart.patients', tokens.aud, { fy: 2570 });
  assert.equal(u.data.rows[0].hn, '990001'); assert.equal(u.data.rows[0].cid, '9100000000011');
  assert.equal(u.data.rows[0].name, 'นาย ทดสอบ หนึ่ง'); assert.equal(u.meta.masked, false);
});

test('chart.patients: waiting default text and overdue beats sent text', () => {
  const t = build({ patients: [{ ...patients[2], status: '' }, { ...patients[0], isSent: false, status: ' ' }] });
  const rows = plain(call('chart.patients', t.exec, { fy: 2570 }).data.rows);
  assert.deepEqual(rows.map((x) => x.statusText), ['รอส่ง', 'รอส่ง']);
});

test('chart.patients: search HN/AN only, by substring for every role', () => {
  const n = (t, q) => { const r = call('chart.patients', t, { fy: 2570, q }); assert.equal(r.ok, true, q); return r.data.total; };
  assert.equal(n(tokens.exec, '9900'), 4);
  assert.equal(n(tokens.exec, '99000'), 4);
  assert.equal(n(tokens.exec, '990002'), 1);
  assert.equal(n(tokens.exec, ' 990002 '), 1);
  assert.equal(n(tokens.exec, 'AN66000'), 4);
  assert.equal(n(tokens.exec, 'an6600003'), 1);
  assert.equal(n(tokens.exec, 'ทดสอบ'), 0);
  assert.equal(n(tokens.exec, '9100000000029'), 0);
  assert.equal(n(tokens.aud, '9900'), 4);
  assert.equal(n(tokens.aud, '990003'), 1);
  assert.equal(n(tokens.aud, 'ทดสอบ'), 0);
  call('auth.unmask', tokens.claim, { reason: 'ตรวจเคลม' });
  assert.equal(n(tokens.claim, '9900'), 4);
});

test('chart.patients: filters, paging, validation', () => {
  const t = (p) => call('chart.patients', tokens.exec, { fy: 2570, ...p });
  assert.equal(t({ month: 'ต.ค.69' }).data.total, 2);
  assert.equal(t({ status: 'overdue' }).data.total, 2);
  assert.equal(t({ status: 'sent' }).data.total, 1);
  assert.equal(t({ status: 'waiting' }).data.total, 1);
  assert.equal(call('chart.patients', tokens.exec, { fy: 'all' }).data.total, 5);
  assert.equal(call('chart.patients', tokens.exec, { fy: 2569 }).data.total, 1);
  assert.deepEqual(plain(t({ page: 2 }).data.rows), []);
  assert.equal(t({ page: 2 }).data.total, 4);
  [{ status: 'x' }, { page: 0 }, { page: 1.5 }, { page: 'a' }, { month: 5 }, { month: '' }, { q: 'x'.repeat(41) }, { q: 5 }].forEach((p) =>
    assert.equal(t(p).error.code, 'INVALID_INPUT', JSON.stringify(p)));
  assert.equal(call('chart.patients', tokens.exec, {}).error.code, 'INVALID_INPUT');
});

test('chart.overdue: overdue only, sorted by lateDays desc, masked, month filter', () => {
  const r = call('chart.overdue', tokens.exec, { fy: 2570 });
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.data.rows.map((x) => x.lateDays)), [50, 30]);
  assert.deepEqual(Object.keys(plain(r.data.rows[0])).sort(), ['admitDate', 'an', 'cid', 'dcDate', 'dueDate', 'hn', 'lateDays', 'name']);
  assert.equal(r.data.rows[0].an, 'AN6600004'); assert.equal(r.data.rows[0].hn, '990004'); assert.equal(r.data.rows[0].cid, '910******0045');
  assert.equal(r.data.rows[0].admitDate, '01/10/2569');
  assert.ok(r.data.rows[0].name.includes('***'));
  assert.equal(call('chart.overdue', tokens.exec, { fy: 2570, month: 'ต.ค.69' }).data.rows.length, 1);
  assert.equal(call('chart.overdue', tokens.aud, { fy: 2570 }).data.rows[0].hn, '990004');
  assert.equal(call('chart.overdue', tokens.exec, { fy: 2570, month: 7 }).error.code, 'INVALID_INPUT');
});

test('AUDIT holds the agreed detail and no name, CID, HN or AN', () => {
  call('chart.patients', tokens.exec, { fy: 2570, q: '990002', status: 'overdue', month: 'ต.ค.69' });
  call('chart.overdue', tokens.aud, { fy: 2570 });
  const rows = sheets.core.AUDIT.filter((x) => x.action === 'view.individual');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].module, 'chart');
  assert.deepEqual(JSON.parse(rows[0].detail), { fy: 2570, month: 'ต.ค.69', status: 'overdue', page: 1, hasQuery: true, unmasked: false });
  assert.deepEqual(JSON.parse(rows[1].detail), { fy: 2570, month: 'all', report: 'line' });
  const dump = JSON.stringify(sheets.core.AUDIT);
  secrets.forEach((s) => assert.ok(!dump.includes(s), 'audit leaks a fixture value'));
});

test('masked responses and upstream failure carry no raw identifiers', () => {
  const json = JSON.stringify([call('chart.patients', tokens.exec, { fy: 'all' }), call('chart.overdue', tokens.exec, { fy: 'all' })]);
  ['9100000000011', '9100000000029', 'ทดสอบ หนึ่ง', 'ทดสอบ สอง'].forEach((s) => assert.ok(!json.includes(s), s));
  ['990001', '990002', 'AN6600001'].forEach((s) => assert.ok(json.includes(s), 'HN/AN are shown in full: ' + s));
  assert.ok(!/\d{13}/.test(json));
  const t = build({ patients: undefined });
  const e = call('chart.patients', t.exec, { fy: 2570 });
  assert.equal(e.error.code, 'UPSTREAM_FAILED');
  secrets.forEach((s) => assert.ok(!JSON.stringify(e).includes(s)));
});

test('patients raw cache: one POST within TTL, 13 fields, best-effort put', () => {
  call('chart.patients', tokens.exec, { fy: 2570 });
  call('chart.overdue', tokens.exec, { fy: 2570 });
  assert.equal(postCalls.filter((c) => c.body.action === 'patients').length, 1);
  const raw = plain(G.chartPatientsRaw_(svc));
  assert.equal(raw.rows.length, 5);
  assert.deepEqual(Object.keys(raw.rows[0]).sort(), ['admitDate', 'an', 'cid', 'dcDate', 'dueDate', 'fy', 'hn', 'isOverdue', 'isSent', 'lateDays', 'month', 'name', 'status']);

  const t = build();
  const orig = svc.cache.putAll;
  svc.cache.putAll = () => { throw new Error('quota'); };
  assert.equal(call('chart.patients', t.exec, { fy: 2570 }).ok, true);
  svc.cache.putAll = orig;
});

test('chart.summary: months of the FY, overall matches, monthly stats numeric', () => {
  const r = call('chart.summary', undefined, { fy: 2570 });
  assert.equal(r.ok, true);
  assert.deepEqual(plain(r.data.months), ['ต.ค.69', 'พ.ย.69']);
  assert.deepEqual(plain(r.data.overall), { patients: 4, due: 3, notDue: 1, insSent: 2, dueNotSent: 2, onTime: 1, late: 1, lateDaysDist: { 10: 1 } });
  assert.equal(r.data.monthly['พ.ย.69'].late, 1);
  assert.equal(r.data.monthly['ก.ย.68'], undefined);
  assert.equal(r.meta.cachedAt, '2026-12-15T10:00:00+07:00');
  assert.equal(call('chart.summary', undefined, { fy: 2569 }).data.overall.patients, 1);
  assert.equal(call('chart.summary', undefined, { fy: 2566 }).data.overall, null);
  assert.equal(call('chart.summary', undefined, { fy: 'all' }).data.months.length, 3);
  assert.equal(call('chart.summary', undefined, { fy: 'abc' }).error.code, 'INVALID_INPUT');
});

test('chart.summary: upstream error body / HTML -> UPSTREAM_FAILED', () => {
  build({ stats: { status: 'error', message: 'boom' } });
  assert.equal(call('chart.summary', undefined, { fy: 2570 }).error.code, 'UPSTREAM_FAILED');
  ({ svc } = makeFakeSvc({ fetch: () => ({ status: 200, text: '<html>x</html>' }) }));
  assert.equal(call('chart.summary', undefined, { fy: 2570 }).error.code, 'UPSTREAM_FAILED');
});

test('chartHomeCard_: ok, nodata, error isolation in home.summary', () => {
  const c = plain(G.chartHomeCard_(svc, 2570));
  assert.equal(c.state, 'ok'); assert.deepEqual(c.badge, { label: 'ส่งทันเวลา', value: 50, unit: '%' });
  assert.deepEqual(c.metrics, [{ label: 'ค้างส่ง', value: 2, unit: 'ราย' }, { label: 'ส่งช้า', value: 1, unit: 'ราย' }]);
  assert.equal(plain(G.chartHomeCard_(svc, 2569)).badge.value, 100);
  assert.deepEqual(plain(G.chartHomeCard_(svc, 2566)), { state: 'nodata' });
  assert.deepEqual(plain(G.chartHomeCard_(svc, 2568)), { state: 'nodata' });
  const noSent = build({ stats: { ...stats, overallByFY: { 2570: { patients: 3, dueNotSent: 3, onTime: 0, late: 0 } } } });
  assert.equal(plain(G.chartHomeCard_(svc, 2570)).badge, null);

  const home = call('home.summary', undefined, { fy: 2570 });
  assert.equal(home.data.cards.CHART.state, 'ok');
  build({ stats: { status: 'error' } });
  const bad = call('home.summary', undefined, { fy: 2570 });
  assert.equal(bad.ok, true); assert.equal(bad.data.cards.CHART.state, 'error');
});

test('unknown month: empty result, AUDIT records "unknown", never the caller text', () => {
  for (const m of ['990002', 'นาย ทดสอบ หนึ่ง', 'AN6600001']) {
    const p = call('chart.patients', tokens.aud, { fy: 2570, month: m });
    assert.equal(p.ok, true); assert.equal(p.data.total, 0); assert.deepEqual(plain(p.data.rows), []);
    const o = call('chart.overdue', tokens.aud, { fy: 2570, month: m });
    assert.equal(o.ok, true); assert.deepEqual(plain(o.data.rows), []);
  }
  const dump = JSON.stringify(sheets.core.AUDIT);
  ['990002', 'ทดสอบ', 'AN6600001'].forEach((s) => assert.ok(!dump.includes(s), s));
  const last = sheets.core.AUDIT.filter((x) => x.action === 'view.individual').pop();
  assert.equal(JSON.parse(last.detail).month, 'unknown');
  call('chart.patients', tokens.aud, { fy: 2570, month: 'ต.ค.69' });
  assert.equal(JSON.parse(sheets.core.AUDIT.filter((x) => x.action === 'view.individual').pop().detail).month, 'ต.ค.69');
});

test('upstream error body is not cached: recovers on the next call', () => {
  let bad = true;
  ({ svc } = makeFakeSvc({ fetch: () => reply(bad ? { status: 'error' } : stats) }));
  assert.equal(call('chart.summary', undefined, { fy: 2570 }).error.code, 'UPSTREAM_FAILED');
  assert.equal(call('home.summary', undefined, { fy: 2570 }).data.cards.CHART.state, 'error');
  bad = false;
  assert.equal(call('chart.summary', undefined, { fy: 2570 }).ok, true);
});

test('chart.overdue always masks name and CID, even during an active unmask (LINE report)', () => {
  assert.equal(call('auth.unmask', tokens.aud, { reason: 'ตรวจสอบ' }).ok, true);
  const r = call('chart.overdue', tokens.aud, { fy: 'all' });
  assert.equal(r.ok, true);
  assert.ok(r.data.rows.length > 0);
  const json = JSON.stringify(r);
  assert.ok(!/\d{13}/.test(json), 'a 13-digit CID reached the LINE report');
  ['9100000000011', '9100000000029', 'ทดสอบ หนึ่ง', 'ทดสอบ สอง'].forEach((s) => assert.ok(!json.includes(s), s));
  assert.ok(r.data.rows.every((x) => x.name.includes('***') && x.cid.includes('*')));
  assert.equal(r.data.rows[0].hn, '990004');
  const ex = build();
  assert.equal(call('auth.unmask', ex.claim, { reason: 'ตรวจเคลม' }).ok, true);
  const hn = call('chart.overdue', ex.claim, { fy: 'all' }).data.rows.map((x) => x.hn);
  assert.ok(hn.every((h) => /^99000\d$/.test(h)), 'HN is shown in full');
});

test('legacy login reply with an error field maps to a fixed message, never upstream text', () => {
  build();
  const b = makeFakeSvc({
    props: { PIN_PEPPER: 'pep', CHART_SVC_USER: 'svc.chart', CHART_SVC_PIN: '987654321' },
    fetch: (url, opt) => (!opt ? reply(fx.stats) : reply({ error: 'forbidden SECRETTEXT' })),
  });
  svc = b.svc; sheets = b.sheets; postCalls = b.postCalls;
  G.createUser_(svc, { username: 'exec2', displayName: 'exec2', role: 'EXECUTIVE', pin: '123456' });
  const tok = login('exec2');
  const e = call('chart.patients', tok, { fy: 2570 });
  assert.equal(e.error.code, 'UPSTREAM_FAILED');
  assert.ok(e.error.message.includes('ระบบต้นทางปฏิเสธการเข้าถึง'));
  assert.ok(!JSON.stringify(e).includes('SECRETTEXT'));
});
