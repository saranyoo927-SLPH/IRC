import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { mount } = await import('../../web/js/views/ar-opd-rep.js');
const { ownTemplatesFailed } = await import('../../web/js/ar/borrow.js');

// Synthetic visits only: HN starts with 99, no 13-digit numbers.
const ROWS = [['HN', 'วันที่', 'เวลา', 'งวด', 'ชดเชย'], ['990001', '2026-11-05', '08:30', 'R1', 100]];
const OTHER = { name: 'แม่แบบ REP', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { col: 'งวด' }, comp: ['ชดเชย'], cr: [] } };

// OPD_UC page; `list` answers the own register's template list (a function may throw), the other registers hold OTHER.
async function mountRep(t, { list, save = async () => ({}) }) {
  const api = async (action, p) => {
    if (action === 'ar.meta') return { payers: ['UC'] };
    if (action === 'ar.imports.list') return { imports: [] };
    if (action === 'ar.templates.list') return p.reg === 'OPD_UC' ? list() : { templates: p.reg === 'OPD_OFC' ? [OTHER] : [] };
    if (action === 'ar.templates.save') return save(p);
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api });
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
  assert.equal(p.q('#r-msg').textContent, ownTemplatesFailed('OPD_UC'));
  assert.equal(p.q('#r-tpl'), null, 'no borrowed select: whether an own template fits is not known');
});

test('the REP page disables the borrowed select while the copy is saved and enables it again when the save fails', async (t) => {
  let release;
  const held = new Promise((r) => { release = r; });
  const p = await mountRep(t, {
    list: async () => ({ templates: [] }),
    save: async () => { await held; throw new Error('บันทึกไม่ได้'); },
  });
  await p.drop();
  const sel = () => p.q('#r-tpl');
  assert.ok(sel(), 'the borrowed select is offered');
  assert.match(sel().textContent, /จากทะเบียน OPD จ่ายตรง/);
  assert.equal(sel().disabled, false);
  sel().value = '0';
  fire(sel(), 'change');
  await flush();
  assert.equal(sel().disabled, true, 'disabled while the copy is saved');
  release();
  await flush();
  assert.equal(sel().disabled, false, 'enabled again after the save failed');
});

test('the REP page removes the borrowed select once the copy is saved', async (t) => {
  const saves = [];
  const p = await mountRep(t, { list: async () => ({ templates: [] }), save: async (x) => { saves.push(x); return {}; } });
  await p.drop();
  const sel = p.q('#r-tpl');
  sel.value = '0';
  fire(sel, 'change');
  await flush();
  assert.equal(p.q('#r-tpl'), null);
  assert.equal(saves.length, 1);
});
