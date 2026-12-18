// Usage:
//   node scripts/ar-verify.mjs register <ทะเบียน.xlsx>
//   node scripts/ar-verify.mjs setup <ทะเบียน.xlsx> <โฟลเดอร์ไฟล์ตั้งหนี้> <from> <to>
// Prints TOTALS ONLY (no AN, HN, name or row). The files stay on this computer; never commit or share them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { workbookToModel } from '../web/js/dmis/xlsx-model.js';
import { parseMapping, parseRegister } from '../web/js/ar/migrate-parse.js';
import { parseSetupFile } from '../web/js/ar/setup-parse.js';
import { normText, toYmd } from '../web/js/ar/util.js';
import { verifyRegister, verifySetup, arRightDefaults } from './ar-verify-core.mjs';

const USAGE = [
  'วิธีใช้:',
  '  node scripts/ar-verify.mjs register <ไฟล์ทะเบียน.xlsx>',
  '  node scripts/ar-verify.mjs setup <ไฟล์ทะเบียน.xlsx> <โฟลเดอร์ไฟล์ตั้งหนี้> <from> <to>   (วันที่จำหน่าย เช่น 2026-11-01)',
].join('\n');
const die = (msg) => { console.error(msg); process.exit(1); };

const here = path.dirname(fileURLToPath(import.meta.url));
const vendor = path.join(here, 'vendor', 'xlsx-0.20.3.mjs');
const [mode, registerFile, folder, fromArg, toArg] = process.argv.slice(2);
if (mode !== 'register' && mode !== 'setup') die(USAGE);
if (!registerFile || (mode === 'setup' && !(folder && fromArg && toArg))) die(USAGE);
if (!fs.existsSync(vendor)) die('ยังไม่มี SheetJS ให้รัน node scripts/fetch-sheetjs.mjs ก่อน');
const XLSX = await import(pathToFileURL(vendor).href);

// Two passes: the sheet names only, then just the two sheets needed (names matched after trim, exact otherwise).
function readRegister(file) {
  const buf = fs.readFileSync(file);
  const names = XLSX.read(buf, { type: 'buffer', bookSheets: true }).SheetNames;
  const want = ['MAPPING', 'ทะเบียนคุมลูกหนี้'];
  const pick = names.filter((n) => want.includes(normText(n)));
  return workbookToModel(XLSX, XLSX.read(buf, { type: 'buffer', sheets: pick }));
}

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.xlsx?$/i.test(e.name)) out.push(p);
  }
  return out;
}

const model = readRegister(registerFile);
const mapping = parseMapping(model);
if (mapping.error) die(mapping.error);
if (mapping.duplicates) console.log(`ชื่อสิทธิซ้ำ ${mapping.duplicates} แถว (ค่าไม่ตรงกัน ${mapping.conflicts} แถว) ใช้แถวแรก`);

if (mode === 'register') {
  const parsed = parseRegister(model, arRightDefaults());
  if (parsed.error) die(parsed.error);
  if (parsed.renamed) console.log(`คีย์ซ้ำที่ถูกเปลี่ยนชื่อ ${parsed.renamed} แถว`);
  verifyRegister({ mapping, parsed }).forEach((l) => console.log(l));
} else {
  const from = toYmd(fromArg);
  const to = toYmd(toArg);
  if (!from || !to) die('วันที่ไม่ถูกต้อง ใช้รูปแบบ 2026-11-01');
  let paths;
  try { paths = walk(folder).sort(); } catch { die('เปิดโฟลเดอร์ไฟล์ตั้งหนี้ไม่ได้ ตรวจชื่อโฟลเดอร์อีกครั้ง'); }
  if (!paths.length) die('ไม่พบไฟล์ .xlsx หรือ .xls ในโฟลเดอร์นี้');
  // R19: each file carries its name and modified time (ms) so the newest file wins an AN, as on the import page
  const files = paths.map((p) => {
    const meta = { name: path.basename(p), lastModified: fs.statSync(p).mtimeMs };
    try { return { ...meta, ...parseSetupFile(workbookToModel(XLSX, XLSX.read(fs.readFileSync(p), { type: 'buffer' }))) }; } catch { return { ...meta, error: 'อ่านไฟล์ไม่ได้' }; }
  });
  verifySetup({ mapping, files, from, to }).forEach((l) => console.log(l));
}
