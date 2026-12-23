import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { mountSetupFiles } = await import('../../web/js/ar/setup-files.js');
const { ownTemplatesFailed } = await import('../../web/js/ar/borrow.js');

// Synthetic visits only: HN starts with 99, no 13-digit numbers.
const ROWS = [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้', 'ยอดสุทธิ'], ['990001', '2026-11-05', '08:30', 'UC ใน จังหวัด', 100, 90]];
const spec = (col) => ({ type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col } });
const GROSS = { name: 'ภาระหนี้', payer: '', spec: spec('ภาระหนี้') };
const NET = { name: 'ยอดสุทธิ', payer: '', spec: spec('ยอดสุทธิ') };
const FAILED = 'ทำรายการไม่สำเร็จ';

// The file list of OPD_UC mounted in a page: `own` are its templates, `others` those of the other OPD registers.
// beforeChange rejects while `s.fail` is set.
function mountList(t, { own = [GROSS], others = {}, msg = true } = {}) {
  const dom = installDom();
  t.after(() => dom.uninstall());
  dom.root.innerHTML = '<div id="s-box"></div><p id="s-msg"></p>';
  const templates = { OPD_UC: [...own], ...others };
  const saves = [];
  const api = async (action, p) => {
    if (action === 'ar.templates.list' && s.failList && p.reg === 'OPD_UC') { s.failList = false; throw new Error('down'); }
    if (action === 'ar.templates.list') return { templates: templates[p.reg] || [] };
    if (action === 'ar.templates.save') { saves.push(p); templates[p.reg] = [...(templates[p.reg] || []), { name: p.name, payer: p.payer, spec: p.spec }]; return {}; }
    throw new Error(`unexpected ${action}`);
  };
  const box = dom.root.querySelector('#s-box'), msgEl = msg ? dom.root.querySelector('#s-msg') : undefined;
  const s = { dom, box, msgEl, fail: false, failList: false, saves };
  s.list = mountSetupFiles(box, {
    api, reg: 'OPD_UC', hint: 'คำแนะนำ', msgEl,
    beforeChange: async () => { if (s.fail) throw new Error('ยกเลิกการนำเข้าไม่สำเร็จ'); },
  });
  s.drop = (...files) => { fire(box.querySelector('#s-drop'), 'drop', { dataTransfer: { files } }); return flush(); };
  s.names = () => s.list.files().map((f) => f.name);
  return s;
}

// The rejections nobody handled while `fn` ran and the page settled.
async function unhandled(fn) {
  const seen = [];
  const on = (e) => seen.push(e);
  process.on('unhandledRejection', on);
  try { await fn(); await flush(); } finally { process.off('unhandledRejection', on); }
  return seen;
}

test('mountSetupFiles puts the message line right under the drop box, above the file list', (t) => {
  const s = mountList(t);
  assert.equal(s.box.querySelector('#s-drop').nextElementSibling?.id, 's-msg');
  assert.deepEqual(s.box.children.map((e) => e.id), ['s-drop', 's-msg', 's-files', 's-mapbox']);
});

test('mountSetupFiles without a message line places none and still reads files', async (t) => {
  const s = mountList(t, { msg: false });
  assert.deepEqual(s.box.children.map((e) => e.id), ['s-drop', 's-files', 's-mapbox']);
  assert.deepEqual(await unhandled(() => s.drop(xlsxFile('a.xlsx', ROWS))), []);
  assert.deepEqual(s.names(), ['a.xlsx']);
});

test('files() returns a copy: changing it leaves the file list as it was', async (t) => {
  const s = mountList(t);
  await s.drop(xlsxFile('a.xlsx', ROWS));
  const got = s.list.files();
  got.length = 0; got.push({ name: 'x.xlsx' });
  assert.deepEqual(s.names(), ['a.xlsx']);
  assert.equal(s.list.ready().length, 1);
});

test('a failing beforeChange on dropped files: nothing changes, the list is not left busy, the line says so', async (t) => {
  const s = mountList(t);
  await s.drop(xlsxFile('a.xlsx', ROWS));
  s.fail = true;
  assert.deepEqual(await unhandled(() => s.drop(xlsxFile('b.xlsx', ROWS))), []);
  assert.equal(s.list.busy(), false);
  assert.equal(s.msgEl.textContent, FAILED);
  assert.deepEqual(s.names(), ['a.xlsx']);
  assert.match(s.box.querySelector('#s-files').textContent, /a\.xlsx/);
  // the list takes files again
  s.fail = false;
  await s.drop(xlsxFile('b.xlsx', ROWS));
  assert.deepEqual(s.names(), ['b.xlsx']);
  assert.equal(s.msgEl.textContent, '');
});

test('a failing beforeChange on a picked template: the file keeps no template and the select shows that', async (t) => {
  const s = mountList(t, { own: [GROSS, NET] }); // two templates fit: the clerk picks
  await s.drop(xlsxFile('a.xlsx', ROWS));
  const sel = () => s.box.querySelector('.ar-file-pick');
  assert.equal(s.list.files()[0].use, undefined);
  s.fail = true;
  sel().value = '0';
  assert.deepEqual(await unhandled(() => fire(sel(), 'change')), []);
  assert.equal(s.list.files()[0].use, undefined);
  assert.equal(sel().value, '');
  assert.equal(s.msgEl.textContent, FAILED);
  assert.equal(s.list.busy(), false);
  // a pick that goes through still uses the template
  s.fail = false;
  sel().value = '1';
  fire(sel(), 'change'); await flush();
  assert.equal(s.list.files()[0].use.name, NET.name);
});

test('a failing beforeChange on a borrowed template: the file keeps no template, the list is not left busy', async (t) => {
  const s = mountList(t, { own: [], others: { OPD_OFC: [GROSS] } });
  await s.drop(xlsxFile('a.xlsx', ROWS));
  const sel = s.box.querySelector('.ar-file-pick');
  assert.match(sel.textContent, /จากทะเบียน OPD จ่ายตรง/);
  s.fail = true;
  sel.value = '0';
  assert.deepEqual(await unhandled(() => fire(sel, 'change')), []);
  assert.equal(s.list.files()[0].use, undefined);
  assert.equal(s.msgEl.textContent, FAILED);
  assert.equal(s.list.busy(), false);
});

test('a borrowed template copied before a failed change is this register\'s own: no second copy', async (t) => {
  const s = mountList(t, { own: [], others: { OPD_OFC: [GROSS] } });
  await s.drop(xlsxFile('a.xlsx', ROWS));
  const sel = s.box.querySelector('.ar-file-pick');
  s.fail = true;
  sel.value = '0';
  assert.deepEqual(await unhandled(() => fire(sel, 'change')), []);
  assert.equal(s.saves.length, 1);
  const f = s.list.files()[0];
  assert.equal(f.use, undefined);
  assert.deepEqual(f.borrowed, []);
  assert.deepEqual(f.candidates.map((c) => c.name), [GROSS.name]);
  // the copy is an ordinary template that fits, not a fixed-amount one: the waiting text does not say so
  const li = s.box.querySelector('#s-files').textContent;
  assert.match(li, /เลือกแม่แบบ/);
  assert.doesNotMatch(li, /ยอดคงที่/);
  s.fail = false;
  const sel2 = s.box.querySelector('.ar-file-pick');
  assert.doesNotMatch(sel2.textContent, /จากทะเบียน/);
  sel2.value = '0';
  assert.deepEqual(await unhandled(() => fire(sel2, 'change')), []);
  assert.equal(s.saves.length, 1);
  assert.equal(s.list.files()[0].use.name, GROSS.name);
});

test('a borrowed template copied before a failed change is offered to no other file either: still one copy', async (t) => {
  const s = mountList(t, { own: [], others: { OPD_OFC: [GROSS] } });
  await s.drop(xlsxFile('a.xlsx', ROWS), xlsxFile('b.xlsx', ROWS));
  const selOf = (i) => s.box.querySelectorAll('.ar-file-pick')[i];
  assert.match(selOf(1).textContent, /จากทะเบียน/);
  s.fail = true;
  selOf(0).value = '0';
  assert.deepEqual(await unhandled(() => fire(selOf(0), 'change')), []);
  assert.equal(s.saves.length, 1);
  assert.doesNotMatch(selOf(1).textContent, /จากทะเบียน/);
  assert.deepEqual(s.list.files()[1].borrowed, []);
  s.fail = false;
  selOf(1).value = '0';
  assert.deepEqual(await unhandled(() => fire(selOf(1), 'change')), []);
  assert.equal(s.saves.length, 1);
  assert.equal(s.list.files()[1].use.name, GROSS.name);
});

// A file mapped by hand (not saved) that still has two borrowed offers: with a template in use, only 2+ choices draw a select.
async function mapByHandWithTwoOffers(t) {
  const s = mountList(t, { own: [], others: { OPD_OFC: [GROSS, NET] } });
  await s.drop(xlsxFile('a.xlsx', ROWS));
  s.box.querySelector('.ar-file-map').click();
  const form = s.box.querySelector('#t-form');
  form.querySelector('#t-acol').value = 'ภาระหนี้';
  assert.deepEqual(await unhandled(() => fire(form, 'submit')), []);
  const f = s.list.files()[0];
  assert.equal(f.use.name, '', 'mapped by hand, no template saved');
  assert.equal(f.borrowed.length, 2);
  assert.equal(s.box.querySelector('.ar-file-pick').querySelectorAll('option').length, 3);
  return s;
}

test('a hand-mapped file that adopts a borrowed template is offered no borrowed template again: one copy', async (t) => {
  const s = await mapByHandWithTwoOffers(t);
  const sel = s.box.querySelector('.ar-file-pick');
  sel.value = '0';
  assert.deepEqual(await unhandled(() => fire(sel, 'change')), []);
  assert.equal(s.saves.length, 1);
  const f = s.list.files()[0];
  assert.equal(f.use.name, GROSS.name);
  assert.deepEqual(f.borrowed, []);
  assert.deepEqual(f.candidates.map((c) => c.name), [GROSS.name]);
  assert.doesNotMatch(s.box.querySelector('#s-files').textContent, /จากทะเบียน/);
  assert.equal(s.box.querySelector('.ar-file-pick'), null);
});

test('a hand-mapped file whose borrowed pick fails the change keeps its own columns and is offered no borrowed template again', async (t) => {
  const s = await mapByHandWithTwoOffers(t);
  const sel = s.box.querySelector('.ar-file-pick');
  s.fail = true;
  sel.value = '0';
  assert.deepEqual(await unhandled(() => fire(sel, 'change')), []);
  assert.equal(s.saves.length, 1);
  assert.equal(s.msgEl.textContent, FAILED);
  assert.equal(s.list.busy(), false);
  const f = s.list.files()[0];
  assert.equal(f.use.name, '', 'still read with the columns mapped by hand');
  assert.deepEqual(f.borrowed, []);
  assert.deepEqual(f.candidates.map((c) => c.name), [GROSS.name]);
  assert.doesNotMatch(s.box.querySelector('#s-files').textContent, /จากทะเบียน/);
});

test('a hand-mapped file whose borrowed pick failed the change can then pick the copy: still one copy', async (t) => {
  const s = await mapByHandWithTwoOffers(t);
  s.fail = true;
  const sel = s.box.querySelector('.ar-file-pick');
  sel.value = '0';
  assert.deepEqual(await unhandled(() => fire(sel, 'change')), []);
  s.fail = false;
  const sel2 = s.box.querySelector('.ar-file-pick');
  assert.ok(sel2, 'the copy is offered to the file still read by hand');
  assert.doesNotMatch(sel2.textContent, /จากทะเบียน/);
  assert.equal(sel2.value, '', 'no template is in use yet');
  sel2.value = '0';
  assert.deepEqual(await unhandled(() => fire(sel2, 'change')), []);
  assert.equal(s.saves.length, 1);
  assert.equal(s.list.files()[0].use.name, GROSS.name);
});

test('a file mapped by hand still offers the template it was matched to, and picking it saves nothing', async (t) => {
  const s = mountList(t);
  await s.drop(xlsxFile('a.xlsx', ROWS));
  assert.equal(s.list.files()[0].use.name, GROSS.name);
  assert.equal(s.box.querySelector('.ar-file-pick'), null, 'one template, in use: no choice to make');
  s.box.querySelector('.ar-file-map').click();
  assert.deepEqual(await unhandled(() => fire(s.box.querySelector('#t-form'), 'submit')), []);
  assert.equal(s.list.files()[0].use.name, '');
  const sel = s.box.querySelector('.ar-file-pick');
  assert.ok(sel, 'the template is offered again');
  assert.equal(sel.value, '');
  sel.value = '0';
  assert.deepEqual(await unhandled(() => fire(sel, 'change')), []);
  assert.equal(s.list.files()[0].use.name, GROSS.name);
  assert.equal(s.saves.length, 0);
});

test('a file whose columns are saved as a new template shows that template picked, next to the other one that fits', async (t) => {
  const s = mountList(t);
  await s.drop(xlsxFile('a.xlsx', ROWS));
  s.box.querySelector('.ar-file-map').click();
  const form = s.box.querySelector('#t-form');
  form.querySelector('#t-acol').value = 'ยอดสุทธิ';
  form.querySelector('#t-tpl').value = 'ใหม่';
  assert.deepEqual(await unhandled(() => { form.querySelector('#t-save').click(); }), []);
  assert.equal(s.saves.length, 1);
  const f = s.list.files()[0];
  assert.equal(f.use.name, 'ใหม่');
  assert.deepEqual(f.candidates.map((c) => c.name), [GROSS.name, 'ใหม่']);
  const sel = s.box.querySelector('.ar-file-pick');
  assert.ok(sel);
  assert.equal(sel.value, '1', 'the select shows the template in use');
});

test('the fake DOM: the root element has no element siblings and asking does not throw', (t) => {
  const dom = installDom();
  t.after(() => dom.uninstall());
  assert.equal(document.documentElement.nextElementSibling, null);
  assert.equal(document.documentElement.previousElementSibling, null);
});

test('a failing beforeChange on the column form: the error is shown and the list is not left busy', async (t) => {
  const s = mountList(t);
  await s.drop(xlsxFile('a.xlsx', ROWS));
  s.box.querySelector('.ar-file-map').click();
  const form = s.box.querySelector('#t-form');
  assert.ok(form, 'the column form is open');
  s.fail = true;
  assert.deepEqual(await unhandled(() => fire(form, 'submit')), []);
  assert.equal(s.list.busy(), false);
  assert.deepEqual(s.dom.toasts(), ['ยกเลิกการนำเข้าไม่สำเร็จ']);
  assert.equal(s.list.files()[0].use.name, GROSS.name);
});

test('a drop whose own template list fails says so on the line and on each file, and the next drop that loads clears it', async (t) => {
  const s = mountList(t, { others: { OPD_OFC: [GROSS] } });
  s.failList = true; // the own list fails once
  await s.drop(xlsxFile('a.xlsx', ROWS), xlsxFile('b.xlsx', ROWS));
  assert.equal(s.msgEl.textContent, ownTemplatesFailed('OPD_UC'));
  assert.ok(s.list.files().every((f) => f.ownFailed));
  const text = s.box.querySelector('#s-files').textContent;
  assert.equal(text.split('โหลดแม่แบบไม่สำเร็จ').length - 1, 2);
  assert.doesNotMatch(text, /ยังไม่มีแม่แบบที่ตรง/);
  await s.drop(xlsxFile('c.xlsx', ROWS));
  assert.equal(s.msgEl.textContent, '');
  assert.ok(s.list.files().every((f) => !f.ownFailed));
  assert.doesNotMatch(s.box.querySelector('#s-files').textContent, /โหลดแม่แบบไม่สำเร็จ/);
});

test('a template saved from the column form after a failed drop clears the failure badge and the line once the list reloads', async (t) => {
  const s = mountList(t, { others: { OPD_OFC: [GROSS] } });
  s.failList = true; // the own list fails once, at the drop
  await s.drop(xlsxFile('a.xlsx', ROWS), xlsxFile('b.xlsx', ROWS));
  assert.equal(s.msgEl.textContent, ownTemplatesFailed('OPD_UC'));
  s.box.querySelector('.ar-file-map').click();
  const form = s.box.querySelector('#t-form');
  form.querySelector('#t-acol').value = 'ยอดสุทธิ';
  form.querySelector('#t-tpl').value = 'ใหม่';
  form.querySelector('#t-save').click();
  await flush();
  assert.equal(s.saves.length, 1);
  assert.equal(s.msgEl.textContent, '');
  assert.ok(s.list.files().every((f) => !f.ownFailed));
  assert.doesNotMatch(s.box.querySelector('#s-files').textContent, /โหลดแม่แบบไม่สำเร็จ/);
});
