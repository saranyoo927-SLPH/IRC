import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { mount } = await import('../../web/js/views/ar-opd-rep.js');
const { OWN_TEMPLATES_FAILED } = await import('../../web/js/ar/borrow.js');

// Synthetic visits only: HN starts with 99, no 13-digit numbers.
const ROWS = [['HN', 'วันที่', 'เวลา', 'งวด', 'ชดเชย'], ['990001', '2026-11-05', '08:30', 'R1', 100]];
const OTHER = { name: 'แม่แบบ REP', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { col: 'งวด' }, comp: ['ชดเชย'], cr: [] } };

// OPD_UC page; `list` answers the own register's template list (a function may throw), the other registers hold OTHER.
async function mountRep(t, { list, save = async () => ({}) }) {
  let dom;
  const api = async (action, p) => {
    if (action === 'ar.meta') return { payers: ['UC'] };
    if (action === 'ar.imports.list') return { imports: [] };
    if (action === 'ar.templates.list') return p.reg === 'OPD_UC' ? list() : { templates: p.reg === 'OPD_OFC' ? [OTHER] : [] };
    if (action === 'ar.templates.save') return save(p);
    throw new Error(`unexpected ${action}`);
  };
  dom = installDom({ api });
  t.after(() => dom.uninstall());
  await mount(dom.root, { params: { reg: 'OPD_UC' } });
  await flush();
  const drop = async () => {
    const input = dom.root.querySelector('#r-file');
    input.files = [xlsxFile('rep.xlsx', ROWS)];
    fire(input, 'change');
    await flush();
  };
  return { dom, drop, q: (s) => dom.root.querySelector(s) };
}

test('the REP page says the own templates failed to load instead of "no template fits"', async (t) => {
  const p = await mountRep(t, { list: () => { throw new Error('down'); } });
  await p.drop();
  assert.equal(p.q('#r-msg').textContent, OWN_TEMPLATES_FAILED);
});

test('the REP page disables the borrowed select while the copy is saved and enables it again when the save fails', async (t) => {
  let release;
  const held = new Promise((r) => { release = r; });
  let fail = true;
  const p = await mountRep(t, {
    list: async () => ({ templates: [] }),
    save: async () => { await held; if (fail) throw new Error('บันทึกไม่ได้'); return {}; },
  });
  await p.drop();
  const sel = () => p.q('#r-tpl');
  assert.ok(sel(), 'the borrowed select is offered');
  assert.equal(sel().disabled, false);
  sel().value = '0';
  fire(sel(), 'change');
  await flush();
  assert.equal(sel().disabled, true, 'disabled while the copy is saved');
  release();
  await flush();
  assert.equal(sel().disabled, false, 'enabled again after the save failed');
  fail = false;
});
