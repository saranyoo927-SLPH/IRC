# ข้อเล็กที่เหลือของหน้านำเข้าตั้งหนี้ OPD ทุกกลุ่ม Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** แก้ข้อเล็กที่ผู้ตรวจรอบสุดท้ายของ PR #32 ให้ "รอได้" ทั้งหมด (รายการในความเห็นของ PR #32) ยกเว้นสามข้อที่ PR #34 แก้ไปแล้ว

**Architecture:** แก้ในเบราว์เซอร์และเทสต์เท่านั้น ไม่แตะ backend มีสี่ส่วนดังนี้
- `import-run.js` และ `opd-all-run.js`: การนำเข้าที่ล้มกลางทางต้องยกเลิกได้ และนับจำนวนรายที่อ่านไม่ได้
- `setup-files.js`: วางบรรทัดข้อความเอง กัน `beforeChange` ที่ล้ม และคืนสำเนารายการไฟล์
- หน้า `ar-opd-setup-all.js`: โหลด MAPPING ใหม่ทุกครั้งที่ตรวจ, คงโฟกัสกับสถานะ `<details>`, ใช้ข้อความประวัติร่วมกับ `view-util.js` และดัก error ของการโหลด
- เทสต์ที่จำลองการกดบนหน้า: ใช้ DOM จำลองที่เก็บไว้ใน repo (`tests/helpers/fake-dom.js`) ไม่เพิ่มแพ็กเกจ

**Tech Stack:** ES modules ไม่มี build step (`web/js`), `node --test` (`npm test`), ไม่มี dependency

**Spec:** `docs/superpowers/specs/2026-12-21-irc-ar-opd-setup-all-design.md` (ยังเป็นข้อกำหนดหลัก) รายการข้อเล็กมาจากความเห็นใน PR #32 (https://github.com/saranyoo927-SLPH/IRC/pull/32#issuecomment-7939562813) ซึ่งแผนนี้คัดมาไว้ในแต่ละ task แล้ว

## Global Constraints

- ทำงานใน worktree `C:/Projects/irc-ar-opd-setup-minors` (branch `irc-ar-opd-setup-minors`, จาก main 39483cb) เท่านั้น ห้ามแก้โฟลเดอร์หลัก ห้าม push
- ไม่แก้ `gas/src` และไม่เพิ่ม dependency ใน `package.json`
- ข้อมูลทดสอบเป็นข้อมูลสังเคราะห์ (HN ขึ้นต้น `99`) ห้ามมีเลข 13 หลัก ห้ามเปิด อ่าน glob หรือ grep `data-private/` และโฟลเดอร์ระบบเดิม (`Super-ERP-main (2)`, `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `IP-Dashboard-main`, `Medical-Receivable-Management-System-main`, `pp-claim-intelligence-main`)
- ข้อความบนหน้าจอเป็นภาษาไทย ค่าที่ไม่ใช่ข้อความคงที่ต้องผ่าน html`` เพื่อ escape
- หน้าตั้งหนี้แยกทะเบียน (`#/ar/<reg>/setup`) ต้องทำงานและได้ DOM เหมือนเดิม
- กฎเดิมของ spec ยังบังคับ: ทะเบียนว่าง (counts.cases === 0 หรือ ar.meta ล้ม) ไม่ถูก stage ถ้าไม่ได้ติ๊ก, แถว CR ใช้กับ OPD_UC เท่านั้น, ลำดับทะเบียน `OPD_UC, OPD_OFC, OPD_LGO, OPD_SSS, OPD_OTH`
- `npm test` ต้องผ่านทั้งชุดทุก task (ก่อนเริ่ม 1362 ผ่าน)
- ทุก commit ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

1. การยกเลิกการนำเข้าที่ล้มกลางทางต้องใช้เฉพาะ importId ที่หน้านี้ได้จาก `ar.import.begin` ของตัวเอง ห้ามยกเลิกการนำเข้าของคนอื่น (Task 1)
2. `beforeChange` ที่ throw ต้องไม่ทิ้งรายการไฟล์ไว้ในสถานะ busy และไม่เกิด unhandled rejection (Task 2)
3. ถ้าโหลด MAPPING ตอนกดตรวจไม่สำเร็จ ต้องไม่ stage อะไร และปุ่มตรวจต้องกดได้อีก (Task 3)
4. การคืนโฟกัสหลังวาดตารางใหม่ต้องเกิดเฉพาะเมื่อโฟกัสอยู่ใน `#s-regs` ก่อนวาด ห้ามดึงโฟกัสจากที่อื่น (Task 3)
5. เทสต์ DOM จำลองต้องทดสอบพฤติกรรมของหน้า ไม่ใช่ทดสอบตัว DOM จำลอง และต้องจับ bug ที่ใส่ลงไปได้ (Task 4)

---

### Task 1: การนำเข้าที่ล้มกลางทาง และช่องโหว่ของเทสต์ (split, run, dev data)

**Files:**
- Modify: `web/js/ar/import-run.js`, `web/js/ar/opd-all-run.js`
- Test: `tests/web/ar-import-run.test.js`, `tests/web/ar-opd-all-run.test.js`, `tests/web/ar-opd-split.test.js`, `tests/web/dev-data-ar.test.js`

**Interfaces:**
- `runArImport` (เดิม): ถ้าขั้นใดหลัง `ar.import.begin` ล้ม error ที่ throw ออกมาคือ error เดิม (code และ message เดิม) แต่มี `importId` ของการนำเข้านั้นติดมาด้วย (`err.importId`) begin ที่ล้มเองไม่มี importId
- `stageEntries`: entry ที่ล้มเก็บ `e.importId = err?.importId ?? null`
- `cancelEntries(api, entries, regs = null)`: ยกเลิก entry ที่ `ready` และ entry ที่ `failed` ซึ่งมี importId หลังยกเลิก entry ที่ `failed` คง state เดิม แต่ `importId = null` ส่วน entry ที่ `ready` ทำเหมือนเดิม API error ยังถูกกลืนเหมือนเดิม
- หน้าแยกทะเบียนไม่อ่าน `err.importId` จึงทำงานเหมือนเดิม

- [ ] **Step 1: เทสต์ที่ล้ม**
  - `ar-import-run.test.js`: begin ได้ `'IMP1'` แล้ว chunk ล้มแบบลองซ้ำไม่ได้ ต้อง reject ด้วย error ที่ `code` เดิมและ `importId === 'IMP1'` ส่วน begin ที่ล้มต้องไม่มี `importId`
  - `ar-opd-all-run.test.js`: (ก) begin ได้แต่ chunk ล้ม → entry `failed` และ `importId` เป็นค่านั้น จากนั้น `cancelEntries` ต้องเรียก `ar.import.cancel` ด้วย importId นั้น และหลังเรียก importId เป็น null (ข) entry `failed` ที่ไม่มี importId → ไม่เรียก cancel (ค) เทสต์ progress เดิมต้องตรวจค่า `sent`/`total` ด้วย ไม่ใช่แค่ `[reg, n, of]`
  - `ar-opd-split.test.js`: (ก) zero, dupWithin และ negative รวมต่อทะเบียน เช่น ครั้งบริการสองสิทธิที่ gross 0 ใน UC และ OFC ต้องได้ zero 2 ขณะที่รอบรวมได้ 1 รวมทั้ง dupWithin ในสองทะเบียน และ negative (ข) ชื่อสิทธิใน MAPPING ของสองทะเบียนที่ต่างกันแค่ช่องว่าง (`'UC  ใน   จังหวัด'` กับ `'UC ใน จังหวัด'`) ต้องเป็นสิทธิหลายทะเบียน และไม่นำเข้า (ค) เมื่อมีไฟล์ CR ทุกแถวของทุกทะเบียนที่ไม่ใช่ UC ต้องไม่มียอด CR (ใช้ค่าว่างตามที่ `combineOpdSetup` ให้)
  - `dev-data-ar.test.js`: (ก) ทุกสิทธิมีอย่างน้อย 2 ครั้งบริการ (ข) แถว CR 3 แถวตรงกับครั้งบริการสิทธิ UC และ 1 แถวตรงกับครั้งบริการสิทธิจ่ายตรง โดยเทียบ HN วันที่ และเวลา (ค) เรียก `makeArOpdSetupDev()` สองครั้งได้ผลเหมือนกัน (`deepEqual`) และ seed ต่างกันได้ผลต่างกัน
- [ ] **Step 2:** รันเทสต์ ต้องเห็นว่าเทสต์ใหม่ที่เป็นพฤติกรรมใหม่ล้ม (เทสต์ที่แค่เติมช่องโหว่อาจผ่านเลย ให้จดในรายงานว่าข้อไหนผ่านตั้งแต่แรก และพิสูจน์ว่ามันจับ bug ได้ด้วยการแก้โค้ดให้ผิดชั่วคราว)
- [ ] **Step 3:** แก้ `import-run.js` และ `opd-all-run.js` ตาม Interfaces
- [ ] **Step 4:** ไฟล์เทสต์ที่เกี่ยวข้องผ่าน แล้ว `npm test` ผ่านทั้งหมด
- [ ] **Step 5:** Commit `fix(ar): a stage that fails after begin can be cancelled; tests pin the per-register split sums and the dev file`

### Task 2: ส่วนเลือกไฟล์ (setup-files.js) และ DOM จำลองสำหรับเทสต์

**Files:**
- Create: `tests/helpers/fake-dom.js`
- Modify: `web/js/ar/setup-files.js`, `web/js/views/ar-opd-setup.js`, `web/js/views/ar-opd-setup-all.js`
- Test: `tests/web/ar-setup-files.test.js` (ใหม่), `tests/web/ar-opd-views.test.js`

**Interfaces:**
- `tests/helpers/fake-dom.js`: DOM จำลองขนาดเล็กที่ไม่มี dependency พอให้ mount หน้า AR ได้ โดยต้องมี
  - การ parse `innerHTML` เป็นต้นไม้ และ `querySelector`/`querySelectorAll` ด้วย id, class, tag, attribute และ descendant
  - `closest`, `after`, `addEventListener`/`dispatchEvent` (event bubble ได้)
  - ค่า `value`/`checked`/`disabled`/`hidden`, `classList`, `textContent`, `focus` กับ `document.activeElement`, `<details open>`
  - เริ่มจากชุดทดสอบใน scratchpad `C:\Users\user\AppData\Local\Temp\claude\s\151408241388\scratchpad\fix\harness-all.mjs` (ผู้ช่วยรอบก่อนเขียนเอง ข้อมูลสังเคราะห์) แต่ตัดให้เหลือเป็น helper ที่อ่านง่าย พร้อม export ตัวช่วยติดตั้ง/ถอน `globalThis.document`
- `mountSetupFiles(box, { … msgEl … })`: วาง `msgEl` ไว้ต่อจาก `#s-drop` เองหนึ่งครั้งตอน mount (เฉพาะเมื่อส่ง `msgEl` มา) ทั้งสอง view ลบบรรทัด `$('#s-drop').after(msgEl)` ออก ลำดับ DOM ของทั้งสองหน้าต้องเหมือนเดิม
- `beforeChange` ที่ reject: `handleFiles`, `applyForm` และ `pickTemplate` ต้องคืนสถานะ busy ให้ (try/finally) และแสดง "ทำรายการไม่สำเร็จ" ที่ `msgEl` ถ้าสำเร็จ พฤติกรรมเหมือนเดิม ไม่เกิด unhandled rejection
- `files()` คืนสำเนา (`[...]`) ไม่ใช่ array ภายใน
- `lock()`: ไม่เปลี่ยนพฤติกรรม แค่เขียนคอมเมนต์ว่าเป็นการกันแบบหลวม (ช่องเลือกในฟอร์มจับคอลัมน์ที่เปิดอยู่ยังใช้ได้ เหมือนเดิม)

- [ ] **Step 1: เทสต์ที่ล้ม** ใน `tests/web/ar-setup-files.test.js` โดยใช้ fake-dom ทั้งหมด
  - หลัง mount ตัวถัดจาก `#s-drop` คือ `msgEl`
  - แก้ array ที่ `files()` คืนมาแล้ว `files()` ครั้งถัดไปต้องไม่เปลี่ยน
  - `beforeChange` ที่ reject ตอนวางไฟล์ (ใช้ `XLSX` จำลองบน `globalThis`) ต้องได้ `busy() === false` ข้อความ "ทำรายการไม่สำเร็จ" และไม่มี unhandled rejection
  - เทสต์ source เดิม `the setup page message line stays under the drop box…` ใน `ar-opd-views.test.js` ให้เปลี่ยนเป็นเทสต์ fake-dom ที่ mount หน้าแยกทะเบียนจริง (`mount` ของ `ar-opd-setup.js` กับ api จำลอง) แล้วตรวจลำดับ `#s-drop`, `#s-msg`, `#s-files`, `#s-mapbox`
- [ ] **Step 2:** รันแล้วเห็นว่าล้ม
- [ ] **Step 3:** แก้ตาม Interfaces
- [ ] **Step 4:** ผ่าน แล้ว `npm test` ผ่านทั้งหมด
- [ ] **Step 5:** Commit `fix(ar): the setup file list places its message line, survives a failing beforeChange and returns a copy of its files; an in-repo fake DOM for page tests`

### Task 3: พฤติกรรมของหน้าทุกกลุ่ม

**Files:**
- Modify: `web/js/views/ar-opd-setup-all.js`, `web/js/ar/opd-all-run.js` (`planEntries`), `web/js/ar/view-util.js`
- Test: `tests/web/ar-opd-setup-all.test.js`, `tests/web/ar-opd-all-run.test.js` และเทสต์เดิมของ `view-util` (หาไฟล์ที่ทดสอบ `importHistoryHtml` อยู่)

**Interfaces:**
- **จำนวนรายที่อ่านไม่ได้:** `planEntries` ใส่ `countUnknown: true` ให้ entry ที่ `caseCounts[reg]` เป็น `null` (ar.meta ล้ม) และ state ยังเป็น `empty` ตาม spec `regSummaryHtml` แสดง `อ่านจำนวนรายในทะเบียนไม่สำเร็จ จึงถือเป็นทะเบียนว่าง` แทน `STATE_TEXT.empty` ส่วนช่องติ๊กกับคำเตือนการย้ายทะเบียนยังอยู่
- **MAPPING ล่าสุดทุกครั้งที่ตรวจ:** `check()` โหลด `ar.mappings` แล้วโหลด `ar.meta` ของทุกทะเบียนที่ติดตั้งพร้อมกัน ก่อนแบ่งแถวทุกครั้ง
  - ระหว่างโหลด `#s-msg` แสดง `กำลังโหลด MAPPING ของทะเบียน OPD`
  - โหลดสำเร็จ: อัปเดต `data`, `installed`, แถบคำเตือนสิทธิยังไม่จับคู่ และ `caseCounts` สำหรับ `caseCounts` ถ้าค่าใหม่เป็น null ให้ใช้ค่าเดิมที่ไม่ใช่ null (จากตอนเปิดหน้าหรือ `countsAfterCommit`)
  - `ar.mappings` ล้มตอนตรวจ: แสดง `โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณากดตรวจสอบไฟล์อีกครั้ง` ไม่ stage อะไร และปุ่มตรวจยังกดได้
  - การโหลดตอนเปิดหน้ายังทำเหมือนเดิม
- **โฟกัสและ `<details>`:** `render()` จำสถานะเปิด/ปิดของ `<details>` แต่ละทะเบียนที่ผู้ใช้เปิดหรือปิดเอง (จำตาม reg จนกว่าจะเริ่มแผนใหม่ คือตรวจใหม่ เปลี่ยนไฟล์ หรือยกเลิก) ส่วนทะเบียนที่ผู้ใช้ไม่เคยแตะใช้กฎเดิม (เปิดเมื่อมีรายการขัดแย้ง) ถ้าก่อนวาดใหม่โฟกัสอยู่ใน `#s-regs` หลังวาดต้องคืนโฟกัสไปที่ตัวเดิม (หาด้วย id หรือ `.ar-inc[data-reg]`) ถ้าโฟกัสอยู่ที่อื่น ห้ามย้ายโฟกัส
- **ข้อความประวัติ:** `view-util.js` export ข้อความผลการนำเข้า (map เดียวกับที่ `importHistoryHtml` ใช้) และตัวสร้างเซลล์ของแถวประวัติ แล้ว `allHistoryHtml` ใช้ของนี้แทน `HISTORY_STATE` และ markup ที่ซ้ำ ผลของ `importHistoryHtml` ต้องเหมือนเดิมทุกตัวอักษร
- **ดัก error ของการโหลด:** การเรียก `load()` และ `loadHistory()` ทุกที่ต้องมีตัวดัก error ถ้าล้ม ให้เอา `aria-busy` ออกและแสดง `โหลดประวัติการนำเข้าไม่สำเร็จ` (ประวัติ) หรือแถบ MAPPING ล้ม (load) ต้องไม่เกิด unhandled rejection

- [ ] **Step 1: เทสต์ที่ล้ม** (ฟังก์ชันล้วนใช้ unit test ส่วนพฤติกรรมของหน้าใช้ fake-dom จาก Task 2 กับ `mount` จริงและ api จำลอง)
  - `planEntries` กับ caseCounts ที่เป็น null → `countUnknown` และ state `empty` ส่วน `regSummaryHtml` → ข้อความใหม่
  - กดตรวจสองครั้ง ระหว่างนั้น api จำลองเปลี่ยนคำตอบ `ar.mappings` → การแบ่งแถวรอบสองใช้ MAPPING ใหม่ และ `ar.mappings` ล้มตอนตรวจ → ไม่มี `ar.import.begin` มีข้อความที่กำหนด และปุ่มตรวจกดได้
  - เปิด `<details>` ของทะเบียนที่ไม่มีรายการขัดแย้ง แล้วติ๊กช่องรวมทะเบียนของอีกทะเบียน → `<details>` นั้นยังเปิด และโฟกัสอยู่ที่ช่องติ๊กเดิม ส่วนการวาดใหม่ตอนโฟกัสอยู่นอก `#s-regs` → โฟกัสไม่ย้าย
  - `allHistoryHtml` ใช้ข้อความผลเดียวกับ `importHistoryHtml` และ `importHistoryHtml` ได้ผลเหมือนก่อนแก้ (snapshot ข้อความเดิมในเทสต์)
  - `ar.imports.list` throw แบบไม่คาดคิด (ไม่ใช่ API error) → `#s-hist` ไม่มี `aria-busy` และมีข้อความโหลดไม่สำเร็จ
- [ ] **Step 2:** รันแล้วเห็นว่าล้ม
- [ ] **Step 3:** แก้ตาม Interfaces
- [ ] **Step 4:** ผ่าน แล้ว `npm test` ผ่านทั้งหมด
- [ ] **Step 5:** Commit `fix(ar): the all-registers page re-reads MAPPING at each check, keeps focus and open registers, names an unread case count, and shares the history words`

### Task 4: เทสต์ mount() ของหน้าทุกกลุ่ม แทนเทสต์ที่ตรึงซอร์สโค้ด

**Files:**
- Create: `tests/web/ar-opd-setup-all-mount.test.js`
- Modify: `tests/web/ar-opd-setup-all.test.js`

**Interfaces:** ใช้ `tests/helpers/fake-dom.js` (Task 2) กับ `mount` ของ `web/js/views/ar-opd-setup-all.js` และ api จำลองที่บันทึกการเรียก

- [ ] **Step 1: เทสต์ flow** (อย่างน้อย)
  1. โหลดหน้า แล้วตรวจไฟล์ที่ได้ entry หลายสถานะ → stage เรียงตาม OPD_REGS และไม่มี begin ของทะเบียนว่างที่ไม่ได้ติ๊ก
  2. ติ๊กทะเบียนว่าง → stage แล้วพร้อม ติ๊กออก → cancel และกลับเป็นว่าง
  3. commit ล้มบางทะเบียน → `นำเข้าไม่ครบ` ปุ่มลองซ้ำ stage เฉพาะทะเบียนที่ล้ม และทะเบียนที่ done ไม่ถูกแตะ
  4. กดยกเลิกหลังลองซ้ำ (มีทะเบียนที่นำเข้าแล้ว) → สรุปผลยังอยู่ ส่วนยกเลิกตอนยังไม่มีอะไรนำเข้า → สรุปผลหาย
  5. วางไฟล์ใหม่ระหว่างมีทะเบียนที่ stage ไว้ → cancel ทุกทะเบียนและล้างแผน
  6. ไฟล์ที่ไม่มีแถวของสิทธิ OPD → ไม่มี begin และมี `NO_ROWS_MSG`
  7. กล่องสิทธิไม่อยู่ในทะเบียนใดเลยแสดงหัวและคำแนะนำของ R6 (เทียบกับ `noOwnerHtml`)
  8. นำเข้าทะเบียนว่างที่ติ๊กไว้ แล้วตรวจอีกครั้ง → ทะเบียนนั้นไม่ขึ้นว่าง (countsAfterCommit)
- [ ] **Step 2:** ลบ assert ที่ตรึงข้อความในซอร์สออกจาก `ar-opd-setup-all.test.js` (`combineEl.innerHTML = noOwnerHtml(split.noOwner)`, `!src.includes('new Map()')`, เทสต์ source ของปุ่มยกเลิกจาก PR #34) เพราะเทสต์ flow ครอบคลุมแล้ว ส่วน route test กับเทสต์ฟังก์ชันล้วนให้คงไว้
- [ ] **Step 3:** พิสูจน์ว่าเทสต์จับ bug ได้ ทำโดยแก้หน้าให้ผิดชั่วคราวทีละอย่างอย่างน้อย 4 แบบ (เช่น stage ทะเบียนว่างโดยไม่ติ๊ก, ยกเลิกแล้วล้างสรุปผลเสมอ, ลองซ้ำแล้ว stage ทะเบียนที่ done, ไม่ cancel ตอนเปลี่ยนไฟล์) ทุกแบบต้องมีเทสต์ล้ม จดผลไว้ในรายงาน แล้วคืนโค้ด
- [ ] **Step 4:** `npm test` ผ่านทั้งหมด
- [ ] **Step 5:** Commit `test(ar): drive the all-registers setup page through a fake DOM instead of pinning its source`

### Task 5: เทสต์จุดเล็ก, เสียง log ในผลเทสต์ และคู่มือ

**Files:**
- Modify: `tests/web/nav.test.js`, `tests/web/ar-registers.test.js`, ไฟล์เทสต์ใน `tests/gas/` ที่ทำให้พิมพ์ `INTERNAL ar.import.commit` (หาด้วย `npm test` แล้วดูชื่อเทสต์ที่อยู่รอบบรรทัดนั้น), `docs/setup/12-AR-ทะเบียนลูกหนี้.md`

- [ ] **Step 1:** `nav.test.js`: เปลี่ยนชื่อเทสต์ `an OPD other page names and marks its menu item` ให้บอกสิ่งที่ตรวจจริง (หน้าแยกทะเบียนทุกทะเบียน และหน้าตั้งหนี้ทุกกลุ่ม)
- [ ] **Step 2:** `ar-registers.test.js`: import `registers.js` ครั้งเดียว และเว้นบรรทัดว่างระหว่างเทสต์ `regTabsHtml` แล้วเพิ่มเทสต์ว่า **ทุกกลุ่ม** ไม่อยู่ในทุกหน้าที่ไม่ใช่ setup (`cases`, `rep`, `receipts`, `reports`, `settings`) ของทุกทะเบียน OPD
- [ ] **Step 3:** ทำให้ `npm test` ไม่มีบรรทัด `INTERNAL ar.import.commit` ในเทสต์ที่ทำให้เกิด ให้แทน `console.error` ชั่วคราว แล้ว assert ว่าถูกเรียกด้วย `'INTERNAL'` เพื่อให้ยังตรึงพฤติกรรมนั้นไว้ จากนั้นคืนค่าเดิมใน `finally` ห้ามแก้ `gas/src`
- [ ] **Step 4:** คู่มือ 12 หัวข้อ "นำเข้าตั้งหนี้ OPD ทุกกลุ่มในครั้งเดียว"
  - เพิ่มหัวข้อย่อยสั้น ๆ "ทดลองก่อนใช้จริง" สำหรับผู้ดูแลระบบ: `node scripts/fetch-sheetjs.mjs` (ถ้ายังไม่มี), `node scripts/make-dev-opd-setup.mjs`, `npm run dev` และไฟล์อยู่ที่ `scripts/vendor/`
  - อธิบายพฤติกรรมจาก Task 3: แก้ MAPPING แล้วกด **ตรวจสอบไฟล์** ได้เลยไม่ต้องรีเฟรช และความหมายของข้อความ "อ่านจำนวนรายในทะเบียนไม่สำเร็จ จึงถือเป็นทะเบียนว่าง" (ห้ามติ๊ก ถ้าไม่แน่ใจว่าทะเบียนนั้นว่างจริง)
  - อธิบายพฤติกรรมจาก Task 1: กดยกเลิกหรือเปลี่ยนไฟล์หลังตรวจไม่สำเร็จ จะปล่อยการนำเข้าที่ค้างให้ผู้อื่นทันที
- [ ] **Step 5:** `npm test` ผ่านทั้งหมด และไม่มีบรรทัด `INTERNAL`
- [ ] **Step 6:** Commit `test(ar): name the menu tests by what they check, keep the suite output clean; guide 12 covers the trial files and the re-read MAPPING`
