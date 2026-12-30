// mount() of the DMIS individual report (#/dmis/<fund>/items) in the fake DOM (tests/helpers/fake-dom.js), with a fake
// backend: the รายการ box gets its suggestions from dmis.itemNames and sends what was typed with ค้นหา.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, fire, flush } from '../helpers/fake-dom.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { mount } = await import('../../web/js/views/dmis-items.js');

const { currentFyBE } = await import('../../web/js/format.js');

const ITEMS = { rows: [], total: 0, page: 1, pageSize: 100 };

async function openPage(itemNames, { query } = {}) {
  const dom = installDom({
    caps: ['view.individual'],
    api: async (action) => {
      if (action === 'dmis.items') return ITEMS;
      if (action === 'dmis.codes') return { codes: [] };
      if (action === 'dmis.itemNames') return itemNames();
      throw new Error(`fake api: no answer for ${action}`);
    },
  });
  await mount(dom.root, { params: { fund: 'DMTB' }, query });
  await flush();
  return dom;
}

const lastItemsCall = (dom) => dom.calls.filter(([a]) => a === 'dmis.items').at(-1)[1];
const search = async (dom, text) => {
  dom.root.querySelector('#i-item').value = text;
  fire(dom.root.querySelector('#i-form'), 'submit');
  await flush();
};

test('item names fill the suggestions; รายการ goes with ค้นหา', async () => {
  const dom = await openPage(() => ({ names: ['ค่ายา', 'ตรวจเสมหะ AFB'] }));
  try {
    assert.ok(dom.calls.some(([a, p]) => a === 'dmis.itemNames' && p.fund === 'DMTB'));
    const box = dom.root.querySelector('#i-item');
    assert.equal(box.getAttribute('list'), 'i-item-list');
    assert.equal(box.getAttribute('maxlength'), '100');
    assert.deepEqual(dom.root.querySelectorAll('#i-item-list option').map((o) => o.getAttribute('value')), ['ค่ายา', 'ตรวจเสมหะ AFB']);
    await search(dom, '  ค่ายา ');
    const p = lastItemsCall(dom);
    assert.equal(p.item, 'ค่ายา');
    assert.equal(p.page, 1);
  } finally { dom.uninstall(); }
});

test('the two service-date boxes wrap as one pair', async () => {
  const dom = await openPage(() => ({ names: [] }));
  try {
    const pair = dom.root.querySelector('#i-from').closest('.field-pair');
    assert.ok(pair, 'ตั้งแต่ is in a .field-pair');
    assert.equal(dom.root.querySelector('#i-to').closest('.field-pair'), pair);
  } finally { dom.uninstall(); }
});

test('รายการ sits after สิทธิ and before วันรับบริการ ตั้งแต่', async () => {
  const dom = await openPage(() => ({ names: [] }));
  try {
    assert.deepEqual(dom.root.querySelectorAll('#i-form label').map((l) => l.textContent),
      ['ปีงบ', 'เลข REP', 'สถานะ', 'รหัส', 'สิทธิ', 'รายการ', 'วันรับบริการ ตั้งแต่', 'ถึง', 'ค้นหา PID / Trans ID']);
  } finally { dom.uninstall(); }
});

test('the date pair may still wrap inside itself (a 320px phone)', () => {
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  const rule = css.match(/\.filters \.field-pair \{([^}]*)\}/);
  assert.ok(rule, '.filters .field-pair rule');
  assert.match(rule[1], /flex-wrap:\s*wrap/);
});

test('names that fail to load leave no suggestions and no toast', async () => {
  const dom = await openPage(() => { throw new Error('down'); });
  try {
    assert.equal(dom.root.querySelectorAll('#i-item-list option').length, 0);
    assert.deepEqual(dom.toasts(), []);
    await search(dom, 'ยา');
    assert.equal(lastItemsCall(dom).item, 'ยา');
  } finally { dom.uninstall(); }
});

test('ปีงบ starts at the top bar year, goes with ค้นหา, and ทุกปีงบ sends none', async () => {
  const dom = await openPage(() => ({ names: [] }));
  try {
    const fy = String(currentFyBE());
    const box = dom.root.querySelector('#i-fy');
    assert.deepEqual(box.querySelectorAll('option').map((o) => o.textContent)[0], 'ทุกปีงบ');
    assert.equal(lastItemsCall(dom).fy, fy);
    assert.ok(dom.root.querySelector('#i-list').textContent.includes('ไม่พบรายการในปีงบ ' + fy));
    box.value = '';
    await search(dom, '');
    assert.equal(lastItemsCall(dom).fy, '');
    assert.ok(dom.root.querySelector('#i-list').textContent.includes('ยังไม่มีข้อมูล'));
    box.value = '2569';
    await search(dom, '');
    assert.equal(lastItemsCall(dom).fy, '2569');
  } finally { dom.uninstall(); }
});

test('a Trans ID from the search box is looked up in every year', async () => {
  const dom = await openPage(() => ({ names: [] }), { query: { trans: '990000000001' } });
  try {
    assert.deepEqual([lastItemsCall(dom).fy, lastItemsCall(dom).q], ['', '990000000001']);
  } finally { dom.uninstall(); }
});
