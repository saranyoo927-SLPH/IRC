import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { mount } = await import('../../web/js/views/ar-rep.js');

// Synthetic rows only: AN starts with 99, no 13-digit numbers.
const ROWS = [['AN', 'ยอดชดเชยทั้งสิ้น'], ['990000001', 1200], ['990000002', 800]];
const UC_IP = { name: 'UC IP Statement', payer: 'UC', spec: { an: 'AN', ref: { fixed: true }, comp: ['ยอดชดเชยทั้งสิ้น'], cr: [] } };

// The IPD REP page with one file read through the UC IP Statement template (its เลขงวด is typed by hand).
async function mountWithFile(t) {
  const api = async (action) => {
    if (action === 'ar.meta') return { payers: ['UC'] };
    if (action === 'ar.imports.list') return { imports: [] };
    if (action === 'ar.templates.list') return { templates: [UC_IP] };
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api });
  t.after(() => dom.uninstall());
  await mount(dom.root, { params: { reg: 'IPD' } });
  await flush();
  const input = dom.root.querySelector('#r-file');
  input.files = [xlsxFile('stm.xlsx', ROWS)];
  fire(input, 'change');
  await flush();
  return { dom, q: (s) => dom.root.querySelector(s), read: async () => { fire(dom.root.querySelector('#r-map'), 'submit'); await flush(); } };
}

test('"พิมพ์เอง" with an empty เลขงวด asks for it and reads nothing, as the OPD REP page does', async (t) => {
  const p = await mountWithFile(t);
  assert.equal(p.q('#m-mode').value, 'fixed');
  await p.read();
  assert.deepEqual(p.dom.toasts(), ['กรุณาพิมพ์เลขงวด']);
  assert.equal(p.q('#r-rows').innerHTML, '', 'no "0 แถว" preview');
  assert.equal(p.q('#r-act').hidden, true);
});

test('a typed เลขงวด reads every row under it', async (t) => {
  const p = await mountWithFile(t);
  p.q('#m-fixed').value = '12/69';
  await p.read();
  assert.deepEqual(p.dom.toasts(), []);
  assert.match(p.q('#r-rows').textContent, /2 แถว/);
  assert.equal(p.q('#r-act').hidden, false);
});
