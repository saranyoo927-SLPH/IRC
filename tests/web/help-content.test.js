import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location = { hash: '#/', hostname: 'example.org' };
const store = new Map();
globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const { parseHash, matchRoute } = await import('../../web/js/router.js');
const { navFor } = await import('../../web/js/nav.js');
const { HELP_TOPICS } = await import('../../web/js/help/menu.js');
const { loadTopic } = await import('../../web/js/help/content.js');
const { ROLE_CAPS } = await import('../../web/js/help/access.js');

const ROUTES = [...readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8').matchAll(/pattern: '([^']*)'/g)].map((m) => ({ pattern: m[1] }));

test('every topic is well formed', async () => {
  for (const t of HELP_TOPICS) {
    const topic = await loadTopic(t.key);
    assert.ok(typeof topic.intro === 'string' && topic.intro.length > 0, t.key);
    assert.ok(Array.isArray(topic.pages) && topic.pages.length > 0, t.key);
    for (const p of topic.pages) {
      assert.ok(p.title && p.what && Array.isArray(p.steps) && p.steps.length > 0, t.key + ' ' + p.title);
      assert.ok(p.href === null || typeof p.href === 'string', t.key + ' ' + p.title);
      for (const s of [...p.steps, ...(p.notes || [])]) assert.equal(typeof s, 'string');
    }
  }
});
test('every page link in the manual opens a real route', async () => {
  for (const t of HELP_TOPICS) for (const p of (await loadTopic(t.key)).pages) {
    if (p.href) assert.ok(matchRoute(ROUTES, parseHash(p.href).path), t.key + ' ' + p.href);
  }
});
test('the manual holds no real-looking identifiers', async () => {
  for (const t of HELP_TOPICS) {
    const text = JSON.stringify(await loadTopic(t.key));
    assert.doesNotMatch(text, /\d{13}/, t.key);
    for (const m of text.matchAll(/\d{6,}/g)) assert.ok(m[0].startsWith('99'), t.key + ' ' + m[0]);
  }
});
test('every page in the menu has a card in the manual', async () => {
  const caps = ROLE_CAPS.ADMIN;
  const hrefs = navFor(caps).flatMap((g) => g.items).filter((i) => !i.soon && !i.external && i.href !== '#/' && !i.href.startsWith('#/help')).map((i) => i.href);
  const covered = new Set();
  for (const t of HELP_TOPICS) for (const p of (await loadTopic(t.key)).pages) if (p.href) covered.add(p.href);
  assert.deepEqual(hrefs.filter((h) => !covered.has(h)), []);
});
test('menu pages list equals the card titles of each topic (search keywords)', async () => {
  for (const t of HELP_TOPICS) assert.deepEqual(t.pages, (await loadTopic(t.key)).pages.map((p) => p.title), t.key);
});
test('help: PP topic says the data comes from the import hub and mentions no Google Sheets', async () => {
  const pp = await loadTopic('pp');
  const text = JSON.stringify(pp);
  assert.match(pp.intro, /ศูนย์นำเข้าไฟล์/);
  assert.doesNotMatch(text, /Google|Sheet|ชีต/i);
  assert.doesNotMatch(text, /\bIRC\b/);
  assert.doesNotMatch(text, /ยังไม่ได้ตั้งค่าไฟล์|ไฟล์ต้นทาง|ตรวจไฟล์|บันทึกไฟล์/);
  assert.ok(text.includes('ยังไม่มีข้อมูลนำเข้าของปีงบ') && text.includes('ไปศูนย์นำเข้าไฟล์'));
  // the settings card follows the page's cards: imported data, counted kinds, prices with limits, the KTB map
  const settings = pp.pages.find((p) => p.href === '#/pp/settings');
  const st = JSON.stringify(settings);
  for (const s of ['ข้อมูลที่นำเข้า', 'รายการที่นับ', 'บันทึกรายการที่นับ', 'ป้าย BH ที่ไม่รู้จัก', 'ตารางราคา PPFS', 'ข้อจำกัด', 'เพิ่มแถวจากตารางทางการ',
    'จับคู่รายการ KTB', 'บันทึกการจับคู่', 'เพิ่มคู่']) assert.ok(st.includes(s), s);
  // notes: the criteria checked, those that cannot be checked, and the KTB statuses
  const notes = settings.notes.join(' ');
  for (const s of ['อายุ', 'เพศ', 'คนไทย', 'ข้อจำกัด', 'เบาหวาน', 'ไขมัน', 'หลังคลอด', 'หน่วยบริการอื่น']) assert.ok(notes.includes(s), s);
  for (const s of ['จ่ายแล้วทาง KTB', 'KTB ไม่ชดเชย · ติดตามที่ DMIS', 'ประกันสังคมจ่าย (KT099)', 'รอผล KTB', 'ยังไม่พบใน KTB']) assert.ok(notes.includes(s), s);
  // the dashboard, work centre and audit cards name what changed on those pages
  const card = (href) => JSON.stringify(pp.pages.find((p) => p.href === href));
  for (const s of ['ไม่นับตามเกณฑ์', 'ผ่าน KTB', 'ได้รับ (นับใน DMIS)', 'เดือนที่ยังไม่มีข้อมูลนำเข้า']) assert.ok(card('#/pp').includes(s), s);
  for (const s of ['ยังไม่พบใน KTB', 'อาจตกหล่นจาก PP Fee schedule']) assert.ok(card('#/pp/work').includes(s), s);
  for (const s of ['เหตุผล', 'ติดตามที่ DMIS', 'KTB จ่าย']) assert.ok(card('#/pp/audit').includes(s), s);
  // a KTB row's REP cell holds the REP DKTP number only once KTB has it; before that it is HOSxP's REP, if any
  assert.ok(card('#/pp/audit').includes('รายการที่พบใน REP DKTP แล้ว ช่องเลข REP แสดงเลข REP DKTP นั้น ส่วนรายการที่ยังไม่พบแสดงเลข REP จาก HOSxP ถ้ามี'));
  assert.ok(!card('#/pp/audit').includes('ช่องเลข REP ของรายการเหล่านี้เป็นเลข REP DKTP'));
});
