# ศูนย์นำเข้าไฟล์ (phase 1: ลูกหนี้ OPD) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** หน้า `#/import` "ศูนย์นำเข้าไฟล์" รับไฟล์ HOSxP ข้อมูลรับบริการผู้ป่วยนอก (และไฟล์แถว CR) กับไฟล์ STM หลายไฟล์ในครั้งเดียว รู้ชนิดไฟล์จากแม่แบบที่บันทึกไว้ แล้วนำเข้าเป็นสองขั้น: ขั้นที่ 1 ตั้งหนี้ OPD ทุกกลุ่ม (กติกาเดียวกับ `#/ar/OPD/setup`) ขั้นที่ 2 REP ทุกชีตรายละเอียดของทุกไฟล์ เป็น import เดียวต่อทะเบียนต่อผู้จ่าย

**Architecture:** ไม่แก้ backend ทุกอย่างอยู่ในเบราว์เซอร์และส่งผ่าน `ar.import.*` เดิม แยกส่วนตรวจ/นำเข้าของหน้าตั้งหนี้ทุกกลุ่มออกเป็นชิ้น `opd-setup-step.js` ที่สองหน้าใช้ร่วมกัน (ห้ามคัดลอก) แล้วสร้างโฟลเดอร์ `web/js/import/` ที่มีส่วนจำแนกไฟล์ (pure), ส่วนรวมแถว REP (pure), ส่วนวนนำเข้า REP ต่อทะเบียน/ผู้จ่าย, ส่วนรายการไฟล์ (DOM) และส่วนขั้นที่ 2 (DOM) หน้า `views/import-hub.js` ประกอบทั้งหมด

**Tech Stack:** ES modules ไม่มี build step (`web/js`), `node --test` (`npm test`), fake DOM `tests/helpers/fake-dom.js` (`installDom`, `fire`, `flush`, `xlsxFile`), dev server `npm run dev`

**Spec:** `docs/superpowers/specs/2026-12-23-irc-import-hub-design.md` (อ่านคู่กับ `2026-12-21-irc-ar-opd-setup-all-design.md` ข้อ 6.3–6.6)

## Global Constraints

- ทำงานใน worktree `C:/Projects/irc-import-hub` (branch `irc-import-hub`) เท่านั้น ห้ามแก้หรือ checkout ในโฟลเดอร์หลัก `C:/Projects/Intelligence Revenue Center` ห้าม push ห้ามเปิด PR
- ไม่แก้ `gas/src` เลย (spec ข้อ 2: phase 1 ไม่ต้องแก้ backend)
- ข้อมูลผู้ป่วย: fixture เป็นข้อมูลสังเคราะห์ (HN ขึ้นต้น `99`) ห้ามมีเลข 13 หลัก **ห้ามเปิด อ่าน list glob หรือ grep `data-private/`** และโฟลเดอร์ระบบเดิม (`Super-ERP-main (2)`, `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `IP-Dashboard-main`, `Medical-Receivable-Management-System-main`, `pp-claim-intelligence-main`) Task 9 เป็นงานของ session หลักเท่านั้น subagent ห้ามทำ
- ข้อความผิดพลาด คำเตือน และ AUDIT บอกได้แค่ชื่อไฟล์ ชีต เลขแถว ชื่อคอลัมน์ จำนวน และยอดเงิน ห้ามมี HN, VN, ชื่อ หรือค่าในแถว (spec 6.10) HTML ที่สร้างห้ามแสดง HN
- ลำดับทะเบียนทุกที่: `OPD_REGS` (`OPD_UC, OPD_OFC, OPD_LGO, OPD_SSS, OPD_OTH`)
- ไฟล์แถว CR ใช้กับ `OPD_UC` เท่านั้น แม่แบบ SETUP/CR อ่านจาก `OPD_UC` (spec 6.2)
- ไม่ยืมแม่แบบในหน้าใหม่ (spec 6.2, 8.8) ไม่เดาคอลัมน์เอง
- เพดานไฟล์ของหน้าใหม่ `HUB_MAX_FILE_BYTES = 25 * 1024 * 1024` จนกว่า Task 9 ผ่าน หน้าอื่นคง 25 MB ตลอด
- หน้าเดิมทุกหน้า (`#/ar/OPD/setup`, `#/ar/:reg/setup`, `#/ar/:reg/rep`) ทำงานเหมือนเดิม test เดิมของหน้าเหล่านั้นต้องผ่านโดยไม่แก้ assertion ยกเว้นที่ task บอกไว้ชัด
- ข้อความบนหน้าจอเป็นภาษาไทย ใช้ข้อความเดิมของหน้าลูกหนี้ให้มากที่สุด ค่าที่ไม่ใช่ข้อความคงที่ต้องผ่าน html`` เพื่อ escape
- `npm test` ต้องผ่านทั้งชุดทุก task (ก่อนเริ่ม: 1737 เทสต์ผ่าน)
- commit ทีละ path (`git add -- <paths>`) ทุก commit ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

1. **วางไฟล์เดิมซ้ำ (ชื่อและขนาดเท่ากัน) ระหว่างรอบ** ต้องไม่เพิ่มแถวในตารางไฟล์ และไม่ทำให้แถว REP ถูกส่งสองเท่า (Task 3 `newFiles`, Task 6 test "the same file dropped twice")
2. **แม่แบบ REP ที่บันทึกไว้ในสองทะเบียน (ยืมไปแล้ว) ทำให้ชีตเข้าได้สองแบบ** ระบบต้องไม่เลือกเอง และการเลือกในแถวหนึ่งต้องใช้กับทุกไฟล์ที่เข้ากับแม่แบบชุดเดียวกัน (Task 3 `choiceKey`, Task 6 test "one pick serves every file with the same templates")
3. **ทะเบียนเดียวมีสองผู้จ่ายในรอบเดียว** ผู้จ่ายที่สองต้องไม่ถูก `ar.import.begin` ระหว่างที่ผู้จ่ายแรกยังรอยืนยัน เพราะ begin ยกเลิก stage ของผู้จ่ายแรก (Task 5 test "a second payer of the same register waits")
4. **ส่วนต่าง ๆ ของหน้าเรียก `busy` วนกันเอง** (ไฟล์ ↔ ขั้นที่ 1 ↔ ขั้นที่ 2) ต้องไม่วนไม่รู้จบ และระหว่างที่ส่วนหนึ่งทำงาน ปุ่มของส่วนอื่นถูกปิด (Task 2 `working()`, Task 8 test "one operation at a time")
5. **ทะเบียนเกิน 30,000 แถว** ทะเบียนนั้นล้มพร้อมคำแนะนำให้แบ่งเป็นรายเดือน ทะเบียนอื่นยังตรวจและนำเข้าได้ (Task 1 `withRowCapHint`, Task 5 test "a register over the row cap fails alone")

---

### Task 1: เพดานไฟล์ปรับได้ และคำแนะนำเมื่อเกิน 30,000 แถว

**Files:**
- Modify: `web/js/ar/view-util.js` (`readWorkbookModel`)
- Modify: `web/js/ar/import-run.js`
- Modify: `web/js/ar/opd-all-run.js` (`stageEntries`)
- Test: `tests/web/ar-import-run.test.js`, `tests/web/ar-opd-all-run.test.js`

**Interfaces:**
- Produces: `readWorkbookModel(file, { maxBytes = MAX_FILE_BYTES } = {})` ข้อความเกินเพดาน `` `ไฟล์ใหญ่เกิน ${maxBytes / (1024 * 1024)} MB` `` (ค่าเดิม 25 ได้ข้อความเดิม "ไฟล์ใหญ่เกิน 25 MB")
- Produces: ใน `import-run.js`: `export const AR_MAX_ROWS = 30000`, `export const SPLIT_MONTH_HINT = 'แบ่งไฟล์เป็นรายเดือนแล้วนำเข้าทีละเดือน'`, `export function withRowCapHint(message: string, rowCount: number): string`

- [ ] **Step 1: เขียน test ที่ล้ม**

```js
test('withRowCapHint adds the month hint only past AR_MAX_ROWS', () => {
  assert.equal(AR_MAX_ROWS, 30000);
  assert.equal(withRowCapHint('จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000', 30001), `จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000 — ${SPLIT_MONTH_HINT}`);
  assert.equal(withRowCapHint('ตรวจไฟล์ไม่สำเร็จ', 30000), 'ตรวจไฟล์ไม่สำเร็จ');
});
test('readWorkbookModel: the size cap is a parameter, 25 MB by default', async () => {
  const dom = installDom(); // sets the fake XLSX (tests/helpers/fake-dom.js); dom.uninstall() at the end
  const big = xlsxFile('a.xlsx', { S: [['HN']] }, { size: 25 * 1024 * 1024 + 1 });
  await assert.rejects(readWorkbookModel(big), { message: 'ไฟล์ใหญ่เกิน 25 MB' });
  await assert.rejects(readWorkbookModel({ ...big, size: 50 * 1024 * 1024 + 1 }, { maxBytes: 50 * 1024 * 1024 }), { message: 'ไฟล์ใหญ่เกิน 50 MB' });
  assert.deepEqual((await readWorkbookModel(big, { maxBytes: 50 * 1024 * 1024 })).sheetNames, ['S']);
});
```

ใน `tests/web/ar-opd-all-run.test.js`: stage ทะเบียนที่มี 30,001 แถวกับ api ปลอมที่โยน `new ApiError('INVALID_INPUT', 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000')` ตอน `ar.import.begin` → `e.state === 'failed'` และ `e.error.endsWith(SPLIT_MONTH_HINT)` ส่วนทะเบียนอื่นในรอบเดียวกันเป็น `ready`

- [ ] **Step 2: รัน test ให้เห็นว่าล้ม** — Run: `node --test tests/web/ar-import-run.test.js tests/web/ar-opd-all-run.test.js` Expected: FAIL (`withRowCapHint` is not exported)
- [ ] **Step 3: ทำ `withRowCapHint`, `maxBytes` และให้ `stageEntries` ใช้ `withRowCapHint(msgOf(err, 'ตรวจไฟล์ไม่สำเร็จ'), e.rows.length)`**
- [ ] **Step 4: รัน test ให้ผ่าน แล้ว `npm test` ทั้งชุด** Expected: PASS ทั้งหมด
- [ ] **Step 5: Commit** — `feat(ar): file size cap as a parameter, month hint past 30,000 rows`

---

### Task 2: แยกส่วนตรวจ/นำเข้าของหน้าตั้งหนี้ทุกกลุ่มเป็นชิ้นที่ใช้ร่วมกัน

ย้ายโค้ด ไม่เขียนกติกาใหม่ (spec 6.4) ผลบนหน้า `#/ar/OPD/setup` ต้องเหมือนเดิมทุกอย่าง

**Files:**
- Create: `web/js/ar/opd-setup-step.js`
- Modify: `web/js/views/ar-opd-setup-all.js` (เหลือ: หัวหน้า แถบทะเบียน markup ประวัติ `allHistoryHtml` `mountSetupFiles` และการต่อสาย)
- Test: `tests/web/ar-opd-setup-step.test.js` (ใหม่), `tests/web/ar-opd-setup-all.test.js` (แก้เฉพาะ test wiring ตาม Step 1)

**Interfaces:**
- Produces: `mountOpdSetupStep(box, { api, source, msgEl, loadEl, unmappedEl, onLoaded = () => {}, onCommitted = () => {}, onChange = () => {} })` → `{ reset(kind: 'files' | 'template'): Promise<void>, cancelAll(): Promise<void>, refresh(): void, working(): boolean, anyImported(): boolean }`
  - `box`: ที่วาด `#s-act` (ปุ่ม `#s-check` "ตรวจสอบไฟล์"), `#s-combine`, `#s-prog`, `#s-regs`, `#s-commit` (`#s-go`, `#s-cancel`), `#s-sum`, `#s-retry` (`#s-again`) id และข้อความเดิมทั้งหมด
  - `loadEl` / `unmappedEl`: ที่วางแบนเนอร์ MAPPING โหลดไม่สำเร็จ และคำเตือนสิทธิที่ไม่มี MAPPING (หน้าเดิมส่ง `#s-load`, `#ar-unmapped` ที่อยู่ใต้แถบทะเบียนเหนือการ์ด)
  - `source`: `{ ready(), idle(), busy(), lock(on), clear() }` ค่าที่ `mountSetupFiles` คืนใช้ได้ทันที `ready()` คืนไฟล์รูปแบบที่ `packSetupFiles` รับ
  - `reset(kind)`: เนื้อของ `beforeChange` เดิม (ยกเลิกทุก stage ล้างแผน และล้าง `#s-sum` เมื่อ `kind === 'files'`) ไม่ reject
  - `cancelAll()`: เหมือนปุ่ม "ยกเลิก" (ยกเลิก stage ล้างแผน เก็บผลรอบที่นำเข้าไปแล้วบางทะเบียน) ไม่ reject
  - `working()`: เฉพาะงานของชิ้นนี้เอง (ตรวจ stage นำเข้า ยกเลิก) **ห้ามรวม `source.busy()`** เพื่อให้หน้าที่ต่อหลายชิ้นถามกันได้โดยไม่วน
  - `anyImported()`: `true` ตั้งแต่ commit ที่มีอย่างน้อยหนึ่งทะเบียน `done` (แม้แผนถูกล้างหลังนำเข้าครบ หรือกด "ยกเลิก" ทีหลัง) กลับเป็น `false` เฉพาะเมื่อ `reset()`
  - `onLoaded(installed: string[] | null)`: เรียกครั้งเดียวเมื่อ `ar.mappings` ตอบ (ทะเบียนที่ติดตั้ง) หรือโหลดไม่สำเร็จ (`null`) หน้าเรียกโหลดประวัติจากตรงนี้
  - `onCommitted()`: หลัง commit ที่มีอย่างน้อยหนึ่งทะเบียนสำเร็จ (จุดเดิมที่เรียก `loadHistory()`)
  - `onChange()`: หลังสถานะของชิ้นนี้เปลี่ยน (จบ `run()`, จบ `load()`) **`refresh()` ห้ามเรียก `onChange`** (กันการวาดวนระหว่างชิ้น)
- Moved (หน้าเดิม re-export จาก `opd-setup-step.js` ให้ test เดิม import ได้ที่เดิม): `STATE_TEXT`, `regSummaryHtml`, `regDetailsHtml`, `commitLabel`, `resultHtml`, `noOwnerHtml`, `unmappedRegsHtml`, `multiOwnerHtml`, `multiRightVisitsHtml`, `crUnusedHtml`

- [ ] **Step 1: แก้ test wiring และเขียน test ของชิ้นใหม่ (ล้ม)**

ใน `tests/web/ar-opd-setup-all.test.js` test "the all-registers page is routed before ar/:reg/setup and wires the shared pieces": รายการสตริงแยกเป็นสองชุด
- source ของหน้า (`ar-opd-setup-all.js`) ต้องมี: `"regTabsHtml('OPD', 'setup')"`, `'mountSetupFiles('`, `"reg: 'OPD_UC'"`, `'mountOpdSetupStep('`
- source ของ `web/js/ar/opd-setup-step.js` ต้องมี: `'splitOpdSetup('`, `'planEntries('`, `'stageEntries('`, `'commitEntries('`, `'cancelEntries('`, `"'ar.mappings'"`, `"'ar.meta'"`, `'skippedRightsHtml(list, null, {'`, `'unmappedRegsHtml('`
- assertion ตำแหน่ง `<div id="s-load"></div>` / `<div id="ar-unmapped"></div>` (หลังแถบทะเบียน ก่อน `<div class="card">`) คงไว้ในหน้าเดิม

`tests/web/ar-opd-setup-step.test.js` (fake DOM, api ปลอมแบบ `openPage` ของ `ar-opd-setup-all-mount.test.js`, source ปลอมที่ไม่ใช่ `mountSetupFiles`):

```js
test('the step runs from any source: check, stage, commit, then anyImported and onCommitted', async () => {
  // source.ready() -> one SETUP file (HN 990001.., rights UC and จ่ายตรง) shaped as packSetupFiles takes it
  // click #s-check -> ar.import.begin for OPD_UC and OPD_OFC; click #s-go -> two commits
  assert.equal(step.anyImported(), true);
  assert.equal(committed, 1);           // onCommitted ran once
  assert.deepEqual(loaded, [['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']]); // onLoaded(installed)
});
test('working() is the step alone: a busy source does not make it working, and refresh() never calls onChange', async () => {
  source.busyNow = true;
  assert.equal(step.working(), false);
  const before = changes; step.refresh(); assert.equal(changes, before);
  assert.equal(box.querySelector('#s-check').disabled, true); // a busy source still locks the button
});
test('cancelAll and reset cancel every held stage and drop the plan', async () => {
  // after a check: cancelAll -> one ar.import.cancel per ready register, #s-regs empty, anyImported() false
});
test('onLoaded(null) when ar.mappings fails', async () => { /* api throws for ar.mappings */ });
```

- [ ] **Step 2: รัน test ให้เห็นว่าล้ม** — Run: `node --test tests/web/ar-opd-setup-step.test.js tests/web/ar-opd-setup-all.test.js` Expected: FAIL (module not found / strings missing)
- [ ] **Step 3: ย้ายโค้ด `mount` ส่วนตรวจ/นำเข้าไป `mountOpdSetupStep`** หน้าเดิมเหลือ: markup (`#s-load`, `#ar-unmapped`, การ์ดที่มี `#s-box`, `#s-msg`, `<div id="s-step"></div>`, การ์ด `#s-hist`), `mountSetupFiles(... beforeChange: (kind) => step.reset(kind) ...)`, `loadHistory()` ที่ใช้ `installed` จาก `onLoaded` (`null` → `HISTORY_FAILED` ถ้ายังไม่เคยเริ่มโหลด ตามเดิม) และ `allHistoryHtml`
- [ ] **Step 4: รัน test ให้ผ่าน** — `node --test tests/web/ar-opd-setup-step.test.js tests/web/ar-opd-setup-all.test.js tests/web/ar-opd-setup-all-mount.test.js` Expected: PASS โดย **`ar-opd-setup-all-mount.test.js` ไม่ถูกแก้แม้แต่บรรทัดเดียว** แล้ว `npm test` ทั้งชุดผ่าน
- [ ] **Step 5: Commit** — `refactor(ar): the all-registers setup check and import as a shared step`

---

### Task 3: จำแนกไฟล์ด้วยแม่แบบที่บันทึกไว้ (pure)

**Files:**
- Create: `web/js/import/hub-files.js`
- Test: `tests/web/import-hub-files.test.js`

**Interfaces:**
- Consumes: `fileCandidates`, `TYPE_TEXT` (`ar/opd-forms.js`), `autoCandidate`, `applySetupTemplate`, `applyCrTemplate`, `applyOpdRepTemplate` (`ar/opd-map.js`), `OPD_REGS`, `AR_REGS` (`ar/registers.js`), `fmtDateTimeBE` (`format.js`)
- Produces:
  - `DESTINATIONS`: `[{ id: 'ar-opd-setup', cap: 'ar.import', types: ['SETUP', 'CR'], label: () => 'ตั้งหนี้ OPD ทุกกลุ่ม' }, { id: 'ar-opd-rep', cap: 'ar.import', types: ['REP'], label: (o) => \`REP ทะเบียน ${AR_REGS[o.reg].short}\` }]` และ `destinationsOf(option)` → ทุกปลายทางที่ `types` มีชนิดของ option (ข้อตกลงปลายทาง spec 6.6: ไฟล์หนึ่งส่งได้หลายปลายทาง phase 2 เพิ่มรายการ PP ที่นี่ ปลายทางที่ผู้ใช้ไม่มี `cap` แสดง "ข้าม (ไม่มีสิทธิ์)")
  - `loadHubTemplates(api)` → `Promise<{ setup: Template[], rep: { [reg]: Template[] }, failed: string[] }>` ถาม `ar.templates.list` ทุก `OPD_REGS` พร้อมกัน `setup` = แม่แบบ SETUP/CR ของ `OPD_UC`, `rep[reg]` = แม่แบบ REP ของทะเบียนนั้น ทะเบียนที่ล้มอยู่ใน `failed` (ลำดับ `OPD_REGS`)
  - `classifyWorkbook(model, templates, { name, size, lastModified })` → `HubFile`:
    ```
    HubFile = { name, size, lastModified, options: Option[], pick: number | null, choiceKey: string }
    Option  = { id, type: 'SETUP' | 'CR', reg: 'OPD_UC', name, spec, sheet, headerRow, read: { rows, skipped, errors } }
            | { id, type: 'REP', reg, name, payer, spec, needsRef: boolean, sheets: [{ sheet, headerRow, read: { rows, rowNos, skipped, errors } }] }
    ```
    - SETUP/CR: หนึ่ง option ต่อ candidate ของ `fileCandidates(model, templates.setup, ['SETUP', 'CR'])` อ่านไว้เลยด้วย `applySetupTemplate` / `applyCrTemplate`
    - REP: หนึ่ง option ต่อ (ทะเบียน, แม่แบบ) รวมทุกชีตที่แม่แบบนั้นเข้าได้ เรียงชีตตามลำดับใน workbook อ่านไว้เลยด้วย `applyOpdRepTemplate(rows, headerRow, spec, { fileName: name, fixedRef })` แม่แบบ `ref.fixed` อ่านด้วยงวดชั่วคราว แล้วตั้ง `needsRef: true` (งวดจริงใส่ตอนรวมแถว Task 4)
    - `id` = `` `${type}|${reg}|${name}|${sheet ?? ''}` `` (REP ไม่มี sheet)
    - `pick`: ไม่มี REP option → `autoCandidate(setupOptions)` (index ของตัวนั้น หรือ `null`) มี REP option ตัวเดียวและไม่มี SETUP/CR → `0` นอกนั้น `null` (ผู้ใช้เลือก)
    - `choiceKey`: ทุก option เป็น REP และมีมากกว่าหนึ่ง → id ของทุก option เรียงแล้วต่อกันด้วย `'\u0001'` นอกนั้น `''`
    - ชีตที่ไม่เข้ากับแม่แบบใดถูกข้ามเงียบ ๆ `options.length === 0` คือ "ไม่รู้จัก"
  - `newFiles(existing: {name, size}[], picked: File[])` → `{ add: File[], dup: string[] }` ไฟล์ชื่อและขนาดเท่ากับไฟล์ที่มีแล้ว หรือกับไฟล์ก่อนหน้าในชุดเดียวกัน ไปอยู่ `dup`
  - `priorImportText(option, history, fileName)` → `''` หรือ `` `เคยนำเข้า${label}แล้วเมื่อ ${fmtDateTimeBE(started_at)}` `` ของ import ล่าสุดที่ `state === 'done'` และ `file_names.split(', ')` มี `fileName`: SETUP/CR เทียบ `kind === 'SETUP'` ทุกทะเบียน (label `ตั้งหนี้ OPD`) REP เทียบ `kind === 'REP'` และ `reg === option.reg` (label `` `REP ทะเบียน ${short}` ``)

- [ ] **Step 1: เขียน test ที่ล้ม** (แม่แบบและไฟล์สังเคราะห์ทั้งหมด HN `99…`)

```js
const HOSXP55 = ['วันที่รับบริการ', 'เวลา', 'Visit No.', 'HN', 'ชื่อ-สกุล', 'สิทธิหลัก', 'รวมค่ารักษา', 'ชำระเงินแล้ว', /* ... to 55 headers */];
const HOSXP73 = [...HOSXP55, /* 18 more headers */];
const SETUP_T = { name: 'ตั้งหนี้ HOSxP', payer: '', spec: { type: 'SETUP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, right: 'สิทธิหลัก', amount: { col: 'รวมค่ารักษา' } } };
const STM_T = { name: 'STM UC OP', payer: 'สปสช.', spec: { type: 'REP', key: { hn: 'HN', date: 'วันเข้ารักษา', time: 'วันเข้ารักษา' }, ref: { col: 'REP' }, comp: ['ยอดชดเชยทั้งสิ้น'] } };
// STM workbook: 'รายงานสรุป' (no header) + 'ข้อมูลปกติ', 'ข้อมูลอุทธรณ์', 'ผู้พิการ D1' with the header on row 12

test('a HOSxP file of 55 or 73 columns is a setup file of the OPD_UC template, picked by itself', () => { /* pick 0, type SETUP, read.rows.length 2 */ });
test('an STM file is one REP option over its three detail sheets, in workbook order; the summary sheet is skipped', () => {
  assert.deepEqual(f.options[0].sheets.map((s) => s.sheet), ['ข้อมูลปกติ', 'ข้อมูลอุทธรณ์', 'ผู้พิการ D1']);
  assert.equal(f.pick, 0); assert.equal(f.choiceKey, '');
});
test('a sheet that fits REP templates of two registers is never picked by itself', () => {
  // the same STM_T in rep.OPD_UC and rep.OPD_OFC
  assert.equal(f.pick, null); assert.equal(f.options.length, 2); assert.notEqual(f.choiceKey, '');
});
test('a file no template fits is unknown', () => assert.deepEqual(classifyWorkbook(model, tpl, meta).options, []));
test('destinationsOf: SETUP and CR go to the OPD setup, REP to its register', () => {
  assert.deepEqual(destinationsOf({ type: 'CR', reg: 'OPD_UC' }).map((d) => d.id), ['ar-opd-setup']);
  assert.equal(destinationsOf({ type: 'REP', reg: 'OPD_OFC' })[0].label({ type: 'REP', reg: 'OPD_OFC' }), 'REP ทะเบียน OPD จ่ายตรง');
});
test('a key-only setup template is offered, never picked by itself (autoCandidate)', () => { /* pick null */ });
test('a file that fits a setup and a REP template waits for a pick', () => { /* pick null, choiceKey '' */ });
test('a fixed-period REP template is read now and marked needsRef', () => { /* needsRef true, no "ไม่มีงวด" errors */ });
test('loadHubTemplates asks every OPD register at once and lists the ones that failed', async () => { /* failed: ['OPD_LGO'] */ });
test('newFiles drops a file whose name and size are already listed or earlier in the same pick', () => {
  assert.deepEqual(newFiles([{ name: 'a.xls', size: 10 }], [{ name: 'a.xls', size: 10 }, { name: 'a.xls', size: 11 }, { name: 'b.xls', size: 1 }, { name: 'b.xls', size: 1 }]),
    { add: [{ name: 'a.xls', size: 11 }, { name: 'b.xls', size: 1 }], dup: ['a.xls', 'b.xls'] });
});
test('priorImportText warns of the newest done import of this destination only', () => {
  // SETUP option + history [{kind:'SETUP', reg:'OPD_OFC', state:'done', file_names:'x.xls, y.xls', started_at}] -> starts with 'เคยนำเข้าตั้งหนี้ OPDแล้วเมื่อ '
  // REP option of OPD_UC + a done REP import of OPD_OFC with the same name -> ''
  // cancelled import -> ''
});
```

- [ ] **Step 2: รัน test ให้เห็นว่าล้ม** — Run: `node --test tests/web/import-hub-files.test.js` Expected: FAIL (module not found)
- [ ] **Step 3: ทำ `web/js/import/hub-files.js` ตาม Interfaces**
- [ ] **Step 4: รัน test ให้ผ่าน แล้ว `npm test`** Expected: PASS
- [ ] **Step 5: Commit** — `feat(import): recognise HOSxP and STM files by the saved templates`

---

### Task 4: รวมแถว REP ทุกไฟล์ทุกชีตเป็นกลุ่มต่อทะเบียนต่อผู้จ่าย (pure)

**Files:**
- Create: `web/js/import/hub-rep.js`
- Test: `tests/web/import-hub-rep.test.js`

**Interfaces:**
- Consumes: REP `Option` ของ Task 3, `TEMPLATE_NAME_MAX`, `visitLabelBE` (`ar/opd-forms.js`), `normText` (`ar/util.js`)
- Produces:
  - `combineRepFiles(files: { name, option, ref? }[])` → `{ groups: Group[], missingRef: string[] }` (`files` ตามลำดับไฟล์ที่วาง ไฟล์ซ้ำถูกกรองแล้วที่ Task 3/6; `ref` คืองวดที่พิมพ์ของแม่แบบ `needsRef`)
    ```
    Group = { id: `${reg}|${payer}`, reg, payer, template, fileNames: string[], rows: Row[], refs: { file, sheet, row }[], dupInRound: { n, refs } }
    ```
    - แถวในชีตเดียวกันส่งทุกแถว (backend บวกยอดเองด้วย `arRepMerge_`)
    - รหัสซ้ำ = `(r.key ?? \`${r.hn}|${r.date}\`) + '\u0001' + r.ref` ภายในทะเบียนเดียวกัน (ทุกผู้จ่าย) ชีตแรกตามลำดับไฟล์แล้วลำดับชีตที่มีรหัสนั้นได้ไป แถวรหัสเดียวกันในชีตถัดไปไม่ส่ง นับใน `dupInRound` ของกลุ่มที่แถวนั้นจะไปพร้อม ref ของแถว
    - `refs[i]` คือไฟล์ ชีต และเลขแถวในชีต (`rowNos`) ของ `rows[i]`
    - `template`: ชื่อแม่แบบที่ต่างกันในกลุ่ม ตามลำดับที่พบ ต่อด้วย `', '` ตัดที่ `TEMPLATE_NAME_MAX` (60)
    - แม่แบบ `needsRef`: ทุกแถวได้ `ref = normText(file.ref)` ถ้ายังไม่ได้พิมพ์ ชื่อแม่แบบอยู่ใน `missingRef` (ไม่ซ้ำ) และแถวของแม่แบบนั้นไม่เข้ากลุ่ม
    - กลุ่มเรียงตาม `OPD_REGS` แล้วตามลำดับที่พบผู้จ่าย
  - `refsAt(positions: number[], refs)` → ref ของตำแหน่ง 1-based ที่ backend บอก (ตำแหน่งนอกช่วงถูกทิ้ง) แบบเดียวกับ `sheetRowsOf`
  - `refsText(refs, max = 100)` → `'STM_1.xls ชีต ข้อมูลปกติ แถวที่ 14, 20 · STM_2.xls ชีต ผู้พิการ D1 แถวที่ 3'` (รวม ref ต่อกันของไฟล์+ชีตเดียวกัน) เกิน `max` ต่อท้าย `` ` (แสดง ${max} แถวแรก)` ``
  - `HUB_NOT_FOUND_HEADER = ['ไฟล์', 'ชีต', 'แถวที่', 'ครั้งบริการ', 'งวด', 'ยอดชดเชย']`, `hubNotFoundRows(sent: { rows, refs }, notFound)` → `[file, sheet, row, visitLabelBE(nf.an), r.ref, r.comp]` ต่อ `nf.i` (0-based)

- [ ] **Step 1: เขียน test ที่ล้ม**

```js
// rows of a REP option sheet: { key: '990001|2026-10-05|0830', ref: 'REP1', comp: 100, cr: null }, rowNos [13, 14, ...]
test('rows of one sheet are all sent, with their file, sheet and row', () => {
  const { groups } = combineRepFiles([{ name: 'S1.xls', option: opt([['ข้อมูลปกติ', [r1, r1again]]]) }]);
  assert.equal(groups[0].rows.length, 2);
  assert.deepEqual(groups[0].refs, [{ file: 'S1.xls', sheet: 'ข้อมูลปกติ', row: 13 }, { file: 'S1.xls', sheet: 'ข้อมูลปกติ', row: 14 }]);
});
test('the same visit and period in a later sheet or file is not sent and counts as a repeat of this round', () => {
  // S1 ปกติ has r1; S1 อุทธรณ์ has r1 (same key, same ref); S2 ปกติ has r1
  assert.equal(g.rows.length, 1);
  assert.deepEqual(g.dupInRound, { n: 2, refs: [{ file: 'S1.xls', sheet: 'ข้อมูลอุทธรณ์', row: 13 }, { file: 'S2.xls', sheet: 'ข้อมูลปกติ', row: 13 }] });
});
test('the same visit with another period is not a repeat', () => { /* ref REP2 -> 2 rows sent, dupInRound.n 0 */ });
test('rows without a time repeat on HN + date + period', () => { /* { hn, date } rows */ });
test('one group per register and payer, in OPD_REGS order; template names joined within 60 characters', () => {
  assert.deepEqual(groups.map((g) => g.id), ['OPD_UC|สปสช.', 'OPD_UC|อื่น', 'OPD_OFC|กรมบัญชีกลาง']);
  assert.ok(groups[0].template.length <= 60);
});
test('a fixed-period template takes the typed period, or is held back and named in missingRef', () => {
  assert.deepEqual(combineRepFiles([{ name: 'a.xls', option: fixedOpt, ref: ' 2569-10 ' }]).groups[0].rows.map((r) => r.ref), ['2569-10']);
  const out = combineRepFiles([{ name: 'a.xls', option: fixedOpt }]);
  assert.deepEqual(out.missingRef, ['รายเดือน']); assert.deepEqual(out.groups, []);
});
test('refsAt, refsText and hubNotFoundRows name file, sheet and row, never the HN', () => {
  assert.equal(refsText([{ file: 'S1.xls', sheet: 'ข้อมูลปกติ', row: 14 }, { file: 'S1.xls', sheet: 'ข้อมูลปกติ', row: 20 }, { file: 'S2.xls', sheet: 'ผู้พิการ D1', row: 3 }]),
    'S1.xls ชีต ข้อมูลปกติ แถวที่ 14, 20 · S2.xls ชีต ผู้พิการ D1 แถวที่ 3');
  const out = hubNotFoundRows({ rows: [r1], refs: [{ file: 'S1.xls', sheet: 'ข้อมูลปกติ', row: 13 }] }, [{ i: 0, an: '99xxx01 2026-10-05 08:30' }]);
  assert.deepEqual(out[0].slice(0, 3), ['S1.xls', 'ข้อมูลปกติ', 13]);
  assert.ok(!JSON.stringify(out).includes('990001'));
});
```

- [ ] **Step 2: รัน test ให้เห็นว่าล้ม** — Run: `node --test tests/web/import-hub-rep.test.js` Expected: FAIL
- [ ] **Step 3: ทำ `web/js/import/hub-rep.js`**
- [ ] **Step 4: รัน test ให้ผ่าน แล้ว `npm test`** Expected: PASS
- [ ] **Step 5: Commit** — `feat(import): one REP import per register and payer from every sheet of every file`

---

### Task 5: วนตรวจ/นำเข้า REP ต่อทะเบียนต่อผู้จ่าย

**Files:**
- Create: `web/js/import/hub-rep-run.js`
- Test: `tests/web/import-hub-rep-run.test.js`

**Interfaces:**
- Consumes: `Group` ของ Task 4, `runArImport`, `commitArImport`, `withRowCapHint` (`ar/import-run.js`), `ApiError` (`api.js`)
- Produces:
  - `RepEntry = { ...Group, state, importId, preview, result, error, sent }` state: `pending | waiting | ready | failed | done | commit-failed`
  - `planRepEntries(groups)` → กลุ่มแรกของแต่ละทะเบียน `pending` กลุ่มถัดไปของทะเบียนเดียวกัน `waiting`
  - `stageRepEntries(api, entries, { ids = null, onProgress = () => {} } = {})` stage เฉพาะ `pending` (กรองด้วย `ids`) ทีละรายการ: `runArImport(api, { reg, kind: 'REP', fileNames, rows, meta: { payer, template } }, { onProgress: (p) => onProgress({ id, n, of, sent: p.sent, total: p.total }) })` สำเร็จ → `ready` พร้อม `importId`, `preview`, `sent = { rows, refs }` ล้ม → `failed`, `error = withRowCapHint(msgOf(err, 'ตรวจไฟล์ไม่สำเร็จ'), rows.length)` (`msgOf` เฉพาะ `ApiError` แบบ `opd-all-run.js`), `importId = err?.importId ?? null`
  - `commitRepEntries(api, entries, { onProgress = () => {} } = {})` commit ทุก `ready` ตามลำดับ (`commitArImport(api, { reg, importId })`) สำเร็จ → `done` + `result` แล้วรายการ `waiting` ตัวแรกของทะเบียนนั้นเป็น `pending` ล้ม → `commit-failed` คืนรายการที่เพิ่งเป็น `pending`
  - `cancelRepEntries(api, entries, ids = null)` เรียก `ar.import.cancel` ของรายการที่ถือ stage (`ready` หรือ `failed`/`commit-failed` ที่มี `importId`) ไม่สนใจ error ล้าง `importId`/`preview`/`sent` และกลับเป็น `pending`
  - `retryRepIds(entries)` → id ของ `failed` / `commit-failed`
  - `REP_STATE_TEXT = { pending: 'รอตรวจ', waiting: 'รอนำเข้าผู้จ่ายก่อนหน้า', ready: 'พร้อมนำเข้า', done: 'นำเข้าแล้ว' }`

- [ ] **Step 1: เขียน test ที่ล้ม** (api ปลอมบันทึกทุกการเรียก)

```js
test('one REP import per group, with every file name and the payer and template', async () => {
  // begin params: { reg: 'OPD_UC', kind: 'REP', fileNames: ['S1.xls', 'S2.xls'], rowCount: n, meta: { payer: 'สปสช.', template: 'STM UC OP' } }
});
test('a second payer of the same register waits until the first is committed', async () => {
  const e = planRepEntries([gUcA, gUcB, gOfc]);
  assert.deepEqual(e.map((x) => x.state), ['pending', 'waiting', 'pending']);
  await stageRepEntries(api, e);
  assert.deepEqual(begun(), ['OPD_UC', 'OPD_OFC']);            // never OPD_UC twice before a commit
  const next = await commitRepEntries(api, e);
  assert.deepEqual(next.map((x) => x.id), ['OPD_UC|อื่น']);
});
test('a register over the row cap fails alone; the others stage', async () => {
  // begin of OPD_UC throws ApiError('INVALID_INPUT', 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง 30000') with 30001 rows
  assert.ok(e[0].error.endsWith(SPLIT_MONTH_HINT)); assert.equal(e[1].state, 'ready');
});
test('a commit that fails leaves the others done; retry re-stages only the failed ones', async () => {
  assert.deepEqual(retryRepIds(e), ['OPD_OFC|กรมบัญชีกลาง']);
});
test('an error that is not an ApiError shows the fixed line, never its text', async () => { /* throw new Error('990001 ...') -> error 'ตรวจไฟล์ไม่สำเร็จ' */ });
test('cancelRepEntries cancels held stages only and leaves done entries alone', async () => {});
```

- [ ] **Step 2: รัน test ให้เห็นว่าล้ม** — Run: `node --test tests/web/import-hub-rep-run.test.js` Expected: FAIL
- [ ] **Step 3: ทำ `web/js/import/hub-rep-run.js`**
- [ ] **Step 4: รัน test ให้ผ่าน แล้ว `npm test`** Expected: PASS
- [ ] **Step 5: Commit** — `feat(import): stage, commit, cancel and retry REP imports per register and payer`

---

### Task 6: รายการไฟล์ของศูนย์นำเข้า (DOM)

**Files:**
- Create: `web/js/import/hub-filelist.js`
- Test: `tests/web/import-hub-filelist.test.js`

**Interfaces:**
- Consumes: Task 3 ทั้งหมด, `readWorkbookModel(file, { maxBytes })` (Task 1), `rowErrorsHtml`, `TYPE_TEXT` (`ar/opd-forms.js`)
- Produces: `mountHubFiles(box, { api, msgEl, maxBytes, onChange = () => {}, beforeChange = async () => {} })` →
  ```
  { setupSource: { ready(), idle(), busy(), lock(on), clear() },   // ส่งให้ mountOpdSetupStep
    repFiles(): { name, option, ref }[],                           // ไฟล์ที่เลือก option REP แล้ว ตามลำดับที่วาง
    hasSetup(): boolean, hasRep(): boolean, busy(): boolean, lock(on): void, clear(): void, setHistory(list): void }
  ```
  - `setupSource.ready()` → ไฟล์ที่ option ที่เลือกเป็น SETUP/CR ในรูป `{ name, lastModified, use: { type, name, spec, sheet, headerRow }, read }` (รูปที่ `packSetupFiles` รับ) `idle()` → จำนวนไฟล์ที่มี option SETUP/CR แต่ยังไม่ได้เลือก `setupSource.busy()` = กำลังอ่านไฟล์ (หน้าเป็นผู้รวมกับ busy ของขั้นอื่น Task 8)
  - `setupSource.clear()` (ขั้นที่ 1 เรียกเมื่อนำเข้าครบทุกทะเบียน): เอาออกเฉพาะไฟล์ที่เลือก option SETUP/CR **ไม่เรียก `beforeChange`** (ไม่ยกเลิกอะไร) ไฟล์ STM อยู่ต่อสำหรับขั้นที่ 2 แล้วเรียก `onChange()` ส่วน `clear()` ของรายการเอาออกทุกไฟล์
  - `hasSetup()` / `hasRep()`: มีไฟล์ที่เลือก option ชนิดนั้นแล้ว
- Markup และพฤติกรรม:
  - กล่องวาง `#h-drop` (ข้อความ "ลากไฟล์มาวางที่นี่ ได้หลายไฟล์พร้อมกัน" ปุ่ม "เลือกไฟล์" `<input id="h-file" type="file" accept=".xlsx,.xls" multiple class="sr-only">` บรรทัด `` `ไฟล์ละไม่เกิน ${maxBytes / (1024 * 1024)} MB ระบบอ่านไฟล์ในเบราว์เซอร์ ไม่เก็บไฟล์ไว้ที่ไหน` ``) แบบกล่องวางของ `ar-opd-rep.js` (Enter/Space เปิดตัวเลือกไฟล์)
  - แต่ละชุดที่วาง: `newFiles` กรองไฟล์ซ้ำ (บอก `` `ข้ามไฟล์ซ้ำ: ${dup.join(', ')}` `` ใน `msgEl`) โหลด `loadHubTemplates` หนึ่งครั้งต่อชุด อ่านทีละไฟล์ (`msgEl` = `` `กำลังอ่านไฟล์ ${i}/${n}: ${name}` `` และ `<progress id="h-read-bar">`) `classifyWorkbook` แล้วไม่เก็บ model
  - ตาราง `#h-list` หัว: ไฟล์ · ชนิด · แม่แบบ · ส่งเข้า · (ปุ่ม "เอาออก" `.h-remove`)
    - ชนิด: `TYPE_TEXT[type]` (REP ต่อท้าย `` ` (${sheets.length} ชีต)` ``) ไม่รู้จัก: "ไม่รู้จัก" อ่านไม่ได้/เกินเพดาน: badge "อ่านไม่ได้" ตามด้วยข้อความของ `readWorkbookModel`
    - แม่แบบ: ชื่อแม่แบบ หรือ `<select class="h-pick" data-f="i">` เมื่อ `pick === null` ("เลือกแม่แบบ" + แต่ละ option `` `${name} (${TYPE_TEXT[type]} · ${type === 'REP' ? AR_REGS[reg].short : 'ชีต ' + sheet})` ``) ไฟล์ที่ `choiceKey` เดียวกันใช้ตัวเลือกเดียวกัน: เลือกในแถวหนึ่ง แถวอื่นเปลี่ยนตาม
    - ส่งเข้า: label ของ `destinationsOf(option)` ต่อด้วย `', '` ไม่รู้จัก: `ตั้งแม่แบบที่หน้านำเข้าของงานนั้นก่อน` พร้อมลิงก์ `#/ar/OPD/setup` ("นำเข้าตั้งหนี้ OPD") และ `#/ar/OPD_UC/rep` ("นำเข้า REP OPD")
    - ใต้แถว: `rowErrorsHtml` ของสิ่งที่ option ที่เลือกอ่าน (REP รวมทุกชีต ขึ้นต้นด้วย `` `ชีต ${sheet}: ` ``) และ badge คำเตือน `priorImportText(option, history, name)` ถ้ามี
  - ช่องงวด: ทุก option `needsRef` ที่ถูกเลือก มีช่อง `<input class="h-ref" data-k="<option id>">` ใต้ตาราง label `` `งวดของแม่แบบ "${name}"` `` ค่าเดียวใช้กับทุกไฟล์ของแม่แบบนั้น
  - คำเตือน `#h-tpl-warn` เมื่อ `failed` ไม่ว่างและมีไฟล์ไม่รู้จัก: `` `โหลดแม่แบบของทะเบียน ${shorts.join(', ')} ไม่สำเร็จ ไฟล์ที่ใช้แม่แบบของทะเบียนนั้นจึงขึ้นว่าไม่รู้จัก — เลือกไฟล์อีกครั้ง` ``
  - ทุกการเปลี่ยนรายการ (เพิ่ม เอาออก เลือกแม่แบบ) `await beforeChange(kind)` ก่อน (`'files'` หรือ `'template'`) แล้วเรียก `onChange()` การพิมพ์งวดเรียก `onChange()` อย่างเดียว ระหว่าง `lock(true)` ทุกปุ่ม/ช่องในรายการถูกปิด

- [ ] **Step 1: เขียน test ที่ล้ม** (fake DOM, `xlsxFile` หลายชีต, api ปลอมตอบ `ar.templates.list`)

```js
test('HOSxP, STM and an unknown file: kind, template and destination per row', async () => {
  // rows: [ไฟล์ตั้งหนี้, 'ตั้งหนี้ HOSxP', 'ตั้งหนี้ OPD ทุกกลุ่ม'], ['REP/Statement (3 ชีต)', 'STM UC OP', 'REP ทะเบียน OPD UC'], ['ไม่รู้จัก', ..., link '#/ar/OPD/setup']
  assert.equal(files.hasSetup(), true); assert.equal(files.hasRep(), true);
  assert.equal(files.setupSource.ready()[0].use.type, 'SETUP');
});
test('the same file dropped twice is listed once and the message names it', async () => {});
test('a file over the cap is rejected with its message and nothing else is read from it', async () => {
  // size: 25 * 1024 * 1024 + 1 -> row text includes 'ไฟล์ใหญ่เกิน 25 MB'
});
test('one pick serves every file with the same templates', async () => {
  // two STM files fitting OPD_UC and OPD_OFC copies of STM_T -> pick OPD_OFC in row 1 -> repFiles() both OPD_OFC
});
test('a fixed-period template asks for the period once; repFiles carries it', async () => {});
test('removing or adding a file awaits beforeChange first', async () => { /* order of calls: beforeChange('files') then the table changes */ });
test('setupSource.clear removes only the setup files, keeps the STM files and never calls beforeChange', async () => {});
test('setHistory adds the warning of a file already imported to that destination', async () => {});
test('templates that failed to load are named only when a file is unknown', async () => {});
test('no HN, VN or name of the files appears in the drawn HTML', async () => { assert.ok(!/99000\d/.test(box.innerHTML)); });
```

- [ ] **Step 2: รัน test ให้เห็นว่าล้ม** — Run: `node --test tests/web/import-hub-filelist.test.js` Expected: FAIL
- [ ] **Step 3: ทำ `web/js/import/hub-filelist.js`**
- [ ] **Step 4: รัน test ให้ผ่าน แล้ว `npm test`** Expected: PASS
- [ ] **Step 5: Commit** — `feat(import): the hub file list - drop many files, see kind, template and destination`

---

### Task 7: ขั้นที่ 2 REP (DOM)

**Files:**
- Create: `web/js/import/hub-rep-step.js`
- Modify: `web/js/views/ar-rep.js` (`repPreviewHtml(pv, { exportId = 'r-export' } = {})`)
- Test: `tests/web/import-hub-rep-step.test.js`, `tests/web/ar-views1.test.js` (เพิ่ม assertion `exportId`)

**Interfaces:**
- Consumes: Task 4, Task 5, `repPreviewHtml`, `exportXlsx` (`ui/export.js`), `hasCap` (`session.js`), `toast`
- Produces:
  - `repEntriesHtml(entries)` → ตาราง `<h2>ตรวจก่อนนำเข้า REP</h2>` หัว: ทะเบียน · ผู้จ่าย · แถว · จับคู่ได้ · ไม่พบ · กำกวม · ซ้ำ · ซ้ำในรอบนี้ · ยอดชดเชย (จับคู่ได้) · สถานะ ค่าจาก `preview` (`matched.n`, `notFoundTotal`, `ambiguous.n`, `dup.n`, `matched.comp`) ช่องสถานะ: `REP_STATE_TEXT` หรือ `error` ของรายการที่ล้ม
  - `repResultHtml(entries)` → `<h2>สรุปผลการนำเข้า REP</h2>` ทีละรายการที่ `done`: `` `${short} ${payer}: บันทึกผล ${results} รายการ · ปรับยอดทะเบียน ${cases} รายการ · ไม่พบใน IRC ${notFound} · กำกวม (ไม่ลง) ${ambiguous} · ซ้ำ (ข้าม) ${dup}` `` และ "นำเข้าไม่ครบ" + ชื่อทะเบียนของรายการที่ยังไม่ `done`
  - `mountRepStep(box, { api, msgEl, getFiles, gate, pageBusy, onChange = () => {}, onCommitted = () => {} })` → `{ working(): boolean, reset(): Promise<void>, refresh(): void }`
    - `getFiles()` → `repFiles()` ของ Task 6, `gate()` → `''` เมื่อตรวจได้ หรือข้อความเหตุผล, `pageBusy()` → ส่วนอื่นของหน้ากำลังทำงาน (ไม่รวมชิ้นนี้)
    - markup: `#h2-gate` (ข้อความจาก `gate()`), ปุ่ม `#h2-check` "ตรวจ REP", `#h2-prog` (`<progress>` + ข้อความ `` `ทะเบียน ${short} (${n}/${of}) · ${sent} / ${total} แถว` ``), `#h2-regs` (`repEntriesHtml` + `<details>` ต่อรายการ ที่มี `repPreviewHtml(preview, { exportId: \`h2-export-${i}\` })`, `` `กำกวม ${n} แถว ไม่ลงผล: ${refsText(refsAt(amb.rows, sent.refs))}` `` และ `` `ซ้ำในรอบนี้ ${n} แถว (ไม่ส่ง): ${refsText(dupInRound.refs)}` ``), ปุ่ม `#h2-go` "นำเข้า REP" + `#h2-cancel` "ยกเลิก", `#h2-again` "ตรวจทะเบียนที่ยังไม่สำเร็จอีกครั้ง", `#h2-sum`
    - ตรวจ: `combineRepFiles(getFiles())` มี `missingRef` → `msgEl` = `` `กรุณาพิมพ์เลขงวด (${missingRef.join(', ')})` `` และไม่เรียก backend ไม่มีกลุ่ม → `NO_ROWS_MSG` นอกนั้น `planRepEntries` → `stageRepEntries`
    - นำเข้า: `commitRepEntries` แล้ว stage รายการที่เพิ่งเป็น `pending` (ผู้จ่ายถัดไป) ทันที (ยังไม่ commit จนกว่าผู้ใช้กดอีกครั้ง) แสดง `repResultHtml` ทุกรายการ `done` → toast "นำเข้าแล้ว" มีอย่างน้อยหนึ่งรายการ `done` → `onCommitted()`
    - ส่งออกแถวที่ไม่พบ (ปุ่ม `h2-export-<i>`): `audit.export` `{ module: 'ar.rep', rowCount, masked: !hasCap('view.hn') }` ก่อน แล้ว `exportXlsx(\`ar-opd-rep-not-found-${reg}.xlsx\`, HUB_NOT_FOUND_HEADER, hubNotFoundRows(sent, preview.notFound))` ไม่มี `globalThis.XLSX` → toast "ไม่พบไลบรารีส่งออก Excel"
    - `reset()`: `cancelRepEntries` แล้วล้างแผน (ผลที่นำเข้าแล้วใน `#h2-sum` คงไว้) ไม่ reject
    - `working()` เฉพาะงานของชิ้นนี้ ปุ่มทั้งหมดปิดเมื่อ `working() || pageBusy()` ปุ่มตรวจปิดเมื่อ `gate()` ไม่ว่างด้วย `refresh()` ห้ามเรียก `onChange`

- [ ] **Step 1: เขียน test ที่ล้ม**

```js
test('repPreviewHtml takes the export button id', () => {
  assert.ok(repPreviewHtml({ ...pv, notFoundTotal: 1, notFound: [{ i: 0 }] }, { exportId: 'h2-export-0' }).includes('id="h2-export-0"'));
  assert.ok(repPreviewHtml({ ...pv, notFoundTotal: 1, notFound: [{ i: 0 }] }).includes('id="r-export"'));
});
test('the check is off with the gate text until the gate opens', async () => {});
test('rows from two files and three sheets go in one import; the table shows each register', async () => {});
test('the ambiguous and repeated rows are named by file, sheet and row', async () => {
  // preview.ambiguous = { n: 1, rows: [2] } -> text includes 'S1.xls ชีต ข้อมูลอุทธรณ์ แถวที่ 13'
});
test('a missing period stops the check before any backend call', async () => {});
test('export of not-found rows writes the audit first, then the file with file, sheet and row', async () => {});
test('commit imports every ready register, stages the next payer, and calls onCommitted', async () => {});
test('a register that fails can be retried alone; done registers are not touched', async () => {});
test('reset cancels the held stages and keeps the result of what was imported', async () => {});
```

- [ ] **Step 2: รัน test ให้เห็นว่าล้ม** — Run: `node --test tests/web/import-hub-rep-step.test.js tests/web/ar-views1.test.js` Expected: FAIL
- [ ] **Step 3: ทำ `exportId` ใน `repPreviewHtml` และ `web/js/import/hub-rep-step.js`**
- [ ] **Step 4: รัน test ให้ผ่าน แล้ว `npm test`** Expected: PASS
- [ ] **Step 5: Commit** — `feat(import): step 2 - check and import REP of every register in one go`

---

### Task 8: หน้า `#/import` เมนู และคู่มือ

**Files:**
- Create: `web/js/views/import-hub.js`
- Modify: `web/js/app.js` (route), `web/js/nav.js` (เมนู), `web/js/help/topics/ar-opd.js` (การ์ด), `web/js/help/menu.js` (ชื่อการ์ดของ `ar-opd`)
- Test: `tests/web/import-hub-mount.test.js` (ใหม่), `tests/web/nav.test.js`, `tests/web/help-nav.test.js`

**Interfaces:**
- Consumes: `mountHubFiles` (Task 6), `mountOpdSetupStep` (Task 2), `mountRepStep` (Task 7), `HUB_MAX_FILE_BYTES` (ประกาศในไฟล์นี้: `export const HUB_MAX_FILE_BYTES = 25 * 1024 * 1024`), `importHistoryCells` (`ar/view-util.js`)
- Produces: `mount(root)`, `hubHistoryHtml(list)`, `STEP2_GATE = 'ตรวจ REP ได้หลังนำเข้าขั้นที่ 1 แล้ว หรือกด "ข้ามขั้นที่ 1"'`
- หน้า:
  - ไม่ล็อกอิน → `loginBox('#/import')` ไม่มี `ar.import` → `note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้')` (spec 6.7)
  - `pageHead({ eyebrow: 'นำเข้าข้อมูล', title: 'ศูนย์นำเข้าไฟล์', desc: 'วางไฟล์ HOSxP และ STM ครั้งเดียว ระบบส่งเข้าทุกงานที่ใช้' })`
  - การ์ดไฟล์ (`#h-files`, `#h-msg`), การ์ดขั้นที่ 1 (`<h2>ขั้นที่ 1 ตั้งหนี้ OPD</h2>`, `#s-load`, `#ar-unmapped`, `#s-msg`, `#s-step`, ปุ่ม `#h-skip` "ข้ามขั้นที่ 1") แสดงเมื่อ `hasSetup() || setup.anyImported()` (สรุปผลขั้นที่ 1 ยังเห็นหลังไฟล์ตั้งหนี้ถูกเอาออกเมื่อนำเข้าครบ), การ์ดขั้นที่ 2 (`<h2>ขั้นที่ 2 REP / Statement</h2>`, `#h2-msg`, `#h2-step`) แสดงเมื่อ `hasRep()`, การ์ดประวัติ `#h-hist`
  - busy ทั้งหน้า: `setupSource.busy` ที่ส่งให้ขั้นที่ 1 = `files.busy() || rep.working()`; `pageBusy` ของขั้นที่ 2 = `files.busy() || setup.working()`; `setupSource.lock(on)` ล็อกรายการไฟล์ และขั้นที่ 2 ล็อกรายการไฟล์ผ่าน `files.lock` เมื่อทำงาน `onChange` ของชิ้นใด → หน้าเรียก `refresh()` ของชิ้นอื่นและของหน้า (ปุ่มข้าม การแสดงการ์ด)
  - `gate()` = `''` เมื่อ `!files.hasSetup() || setup.anyImported() || skipped` นอกนั้น `STEP2_GATE`
  - "ข้ามขั้นที่ 1": `await setup.cancelAll(); skipped = true` ปุ่มซ่อนเมื่อไม่มีไฟล์ตั้งหนี้ ข้ามแล้ว หรือ `anyImported()`
  - `beforeChange(kind)` ของรายการไฟล์: `await setup.reset(kind); await rep.reset(); skipped = false`
  - ออกจากหน้าระหว่างทาง: เหมือนหน้าเดิม คือไม่มีตัวจัดการพิเศษ (stage ที่ค้างถูกยกเลิกโดย `ar.import.begin` ครั้งถัดไปของทะเบียนนั้น)
  - ประวัติ: หลัง `onLoaded(installed)` และหลัง `onCommitted` ของทั้งสองขั้น ถาม `ar.imports.list` ทีละทะเบียนที่ติดตั้ง เก็บ `kind` `SETUP` และ `REP` → `hubHistoryHtml(list)` (หัว "ประวัติการนำเข้า (ทุกงาน)" คอลัมน์ เมื่อ · ทะเบียน · ชนิด (`ตั้งหนี้` / `REP`) · ผู้นำเข้า · ไฟล์ · แถว · ผล ใหม่สุดก่อน 30 รายการ ใช้ `importHistoryCells`) แล้ว `files.setHistory(list)` ทุกทะเบียนตอบไม่ได้ หรือ `installed === null` → "โหลดประวัติการนำเข้าไม่สำเร็จ"
- route: `{ pattern: 'import', view: () => import('./views/import-hub.js') }`
- เมนู (ตัดสินเอง spec 9): แถวแรกใต้ "ลูกหนี้ OPD": `{ label: 'ศูนย์นำเข้าไฟล์', short: 'ศูนย์นำเข้าไฟล์', sub: AR_SUB_OPD, href: '#/import', cap: 'ar.import', icon: 'upload' }` ก่อน "นำเข้าตั้งหนี้ OPD" เมื่อ PP เข้ามา ย้ายบรรทัดเดียวนี้ไปกลุ่มกลาง ไม่เพิ่มการ์ดหน้าแรกรอบนี้ (หาเจอจากเมนูและช่องค้นหา)
- การ์ดคู่มือ (`ar-opd.js` การ์ดแรก, `menu.js` เพิ่ม `'ศูนย์นำเข้าไฟล์'` หน้า `'ทะเบียนลูกหนี้'`):
  ```js
  {
    title: 'ศูนย์นำเข้าไฟล์',
    href: '#/import',
    what: 'วางไฟล์ HOSxP "ข้อมูลรับบริการผู้ป่วยนอก" (และไฟล์แถว CR) กับไฟล์ STM ของ สปสช. หลายไฟล์พร้อมกันในหน้าเดียว ระบบรู้ชนิดไฟล์จากแม่แบบที่บันทึกไว้ แล้วนำเข้าเป็นสองขั้น: ตั้งหนี้ OPD ทุกกลุ่ม แล้วจึง REP ทุกชีตรายละเอียดของทุกไฟล์',
    steps: [
      'ครั้งแรก ตั้งแม่แบบที่หน้าเดิมก่อน: ไฟล์ตั้งหนี้ที่หน้า "นำเข้าข้อมูลตั้งหนี้" และไฟล์ STM ที่หน้า "นำเข้า REP" ของทะเบียนนั้น',
      'ลากไฟล์มาวาง หรือกด "เลือกไฟล์" ได้หลายไฟล์พร้อมกัน ไฟล์ละไม่เกิน 25 MB',
      'ตรวจตาราง "ไฟล์ที่เลือก" ว่าแต่ละไฟล์ส่งเข้าที่ถูกต้อง ถ้าไฟล์ตรงกับหลายแม่แบบ ให้เลือกในช่อง "เลือกแม่แบบ" ถ้าขึ้น "ไม่รู้จัก" ให้ตั้งแม่แบบที่หน้านำเข้าของงานนั้นก่อน',
      'ขั้นที่ 1: กด "ตรวจสอบไฟล์" อ่านตาราง "ตรวจก่อนนำเข้า" แล้วกดนำเข้า (เหมือนหน้า "นำเข้าข้อมูลตั้งหนี้")',
      'ขั้นที่ 2: หลังขั้นที่ 1 นำเข้าแล้ว กด "ตรวจ REP" อ่านผลแต่ละทะเบียน แล้วกด "นำเข้า REP"',
      'อ่าน "สรุปผลการนำเข้า" ของแต่ละขั้น ถ้าทะเบียนใดไม่สำเร็จ กด "ตรวจทะเบียนที่ยังไม่สำเร็จอีกครั้ง"',
    ],
    notes: [
      'ตั้งหนี้ก่อน REP เสมอ เพราะ REP จับคู่ได้เฉพาะครั้งบริการที่อยู่ในทะเบียนแล้ว ถ้าต้องการนำเข้า REP โดยไม่มีไฟล์ตั้งหนี้ใหม่ กด "ข้ามขั้นที่ 1"',
      'หนึ่งรอบควรเป็นข้อมูลราวหนึ่งเดือน ทะเบียนที่เกิน 30,000 แถวจะนำเข้าไม่ได้ ให้แบ่งไฟล์เป็นรายเดือน',
      'แม่แบบตั้งหนี้แนะนำให้ระบุครั้งบริการด้วย HN + วันที่รับบริการ + เวลา (คอลัมน์ "เวลา") แม่แบบ REP ของ STM ใช้ HN + "วันเข้ารักษา" ทั้งช่องวันที่และช่องเวลา',
      'ทะเบียนหนึ่งใช้วิธีระบุครั้งบริการวิธีเดียวตลอด อย่าเปลี่ยนหลังมีข้อมูลแล้ว ถ้าเปลี่ยน ครั้งบริการที่เวลาในคอลัมน์ "เวลา" ไม่ตรงกับเวลาใน VN จะได้รหัสใหม่และซ้ำเมื่อนำเข้าช่วงที่ทับกัน',
      'ไฟล์ที่เคยนำเข้าแล้วมีคำเตือนในตาราง แต่ยังนำเข้าซ้ำได้ ระบบไม่บวกเงินซ้ำ: ครั้งบริการและงวดที่มีผลแล้วนับเป็น "ซ้ำ"',
      'ไฟล์ชื่อเดียวกันและขนาดเท่ากันที่วางซ้ำจะถูกข้าม และครั้งบริการกับงวดเดียวกันที่อยู่หลายชีตหรือหลายไฟล์ ระบบใช้แถวแรกตามลำดับไฟล์และชีต แถวอื่นนับเป็น "ซ้ำในรอบนี้"',
    ],
  },
  ```

- [ ] **Step 1: แก้ test เมนู/คู่มือ และเขียน test หน้า (ล้ม)**
  - `tests/web/nav.test.js` test "navFor: AR, CHART and INST each have a group of their own…": แถว OPD เป็น `['ศูนย์นำเข้าไฟล์', 'ทะเบียนลูกหนี้', 'นำเข้าข้อมูลตั้งหนี้', 'นำเข้า REP', 'รับเงิน', 'รายงานลูกหนี้']` และ `ar.every((i) => i.href.startsWith('#/ar') || i.href === '#/import')` test "cmdk search finds AR pages…": ยอม `'#/import'` เพิ่ม
  - `tests/web/help-nav.test.js`: assertion `ar.every(...)` ยอม `'#/import'` เพิ่ม `assert.equal(capOf('#/import'), 'ar.import')`
  - `tests/web/import-hub-mount.test.js` (fake DOM + backend ปลอมแบบ `openPage` ของ `ar-opd-setup-all-mount.test.js` ที่ตอบ `ar.templates.list`, `ar.mappings`, `ar.meta`, `ar.imports.list`, `ar.import.*`, `audit.export`):

```js
test('without ar.import the page says so and calls nothing', async () => {});
test('step 2 waits for step 1: gate text, then open after a commit', async () => {
  // drop HOSxP + STM -> #h2-check disabled, #h2-gate = STEP2_GATE; #s-check, #s-go -> #h2-check enabled,
  // the setup file is gone from #h-list, the STM file stays, and step 1's result is still shown
});
test('skip step 1 cancels its stages and opens step 2', async () => { /* ar.import.cancel per staged register */ });
test('with STM files only, step 2 is open at once and step 1 is hidden', async () => {});
test('a changed file list cancels what both steps staged', async () => {});
test('one operation at a time: while step 1 stages, step 2 and the file list are locked, and back after', async () => {
  // hold ar.import.chunk on a promise; #h2-check.disabled, .h-remove disabled; release -> enabled
});
test('history lists SETUP and REP of every installed register, newest first, and warns on a file imported before', async () => {});
test('the page is routed at #/import', () => { /* matchRoute on app.js routes -> './views/import-hub.js' */ });
test('no HN, VN, name or 13-digit number in the page', async () => {});
```

- [ ] **Step 2: รัน test ให้เห็นว่าล้ม** — Run: `node --test tests/web/import-hub-mount.test.js tests/web/nav.test.js tests/web/help-nav.test.js tests/web/help-content.test.js` Expected: FAIL
- [ ] **Step 3: ทำหน้า route เมนู และการ์ด**
- [ ] **Step 4: รัน test ให้ผ่าน แล้ว `npm test`** Expected: PASS ทั้งชุด (รวม `help-content.test.js` "every page in the menu has a card in the manual")
- [ ] **Step 5: ลองบน dev server ด้วยข้อมูลสังเคราะห์** — `npm run dev` เปิด `http://127.0.0.1:5173/#/import` ล็อกอิน `admin` / `123456` (`node scripts/fetch-sheetjs.mjs` แล้ว `node scripts/make-dev-opd-setup.mjs` ถ้ายังไม่มีไฟล์สังเคราะห์) ตั้งแม่แบบตั้งหนี้ที่ `#/ar/OPD/setup` ก่อนถ้ายังไม่มี แล้ววางไฟล์สังเคราะห์ที่หน้าใหม่ ดูว่าตาราง ขั้นที่ 1 และประวัติขึ้นครบ (ไม่ใช้ไฟล์จริง)
- [ ] **Step 6: Commit** — `feat(import): the import hub page at #/import, menu row and manual card`

---

### Task 9: ทดลองกับข้อมูลจริงในเครื่อง และเพดาน 50 MB (session หลักเท่านั้น)

**ห้ามมอบ task นี้ให้ subagent** (spec 6.8, 8.11: subagent ห้ามเปิด data-private) สคริปต์ทดลองอยู่ใน scratchpad เท่านั้น ห้าม commit ผลที่บันทึกมีแค่ตัวเลขรวม (เวลา หน่วยความจำ จำนวนแถว จำนวนที่จับคู่ได้) ห้ามพิมพ์แถว HN VN หรือชื่อ ไม่ทดลองกับระบบจริง (การกดตรวจเขียนแถวลงชีต STAGE)

**Files:**
- Modify (เมื่อผ่านเท่านั้น): `web/js/views/import-hub.js` (`HUB_MAX_FILE_BYTES = 50 * 1024 * 1024`), `web/js/help/topics/ar-opd.js` ("ไฟล์ละไม่เกิน 50 MB"), `tests/web/import-hub-mount.test.js` / `tests/web/import-hub-filelist.test.js` (ค่าเพดาน)

- [ ] **Step 1: ทดลองการอ่านใน Chrome แบบ headless**
  - เปิด static server ใน scratchpad ที่เสิร์ฟ `web/` ของ worktree กับหน้าทดลองหนึ่งหน้า ที่โหลด SheetJS 0.20.3 แล้วเรียก `readWorkbookModel(file, { maxBytes: Infinity })` กับ `classifyWorkbook` ด้วยแม่แบบตั้งหนี้สังเคราะห์ที่ใช้ชื่อหัวคอลัมน์ของ export
  - Chrome: `"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --remote-debugging-port=9222` คุมผ่าน CDP (`WebSocket` ของ Node 26) ใส่ไฟล์ด้วย `DOM.setFileInputFiles` วัดเวลาอ่านและ `Performance.getMetrics` (`JSHeapUsedSize` สูงสุด)
  - ไฟล์: export ก.ย.–พ.ย. 2569 (76 MB ใหญ่กว่า 50 MB จึงเป็นกรณีที่หนักกว่า) และไฟล์ 21-12-69
  - ผ่านเมื่อไฟล์ 76 MB อ่านจบโดยแท็บไม่ล่ม ภายใน 120 วินาที และ `JSHeapUsedSize` สูงสุดไม่เกิน 2 GB (เกณฑ์ของผู้วางแผน) ถ้าไม่ผ่านกับ 76 MB ให้ขอไฟล์ export หนึ่งเดือนจากเจ้าของแล้ววัดซ้ำ ก่อนตัดสินว่าไม่ผ่าน
- [ ] **Step 2: ทดลองขั้นที่ 2 กับข้อมูลจริงบน backend ในหน่วยความจำ**
  - สคริปต์ Node ใน scratchpad โหลด `gas/src` ด้วย `loadGas` + `makeFakeSvc` แบบ `scripts/dev-server.mjs` ติดตั้ง OPD_UC พร้อม MAPPING ทดลองที่ส่งทุกสิทธิในไฟล์เข้า OPD_UC (เงื่อนไขเดียวกับผลจำลองในสเปกข้อ 4 ซึ่งเทียบกับทุกครั้งบริการ)
  - ขั้นที่ 1: แบ่งแถวตั้งหนี้ทีละเดือน (ก.ย. ต.ค. พ.ย.) ผ่าน `splitOpdSetup` → `planEntries` → `stageEntries` → `commitEntries` เพื่อให้แต่ละ import ไม่เกิน 30,000 แถว
  - ขั้นที่ 2: STM 4 ไฟล์ใน `data-private/REP UC/OP70` → `classifyWorkbook` (แม่แบบ REP: HN + "วันเข้ารักษา" ทั้งวันที่และเวลา งวด = คอลัมน์ REP ยอด = "ยอดชดเชยทั้งสิ้น") → `combineRepFiles` → `planRepEntries` → `stageRepEntries`
  - ผ่านเมื่อ `preview.matched.n` อยู่ในช่วง 14,267–14,555 (14,411 ± 1% ตามผลจำลอง) และ `dupInRound.n === 0` (ข้อมูลจริงไม่มีครั้งบริการ+งวดซ้ำข้ามชีต) บันทึกเฉพาะตัวเลข: matched, notFoundTotal, ambiguous.n, dup.n, merged
- [ ] **Step 3: ถ้า Step 1 ผ่าน เปลี่ยนเพดานหน้านี้เป็น 50 MB** — แก้ค่าคงที่ ข้อความคู่มือ และ test ที่อ้างเพดาน รัน `npm test` Expected: PASS ถ้าไม่ผ่าน คงเพดาน 25 MB และเพิ่มในการ์ดคู่มือ (notes): `'ไฟล์ export หนึ่งเดือนอาจใหญ่เกิน 25 MB ให้ export ทีละครึ่งเดือน'`
- [ ] **Step 4: ตรวจ diff ทั้ง branch ก่อนรวม** — Run: `git diff origin/main...HEAD -- . ":!docs" | grep -E "[0-9]{13}|AIza"` (docs/ ยกเว้นไว้ เพราะแผนนี้มีคำสั่งนี้อยู่เอง) Expected: ไม่มีผลลัพธ์ แล้ว `npm test` ทั้งชุด Expected: PASS
- [ ] **Step 5: Commit** (เฉพาะเมื่อมีการเปลี่ยน) — `feat(import): 50 MB per file on the import hub after the local browser trial`
