# IRIS ผู้ช่วยตอบคำถามในแอป Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ปุ่ม "ถาม IRIS" ทุกหน้า เปิดแผงแชทที่ตอบจากคู่มือในแอปและหลักเกณฑ์ สปสช. ปี 2569 พร้อมที่มา โดยหลังบ้านเรียก Gemini 2 รอบ (เลือกเรื่องจากสารบัญ แล้วตอบ)

**Architecture:** ฐานความรู้เป็นไฟล์ JSON ใน `web/kb/` (เผยแพร่พร้อมหน้าเว็บ): `manual.json` สร้างจากคู่มือในแอป, `criteria-2569.json` แปลงจาก PDF แล้วทำสารบัญเรื่องย่อยด้วยมือ, `index.json` บอกเล่มที่ใช้
หลังบ้าน (Apps Script) action `help.ask` ตรวจข้อมูลผู้ป่วย โหลดฐานความรู้จาก `HELPBOT_KB_URL` (cache 1 ชั่วโมง) นับโควตา
เรียก Gemini รอบที่ 1 ให้เลือกหัวข้อคู่มือกับเรื่องย่อย รอบที่ 2 ให้ตอบเป็น JSON แล้วตรวจที่มาทุกข้อกับสิ่งที่ส่งไปจริง
หน้าเว็บมีโมดูล `web/js/helpbot/` วาดปุ่มลอยกับแผงแชท บทสนทนาอยู่ในหน่วยความจำของหน้าเท่านั้น

**Tech Stack:** Google Apps Script (V8) ทดสอบใน Node ด้วย `loadGas` + `makeFakeSvc`, ES modules ไม่มี build step, `node --test` (Node 22), Python + PyMuPDF เฉพาะสคริปต์แปลง PDF ที่ผู้พัฒนารันเอง

**Spec:** `docs/superpowers/specs/2026-12-23-irc-help-chatbot-design.md`

## Global Constraints

- ทำงานใน worktree `C:/Projects/irc-help-chatbot` (branch `irc-help-chatbot`) เท่านั้น ห้าม push และห้ามแตะ `main` หรือ checkout หลัก
- commit ทีละ path: `git add -- <paths> && git commit -m "<msg>" -- <paths>` ข้อความ commit ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- ห้ามเปิด, list, glob หรือ grep โฟลเดอร์ `data-private/` และโฟลเดอร์ระบบเดิม (`IP-Dashboard-main`, `Medical-Receivable-Management-System-main`,
  `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `Super-ERP-main (2)`, `pp-claim-intelligence-main`)
- PDF ต้นฉบับอยู่ที่ `C:/Projects/Intelligence Revenue Center/reference/3_F-Full_หลักเกณฑ์และเงื่อนไขบริการ_ปี2569_17102025_final (2).pdf` อ่านได้ แต่ห้าม commit และห้ามคัดลอกเข้า worktree
- ห้ามเพิ่ม dependency ของ npm และห้ามเพิ่ม build step PyMuPDF ติดตั้งด้วย `pip install --target <scratchpad>/pylib pymupdf` เท่านั้น และไม่อยู่ใน `npm test`
- ใน repo ห้ามมีตัวเลข 13 หลัก ห้ามมีคีย์ `AIza` ข้อมูลทดสอบเป็นของสมมติ HN/AN สมมติขึ้นต้นด้วย `99`
- ห้าม log, audit หรือ cache ข้อความคำถามของผู้ใช้ (cache เก็บได้เฉพาะคำตอบ ใช้ hash ของคำถามเป็น key)
- ข้อความจาก AI แสดงแบบ escape ทั้งหมด ห้ามใช้ `raw()` กับข้อความจาก AI หรือจากฐานความรู้
- Gemini ล้มเหลวต้องใช้ข้อความเดิม `AI_NOKEY`, `AI_BUSY`, `AI_FAILED` (`gas/src/Ai.js`) ห้ามส่งข้อความของ Gemini ต่อ
- Script Properties และค่าเริ่มต้น: `HELPBOT_KB_URL` (ไม่มี = ยังไม่พร้อม), `HELPBOT_ROLES` = `ADMIN`, `HELPBOT_USER_HOURLY` = 20, `HELPBOT_DAILY_MAX` = 30,
  `HELPBOT_GEMINI_API_KEY` (ไม่บังคับ ถอยไปใช้ `GEMINI_API_KEY`), `HELPBOT_MODEL` (ไม่บังคับ ถอยไปใช้ `geminiModel_`)
- ตัวเลขคงที่: เว้นระหว่างคำถาม 5 วินาที, cache ฐานความรู้ 3600 วินาที, cache คำตอบ 3600 วินาที, คำถามไม่เกิน 500 ตัวอักษร,
  history ไม่เกิน 6 รายการ รายการละไม่เกิน 1,500, คำตอบไม่เกิน 2,000, รอบที่ 1 เลือกหัวข้อไม่เกิน 3 และเรื่องย่อยไม่เกิน 4,
  เรื่องย่อยยาวไม่เกิน 8 หน้า, ไฟล์ใน `web/kb/` รวมไม่เกิน 1.5 MB
- ข้อความคงที่ของหลังบ้าน (สะกดตามนี้ทุกตัวอักษร):
  - `HELPBOT_OFF_TOPIC` = `IRIS ตอบได้เฉพาะวิธีใช้ระบบ IRC และหลักเกณฑ์การเบิกจ่าย สปสช. ค่ะ`
  - `HELPBOT_NOT_READY` = `IRIS ยังไม่พร้อมค่ะ กรุณาลองใหม่ภายหลัง`
  - `HELPBOT_ROLE_OFF` = `IRIS ยังไม่เปิดให้บทบาทนี้ค่ะ`
  - `HELPBOT_PATIENT` = `พบข้อความที่อาจเป็นข้อมูลผู้ป่วย (เช่น HN, AN, เลขบัตร, เบอร์โทร หรือชื่อ) กรุณาลบออกก่อนถาม`
  - `HELPBOT_TOO_OFTEN` = `ถามบ่อยเกินไป กรุณารอสักครู่`
  - `HELPBOT_DAY_FULL` = `วันนี้มีการถามครบโควตาแล้ว ลองใหม่พรุ่งนี้`
  - ข้อความไม่พบ = `'IRIS ไม่พบเรื่องนี้ในคู่มือและ' + labels.join(' และ ') + ' ค่ะ ลองถามให้เจาะจงขึ้น หรือติดต่อผู้ดูแลระบบนะคะ'`
    (labels คือ `label` ของทุกเล่มใน `index.json` เล่มเดียวได้ "…ในคู่มือและหลักเกณฑ์ สปสช. ปี 2569 ค่ะ…")
- ข้อความบนหน้าจอ: ปุ่ม `ถาม IRIS`; หัวแผง `IRIS` + `มองเห็นทุกบาท ไม่พลาดทุกเคลม`; ปุ่ม `เริ่มใหม่` และปุ่มปิด (aria-label `ปิด`);
  dialog aria-label `IRIS ผู้ช่วยตอบคำถาม`;
  คำทักทาย (ฟองของ IRIS ตอนยังไม่มีบทสนทนาและหลัง `เริ่มใหม่`) `'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRC หรือ' + labels.join(' และ ') + ' ได้เลยนะคะ'`
  (labels จาก `kb/index.json` ถ้าโหลดไม่ได้ใช้ `['หลักเกณฑ์การเบิกจ่าย สปสช.']`) ไม่มีคำทักทายตามช่วงเวลาหรือช่วงปิดงวด;
  ตัวอย่างคำถาม `นำเข้า REP OPD ยังไง`, `ตรวจ FPG เบิก PP ได้ปีละกี่ครั้ง`, `ดูลูกหนี้คงเหลือสะสมทุกปีงบยังไง`;
  ใต้ช่องพิมพ์ `ห้ามใส่ชื่อ HN AN เลขบัตร หรือเบอร์โทรผู้ป่วย ถ้าระบบพบ จะไม่ส่งคำถาม`; ระหว่างรอ `กำลังหาคำตอบ…`;
  หัวที่มา `ที่มา`; ใต้คำตอบที่พบ `คำตอบจาก AI ตรวจกับที่มาก่อนนำไปใช้`; ปุ่ม `เปิดหน้านี้`, `ลองใหม่`; บรรทัดผู้ดูแลระบบขึ้นต้น `เรื่องที่เลือก: `
- IRIS พูดลงท้าย "ค่ะ/คะ" ไอคอน IRIS (commit แล้ว): `web/img/iris/iris.svg` ที่หัวแผง, `web/img/iris/iris-small.svg` ที่ปุ่มลอยและข้างฟองของ IRIS ฟองของผู้ใช้ไม่มีรูป
  ห้ามใช้ไอคอน IconSaga เป็นโลโก้ของ IRIS (สัญญาอนุญาต §4.2)
- ไอคอนปุ่มในแผงจาก `web/js/icons.js`: `rotate-ccw` (เริ่มใหม่), `close-circle` (ปิด), `open-book` (ที่มาจากคู่มือ), `document` (ที่มาจากหลักเกณฑ์),
  `external-link` (เปิดหน้านี้), `warning` (บรรทัดเตือน) และ `send` ที่ต้องเพิ่มใหม่ (Task 10)
- โครงหน้าจอแชทที่เจ้าของอนุมัติอยู่ในหัวข้อ "หน้าจอแชท" ของสเปก
- รายชื่อบทบาท: `VIEWER, EXECUTIVE, AUDITOR, CLAIM_STAFF, ADMIN` (`ROLES` ใน `gas/src/Roles.js`) ชื่อไทยตาม `ROLE_TH` ใน `web/js/auth-ui.js`

## Review Focus

- ถามต่อหลังคำตอบที่มีตัวเลขยาว (เช่น รหัสหรือจำนวนเงินไม่มีจุลภาค) หรือคำว่า "นายทะเบียน" ต้องไม่ถูกปฏิเสธ เพราะตรวจเฉพาะข้อความของผู้ใช้ ส่วนข้อความของบอทใน history ถูกขัดตัวเลขแทน (Task 4, Task 8)
- คำทั่วไปที่ขึ้นต้นด้วย นาย/นาง (นายจ้าง นายทะเบียน นายแพทย์ นายก นางพยาบาล) วันที่ ช่วงปี และจำนวนเงิน ต้องผ่านด่านข้อมูลผู้ป่วย (Task 4)
- โหลดฐานความรู้ไม่ได้แต่มี cache อยู่ ต้องตอบจาก cache ได้ ส่วนโหลดครั้งแรกไม่ได้ ต้องได้ "IRIS ยังไม่พร้อม…" โดยไม่เรียก Gemini และไม่นับโควตา (Task 5, Task 8)
- AI ส่งที่มาที่ไม่ได้ส่งไปให้ (เลขการ์ดเกิน หน้าอยู่นอกเรื่องที่เลือก เล่มอื่น) หรือ found เป็นจริงแต่คำตอบว่าง ต้องได้ข้อความไม่พบ ไม่มีลิงก์เสีย (Task 7)
- กด Enter ซ้ำระหว่างรอ หรือกด "เริ่มใหม่"/ออกจากระบบระหว่างรอ ต้องมีคำขอค้างได้ทีละหนึ่ง และคำตอบที่มาช้าต้องไม่โผล่ในบทสนทนาใหม่ (Task 10)

---

### Task 1: ฐานความรู้คู่มือ `web/kb/manual.json`

**Files:**
- Create: `scripts/kb-manual.mjs`, `web/kb/manual.json` (สร้างจากสคริปต์)
- Modify: `package.json` (เพิ่ม `"kb:manual": "node scripts/kb-manual.mjs"`)
- Test: `tests/web/kb-manual.test.js`

**Interfaces:**
- Produces: `export async function buildManualKb(): Promise<{ version: string, topics: Topic[] }>`
  - `Topic = { key, title, cap, cards: Card[] }` ตามลำดับ `HELP_TOPICS`
  - `Card = { i, title, href, who, what, steps, notes }`: `i` เริ่มที่ 0 ตามลำดับ `pages`, `who` = `whoCanOpen(capOf(href))` (href เป็น null ได้ `''`), `notes` ไม่มีให้ `[]`
  - `version` = 12 ตัวแรกของ sha256 hex ของ `JSON.stringify(topics)`
  - รันเป็นสคริปต์แล้วเขียน `web/kb/manual.json` ด้วย `JSON.stringify(kb, null, 1) + '\n'`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
// ตั้ง globalThis.location / sessionStorage แบบ tests/web/help-content.test.js ก่อน import
test('committed manual.json matches the manual (run npm run kb:manual)', async () => {
  const committed = JSON.parse(readFileSync(new URL('../../web/kb/manual.json', import.meta.url), 'utf8'));
  assert.deepEqual(committed, await buildManualKb());
});
test('manual kb carries caps and who-can-open text', async () => {
  const kb = await buildManualKb();
  assert.equal(kb.topics.length, HELP_TOPICS.length);
  assert.equal(kb.topics.find((t) => t.key === 'admin').cap, 'admin');
  const login = kb.topics.find((t) => t.key === 'start').cards.find((c) => c.href === '#/login');
  assert.equal(login.who, 'ทุกคน ไม่ต้องเข้าสู่ระบบ');
  assert.match(kb.version, /^[0-9a-f]{12}$/);
  assert.doesNotMatch(JSON.stringify(kb), /\d{13}/);
});
```

- [ ] **Step 2: รัน `node --test tests/web/kb-manual.test.js` ต้องล้มเพราะยังไม่มีสคริปต์**
- [ ] **Step 3: เขียน `buildManualKb()` ใน `scripts/kb-manual.mjs`** ใช้ `HELP_TOPICS`, `loadTopic`, `whoCanOpen`, `capOf` ตั้ง global แบบเทสต์ก่อน import โมดูลเว็บ
- [ ] **Step 4: รัน `npm run kb:manual` แล้วรันเทสต์ ต้องผ่าน**
- [ ] **Step 5: commit** `scripts/kb-manual.mjs web/kb/manual.json package.json tests/web/kb-manual.test.js` ข้อความ `feat(helpbot): manual knowledge base generated from the in-app manual`

### Task 2: เครื่องมือแปลงหลักเกณฑ์

**Files:**
- Create: `scripts/kb/extract_criteria.py`, `scripts/kb/criteria.mjs`, `scripts/kb/README.md`
- Test: `tests/web/kb-criteria-tool.test.js`

**Interfaces:**
- `extract_criteria.py <pdf> <out.json> [--pylib <dir>]` เขียน `[{ "n": 1, "text": "<ข้อความดิบของหน้า>" }, …]` ด้วย `page.get_text()` ของ PyMuPDF (n เริ่มที่ 1)
- Produces (จาก `scripts/kb/criteria.mjs`):
  - `export function cleanCriteriaText(raw: string): string`
  - `export function buildCriteriaDoc({ meta, rawPages }): Doc`
    - `meta` คือเนื้อหาของไฟล์สารบัญ `{ id, label, fy, source, skipped: number[], sections: Section[] }`
    - `Doc = { id, label, fy, source, version, pages: [{ n, text, note? }], skipped, sections }`
    - หน้าที่ข้อความหลังเก็บกวาดสั้นกว่า 30 ตัวอักษรได้ `text: ''` และ `note: 'ไม่มีข้อความ (ภาพหรือหน้าคั่น)'`
    - `version` = 12 ตัวแรกของ sha256 ของ `JSON.stringify({ pages, sections })`
  - `export function checkCriteriaDoc(doc: Doc): string[]` คืนรายการปัญหาเป็นข้อความ (ว่าง = ผ่าน) ตรวจ:
    - id ของเรื่องย่อยขึ้นต้นด้วย `doc.id + ':'` และไม่ซ้ำ
    - `pages: [from, to]` เป็นจำนวนเต็ม 1 ≤ from ≤ to ≤ จำนวนหน้า และ to − from + 1 ≤ 8
    - title ไม่ว่าง และ keywords เป็น array ของข้อความไม่ว่าง
    - ทุกหน้าที่ text ไม่ว่าง อยู่ในเรื่องย่อยอย่างน้อยหนึ่งเรื่อง หรืออยู่ใน `skipped`
    - ไม่มีตัวเลข 13 หลัก และไม่มีรูป `[ก-ฮ][่-๋]? [่-๋]?า` หลงเหลือ
  - CLI: `node scripts/kb/criteria.mjs <raw.json> <sections.json> <out.json>` สร้าง Doc แล้วพิมพ์ผล `checkCriteriaDoc` ถ้ามีปัญหาให้จบด้วย exit code 1 โดยไม่เขียนไฟล์

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
test('cleanCriteriaText rebuilds sara am split by the PDF font', () => {
  assert.equal(cleanCriteriaText('ประจ าที่'), 'ประจำที่');
  assert.equal(cleanCriteriaText('ส านักงาน บ าบัด'), 'สำนักงาน บำบัด');
  assert.equal(cleanCriteriaText('น้ า'), 'น้ำ');
  assert.equal(cleanCriteriaText('ก ่า'), 'ก่ำ');
  assert.equal(cleanCriteriaText('ค่า ราคา 1,600 บาท'), 'ค่า ราคา 1,600 บาท');
});
test('cleanCriteriaText drops the slide footer, emails and blank lines', () => {
  const raw = 'หัวข้อ\n\nNational Health Security Office – NHSO – www.nhso.go.th\nNationalHealthSecurityOffice–NHSO–www.nhso.go.th\nติดต่อ someone.x@example.go.th\n  อัตราจ่าย   360  บาท  ';
  assert.equal(cleanCriteriaText(raw), 'หัวข้อ\nติดต่อ [อีเมล]\nอัตราจ่าย 360 บาท');
});
test('buildCriteriaDoc marks empty pages and checkCriteriaDoc reports problems', () => {
  const meta = { id: 'nhso-t', label: 'ทดสอบ', fy: 2569, source: 'x.pdf', skipped: [2],
    sections: [{ id: 'nhso-t:a', title: 'เรื่อง ก', pages: [1, 1], keywords: ['ก'] }] };
  const doc = buildCriteriaDoc({ meta, rawPages: [{ n: 1, text: 'ข้อความหน้าหนึ่งที่ยาวพอสำหรับการทดสอบ' }, { n: 2, text: ' ' }, { n: 3, text: 'หน้าที่สามยาวพอและไม่อยู่ในเรื่องใดเลยนะ' }] });
  assert.equal(doc.pages[1].note, 'ไม่มีข้อความ (ภาพหรือหน้าคั่น)');
  assert.deepEqual(checkCriteriaDoc(doc).length, 1); // หน้า 3 ไม่อยู่ในเรื่องใดและไม่อยู่ใน skipped
  const bad = { ...doc, sections: [{ id: 'other:a', title: '', pages: [1, 12], keywords: [] }] };
  assert.ok(checkCriteriaDoc(bad).length >= 3);
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: เขียน `scripts/kb/criteria.mjs`** กฎของ `cleanCriteriaText` ตามลำดับ:
  1. แทน `/([ก-ฮ])([่-๋]?) ([่-๋]?)า/g` ด้วย `$1$2$3ำ` (เว้นวรรคธรรมดาเท่านั้น ไม่รวมขึ้นบรรทัด)
  2. ตัดบรรทัดที่เมื่อลบช่องว่างทั้งหมดแล้วเท่ากับ `NationalHealthSecurityOffice–NHSO–www.nhso.go.th`
  3. แทนอีเมลด้วย `[อีเมล]`
  4. ยุบช่องว่างที่ติดกันเป็นช่องเดียว ตัดช่องว่างหัวท้ายบรรทัด และตัดบรรทัดว่าง
- [ ] **Step 4: เขียน `scripts/kb/extract_criteria.py`** (ใส่ `sys.path.insert(0, pylib)` เมื่อมี `--pylib`) และ `scripts/kb/README.md` เป็นภาษาไทย
  บอกขั้นตอนรายปีตามข้อ ง ของสเปก: ติดตั้ง PyMuPDF ลง scratchpad → extract → ทำสารบัญ → build → แก้ `web/kb/index.json` → `npm test` → PR
- [ ] **Step 5: รันเทสต์ ต้องผ่าน แล้ว commit** `scripts/kb/ tests/web/kb-criteria-tool.test.js` ข้อความ `feat(helpbot): criteria PDF extraction and cleaning tools`

### Task 3: เนื้อหาหลักเกณฑ์ปี 2569 และสารบัญเรื่องย่อย

**Files:**
- Create: `scripts/kb/criteria-2569.sections.json`, `web/kb/criteria-2569.json`, `web/kb/index.json`
- Test: `tests/web/kb-criteria.test.js`

**Interfaces:**
- Consumes: `buildCriteriaDoc`, `checkCriteriaDoc` (Task 2)
- Produces:
  - `web/kb/index.json` = `{ "manual": "manual.json", "docs": [ { "file": "criteria-2569.json", "id": "nhso-2569", "label": "หลักเกณฑ์ สปสช. ปี 2569", "fy": 2569 } ] }`
  - `web/kb/criteria-2569.json` ตาม `Doc` ของ Task 2 โดย `id` = `nhso-2569`, `source` = ชื่อไฟล์ PDF ต้นฉบับ

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
test('index.json lists docs that exist and agree with their files', () => {
  const index = readJson('web/kb/index.json');
  assert.equal(index.manual, 'manual.json');
  for (const d of index.docs) {
    assert.match(d.file, /^[a-z0-9-]+\.json$/);
    const doc = readJson('web/kb/' + d.file);
    assert.deepEqual([doc.id, doc.label, doc.fy], [d.id, d.label, d.fy]);
    assert.deepEqual(checkCriteriaDoc(doc), []);
  }
});
test('criteria 2569 covers the whole book', () => {
  const doc = readJson('web/kb/criteria-2569.json');
  assert.equal(doc.pages.length, 400);
  assert.ok(doc.sections.length >= 60, String(doc.sections.length));
  for (const n of [55, 73, 152, 304, 400]) assert.ok(doc.skipped.includes(n), String(n));
});
test('web/kb stays within its size budget', () => {
  const total = readdirSync(KB_DIR).reduce((s, f) => s + statSync(join(KB_DIR, f)).size, 0);
  assert.ok(total <= 1.5 * 1024 * 1024, String(total));
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: ดึงข้อความ** `python scripts/kb/extract_criteria.py "<PDF>" <scratchpad>/criteria-raw.json --pylib <scratchpad>/pylib` (ไฟล์ดิบอยู่ใน scratchpad ไม่ commit)
- [ ] **Step 4: ทำสารบัญ `scripts/kb/criteria-2569.sections.json`** อ่านข้อความทุกหน้าที่เก็บกวาดแล้ว แบ่งเป็นเรื่องย่อยตามเรื่องที่เอกสารเขียน
  (บททั่วไป ผู้ป่วยใน บริการกรณีเฉพาะแต่ละรายการ ผู้ป่วยนอก PP แต่ละบริการ โรคเฉพาะ ฯลฯ) ประมาณ 100 เรื่อง เรื่องละไม่เกิน 8 หน้า
  - id: `nhso-2569:<คำอังกฤษสั้นตัวเล็กคั่นขีด>` เช่น `nhso-2569:pp-fpg-hdl`, `nhso-2569:ip-homeward`
  - title: ชื่อที่เจ้าหน้าที่เรียก
  - keywords: ตัวย่อ รหัส คำที่ใช้กันทั่วไป เช่น `["FPG", "ตรวจน้ำตาล", "เบาหวาน", "PPFS"]`
  - `skipped`: ปก หน้าคั่น และหน้าที่ไม่มีข้อความ (อย่างน้อย 55, 73, 152, 304, 400)
- [ ] **Step 5: build** `node scripts/kb/criteria.mjs <scratchpad>/criteria-raw.json scripts/kb/criteria-2569.sections.json web/kb/criteria-2569.json` ต้องไม่มีปัญหา แล้วเขียน `web/kb/index.json`
- [ ] **Step 6: รัน `node --test tests/web/kb-criteria.test.js tests/repo-hygiene.test.js` ต้องผ่าน**
- [ ] **Step 7: commit** `scripts/kb/criteria-2569.sections.json web/kb/criteria-2569.json web/kb/index.json tests/web/kb-criteria.test.js` ข้อความ `feat(helpbot): NHSO 2569 criteria text and section index`

### Task 4: ด่านข้อมูลผู้ป่วย

**Files:**
- Create: `gas/src/HelpBotGuard.js`
- Test: `tests/gas/helpbot-guard.test.js`

**Interfaces:**
- Produces:
  - `helpbotHasPatientData_(text: string): boolean` ใช้กับคำถามและข้อความ role `user` ใน history
  - `helpbotScrubBotText_(text: string): string` ใช้กับข้อความ role `bot` ใน history: แทนสิ่งที่ด่านจับได้ด้วย `[ตัวเลข]` หรือ `[ชื่อ]` โดยไม่ปฏิเสธ

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
const BLOCK = ['HN 991234', 'hn:99123', 'AN99001', 'เคส 9912345 ทำไง', 'บัตร 1-2345-67890-12-3',
  'โทร 081-234-5678', 'โทร 0812345678', 'เบอร์ 0-2345-6789', 'นายสมชาย ใจดี', 'น.ส.สมหญิง', 'ด.ช. ทดสอบ', 'นางสาวมาลี', '๙๙๑๒๓๔๕'];
const PASS = ['นายจ้างต้องส่งเงินสมทบไหม', 'นายทะเบียนอนุมัติ', 'นายแพทย์ตรวจ', 'นายกเทศมนตรี', 'นางพยาบาลบันทึก',
  'บริการวันที่ 1/10/2568', 'ปี 2568-2569', 'อัตรา 1,600 บาท', 'ยอด 100000.00 บาท', '1,250,000 บาท', 'REP OPD นำเข้ายังไง', 'ตรวจ FPG ปีละกี่ครั้ง'];
test('patient data is caught', () => { for (const s of BLOCK) assert.equal(G.helpbotHasPatientData_(s), true, s); });
test('ordinary questions pass', () => { for (const s of PASS) assert.equal(G.helpbotHasPatientData_(s), false, s); });
test('bot text is scrubbed, not refused', () => {
  assert.equal(G.helpbotScrubBotText_('รหัส 1234567 และ 1,600 บาท'), 'รหัส [ตัวเลข] และ 1,600 บาท');
  assert.equal(G.helpbotScrubBotText_('นายทะเบียนอนุมัติ'), 'นายทะเบียนอนุมัติ');
  assert.equal(G.helpbotHasPatientData_(G.helpbotScrubBotText_('โทร 081-234-5678 นายสมชาย')), false);
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: เขียน `gas/src/HelpBotGuard.js`** แปลงด้วย `thaiToArabic_` ก่อนตรวจ กฎ (จาก ข้อ ค ของสเปก):
  - ตัวเลขติดกัน ≥ 6 หลัก ยกเว้นเมื่ออยู่ติดหลัง `.` หรือ `,` หรือตามด้วย `.` + ตัวเลข (จำนวนเงิน)
  - เลขบัตรมีตัวคั่น `\d[ -]?\d{4}[ -]?\d{5}[ -]?\d{2}[ -]?\d`, โทรศัพท์ `0\d{1,2}[ -]\d{3}[ -]\d{4}` และ `0[ -]\d{4}[ -]\d{4}`
  - `(?<![A-Za-z])(HN|AN)\s*[:.]?\s*\d+` ไม่สนตัวพิมพ์
  - คำนำหน้า `นางสาว|นาง|นาย|น\.ส\.|ด\.ช\.|ด\.ญ\.` (ยาวก่อนสั้น) ตามด้วยช่องว่างไม่เกินหนึ่งตัวและอักษรไทย ยกเว้นเมื่อคำที่ตามมาขึ้นต้นด้วย
    `จ้าง ทะเบียน แพทย์ ก หน้า ทุน อำเภอ` (หลัง นาย) หรือ `พยาบาล` (หลัง นาง)
- [ ] **Step 4: รันเทสต์ ต้องผ่าน แล้ว commit** `gas/src/HelpBotGuard.js tests/gas/helpbot-guard.test.js` ข้อความ `feat(helpbot): patient-data guard for questions`

### Task 5: ค่าตั้งของ IRIS การโหลดฐานความรู้ และ `meta.config`

**Files:**
- Create: `gas/src/HelpBotKb.js`
- Modify: `gas/src/Ai.js` (`geminiCall_` รับ `opt`), `gas/src/Router.js` (`metaConfig_` เพิ่ม `helpbot`)
- Test: `tests/gas/helpbot-kb.test.js`

**Interfaces:**
- Produces:
  - `geminiCall_(svc, prompt, gen, opt)`: `opt` ไม่บังคับ `{ key?: string, model?: string }` ถ้ามีใช้แทน `geminiKey_` / `geminiModel_` พฤติกรรมเดิมไม่เปลี่ยน
  - `helpbotKey_(svc): string` คืน `HELPBOT_GEMINI_API_KEY` หรือ `GEMINI_API_KEY` ถ้าไม่มีทั้งคู่ throw `apiError_('UPSTREAM_FAILED', AI_NOKEY)`
  - `helpbotModel_(svc): string` คืน `HELPBOT_MODEL` ที่ผ่าน `AI_MODEL_RE` หรือ `geminiModel_(svc)`
  - `helpbotRoles_(svc): string[]` แยก `HELPBOT_ROLES` ด้วยจุลภาค ตัดช่องว่าง ตัวพิมพ์ใหญ่ เก็บเฉพาะที่อยู่ใน `ROLES` ว่างแล้วได้ `['ADMIN']`
  - `helpbotPublicConfig_(svc): { roles: string[] } | null` เป็น null เมื่อไม่มี `HELPBOT_KB_URL` หรือไม่มีคีย์
  - `helpbotKb_(svc): Kb` โดย `Kb = { version, labels: string[], manual: { version, topics }, docs: Doc[] }` (Doc ตาม Task 2)
    - ดึง `<HELPBOT_KB_URL ที่มี / ปิดท้าย>index.json` แล้วดึง `manual` และทุก `docs[].file` ผ่าน `svc.http.fetchText`
    - ชื่อไฟล์ต้องผ่าน `/^[a-z0-9-]+\.json$/` สถานะต้องเป็น 200 และ parse ได้ ไม่งั้นถือว่าโหลดไม่ได้
    - `version` = `aiHash_` ของ `manual.version` กับ `version` ของทุกเล่มต่อกัน
    - เก็บด้วย `cachePutJson_(svc, 'hb:kb', kb, 3600)` อ่านก่อนด้วย `cacheGetJson_`
    - ไม่มี URL หรือโหลดไม่ได้และไม่มี cache: throw `apiError_('UPSTREAM_FAILED', HELPBOT_NOT_READY)`
  - `metaConfig_` คืน `helpbot: helpbotPublicConfig_(svc)` เพิ่มจากเดิม

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** (ใช้ `makeFakeSvc({ props, fetch })` และฐานความรู้สมมติใน `tests/fixtures/helpbot-kb.js` ซึ่ง Task 7–8 ใช้ต่อ)
  fixture export `KB_FILES` (ชื่อไฟล์ → ข้อความ JSON) และ `KB` (ผลที่ parse แล้วในรูป `Kb`):
  - `index.json`: เล่มเดียว `{ file: criteria-t.json, id: nhso-t, label: หลักเกณฑ์ทดสอบ, fy: 2569 }`
  - `manual.json`: หัวข้อ `start` (การ์ด 0 `เข้าสู่ระบบ` href `#/login`), `ar-opd` ชื่อ `ลูกหนี้ OPD` (การ์ด 0 `ทะเบียนลูกหนี้`, การ์ด 1 `นำเข้า REP` href `#/ar/opd/rep`),
    `bill`, `dmis`, `fin` (หัวข้อละหนึ่งการ์ด) และ `admin` (cap `admin`)
  - `criteria-t.json`: 3 หน้า ข้อความสมมติ เรื่องย่อย `nhso-t:a` หน้า [1, 2] และ `nhso-t:b` หน้า [3, 3]

```js
test('helpbotKb_ loads index, manual and docs, then serves from cache', () => {
  const r = G.helpbotKb_(svc);
  assert.deepEqual(plain(r.labels), ['หลักเกณฑ์ทดสอบ']);
  assert.equal(fetchCalls.length, 3);
  G.helpbotKb_(svc); assert.equal(fetchCalls.length, 3);
});
test('helpbotKb_ refuses odd file names and a missing URL with the not-ready message', () => {
  // index.json ที่มี "file": "../x.json" และกรณีไม่ตั้ง HELPBOT_KB_URL
  assert.throws(() => G.helpbotKb_(svcNoUrl), (e) => e.apiMessage === 'IRIS ยังไม่พร้อมค่ะ กรุณาลองใหม่ภายหลัง');
});
test('a failed refetch after the cache expires still throws not-ready, and a cached copy is used while valid', () => { /* setNow ข้าม 3601 วินาที */ });
test('roles, key, model and public config', () => {
  assert.deepEqual(plain(G.helpbotRoles_(svcWith({ HELPBOT_ROLES: ' claim_staff, ADMIN ,nope' }))), ['CLAIM_STAFF', 'ADMIN']);
  assert.deepEqual(plain(G.helpbotRoles_(svcWith({}))), ['ADMIN']);
  assert.equal(G.helpbotKey_(svcWith({ GEMINI_API_KEY: 'K1', HELPBOT_GEMINI_API_KEY: 'K2' })), 'K2');
  assert.equal(G.helpbotModel_(svcWith({ HELPBOT_MODEL: 'bad model!' })), 'gemini-2.5-flash');
  assert.equal(G.helpbotPublicConfig_(svcWith({ GEMINI_API_KEY: 'K1' })), null);
  assert.deepEqual(plain(G.helpbotPublicConfig_(svcWith({ GEMINI_API_KEY: 'K1', HELPBOT_KB_URL: 'https://x/kb' }))), { roles: ['ADMIN'] });
});
test('meta.config carries helpbot', () => { /* handle_({ action: 'meta.config' }) → data.helpbot */ });
test('geminiCall_ uses opt.key in the header and opt.model in the URL', () => { /* aiCalls[0].url มี model, headerNames มี x-goog-api-key */ });
```

- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: เขียน `gas/src/HelpBotKb.js` และแก้ `geminiCall_` / `metaConfig_`** ข้อความคงที่ของหลังบ้านทั้งหมดใน Global Constraints ประกาศเป็น const ในไฟล์นี้
- [ ] **Step 4: รัน `node --test tests/gas/helpbot-kb.test.js tests/gas/ai.test.js tests/gas/ai-exec.test.js tests/gas/router.test.js` ต้องผ่าน**
- [ ] **Step 5: commit** ไฟล์ข้างบนกับ fixture ข้อความ `feat(helpbot): settings, knowledge-base loading and meta.config flag`

### Task 6: โควตาของ IRIS

**Files:**
- Create: `gas/src/HelpBotQuota.js`
- Test: `tests/gas/helpbot-quota.test.js`

**Interfaces:**
- Produces: `helpbotThrottle_(svc, ctx): void` throw `apiError_('CONFLICT', HELPBOT_TOO_OFTEN)` หรือ `apiError_('CONFLICT', HELPBOT_DAY_FULL)`
  - เว้นระหว่างคำถาม: cache `hb:cool:<username>` 5 วินาที
  - ต่อชั่วโมง: cache `hb:hour:<username>:<nowIso().slice(0,13)>` เทียบ `HELPBOT_USER_HOURLY` (ค่าที่ไม่ใช่จำนวนเต็มบวกใช้ 20)
  - ต่อวัน: ใน `svc.lock.withLock` อ่าน prop `HELPBOT_DAY` = `{"d":"<YYYY-MM-DD ตามเวลาไทย>","n":<int>}` วันไม่ตรงนับ 0 ใหม่ เทียบ `HELPBOT_DAILY_MAX` (ไม่ถูกต้องใช้ 30)
  - ผ่านทุกด่านแล้วจึงบันทึกทั้งสามตัวนับ (ด่านที่ไม่ผ่านไม่นับเพิ่ม)

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
test('cooldown of 5 seconds', () => { th(); assert.throws(th, msg('ถามบ่อยเกินไป กรุณารอสักครู่')); advance(5001); th(); });
test('20 per hour per user by default, other users unaffected', () => { /* 20 ครั้งห่างกัน 6 วินาที ครั้งที่ 21 ล้ม ผู้ใช้อื่นยังถามได้ */ });
test('30 per day for everyone by default; the count restarts at Bangkok midnight', () => {
  /* ผู้ใช้หลายคนรวม 30 ครั้ง ครั้งที่ 31 ได้ 'วันนี้มีการถามครบโควตาแล้ว ลองใหม่พรุ่งนี้'; ตั้งเวลาเป็น 00:00:01+07:00 วันถัดไปแล้วถามได้ */
});
test('settings override defaults and bad values fall back', () => { /* HELPBOT_DAILY_MAX: '2' → ครั้งที่ 3 ล้ม; 'abc' → 30 */ });
test('the daily count is written under the lock', () => { /* lockCalls เพิ่มขึ้น */ });
```

- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: เขียน `gas/src/HelpBotQuota.js`**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน แล้ว commit** ข้อความ `feat(helpbot): per-user and daily question quotas`

### Task 7: prompt สองรอบ และการตรวจผลจาก AI

**Files:**
- Create: `gas/src/HelpBotPrompt.js`
- Test: `tests/gas/helpbot-prompt.test.js`

**Interfaces:**
- Consumes: `Kb` (Task 5), `aiJsonParse_`, `aiStr_` (`gas/src/AiExec.js`)
- Produces:
  - `HELPBOT_ROLE_TH`: สำเนาของ `ROLE_TH` ใน `web/js/auth-ui.js` (มีเทสต์เทียบ)
  - `helpbotVisibleTopics_(manual, caps: string[]): Topic[]` เฉพาะหัวข้อที่ `caps` มี `cap`
  - `helpbotRoutePrompt_(topics, docs, history, question): string` บรรทัดแรกเป็น `IRIS-STEP: route`
    ใส่สารบัญคู่มือ (key, title, ชื่อการ์ด) และสารบัญเรื่องย่อยของทุกเล่ม (id, title, หน้า, keywords, ป้ายชื่อและปีของเล่ม) history 2 รอบล่าสุด
    และขอ JSON `{"topics":[],"sections":[],"offTopic":false}`
  - `helpbotRouteNormalize_(obj, topics, docs): { topics: string[], sections: string[], offTopic: boolean } | null`
    เก็บเฉพาะ key/id ที่มีจริง ไม่ซ้ำ ตัดที่ 3 และ 4 รายการ obj ไม่ใช่ object คืน null
  - `helpbotAnswerPrompt_(roleTh, topics, pages, history, question): string` บรรทัดแรก `IRIS-STEP: answer`
    `pages` = `[{ doc, label, n, text }]` แต่ละหน้าขึ้นต้น `[<label> หน้า <n>]` ข้อมูลอยู่ใน `<MANUAL>…</MANUAL>` และ `<CRITERIA>…</CRITERIA>`
    โดย escape `<` เป็น `\u003c` แบบ `execAiPrompt_` กฎตามข้อ ค ของสเปก รวมการพูดในนาม IRIS ลงท้ายค่ะ/คะ,
    กฎหลายเล่ม (บอกปีงบของแต่ละเล่ม ถ้าปีมีผลและคำถามไม่ระบุปี ให้ตอบแยกตามปีพร้อมป้ายชื่อ) และรูปแบบ JSON
    `{"found":bool,"answer":"","sources":[{"kind":"manual","topic":"","card":0},{"kind":"criteria","doc":"","pages":[0,0]}]}`
  - `helpbotAnswerNormalize_(obj, sentTopics, sentRanges): { found, answer, sources } | null`
    - `sentRanges` = `[{ doc, from, to }]` ของเรื่องย่อยที่ส่งไป
    - การ์ดต้องเป็นจำนวนเต็มในช่วงการ์ดของหัวข้อที่ส่งไป หน้าต้องเป็นจำนวนเต็ม from ≤ to และอยู่ในช่วงของ `sentRanges` เล่มเดียวกัน ที่มาซ้ำตัดทิ้ง
    - คำตอบผ่าน `aiStr_(…, 2000)` (คงการขึ้นบรรทัด)
    - found ไม่เป็นจริง คำตอบว่าง หรือไม่เหลือที่มา ได้ `{ found: false, answer: '', sources: [] }`
    - คืน null เมื่อ obj ไม่ใช่ object

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
test('HELPBOT_ROLE_TH matches the web copy', async () => { assert.deepEqual(plain(G.HELPBOT_ROLE_TH), ROLE_TH); });
test('admin topic is visible to admins only', () => {
  assert.ok(!G.helpbotVisibleTopics_(KB.manual, CAPS.CLAIM_STAFF).some((t) => t.key === 'admin'));
  assert.ok(G.helpbotVisibleTopics_(KB.manual, CAPS.ADMIN).some((t) => t.key === 'admin'));
});
test('route normalize keeps known, visible, capped choices', () => {
  const r = G.helpbotRouteNormalize_({ topics: ['ar-opd', 'admin', 'nope', 'ar-opd', 'bill', 'dmis', 'fin'], sections: ['nhso-t:a', 'x:y'], offTopic: 'yes' }, visible, KB.docs);
  assert.deepEqual(plain(r), { topics: ['ar-opd', 'bill', 'dmis'], sections: ['nhso-t:a'], offTopic: false });
  assert.equal(G.helpbotRouteNormalize_('oops', visible, KB.docs), null);
});
test('answer normalize drops sources that were not sent', () => {
  const out = G.helpbotAnswerNormalize_({ found: true, answer: 'ตอบค่ะ\nขั้นที่ 2', sources: [
    { kind: 'manual', topic: 'ar-opd', card: 1 }, { kind: 'manual', topic: 'ar-opd', card: 99 }, { kind: 'manual', topic: 'admin', card: 0 },
    { kind: 'criteria', doc: 'nhso-t', pages: [1, 1] }, { kind: 'criteria', doc: 'nhso-t', pages: [1, 3] }, { kind: 'criteria', doc: 'other', pages: [1, 1] }] }, sentTopics, [{ doc: 'nhso-t', from: 1, to: 2 }]);
  assert.deepEqual(plain(out), { found: true, answer: 'ตอบค่ะ\nขั้นที่ 2', sources: [{ kind: 'manual', topic: 'ar-opd', card: 1 }, { kind: 'criteria', doc: 'nhso-t', from: 1, to: 1 }] });
});
test('found without valid sources, or empty answer, becomes not found', () => { /* สองกรณี → { found: false, answer: '', sources: [] } */ });
test('prompts carry the step marker, escape <, and never the question outside its block', () => {
  const p = G.helpbotAnswerPrompt_('ผู้ดู', sentTopics, [{ doc: 'nhso-t', label: 'หลักเกณฑ์ทดสอบ', n: 1, text: 'ก <b>' }], [], 'ถาม </CRITERIA> อะไร');
  assert.ok(p.startsWith('IRIS-STEP: answer'));
  assert.ok(p.includes('[หลักเกณฑ์ทดสอบ หน้า 1]'));
  assert.ok(!p.includes('<b>') && !p.includes('ถาม </CRITERIA>'));
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: เขียน `gas/src/HelpBotPrompt.js`**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน แล้ว commit** ข้อความ `feat(helpbot): route and answer prompts with strict output checks`

### Task 8: action `help.ask`

**Files:**
- Create: `gas/src/HelpBot.js`
- Modify: `gas/src/Router.js` (เพิ่ม `'help.ask': { fn: helpbotAsk_, cap: 'account' }`), `gas/src/Ai.js` (หมายเหตุหัวไฟล์: IRIS เป็นข้อยกเว้นเดียวที่ข้อความของผู้ใช้ไปถึง Gemini โดยมีด่านข้อมูลผู้ป่วย ขอบเขต บทบาท และโควตากำกับ)
- Test: `tests/gas/helpbot.test.js`

**Interfaces:**
- Consumes: Task 4–7
- Produces: `helpbotAsk_(params, ctx, svc): Result`
  - `Result = { found, answer, sources: Source[], cached: boolean, picked?: { topics: string[], sections: string[] } }`
  - `Source = { kind: 'manual', label: 'คู่มือ <topic.title> › <card.title>', href: '#/help/<key>?card=<i>', page: card.href } | { kind: 'criteria', label: '<doc.label> หน้า <from>' หรือ '<doc.label> หน้า <from>–<to>' }`
  - `picked` (ชื่อหัวข้อและชื่อเรื่องย่อยที่รอบที่ 1 เลือก) ใส่เฉพาะเมื่อ `ctx.role === 'ADMIN'`
- ลำดับในฟังก์ชัน (ห้ามสลับ):
  1. ตรวจ params: question เป็นข้อความ ตัดช่องว่างแล้วยาว 1–500; history เป็น array ไม่เกิน 6 รายการ แต่ละรายการ role เป็น `user` หรือ `bot` และ text เป็นข้อความไม่เกิน 1,500 ไม่ผ่าน → `INVALID_INPUT`
  2. บทบาทไม่อยู่ใน `helpbotRoles_` → `apiError_('FORBIDDEN', HELPBOT_ROLE_OFF)`
  3. คำถามหรือ history role `user` มีข้อมูลผู้ป่วย → audit `{ blocked: 'patient' }` แล้ว `apiError_('INVALID_INPUT', HELPBOT_PATIENT)`; history role `bot` ผ่าน `helpbotScrubBotText_`
  4. `helpbotKey_(svc)` แล้ว `helpbotKb_(svc)`
  5. ถ้า history ว่าง: key `'hb:ans:' + aiHash_(role + '|' + kb.version + '|' + คำถามตัวเล็กยุบช่องว่าง)` เจอใน cache → audit แล้วคืนพร้อม `cached: true`
  6. `helpbotThrottle_(svc, ctx)`
  7. รอบที่ 1: `geminiCall_(svc, helpbotRoutePrompt_(…), { temperature: 0, maxOutputTokens: 1024, responseMimeType: 'application/json' }, { key, model: helpbotModel_(svc) })`
     ผ่าน `aiJsonParse_` + `helpbotRouteNormalize_` ได้ null → `apiError_('UPSTREAM_FAILED', AI_FAILED)`
     offTopic → `{ found: false, answer: HELPBOT_OFF_TOPIC, sources: [] }`; ไม่เลือกอะไรเลย → ข้อความไม่พบ (ทั้งสองกรณีไม่ทำรอบที่ 2)
  8. รอบที่ 2: `geminiCall_` ด้วย `{ temperature: 0.2, maxOutputTokens: 4096, responseMimeType: 'application/json' }` ส่งเฉพาะหัวข้อและหน้าที่เลือก ตรวจด้วย `helpbotAnswerNormalize_` (null → `AI_FAILED`) found เป็นเท็จ → ข้อความไม่พบ
  9. แปลงที่มาเป็น `Source` เก็บ cache คำตอบ (เฉพาะเมื่อ history ว่าง, 3600 วินาที, ไม่รวม `picked`) แล้ว audit
     `audit_(svc, ctx, 'help.ask', 'help', '-', { found, topics, sections, cached })`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** (fake Gemini ตอบตามบรรทัดแรกของ prompt ฐานความรู้จาก fixture ของ Task 5 ล็อกอินด้วย `createUser_` + `authLogin_` แบบ `tests/gas/ai.test.js`)

```js
test('admin asks: two Gemini calls, sources mapped, picked shown, audit has no text', () => {
  const r = ask(adminTok, { question: 'นำเข้า REP OPD ยังไง' });
  assert.equal(r.ok, true); assert.equal(aiCalls.length, 2);
  assert.ok(aiCalls[0].body.contents[0].parts[0].text.startsWith('IRIS-STEP: route'));
  assert.deepEqual(plain(r.data.sources[0]), { kind: 'manual', label: 'คู่มือ ลูกหนี้ OPD › นำเข้า REP', href: '#/help/ar-opd?card=1', page: '#/ar/opd/rep' });
  assert.ok(r.data.picked);
  const row = sheets.core.AUDIT.at(-1); assert.equal(row.action, 'help.ask'); assert.ok(!row.detail.includes('REP OPD'));
});
test('a role outside HELPBOT_ROLES is refused before any network call', () => { /* viewer → FORBIDDEN 'IRIS ยังไม่เปิดให้บทบาทนี้ค่ะ'; aiCalls 0; fetchCalls 0 */ });
test('patient data is refused before KB, quota and Gemini', () => { /* 'HN 991234' → INVALID_INPUT HELPBOT_PATIENT; aiCalls 0; fetchCalls 0; HELPBOT_DAY ไม่เปลี่ยน; audit blocked */ });
test('a follow-up after an answer quoting a long number is not refused', () => { /* history: [{role:'user',...},{role:'bot',text:'รหัส 1234567'}] → ok และ prompt รอบ 1 มี '[ตัวเลข]' */ });
test('off-topic and nothing-picked skip the second call', () => { /* aiCalls 1; answer = HELPBOT_OFF_TOPIC หรือข้อความไม่พบ */ });
test('a repeated first question is served from cache without quota or Gemini', () => { /* cached:true; aiCalls ไม่เพิ่ม; HELPBOT_DAY.n ไม่เพิ่ม */ });
test('KB not ready: fixed message, no Gemini, no quota', () => { /* fetch 404 → 'IRIS ยังไม่พร้อมค่ะ กรุณาลองใหม่ภายหลัง' */ });
test('Gemini 429 gives AI_BUSY; broken JSON gives AI_FAILED', () => {});
test('bad input', () => { /* '', 501 ตัว, history 7 รายการ, role อื่น, text 1501 → INVALID_INPUT */ });
test('non-admins get no picked', () => {});
```

- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: เขียน `gas/src/HelpBot.js` เพิ่ม route และแก้หมายเหตุใน `Ai.js`**
- [ ] **Step 4: รัน `npm test` ต้องผ่านทั้งหมด** (เทสต์ที่ล็อกรายการ action ไว้ ถ้าล้มเพราะมี `help.ask` ให้เพิ่มค่าที่คาด ห้ามลบ assertion)
- [ ] **Step 5: commit** ข้อความ `feat(helpbot): help.ask action`

### Task 9: dev server

**Files:**
- Modify: `scripts/dev-data.mjs` (`makeGeminiFake`, เพิ่ม `makeKbFetch`), `scripts/dev-server.mjs`
- Test: `tests/web/dev-helpbot.test.js`

**Interfaces:**
- `makeGeminiFake()` เมื่อ prompt ขึ้นต้น `IRIS-STEP: route` ตอบ `{"topics":["start"],"sections":[<id แรกของเล่มแรกในสารบัญ>],"offTopic":false}`
  (ดึง id จากข้อความ prompt) เมื่อขึ้นต้น `IRIS-STEP: answer` ตอบ found พร้อมคำตอบที่ขึ้นต้น `[ตัวอย่างจากระบบทดลอง] ` และที่มาคือ `start` การ์ด 0 กรณีอื่นตอบแบบเดิม
- `makeKbFetch(base, inner)` คืน fetch ที่ตอบไฟล์จาก `web/kb/` เมื่อ URL ขึ้นต้นด้วย `base` นอกนั้นส่งต่อให้ `inner`
- dev props เพิ่ม `HELPBOT_KB_URL: 'http://dev.local/kb/'` และ `HELPBOT_ROLES: 'VIEWER,EXECUTIVE,AUDITOR,CLAIM_STAFF,ADMIN'`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**: `makeGeminiFake` ตอบ JSON รอบ route ที่มี sections และ JSON รอบ answer ที่ขึ้นต้น `[ตัวอย่างจากระบบทดลอง]`; `makeKbFetch` ตอบ `index.json` จากดิสก์ และส่ง URL อื่นต่อให้ `inner`
- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: แก้ `scripts/dev-data.mjs` และ `scripts/dev-server.mjs`**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน แล้ว commit** ข้อความ `chore(helpbot): dev server answers IRIS with synthetic data`

### Task 10: ปุ่มและแผงแชท IRIS ในหน้าเว็บ

**Files:**
- Create: `web/js/helpbot/model.js`, `web/js/helpbot/panel.js`
- Modify: `web/js/shell.js` (`renderShell` เพิ่ม `<div id="iris"></div>` ต่อจาก `<main>`, `refreshShell` เรียก `syncHelpbot(cfg)`), `web/css/app.css`, `web/js/icons.js` (ไอคอน `send`)
- Test: `tests/web/helpbot.test.js` (ใช้ `installDom` จาก `tests/helpers/fake-dom.js`)

**Interfaces:**
- Consumes: action `help.ask` (Task 8), `meta.config.helpbot` (Task 5), `capOf` (`web/js/nav.js`), `getSession` (`web/js/session.js`)
- Produces (`model.js`, ไม่แตะ DOM):
  - `canUseHelpbot(config, session): boolean` เป็นจริงเมื่อ `config?.helpbot?.roles` มี `session?.user?.role`
  - `historyFor(messages): { role, text }[]` 6 รายการล่าสุดที่เป็นคำถามหรือคำตอบที่สำเร็จ ข้อความ role `bot` ตัดที่ 1,500
  - `greetingText(labels: string[] | null): string` คำทักทายตาม Global Constraints
- Produces (`panel.js`):
  - `syncHelpbot(config): void` วาดหรือลบปุ่มตาม `canUseHelpbot` ถ้า username เปลี่ยนหรือออกจากระบบ ล้างบทสนทนา ปิดแผง และทิ้งคำขอที่ค้าง
  - การทำงานของแผง:
    - Enter ส่ง Shift+Enter ขึ้นบรรทัด ระหว่างรอปิดช่องพิมพ์และปุ่มส่ง (คำขอค้างได้ทีละหนึ่ง)
    - ปฏิเสธเพราะข้อมูลผู้ป่วย (`INVALID_INPUT`): ข้อความคงอยู่ในช่องพิมพ์ และไม่ใส่ในบทสนทนา
    - ข้อผิดพลาดอื่น: ฟองข้อความของหลังบ้านพร้อมปุ่ม `ลองใหม่`
    - คำตอบ: escape ทุกข้อความ คงการขึ้นบรรทัด ใต้คำตอบมี `ที่มา` และลิงก์ `href` ของที่มาแบบคู่มือ
      ปุ่ม `เปิดหน้านี้` เมื่อ `page` เปิดได้ตาม `capOf(page)` กับ caps ของ session
    - ที่มาแบบหลักเกณฑ์เป็นข้อความล้วน บรรทัด `คำตอบจาก AI ตรวจกับที่มาก่อนนำไปใช้` เมื่อ found
    - `picked` แสดงเป็นบรรทัด `เรื่องที่เลือก: ` ต่อด้วยชื่อหัวข้อและเรื่องย่อยคั่นด้วยจุลภาค
  - การเปิดปิดและการเข้าถึง:
    - แผงเป็น `role="dialog"` เปิดแล้วโฟกัสช่องพิมพ์ Esc ปิด รายการข้อความมี `aria-live="polite"`
    - ปิดแผงแล้วบทสนทนายังอยู่ `เริ่มใหม่` ล้างบทสนทนาและทิ้งคำขอที่ค้าง
    - คำทักทายโหลด `kb/index.json` ด้วย `fetch` ครั้งแรกที่เปิดแผง ฟองของ IRIS มีรูป `iris-small.svg` ห้ามใช้ localStorage หรือ sessionStorage เก็บบทสนทนา
  - ไอคอน `send`: ใช้เครื่องมือ IconSaga (`search_icons` คำว่า "send" แล้ว `get_icon` แบบ duo) เขียนเป็นรายการใน `SHAPES` ของ `web/js/icons.js` ตามรูปแบบเดิม
    (เส้นเป็น currentColor ส่วนเน้นใช้ `%a`/`%n`) ถ้าใช้เครื่องมือไม่ได้ ให้วาดลูกศรส่งเองด้วยรูปแบบเดียวกัน
  - CSS: ปุ่มลอยมุมขวาล่าง แผงกว้าง 400px ชิดขวา จอกว้างไม่เกิน 640px แผงเต็มจอ ใช้ตัวแปรสีเดิมของ `app.css`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
test('button only for roles in helpbot.roles', () => { /* config roles ['ADMIN']: admin เห็น '.iris-fab' ข้อความ 'ถาม IRIS'; claim ไม่เห็น; helpbot null ไม่เห็น; signed out ไม่เห็น */ });
test('ask shows an escaped answer with sources and an open-page button', async () => {
  // api('help.ask') ตอบ { found: true, answer: 'ทำแบบนี้ค่ะ <b>\nขั้นที่ 2', sources: [manual(page '#/ar/opd/rep'), criteria], cached: false }
  // คาด: ข้อความแสดง '<b>' เป็นตัวอักษร, มี 'ที่มา', ลิงก์ href '#/help/ar-opd?card=1', ปุ่ม 'เปิดหน้านี้', 'คำตอบจาก AI ตรวจกับที่มาก่อนนำไปใช้'
});
test('history sent on the follow-up holds earlier turns only', async () => { /* params.history ครั้งที่สอง = [{role:'user',...},{role:'bot',...}] */ });
test('patient-data refusal keeps the text in the box and out of the conversation', async () => {});
test('one request at a time; a late answer after เริ่มใหม่ or logout is dropped', async () => {});
test('admin sees picked; Esc closes; reopening keeps the conversation', async () => {});
test('model: historyFor trims bot text and keeps the last 6; greetingText', () => {
  assert.equal(greetingText(['หลักเกณฑ์ สปสช. ปี 2569']), 'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRC หรือหลักเกณฑ์ สปสช. ปี 2569 ได้เลยนะคะ');
  assert.equal(greetingText(['ก', 'ข']), 'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRC หรือก และ ข ได้เลยนะคะ');
  assert.equal(greetingText(null), 'สวัสดีค่ะ ไอริสเองค่ะ 👋 ถามวิธีใช้ระบบ IRC หรือหลักเกณฑ์การเบิกจ่าย สปสช. ได้เลยนะคะ');
});
test('empty panel shows the greeting with the IRIS avatar and three example questions that ask at once', async () => {});
test('the send icon exists', () => { /* hasIcon('send') */ });
```

- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: เขียน `model.js`, `panel.js` แก้ `shell.js` และเพิ่ม CSS**
- [ ] **Step 4: รัน `npm test` ต้องผ่านทั้งหมด** (เทสต์ shell เดิมที่ล็อก markup ไว้ ถ้าล้มเพราะ `<div id="iris">` ให้เพิ่มค่าที่คาด)
- [ ] **Step 5: ลองในเบราว์เซอร์** `npm run dev` ล็อกอิน `admin` / `123456` ถามตัวอย่างคำถาม เห็นคำตอบ `[ตัวอย่างจากระบบทดลอง]` ที่มา และลิงก์ไปคู่มือ ลองบนจอแคบว่าแผงเต็มจอ
- [ ] **Step 6: commit** ข้อความ `feat(helpbot): IRIS chat button and panel`

### Task 11: ลิงก์ไปการ์ดในหน้าคู่มือ

**Files:**
- Modify: `web/js/views/help.js`, `web/css/app.css`
- Test: `tests/web/help-view.test.js`

**Interfaces:**
- การ์ดทุกใบใน `renderTopic` มี `id="help-card-<i>"` (i เริ่ม 0 ตามลำดับ `pages` ตรงกับ `Card.i` ของ Task 1)
- `mount(root, { params, query })`: เมื่อ `query.card` เป็นจำนวนเต็มที่มีการ์ดนั้น ใส่ class `help-card-hit` แล้วเรียก `scrollIntoView` (ถ้ามี) ค่าอื่นไม่ทำอะไร

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**: `?card=1` ได้ class บนการ์ดใบที่สอง; `?card=99`, `?card=x` และ `?card=-1` ไม่พังและไม่มีการ์ดใดได้ class
- [ ] **Step 2: รันเทสต์ ต้องล้ม**
- [ ] **Step 3: แก้ `help.js` และเพิ่ม CSS เน้นการ์ด**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน แล้ว commit** ข้อความ `feat(help): link straight to one card of a manual topic`

### Task 12: คู่มือในแอป คู่มือติดตั้ง และ README

**Files:**
- Modify: `web/js/help/topics/start.js` (การ์ด `ถาม IRIS`, `href: null`), `web/js/help/menu.js` (เพิ่ม `'ถาม IRIS'` ใน pages ของหัวข้อ start), `web/kb/manual.json` (`npm run kb:manual`), `README.md`
- Create: `docs/setup/13-IRIS-ผู้ช่วยตอบคำถาม.md`

**Interfaces:**
- การ์ดในคู่มือบอก: กดปุ่ม `ถาม IRIS` มุมขวาล่าง, ถามได้เรื่องวิธีใช้ระบบและหลักเกณฑ์ สปสช., ทุกคำตอบมีที่มาให้ตรวจ, ห้ามใส่ข้อมูลผู้ป่วยและระบบจะไม่ส่งถ้าพบ,
  ปุ่มยังไม่ขึ้นแปลว่ายังไม่เปิดให้บทบาทนั้น, บทสนทนาหายเมื่อรีเฟรช
- คู่มือติดตั้งบอก:
  - ตั้ง Script Properties (ชื่อและค่าเริ่มต้นตาม Global Constraints) `HELPBOT_KB_URL` = `https://<บัญชี>.github.io/<repo>/kb/`
  - ดูระดับคีย์ใน Google AI Studio แล้วปรับ `HELPBOT_DAILY_MAX`
  - ขั้นทดลองตามข้อ จ ของสเปก แล้วเปิดให้ทุกบทบาทด้วย `HELPBOT_ROLES`
  - ขั้นเปลี่ยนเอกสารรายปี (อ้าง `scripts/kb/README.md`)
  - หลังเผยแพร่หลังบ้านต้องกด New version
- README เพิ่มบรรทัด `13. [13 เปิดใช้ IRIS ผู้ช่วยตอบคำถาม](docs/setup/13-IRIS-ผู้ช่วยตอบคำถาม.md)`

- [ ] **Step 1: แก้คู่มือในแอป แล้วรัน `npm run kb:manual`**
- [ ] **Step 2: รัน `npm test` ต้องผ่าน** (รวม `help-content.test.js` ที่ห้ามตัวเลขยาว และ `kb-manual.test.js`)
- [ ] **Step 3: เขียนคู่มือติดตั้งและ README แล้ว commit** ข้อความ `docs(helpbot): manual card, setup guide and README`

### Task 13: ชุดทดลองของเจ้าของ

**Files:**
- Create: `docs/helpbot/คำถามทดสอบ.md`, `docs/helpbot/ตรวจตารางอัตราจ่าย.md`

**Interfaces:**
- Consumes: `web/kb/manual.json`, `web/kb/criteria-2569.json`
- `คำถามทดสอบ.md`: ตาราง 20 แถว คอลัมน์ `ข้อ | คำถาม | ที่มาที่ถูก | ผลที่ควรได้ | ผลจริง | ผ่าน?`
  - วิธีใช้ระบบ 5 ข้อ, กฎที่ต้องอ่านตารางอัตราจ่าย 5 ข้อ, ใช้คำไม่ตรงเอกสาร 3 ข้อ, ไม่มีในทั้งสองแหล่ง 3 ข้อ, นอกเรื่อง 2 ข้อ, มีข้อมูลผู้ป่วยสมมติ 2 ข้อ (HN ขึ้นต้น 99)
  - ที่มาที่ถูกอ้างการ์ดคู่มือ (`ชื่อหัวข้อ › ชื่อการ์ด`) หรือเลขหน้าที่ตรวจแล้วว่ามีคำตอบจริงใน `criteria-2569.json`
  - ส่วนท้ายบอกวิธีใช้บรรทัด `เรื่องที่เลือก:` ที่ผู้ดูแลระบบเห็น
- `ตรวจตารางอัตราจ่าย.md`: ทุกหน้าที่มีอัตราจ่ายเป็นตาราง (อย่างน้อยหน้า 96–104 ของ PP) ต่อหน้าแสดงเลขหน้า ข้อความที่ดึงได้ และช่อง `ตรงกับ PDF? / ที่ผิด`

- [ ] **Step 1: เขียนทั้งสองไฟล์ จากการเปิดอ่าน `web/kb/` จริง**
- [ ] **Step 2: รัน `node --test tests/repo-hygiene.test.js` ต้องผ่าน และตรวจว่าไม่มีตัวเลข 13 หลัก**
- [ ] **Step 3: commit** ข้อความ `docs(helpbot): owner's trial questions and rate-table check list`
