import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';
import { AR_REGS } from '../../web/js/ar/registers.js';

globalThis.location = { hash: '#/', hostname: 'example.org' };

const {
  typedTemplateFormHtml, typedTemplateFromForm, confirmedSpec, vnSampleHtml, vnSamplesOf, skippedRightsHtml, ambiguousHtml,
  opdSetupWarnings, rowErrorsHtml, guessHeaderRow, fileCandidates, visitLabelBE, sheetRowsOf, VN_CONFIRM, crUnplacedHtml,
} = await import('../../web/js/ar/opd-forms.js');
const { opdConflictTableHtml, setupFilesHtml, crTemplateOf, refreshAdopted } = await import('../../web/js/views/ar-opd-setup.js');
const { opdRepRowsHtml, opdNotFoundRows } = await import('../../web/js/views/ar-opd-rep.js');

const KEY = { keyMode: 'hnDateTime', hn: 'HN', date: 'วันที่', time: 'เวลา' };

test('typedTemplateFromForm CR: amount × factor, a fixed amount per row, a column as is', () => {
  const r = typedTemplateFromForm('CR', { ...KEY, amountMode: 'factor', amountCol: 'จำนวน', factor: '3' });
  assert.ok(!r.error);
  assert.deepEqual(r.spec, { type: 'CR', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, amount: { col: 'จำนวน', factor: 3 } });
  assert.deepEqual(typedTemplateFromForm('CR', { ...KEY, amountMode: 'factor', amountCol: 'จำนวน', factor: '2.5' }).spec.amount, { col: 'จำนวน', factor: 2.5 });
  for (const factor of ['0', '-1', 'abc', '', '100001']) {
    const bad = typedTemplateFromForm('CR', { ...KEY, amountMode: 'factor', amountCol: 'จำนวน', factor });
    assert.ok(bad.error, factor);
    assert.equal(bad.spec, null);
  }
  assert.ok(typedTemplateFromForm('CR', { ...KEY, amountMode: 'factor', amountCol: '', factor: '3' }).error);
  assert.deepEqual(typedTemplateFromForm('CR', { ...KEY, amountMode: 'fixed', fixed: '10000' }).spec,
    { type: 'CR', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, amount: { fixed: 10000 } });
  assert.deepEqual(typedTemplateFromForm('CR', { ...KEY, amountMode: 'fixed', fixed: '10,000.50' }).spec.amount, { fixed: 10000.5 });
  for (const fixed of ['0', '', '-5', 'x']) assert.ok(typedTemplateFromForm('CR', { ...KEY, amountMode: 'fixed', fixed }).error, fixed);
  assert.deepEqual(typedTemplateFromForm('CR', { ...KEY, amountMode: 'col', amountCol: 'ราคา' }).spec.amount, { col: 'ราคา', factor: 1 });
  // a CR file may have no time column: the key is HN + date
  assert.deepEqual(typedTemplateFromForm('CR', { ...KEY, time: '', amountMode: 'col', amountCol: 'ราคา' }).spec.key, { hn: 'HN', date: 'วันที่' });
  assert.ok(typedTemplateFromForm('CR', { ...KEY, amountMode: 'nope' }).error);
});

test('typedTemplateFromForm SETUP: VN key, optional columns left out, the right column is required', () => {
  const vn = { keyMode: 'hnVn', hn: 'HN', vn: 'VN', vnCol: 'VN', name: 'ชื่อ', right: 'สิทธิ', amountMode: 'col', amountCol: 'ภาระหนี้' };
  const r = typedTemplateFromForm('SETUP', vn);
  assert.ok(!r.error);
  assert.deepEqual(r.spec, { type: 'SETUP', key: { hn: 'HN', vn: 'VN' }, name: 'ชื่อ', right: 'สิทธิ', amount: { col: 'ภาระหนี้' } });
  assert.ok(typedTemplateFromForm('SETUP', { ...vn, right: '' }).error);
  assert.ok(typedTemplateFromForm('SETUP', { ...vn, vn: '' }).error);
  assert.ok(typedTemplateFromForm('SETUP', { ...vn, hn: '' }).error);
  const parts = typedTemplateFromForm('SETUP', { ...KEY, vnCol: 'VN', name: '', right: 'สิทธิ', amountMode: 'parts', cost: 'ค่ารักษา', discount: 'ส่วนลด', paid: '' });
  assert.deepEqual(parts.spec, {
    type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, vn: 'VN', right: 'สิทธิ', amount: { cost: 'ค่ารักษา', discount: 'ส่วนลด' },
  });
  assert.ok(typedTemplateFromForm('SETUP', { ...KEY, right: 'สิทธิ', amountMode: 'parts', cost: '' }).error);
  assert.ok(typedTemplateFromForm('SETUP', { ...KEY, right: 'สิทธิ', amountMode: 'col', amountCol: '' }).error);
  // a setup file needs a time for every visit: HN + date alone is refused
  assert.ok(typedTemplateFromForm('SETUP', { ...KEY, time: '', right: 'สิทธิ', amountMode: 'col', amountCol: 'ภาระหนี้' }).error);
  assert.ok(typedTemplateFromForm('SETUP', { keyMode: '', right: 'สิทธิ', amountMode: 'col', amountCol: 'ภาระหนี้' }).error);
});

test('typedTemplateFromForm REP and the key-column mode', () => {
  assert.deepEqual(typedTemplateFromForm('REP', { ...KEY, time: '', refMode: 'fileName', comp: ['HC', 'AE'], cr: [] }).spec,
    { type: 'REP', key: { hn: 'HN', date: 'วันที่' }, ref: { fileName: true }, comp: ['HC', 'AE'], cr: [] });
  assert.deepEqual(typedTemplateFromForm('REP', { keyMode: 'col', keyCol: 'คีย์', refMode: 'col', refCol: 'งวด', comp: ['ชดเชย'], cr: ['CR'] }).spec,
    { type: 'REP', key: { col: 'คีย์' }, ref: { col: 'งวด' }, comp: ['ชดเชย'], cr: ['CR'] });
  assert.deepEqual(typedTemplateFromForm('REP', { ...KEY, refMode: 'fixed', comp: ['HC'] }).spec.ref, { fixed: true });
  assert.ok(typedTemplateFromForm('REP', { ...KEY, refMode: 'fileName', comp: [], cr: [] }).error);
  assert.ok(typedTemplateFromForm('REP', { ...KEY, refMode: 'col', refCol: '', comp: ['HC'], cr: [] }).error);
  assert.ok(typedTemplateFromForm('REP', { ...KEY, refMode: 'fileName', comp: Array.from({ length: 11 }, (_, i) => `c${i}`), cr: [] }).error);
  assert.ok(typedTemplateFromForm('REP', { keyMode: 'col', keyCol: '', refMode: 'fileName', comp: ['HC'] }).error);
  assert.ok(typedTemplateFromForm('REP', { ...KEY, hn: 'x'.repeat(81), refMode: 'fileName', comp: ['HC'] }).error);
});

test('confirmedSpec: a VN key needs the ticked sample confirmation', () => {
  const v = { keyMode: 'hnVn', hn: 'HN', vn: 'VN', right: 'สิทธิ', amountMode: 'col', amountCol: 'ภาระหนี้' };
  assert.ok(confirmedSpec('SETUP', v).error);
  assert.deepEqual(confirmedSpec('SETUP', { ...v, vnOk: true }).spec.key, { hn: 'HN', vn: 'VN' });
  assert.ok(confirmedSpec('SETUP', { ...v, keyMode: 'hnDateTime', date: 'วันที่', time: 'เวลา' }).spec);
  assert.ok(confirmedSpec('SETUP', { ...v, right: '', vnOk: true }).error);
});

test('typedTemplateFormHtml: fields per type, the spec preselected, file text escaped', () => {
  const headers = ['HN', 'วันที่', 'เวลา', 'จำนวน', '<b>x</b>', ''];
  const cr = typedTemplateFormHtml('CR', headers, { type: 'CR', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, amount: { col: 'จำนวน', factor: 3 } }, {});
  assert.ok(!cr.includes('<b>x</b>') && cr.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.match(cr, /<option value="จำนวน" selected>/);
  assert.match(cr, /<option value="factor" selected>/);
  assert.match(cr, /id="t-factor"[^>]*value="3"/);
  for (const m of ['col', 'factor', 'fixed']) assert.ok(cr.includes(`value="${m}"`), m);
  assert.ok(!cr.includes('t-payer') && !cr.includes('t-right') && !cr.includes('t-comp'));
  const setup = typedTemplateFormHtml('SETUP', headers, null, {});
  for (const m of ['hnDateTime', 'hnVn', 'col']) assert.ok(setup.includes(`value="${m}"`), m);
  for (const id of ['t-right', 't-acol', 't-cost', 't-discount', 't-paid', 't-vnbox', 't-save']) assert.ok(setup.includes(`id="${id}"`), id);
  assert.ok(!setup.includes('t-factor') && !setup.includes('t-payer'));
  assert.match(setup, /<option value="HN" selected>/); // HN column guessed
  const vnKey = typedTemplateFormHtml('SETUP', ['HN', 'VN', 'สิทธิ', 'ภาระหนี้'], { type: 'SETUP', key: { hn: 'HN', vn: 'VN' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } }, {});
  assert.match(vnKey, /<option value="hnVn" selected>/);
  // a new form guesses columns by name; a saved spec shows only its own columns
  const sel = (out, id) => out.match(new RegExp(`<select id="${id}">([\\s\\S]*?)</select>`))[1];
  const fresh = typedTemplateFormHtml('SETUP', ['HN', 'VN', 'ชื่อ', 'ชื่อสิทธิ', 'ภาระหนี้'], null, {});
  assert.match(sel(fresh, 't-pname'), /<option value="ชื่อ" selected>/);
  assert.match(sel(fresh, 't-right'), /<option value="ชื่อสิทธิ" selected>/);
  assert.match(sel(fresh, 't-vncol'), /<option value="VN" selected>/);
  const saved = typedTemplateFormHtml('SETUP', ['HN', 'VN', 'ชื่อ', 'ชื่อสิทธิ', 'ภาระหนี้', 'วันที่', 'เวลา'],
    { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'ชื่อสิทธิ', amount: { col: 'ภาระหนี้' } }, {});
  assert.ok(!sel(saved, 't-pname').includes('selected') && !sel(saved, 't-vncol').includes('selected'));
  const rep = typedTemplateFormHtml('REP', headers, null, { payers: [{ v: 'UC', sel: true }], tplName: 'OP <1>' });
  for (const id of ['t-payer', 't-refmode', 't-tpl']) assert.ok(rep.includes(`id="${id}"`), id);
  assert.ok(rep.includes('name="t-comp"') && rep.includes('name="t-cr"'));
  assert.ok(rep.includes('OP &lt;1&gt;') && !rep.includes('OP <1>'));
});

test('vnSampleHtml shows the Buddhist-era date and time only, never an HN or VN', () => {
  const rows = [['HN', 'VN', 'ชื่อ'], ['990001', '691105083012', 'ผู้ป่วย ก'], ['990002', '', 'ผู้ป่วย ข'], ['990003', '99110509', 'ผู้ป่วย ค']];
  const samples = vnSamplesOf(rows, 0, 'VN');
  assert.deepEqual(samples.map((s) => s.row), [2, 4]);
  const out = vnSampleHtml(samples);
  assert.ok(out.includes('05/11/2569 08:30'));
  for (const id of ['990001', '990003', '691105083012', '99110509', 'ผู้ป่วย']) assert.ok(!out.includes(id), id);
  assert.ok(out.includes('ถอดไม่ได้'));
  assert.ok(out.includes(VN_CONFIRM) && out.includes('id="t-vnok"'));
  assert.equal(VN_CONFIRM, 'วันเวลาที่ถอดจาก VN ถูกต้อง');
  assert.ok(!vnSampleHtml([{ row: 2, vn: '99xx' }]).includes('t-vnok')); // nothing decodes: nothing to confirm
  assert.ok(!vnSampleHtml([]).includes('t-vnok'));
  assert.equal(vnSamplesOf(rows, 0, 'ไม่มี').length, 0);
  assert.equal(vnSamplesOf([['VN'], ...Array.from({ length: 9 }, () => ['691105083012'])], 0, 'VN').length, 5);
});

test('skippedRightsHtml: five rights with counts, then the rest as a count; names escaped', () => {
  const list = ['<b>R1</b>', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'].map((right, i) => ({ right, n: 10 - i }));
  const out = skippedRightsHtml(list);
  assert.ok(out.includes('สิทธิไม่อยู่ในทะเบียนนี้'));
  assert.ok(out.includes('และอีก 2 สิทธิ'));
  assert.ok(!out.includes('<b>R1</b>') && out.includes('&lt;b&gt;R1&lt;/b&gt;'));
  assert.ok(out.includes('R5') && !out.includes('R6') && !out.includes('R7'));
  assert.ok(out.includes('10'));
  assert.ok(skippedRightsHtml([{ right: '', n: 2 }]).includes('ไม่ระบุสิทธิ'));
  assert.equal(skippedRightsHtml([]), '');
  assert.equal(skippedRightsHtml(undefined), '');
});

test('ambiguousHtml: count and sheet row numbers', () => {
  const out = ambiguousHtml({ n: 2, rows: [4, 9] });
  assert.ok(out.includes('กำกวม 2 แถว') && out.includes('แถวที่ 4, 9'));
  assert.ok(!out.includes('ลำดับแถวข้อมูล'));
  assert.ok(out.includes('HN เดียวหลายครั้งในวันเดียว'));
  assert.ok(ambiguousHtml({ n: 150, rows: [1, 2, 3] }).includes('แสดง 3 แถวแรก'));
  assert.equal(ambiguousHtml({ n: 0, rows: [] }), '');
  assert.equal(ambiguousHtml(undefined), '');
});

test('ambiguousHtml names sheet and row when the rows came from several sheets', () => {
  const out = ambiguousHtml({ n: 3, rows: [4, 9, 2], where: 'ชีต ปกติ แถวที่ 4, 9 · ชีต อุทธรณ์ แถวที่ 2' });
  assert.ok(out.includes('ชีต ปกติ แถวที่ 4, 9 · ชีต อุทธรณ์ แถวที่ 2'));
  assert.ok(!out.includes('แถวที่ ชีต'));
  assert.ok(ambiguousHtml({ n: 150, rows: [1, 2], where: 'ชีต ก แถวที่ 1, 2' }).includes('แสดง 2 แถวแรก'));
});

test('opdSetupWarnings: one line per non-zero stat, and each R19 winner by file name', () => {
  // crAmbiguous / crNotFound are shown with their rows by crUnplacedHtml (I2), not here
  const stats = { dupAcross: 3, dupWithin: 2, crNotFound: 11, crAmbiguous: 4, crOverGross: 5, crNegative: 8, crDupAcross: 9, zero: 6, negative: 7, dupCrFiles: 1 };
  const w = opdSetupWarnings(stats, [{ name: 'ใหม่.xlsx', n: 3 }]);
  assert.ok(w.includes('ครั้งบริการเดียวกันหลายแถวในไฟล์เดียว 2 ครั้ง — รวมยอดแล้ว'));
  assert.ok(w.includes('ไฟล์ ใหม่.xlsx ใช้แทนไฟล์เก่า 3 ครั้งบริการ'));
  assert.equal(w.length, 9);
  for (const n of [3, 5, 6, 7, 8, 9]) assert.ok(w.some((x) => x.includes(` ${n} `)), String(n));
  assert.ok(!w.some((x) => x.includes(' 11 ') || x.includes(' 4 ')));
  assert.ok(w.some((x) => x.includes('CR ติดลบ 8 ครั้งบริการ')), 'FR4 crNegative');
  assert.ok(w.some((x) => x.includes('แม่แบบ CR เดียวกัน') && x.includes(' 9 ')), 'I3 crDupAcross');
  const none = { dupAcross: 0, dupWithin: 0, crNotFound: 0, crAmbiguous: 0, crOverGross: 0, crNegative: 0, crDupAcross: 0, zero: 0, negative: 0, dupCrFiles: 0 };
  assert.deepEqual(opdSetupWarnings(none, []), []);
  assert.deepEqual(opdSetupWarnings(undefined, undefined), []);
});

test('I2 crUnplacedHtml: ambiguous and not-found CR rows by file and sheet row; file names escaped; no HN', () => {
  const amb = [{ name: '<b>a.xlsx', n: 2, rows: [4, 9] }];
  const nf = [{ name: 'b.xlsx', n: 101, rows: Array.from({ length: 100 }, (_, i) => i + 2) }];
  const out = crUnplacedHtml({ crAmbiguous: 2, crNotFound: 101 }, amb, nf);
  assert.ok(out.includes('แถว CR กำกวม 2 แถว') && out.includes('&lt;b&gt;a.xlsx') && !out.includes('<b>a'));
  assert.ok(out.includes('แถวที่ 4, 9'));
  assert.ok(out.includes('101 แถว') && out.includes('b.xlsx') && out.includes('แสดง 100 แถวแรก'));
  assert.ok(out.includes('ไม่อยู่ในทะเบียนนี้'));
  assert.equal(crUnplacedHtml({ crAmbiguous: 0, crNotFound: 0 }, [], []), '');
  assert.equal(crUnplacedHtml(undefined, undefined, undefined), '');
});

test('I3 crTemplateOf: the CR file group is the template name, or the columns of an unsaved mapping', () => {
  const spec = { type: 'CR', key: { hn: 'HN', date: 'วันที่' }, amount: { col: 'ยอด', factor: 1 } };
  assert.equal(crTemplateOf({ name: 'INSTRUMENT', spec }), crTemplateOf({ name: 'INSTRUMENT', spec: { ...spec, amount: { fixed: 1 } } }));
  assert.notEqual(crTemplateOf({ name: 'INSTRUMENT', spec }), crTemplateOf({ name: 'CLOPIDOGREL', spec }));
  assert.equal(crTemplateOf({ name: '', spec }), crTemplateOf({ name: '', spec: { ...spec } }));
  assert.notEqual(crTemplateOf({ name: '', spec }), crTemplateOf({ name: '', spec: { ...spec, amount: { col: 'ยอด', factor: 3 } } }));
});

test('I4 setupFilesHtml: a file whose only match is a fixed-amount template waits for the user to pick it', () => {
  const fixed = { name: 'Streptokinase', type: 'CR', sheet: 'S', spec: { type: 'CR', key: { hn: 'HN', date: 'วันที่' }, amount: { fixed: 10000 } } };
  const out = setupFilesHtml([{ name: 'stemi.xlsx', candidates: [fixed] }]);
  assert.ok(out.includes('class="ar-file-pick"') && out.includes('Streptokinase'));
  assert.ok(out.includes('เลือกแม่แบบ'));
  assert.ok(!out.includes('ยังไม่มีแม่แบบที่ตรง'));
  // a file in use with two candidates can still switch
  const used = setupFilesHtml([{ name: 'i.xlsx', use: { type: 'CR', name: 'INSTRUMENT', sheet: 'S' }, read: { rows: [], skipped: 0, errors: [] },
    candidates: [fixed, { name: 'INSTRUMENT', type: 'CR', sheet: 'S', spec: { type: 'CR', key: { hn: 'HN', date: 'วันที่' }, amount: { col: 'ยอด', factor: 1 } } }] }]);
  assert.match(used, /<option value="1" selected>INSTRUMENT/);
});

test('rowErrorsHtml lists the first five errors then a count', () => {
  const errs = Array.from({ length: 7 }, (_, i) => `ยอดในคอลัมน์ "ค่า<รักษา>" อ่านไม่ได้ แถวที่ ${i + 5}`);
  const out = rowErrorsHtml(errs);
  assert.ok(out.includes('แถวที่ 9') && !out.includes('แถวที่ 10'));
  assert.ok(out.includes('และอีก 2 แถว'));
  assert.ok(out.includes('&lt;รักษา&gt;'));
  assert.equal(rowErrorsHtml([]), '');
});

test('guessHeaderRow and fileCandidates', () => {
  assert.equal(guessHeaderRow([['รายงาน'], [], ['HN', 'VN', 'ชื่อ', 'สิทธิ'], ['990001', '691105083012', 'ก', 'UC']]), 2);
  assert.equal(guessHeaderRow([]), 0);
  const model = { sheetNames: ['สรุป', 'ข้อมูล'], sheets: { สรุป: { rows: [['x']] }, ข้อมูล: { rows: [['t'], ['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้']] } } };
  const tpls = [
    { name: 'OPD', payer: '', spec: { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } } },
    { name: 'rep', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่' }, ref: { fixed: true }, comp: ['ภาระหนี้'], cr: [] } },
  ];
  assert.deepEqual(fileCandidates(model, tpls, ['SETUP', 'CR']).map((c) => [c.name, c.type, c.sheet, c.headerRow]), [['OPD', 'SETUP', 'ข้อมูล', 1]]);
  assert.deepEqual(fileCandidates(model, tpls, ['REP']).map((c) => [c.name, c.payer]), [['rep', 'UC']]);
});

test('visitLabelBE turns the date of a preview label into B.E.', () => {
  assert.equal(visitLabelBE('99xx01 2026-11-05 08:30'), '99xx01 05/11/2569 08:30');
  assert.equal(visitLabelBE('99xx01 2026-11-05'), '99xx01 05/11/2569');
  assert.equal(visitLabelBE(''), '');
});

test('opdConflictTableHtml names the visit, not an AN, with the date in B.E.', () => {
  const c = { i: 3, an: '99xx01 2026-11-05 08:30', name: 'ก***', old: { setup: 100, cr: 0, right: 'UC' }, new: { setup: 150, cr: 0, right: 'UC' } };
  const out = opdConflictTableHtml([c], new Set([3]));
  assert.ok(out.includes('ครั้งบริการ') && !out.includes('<th>AN</th>'));
  assert.ok(out.includes('99xx01 05/11/2569 08:30'));
  assert.match(out, /data-i="3" checked/);
  assert.ok(!opdConflictTableHtml([c], new Set()).includes('checked'));
  assert.ok(!opdConflictTableHtml([c], new Set()).includes('คืนยอด'));
  const split = opdConflictTableHtml([{ ...c, old: { setup: 750, cr: 250, right: 'UC' }, new: { setup: 750, cr: 250, right: 'UC' }, crSplit: 300 }], new Set());
  assert.ok(split.includes('฿550 → ฿250') && split.includes('คืนยอดที่แยก CR ไว้ ฿300 ให้แถวหลัก'), split);
});

test('setupFilesHtml shows each file state; file text escaped', () => {
  const out = setupFilesHtml([
    { name: '<i>a.xlsx', error: 'อ่านไฟล์ไม่ได้' },
    { name: 'b.xlsx', use: { type: 'SETUP', name: 'HOSxP OPD', sheet: 'S' }, read: { rows: [{}, {}], skipped: 1, errors: ['เวลาอ่านไม่ได้ แถวที่ 5'] } },
    { name: 'c.xlsx', candidates: [{ name: 't<1>', type: 'SETUP', sheet: 'S' }, { name: 't2', type: 'CR', sheet: 'S' }] },
    { name: 'd.xlsx', candidates: [] },
  ]);
  assert.ok(!out.includes('<i>a') && out.includes('&lt;i&gt;a.xlsx'));
  assert.ok(out.includes('HOSxP OPD') && out.includes('ไฟล์ตั้งหนี้') && out.includes('เวลาอ่านไม่ได้ แถวที่ 5'));
  assert.ok(out.includes('class="ar-file-pick"') && out.includes('t&lt;1&gt;') && out.includes('ไฟล์แถว CR'));
  assert.equal((out.match(/class="btn ar-file-map"/g) || []).length, 3); // every readable file can be mapped (again)
});

test('opdRepRowsHtml never shows an HN; dates in B.E.', () => {
  const res = {
    rows: [{ key: '990001|2026-11-05|0830', ref: 'REP1', comp: 100, cr: null }, { hn: '990002', date: '2026-11-06', ref: 'REP1', comp: 50, cr: 10 }],
    skipped: 1, errors: ['ไม่มีงวด แถวที่ 7'],
  };
  const out = opdRepRowsHtml(res);
  assert.ok(!out.includes('990001') && !out.includes('990002'));
  assert.ok(out.includes('05/11/2569') && out.includes('08:30') && out.includes('06/11/2569'));
  assert.ok(out.includes('ไม่มีงวด แถวที่ 7'));
  assert.ok(out.includes('ไม่มีเวลา 1 แถว'));
});

test('opdRepRowsHtml lists the rows read per sheet and the repeats not sent when it read several sheets', () => {
  const res = {
    rows: [{ key: '990001|2026-11-05|0830', ref: 'R1', comp: 100, cr: null }], skipped: 0, errors: [],
    sheets: [{ sheet: 'รายละเอียด(ข้อมูลปกติ) 1 OP', rows: 1 }, { sheet: 'รายละเอียด(ข้อมูลอุทธรณ์) OP', rows: 1 }],
    dupInRound: { n: 1, refs: [{ file: 'S.xls', sheet: 'รายละเอียด(ข้อมูลอุทธรณ์) OP', row: 4 }] },
  };
  const out = opdRepRowsHtml(res);
  assert.ok(out.includes('อ่าน 2 ชีตที่หัวคอลัมน์ตรงกัน: รายละเอียด(ข้อมูลปกติ) 1 OP 1 แถว · รายละเอียด(ข้อมูลอุทธรณ์) OP 1 แถว'));
  assert.ok(out.includes('ซ้ำในรอบนี้ 1 แถว (ไม่ส่ง): ชีต รายละเอียด(ข้อมูลอุทธรณ์) OP แถวที่ 4'));
  assert.ok(!out.includes('990001'));
  const one = opdRepRowsHtml({ ...res, sheets: [{ sheet: 'S', rows: 1 }], dupInRound: { n: 0, refs: [] } });
  assert.ok(!one.includes('ชีตที่หัวคอลัมน์ตรงกัน') && !one.includes('ซ้ำในรอบนี้'), 'one sheet reads as before');
});

test('sheetRowsOf turns backend positions (1-based into the rows sent) into sheet rows', () => {
  const sent = { rows: [{}, {}, {}], rowNos: [4, 8, 10] };
  assert.deepEqual(sheetRowsOf([1, 3], sent.rowNos), [4, 10]);
  assert.deepEqual(sheetRowsOf([2, 4, 0], sent.rowNos), [8]); // a position outside the rows sent is dropped
  assert.deepEqual(sheetRowsOf(undefined, sent.rowNos), []);
  assert.deepEqual(sheetRowsOf([1], undefined), []);
});

test('opdNotFoundRows exports the sheet, the sheet row and the backend label, never the browser key', () => {
  const sent = {
    rows: [{ key: '990001|2026-11-05|0830', ref: 'R', comp: 10, cr: null }, { hn: '990002', date: '2026-11-06', ref: 'R', comp: 5, cr: null }],
    refs: [{ file: 'S.xls', sheet: 'ปกติ', row: 4 }, { file: 'S.xls', sheet: 'อุทธรณ์', row: 8 }],
  };
  assert.deepEqual(opdNotFoundRows(sent, [{ i: 1, an: '99xx02 2026-11-06' }]), [['อุทธรณ์', 8, '99xx02 06/11/2569', 'R', 5]]);
  assert.deepEqual(opdNotFoundRows(sent, [{ i: 9, an: 'x' }]), []);
  assert.deepEqual(opdNotFoundRows(null, [{ i: 0, an: 'x' }]), []);
});

test('skippedRightsHtml without owners is unchanged', () => {
  const l = [{ right: 'สิทธิ ก', n: 9 }, { right: 'สิทธิ ข', n: 3 }];
  assert.equal(skippedRightsHtml(l, null), skippedRightsHtml(l));
  assert.ok(!skippedRightsHtml(l, null).includes('ไม่อยู่ในทะเบียน OPD ใดเลย'));
});

test('skippedRightsHtml names the owner or warns that no OPD register has the right', () => {
  const l = [{ right: 'สิทธิ ก', n: 9 }, { right: 'สิทธิ  ข', n: 3 }];
  const out = skippedRightsHtml(l, new Map([['สิทธิ ก', 'OPD_OFC']]));
  const lis = out.match(/<li>.*?<\/li>/g);
  assert.ok(lis[0].includes('สิทธิ  ข') && lis[0].includes('ไม่อยู่ในทะเบียน OPD ใดเลย'));
  assert.ok(lis[1].includes('อยู่ในทะเบียน OPD จ่ายตรง'));
  assert.ok(out.includes('มี 1 สิทธิที่ไม่อยู่ในทะเบียน OPD ใดเลย'));
});

test('the rights no register has come first within the five shown', () => {
  const l = [{ right: 'owned', n: 50 }];
  for (let i = 1; i <= 6; i++) l.push({ right: `ไม่มี${i}`, n: i });
  const out = skippedRightsHtml(l, new Map([['owned', 'OPD_UC']]));
  const lis = out.match(/<li>.*?<\/li>/g);
  assert.equal(lis.length, 5);
  assert.ok(lis.every((x) => x.includes('ไม่อยู่ในทะเบียน OPD ใดเลย')));
  assert.ok(out.includes('และอีก 2 สิทธิ'));
});

// Mounts the OPD_UC setup page with a file of two visits: one right in the register, one owned by OPD_OFC.
// `mappings(resolve)` decides how ar.mappings answers; returns the page, its calls and the check button.
async function mountWithFile(mappings, mapping = [{ right_name: 'UC ใน จังหวัด' }]) {
  const { mount } = await import('../../web/js/views/ar-opd-setup.js');
  const spec = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } };
  const rows = [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้'], ['990001', '2026-11-05', '08:30', 'UC ใน จังหวัด', 100], ['990002', '2026-11-05', '09:30', 'OFC สิทธิ', 200]];
  const calls = [];
  const answers = (p) => ({
    'ar.meta': { mapping, counts: { cases: 1, unmapped: 0 } },
    'ar.imports.list': { imports: [] },
    'ar.templates.list': { templates: p.reg === 'OPD_UC' ? [{ name: 'T', payer: '', spec }] : [] },
    'ar.import.begin': { importId: 'imp1' },
    'ar.import.chunk': {},
    'ar.import.preview': { total: 2, counts: { new: 1, same: 0, conflict: 0 }, byAccount: [], unmapped: [], conflicts: [], conflictTotal: 0 },
  });
  const api = async (action, p) => {
    calls.push(action);
    if (action === 'ar.mappings') return mappings();
    return answers(p)[action];
  };
  const dom = installDom({ api });
  await mount(dom.root, { params: { reg: 'OPD_UC' } }); await flush();
  const input = dom.root.querySelector('#s-file');
  input.files = [xlsxFile('setup.xlsx', rows)];
  fire(input, 'change'); await flush();
  return { dom, calls, btn: dom.root.querySelector('#s-check') };
}

test('the OPD setup page waits for ar.mappings: a right owned by another register is named in the skipped box', async () => {
  let release;
  const { dom, btn } = await mountWithFile(() => new Promise((r) => { release = () => r({ regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['OFC สิทธิ'] } }); }));
  try {
    fire(btn, 'click'); await flush();
    release(); await flush();
    const box = dom.root.querySelector('#s-combine').textContent;
    assert.match(box, /OFC สิทธิ/);
    assert.ok(box.includes(AR_REGS.OPD_OFC.short), box);
    assert.equal(btn.disabled, false);
  } finally { dom.uninstall(); }
});

test('two clicks on ตรวจสอบไฟล์ while ar.mappings loads start one import', async () => {
  let release;
  const { dom, calls, btn } = await mountWithFile(() => new Promise((r) => { release = () => r({ regs: { OPD_UC: ['UC ใน จังหวัด'], OPD_OFC: ['OFC สิทธิ'] } }); }));
  try {
    fire(btn, 'click'); await flush();
    fire(btn, 'click'); await flush(); // fire skips the disabled check, so the page's own guard is what stops this one
    release(); await flush();
    assert.equal(calls.filter((a) => a === 'ar.import.begin').length, 1);
    assert.equal(btn.disabled, false);
  } finally { dom.uninstall(); }
});

test('a check clears the old message line while it waits for ar.mappings', async () => {
  let release;
  const { dom, btn } = await mountWithFile(() => new Promise((r) => { release = () => r({ regs: { OPD_UC: ['UC ใน จังหวัด'] } }); }));
  try {
    const msg = dom.root.querySelector('#s-msg');
    msg.textContent = 'ข้อความจากรอบก่อน';
    fire(btn, 'click'); await flush();
    assert.equal(msg.textContent, '', 'no stale line while ar.mappings loads');
    release(); await flush();
  } finally { dom.uninstall(); }
});

test('an ar.mappings that fails after the check started still lets the check run once', async () => {
  let fail;
  const { dom, calls, btn } = await mountWithFile(() => new Promise((res, rej) => { fail = () => rej(new Error('down')); }));
  try {
    fire(btn, 'click'); await flush();
    assert.equal(calls.filter((a) => a === 'ar.import.begin').length, 0, 'waits for ar.mappings');
    assert.equal(btn.disabled, true);
    fail(); await flush();
    const box = dom.root.querySelector('#s-combine').textContent;
    assert.match(box, /OFC สิทธิ/);
    assert.ok(!box.includes(AR_REGS.OPD_OFC.short), box);
    assert.equal(calls.filter((a) => a === 'ar.import.begin').length, 1);
    assert.equal(btn.disabled, false);
  } finally { dom.uninstall(); }
});

test('a failed ar.mappings still lets the check run', async () => {
  const { dom, calls, btn } = await mountWithFile(() => Promise.reject(new Error('down')));
  try {
    fire(btn, 'click'); await flush();
    const box = dom.root.querySelector('#s-combine').textContent;
    assert.match(box, /OFC สิทธิ/);
    assert.ok(!box.includes('ไม่อยู่ในทะเบียน OPD ใดเลย') && !box.includes(AR_REGS.OPD_OFC.short));
    assert.equal(calls.filter((a) => a === 'ar.import.begin').length, 1);
    assert.equal(btn.disabled, false);
  } finally { dom.uninstall(); }
});

test('F1 a file that adopted a borrowed template offers no borrowed option and shows the copy as its own', () => {
  const model = { sheetNames: ['ข้อมูล'], sheets: { ข้อมูล: { rows: [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้']] } } };
  const spec = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } };
  const from = (reg) => ({ name: 'OPD', type: 'SETUP', sheet: 'ข้อมูล', headerRow: 0, spec, from: reg });
  const f = { name: 'a.xlsx', model, candidates: [], borrowed: [from('OPD_UC'), from('OPD_OFC')] };
  // before the fix the file kept its borrowed list after the adopt: both offers drew a select
  const stale = setupFilesHtml([{ ...f, use: { type: 'SETUP', name: 'OPD (OPD UC)', sheet: 'ข้อมูล' }, read: { rows: [], skipped: 0, errors: [] } }]);
  assert.equal((stale.match(/<option value="\d/g) || []).length, 2);
  refreshAdopted(f, [{ name: 'OPD (OPD UC)', payer: '', spec }], ['SETUP', 'CR']);
  assert.deepEqual(f.borrowed, []);
  assert.deepEqual(f.candidates.map((c) => c.name), ['OPD (OPD UC)']);
  f.use = { type: 'SETUP', name: 'OPD (OPD UC)', sheet: 'ข้อมูล' }; f.read = { rows: [], skipped: 0, errors: [] };
  const out = setupFilesHtml([f]);
  assert.ok(!out.includes('จากทะเบียน') && !out.includes('<option value="1"'));
  assert.ok(out.includes('OPD (OPD UC)'));
});

test('the setup file list lives in setup-files.js; the setup page re-exports it and mounts it', async () => {
  const m = await import('../../web/js/ar/setup-files.js');
  assert.equal(setupFilesHtml, m.setupFilesHtml); assert.equal(crTemplateOf, m.crTemplateOf); assert.equal(refreshAdopted, m.refreshAdopted);
  const src = readFileSync(new URL('../../web/js/views/ar-opd-setup.js', import.meta.url), 'utf8');
  assert.ok(src.includes('mountSetupFiles(') && src.includes('packSetupFiles('));
  assert.ok(!src.includes('function handleFiles') && !src.includes('function renderMap'));
});
test('both setup pages keep the message line under the drop box, above the file list, before and after a file is read', async () => {
  const { mount } = await import('../../web/js/views/ar-opd-setup.js');
  const { mount: mountAll } = await import('../../web/js/views/ar-opd-setup-all.js');
  const ORDER = ['s-drop', 's-msg', 's-files', 's-mapbox'];
  const spec = { type: 'SETUP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, right: 'สิทธิ', amount: { col: 'ภาระหนี้' } };
  const rows = [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ภาระหนี้'], ['990001', '2026-11-05', '08:30', 'UC ใน จังหวัด', 100]];
  const answers = (p) => ({
    'ar.meta': { mapping: [{ right_name: 'UC ใน จังหวัด' }], counts: { cases: 1, unmapped: 0 } },
    'ar.mappings': { regs: { OPD_UC: ['UC ใน จังหวัด'] } },
    'ar.imports.list': { imports: [] },
    'ar.templates.list': { templates: p.reg === 'OPD_UC' ? [{ name: 'T', payer: '', spec }] : [] },
  });
  const api = async (action, p) => answers(p)[action];
  for (const open of [(root) => mount(root, { params: { reg: 'OPD_UC' } }), (root) => mountAll(root)]) {
    const dom = installDom({ api });
    try {
      await open(dom.root); await flush();
      const order = () => dom.root.querySelectorAll('[id]').map((e) => e.id).filter((id) => ORDER.includes(id));
      assert.deepEqual(order(), ORDER);
      assert.equal(dom.root.querySelector('#s-drop').nextElementSibling?.id, 's-msg');
      const input = dom.root.querySelector('#s-file');
      input.files = [xlsxFile('setup.xlsx', rows)];
      fire(input, 'change'); await flush();
      assert.match(dom.root.querySelector('#s-files').textContent, /setup\.xlsx/);
      assert.equal(dom.root.querySelector('#s-act').hidden, false);
      assert.deepEqual(order(), ORDER);
    } finally { dom.uninstall(); }
  }
});
test('previewHtml: default ids and heading as before; a prefix and no heading for the all-registers page', async () => {
  const { previewHtml } = await import('../../web/js/views/ar-opd-setup.js');
  const pv = { total: 1, counts: { new: 1, same: 0, conflict: 1 }, byAccount: [], unmapped: [], conflicts: [{ i: 0, an: '2026-11-05 08:30', name: 'x', old: { setup: 1, cr: 0, right: 'A' }, new: { setup: 2, cr: 0, right: 'A' } }], conflictTotal: 1 };
  const d = previewHtml(pv, new Set());
  assert.match(d, /<h2>ตรวจก่อนนำเข้า<\/h2>/); assert.match(d, /id="s-all"/); assert.match(d, /id="s-conf"/);
  const p = previewHtml(pv, new Set(), { idPrefix: 's-OPD_UC-', heading: false });
  assert.doesNotMatch(p, /<h2>/); assert.match(p, /id="s-OPD_UC-all"/); assert.match(p, /id="s-OPD_UC-conf"/);
});
test('packSetupFiles splits ready files by type with the CR group', async () => {
  const { packSetupFiles } = await import('../../web/js/ar/setup-files.js');
  const f = (name, type, tplName) => ({ name, lastModified: 1, use: { type, name: tplName, spec: { a: 1 } }, read: { rows: [name] } });
  const out = packSetupFiles([f('a', 'SETUP', 'T'), f('b', 'CR', 'C'), f('c', 'CR', '')]);
  assert.deepEqual(out.setupFiles.map((x) => x.name), ['a']);
  assert.deepEqual(out.crFiles.map((x) => x.template), ['name:C', 'spec:{"a":1}']);
});

test('a check that throws while combining leaves the page usable and says so on the line', async () => {
  // a MAPPING row that is not an object makes combineOpdSetup throw after the page went busy
  const { dom, calls, btn } = await mountWithFile(() => ({ regs: {} }), [null]);
  try {
    fire(btn, 'click'); await flush(); await flush(); await flush();
    // a TypeError is not an ApiError: its English text is not shown, the Thai fallback is
    assert.equal(dom.root.querySelector('#s-msg').textContent, 'ตรวจไฟล์ไม่สำเร็จ');
    assert.equal(btn.disabled, false);
    assert.equal(calls.filter((a) => a === 'ar.import.begin').length, 0);
  } finally { dom.uninstall(); }
});
