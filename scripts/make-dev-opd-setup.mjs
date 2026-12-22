// Writes the synthetic all-registers OPD setup file and CR file for the local dev hub (git-ignored output).
// Needs SheetJS: run `node scripts/fetch-sheetjs.mjs` once first.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeArOpdSetupDev } from './dev-data.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'vendor');
if (!fs.existsSync(path.join(dir, 'xlsx-0.20.3.mjs'))) {
  console.error('ไม่พบ SheetJS — รัน node scripts/fetch-sheetjs.mjs ก่อน แล้วรันคำสั่งนี้ใหม่');
  process.exit(1);
}
const XLSX = await import('./vendor/xlsx-0.20.3.mjs');
XLSX.set_fs(fs);
const { setup, cr } = makeArOpdSetupDev();
for (const [file, rows, sheet] of [['dev-opd-setup.xlsx', setup, 'SETUP'], ['dev-opd-cr.xlsx', cr, 'CR']]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  XLSX.writeFile(wb, path.join(dir, file));
  console.log('บันทึกแล้ว: ' + path.join(dir, file) + ' (' + (rows.length - 1) + ' แถว)');
}
