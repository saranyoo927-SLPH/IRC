import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { remainingClass, caseRowsHtml, bulkPayload, listParams, collectCases, STATE_LABEL } = await import('../../web/js/views/dmis-cases.js');

const row = (o = {}) => ({ id: 'abcdefabcdefabcd', fund: 'DMTB', code: 'TB101', pid: '9*********123', name: 'x', service_date: '2025-10-01',
  item: 'ยา', claim_amount: 100, state: 'TODO', failed_n: 0, assignee: '', note: '', age_days: 5, remaining_days: 10, ...o });

test('remainingClass', () => {
  assert.equal(remainingClass(null), '');
  assert.equal(remainingClass(-1), 'over');
  assert.equal(remainingClass(0), 'warn');
  assert.equal(remainingClass(30), 'warn');
  assert.equal(remainingClass(31), '');
});

test('STATE_LABEL', () => {
  assert.equal(STATE_LABEL.TODO, 'รอแก้');
  assert.equal(STATE_LABEL.NO_ACTION, 'ไม่ต้องแก้');
});

test('caseRowsHtml escapes item and note, shows failed flag', () => {
  const out = caseRowsHtml([row({ item: '<script>alert(1)</script>', note: '<img src=x onerror=1>', failed_n: 2 })], { selectable: false });
  assert.ok(out.includes('&lt;script&gt;'));
  assert.ok(!out.includes('<script>'));
  assert.ok(out.includes('&lt;img src=x onerror=1&gt;'));
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('ส่งใหม่ไม่ผ่าน (ครั้งที่ 2)'));
  assert.ok(!out.includes('checkbox'));
});

test('caseRowsHtml: no flag when failed_n is 0; checkbox carries only the case id', () => {
  const rows = [row(), row({ id: 'fedcbafedcbafedc', pid: '9*********999' })];
  const out = caseRowsHtml(rows, { selectable: true });
  assert.ok(!out.includes('ส่งใหม่ไม่ผ่าน (ครั้งที่'));
  const boxes = out.match(/<input type="checkbox"[^>]*>/g) || [];
  assert.equal(boxes.length, 2);
  assert.ok(boxes[0].includes('data-id="abcdefabcdefabcd"'));
  assert.ok(boxes.every((b) => !b.includes('123') && !b.includes('999') && !b.includes('TB101')));
});

test('bulkPayload: select all filtered sends filter without page/ids; manual sends ids without filter', () => {
  const f = { fund: 'OVERVIEW', code: '', state: 'TODO', assignee: '', failedOnly: false, fy: '2569', q: '9123', page: 3 };
  const all = bulkPayload({ selectAll: true, filter: f, ids: ['a'], edit: { state: 'IN_PROGRESS' } });
  assert.equal('ids' in all, false);
  assert.deepEqual(JSON.parse(JSON.stringify(all.filter)), listParams(f));
  assert.equal('page' in all.filter, false);
  assert.equal(all.state, 'IN_PROGRESS');
  const some = bulkPayload({ selectAll: false, filter: f, ids: ['a', 'b'], edit: { assignee: 'u1' } });
  assert.equal('filter' in some, false);
  assert.deepEqual(some.ids, ['a', 'b']);
  assert.equal(some.assignee, 'u1');
});

test('collectCases gathers every page and derives masked from all pages', async () => {
  const calls = [];
  const apiFn = async (action, p) => { calls.push(p.page); return { data: { rows: [row({ id: 'p' + p.page })], total: 150, pageSize: 100 }, meta: { masked: p.page === 1 } }; };
  const r = await collectCases(apiFn, { fund: 'OVERVIEW', code: '', state: 'TODO', assignee: '', failedOnly: false, fy: '', q: '' });
  assert.deepEqual(calls, [1, 2]);
  assert.equal(r.rows.length, 2);
  assert.equal(r.masked, false); // one unmasked page => the export is not masked
  await assert.rejects(collectCases(apiFn, { fund: 'OVERVIEW' }, { maxPages: 1 }), /มากเกินไป/);
});

test('changedEdit sends only changed fields', async () => {
  const { changedEdit } = await import('../../web/js/views/dmis-cases.js');
  const cur = { state: 'NO_ACTION', assignee: 'u1', note: 'a' };
  assert.deepEqual(changedEdit(cur, { state: 'NO_ACTION', assignee: 'u1', note: 'a' }), {});
  assert.deepEqual(changedEdit(cur, { state: 'NO_ACTION', assignee: 'u1', note: 'b' }), { note: 'b' });
  assert.deepEqual(changedEdit(cur, { state: 'TODO', assignee: '', note: 'a' }), { state: 'TODO', assignee: '' });
  assert.deepEqual(changedEdit({ state: 'TODO', assignee: '', note: '' }, { state: 'TODO', assignee: '', note: '' }), {});
});

test('caseRowsHtml has a per-row history button', () => {
  assert.ok(caseRowsHtml([row()], { selectable: false }).includes('case-hist'));
});
