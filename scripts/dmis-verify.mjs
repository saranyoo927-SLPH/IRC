// Usage: node scripts/dmis-verify.mjs <folder of .xlsx REP files>. Prints totals only. Never commit or share the files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { workbookToModel } from '../web/js/dmis/xlsx-model.js';
import { parseRep } from '../web/js/dmis/rep-parse.js';
import { verifySummary } from './dmis-verify-core.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const vendor = path.join(here, 'vendor', 'xlsx-0.20.3.mjs');
const dir = process.argv[2];
if (!dir) { console.error('วิธีใช้: node scripts/dmis-verify.mjs <โฟลเดอร์ที่มีไฟล์ .xlsx>'); process.exit(1); }
if (!fs.existsSync(vendor)) { console.error('ยังไม่มี SheetJS ให้รัน node scripts/fetch-sheetjs.mjs ก่อน'); process.exit(1); }
const XLSX = await import(pathToFileURL(vendor).href);

const names = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.xlsx')).sort();
if (!names.length) { console.error('ไม่พบไฟล์ .xlsx ในโฟลเดอร์นี้'); process.exit(1); }
const parsed = names.map((n) => {
  try {
    const wb = XLSX.read(fs.readFileSync(path.join(dir, n)), { type: 'buffer', sheets: ['Summary', 'Individual', 'DENY CODE'] });
    return parseRep(workbookToModel(XLSX, wb), { hcode: '11069' });
  } catch (e) {
    return { ok: false, error: 'อ่านไฟล์ไม่ได้' };
  }
});
console.log('ชื่อไฟล์ | กองทุน | เลข REP | แถว | เรียกเก็บ | ชดเชย | ไม่ชดเชย | % | ตรวจ T=K U=M');
verifySummary(parsed, names).forEach((l) => console.log(l));
