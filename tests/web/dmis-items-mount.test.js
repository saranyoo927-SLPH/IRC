// mount() of the DMIS individual report (#/dmis/<fund>/items) in the fake DOM (tests/helpers/fake-dom.js), with a fake
// backend: the รายการ box gets its suggestions from dmis.itemNames and sends what was typed with ค้นหา.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush } from '../helpers/fake-dom.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const { mount } = await import('../../web/js/views/dmis-items.js');

const ITEMS = { rows: [], total: 0, page: 1, pageSize: 100 };

async function openPage(itemNames) {
  const dom = installDom({
    caps: ['view.individual'],
    api: async (action) => {
      if (action === 'dmis.items') return ITEMS;
      if (action === 'dmis.codes') return { codes: [] };
      if (action === 'dmis.itemNames') return itemNames();
      throw new Error(`fake api: no answer for ${action}`);
    },
  });
  await mount(dom.root, { params: { fund: 'DMTB' } });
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

test('names that fail to load leave no suggestions and no toast', async () => {
  const dom = await openPage(() => { throw new Error('down'); });
  try {
    assert.equal(dom.root.querySelectorAll('#i-item-list option').length, 0);
    assert.deepEqual(dom.toasts(), []);
    await search(dom, 'ยา');
    assert.equal(lastItemsCall(dom).item, 'ยา');
  } finally { dom.uninstall(); }
});
