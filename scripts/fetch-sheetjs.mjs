// Downloads SheetJS 0.20.3 (public file) into scripts/vendor/ (git-ignored). Skips if already present.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_ = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'vendor');
const out = path.join(dir, 'xlsx-0.20.3.mjs');

if (fs.existsSync(out)) {
  console.log('มีไฟล์ SheetJS อยู่แล้ว: ' + out);
} else {
  const res = await fetch(URL_);
  if (!res.ok) { console.error('ดาวน์โหลดไม่สำเร็จ: HTTP ' + res.status); process.exit(1); }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log('บันทึกแล้ว: ' + out);
}
