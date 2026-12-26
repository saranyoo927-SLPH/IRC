import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installDom, fire, flush, xlsxFile } from '../helpers/fake-dom.js';

const { mountSetupFiles } = await import('../../web/js/ar/setup-files.js');
const { SETUP_MAX_FILE_BYTES } = await import('../../web/js/ar/view-util.js');
const MB = 1024 * 1024;

test('the debt setup file list reads a file of 50 MB and refuses a bigger one', async (t) => {
  assert.equal(SETUP_MAX_FILE_BYTES, 50 * MB);
  const api = async (action) => { if (action === 'ar.templates.list') return { templates: [] }; throw new Error(`unexpected ${action}`); };
  const dom = installDom({ api });
  t.after(() => dom.uninstall());
  mountSetupFiles(dom.root, { api, reg: 'OPD_UC', msgEl: undefined, hint: '', onChange: () => {}, beforeChange: async () => {} });
  const S = { S: [['HN', 'วันที่'], ['990001', '2026-11-05']] };
  const dropped = [xlsxFile('big.xls', S, { size: 50 * MB }), xlsxFile('over.xls', S, { size: 50 * MB + 1 })];
  fire(dom.root.querySelector('#s-drop'), 'drop', { dataTransfer: { files: dropped } });
  await flush();
  const text = dom.root.textContent;
  assert.equal((text.match(/ไฟล์ใหญ่เกิน 50 MB/g) || []).length, 1);
  assert.doesNotMatch(text, /ไฟล์ใหญ่เกิน 25 MB/);
});

test('every debt setup page states and uses the 50 MB limit', () => {
  for (const f of ['ar-opd-setup-all', 'ar-opd-setup', 'ar-setup']) {
    const src = readFileSync(new URL(`../../web/js/views/${f}.js`, import.meta.url), 'utf8');
    assert.match(src, /ไฟล์ละไม่เกิน 50 MB/, f);
    assert.doesNotMatch(src, /25 MB/, f);
  }
  assert.match(readFileSync(new URL('../../web/js/views/ar-setup.js', import.meta.url), 'utf8'), /readWorkbookModel\(f, \{ maxBytes: SETUP_MAX_FILE_BYTES \}\)/);
});
