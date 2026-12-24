import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { mount } = await import('../../web/js/views/ar-opd-rep.js');
const { ownTemplatesFailed } = await import('../../web/js/ar/borrow.js');

// Synthetic visits only: HN starts with 99, no 13-digit numbers.
const ROWS = [['HN', 'วันที่', 'เวลา', 'งวด', 'ชดเชย'], ['990001', '2026-11-05', '08:30', 'R1', 100]];
const OTHER = { name: 'แม่แบบ REP', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { col: 'งวด' }, comp: ['ชดเชย'], cr: [] } };

// Shaped like an NHSO OP STM: a summary sheet first, then three detail sheets with one header (not on the first row).
const HEAD = ['REP', 'HN', 'วันเข้ารักษา', 'ยอดชดเชยทั้งสิ้น'];
const STM_SHEETS = {
  ' รายงานพึงรับ ': [['ข้อมูลปกติ'], [], ['ประเภท', 'จำนวน REP ที่ส่ง', 'จ่ายชดเชย'], ['ผู้ป่วยนอก', 2, 150]],
  'รายละเอียด(ข้อมูลปกติ) 1 OP': [['ข้อมูลปกติ'], [], HEAD, ['R1', '990001', '05/11/2026 08:30:00', 100], ['R1', '990002', '06/11/2026 09:00:00', 50]],
  'รายละเอียด(ข้อมูลอุทธรณ์) OP': [['ข้อมูลอุทธรณ์'], [], HEAD, ['R1', '990001', '05/11/2026 08:30:00', 30], ['R2', '990003', '07/11/2026 10:00:00', 20]],
  'รายละเอียด (ผู้พิการ D1) OP': [['ข้อมูลปกติ (ผู้พิการ D1)'], [], HEAD, ['R1', '990004', '08/11/2026 11:00:00', 198]],
};
const STM_TPL = { name: 'STM OP UC', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันเข้ารักษา', time: 'วันเข้ารักษา' }, ref: { col: 'REP' }, comp: ['ยอดชดเชยทั้งสิ้น'], cr: [] } };

// OPD_UC page; `list` answers the own register's template list (a function may throw), the other registers hold OTHER.
// `sent` collects the import calls; `preview` answers ar.import.preview.
async function mountRep(t, { list, save = async () => ({}), file = () => xlsxFile('rep.xlsx', ROWS), preview = {} }) {
  const sent = { begin: [], rows: [] };
  const api = async (action, p) => {
    if (action === 'ar.meta') return { payers: ['UC'] };
    if (action === 'ar.imports.list') return { imports: [] };
    if (action === 'ar.templates.list') return p.reg === 'OPD_UC' ? list() : { templates: p.reg === 'OPD_OFC' ? [OTHER] : [] };
    if (action === 'ar.templates.save') return save(p);
    if (action === 'ar.import.begin') { sent.begin.push(p); return { importId: 'I1' }; }
    if (action === 'ar.import.chunk') { sent.rows.push(...p.rows); return {}; }
    if (action === 'ar.import.preview') return { refs: [], matched: { n: 0, comp: 0, cr: 0 }, notFoundTotal: 0, notFound: [], ...preview };
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api });
  t.after(() => dom.uninstall());
  await mount(dom.root, { params: { reg: 'OPD_UC' } });
  await flush();
  const drop = async () => {
    const input = dom.root.querySelector('#r-file');
    input.files = [file()];
    fire(input, 'change');
    await flush();
  };
  return { dom, drop, sent, q: (s) => dom.root.querySelector(s) };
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

test('an STM file opens on its first detail sheet with an HN column, not the summary sheet before it', async (t) => {
  const p = await mountRep(t, { list: async () => ({ templates: [] }), file: () => xlsxFile('STM.xls', STM_SHEETS) });
  await p.drop();
  assert.equal(p.q('#t-sheet').value, 'รายละเอียด(ข้อมูลปกติ) 1 OP');
  assert.equal(p.q('#t-hrow').value, '3');
  assert.equal(p.q('#t-hn').value, 'HN', 'the HN field lists the detail sheet\'s columns');
});

test('a template that fits the three detail sheets is used without a choice and reads them as one import', async (t) => {
  const p = await mountRep(t, {
    list: async () => ({ templates: [STM_TPL] }), file: () => xlsxFile('STM.xls', STM_SHEETS),
    preview: { ambiguous: { n: 1, rows: [3] } },
  });
  await p.drop();
  assert.equal(p.q('#r-tpl'), null, 'one template on three sheets is one candidate, not three alike');
  assert.match(p.q('#r-msg').textContent, /ใช้แม่แบบ "STM OP UC"/);
  fire(p.q('#t-form'), 'submit');
  await flush();
  const rows = p.q('#r-rows').textContent;
  assert.match(rows, /อ่าน 3 ชีตที่หัวคอลัมน์ตรงกัน/);
  assert.match(rows, /ซ้ำในรอบนี้ 1 แถว \(ไม่ส่ง\): ชีต รายละเอียด\(ข้อมูลอุทธรณ์\) OP แถวที่ 4/);
  p.q('#r-check').click();
  await flush();
  assert.equal(p.sent.begin.length, 1, 'one import for the whole file');
  assert.equal(p.sent.begin[0].rowCount, 4);
  assert.deepEqual(p.sent.rows.map((r) => r.comp), [100, 50, 20, 198]);
  // backend position 3 (1-based into the rows sent) is the appeal sheet's row 5
  assert.match(p.q('#r-preview').textContent, /ชีต รายละเอียด\(ข้อมูลอุทธรณ์\) OP แถวที่ 5/);
});
