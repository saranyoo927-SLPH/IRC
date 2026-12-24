// Usage:
//   node scripts/ct-verify.mjs <ไฟล์รายงาน CT.xlsx>
// Reads the CT report on this computer, imports it into an in-memory copy of the backend and prints TOTALS ONLY
// (no AN, VN, HN, right name or row). The file stays on this computer; never commit or share it. The path comes from argv only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadGas } from '../tests/helpers/gas.js';
import { makeFakeSvc } from '../tests/helpers/fakes.js';
import { loginAs, call } from '../tests/helpers/dmis.js';
import { workbookToModel } from '../web/js/dmis/xlsx-model.js';
import { parseCtModel } from '../web/js/ct/parse.js';

const USAGE = 'วิธีใช้:\n  node scripts/ct-verify.mjs <ไฟล์รายงาน CT.xlsx>';
const die = (msg) => { console.error(msg); process.exit(1); };
const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

const here = path.dirname(fileURLToPath(import.meta.url));
const vendor = path.join(here, 'vendor', 'xlsx-0.20.3.mjs');
const [file] = process.argv.slice(2);
if (!file) die(USAGE);
if (!fs.existsSync(vendor)) die('ยังไม่มี SheetJS ให้รัน node scripts/fetch-sheetjs.mjs ก่อน');
const XLSX = await import(pathToFileURL(vendor).href);

let model;
try { model = workbookToModel(XLSX, XLSX.read(fs.readFileSync(file), { type: 'buffer' })); } catch { die('เปิดไฟล์ไม่ได้ ตรวจชื่อไฟล์และว่าไฟล์ไม่ได้เปิดค้างอยู่'); }
const parsed = parseCtModel(model);
if (!parsed.ok) die(`${parsed.error}: ขาดคอลัมน์ ${parsed.missing.join(', ')}`);

console.log(`แถวที่อ่านได้ ${parsed.rows.length} แถวผิด ${parsed.errors.length}`);
const why = {};
parsed.errors.forEach((e) => { why[e.msg] = (why[e.msg] || 0) + 1; });
Object.entries(why).forEach(([msg, n]) => console.log(`  ${msg}: ${n} แถว`));
Object.entries(parsed.byType).forEach(([t, v]) => console.log(`  ${t}: ${v.n} แถว ช่วง ${v.min} ถึง ${v.max}`));
if (!parsed.rows.length) die('ไม่พบแถวข้อมูลที่นำเข้าได้');

const { ctx } = loadGas();
const fake = makeFakeSvc({ gas: ctx, props: { PIN_PEPPER: 'verify', CT_SPREADSHEET_ID: 'verify' } });
const token = loginAs(fake, ctx, 'ADMIN');
const imp = call(fake, ctx, token, 'ct.import.commit', { fileName: path.basename(file), sheet: parsed.sheet, rows: parsed.rows });
if (!imp.ok) die(`ผิดพลาด ${imp.error.code}: ${imp.error.message} ที่ขั้นนำเข้าจำลอง`);
const r = imp.data;
console.log(`ดึงเงินชดเชย: ${r.sync.ok ? 'สำเร็จ' : 'ไม่สำเร็จ'}`);
console.log(`แถว legacy ที่มียอดชดเชย ${r.legacy.n}`);
console.log(`ชื่อสิทธิ: เพิ่ม ${r.rights.add} ขัดกัน ${r.rights.conflicts.length} ขาด ${r.rights.unknown.length}`);
console.log(`ชนิด CT: เพิ่มต้นทุน ${r.costs.add} ขัดกัน ${r.costs.conflicts.length} ขาด ${r.costs.missing.length}`);

const s = call(fake, ctx, token, 'ct.summary', { fy: 'all' });
if (!s.ok) die(`ผิดพลาด ${s.error.code}: ${s.error.message} ที่ขั้นสรุป`);
const k = s.data.kpi;
console.log(`จำนวนราย ${k.ep_n} รายการ CT ${k.items}`);
console.log(`kpi.ct_n ${k.ct_n} kpi.billed ${money(k.billed)} kpi.cost ${money(k.cost)} kpi.comp ${money(k.comp)} kpi.comp_n ${k.comp_n}`);
console.log('statuses ' + Object.entries(s.data.statuses).map(([c, n]) => `${c}=${n}`).join(' '));
