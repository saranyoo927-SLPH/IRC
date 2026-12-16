import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call, seedDmis } from '../helpers/dmis.js';
import { PEOPLE, REPS } from '../fixtures/dmis/reps.js';

const { ctx: G } = loadGas();

const fake = () => makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
const keysOf = (f, fund) => [...new Set((f.sheets.dmis['ITEMS_' + fund] || []).map((r) => r.case_key))];
function recompute(f, fund, source = 'import', keys = keysOf(f, fund)) {
  return plain(f.svc.lock.withLock(() => G.dmisRecomputeCases_(f.svc, fund, keys, source, 'tester')));
}
// A, B, C (DMTB) and D (DNAP) seeded and recomputed: the reference state of most tests.
function setup() {
  const f = fake();
  seedDmis(f, G, ['A', 'B', 'C', 'D']);
  recompute(f, 'DMTB');
  recompute(f, 'DNAP');
  return f;
}
const caseOf = (f, person, item) => f.sheets.dmis.CASES.find((c) => c.pid === PEOPLE[person].pid && c.item === item);
const tid = (rep, i) => REPS[rep].items[i].trans_id;
const repNo = (k) => REPS[k].rep.rep_no;
const auditRows = (f, action) => f.sheets.core.AUDIT.filter((a) => a.action === action);

test('recompute over A+B+C (DMTB) and D (DNAP)', () => {
  const f = fake();
  seedDmis(f, G, ['A', 'B', 'C', 'D']);
  const mark = f.appendLog.length;
  assert.deepEqual(recompute(f, 'DMTB'), { total: 4, opened: 1, paid: 2, changed: 4, removed: 0 });
  const writes = f.appendLog.slice(mark);
  assert.equal(writes.filter((w) => w.sheet === 'CASES').length, 1);
  assert.equal(writes.filter((w) => w.sheet === 'CASE_LOG').length, 1);
  assert.ok(writes.every((w) => w.held && w.depth >= 2));
  assert.deepEqual(recompute(f, 'DNAP'), { total: 1, opened: 1, paid: 0, changed: 1, removed: 0 });

  const cases = f.sheets.dmis.CASES;
  assert.equal(cases.filter((c) => c.fund === 'DMTB').length, 4);
  const p2 = caseOf(f, 'P2', 'ค่ายา');
  assert.equal(p2.state, 'PAID'); assert.equal(p2.derived_state, 'PAID'); assert.equal(p2.resubmit_count, '1');
  assert.equal(p2.recovered_amount, '300'); assert.equal(p2.paid_rep, 'DMTB69103100902'); assert.equal(p2.paid_rep_date, '2026-10-31');
  assert.equal(p2.first_rep, repNo('A')); assert.equal(p2.last_rep, repNo('B')); assert.equal(p2.last_code, 'TB305');
  assert.equal(p2.deny_rep_dates, '2026-08-31,2026-09-15');
  assert.equal(p2.trans_ids, [tid('A', 2), tid('B', 0), tid('C', 0)].join(','));
  assert.equal(p2.claim_amount, '300'); assert.equal(p2.failed_n, '0'); assert.equal(p2.case_key, 'DMTB|9000000000029|2026-08-05|ค่ายา');
  const p3 = caseOf(f, 'P3', 'ค่าบริการ');
  assert.equal(p3.state, 'PAID'); assert.equal(p3.resubmit_count, '0'); assert.equal(p3.recovered_amount, '200');
  assert.equal(p3.paid_rep, 'DMTB69091500901');
  const p4 = caseOf(f, 'P4', 'ค่ายา');
  assert.equal(p4.state, 'NO_ACTION'); assert.equal(p4.last_code, 'KT099'); assert.equal(p4.failed_n, '0');
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');
  assert.equal(p1.state, 'TODO'); assert.equal(p1.last_code, 'TB332'); assert.equal(p1.failed_n, '0');
  assert.equal(p1.deadline_date, '2027-09-27'); assert.equal(p1.claim_amount, '100'); assert.equal(p1.first_rep_date, '2026-10-31');
  assert.equal(p1.updated_at, '2026-12-15T10:00:00+07:00');
  assert.equal(caseOf(f, 'P1', 'ตรวจเสมหะ AFB'), undefined);
  assert.equal(caseOf(f, 'P4', 'ตรวจเสมหะ AFB'), undefined);
  assert.ok(cases.filter((c) => c.fund === 'DMTB' && c !== p1).every((c) => c.deadline_date !== ''));

  const dnap = cases.filter((c) => c.fund === 'DNAP');
  assert.equal(dnap.length, 1);
  assert.equal(dnap[0].state, 'TODO'); assert.equal(dnap[0].last_code, 'NA040'); assert.equal(dnap[0].claim_amount, '1000');
  assert.equal(dnap[0].deadline_date, '');

  assert.ok(cases.every((c) => /^[0-9a-f]{16}$/.test(c.case_id)));
  assert.equal(new Set(cases.map((c) => c.case_id)).size, 5);
  const log = f.sheets.dmis.CASE_LOG;
  assert.equal(log.length, 5);
  assert.ok(log.every((l) => l.source === 'import' && l.username === 'tester' && l.from_state === '' && l.note === ''));
  cases.forEach((c) => assert.ok(log.some((l) => l.case_id === c.case_id && l.case_key === c.case_key && l.to_state === c.state)));
});

test('recompute is idempotent: no rewrite, no log, same case_id', () => {
  const f = setup();
  const before = plain(f.sheets.dmis.CASES);
  const mark = f.appendLog.length;
  assert.deepEqual(recompute(f, 'DMTB'), { total: 4, opened: 1, paid: 2, changed: 0, removed: 0 });
  assert.equal(f.appendLog.length, mark);
  assert.deepEqual(plain(f.sheets.dmis.CASES), before);
  assert.equal(f.sheets.dmis.CASE_LOG.length, 5);
  assert.deepEqual(recompute(f, 'DMTB', 'import', []), { total: 0, opened: 0, paid: 0, changed: 0, removed: 0 });
});

test('import order does not matter', () => {
  const ref = setup();
  const f = fake();
  seedDmis(f, G, ['C']);
  recompute(f, 'DMTB');
  assert.equal(caseOf(f, 'P2', 'ค่ายา'), undefined);
  seedDmis(f, G, ['A']);
  recompute(f, 'DMTB');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').state, 'PAID');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').resubmit_count, '0');
  const p2id = caseOf(f, 'P2', 'ค่ายา').case_id;
  seedDmis(f, G, ['B']);
  recompute(f, 'DMTB');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').resubmit_count, '1');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').case_id, p2id);
  const norm = (rows) => rows.filter((c) => c.fund === 'DMTB')
    .map(({ case_id, updated_at, ...rest }) => rest)
    .sort((a, b) => (a.case_key < b.case_key ? -1 : 1));
  assert.deepEqual(norm(plain(f.sheets.dmis.CASES)), norm(plain(ref.sheets.dmis.CASES)));
});

test('removing a REP: case dropped with a log row, paid case reopens', () => {
  const f = setup();
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');
  const keys = REPS.C.items.map((it) => G.dmisCaseKey_('DMTB', it.pid, it.service_date, it.item));
  const db = f.sheets.dmis;
  db.REPS = db.REPS.filter((r) => r.rep_no !== repNo('C'));
  db.ITEMS_DMTB = db.ITEMS_DMTB.filter((r) => r.rep_no !== repNo('C'));
  // Only C's keys are recomputed: P2 ค่ายา reopens, P1 ค่าบริการ loses its case, P4 ตรวจเสมหะ never had one.
  assert.deepEqual(recompute(f, 'DMTB', 'delete', keys), { total: 1, opened: 1, paid: 0, changed: 1, removed: 1 });
  assert.equal(db.CASES.find((c) => c.case_id === p1.case_id), undefined);
  const p2 = caseOf(f, 'P2', 'ค่ายา');
  assert.equal(p2.state, 'TODO'); assert.equal(p2.failed_n, '1'); assert.equal(p2.paid_rep, '');
  const newLog = db.CASE_LOG.slice(5);
  assert.deepEqual(newLog.map((l) => [l.case_id, l.from_state, l.to_state, l.source]).sort(),
    [[p1.case_id, 'TODO', '', 'delete'], [p2.case_id, 'PAID', 'TODO', 'delete']].sort());
});

test('a REP that is not active is ignored by recompute', () => {
  const f = fake();
  seedDmis(f, G, ['A', 'B', 'C']);
  f.sheets.dmis.REPS.find((r) => r.rep_no === repNo('C')).state = 'importing';
  recompute(f, 'DMTB');
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ'), undefined);
  assert.equal(caseOf(f, 'P2', 'ค่ายา').state, 'TODO');
});

test('new cases take the fund default assignee; existing cases keep theirs', () => {
  const f = fake();
  seedDmis(f, G, ['A', 'B']);
  f.sheets.dmis.FUNDS.find((x) => x.code === 'DMTB').assignee = 'claim1';
  recompute(f, 'DMTB');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').assignee, 'claim1');
  caseOf(f, 'P2', 'ค่ายา').assignee = 'audit1';
  f.sheets.dmis.FUNDS.find((x) => x.code === 'DMTB').assignee = 'admin1';
  seedDmis(f, G, ['C']);
  recompute(f, 'DMTB');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').assignee, 'audit1');
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').assignee, 'admin1');
});

test('manual RESUBMITTED: older REP keeps it, newer REP reverts to TODO', () => {
  const f = fake();
  seedDmis(f, G, ['A', 'B', 'C']);
  recompute(f, 'DMTB');
  const aud = loginAs(f, G, 'AUDITOR');
  const tb = caseOf(f, 'P1', 'ค่าบริการ');
  const u = call(f, G, aud, 'dmis.cases.update', { id: tb.case_id, state: 'RESUBMITTED' });
  assert.equal(u.ok, true); assert.equal(u.data.state, 'RESUBMITTED');
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').manual_state_at, '2026-12-15T10:00:00+07:00');
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').manual_by, 'audit1');

  seedDmis(f, G, ['F']);
  recompute(f, 'DMTB');
  let c = caseOf(f, 'P1', 'ค่าบริการ');
  assert.equal(c.state, 'RESUBMITTED'); assert.equal(c.resubmit_count, '1'); assert.equal(c.failed_n, '0');

  seedDmis(f, G, ['E']);
  recompute(f, 'DMTB');
  c = caseOf(f, 'P1', 'ค่าบริการ');
  assert.equal(c.state, 'TODO'); assert.equal(c.failed_n, '2'); assert.equal(c.resubmit_count, '2');
  assert.equal(c.case_id, tb.case_id);
  const log = f.sheets.dmis.CASE_LOG.filter((l) => l.case_id === tb.case_id);
  assert.deepEqual(log.map((l) => [l.from_state, l.to_state, l.source, l.username]),
    [['', 'TODO', 'import', 'tester'], ['TODO', 'RESUBMITTED', 'manual', 'audit1'], ['RESUBMITTED', 'TODO', 'import', 'tester']]);
});

test('list: masking, DNAP gate, no case_key anywhere', () => {
  const f = setup();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');

  const r = call(f, G, exec, 'dmis.cases.list', {});
  assert.equal(r.ok, true); assert.equal(r.meta.masked, true);
  assert.equal(r.data.total, 4); assert.equal(r.data.page, 1); assert.equal(r.data.pageSize, 100);
  assert.ok(r.data.rows.every((x) => x.fund !== 'DNAP'));
  const s = JSON.stringify(r);
  ['9000000000029', 'ทดสอบ สอง', '|' + '2026-08-05', 'case_key', 'ANTIHIV-99999'].forEach((bad) => assert.equal(s.includes(bad), false));
  f.sheets.dmis.CASES.forEach((c) => assert.equal(s.includes(c.case_key), false));
  // Least remaining time first: every DMTB case has a 360-day deadline, so the earliest service date leads.
  assert.deepEqual(r.data.rows.map((x) => x.claim_amount), [300, 200, 160, 100]);
  assert.deepEqual(r.data.rows[3], {
    id: p1.case_id, fund: 'DMTB', code: 'TB332', pid: '900******0011', name: 'นาย ทดส*** หนึ่***', service_date: '2026-10-02',
    item: 'ค่าบริการ', claim_amount: 100, state: 'TODO', failed_n: 0, resubmit_count: 0, assignee: '', note: '', recovered_amount: 0,
    first_rep_date: '2026-10-31', age_days: 45, deadline_date: '2027-09-27', remaining_days: 286,
  });
  assert.equal(r.data.rows[0].recovered_amount, 300);
  assert.equal(r.data.rows[0].resubmit_count, 1);
  const a = auditRows(f, 'view.individual').at(-1);
  assert.equal(a.module, 'dmis.cases'); assert.equal(a.target, 'OVERVIEW');
  assert.deepEqual(JSON.parse(a.detail), { page: 1, hasQuery: false });

  assert.equal(call(f, G, exec, 'dmis.cases.list', { fund: 'DNAP' }).error.code, 'FORBIDDEN');
  const d = call(f, G, claim, 'dmis.cases.list', { fund: 'DNAP' });
  assert.equal(d.data.total, 1); assert.equal(d.data.rows[0].pid, 'ANTIHIV-*****-****-****011');
  assert.equal(d.data.rows[0].remaining_days, null);
  assert.equal(JSON.stringify(d).includes('ANTIHIV-99999'), false);
  // No deadline sorts last even with the largest claim.
  assert.deepEqual(call(f, G, claim, 'dmis.cases.list', {}).data.rows.map((x) => x.claim_amount), [300, 200, 160, 100, 1000]);

  assert.equal(call(f, G, claim, 'auth.unmask', { reason: 'ตรวจงานติดตาม' }).ok, true);
  const u = call(f, G, claim, 'dmis.cases.list', { fund: 'DNAP' });
  assert.equal(u.meta.masked, false); assert.equal(u.data.rows[0].pid, PEOPLE.N1.pid);
  assert.equal(call(f, G, claim, 'dmis.cases.list', { fund: 'DMTB', q: '9000000000' }).data.total, 4);

  const q = (p) => call(f, G, exec, 'dmis.cases.list', p).data;
  assert.equal(q({ q: '9000000000029' }).total, 1);
  assert.equal(q({ q: '9000000000029' }).rows[0].claim_amount, 300);
  assert.equal(q({ q: ' 900-0000000-02-9 ' }).total, 1);
  assert.equal(q({ q: '9000000000' }).total, 0);
  assert.equal(q({ q: tid('B', 0) }).total, 1);
  assert.equal(q({ q: tid('B', 0) }).rows[0].claim_amount, 300);
  assert.deepEqual(JSON.parse(auditRows(f, 'view.individual').at(-1).detail), { page: 1, hasQuery: true });

  const dm = q({ fund: 'DMTB', state: 'PAID' });
  assert.equal(dm.total, 2); assert.equal(dm.openCount, 1); assert.equal(dm.openAmount, 100);
  assert.deepEqual(dm.codes, ['KT099', 'TB301', 'TB305', 'TB332']);
  assert.equal(q({}).openCount, 1);
  assert.equal(call(f, G, claim, 'dmis.cases.list', {}).data.openAmount, 1100);
  assert.equal(q({ code: 'KT099' }).total, 1);
  assert.equal(q({ fy: 2570 }).total, 1);
  assert.equal(q({ fy: '2569' }).total, 3);
  assert.equal(q({ fy: 2570 }).openCount, 1);
  assert.equal(q({ failedOnly: true }).total, 0);
  assert.equal(q({ page: 2 }).rows.length, 0);
  assert.equal(q({ page: 2 }).total, 4);
  [{ fund: 'dmtb' }, { state: 'OPEN' }, { page: 0 }, { page: '1' }, { fy: 'x' }, { failedOnly: 'yes' }, { q: 'x'.repeat(101) }]
    .forEach((p) => assert.equal(call(f, G, exec, 'dmis.cases.list', p).error.code, 'INVALID_INPUT', JSON.stringify(p)));
});

test('list: with no deadlines the larger claim comes first', () => {
  const f = setup();
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  f.sheets.dmis.FUNDS.find((x) => x.code === 'DMTB').deadline_days = '';
  f.svc.lock.withLock(() => G.dmisRestateCases_(f.svc, () => true, 'settings', 'admin1'));
  const rows = call(f, G, claim, 'dmis.cases.list', {}).data.rows;
  assert.deepEqual(rows.map((x) => [x.claim_amount, x.remaining_days]), [[1000, null], [300, null], [200, null], [160, null], [100, null]]);
});

test('permissions table', () => {
  const f = setup();
  const viewer = loginAs(f, G, 'VIEWER');
  const exec = loginAs(f, G, 'EXECUTIVE');
  const aud = loginAs(f, G, 'AUDITOR');
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');
  const dnap = f.sheets.dmis.CASES.find((c) => c.fund === 'DNAP');
  const code = (tok, action, p) => call(f, G, tok, action, p).error.code;
  ['dmis.cases.list', 'dmis.cases.history', 'dmis.cases.update', 'dmis.cases.bulkUpdate', 'dmis.assignees']
    .forEach((a) => assert.equal(code(undefined, a, { id: p1.case_id }), 'AUTH_REQUIRED', a));
  assert.equal(code(viewer, 'dmis.cases.list', {}), 'FORBIDDEN');
  assert.equal(code(viewer, 'dmis.cases.history', { id: p1.case_id }), 'FORBIDDEN');
  assert.equal(code(exec, 'dmis.cases.update', { id: p1.case_id, state: 'IN_PROGRESS' }), 'FORBIDDEN');
  assert.equal(code(exec, 'dmis.cases.bulkUpdate', { ids: [p1.case_id], state: 'IN_PROGRESS' }), 'FORBIDDEN');
  assert.equal(code(exec, 'dmis.assignees', {}), 'FORBIDDEN');
  assert.equal(call(f, G, aud, 'dmis.cases.update', { id: p1.case_id, state: 'IN_PROGRESS' }).ok, true);
  assert.equal(code(aud, 'dmis.cases.update', { id: dnap.case_id, state: 'IN_PROGRESS' }), 'FORBIDDEN');
  assert.equal(code(aud, 'dmis.cases.history', { id: dnap.case_id }), 'FORBIDDEN');
  assert.equal(dnap.state, 'TODO');
});

test('update rules', () => {
  const f = setup();
  const aud = loginAs(f, G, 'AUDITOR');
  loginAs(f, G, 'VIEWER');
  loginAs(f, G, 'CLAIM_STAFF');
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');
  const p2 = caseOf(f, 'P2', 'ค่ายา');
  const upd = (p) => call(f, G, aud, 'dmis.cases.update', p);
  const err = (p) => upd(p).error;

  assert.equal(err({ id: p1.case_id, state: 'PAID' }).code, 'INVALID_INPUT');
  assert.equal(err({ id: p1.case_id, state: 'NO_ACTION' }).code, 'INVALID_INPUT');
  assert.equal(err({ id: p1.case_id, state: 'WONT_FIX' }).code, 'INVALID_INPUT');
  assert.equal(err({ id: p1.case_id, state: 'WONT_FIX', note: ' ab ' }).code, 'INVALID_INPUT');
  assert.deepEqual(err({ id: p2.case_id, state: 'TODO' }), { code: 'CONFLICT', message: 'งานนี้ได้ชดเชยแล้ว' });
  assert.deepEqual(err({ id: 'ffffffffffffffff', state: 'TODO' }), { code: 'INVALID_INPUT', message: 'ไม่พบงานนี้' });
  assert.equal(err({ id: p1.case_id }).code, 'INVALID_INPUT');
  assert.equal(err({ id: p1.case_id, note: 'x'.repeat(501) }).code, 'INVALID_INPUT');
  assert.equal(err({ id: p1.case_id, note: 5 }).code, 'INVALID_INPUT');
  assert.equal(err({ id: p1.case_id, assignee: 'viewer1' }).code, 'INVALID_INPUT');
  assert.equal(err({ id: p1.case_id, assignee: 'nobody' }).code, 'INVALID_INPUT');
  assert.equal(err({ state: 'TODO' }).code, 'INVALID_INPUT');
  assert.equal(f.svc.props.get('DMIS_VER'), null);
  assert.equal(f.sheets.dmis.CASE_LOG.length, 5);

  const n = upd({ id: p1.case_id, note: 'ผู้ป่วย 1 1037 00012 34 5 <b>x</b>' });
  assert.equal(n.ok, true);
  assert.ok(n.data.note.includes('110******2345')); assert.equal(n.data.note.includes('1037'), false);
  assert.ok(n.data.note.includes('<b>x</b>'));
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').note, n.data.note);
  assert.equal(f.sheets.dmis.CASE_LOG.at(-1).note, n.data.note);
  assert.equal(n.data.state, 'TODO');

  const a = upd({ id: p1.case_id, assignee: 'claim1' });
  assert.equal(a.ok, true); assert.equal(a.data.assignee, 'claim1');
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').manual_state, '');
  assert.equal(upd({ id: p1.case_id, assignee: '' }).data.assignee, '');

  const w = upd({ id: p1.case_id, state: 'WONT_FIX', note: 'ไม่คุ้มค่าแก้' });
  assert.equal(w.ok, true); assert.equal(w.data.state, 'WONT_FIX');
  assert.deepEqual(Object.keys(w.data).sort(), ['age_days', 'assignee', 'claim_amount', 'code', 'deadline_date', 'failed_n', 'first_rep_date',
    'fund', 'id', 'item', 'name', 'note', 'pid', 'recovered_amount', 'remaining_days', 'resubmit_count', 'service_date', 'state']);
  const last = f.sheets.dmis.CASE_LOG.at(-1);
  assert.deepEqual([last.case_id, last.from_state, last.to_state, last.note, last.source, last.username],
    [p1.case_id, 'TODO', 'WONT_FIX', 'ไม่คุ้มค่าแก้', 'manual', 'audit1']);
  assert.equal(err({ id: p1.case_id, note: '' }).code, 'INVALID_INPUT');

  const p4 = caseOf(f, 'P4', 'ค่ายา');
  assert.equal(upd({ id: p4.case_id, state: 'TODO' }).data.state, 'TODO');

  const audits = auditRows(f, 'case.update');
  assert.equal(audits.length, 5);
  assert.deepEqual(JSON.parse(audits[3].detail), { state: 'WONT_FIX', assigned: false });
  assert.deepEqual(JSON.parse(audits[1].detail).assigned, true);
  assert.equal(audits[3].module, 'dmis'); assert.equal(audits[3].target, p1.case_id);
  audits.forEach((x) => {
    assert.equal('note' in JSON.parse(x.detail), false);
    ['1037', 'ผู้ป่วย', 'ไม่คุ้มค่า', '9000000000'].forEach((bad) => assert.equal(x.detail.includes(bad), false));
  });
  assert.equal(f.svc.props.get('DMIS_VER'), '5');
});

test('bulkUpdate by filter skips PAID and writes CASES once', () => {
  const f = setup();
  const aud = loginAs(f, G, 'AUDITOR');
  loginAs(f, G, 'CLAIM_STAFF');
  const bulk = (p) => call(f, G, aud, 'dmis.cases.bulkUpdate', p);
  const mark = f.appendLog.length;
  const r = bulk({ filter: { fund: 'DMTB', state: '' }, assignee: 'claim1' });
  assert.deepEqual(r.data, { updated: 2, skipped: 2 });
  const writes = f.appendLog.slice(mark).filter((w) => w.sheet === 'CASES');
  assert.equal(writes.length, 1); assert.ok(writes[0].held && writes[0].depth >= 2);
  assert.equal(f.svc.props.get('DMIS_VER'), '1');
  const dm = f.sheets.dmis.CASES.filter((c) => c.fund === 'DMTB');
  assert.deepEqual(dm.map((c) => [c.state, c.assignee]).sort(),
    [['NO_ACTION', 'claim1'], ['PAID', ''], ['PAID', ''], ['TODO', 'claim1']]);
  assert.equal(f.sheets.dmis.CASE_LOG.length, 5);
  const a = auditRows(f, 'case.bulkUpdate');
  assert.equal(a.length, 1); assert.equal(a[0].module, 'dmis');
  assert.deepEqual(JSON.parse(a[0].detail), { updated: 2, state: '', byFilter: true });

  const p4 = caseOf(f, 'P4', 'ค่ายา');
  assert.deepEqual(bulk({ ids: [p4.case_id, p4.case_id], state: 'TODO' }).data, { updated: 1, skipped: 0 });
  assert.equal(caseOf(f, 'P4', 'ค่ายา').state, 'TODO');
  const last = f.sheets.dmis.CASE_LOG.at(-1);
  assert.deepEqual([last.from_state, last.to_state, last.source, last.username], ['NO_ACTION', 'TODO', 'manual', 'audit1']);
  assert.deepEqual(JSON.parse(auditRows(f, 'case.bulkUpdate').at(-1).detail), { updated: 1, state: 'TODO', byFilter: false });
  assert.equal(f.svc.props.get('DMIS_VER'), '2');

  // OVERVIEW without dmis.dnap.individual leaves DNAP alone.
  assert.deepEqual(bulk({ filter: { fund: 'OVERVIEW' }, state: 'IN_PROGRESS' }).data, { updated: 2, skipped: 2 });
  assert.equal(f.sheets.dmis.CASES.find((c) => c.fund === 'DNAP').state, 'TODO');

  const dnap = f.sheets.dmis.CASES.find((c) => c.fund === 'DNAP');
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');
  const before = plain(f.sheets.dmis.CASES);
  const code = (p) => bulk(p).error.code;
  assert.equal(code({ filter: { fund: 'DNAP' }, state: 'TODO' }), 'FORBIDDEN');
  assert.equal(code({ ids: [p1.case_id, dnap.case_id], state: 'TODO' }), 'FORBIDDEN');
  assert.equal(code({ ids: [p1.case_id], filter: { fund: 'DMTB' }, state: 'TODO' }), 'INVALID_INPUT');
  assert.equal(code({ state: 'TODO' }), 'INVALID_INPUT');
  assert.equal(code({ ids: [], state: 'TODO' }), 'INVALID_INPUT');
  assert.equal(code({ ids: Array(5001).fill(p1.case_id), state: 'TODO' }), 'INVALID_INPUT');
  assert.equal(code({ ids: [p1.case_id, 'ffffffffffffffff'], state: 'TODO' }), 'INVALID_INPUT');
  assert.equal(code({ ids: [p1.case_id] }), 'INVALID_INPUT');
  assert.equal(code({ filter: { fund: 'DMTB' }, state: 'WONT_FIX' }), 'INVALID_INPUT');
  assert.equal(code({ filter: 'DMTB', state: 'TODO' }), 'INVALID_INPUT');
  assert.deepEqual(plain(f.sheets.dmis.CASES), before);
  assert.equal(f.svc.props.get('DMIS_VER'), '3');

  const w = bulk({ filter: { fund: 'DMTB', q: '9000000000011' }, state: 'WONT_FIX', note: 'แก้ไม่ได้ 9 0000 00000 01 1' });
  assert.deepEqual(w.data, { updated: 1, skipped: 0 });
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').state, 'WONT_FIX');
  assert.equal(caseOf(f, 'P1', 'ค่าบริการ').note, 'แก้ไม่ได้ 900******0011');
  assert.equal(f.sheets.dmis.CASE_LOG.at(-1).note, 'แก้ไม่ได้ 900******0011');

  assert.deepEqual(bulk({ filter: { fund: 'DMTB', state: 'PAID' }, state: 'TODO' }).data, { updated: 0, skipped: 2 });
  assert.equal(f.svc.props.get('DMIS_VER'), '4');
});

test('history: reps and log, masked', () => {
  const f = setup();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  const p2 = caseOf(f, 'P2', 'ค่ายา');
  const r = call(f, G, exec, 'dmis.cases.history', { id: p2.case_id });
  assert.equal(r.ok, true);
  assert.deepEqual(r.data.reps.map((x) => [x.rep_no, x.rep_date]),
    [[repNo('A'), '2026-08-31'], [repNo('B'), '2026-09-15'], [repNo('C'), '2026-10-31']]);
  assert.deepEqual(r.data.reps[0].rows, [{ trans_id: tid('A', 2), status: 'ไม่ชดเชย', deny_code: 'TB305', claim: 300, pay: 0, deny: 300, add: 0 }]);
  assert.deepEqual(r.data.reps[1].rows, [{ trans_id: tid('B', 0), status: 'ไม่ชดเชย', deny_code: 'TB305', claim: 300, pay: 0, deny: 300, add: 0 }]);
  assert.deepEqual(r.data.reps[2].rows, [{ trans_id: tid('C', 0), status: 'ชดเชย', deny_code: '', claim: 300, pay: 300, deny: 0, add: 0 }]);
  assert.deepEqual(r.data.log, [{ ts: '2026-12-15T10:00:00+07:00', username: 'tester', from_state: '', to_state: 'PAID', note: '', source: 'import' }]);
  assert.equal(r.data.case.id, p2.case_id); assert.equal(r.data.case.pid, '900******0029');
  const s = JSON.stringify(r);
  ['9000000000029', p2.case_key, '|' + '2026-08-05', 'ทดสอบ สอง', 'case_key'].forEach((bad) => assert.equal(s.includes(bad), false));
  const a = auditRows(f, 'view.individual').at(-1);
  assert.deepEqual([a.module, a.target], ['dmis.cases', p2.case_id]);

  const dnap = f.sheets.dmis.CASES.find((c) => c.fund === 'DNAP');
  assert.equal(call(f, G, exec, 'dmis.cases.history', { id: dnap.case_id }).error.code, 'FORBIDDEN');
  const d = call(f, G, claim, 'dmis.cases.history', { id: dnap.case_id });
  assert.equal(d.ok, true); assert.equal(d.data.reps.length, 1); assert.equal(d.data.case.pid, 'ANTIHIV-*****-****-****011');
  assert.deepEqual(call(f, G, exec, 'dmis.cases.history', { id: 'ffffffffffffffff' }).error, { code: 'INVALID_INPUT', message: 'ไม่พบงานนี้' });
  assert.equal(call(f, G, exec, 'dmis.cases.history', {}).error.code, 'INVALID_INPUT');

  f.sheets.dmis.REPS.find((x) => x.rep_no === repNo('B')).state = 'importing';
  const h = call(f, G, exec, 'dmis.cases.history', { id: p2.case_id });
  assert.deepEqual(h.data.reps.map((x) => x.rep_no), [repNo('A'), repNo('C')]);
});

test('assignees: active users who can edit cases', () => {
  const f = setup();
  const aud = loginAs(f, G, 'AUDITOR');
  ['VIEWER', 'EXECUTIVE', 'CLAIM_STAFF', 'ADMIN'].forEach((r) => loginAs(f, G, r));
  f.sheets.core.USERS.find((u) => u.username === 'admin1').active = 'FALSE';
  const r = call(f, G, aud, 'dmis.assignees', {});
  assert.deepEqual(r.data, [{ username: 'audit1', displayName: 'audit1' }, { username: 'claim1', displayName: 'claim1' }]);
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');
  assert.equal(call(f, G, aud, 'dmis.cases.update', { id: p1.case_id, assignee: 'admin1' }).error.code, 'INVALID_INPUT');
});

test('restate from stored fields: fixable and deadline changes, logged, no ITEMS read, no version bump', () => {
  const f = setup();
  const db = f.sheets.dmis;
  db.DENY_CODES.push({ code: 'TB332', fund: 'DMTB', description: '', fixable: 'N', first_seen_rep: '', updated_by: 'admin1' });
  db.FUNDS.find((x) => x.code === 'DMTB').deadline_days = '30';
  delete db.ITEMS_DMTB;
  const dnapBefore = plain(db.CASES.find((c) => c.fund === 'DNAP'));
  const mark = f.appendLog.length;
  const n = f.svc.lock.withLock(() => G.dmisRestateCases_(f.svc, (c) => c.fund === 'DMTB', 'settings', 'admin1'));
  assert.equal(n, 4);
  const p1 = caseOf(f, 'P1', 'ค่าบริการ');
  assert.equal(p1.state, 'NO_ACTION'); assert.equal(p1.deadline_date, '2026-11-01');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').deadline_date, '2026-09-04');
  assert.equal(caseOf(f, 'P2', 'ค่ายา').state, 'PAID');
  assert.deepEqual(plain(db.CASES.find((c) => c.fund === 'DNAP')), dnapBefore);
  const log = db.CASE_LOG.slice(5);
  assert.deepEqual(log.map((l) => [l.case_id, l.from_state, l.to_state, l.source, l.username]),
    [[p1.case_id, 'TODO', 'NO_ACTION', 'settings', 'admin1']]);
  const writes = f.appendLog.slice(mark);
  assert.deepEqual(writes.map((w) => w.sheet), ['CASES', 'CASE_LOG']);
  assert.equal(f.svc.lock.withLock(() => G.dmisRestateCases_(f.svc, () => true, 'settings', 'admin1')), 0);
  assert.equal(f.svc.props.get('DMIS_VER'), null);
});

test('version helpers', () => {
  const f = fake();
  assert.equal(G.dmisVersion_(f.svc), '0');
  G.dmisBumpVersion_(f.svc);
  G.dmisBumpVersion_(f.svc);
  assert.equal(G.dmisVersion_(f.svc), '2');
  assert.equal(f.svc.props.get('DMIS_VER'), '2');
});
