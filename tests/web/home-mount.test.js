import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, flush } from '../helpers/fake-dom.js';

const { mount, HOME_SECTIONS } = await import('../../web/js/views/home.js');

// Mounts the home page with home.summary held until release() is called.
async function mountHeld(t, query = {}) {
  let release;
  const held = new Promise((r) => { release = r; });
  const dom = installDom({ api: async (action) => { if (action === 'home.summary') { await held; return { cards: {} }; } throw new Error(`unexpected ${action}`); }, caps: null });
  t.after(() => dom.uninstall());
  const done = mount(dom.root, { query });
  await flush();
  const shape = () => dom.root.querySelectorAll('#home-sections > section').map((s) => [
    s.querySelector('h2.sec-head').textContent, s.querySelectorAll('.home-grid > .card').length]);
  return { dom, shape, release: async () => { release(); await done; await flush(); } };
}

test('while the numbers load, the home page already shows its sections, one placeholder card per module', async (t) => {
  const p = await mountHeld(t);
  const want = HOME_SECTIONS.map((s) => [s.title, s.codes.length]);
  assert.equal(p.dom.root.querySelector('#home-sections').getAttribute('aria-busy'), 'true');
  assert.deepEqual(p.shape(), want, 'skeleton has the loaded page shape');
  assert.equal(p.dom.root.querySelectorAll('#home-sections .skeleton').length > 0, true);
  await p.release();
  assert.equal(p.dom.root.querySelector('#home-sections').hasAttribute('aria-busy'), false);
  assert.deepEqual(p.shape(), want, 'the loaded page keeps the same sections and card counts');
  assert.equal(p.dom.root.querySelectorAll('#home-sections .skeleton').length, 0);
});

test('a search in the address already narrows the loading placeholders', async (t) => {
  const p = await mountHeld(t, { q: 'ลูกหนี้' });
  assert.deepEqual(p.shape(), [['ลูกหนี้และชาร์ตผู้ป่วยใน', 1]]);
  await p.release();
  assert.deepEqual(p.shape(), [['ลูกหนี้และชาร์ตผู้ป่วยใน', 1]]);
});
