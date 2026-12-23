import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { mountOpdMigrate } = await import('../../web/js/views/ar-opd-migrate.js');
const { OWN_TEMPLATES_FAILED } = await import('../../web/js/ar/borrow.js');

// Synthetic rows only: HN starts with 99, no 13-digit numbers.
const ROWS = [['HN', 'วันที่', 'เวลา', 'สิทธิ', 'ตั้งหนี้'], ['990001', '2026-11-05', '08:30', 'UC', 100]];

test('the migrate page says the own templates failed to load instead of "no template fits"', async (t) => {
  const api = async (action, p) => {
    if (action === 'ar.templates.list') { if (p.reg === 'OPD_UC') throw new Error('down'); return { templates: [] }; }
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
  assert.equal(dom.root.querySelector('#om-msg').textContent, OWN_TEMPLATES_FAILED);
});
