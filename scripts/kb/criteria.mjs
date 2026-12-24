// Turns the raw page text of the NHSO criteria PDF (from extract_criteria.py) into the cleaned
// document web/kb/criteria-<fy>.json. Importing this file never writes anything.
// CLI: node scripts/kb/criteria.mjs <raw.json> <sections.json> <out.json>
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const FOOTER = 'NationalHealthSecurityOffice–NHSO–www.nhso.go.th';
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const LONG_DIGITS = /\d{13,}/g;
const SPLIT_SARA_AM = /([ก-ฮ])([่-๋]?) ([่-๋]?)า/g;
const LEFTOVER_SARA_AM = /[ก-ฮ][่-๋]? [่-๋]?า/;
const MIN_TEXT = 30;
const NO_TEXT_NOTE = 'ไม่มีข้อความ (ภาพหรือหน้าคั่น)';
const MAX_SECTION_PAGES = 8;

export function cleanCriteriaText(raw) {
  return String(raw ?? '')
    .replace(SPLIT_SARA_AM, '$1$2$3ำ')
    .split('\n')
    .filter((line) => line.replace(/\s+/g, '') !== FOOTER)
    .join('\n')
    .replace(EMAIL, '[อีเมล]')
    .replace(LONG_DIGITS, '[ตัวเลขยาว]')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export function criteriaVersion(pages, sections) {
  return createHash('sha256').update(JSON.stringify({ pages, sections })).digest('hex').slice(0, 12);
}

export function buildCriteriaDoc({ meta, rawPages }) {
  const pages = rawPages.map(({ n, text }) => {
    const clean = cleanCriteriaText(text);
    return clean.length < MIN_TEXT ? { n, text: '', note: NO_TEXT_NOTE } : { n, text: clean };
  });
  const sections = meta.sections;
  const version = criteriaVersion(pages, sections);
  return { id: meta.id, label: meta.label, fy: meta.fy, source: meta.source, version, pages, skipped: meta.skipped, sections };
}

// Every problem is reported as a line; a malformed document never throws (the CLI lists them and writes nothing).
export function checkCriteriaDoc(doc) {
  const problems = [];
  if (typeof doc.id !== 'string' || !doc.id) problems.push('ไม่มี id ของเล่ม');
  if (typeof doc.label !== 'string' || !doc.label.trim()) problems.push('label ของเล่มว่าง');
  if (!Number.isInteger(doc.fy)) problems.push('fy ของเล่มต้องเป็นจำนวนเต็ม');
  if (doc.skipped !== undefined && !Array.isArray(doc.skipped)) problems.push('skipped ต้องเป็น array ของเลขหน้า');
  const pages = Array.isArray(doc.pages) ? doc.pages : [];
  const total = pages.length;
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  const seen = new Set();
  const covered = new Set();
  for (const [i, s] of sections.entries()) {
    if (!s || typeof s !== 'object') { problems.push(`เรื่องย่อย ลำดับ ${i}: ต้องเป็น object`); continue; }
    const id = s.id;
    if (typeof id !== 'string' || !id.startsWith(doc.id + ':')) problems.push(`เรื่องย่อย ${id}: id ต้องขึ้นต้นด้วย ${doc.id}:`);
    if (seen.has(id)) problems.push(`เรื่องย่อย ${id}: id ซ้ำ`);
    seen.add(id);
    if (typeof s.title !== 'string' || !s.title.trim()) problems.push(`เรื่องย่อย ${id}: title ว่าง`);
    if (!Array.isArray(s.keywords) || s.keywords.some((k) => typeof k !== 'string' || !k.trim())) problems.push(`เรื่องย่อย ${id}: keywords ต้องเป็น array ของข้อความไม่ว่าง`);
    const [from, to] = Array.isArray(s.pages) ? s.pages : [];
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || from > to || to > total) {
      problems.push(`เรื่องย่อย ${id}: pages ต้องเป็นจำนวนเต็ม 1 ≤ from ≤ to ≤ ${total}`);
    } else {
      if (to - from + 1 > MAX_SECTION_PAGES) problems.push(`เรื่องย่อย ${id}: ยาวเกิน ${MAX_SECTION_PAGES} หน้า`);
      for (let n = from; n <= to; n++) covered.add(n);
    }
  }
  const skipped = new Set(Array.isArray(doc.skipped) ? doc.skipped : []);
  for (const p of pages) {
    if (p.text && !covered.has(p.n) && !skipped.has(p.n)) problems.push(`หน้า ${p.n}: ไม่อยู่ในเรื่องย่อยใดและไม่อยู่ใน skipped`);
    if (/\d{13}/.test(p.text || '')) problems.push(`หน้า ${p.n}: มีตัวเลข 13 หลัก`);
    if (LEFTOVER_SARA_AM.test(p.text || '')) problems.push(`หน้า ${p.n}: มีสระอำที่แยกเป็นช่องว่างหลงเหลือ`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [rawPath, metaPath, outPath] = process.argv.slice(2);
  if (!rawPath || !metaPath || !outPath) {
    console.error('usage: node scripts/kb/criteria.mjs <raw.json> <sections.json> <out.json>');
    process.exit(2);
  }
  const doc = buildCriteriaDoc({
    meta: JSON.parse(readFileSync(metaPath, 'utf8')),
    rawPages: JSON.parse(readFileSync(rawPath, 'utf8')),
  });
  const problems = checkCriteriaDoc(doc);
  if (problems.length) {
    for (const p of problems) console.error(p);
    console.error(problems.length + ' ปัญหา ไม่เขียนไฟล์');
    process.exit(1);
  }
  writeFileSync(outPath, JSON.stringify(doc, null, 1) + '\n');
  console.log('wrote', outPath, doc.version, doc.pages.length + ' pages', doc.sections.length + ' sections');
}
