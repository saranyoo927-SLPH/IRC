# ข้อที่ยังปล่อยไว้ใน PR #38 (หน้านำเข้าตั้งหนี้ OPD ทุกกลุ่ม) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** แก้ทุกข้อในหัวข้อ "Deferred items" ของ PR #38 (https://github.com/saranyoo927-SLPH/IRC/pull/38)

**Architecture:** แก้เฉพาะในเบราว์เซอร์และเทสต์ ไม่แตะ backend มีสองส่วน
- **Task 1:** ข้อความ error ภาษาไทยในช่อง error ของทะเบียน, การลองซ้ำยกเลิกการนำเข้าเก่าก่อน และการแนบ importId อย่างปลอดภัย
- **Task 2:** การเลือกแม่แบบยืม, map คำประวัติที่แก้ค่าไม่ได้, DOM จำลอง และเทสต์ของหน้าที่ยังขาด

**Tech Stack:** ES modules ไม่มี build step (`web/js`), `node --test` (`npm test`), ไม่มี dependency

**Spec:** `docs/superpowers/specs/2026-12-21-irc-ar-opd-setup-all-design.md` (ข้อกำหนดหลักของหน้านี้) รายการงานมาจาก PR #38 หัวข้อ Deferred items ซึ่งคัดไว้ในแต่ละ task แล้ว

## Global Constraints

- ทำงานใน worktree `C:/Projects/irc-ar-opd-setup-deferred` (branch `irc-ar-opd-setup-deferred`, จาก main b693b21) เท่านั้น ห้าม push
- ไม่แก้ `gas/src` ไม่เพิ่ม dependency ใน `package.json`
- ข้อมูลทดสอบเป็นข้อมูลสังเคราะห์ (HN ขึ้นต้น `99`) ห้ามมีเลข 13 หลัก ห้ามเปิด อ่าน glob หรือ grep `data-private/` และโฟลเดอร์ระบบเดิม (`Super-ERP-main (2)`, `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `IP-Dashboard-main`, `Medical-Receivable-Management-System-main`, `pp-claim-intelligence-main`)
- ข้อความบนหน้าจอเป็นภาษาไทย ค่าที่ไม่ใช่ข้อความคงที่ต้องผ่าน html``
- หน้าตั้งหนี้แยกทะเบียน (`web/js/views/ar-opd-setup.js`) ต้องทำงานเหมือนเดิม
- กฎ spec ยังบังคับ: ทะเบียนว่างถูก stage เฉพาะเมื่อติ๊ก, แถว CR ใช้กับ OPD_UC เท่านั้น, ลำดับทะเบียน `OPD_UC, OPD_OFC, OPD_LGO, OPD_SSS, OPD_OTH`, ยกเลิกเฉพาะ importId ที่หน้านี้ได้จาก begin ของตัวเอง
- เขียนเทสต์ให้ล้มก่อนแก้ทุกพฤติกรรม `npm test` ต้องผ่านทั้งชุด (ก่อนเริ่ม 1451) และผลเทสต์ต้องไม่มี `INTERNAL` หรือ unhandled rejection
- ทุก commit ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

1. การลองซ้ำต้องยกเลิกเฉพาะการนำเข้าของทะเบียนที่ล้ม (failed, commit-failed) ห้ามแตะทะเบียนที่พร้อมนำเข้า (ready) หรือนำเข้าแล้ว (done) (Task 1)
2. ข้อความ error จาก backend และจากเครือข่าย (`ApiError` รวม `NETWORK`) ต้องยังขึ้นตามเดิม เฉพาะ error อื่นจึงเป็นข้อความไทยสำรอง (Task 1)
3. เลือกแม่แบบยืมแล้วการเตรียมล้ม ต้องไม่ใช้แม่แบบนั้นกับไฟล์ และต้องไม่ชวนให้คัดลอกซ้ำ (Task 2)

---

### Task 1: ข้อความ error ของทะเบียน, ลองซ้ำ และ importId

**Files:**
- Modify: `web/js/ar/opd-all-run.js`, `web/js/ar/import-run.js`, `web/js/views/ar-opd-setup-all.js`
- Test: `tests/web/ar-opd-all-run.test.js`, `tests/web/ar-import-run.test.js`, `tests/web/ar-opd-setup-all-mount.test.js`

**Interfaces:**
- **ข้อความ error ใน `opd-all-run.js`:** `msgOf` ใช้ `e.message` เฉพาะเมื่อ `e instanceof ApiError` (import จาก `../api.js` เหมือนที่ view ทำ) ถ้าเป็น error อื่น ใช้ข้อความสำรองเดิม (`ตรวจไฟล์ไม่สำเร็จ`, `นำเข้าไม่สำเร็จ`)
- **ทะเบียนที่ยังถือการนำเข้าค้าง:** `heldRegs(entries)` (export ใหม่) คืนชื่อทะเบียน (ตามลำดับใน entries) ของ entry ที่ state เป็น `failed` หรือ `commit-failed` และยังมี `importId`
- **ปุ่มลองซ้ำ:** ก่อน `retryRegs` ให้เรียก `await cancelEntries(api, entries, heldRegs(entries))` จากนั้นทำแบบเดิม
- **`runArImport`:** แนบ `importId` เฉพาะเมื่อ `Object.isExtensible(e)` ถ้าแนบไม่ได้ ก็ throw error เดิมออกไปตามเดิม (ไม่ห่อ error ใหม่)

- [ ] **Step 1: เทสต์ที่ล้ม**
  - **`ar-opd-all-run.test.js`:**
    - `stageEntries` ที่ api ล้มด้วย `new TypeError('x is not a function')` → entry ได้ error `ตรวจไฟล์ไม่สำเร็จ`
    - `stageEntries` ที่ api ล้มด้วย `new ApiError('LOCKED', 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่')` → entry ได้ข้อความนั้น
    - commit ทำแบบเดียวกันกับ `นำเข้าไม่สำเร็จ`
    - `heldRegs` คืนเฉพาะ failed และ commit-failed ที่มี importId (ไม่รวม ready, done และ failed ที่ไม่มี importId)
    - ถ้าเทสต์เดิมใช้ error ที่ไม่ใช่ `ApiError` แล้ว assert ข้อความ ให้เปลี่ยนเป็น `ApiError` เพื่อให้ยังตรวจเรื่องเดิม
  - **`ar-import-run.test.js`:** chunk ล้มด้วย `Object.freeze(new ApiError(...))` → reject ด้วย error เดิมตัวเดียวกัน (ไม่ใช่ TypeError)
  - **`ar-opd-setup-all-mount.test.js` (flow ลองซ้ำ):**
    - การนำเข้าบางทะเบียนล้มตอน commit แล้วกด **ตรวจทะเบียนที่ยังไม่สำเร็จอีกครั้ง** → `ar.import.cancel` ด้วย importId เดิมของทะเบียนนั้นมาก่อน `ar.import.begin` รอบใหม่ และไม่มี cancel ของทะเบียนที่นำเข้าแล้ว
    - flow เดียวกันสำหรับทะเบียนที่ล้มกลางทางตอนเตรียม (begin ได้ แต่ chunk ล้ม) ขณะที่ทะเบียนอื่นพร้อมนำเข้า → ลองซ้ำยกเลิกเฉพาะทะเบียนที่ล้ม ทะเบียนที่พร้อมยังพร้อมอยู่ และไม่มี cancel ของทะเบียนนั้น (ดูก่อนว่าหน้าแสดงปุ่มลองซ้ำในสถานะนี้ ถ้าไม่แสดง ให้ทดสอบเฉพาะกรณี commit และจดไว้ในรายงาน)
- [ ] **Step 2:** รันแล้วเห็นว่าล้ม
- [ ] **Step 3:** แก้ตาม Interfaces
- [ ] **Step 4:** ไฟล์เทสต์ที่เกี่ยวข้องผ่าน แล้ว `npm test` ผ่านทั้งหมด
- [ ] **Step 5:** Commit `fix(ar): a retry releases the failed registers' stages first, and a register's error cell says only API errors in their words`

### Task 2: แม่แบบยืม, map คำประวัติ, DOM จำลอง และเทสต์ที่ขาด

**Files:**
- Modify: `web/js/ar/setup-files.js`, `web/js/ar/view-util.js`, `tests/helpers/fake-dom.js`
- Test: `tests/web/ar-setup-files.test.js`, `tests/web/ar-opd-setup-all.test.js`, `tests/web/ar-opd-setup-all-mount.test.js`

**Interfaces:**
- **เลือกแม่แบบยืม (`setup-files.js` `pickTemplate`):** หลัง `adoptFresh` สำเร็จ ให้เรียก `refreshAdopted(f, st.templates, TYPES)` ก่อน `mayChange('template')` ทำให้สำเนาเป็นแม่แบบของไฟล์นั้นเอง และไม่มีตัวเลือกยืมเหลือ
  - ถ้า `mayChange` ล้ม: ไฟล์ยังไม่ใช้แม่แบบ (ไม่มี `use`) แต่ตัวเลือกยืมหายไปแล้ว การเลือกครั้งต่อไปจึงเป็นแม่แบบของทะเบียนนี้เอง ไม่คัดลอกซ้ำ
  - ถ้าสำเร็จ ทำงานเหมือนเดิม
- **map คำประวัติ:** `IMPORT_STATE_TEXT` ใน `view-util.js` เป็น `Object.freeze({...})` แก้เทสต์ที่ลองเปลี่ยนค่า map เพื่อพิสูจน์ว่าใช้ร่วมกัน (`ar-opd-setup-all.test.js` ราวบรรทัด 184-188) ให้พิสูจน์ด้วยคำในผลลัพธ์แทน คือ `allHistoryHtml` กับ `importHistoryHtml` ของแถว done, cancelled และ staging ให้คำเดียวกัน และ `Object.isFrozen(IMPORT_STATE_TEXT)`
- **DOM จำลอง:** `nextElementSibling` และ `previousElementSibling` ต้องไม่ throw เมื่อ parent ไม่มี `children` (เช่น `<html>` ใต้ document) ให้ใช้ `this.parentNode?.children ?? []`
  - ข้อจำกัดอื่นที่เขียนไว้ที่หัวไฟล์เป็นการออกแบบ ไม่ต้องแก้: timer ถูกพักจนเรียก `runTimers()`, และไม่มี `CSS.escape`/`Element` (หน้าไม่ได้ใช้)
- **เทสต์ flow 7 (`rights no OPD register has…`):** เอาการเทียบ `box.outerHTML` กับ `noOwnerHtml` ที่ parse ผ่าน DOM จำลองตัวเดียวกันออก แล้วเพิ่ม assert ว่ากล่องนี้คือกล่องที่ `noOwnerHtml` วาด โดยใช้ tag/class/attribute ที่ `noOwnerHtml` ใส่เอง (อ่านจากโค้ด)
- **เทสต์ของหน้าที่ยังขาด (ใน mount test):**
  - (ก) กดตรวจสองครั้งติดกันขณะ `ar.mappings` ยังไม่ตอบ (ใช้ promise ที่ค้างไว้) → มี `ar.mappings` ครั้งเดียว และ begin ของแต่ละทะเบียนครั้งเดียว
  - (ข) คืนโฟกัสด้วย id: โฟกัสตัวควบคุมใน `#s-regs` ที่มี id (เช่นช่อง "ปรับทุกรายการที่ขัดแย้ง" ของทะเบียน ดู id จริงในโค้ด) แล้วให้หน้าวาดใหม่ระหว่างที่ทะเบียนอื่นกำลังเตรียม → โฟกัสกลับมาที่ id เดิม
  - (ค) กล่องรายละเอียดที่ผู้ใช้เปิดหรือปิดเอง ยังคงสถานะหลังกดลองซ้ำ (ลองซ้ำไม่ใช่แผนใหม่)

- [ ] **Step 1: เทสต์ที่ล้ม**
  - `ar-setup-files.test.js`: เลือกแม่แบบยืม, `adoptFresh` สำเร็จ แล้ว `beforeChange` reject → ไฟล์ไม่มี `use`, `borrowed` ว่าง และ candidates มีสำเนา จากนั้นเลือกอีกครั้ง → ไม่มี `ar.templates.save` ครั้งที่สอง และไฟล์ใช้สำเนานั้น
  - `ar-opd-setup-all.test.js`: `Object.isFrozen(IMPORT_STATE_TEXT)` และเทสต์คำร่วมแบบใหม่
  - เทสต์ DOM จำลอง: เพิ่มใน `ar-setup-files.test.js` หรือไฟล์เทสต์ helper เดิมที่มี (ถ้ามี) ว่า `document.documentElement.nextElementSibling` เป็น `null` และไม่ throw
  - เทสต์ (ก) (ข) (ค) และ flow 7 ที่แก้แล้ว (เทสต์ที่เติมช่องว่างอาจผ่านตั้งแต่แรก ให้พิสูจน์ด้วยการใส่ bug ชั่วคราว แล้วจดผลในรายงาน)
- [ ] **Step 2:** รันแล้วเห็นว่าเทสต์ของพฤติกรรมใหม่ล้ม
- [ ] **Step 3:** แก้ตาม Interfaces
- [ ] **Step 4:** `npm test` ผ่านทั้งหมด
- [ ] **Step 5:** Commit `fix(ar): a borrowed template copied before a failed change is this register's own; frozen history words; tests for the clicks the page had none for`
