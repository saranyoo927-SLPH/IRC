import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile, visible } from '../helpers/fake-dom.js';

const { mount } = await import('../../web/js/views/ar-opd-setup.js');

// Synthetic visits only: HN starts with 99, no 13-digit numbers.
const SPEC = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } };
const ROWS = [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้'], ['990001', '2026-11-05', '08:30', 'UC ใน จังหวัด', 100]];
const PV = { total: 1, counts: { new: 1, same: 0, conflict: 0 }, byAccount: [], unmapped: [], conflicts: [], conflictTotal: 0 };
const EMPTY = 'ทะเบียนนี้ยังไม่มีข้อมูล (ยังไม่ได้ย้ายทะเบียนเดิม)';
const UNKNOWN = 'อ่านจำนวนรายในทะเบียนไม่สำเร็จ จึงถือเป็นทะเบียนว่าง';
const AFTER = 'หลังนำเข้าตั้งหนี้ จะย้ายทะเบียนเดิมเข้าทะเบียนนี้ไม่ได้อีก';

// The per-register OPD setup page of `reg` whose register holds `cases` (one answer per ar.meta call, the last one
// repeats; null: that ar.meta call fails).
async function open(t, { reg = 'OPD_UC', cases = [0], caps = ['ar.import'] } = {}) {
  let metaCalls = 0;
  const api = async (action, p) => {
    if (action === 'ar.meta') {
      const n = cases[Math.min(metaCalls++, cases.length - 1)];
      if (n === null) throw Object.assign(new Error('อ่านไม่สำเร็จ'), { code: 'INTERNAL' });
      return { mapping: [{ right_name: 'UC ใน จังหวัด' }], counts: { cases: n, unmapped: 0 } };
    }
    if (action === 'ar.mappings') return { regs: { [reg]: ['UC ใน จังหวัด'] } };
    if (action === 'ar.imports.list') return { imports: [] };
    if (action === 'ar.templates.list') return { templates: p.reg === reg ? [{ name: 'T', payer: '', spec: SPEC }] : [] };
    if (action === 'ar.import.begin') return { importId: 'imp1' };
    if (action === 'ar.import.chunk') return {};
    if (action === 'ar.import.preview') return PV;
    if (action === 'ar.import.commit') return { created: 1, crCreated: 0, same: 0, conflicts: 0, applied: 0 };
    if (action === 'ar.import.cancel') return {};
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api, caps });
  t.after(() => dom.uninstall());
  await mount(dom.root, { params: { reg } });
  await flush();
  const q = (s) => dom.root.querySelector(s);
  const drop = async () => { q('#s-file').files = [xlsxFile('setup.xlsx', ROWS)]; fire(q('#s-file'), 'change'); await flush(); };
  const check = async () => { q('#s-check').click(); await flush(); };
  const commits = () => dom.calls.filter(([a]) => a === 'ar.import.commit').length;
  return { dom, q, drop, check, commits };
}

test('an empty OPD register warns at once and names its own settings page', async (t) => {
  const p = await open(t, { reg: 'OPD_OFC', caps: ['ar.import', 'admin'] });
  const box = p.q('#s-empty');
  assert.ok(visible(box));
  assert.ok(box.textContent.includes(EMPTY) && box.textContent.includes(AFTER));
  assert.ok(box.querySelector('a[href="#/ar/OPD_OFC/settings"]'));
  assert.ok(box.textContent.includes('ตั้งค่าลูกหนี้ OPD จ่ายตรง'));
  const v = await open(t, { reg: 'OPD_OFC' });
  assert.equal(v.q('#s-empty').querySelector('a'), null, 'no link without the admin cap');
});

test('an empty OPD register imports only after the tick, and a new check asks again', async (t) => {
  const p = await open(t, { cases: [0, 0, 0, 1] });
  await p.drop();
  await p.check();
  assert.ok(visible(p.q('#s-empty-ok')));
  assert.equal(p.q('#s-go').disabled, true);
  p.q('#s-go').click();
  await flush();
  assert.equal(p.commits(), 0);
  p.q('#s-empty-ok').click();
  assert.equal(p.q('#s-go').disabled, false);
  p.q('#s-cancel').click();
  await flush();
  await p.check();
  assert.equal(p.q('#s-empty-ok').checked, false);
  assert.equal(p.q('#s-go').disabled, true);
  p.q('#s-empty-ok').click();
  p.q('#s-go').click();
  await flush();
  assert.equal(p.commits(), 1);
  assert.equal(visible(p.q('#s-empty')), false, 'the register holds cases now');
});

test('an OPD register with cases has no warning and no box', async (t) => {
  const p = await open(t, { cases: [4] });
  assert.equal(visible(p.q('#s-empty')), false);
  await p.drop();
  await p.check();
  assert.equal(visible(p.q('#s-empty-ok')), false);
  assert.equal(p.q('#s-go').disabled, false);
  p.q('#s-go').click();
  await flush();
  assert.equal(p.commits(), 1);
});

test('an OPD case count that cannot be read counts as empty; the check reads it again', async (t) => {
  // the first ar.meta fails: the page says the count is unknown (MAPPING failing too, the check asks for a refresh as before)
  const p = await open(t, { cases: [null, null] });
  assert.ok(p.q('#s-empty').textContent.includes(UNKNOWN));
  const q = await open(t, { cases: [0, 2] });
  await q.drop();
  await q.check();
  assert.equal(visible(q.q('#s-empty')), false);
  assert.equal(q.q('#s-go').disabled, false);
});
