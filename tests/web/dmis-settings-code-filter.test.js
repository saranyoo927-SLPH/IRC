// Search and filter of the รหัสไม่ชดเชย table (#/dmis/settings): mount() in the fake DOM with a fake backend.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush } from '../helpers/fake-dom.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { mount, matchCode } = await import('../../web/js/views/dmis-settings.js');

const CODES = () => [
  { code: 'TB104', description: 'ข้อมูลบริการซ้ำ', fixable: 'N' },
  { code: 'ERR006', description: 'ไม่พบสิทธิ', fixable: 'Y' },
  { code: 'ERR010', description: 'บันทึกซ้ำ', fixable: 'Y' },
];

async function openPage(codes = CODES()) {
  const dom = installDom({
    caps: ['admin'],
    api: async (action, p) => {
      if (action === 'dmis.assignees') return [];
      if (action === 'dmis.settings.get') return { hcode: '10000', funds: [], codes, cellCount: 1, cellLimit: 10 };
      if (action === 'dmis.settings.saveCode') { Object.assign(codes.find((c) => c.code === p.code), p); return p; }
      throw new Error(`fake api: no answer for ${action}`);
    },
  });
  await mount(dom.root);
  await flush();
  return dom;
}

const shown = (dom) => dom.root.querySelectorAll('.code-row').filter((tr) => !tr.hidden).map((tr) => tr.dataset.code);
const type = (dom, v) => { const el = dom.root.querySelector('#s-code-q'); el.value = v; fire(el, 'input'); };
const pick = (dom, v) => { const el = dom.root.querySelector('#s-code-fix'); el.value = v; fire(el, 'change'); };
const count = (dom) => dom.root.querySelector('#s-code-count').textContent;

test('matchCode: code or description, any case, with the fixable filter', () => {
  const c = CODES()[1];
  assert.equal(matchCode(c, { q: '', fix: '' }), true);
  assert.equal(matchCode(c, { q: ' err006 ', fix: '' }), true);
  assert.equal(matchCode(c, { q: 'สิทธิ', fix: 'Y' }), true);
  assert.equal(matchCode(c, { q: 'สิทธิ', fix: 'N' }), false);
  assert.equal(matchCode({ code: 'X1', description: null }, { q: '', fix: 'Y' }), true, 'a blank flag counts as fixable, like the checkbox');
});

test('typing and choosing narrow the rows and the count', async () => {
  const dom = await openPage();
  try {
    assert.deepEqual(shown(dom), ['TB104', 'ERR006', 'ERR010']);
    assert.equal(count(dom), 'แสดง 3 จาก 3 รหัส');
    type(dom, 'ซ้ำ');
    assert.deepEqual(shown(dom), ['TB104', 'ERR010']);
    pick(dom, 'Y');
    assert.deepEqual(shown(dom), ['ERR010']);
    assert.equal(count(dom), 'แสดง 1 จาก 3 รหัส');
  } finally { dom.uninstall(); }
});

test('no match says so', async () => {
  const dom = await openPage();
  try {
    type(dom, 'ZZZ');
    assert.deepEqual(shown(dom), []);
    assert.equal(count(dom), 'ไม่พบรหัสที่ตรงกับเงื่อนไข');
  } finally { dom.uninstall(); }
});

test('the search stays after a row is saved', async () => {
  const dom = await openPage();
  try {
    type(dom, 'ERR006');
    const tr = dom.root.querySelectorAll('.code-row').find((r) => r.dataset.code === 'ERR006');
    tr.querySelector('[data-f=fixable]').checked = false;
    fire(tr.querySelector('.code-save'), 'click');
    await flush();
    assert.equal(dom.calls.find(([a]) => a === 'dmis.settings.saveCode')[1].fixable, 'N');
    assert.equal(dom.root.querySelector('#s-code-q').value, 'ERR006');
    assert.deepEqual(shown(dom), ['ERR006']);
    pick(dom, 'Y');
    assert.deepEqual(shown(dom), [], 'the filter reads the saved value');
  } finally { dom.uninstall(); }
});

test('the description is text, not a field, and a save sends it unchanged', async () => {
  const dom = await openPage();
  try {
    const tr = dom.root.querySelectorAll('.code-row').find((r) => r.dataset.code === 'ERR006');
    assert.equal(tr.querySelector('[data-f=description]'), null);
    assert.equal(tr.querySelector('.code-desc').textContent, 'ไม่พบสิทธิ');
    fire(tr.querySelector('.code-save'), 'click');
    await flush();
    assert.deepEqual(dom.calls.find(([a]) => a === 'dmis.settings.saveCode')[1], { code: 'ERR006', description: 'ไม่พบสิทธิ', fixable: 'Y' });
  } finally { dom.uninstall(); }
});

test('no codes yet: no search bar', async () => {
  const dom = await openPage([]);
  try { assert.equal(dom.root.querySelector('#s-code-q'), null); } finally { dom.uninstall(); }
});
