import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { PP_PII, toTabs } from '../helpers/pp.js';
import { PP_SCENARIOS } from '../fixtures/pp/scenarios.js';

const { ctx: G } = loadGas();

const SVC_FILE = 'S1b2C3d4E5f6G7h8I9j0K1l2';
const STM_FILE = 'T1b2C3d4E5f6G7h8I9j0K1l2';
const ALL_SVC = [...new Set(PP_SCENARIOS.flatMap((s) => s.services))];
const ALL_STM = [...new Set(PP_SCENARIOS.flatMap((s) => s.stm))];

function synced() {
  const sources = { [SVC_FILE]: toTabs(ALL_SVC, 'service'), [STM_FILE]: toTabs(ALL_STM, 'statement') };
  const f = makeFakeSvc({ gas: G, sources, props: { PIN_PEPPER: 'pep' } });
  f.svc.store('pp').append('PRICES', G.ppSeedPriceRows_(2569));
  G.ppSetSettings_(f.svc, { 'fy.2569.service_ids': JSON.stringify([SVC_FILE]), 'fy.2569.statement_ids': JSON.stringify([STM_FILE]) }, 'admin1');
  const r = plain(G.ppSync_(f.svc, 2569, { trigger: 'manual', username: 'admin1' }));
  assert.equal(r.status, 'ok');
  return f;
}
const list = (f, tok, p = {}) => call(f, G, tok, 'pp.work.list', { fy: 2569, ...p });
const cid13 = () => ['12345', '67890', '123'].join('');

test('pp work: list sorted by score, joined with manual state, masked for EXECUTIVE', () => {
  const f = synced();
  const exec = loginAs(f, G, 'EXECUTIVE');
  const r = list(f, exec);
  assert.equal(r.ok, true);
  assert.ok(r.data.rows.length >= 2);
  const scores = r.data.rows.map((x) => x.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.ok(r.data.rows.every((x) => x.state === 'TODO' && x.open === true));
  assert.equal(r.data.total, r.data.rows.length);
  assert.deepEqual(Object.keys(r.data.facets).sort(), ['assignees', 'funds', 'months', 'types']);
  const txt = JSON.stringify(r);
  Object.values(PP_PII).forEach((v) => { if (typeof v === 'string' && v.length > 3) assert.ok(!txt.includes(v), v); });
  assert.ok(!txt.includes('case_key') && !txt.includes('svc_keys') && !txt.includes('PPC-'));
  // State join + filters.
  const id = r.data.rows[0].id;
  const claim = loginAs(f, G, 'CLAIM_STAFF');
  assert.equal(call(f, G, claim, 'pp.work.update', { id, state: 'IN_PROGRESS', assignee: 'claim1' }).ok, true);
  assert.equal(list(f, exec, { state: 'IN_PROGRESS' }).data.rows[0].id, id);
  assert.equal(list(f, exec, { state: 'TODO' }).data.total, r.data.total - 1);
  assert.equal(list(f, claim, { mine: true }).data.total, 1);
  assert.equal(list(f, exec, { assignee: 'claim1' }).data.total, 1);
  assert.deepEqual(list(f, exec, { type: r.data.rows[0].type }).data.rows.every((x) => x.type === r.data.rows[0].type), true);
  assert.equal(list(f, exec, { page: 2 }).data.rows.length, 0);
});

test('pp work: closed filter shows cases closed by source data', () => {
  const f = synced();
  const tok = loginAs(f, G, 'AUDITOR');
  const total = list(f, tok).data.total;
  const victim = f.sheets.pp.CASES[0];
  victim.open = 'FALSE';
  const open = list(f, tok);
  assert.equal(open.data.total, total - 1);
  assert.ok(!open.data.rows.some((x) => x.id === victim.case_id));
  const closed = list(f, tok, { state: 'closed' });
  assert.equal(closed.data.total, 1);
  assert.equal(closed.data.rows[0].id, victim.case_id);
  assert.equal(closed.data.rows[0].open, false);
  assert.equal(closed.data.rows[0].fund, victim.fund);
  assert.equal(closed.data.rows[0].service, victim.service_label);
  assert.equal(list(f, tok, { state: 'bogus' }).ok, false);
});

test('pp work: AUDITOR can update; VIEWER is FORBIDDEN on list; EXECUTIVE is FORBIDDEN on update', () => {
  const f = synced();
  const aud = loginAs(f, G, 'AUDITOR');
  const id = list(f, aud).data.rows[0].id;
  const r = call(f, G, aud, 'pp.work.update', { id, state: 'RESUBMITTED', note: 'ส่งใหม่' });
  assert.equal(r.ok, true);
  assert.equal(r.data.state, 'RESUBMITTED');
  const c = f.sheets.pp.CASES.find((x) => x.case_id === id);
  assert.equal(c.manual_state, 'RESUBMITTED');
  assert.equal(c.updated_by, 'audit1');
  const log = f.sheets.pp.CASE_LOG.filter((l) => l.case_id === id && l.source === 'user');
  assert.deepEqual(log.map((l) => [l.username, l.from_state, l.to_state, l.note]), [['audit1', 'TODO', 'RESUBMITTED', 'ส่งใหม่']]);
  const au = f.sheets.core.AUDIT.filter((a) => a.action === 'pp.case.update');
  assert.equal(au.length, 1);
  assert.equal(au[0].target, id);
  assert.ok(!au[0].detail.includes('ส่งใหม่'));
  assert.equal(call(f, G, loginAs(f, G, 'VIEWER'), 'pp.work.list', { fy: 2569 }).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, loginAs(f, G, 'EXECUTIVE'), 'pp.work.update', { id, state: 'TODO' }).error.code, 'FORBIDDEN');
  assert.equal(call(f, G, loginAs(f, G, 'EXECUTIVE'), 'pp.work.assignees', {}).error.code, 'FORBIDDEN');
  // Only the staff columns change.
  const before = JSON.stringify({ ...c, manual_state: 0, assignee: 0, note: 0, updated_at: 0, updated_by: 0 });
  call(f, G, aud, 'pp.work.update', { id, assignee: 'audit1' });
  assert.equal(JSON.stringify({ ...c, manual_state: 0, assignee: 0, note: 0, updated_at: 0, updated_by: 0 }), before);
  assert.equal(call(f, G, aud, 'pp.work.update', { id: 'nope', state: 'TODO' }).ok, false);
  assert.equal(call(f, G, aud, 'pp.work.update', { id, state: 'DONE' }).ok, false);
  assert.equal(call(f, G, aud, 'pp.work.update', { id }).ok, false);
  assert.equal(call(f, G, aud, 'pp.work.update', { id, note: 'x'.repeat(501) }).ok, false);
});

test('pp work: WONT_FIX without any note is INVALID_INPUT; note IDs are masked', () => {
  const f = synced();
  const aud = loginAs(f, G, 'AUDITOR');
  const [a, b] = list(f, aud).data.rows.map((x) => x.id);
  const r = call(f, G, aud, 'pp.work.update', { id: a, state: 'WONT_FIX' });
  assert.equal(r.error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, aud, 'pp.work.update', { id: a, state: 'WONT_FIX', note: '   ' }).error.code, 'INVALID_INPUT');
  assert.equal(f.sheets.pp.CASES.find((x) => x.case_id === a).manual_state, 'TODO');
  // An existing note is enough.
  assert.equal(call(f, G, aud, 'pp.work.update', { id: a, note: 'รอเอกสาร' }).ok, true);
  assert.equal(call(f, G, aud, 'pp.work.update', { id: a, state: 'WONT_FIX' }).ok, true);
  // Clearing the note of a WONT_FIX case is refused.
  assert.equal(call(f, G, aud, 'pp.work.update', { id: a, note: '' }).error.code, 'INVALID_INPUT');
  const cid = cid13();
  const m = call(f, G, aud, 'pp.work.update', { id: b, note: 'บัตร ' + cid + ' ตรวจแล้ว' });
  assert.equal(m.ok, true);
  assert.ok(!JSON.stringify(m).includes(cid));
  assert.ok(!f.sheets.pp.CASES.find((x) => x.case_id === b).note.includes(cid));
  assert.ok(!f.sheets.pp.CASE_LOG.some((l) => l.note.includes(cid)));
});

test('pp work: assignee must hold pp.cases.edit', () => {
  const f = synced();
  const aud = loginAs(f, G, 'AUDITOR');
  loginAs(f, G, 'EXECUTIVE'); loginAs(f, G, 'CLAIM_STAFF');
  const id = list(f, aud).data.rows[0].id;
  assert.equal(call(f, G, aud, 'pp.work.update', { id, assignee: 'exec1' }).error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, aud, 'pp.work.update', { id, assignee: 'ghost' }).error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, aud, 'pp.work.update', { id, assignee: 'claim1' }).ok, true);
  assert.equal(call(f, G, aud, 'pp.work.update', { id, assignee: '' }).ok, true);
  const u = f.sheets.core.USERS.find((x) => x.username === 'claim1');
  u.active = 'FALSE';
  assert.equal(call(f, G, aud, 'pp.work.update', { id, assignee: 'claim1' }).error.code, 'INVALID_INPUT');
  u.active = 'TRUE';
  const names = call(f, G, aud, 'pp.work.assignees', {}).data.map((x) => x.username).sort();
  assert.deepEqual(names, ['audit1', 'claim1']);
});

test('pp work: get returns history and related cases of the same services', () => {
  const f = synced();
  const aud = loginAs(f, G, 'AUDITOR');
  const exec = loginAs(f, G, 'EXECUTIVE');
  const withSvc = list(f, aud).data.rows[0];
  const id = withSvc.id;
  call(f, G, aud, 'pp.work.update', { id, state: 'IN_PROGRESS', note: 'เริ่มตรวจ' });
  const other = f.sheets.pp.CASES.find((c) => c.case_id !== id);
  const mine = f.sheets.pp.CASES.find((c) => c.case_id === id);
  other.svc_keys = JSON.stringify([...JSON.parse(mine.svc_keys), 'shared-extra']);
  const r = call(f, G, exec, 'pp.work.get', { fy: 2569, id });
  assert.equal(r.ok, true);
  assert.equal(r.data.case.id, id);
  assert.ok(r.data.services.length >= 1);
  assert.ok(Array.isArray(r.data.statements));
  assert.deepEqual(r.data.history.map((h) => [h.source, h.to_state, h.note]).slice(-1), [['user', 'IN_PROGRESS', 'เริ่มตรวจ']]);
  assert.ok(r.data.history.some((h) => h.source === 'user' && h.username === 'audit1' && h.to_state === 'IN_PROGRESS'));
  assert.deepEqual(r.data.related, [{ case_id: other.case_id, exc_type: other.exc_type, manual_state: other.manual_state, note: other.note, open: true }]);
  const txt = JSON.stringify(r);
  Object.values(PP_PII).forEach((v) => { if (typeof v === 'string' && v.length > 3) assert.ok(!txt.includes(v), v); });
  assert.ok(!txt.includes('case_key') && !txt.includes('svc_keys') && !txt.includes('PPC-'));
  assert.ok(!r.data.services.some((s) => 'svc_key' in s));
  assert.equal(call(f, G, exec, 'pp.work.get', { fy: 2569, id: 'nope' }).ok, false);
  assert.equal(call(f, G, loginAs(f, G, 'VIEWER'), 'pp.work.get', { fy: 2569, id }).error.code, 'FORBIDDEN');
});

test('pp work: bulk over 5000 ids is INVALID_INPUT; bulk updates every id atomically', () => {
  const f = synced();
  const aud = loginAs(f, G, 'AUDITOR');
  const ids = list(f, aud).data.rows.map((x) => x.id);
  const many = Array.from({ length: 5001 }, (_, i) => 'x' + i);
  assert.equal(call(f, G, aud, 'pp.work.bulkUpdate', { ids: many, state: 'TODO' }).error.code, 'INVALID_INPUT');
  assert.equal(call(f, G, aud, 'pp.work.bulkUpdate', { ids: [], state: 'TODO' }).error.code, 'INVALID_INPUT');
  // One unknown id: nothing is written.
  assert.equal(call(f, G, aud, 'pp.work.bulkUpdate', { ids: [ids[0], 'nope'], state: 'IN_PROGRESS' }).ok, false);
  assert.ok(f.sheets.pp.CASES.every((c) => c.manual_state === 'TODO'));
  assert.equal(call(f, G, aud, 'pp.work.bulkUpdate', { ids, state: 'WONT_FIX' }).error.code, 'INVALID_INPUT');
  const r = call(f, G, aud, 'pp.work.bulkUpdate', { ids: [...ids, ids[0]], state: 'IN_PROGRESS', assignee: 'audit1', note: 'ชุดเดียว' });
  assert.deepEqual(r.data, { updated: ids.length });
  assert.ok(f.sheets.pp.CASES.filter((c) => ids.includes(c.case_id)).every((c) => c.manual_state === 'IN_PROGRESS' && c.assignee === 'audit1'));
  assert.equal(f.sheets.pp.CASE_LOG.filter((l) => l.source === 'user').length, ids.length);
  assert.equal(f.sheets.core.AUDIT.filter((a) => a.action === 'pp.case.update').length, ids.length);
  assert.equal(call(f, G, loginAs(f, G, 'EXECUTIVE'), 'pp.work.bulkUpdate', { ids, state: 'TODO' }).error.code, 'FORBIDDEN');
});

test('pp work: get statements carry the random stm_id and never stm_key', () => {
  const f = synced();
  const aud = loginAs(f, G, 'AUDITOR');
  const stmIds = new Set(G.ppReadSlot_(f.svc, 2569, 'STM').map((x) => x.stm_id));
  const keys = new Set(G.ppReadSlot_(f.svc, 2569, 'STM').map((x) => x.stm_key));
  let seen = 0;
  list(f, aud).data.rows.forEach((row) => {
    const g = call(f, G, aud, 'pp.work.get', { fy: 2569, id: row.id });
    g.data.statements.forEach((s) => {
      seen++;
      assert.ok(stmIds.has(s.id), 'id is an stm_id');
      assert.ok(!keys.has(s.id));
      assert.ok(!('stm_key' in s));
    });
  });
  assert.ok(seen >= 1, 'some case has a statement');
});
