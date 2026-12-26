import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { applyMigrateTemplate } = await import('../../web/js/ar/opd-map.js');
const { typedTemplateFormHtml } = await import('../../web/js/ar/opd-forms.js');
const { mountOpdMigrate } = await import('../../web/js/views/ar-opd-migrate.js');

// Synthetic rows only: HN starts with 99; a VN is yymmddhhmmss (B.E.), 12 digits.
const HEAD = ['VN', 'HN', 'วันรับรักษา', 'เวลา', 'สิทธิ', 'ตั้งหนี้'];
const SPEC = { type: 'MIGRATE', key: { hn: 'HN', date: 'วันรับรักษา', time: 'เวลา' }, vn: 'VN', right: 'สิทธิ', setup: 'ตั้งหนี้' };
const ROWS = [HEAD,
  ['691105083015', '990001', '05/11/2569', '', 'UC', 100], // no time, the VN is of the same day -> its time
  ['691105083015', '990002', '05/11/2569', '09:45', 'UC', 100], // the time cell wins over the VN
  ['691106083015', '990003', '05/11/2569', '', 'UC', 100], // the VN is of another day -> not used
  ['990004  05/11/2569', '990004', '05/11/2569', '', 'UC', 100], // no VN in the cell
  ['691105083015', '990005', '05/11/2569', 'zz', 'UC', 100], // an unreadable time is not covered by the VN
];

test('a register row with a blank time takes it from its VN when the VN is of the same day', () => {
  const r = applyMigrateTemplate(ROWS, 0, SPEC);
  assert.deepEqual(r.rows.map((x) => x.key), ['990001|2026-11-05|0830', '990002|2026-11-05|0945']);
  assert.equal(r.vnTimes, 1);
  assert.deepEqual(r.dropped, { n: 3, setup: 300, rows: [4, 5, 6] });
});

test('a blank time and an unreadable time are told apart', () => {
  assert.deepEqual(applyMigrateTemplate(ROWS, 0, SPEC).errors, ['ช่องเวลาว่าง แถวที่ 4', 'ช่องเวลาว่าง แถวที่ 5', 'เวลาอ่านไม่ได้ แถวที่ 6']);
});

test('without a VN column in the template a blank time is still left out', () => {
  const { vn, ...spec } = SPEC;
  const r = applyMigrateTemplate(ROWS, 0, spec);
  assert.deepEqual([r.rows.length, r.vnTimes], [1, 0]);
});

test('the page says how many times came from the VN', async (t) => {
  const api = async (action) => {
    if (action === 'ar.templates.list') return { templates: [{ name: 'เดิม', payer: '', spec: SPEC }] };
    throw new Error(`unexpected ${action}`);
  };
  const dom = installDom({ api });
  t.after(() => dom.uninstall());
  mountOpdMigrate(dom.root, { reg: 'OPD_UC', s: { cr_right: '' }, compare: {} });
  const input = dom.root.querySelector('#om-file');
  input.files = [xlsxFile('old.xlsx', { ทะเบียน: ROWS })];
  fire(input, 'change');
  await flush();
  const pick = dom.root.querySelector('#om-sheetpick');
  pick.value = 'ทะเบียน';
  fire(pick, 'change');
  await flush();
  assert.match(dom.root.querySelector('#om-read').textContent, /ใช้เวลาจาก VN 1 แถว/);
});

test('the service date column is guessed from the visit date, never from the payment date', () => {
  const dateSelect = (headers) => /<select id="t-date"[\s\S]*?<\/select>/.exec(String(typedTemplateFormHtml('MIGRATE', headers, null, {})))[0];
  const chosen = (headers) => (/<option value="([^"]*)" selected/.exec(dateSelect(headers)) || [])[1] || '';
  assert.equal(chosen(['HN', 'วันรับรักษา', 'เวลา', 'วันที่รับเงิน']), 'วันรับรักษา');
  assert.equal(chosen(['HN', 'วันที่รับเงิน', 'วันที่รับบริการ']), 'วันที่รับบริการ');
  assert.equal(chosen(['HN', 'วันที่รับเงิน']), '');
});
