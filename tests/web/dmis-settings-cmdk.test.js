import { test } from 'node:test';
import assert from 'node:assert/strict';

const { validateFundParams, fundFormToParams } = await import('../../web/js/views/dmis-settings.js');
const { dmisPaletteItems, dmisRemoteResults } = await import('../../web/js/dmis/palette.js');
const { createSearchController, composeRows, searchItems } = await import('../../web/js/ui/cmdk.js');

const okFund = { code: 'DMTB', name_th: 'วัณโรค', description: '', icon: 'activity', deadline_days: '360', assignee: '', sort: '10', active: 'Y' };

test('validateFundParams', () => {
  assert.equal(validateFundParams(okFund), null);
  assert.equal(validateFundParams({ ...okFund, deadline_days: '' }), null);
  assert.equal(validateFundParams({ ...okFund, icon: 'x y' }), 'ชื่อไอคอนไม่ถูกต้อง');
  assert.equal(validateFundParams({ ...okFund, deadline_days: '0' }), 'จำนวนวันส่งแก้ ต้องเป็นจำนวนเต็ม 1–3650');
  assert.equal(validateFundParams({ ...okFund, deadline_days: '3651' }), 'จำนวนวันส่งแก้ ต้องเป็นจำนวนเต็ม 1–3650');
  assert.equal(validateFundParams({ ...okFund, sort: '-1' }), 'ลำดับ ต้องเป็นจำนวนเต็ม 0–9999');
  assert.equal(validateFundParams({ ...okFund, code: 'tb' }), 'รหัสกองทุนต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์ใหญ่ 2–8 ตัว');
  assert.equal(validateFundParams({ ...okFund, name_th: '  ' }), 'ชื่อกองทุนต้องมี 1–80 ตัวอักษร');
  assert.equal(validateFundParams({ ...okFund, description: 'ก'.repeat(201) }), 'คำอธิบายต้องไม่เกิน 200 ตัวอักษร');
  assert.equal(validateFundParams({ ...okFund, active: 'X' }), 'สถานะการใช้งานไม่ถูกต้อง');
});

test('fundFormToParams trims and maps the checkbox', () => {
  const p = fundFormToParams({ code: ' DMTB ', name_th: ' วัณโรค ', description: '', icon: ' activity', deadline_days: ' 360 ', assignee: '', sort: '1', active: false });
  assert.equal(p.code, 'DMTB');
  assert.equal(p.deadline_days, '360');
  assert.equal(p.active, 'N');
  assert.equal(fundFormToParams({ ...p, active: true }).active, 'Y');
});

test('dmisRemoteResults never puts pid in href', () => {
  const out = dmisRemoteResults({ results: [
    { kind: 'item', rep_no: 'DMTB69103100902', trans_id: '900000000009', fund: 'DMTB', pid: '900******0029', service_date: '2026-08-05', item: 'ค่ายา' },
    { kind: 'rep', rep_no: 'DMTB69103100902', fund: 'DMTB', rep_date: '2026-08-05' },
  ] });
  assert.equal(out[0].href, '#/dmis/DMTB/items?trans=900000000009');
  assert.ok(out[0].label.includes('900******0029') && out[0].label.includes('05/08/2569'));
  assert.ok(!out[0].href.includes('0029'));
  assert.equal(out[1].href, '#/dmis/DMTB/summary?rep=DMTB69103100902');
  assert.equal(out[1].label, 'REP DMTB69103100902 · DMTB · 05/08/2569');
  assert.deepEqual(dmisRemoteResults(null), []);
});

test('dmisPaletteItems', () => {
  assert.deepEqual(dmisPaletteItems({ funds: [{ code: 'DMTB', name: 'วัณโรค' }], codes: [{ code: 'TB305', description: 'ไม่พบผลตรวจ' }] }), [
    { label: 'กองทุน DMTB · วัณโรค', href: '#/dmis/DMTB/dashboard' },
    { label: 'รหัส TB305 · ไม่พบผลตรวจ', href: '#/dmis/guide?code=TB305' },
  ]);
  assert.deepEqual(dmisPaletteItems(null), []);
});

// manual clock
function fakeClock() {
  let now = 0; let seq = 0; const timers = new Map();
  return {
    schedule: (fn, ms) => { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    cancel: (id) => timers.delete(id),
    tick(ms) {
      now += ms;
      for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
    },
  };
}
const flush = () => new Promise((r) => setImmediate(r));
function setup(remote) {
  const clock = fakeClock();
  const states = [];
  const c = createSearchController({ remote, schedule: clock.schedule, cancel: clock.cancel, onUpdate: (s) => states.push(s) });
  return { clock, c, states };
}

test('remote only for q >= 4 chars after 350ms of no typing', async () => {
  const calls = [];
  const { clock, c } = setup(async (q) => { calls.push(q); return [{ label: q, href: '#/x' }]; });
  c.input('abc'); clock.tick(1000); assert.deepEqual(calls, []);
  c.input('abcd'); clock.tick(349); assert.deepEqual(calls, []);
  c.input('abcde'); clock.tick(349); assert.deepEqual(calls, []); // retyping restarts the wait
  clock.tick(1); assert.deepEqual(calls, ['abcde']);
  await flush();
  assert.equal(c.state().items.length, 1);
  c.input('  ab  '); clock.tick(1000); assert.deepEqual(calls, ['abcde']); // trimmed length counts
  assert.deepEqual(c.state().items, []);
});

test('late result for an older q is dropped', async () => {
  const pending = {};
  const { clock, c } = setup((q) => new Promise((res) => { pending[q] = res; }));
  c.input('aaaa'); clock.tick(350);
  c.input('bbbb'); clock.tick(350);
  pending.bbbb([{ label: 'B', href: '#/b' }]); await flush();
  pending.aaaa([{ label: 'A', href: '#/a' }]); await flush();
  assert.deepEqual(c.state().items.map((i) => i.label), ['B']);
});

test('result arriving after typing short again is dropped', async () => {
  let res;
  const { clock, c } = setup(() => new Promise((r) => { res = r; }));
  c.input('aaaa'); clock.tick(350);
  c.input('aa');
  res([{ label: 'A', href: '#/a' }]); await flush();
  assert.deepEqual(c.state().items, []);
  assert.equal(c.state().status, 'idle');
});

test('remote error shows message state and later input recovers', async () => {
  let fail = true;
  const { clock, c } = setup(async () => { if (fail) throw new Error('x'); return [{ label: 'ok', href: '#/ok' }]; });
  c.input('aaaa'); clock.tick(350); await flush();
  assert.equal(c.state().status, 'error');
  const rows = composeRows([{ label: 'เมนู', href: '#/m' }], c.state());
  assert.ok(rows.some((r) => r.type === 'msg' && r.text === 'ค้นหาไม่สำเร็จ'));
  assert.ok(rows.some((r) => r.type === 'item'));
  fail = false;
  c.input('aaaab'); clock.tick(350); await flush();
  assert.equal(c.state().status, 'done');
});

test('no remote given: controller is inert', () => {
  const { clock, c } = setup(undefined);
  c.input('abcdef'); clock.tick(1000);
  assert.equal(c.state().status, 'idle');
});

test('composeRows lists remote results after menu results under the DMIS heading', () => {
  const rows = composeRows([{ label: 'เมนู', href: '#/m' }], { status: 'done', items: [{ label: 'REP1', href: '#/r' }] });
  assert.deepEqual(rows.map((r) => r.type === 'item' ? r.item.label : r.type === 'heading' ? r.text : r.type), ['เมนู', 'ข้อมูล DMIS', 'REP1']);
  assert.deepEqual(composeRows([], { status: 'done', items: [] }).map((r) => r.type), []);
  assert.equal(composeRows([{ label: 'a' }], { status: 'idle', items: [] }).some((r) => r.type === 'heading'), false);
});

test('searchItems unchanged', () => assert.equal(searchItems([{ label: 'ก' }], '').length, 1));
