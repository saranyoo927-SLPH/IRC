# น้อง IRIS วิเคราะห์ข้อมูล + สร้างรายงาน บนแดชบอร์ด และหน้าตั้งค่า AI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มหน้า "ตั้งค่า AI" (ผู้ดูแลระบบ) และปุ่ม "น้อง IRIS วิเคราะห์ข้อมูล" กับ "สร้างรายงาน" (Word / PDF / คัดลอกข้อความ) บน 6 แดชบอร์ด

**Architecture:** หลังบ้านเพิ่ม action `admin.ai.*` (เก็บคีย์ใน Script Properties และไม่ส่งคีย์กลับ) และ `erp.ai` kind `dashAnalysis`
ซึ่งดึงข้อมูลของหน้านั้นเอง ย่อเหลือยอดรวม แล้วส่งให้ Gemini เป็น JSON
หน้าเว็บมีโครงกลาง `web/js/iris/` (การ์ด, model ของรายงาน, ตัวควบคุมปุ่มและหน้าต่างรายงาน)
ส่วนแต่ละแดชบอร์ดมีตัวต่อ (`web/js/iris/pages/<page>.js`) ที่สร้างตัวชี้วัด กราฟ และตารางของรายงานจาก model เดิมของหน้า
Word ใช้ตัวสร้างเดิมที่ย้ายไป `web/js/report/docx.js` ส่วน PDF ใช้ `window.print()` กับ print stylesheet

**Tech Stack:** Google Apps Script (V8, ไฟล์ global ใน `gas/src/`), ES modules ที่ไม่มี build step, Chart.js และ docx 8.5.0 จาก CDN, `node --test` (Node 22)

**Spec:** `docs/superpowers/specs/2026-12-23-irc-iris-dashboard-design.md` (อ่านคู่กับแผนนี้ทุก task)

## Global Constraints

- ทำงานใน worktree `C:/Projects/irc-iris-dashboard` (branch `irc-iris-dashboard`) เท่านั้น ห้าม push ห้ามเปิด PR และห้ามแตะ `main` จนกว่าเจ้าของสั่ง
- commit ทีละ path: `git add -- <paths> && git commit -m "<msg>" -- <paths>` และลงท้ายข้อความ commit ด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- ห้ามเปิด, list, glob หรือ grep `data-private/`, `reference/`, `icons/` และโฟลเดอร์ระบบเดิม (`IP-Dashboard-main`, `Medical-Receivable-Management-System-main`,
  `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `Super-ERP-main (2)`, `pp-claim-intelligence-main`)
- ห้ามเพิ่ม dependency และ build step ไลบรารีจาก CDN ต้องโหลดตอนกดใช้ ห้ามโหลดจาก `index.html`
- repo ห้ามมีข้อมูลผู้ป่วยจริง เลข 13 หลัก หรือข้อความที่ขึ้นต้นด้วย `AIza` (รวมในเทสต์) คีย์ในเทสต์ให้ใช้ `test-key-0123456789abcdefWXYZ`
- ข้อความ error ของ Gemini ห้ามถึงผู้ใช้ ใช้เฉพาะ `AI_NOKEY`, `AI_BUSY`, `AI_FAILED`, `AI_TOO_OFTEN` ใน `gas/src/Ai.js` / `AiExec.js` และข้อความใหม่ที่แผนนี้กำหนด
- ทุกค่าที่มาจาก AI หรือจากข้อมูลต้องผ่าน `html```/`esc` ห้ามใช้ `raw()` กับค่าเหล่านี้ และการคัดลอกใช้ข้อความล้วน
- ข้อความคงที่ของ IRIS ลงท้าย "ค่ะ" ส่วนข้อความที่ AI เขียนใช้ภาษาราชการกึ่งทางการ ไม่ลงท้าย "ค่ะ" (สั่งใน prompt)
- ห้ามใช้ไอคอน IconSaga เป็นโลโก้ IRIS ใช้ `web/img/iris/iris.svg` และ `iris-small.svg` เท่านั้น ไอคอนอื่นต้องมีใน `web/js/icons.js`
- ข้อมูลที่ส่งให้ Gemini ต้องเป็นยอดรวมเท่านั้น ห้ามมีชื่อคน HN AN CID เบอร์โทร ชื่อผู้รับผิดชอบ ชื่อผู้ซิงก์ หรือแถวรายราย
- แก้ `gas/src/Ai.js` ได้แค่บรรทัด dispatch ใน `aiErp_` โค้ดใหม่ของหลังบ้านอยู่ในไฟล์ใหม่ เพื่อลดการชนกับ branch `irc-help-chatbot`
- ถ้าเทสต์เดิมที่ล็อกเมนู คู่มือ หรือ source ไว้ล้ม เพราะสิ่งที่แผนนี้เพิ่ม ให้แก้ค่าที่คาดไว้ ห้ามลบ assertion ทิ้ง
- ทุก task จบด้วย `npm test` ผ่านทั้งชุด

## Review Focus

- เลือกเดือน (PP / ชาร์ต IP) หรือปีงบ (ลูกหนี้ IPD) แล้วกด "สร้างรายงาน" ทันที ห้ามได้คำบรรยายของช่วงเดิมคู่กับตารางของช่วงใหม่ ตัวควบคุมต้องเรียก IRIS ใหม่ตาม params ปัจจุบัน (Task 6, เทสต์ `stale result is never reused`)
- คีย์หลุดไปทางอื่นนอกจากผลของ `admin.ai.get` เช่น อยู่ใน AUDIT ในข้อความ error ใน cache หรือค้างอยู่ในช่องกรอกหลังบันทึก (Task 1 และ 2, เทสต์ `key never leaves`)
- ข้อมูลที่ฝังชื่อคน, HN หรือชื่อผู้ซิงก์ ต้องไม่ไปอยู่ใน prompt ของหน้าใดเลย (Task 4, 8–12, เทสต์ `prompt has no PII` ของแต่ละหน้า)
- ไม่มี Chart.js หรือโหลด docx ไม่ได้ (ออฟไลน์) รายงานยังต้องเปิดได้ โดยไม่มีกราฟและมีหมายเหตุ ส่วนปุ่ม Word ต้องขึ้นข้อความไทย ห้ามหน้าค้าง (Task 6, เทสต์ `no Chart.js` และ `docx load fails`)
- กดปุ่ม IRIS หรือปุ่มรายงานซ้ำระหว่างรอ ต้องไม่ยิงซ้ำ และการออกจากหน้าก่อนผลกลับมา ต้องไม่เขียนการ์ดลงหน้าใหม่ (Task 6, เทสต์ `double click` และ `stale mount`)

---

## PR แรก: ตั้งค่า AI + โครงกลาง + Claim Center (Task 1–7)

### Task 1: หลังบ้าน — action ตั้งค่า AI

**Files:**
- Create: `gas/src/AiSettings.js`
- Modify: `gas/src/Router.js` (เพิ่ม 4 action ใน `actionTable_`)
- Test: `tests/gas/ai-settings.test.js`

**Interfaces:**
- Produces (cap `admin` ทั้งหมด):
  - `admin.ai.get` → `adminAiGet_(params, ctx, svc) -> { hasKey: boolean, keyTail: string, setAt: string|null, setBy: string|null, model: string, defaultModel: string, models: string[] }`
    โดย `keyTail` คือ 4 ตัวท้ายของคีย์ (ไม่มีคีย์ได้ `''`) และ `models` คือ `['gemini-2.5-flash', 'gemini-2.5-pro']`
  - `admin.ai.save` → `adminAiSave_({ key?, model? }, ctx, svc) -> ผลเดียวกับ get`
  - `admin.ai.test` → `adminAiTest_(params, ctx, svc) -> { ok: boolean, message: string }`
  - `admin.ai.clear` → `adminAiClear_(params, ctx, svc) -> ผลเดียวกับ get`
  - ค่าคงที่: `AI_KEY_RE = /^[A-Za-z0-9_-]{20,100}$/`, `AI_SETTINGS_MODELS`, `AI_KEY_BAD = 'รูปแบบคีย์ไม่ถูกต้อง'`, `AI_MODEL_BAD = 'ชื่อรุ่นไม่ถูกต้อง'`
  - Script Properties: `GEMINI_API_KEY`, `GEMINI_MODEL` (ชื่อเดิม), `AI_KEY_SET_AT`, `AI_KEY_SET_BY`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/gas/ai-settings.test.js` (setup แบบ `tests/gas/ai-exec.test.js`: `makeFakeSvc` และ login ผู้ใช้ ADMIN กับ VIEWER) ให้มีเทสต์ต่อไปนี้
  - `only admin`: VIEWER เรียกทั้ง 4 action แล้วได้ `FORBIDDEN` ส่วนผู้ที่ไม่ได้เข้าสู่ระบบได้ `AUTH_REQUIRED`
  - `get without key`: ได้ `{ hasKey: false, keyTail: '', setAt: null, setBy: null, model: 'gemini-2.5-flash', defaultModel: 'gemini-2.5-flash', models: [...] }`
  - `save key`: ส่ง `key: '  test-key-0123456789abcdefWXYZ  '` แล้ว `propsMap.get('GEMINI_API_KEY') === 'test-key-0123456789abcdefWXYZ'`, `keyTail === 'WXYZ'`, `setBy === 'admin1'`,
    `setAt === svc.clock.nowIso()` และ `aiCalls` ต้องว่าง (บันทึกไม่เรียก Gemini)
  - `blank key keeps the old one`: `key: ''` หรือไม่ส่ง `key` แล้วคีย์เดิมยังอยู่ และ `setAt` ไม่เปลี่ยน
  - `bad key`: `'short'`, `'has space inside 0123456789'`, `'x'.repeat(101)` และค่าที่ไม่ใช่ string ต้องได้ `INVALID_INPUT` พร้อมข้อความ `AI_KEY_BAD` และ props ไม่เปลี่ยน
  - `model`: `'gemini-2.5-pro'` ตั้งค่า `GEMINI_MODEL` ได้, `''` หรือ `'gemini-2.5-flash'` ลบ `GEMINI_MODEL`, `'Bad Model!'` ได้ `AI_MODEL_BAD` และถ้าไม่ส่ง `model` ค่าเดิมต้องไม่เปลี่ยน
  - `clear`: ลบทั้ง 3 key (`GEMINI_API_KEY`, `AI_KEY_SET_AT`, `AI_KEY_SET_BY`) หลังจากนั้น `erp.ai` kind `execAnalysis` ต้องได้ข้อความ `AI_NOKEY`
  - `test ok / test fail`: Gemini จำลองตอบปกติแล้วได้ `{ ok: true, message: 'AI ใช้งานได้ (รุ่น gemini-2.5-flash)' }`, ตอบ 429 แล้วได้ `{ ok: false, message: AI_BUSY }`, ไม่มีคีย์ได้ `{ ok: false, message: AI_NOKEY }`
    และกดซ้ำภายใน 10 วินาทีได้ `CONFLICT` กับ `AI_TOO_OFTEN`
  - `audit`: มีแถว `ai.settings.save` ที่ detail เป็น `{"keyChanged":true,"model":"gemini-2.5-flash"}`, มี `ai.settings.clear` และมี `ai.settings.test` ที่ detail เป็น `{"ok":true}`
  - `key never leaves`: หลังทำทุก action ข้อความคีย์ (ทั้งค่าเต็มและ 8 ตัวแรก) ต้องไม่อยู่ใน `JSON.stringify` ของผลใดเลย ไม่อยู่ใน `sheets.core.AUDIT` และไม่อยู่ในค่าใดของ `cacheMap`
- [ ] **Step 2:** รัน `node --test tests/gas/ai-settings.test.js` ต้องล้ม เพราะยังไม่รู้จักคำสั่ง
- [ ] **Step 3: เขียน `gas/src/AiSettings.js`**
  - การบันทึกทำใน `svc.lock.withLock`
  - การทดสอบเรียก `geminiGenerate_(svc, 'ตอบว่า OK เท่านั้น')` แล้วจับ apiError เป็น `{ ok: false, message: e.apiMessage }`
    error อื่นให้เป็น `AI_FAILED` และ cooldown ใช้ cache key `ai:test:cool` เก็บ 10 วินาที
  - การทดสอบไม่ใช้ `aiThrottle_`
  - ทุก action บันทึก `audit_(svc, ctx, <action>, 'admin', '-', detail)`
- [ ] **Step 4:** รันเทสต์ไฟล์นี้แล้ว `npm test` ต้องผ่านทั้งหมด
- [ ] **Step 5: Commit** `feat(ai): admin actions to set, test and clear the Gemini key and model`

### Task 2: หน้าเว็บ — หน้า "ตั้งค่า AI" เมนู คู่มือ และคู่มือ 07

**Files:**
- Create: `web/js/views/admin-ai.js`
- Modify: `web/js/app.js` (route `admin/ai`), `web/js/nav.js` (เมนูและการค้นหา), `web/js/help/menu.js` (pages ของ `admin`), `web/js/help/topics/admin.js` (การ์ดใหม่),
  `docs/setup/07-BILL.md`, `tests/web/nav.test.js` (ถ้าค่าที่ล็อกไว้เปลี่ยน)
- Test: `tests/web/admin-ai.test.js`

**Interfaces:**
- Consumes: action ของ Task 1
- Produces:
  - เมนู `{ label: 'ตั้งค่า AI', href: '#/admin/ai', locked: false, icon: 'settings' }` อยู่ต่อจาก "ประวัติการใช้งาน"
    และในการค้นหามี keywords `['admin', 'ai', 'gemini', 'IRIS', 'คีย์']`
  - `aiStatusText(info) -> string` ถ้ามีคีย์ได้ `'ตั้งค่าแล้ว · ลงท้าย …WXYZ · ตั้งเมื่อ <fmtDateTimeBE> น. โดย <setBy>'`
    (ถ้าไม่มีเวลาหรือชื่อผู้ตั้ง ให้แทนส่วนนั้นด้วย `—`) ถ้าไม่มีคีย์ได้ `'ยังไม่ได้ตั้งค่า'`
  - `aiSaveParams({ key, modelChoice, modelOther }) -> { key?: string, model: string }` โดย `modelChoice === 'other'` ใช้ `modelOther.trim()` และไม่ใส่ `key` เมื่อกรอกว่าง
  - `mount(root)` ใช้ `adminGate(root)` เหมือน `admin-audit.js`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** `tests/web/admin-ai.test.js` (ใช้ `installDom` จาก `tests/helpers/fake-dom.js`)
  - `aiStatusText` ทั้ง 2 แบบ
  - `aiSaveParams` ทุกกรณี: เลือกรุ่นในรายการ, เลือก "อื่น ๆ", และคีย์ว่าง
  - mount เมื่อ caps เป็น ADMIN: เห็นสถานะ, ช่อง `#ai-key` มี `type="password"` `autocomplete="off"` และ `value` ว่าง,
    มี select `#ai-model` ที่ตัวเลือกเป็นรุ่นจาก `models` ต่อด้วย `other` และมีปุ่ม `#ai-save`, `#ai-test`, `#ai-clear`
  - กดบันทึกแล้วเรียก `admin.ai.save` ด้วยคีย์ที่กรอก จากนั้นช่อง `#ai-key` ต้องว่าง และสถานะต้องอัปเดตจากผลที่ได้
  - `key never leaves`: หลังบันทึก `sessionStorage` และ `document.body.innerHTML` ต้องไม่มีคีย์ ส่วนหน้าเว็บต้องไม่ใช้ `localStorage` (ตรวจ source)
  - กด "ลบคีย์" แล้วเปิด modal ยืนยัน เมื่อยืนยันจึงเรียก `admin.ai.clear` แต่ถ้ากดปิดต้องไม่เรียก
  - กด "ทดสอบการเชื่อมต่อ" แล้วแสดง `message` ใน `#ai-status` (role=status)
  - caps VIEWER เห็น "บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้" และไม่เรียก API
  - nav: `navFor(ADMIN)` มี `#/admin/ai` ต่อจาก `#/admin/audit`, `navFor(EXEC)` ไม่มี, `searchIndex(ADMIN)` ค้น "gemini" เจอ และ `capOf('#/admin/ai') === 'admin'`
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3: เขียน view และแก้ nav / app / คู่มือ**
  - คู่มือ: การ์ด `ตั้งค่า AI` (`href: '#/admin/ai'`) วางต่อจาก `ประวัติการใช้งาน` ใน `topics/admin.js` และเพิ่มชื่อนี้ในลำดับเดียวกันใน `HELP_TOPICS` admin `pages`
    เนื้อหาบอกว่าคีย์ใช้ร่วมกับ IRIS รายงาน AI ของ Claim Center และภาพรวมผู้บริหาร, กรอกได้อย่างเดียว, เว้นว่างไว้ = ใช้คีย์เดิม, ทดสอบหลังบันทึก
    และปรับเพดาน `IRIS_HOURLY_MAX` ได้ใน Script Properties
  - คู่มือ `docs/setup/07-BILL.md`: ในขั้น 2 ให้ตั้งจากหน้า "ตั้งค่า AI" ก่อน (Script Properties ยังใช้ได้)
    แก้ข้อควรรู้ "ไม่มีช่องกรอกคีย์ในหน้าเว็บ" เป็น "หน้าเว็บกรอกคีย์ได้เฉพาะผู้ดูแลระบบ และไม่แสดงคีย์กลับ"
    เพิ่มแถว `IRIS_HOURLY_MAX` (ค่าเริ่มต้น 20 ครั้งต่อชั่วโมง) และเพิ่มแถวในตาราง "ถ้าเกิดปัญหา" สำหรับ "ขอใช้ AI ถี่เกินไป"
- [ ] **Step 4:** `npm test` ต้องผ่าน รวม `help-content.test.js` ที่ตรวจว่าทุกหน้าในเมนูมีการ์ดในคู่มือ
- [ ] **Step 5: Commit** `feat(ai): admin page ตั้งค่า AI, menu entry, manual card and setup guide`

### Task 3: ย้ายตัวสร้าง Word ไปโมดูลกลาง และเพิ่มชนิดกราฟ

**Files:**
- Create: `web/js/report/docx.js` (ย้ายเนื้อหาทั้งหมดของ `web/js/bill/docx.js` มาที่นี่)
- Modify: `web/js/bill/docx.js` (เหลือแค่ re-export), `tests/web/bill-report.test.js` (static check ให้อ่าน `web/js/report/docx.js`)
- Test: `tests/web/report-docx.test.js`

**Interfaces:**
- Produces (จาก `web/js/report/docx.js`): `DOCX_URL`, `loadDocx()`, `_resetDocxLoader()`, `downloadBlob(blob, name)`,
  `chartConfig(spec)`, `renderChartPngs(specs) -> Promise<Array<{ section, caption, png: Uint8Array, dataUrl: string, width, height }>>`,
  และ `buildReportDocx(model, images, D) -> Promise<Blob>`
  - `bill/docx.js`: `export { DOCX_URL, loadDocx, _resetDocxLoader, downloadBlob, renderChartPngs, chartConfig as billChartConfig, buildReportDocx as buildBillDocx } from '../report/docx.js';`
  - spec ชนิดใหม่ใน `chartConfig`:
    - `type: 'group'` คือแท่งหลายชุด: `datasets: [{ label, data, color? }]`, `stacked?: boolean`, `unit?: string`
      ได้ Chart.js `type: 'bar'` ที่มี legend อยู่ด้านบน, stacked ทั้งสองแกนเมื่อ `stacked` และถ้า `unit === '%'` แกนค่าสูงสุด 100
    - `type: 'line'` คือเส้นหลายชุด ได้ `type: 'line'` ที่มี legend อยู่ด้านบน, `tension: 0.3` และค่า `null` ไม่ถูกวาด
    - สีเริ่มต้นของแต่ละชุดใช้ `PAL` ตามลำดับ
  - `buildReportDocx`: ถ้ามี `model.subtitle: string[]` ให้วางแต่ละบรรทัดกึ่งกลางใต้ชื่อเรื่อง (size 28, สี `555555`)
    ส่วน model ที่ไม่มี subtitle ต้องได้ผลเหมือนเดิม

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** `tests/web/report-docx.test.js`
  - `group config`: 2 datasets, legend แสดง, stacked และ `unit: '%'` ได้ `y.max === 100`
  - `line config`: ชนิด line, จำนวน dataset ถูก และ `spanGaps === false`
  - `subtitle`: ใช้ docx จำลองแบบเดียวกับเทสต์ `buildBillDocx` ใน `bill-report.test.js` แล้ว paragraph ลำดับที่ 2 และ 3 คือบรรทัด subtitle
  - `dataUrl`: `renderChartPngs` ที่ใช้ Chart จำลอง ต้องได้ `dataUrl` ขึ้นต้นด้วย `data:image/png`
  - `re-export`: `bill/docx.js` ส่งออกชื่อเดิมครบ และเป็นฟังก์ชันตัวเดียวกับใน `report/docx.js`
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3:** ย้ายโค้ด แล้วเพิ่ม 2 ชนิดกราฟ, `subtitle` และ `dataUrl` (ใช้ `canvas.toDataURL('image/png')` ตัวเดียวกับที่ทำ `png`)
- [ ] **Step 4:** `npm test` ต้องผ่าน และเทสต์ทุกตัวใน `bill-report.test.js` ต้องผ่านโดยไม่แก้ค่าที่คาดไว้ ยกเว้น path ใน static check
- [ ] **Step 5: Commit** `refactor(report): shared Word builder in report/docx.js; group and line charts, subtitle, dataUrl`

### Task 4: หลังบ้าน — `dashAnalysis` แกนกลาง และข้อมูลของ Claim Center

**Files:**
- Create: `gas/src/AiDash.js` (การตรวจ input, prompt, normalize, cache, ตัวนับ, audit), `gas/src/AiDashData.js` (ตัวคัดข้อมูลรายหน้า; task นี้เขียนเฉพาะ `bill`)
- Modify: `gas/src/Ai.js` (เพิ่มบรรทัดเดียวใน `aiErp_`: `if (p.kind === 'dashAnalysis') return dashAiErp_(p, ctx, svc);`), `scripts/dev-data.mjs` (`makeGeminiFake` JSON เพิ่มฟิลด์ของ dash)
- Test: `tests/gas/ai-dash.test.js`, `tests/gas/ai-dash-bill.test.js`

**Interfaces:**
- Produces:
  - `erp.ai` `{ kind: 'dashAnalysis', page, fy, month? }` → `{ result: IrisResult, model: string, asOf: string|null }`
  - `IrisResult = { summary: string, status: 'green'|'yellow'|'red', statusText: string, findings: Array<{ level: 'high'|'medium'|'low'|'info', title, detail, action }>, recommendations: string[], reportText: string[] }`
    โดยจำกัดความยาวที่ summary 1200, statusText 80, findings ไม่เกิน 6 รายการ (title 150, detail 600, action 400),
    recommendations ไม่เกิน 5 รายการ รายการละ 400 และ reportText ไม่เกิน 4 ย่อหน้า ย่อหน้าละ 1500
  - `IRIS_PAGES = ['bill', 'dmis', 'pp', 'ar-ipd', 'chart', 'inst']`, `IRIS_MONTH_PAGES = ['pp', 'chart']`
  - `IRIS_DATA_: { [page]: function (svc, ctx, fy, month) -> { usable: boolean, data: object, asOf: string|null } }`
    ใน `AiDashData.js` ซึ่ง task 8–12 เติม key ของหน้าตัวเอง ส่วน `dashAiErp_` ตอบ `INVALID_INPUT` ถ้าหน้านั้นยังไม่มีใน `IRIS_DATA_`
  - `IRIS_FY_: { [page]: function (svc, v) -> fy }` ซึ่ง `bill` ใช้ `billParseFy_` ส่วนตัว parse ที่รับอาร์กิวเมนต์เดียว
    (`dmisParseFy_`, `tlmParseFy_`, `ppSetFy_`) ให้ห่อเป็น `function (svc, v) { return X(v); }`
  - month: ถ้าไม่ส่ง หรือส่ง `''` แปลว่าทั้งปีงบ ถ้าส่งค่าอื่นกับหน้าที่ไม่อยู่ใน `IRIS_MONTH_PAGES` หรือค่าไม่ใช่ string ให้ตอบ `INVALID_INPUT`
    ส่วนรูปแบบของเดือนให้ตัวคัดข้อมูลของแต่ละหน้าตรวจเอง
  - `irisNormalize_(o) -> IrisResult | null`, `irisPrompt_(page, scope, payload) -> string`, `irisThrottle_(svc, ctx)`
  - `IRIS_PAGE_INFO_: { [page]: { name, about, units } }` (ถ้อยคำผู้สร้างเขียนเอง) โดย `bill.name = 'Claim Center — รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์'`
  - ข้อความใหม่: `IRIS_FEW = 'ข้อมูลของช่วงที่เลือกยังไม่พอให้ IRIS วิเคราะห์'`
  - cache key: `'ai:dash:' + page + ':' + fy + ':' + (month || 'all') + ':' + aiHash_(JSON.stringify(data))` เก็บ 1800 วินาที
  - ตัวนับ: `iris:cool:<username>` (10 วินาที) และ `iris:hour:<nowIso 13 ตัวแรก>` ซึ่งเพดานอ่านจาก `IRIS_HOURLY_MAX`
    (จำนวนเต็ม 1–1000 ถ้าไม่ใช่ใช้ 20) เมื่อใช้ครบได้ `CONFLICT` กับ `AI_TOO_OFTEN`
  - `irisDataBill_(svc, ctx, fy)`: ได้ `billAiData_(loaded.data)` บวก `pivot: { totalAmount, funds: [{ name, amount }] }`
    โดย `usable` = มี `smt.byMonth` อย่างน้อย 1 เดือน และ `fyReturned` เป็นปีเดียวกับที่ขอ ส่วน `asOf` = `data.timestamp || loaded.fetchedAt`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** `tests/gas/ai-dash.test.js` (setup แบบ `ai-exec.test.js`, fixture `billBody`)
  - `page whitelist`: `page` เป็น `'exec'`, `'__proto__'`, ค่าว่าง หรือไม่ใช่ string ต้องได้ `INVALID_INPUT` และไม่เรียก Gemini
  - `month only on pp and chart`: `page: 'bill', month: '2026-10'` ต้องได้ `INVALID_INPUT`
  - `no key first`: ไม่มีคีย์แล้วได้ `AI_NOKEY` และไม่ดึงข้อมูลต้นทาง (`fetchCalls` ว่าง)
  - `normalize`: เทียบกับ `execAiNormalize_` ใน `ai-exec.test.js` คือ status ผิดได้ `yellow`, level ผิดได้ `info`, จำกัดจำนวนรายการและความยาวตามด้านบน,
    key ที่ไม่รู้จักถูกทิ้ง และ summary ว่างได้ `null`
  - `bad JSON → AI_FAILED`, `429 → AI_BUSY`
  - `prompt`: มี `<DATA>` และ `</DATA>`, ใน data ไม่มี `<` ดิบ (ต้องเป็น `\u003c`), มีชื่อหน้า และมีคำสั่งให้ตอบ JSON โดยไม่ลงท้าย "ค่ะ"
  - `cache`: เรียก 2 ครั้งด้วยข้อมูลเดิม Gemini ถูกเรียกครั้งเดียว ครั้งที่ 2 ไม่นับโควตา และเปลี่ยนข้อมูลแล้วได้ key ใหม่
  - `own counter`: ตั้ง `IRIS_HOURLY_MAX` = `'2'` แล้วเรียก 3 ครั้ง (ข้อมูลต่างกัน, เลื่อนเวลาผ่าน 10 วินาที) ครั้งที่ 3 ต้องได้ `AI_TOO_OFTEN`
    แต่ `execAnalysis` ยังใช้ได้ และค่า `'abc'` หรือ `'0'` ต้องได้เพดาน 20
  - `cooldown`: ผู้ใช้เดิมเรียกห่างกันไม่ถึง 10 วินาที (คนละหน้า) ได้ `AI_TOO_OFTEN` แต่ถ้าครั้งที่ 2 ได้จาก cache ต้องไม่ติด cooldown
  - `audit`: มีแถว `view.reports` ที่ detail เป็น `{"kind":"dashAnalysis","page":"bill","fy":2570}` เมื่อสำเร็จเท่านั้น
    (ถ้ามี month ให้ต่อ `"month":"…"` ท้าย detail)
- [ ] **Step 2: เขียนเทสต์ที่ล้ม** `tests/gas/ai-dash-bill.test.js`
  - `bill data`: data มี `smt.summary.totalNet` เท่า fixture และมี `pivot.funds`
  - `fy mismatch`: ต้นทางตอบปีอื่นแล้วได้ `INVALID_INPUT` กับ `IRIS_FEW` และไม่เรียก Gemini
  - `prompt has no PII`: แทรกชื่อ `'สมชาย ทดสอบ'` และ `'HN 990000101'` ลงใน `quality` และ `pivotMap` ของ fixture แล้วข้อความเหล่านี้ต้องไม่อยู่ใน prompt
  - `dev fake`: `makeGeminiFake()` ใน JSON mode ต้องผ่าน `irisNormalize_` และยังผ่าน `execAiNormalize_` ด้วย
- [ ] **Step 3:** เขียน `AiDash.js` และ `AiDashData.js`, แก้ `aiErp_` และเพิ่มฟิลด์ `summary`, `status`, `statusText`, `findings`, `recommendations`, `reportText`
  (ข้อความขึ้นต้น `[ตัวอย่างจากระบบทดลอง]`) ใน JSON ของ `makeGeminiFake`
  ลำดับใน `dashAiErp_`: ตรวจ page → ตรวจ month → parse fy → `geminiKey_` → ดึงข้อมูล → `usable` → cache → `irisThrottle_` → `geminiCall_(svc, prompt, { temperature: 0.2, maxOutputTokens: 8192, responseMimeType: 'application/json' })` → normalize → cache → audit
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5: Commit** `feat(iris): erp.ai dashAnalysis core with its own counter, and the Claim Center data`

### Task 5: หน้าเว็บ — การ์ด IRIS, model ของรายงาน และข้อความสำหรับคัดลอก

**Files:**
- Create: `web/js/iris/card.js`, `web/js/iris/report.js`
- Modify: `tests/web/icons.test.js` (เพิ่มไฟล์ `.js` ใน `web/js/iris/` และ `web/js/iris/pages/` ลงรายการไฟล์ที่ตรวจ โดยกรองเฉพาะ `.js` เพราะ `iris/` มีโฟลเดอร์ย่อย)
- Test: `tests/web/iris-card.test.js`, `tests/web/iris-report.test.js`

**Interfaces:**
- Consumes: `AI_STATUS`, `AI_LEVEL` จาก `web/js/exec/ai.js`, `fmtDateTimeBE`
- Produces (`card.js`):
  - `IRIS_TEXT = { button: 'น้อง IRIS วิเคราะห์ข้อมูล', report: 'สร้างรายงาน', login: 'เข้าสู่ระบบเพื่อใช้ IRIS', busy: 'น้อง IRIS กำลังวิเคราะห์ข้อมูลอยู่ค่ะ… (อาจใช้เวลา 10–40 วินาที)', done: 'น้อง IRIS วิเคราะห์ให้แล้วค่ะ', disclaimer: 'ผลการวิเคราะห์นี้สร้างโดย AI — กรุณาตรวจตัวเลขกับแดชบอร์ดก่อนใช้', filterNote: 'วิเคราะห์ตามปีงบที่เลือก ไม่รวมตัวกรองอื่นที่ตั้งไว้', copy: 'คัดลอกข้อความ', copyOk: 'คัดลอกแล้ว', copyFail: 'คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกเอง', settings: 'ไปหน้าตั้งค่า AI', close: 'ปิด' }`
  - `irisActionsHtml({ loggedIn, returnTo }) -> html` ถ้าเข้าสู่ระบบแล้วได้ปุ่ม `#iris-go` (มี `<img src="img/iris/iris-small.svg" alt="">`) และ `#iris-report` (มี `data-lucide="file-text"`)
    ถ้ายังไม่เข้าสู่ระบบได้ลิงก์ `#/login?returnTo=<encoded>`
  - `irisCardHtml(res, { at, scopeLabel, asOfText, filterNote }) -> html` มีหัว `iris.svg` + `IRIS_TEXT.done`, ป้ายสถานะ, summary, findings (ป้ายจาก `AI_LEVEL`, action ขึ้นต้น "แนะนำ:"),
    recommendations แบบ `<ol>` และบรรทัด meta `รุ่น … · วิเคราะห์เมื่อ … · <asOfText> · <scopeLabel>`
    (`asOfText` มาจาก adapter เพื่อให้ตรงกับบรรทัดของหน้า ถ้าว่างให้ใช้ `'ข้อมูล ณ ' + fmtDateTimeBE(res.asOf)` แทน และถ้าไม่มีทั้งคู่ให้ละส่วนนี้)
    ถ้ามี filterNote ให้แสดงด้วย จากนั้นต่อด้วย disclaimer และปุ่ม `[data-iris-copy]` กับ `[data-iris-close]`
- Produces (`report.js`):
  - `IRIS_TABLE_MAX = 30`
  - `irisChart({ id, title, type, labels, datasets, stacked?, unit? }) -> ChartSpec` เติมค่า `width: 1000, height: 500, docWidth: 600, section: 2, caption: title`
  - `PageReport = { title: string, shortName: string, tiles: Array<{ label, value, sub }>, charts: ChartSpec[], tables: Array<{ title, columns: string[], rows: string[][], moreHref: string }> }`
    โดยทุกค่าในตารางเป็น string ที่จัดรูปแบบแล้ว ส่วน `shortName` เป็นชื่อสั้นในชื่อไฟล์ (bill `ClaimCenter`, dmis `DMIS`, pp `PPClaim`, ar-ipd `ลูกหนี้IPD`, chart `ชาร์ตIP`, inst `อุปกรณ์`)
  - `buildIrisReport({ page, scopeLabel, asOfText, nowIso, filterNote, iris, irisError }) -> ReportModel`
    โดย `page` คือ PageReport, `iris` คือ `{ result, model } | null` และ `irisError` เป็น string
  - `ReportModel = { title, subtitle: string[], summary: string[], irisMissing: string, tiles, charts, tables (ตัดแล้ว + note), findings, recommendations, disclaimer, fileName }`
    - `subtitle` = `['โรงพยาบาลเสลภูมิ', 'ข้อมูล ณ … · จัดทำเมื่อ … น. · บทวิเคราะห์โดย น้อง IRIS']` และถ้ามี filterNote ให้เป็นบรรทัดที่ 3
    - `fileName` = `'รายงาน_' + page.shortName + '_' + scopeLabel + '.docx'` โดยลบช่องว่าง `·` และอักขระ `/ \ : * ? " < > |` ออก
      (เช่น `รายงาน_ClaimCenter_ปีงบ2570.docx` ตามแบบ)
    - `irisMissing` = `'ยังไม่มีคำบรรยายจาก IRIS: ' + irisError` เมื่อไม่มีผล
  - `reportDocxModel(rm) -> { title, subtitle, sections, notes: [], footer: [disclaimer] }` มี section ตามลำดับ
    `1. บทสรุป` (ย่อหน้า), `2. ตัวชี้วัดหลัก` (ตาราง รายการ / ค่า / หมายเหตุ), `3. กราฟ` (ไม่มีย่อหน้า),
    `4.x <ชื่อตาราง>` ทีละตาราง และ `5. ข้อสังเกตและข้อเสนอแนะ`
  - `reportPreviewHtml(rm, images) -> html` ใช้หัวข้อเดียวกับ docx และแสดงภาพด้วย `<img src="${dataUrl}" alt="${caption}">`
    ถ้า `images` ว่างแต่มีกราฟ ให้แสดง `'ไม่มีกราฟ (โหลดตัววาดกราฟไม่สำเร็จ)'`
  - `reportPlainText(rm) -> string` ได้หัวรายงาน 3 บรรทัด (title + subtitle), บรรทัดว่าง, `บทสรุป` + ย่อหน้า, `ตัวชี้วัดหลัก` เป็น `• label: value (sub)`,
    `ข้อสังเกต` เป็น `• [ระดับ] title — detail แนะนำ: action`, `ข้อเสนอแนะ` เป็น `1. …` และต่อด้วย disclaimer
    ห้ามมีตาราง กราฟ `|`, `#`, `**` และอีโมจิ

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**
  - `iris-card.test.js`:
    - payload `<img src=x onerror=alert(1)>` ในทุกช่องต้องไม่กลายเป็น tag
    - status หรือ level ที่ไม่รู้จักต้องเป็น yellow หรือ info
    - ไม่ล็อกอินต้องได้ลิงก์ login พร้อม returnTo ส่วนล็อกอินแล้วได้ 2 ปุ่ม
    - ไอคอนที่อ้างใน source ต้องมีจริง (แบบ `icons used by the view exist`)
    - `IRIS_TEXT.busy` และ `done` ลงท้ายประโยคด้วย "ค่ะ"
  - `iris-report.test.js` ใช้ PageReport สมมติที่มี 2 tiles, 1 กราฟ และตาราง 45 แถว
    - ตารางถูกตัดที่ 30 แถว พร้อม `'แสดง 30 จาก 45 แถว ดูทั้งหมดในหน้า …'`
    - เมื่อมี IRIS: section ของ docx เรียงครบ 5 หมวด
    - เมื่อไม่มี IRIS: `irisMissing` อยู่ทั้งใน section 1 และ 5 แต่ section 2–4 ยังครบ
    - `reportPlainText` ไม่มีแถวตารางใดเลย (ทดสอบด้วยค่า cell พิเศษ `'CELL-ONLY-42'`), ไม่มี caption ของกราฟ และไม่มี `|` `**` `#` หรืออักขระอีโมจิ (`/\p{Extended_Pictographic}/u`)
    - มีบรรทัด `• label: value` และมี filterNote เมื่อส่งมา
    - `fileName` ไม่มี `/ \ : * ? " < > |`
    - `reportPreviewHtml` escape ทุกค่า และไม่มีภาพแล้วมีหมายเหตุ
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3:** เขียน `card.js` และ `report.js` (pure ทั้งคู่ ห้ามแตะ DOM หรือ API)
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5: Commit** `feat(iris): IRIS card markup, report model, Word model and plain text for copying`

### Task 6: หน้าเว็บ — ตัวควบคุมปุ่ม หน้าต่างรายงาน PDF/Word/คัดลอก, CSS และไอคอน IRIS

**Files:**
- Create: `web/js/iris/controller.js`, `web/img/iris/iris.svg`, `web/img/iris/iris-small.svg`
  (`git checkout irc-help-chatbot -- web/img/iris/iris.svg web/img/iris/iris-small.svg` ต้องได้ blob `4d06bf6` และ `82cd974`)
- Modify: `web/css/app.css` (การ์ด IRIS, หน้าต่างรายงาน, `@media print` สำหรับ `body.iris-printing`)
- Test: `tests/web/iris-controller.test.js`

**Interfaces:**
- Consumes: Task 3 (`loadDocx`, `renderChartPngs`, `buildReportDocx`, `downloadBlob`), Task 5 ทั้งหมด, `api`, `getSession`, `hasCap`
- Produces:
  - `mountIris(root, adapter) -> { scopeChanged(): void }`
  - `IrisAdapter = { page: string, href: string, params(): { fy, month? } | null, scopeLabel(): string, asOfText(): string, filterNote(): string, report(): PageReport | null }`
    โดย `params()` ได้ `null` เมื่อหน้ายังโหลดข้อมูลไม่เสร็จ ทำให้ปุ่มกดไม่ได้ (`disabled`)
  - การวางในหน้า: ปุ่มต่อท้าย `.phead-actions` (สร้างให้ถ้า `.phead` ยังไม่มี) และการ์ด `#iris-card` วางต่อจาก `.phead`
  - การจำผล: ใช้ `JSON.stringify(params())` เป็น key ถ้า key เปลี่ยน (`scopeChanged()` หรือเปลี่ยนระหว่างรอ) ให้ทิ้งผลเดิมและซ่อนการ์ด
  - หน้าต่างรายงาน: `div.iris-report-overlay[role=dialog][aria-modal=true]` อยู่ใต้ `document.body`
    มีแถบปุ่ม `.iris-report-bar` ซึ่งมี `#iris-word`, `#iris-pdf`, `#iris-copy`, `#iris-close` และข้อความ `เลือก "บันทึกเป็น PDF" ในหน้าต่างพิมพ์`
    ส่วนเนื้อหาอยู่ใน `.iris-report` กด Esc เพื่อปิด และตอนเปิดให้ focus ที่หัวรายงาน
  - ขั้นของปุ่มสร้างรายงาน:
    1. ถ้าไม่มีผลของ params ปัจจุบัน ให้เรียก IRIS ก่อน (error ไม่หยุดขั้นถัดไป แต่เก็บข้อความไว้เป็น `irisError`)
    2. `rm = buildIrisReport({ page: adapter.report(), scopeLabel: adapter.scopeLabel(), asOfText: adapter.asOfText(), nowIso: new Date().toISOString(), filterNote: adapter.filterNote(), iris, irisError })`
    3. `images = await renderChartPngs(rm.charts)` ถ้า throw (ไม่มี Chart.js) ให้ได้ `[]`
    4. เปิดหน้าต่าง
  - Word: `buildReportDocx(reportDocxModel(rm), images, await loadDocx())` แล้ว `downloadBlob(blob, rm.fileName)`
  - PDF: `document.body.classList.add('iris-printing')`, เรียก `globalThis.print()` แล้วเอา class ออกใน `finally`
  - error ของ API ที่เป็น `AI_NOKEY` เมื่อผู้ใช้มี cap `admin` ให้ต่อลิงก์ `#/admin/ai` (`IRIS_TEXT.settings`) ท้ายข้อความ
  - CSS print: เมื่ออยู่ใน `body.iris-printing` ให้ซ่อนทุกลูกของ body ยกเว้น overlay และซ่อน `.iris-report-bar`
    ให้ overlay เป็น `position: static` และใส่ `break-inside: avoid` ให้ `img` กับ `tr`
    รวมถึง `@page { size: A4 portrait; margin: 15mm; }`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** `tests/web/iris-controller.test.js` (ใช้ `installDom` และหน้าทดสอบที่มี `pageHead` กับ adapter สมมติ)
  - `logged out`: เห็นลิงก์ login และไม่มีปุ่ม
  - `disabled until data`: ถ้า `params()` เป็น null ปุ่มต้อง disabled
  - `analyze`: กดแล้วเรียก `erp.ai` ด้วย `{ kind: 'dashAnalysis', page, fy }` ครั้งเดียว, ระหว่างรอ `#iris-status` เป็น `IRIS_TEXT.busy` และเมื่อเสร็จการ์ดแสดง
  - `double click`: กด 2 ครั้งระหว่างรอ เรียก API ครั้งเดียว
  - `stale mount`: เรียก mount ใหม่ก่อนผลแรกกลับ ผลแรกต้องไม่ถูกเขียนลงหน้า
  - `stale result is never reused`: วิเคราะห์ด้วย `month: ''` แล้วเปลี่ยน params เป็น `month: '2026-11'` และเรียก `scopeChanged()` การ์ดต้องซ่อน
    และเมื่อกดสร้างรายงานต้องเรียก API ใหม่ด้วย `month: '2026-11'`
  - `report reuses result`: เมื่อ params เดิม การกดสร้างรายงานหลังวิเคราะห์แล้วต้องไม่เรียก API ซ้ำ
  - `report without IRIS`: API ล้มด้วย `AI_BUSY` แล้วหน้าต่างรายงานยังเปิด และมีข้อความ `ยังไม่มีคำบรรยายจาก IRIS: …`
  - `no Chart.js`: ไม่มี `globalThis.Chart` แล้วรายงานเปิดได้ พร้อมหมายเหตุไม่มีกราฟ
  - `docx load fails`: `loadDocx` reject แล้ว `#iris-report-status` แสดงข้อความไทยของ loader และปุ่มกดได้อีก
  - `pdf`: กด `#iris-pdf` แล้วเรียก `globalThis.print` ครั้งเดียว ขณะเรียก body มี class `iris-printing` และหลังจากนั้นไม่มี
  - `copy`: `navigator.clipboard.writeText` ได้รับ `reportPlainText(rm)`, ถ้า clipboard ไม่มีให้ได้ `IRIS_TEXT.copyFail` และปุ่มคัดลอกบนการ์ดก็ใช้ข้อความชุดเดียวกัน
  - `nokey admin link`: caps ADMIN กับ `AI_NOKEY` มีลิงก์ `#/admin/ai` ส่วน caps VIEWER ไม่มี
  - `esc closes`: กด Esc แล้วหน้าต่างหาย
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3:** เขียน controller และ CSS แล้ว checkout ไฟล์ไอคอน
  การ์ดและหน้าต่างใช้สีและตัวแปรเดิมของ `app.css` (`--brand`, `--line`, `--surface`) ส่วนหน้าต่างรายงานพื้นขาวกว้างไม่เกิน 900px ให้อ่านเหมือนกระดาษ A4
- [ ] **Step 4:** `npm test` ต้องผ่าน
- [ ] **Step 5: Commit** `feat(iris): buttons, report window with Word, PDF and copy; print stylesheet; IRIS icons`

### Task 7: Claim Center — ตัวต่อ การวางปุ่ม คู่มือ และ README

**Files:**
- Create: `web/js/iris/pages/bill.js`
- Modify: `web/js/views/bill-dashboard.js`, `web/js/help/topics/start.js` (การ์ดใหม่), `web/js/help/menu.js` (pages ของ `start`), `web/js/help/topics/bill.js` (note ในการ์ดแดชบอร์ด), `README.md`
- Test: `tests/web/iris-pages-bill.test.js`

**Interfaces:**
- Consumes: `billHeroTiles`, `billSmtSeries`, `billFyNote` (`bill/model.js`), `billFundSummary`, `BILL_GROUP_LABEL` (`bill/summary.js`), `irisChart`, `mountIris`
- Produces:
  - `billIrisReport(d) -> PageReport`
    - title: `'รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์'`
    - tiles มาจาก `billHeroTiles(d)` 7 ใบ (`{ label, value, sub }`)
    - charts มี 1 กราฟ: `line` ชื่อ `'แนวโน้ม SMT รายเดือน'` มี 4 ชุด (ยอดรวม, ชะลอ, หักชำระ, คงเหลือ)
    - tables มี 1 ตาราง: `'สรุปการชดเชยตามรายกองทุน'` คอลัมน์ `['กองทุน', 'ชื่อกองทุน', 'กลุ่ม', 'ยอด (บาท)', 'ที่มา', 'สัดส่วน (%)']` และ `moreHref: '#/bill'`
  - ใน `bill-dashboard.js`: `mountIris(root, { page: 'bill', href: '#/bill', params: () => (current ? { fy } : null), scopeLabel: () => 'ปีงบ ' + fy, asOfText, filterNote: () => '', report: () => billIrisReport(current) })`
    เรียกหลัง `root.innerHTML` ของ mount ส่วน `asOfText` อ่านจาก `#bill-asof`
  - การ์ดคู่มือใหม่ใน `start` ชื่อ `'น้อง IRIS วิเคราะห์ข้อมูลและสร้างรายงาน'` (`href: null`) วางท้ายหัวข้อ
    อธิบาย 2 ปุ่ม, ต้องเข้าสู่ระบบ, Word / PDF / คัดลอกข้อความ, เดือนที่เลือกใน PP และชาร์ต IP,
    ตัวกรองอื่นไม่นำมาใช้ และต้องตรวจตัวเลขก่อนส่งต่อ

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** `tests/web/iris-pages-bill.test.js` (fixture แบบ `tests/web/bill-fund-summary.test.js`)
  - tiles 7 ใบ และ label ตรงกับ `billHeroTiles`
  - ค่าในกราฟเท่ากับ `billSmtSeries`
  - ตารางมีแถวเท่าจำนวน `billFundSummary` และยอดในแถวแรกเป็น `fmtBaht` ของการ์ดแรก
  - mount ด้วย `installDom` แล้วมีปุ่ม IRIS ใน `.phead-actions` หลังข้อมูลโหลด
  - เปิด `#/bill` ตอนไม่ล็อกอินแล้วเห็นลิงก์ login และหน้าเดิมยังทำงานครบ (เทสต์เดิมของ bill ต้องผ่าน)
- [ ] **Step 2:** รันแล้วต้องล้ม
- [ ] **Step 3:** เขียนตัวต่อและวางปุ่ม แล้วเพิ่มการ์ดคู่มือ (`pages` ของ `start` ใน `menu.js` ต้องตรงลำดับ)
  เพิ่ม note ในการ์ดแดชบอร์ดของ `bill.js` และใน README บรรทัดที่บอกว่ามีข้อมูลสมมติใน dev server ให้เพิ่ม "และผลของ IRIS"
- [ ] **Step 4:** `npm test` ต้องผ่าน แล้ว `npm run dev` และเปิด `http://127.0.0.1:5173/#/bill` ด้วย `admin` / `123456`
  ต้องได้การ์ด IRIS ที่ขึ้นต้น `[ตัวอย่างจากระบบทดลอง]` หน้าต่างรายงานมีกราฟ 1 รูปและตาราง 1 ตาราง และดาวน์โหลด Word ได้
- [ ] **Step 5: Commit** `feat(iris): IRIS and report buttons on the Claim Center dashboard; manual card`

**จุดแบ่ง PR แรก:** หยุดที่นี่ แล้วรายงานเจ้าของให้ลองใช้ Claim Center ก่อน (ห้าม push จนกว่าเจ้าของสั่ง)

---

## PR ที่สอง: อีก 5 แดชบอร์ด (Task 8–12)

ทุก task ในส่วนนี้ทำตามแบบเดียวกัน คือ
1. เขียนเทสต์หลังบ้าน `tests/gas/ai-dash-<page>.test.js` และเทสต์หน้าเว็บ `tests/web/iris-pages-<page>.test.js`
2. เติม `IRIS_DATA_[page]` กับ `IRIS_FY_[page]` และ `IRIS_PAGE_INFO_[page]`
3. เขียน `web/js/iris/pages/<page>.js` แล้ววาง `mountIris` ใน view ของหน้านั้น
4. เพิ่ม note เรื่อง IRIS ในการ์ดแดชบอร์ดของหัวข้อคู่มือหน้านั้น
5. `npm test` ต้องผ่าน, ลองบน dev server แล้ว commit

ทุกหน้าต้องมีเทสต์ `prompt has no PII` ที่ใช้ข้อมูลสมมติฝังชื่อคนหรือ HN (`AR_PII` / `PP_PII` จาก `tests/helpers/`) แล้วยืนยันว่าข้อมูลนั้นไม่อยู่ใน prompt
`asOfText()` ของ adapter อ่านข้อความจากบรรทัด "ข้อมูล ณ" ของหน้านั้น (`#ar-asof`, `#pp-asof`, `#inst-asof`) ถ้าหน้าไม่มีบรรทัดนี้ (DMIS, ชาร์ต IP) ให้ได้ `''`
ส่วน `shortName` ของแต่ละหน้าดูใน Task 5

แต่ละ task (8–12) ใช้ checkbox ชุดนี้:
- [ ] เทสต์หลังบ้านและหน้าเว็บของหน้านั้น (รันแล้วต้องล้ม)
- [ ] ตัวคัดข้อมูล, ตัวต่อ, การวางปุ่ม และ note ในคู่มือ
- [ ] `npm test` ผ่าน และลองหน้านั้นบน `npm run dev`
- [ ] Commit

### Task 8: Seamless For DMIS (`#/dmis`)

**Files:** แก้ `gas/src/AiDashData.js`, สร้าง `web/js/iris/pages/dmis.js`, แก้ `web/js/views/dmis-funds.js` และ `web/js/help/topics/dmis.js` · Test: `tests/gas/ai-dash-dmis.test.js`, `tests/web/iris-pages-dmis.test.js`

**Interfaces:**
- `IRIS_FY_.dmis = dmisParseFy_`
- `irisDataDmis_(svc, ctx, fy)`:
  - cards มาจาก `dmisFunds_({ fy }, ctx, svc).cards` โดยเก็บเฉพาะ `code, name, hasData, repCount, itemCount, claim, pay, deny, pct, openCount, openAmount, recovered`
  - `tlm` = ค่าใน `tlmSummary_({ fy }, ctx, svc).stats` เฉพาะ key ชั้นบนที่เป็นตัวเลขจริง ถ้าโหลดไม่ได้ให้เป็น `null` และ data มี `tlmMissing: true`
  - `usable` = มีการ์ดใดการ์ดหนึ่งที่ `hasData` เป็นจริง
- `dmisIrisReport(data, tlm, tlmError) -> PageReport` สร้างจาก `buildFundCards(data, ['view.summary'], { filter: 'all', q: '', tlm, tlmError })`
  - title: `'Seamless For DMIS'`
  - tiles จากการ์ด OVERVIEW: เรียกเก็บ, ชดเชย, อัตราชดเชย, ค้างแก้ (`n รายการ · ฿x`) และได้คืน
  - chart `group` ชื่อ `'ยอดเรียกเก็บเทียบยอดชดเชย แยกตามกองทุน'` ใช้การ์ดที่มีข้อมูลทุกใบยกเว้น OVERVIEW
  - ตาราง `'รายกองทุน'` คอลัมน์ `['รหัส', 'กองทุน', 'เรียกเก็บ', 'ชดเชย', 'ไม่ชดเชย', 'อัตราชดเชย (%)', 'รายการค้างแก้']` (ค่าที่ไม่มีให้เป็น `—`) และ `moreHref: '#/dmis'`
- view: `params()` ได้ `{ fy }` หลัง `dmis.funds` โหลดแล้ว
  ส่วน `filterNote()` ได้ `IRIS_TEXT.filterNote` เมื่อช่องค้นหาไม่ว่างหรือปุ่มกรองไม่ใช่ `all`
- เทสต์ที่ต้องมีเพิ่ม: การ์ด OVERVIEW ไม่อยู่ในกราฟ, ตารางไม่ถูกกรองตามช่องค้นหา และ tlm โหลดไม่ได้แล้ว IRIS ยังวิเคราะห์ได้
- Commit: `feat(iris): DMIS fund overview`

### Task 9: ลูกหนี้ IPD (`#/ar`)

**Files:** แก้ `gas/src/AiDashData.js`, สร้าง `web/js/iris/pages/ar-ipd.js`, แก้ `web/js/views/ar-dashboard.js` และ `web/js/help/topics/ar-ipd.js` · Test: `tests/gas/ai-dash-ar.test.js`, `tests/web/iris-pages-ar.test.js`

**ก่อนเริ่ม:** ถ้า branch `irc-import-hub` merge เข้า `origin/main` แล้ว ให้ตรวจว่ารูปแบบผลของ `arData_` (ฟิลด์ `fn, db, cp, pd, ou, md, st, ag, cl`) ยังเหมือนเดิม
ถ้าเปลี่ยน ให้หยุดแล้วรายงาน

**Interfaces:**
- `IRIS_FY_['ar-ipd']` รับ `'all'` หรือปีงบตาม `tlmParseFy_`
- หลังบ้านต้องมี port ที่ได้ผลเท่ากับฝั่งเว็บ:
  - `irisArMonthNorm_(s)` = `arMonthNorm`
  - `irisArFyOf_(md)` = `arFyOf`
  - `irisArAgg_(rows, key, limit)` = `arAgg` (เรียงตาม `ou` มากไปน้อย, limit 0 = ทั้งหมด)
  - `irisArTotals_(rows)` = `arTotals`
- `irisDataAr_(svc, ctx, fy)`:
  - เอา rows ของ `arData_({}, ctx, svc)` มาทำ month norm แล้วกรองตาม fy (`'all'` ไม่กรอง)
  - data = `{ totals, byGroup: agg('fn', 10), byAge: agg('ag') เรียงตาม AGE_ORDER, byClaim: agg('cl', 10), byMonth: agg('md') เรียงตามเดือน }`
    โดย `AGE_ORDER = ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี']`
  - `usable` = มีอย่างน้อย 1 แถว และ `asOf` = `data.asOf`
- `arIrisReport(rows) -> PageReport` (rows ที่ผ่าน `arApplyFilters(rows, { fy })` เท่านั้น)
  - title: `'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยใน (IPD)'`
  - tiles 4 ใบตามชื่อใน `arTiles` แต่ `sub` เป็นข้อความล้วน `'คิดเป็น x% ของ…'`
  - charts: `group` 'กลุ่มสิทธิ (Top 10)' 4 ชุด, `hbar` 'อัตราจัดเก็บตามกลุ่มสิทธิ (%)', `bar` 'ยอดคงเหลือแยกตามช่วงอายุหนี้', `bar` 'ยอดคงเหลือตามสถานะการเคลม (Top 10)' และ `line` 'แนวโน้มรายเดือน'
  - ตาราง `'ตารางสรุปรายกลุ่มสิทธิ'` จาก `arFundTable(rows)` ที่มีแถวรวมต่อท้าย และ `moreHref: '#/ar'`
- view:
  - `params()` = `{ fy: fyEl.value === '' ? 'all' : Number(fyEl.value) }`
  - `scopeLabel()` = `'ทุกปีงบ (สะสม)'` หรือ `fyLabel(fy)`
  - `filterNote()` แสดงเมื่อตัวกรองใดใน 5 ตัวไม่ว่าง
  - เปลี่ยน `#a-fy` แล้วเรียก `scopeChanged()`
- เทสต์ที่ต้องมีเพิ่ม:
  - `parity`: ใช้ rows ชุดเดียวกันที่มีเดือนผสมแบบ `04/2567`, `10/2025`, `12/1899` และค่าว่าง แล้ว `irisArTotals_` / `irisArAgg_` ต้องเท่ากับ `arTotals` / `arAgg` ทั้งแบบ fy 2569, 2570 และ `all`
  - `fy all`: ยอดรวมเท่ากับทุกแถว
  - `filters ignored`: ตั้ง `#a-fn` แล้ว `report()` ยังใช้ทุกกลุ่มของปีงบนั้น และ filterNote แสดง
- Commit: `feat(iris): AR IPD dashboard, following its own fiscal-year select`

### Task 10: ติดตามชาร์ต IP (`#/chart`)

**Files:** แก้ `gas/src/AiDashData.js`, สร้าง `web/js/iris/pages/chart.js`, แก้ `web/js/views/chart-dashboard.js` และ `web/js/help/topics/chart.js` · Test: `tests/gas/ai-dash-chart.test.js`, `tests/web/iris-pages-chart.test.js`

**Interfaces:**
- `IRIS_FY_.chart = tlmParseFy_`
- `irisDataChart_(svc, ctx, fy, month)`:
  - `s = chartSummary_({ fy }, ctx, svc)`
  - ถ้ามี month ที่ไม่อยู่ใน `s.months` ให้ตอบ `INVALID_INPUT`
  - data = `{ stat: month ? s.monthly[month] : s.overall, months: month ? [month] : s.months, monthly: เฉพาะเดือนเหล่านั้น }`
  - `usable` = `stat.patients > 0`
- `chartIrisReport(s, month) -> PageReport` โดย `month` เป็น `'all'` หรือชื่อเดือน
  - title: `'ติดตามชาร์ต IP'`
  - tiles จาก `chartKpiTiles`
  - charts: `group` stacked 'ส่งชาร์ตรายเดือน', `doughnut` 'ส่งทันเวลา / ชาร์ตช้า', `group` stacked unit `%` 'สัดส่วนส่งทันเวลารายเดือน (%)' และ `bar` 'จำนวนวันที่เกินกำหนด'
  - ตาราง `'รายเดือน'` คอลัมน์ `['เดือน', 'ส่งแล้ว', 'รอส่ง', 'ค้างส่ง', 'ส่งทันเวลา (%)']` จาก `chartMonthSeries`
- view:
  - `params()` = `{ fy }` เมื่อเลือก `all` หรือ `{ fy, month }` เมื่อเลือกเดือน
  - `scopeLabel()` = `'ปีงบ <fy>'` หรือ `'ปีงบ <fy> · เดือน <month>'`
  - เปลี่ยน `#c-month` แล้วเรียก `scopeChanged()`
- เทสต์ที่ต้องมีเพิ่ม: เดือนที่ไม่อยู่ในรายการได้ `INVALID_INPUT`, แต่ละเดือนมี cache key คนละตัว และรายงานรายเดือนมีกราฟของเดือนนั้นเท่านั้น
- Commit: `feat(iris): chart IP tracking, by the selected month`

### Task 11: อุปกรณ์/อวัยวะเทียม (`#/inst`)

**Files:** แก้ `gas/src/AiDashData.js`, สร้าง `web/js/iris/pages/inst.js`, แก้ `web/js/views/inst-dashboard.js` และ `web/js/help/topics/inst.js` · Test: `tests/gas/ai-dash-inst.test.js`, `tests/web/iris-pages-inst.test.js`

**Interfaces:**
- `IRIS_FY_.inst = () => 'all'` (ไม่สน fy ที่ส่งมา)
- `irisDataInst_(svc, ctx)`:
  - ใช้ `instDashLoad_(svc).summary` โดยเก็บ `opCount, opComp, ipCount, ipComp, monthly, topOpComp, topIpComp, topOpUsage, topIpUsage`
  - `usable` = summary ไม่เป็น null และ `asOf` = `fetchedAt`
- `instIrisReport(s) -> PageReport`
  - title: `'อุปกรณ์/อวัยวะเทียม'`
  - tiles จาก `instDashTiles`
  - charts: `group` 'แนวโน้มยอดชดเชยรายเดือน OP / IP' และ `hbar` อีก 4 กราฟตาม `TOPS` ใน view (ชื่อเต็มของรายการใช้ `instShortLabel`)
  - ตาราง `'รายเดือน'` คอลัมน์ `['เดือน', 'OP ชดเชย (บาท)', 'IP ชดเชย (บาท)']`
- view: `params()` = `{ fy: 'all' }` หลังโหลด ส่วน `scopeLabel()` = `'ข้อมูลล่าสุดจากระบบอุปกรณ์'`
  และปุ่ม "รีเฟรช" เดิมยังอยู่ใน `.phead-actions` หน้าปุ่ม IRIS
- เทสต์ที่ต้องมีเพิ่ม: ส่ง fy ใดก็ได้ cache key เดียวกัน และรายการ top ที่ว่างไม่ถูกวาดเป็นกราฟ
- Commit: `feat(iris): equipment dashboard`

### Task 12: PP Claim (`#/pp`)

**ก่อนเริ่ม:** รัน `git fetch origin` แล้วตรวจว่า branch `irc-pp-hosxp` merge เข้า `origin/main` แล้วหรือยัง
- ถ้า merge แล้ว ให้ rebase branch นี้บน `origin/main` ก่อน (ห้ามแตะ `main` ในเครื่อง) แล้วเขียนตามผลของ `ppDashboard_` ฉบับใหม่
- ถ้ายังไม่ merge ให้เขียนตามผลปัจจุบัน แล้วจดใน ledger ว่าต้องตรวจซ้ำหลัง merge

**Files:** แก้ `gas/src/AiDashData.js`, สร้าง `web/js/iris/pages/pp.js`, แก้ `web/js/views/pp-dashboard.js` และ `web/js/help/topics/pp.js` · Test: `tests/gas/ai-dash-pp.test.js`, `tests/web/iris-pages-pp.test.js`

**Interfaces:**
- `IRIS_FY_.pp = ppSetFy_` และ month ตรวจด้วย `ppParseMonth_`
- `irisDataPp_(svc, ctx, fy, month)`:
  - `d = ppDashboard_({ fy, month }, ctx, svc)` ถ้า `d.empty` ได้ `usable: false`
  - data = `{ cards, months, funds: [{ fund, count, people, expected, paid, outstanding, recovery, alertLevel }], services: 10 อันดับตาม expected [{ service, price, count, rate, expected, paid }] }`
  - ห้ามส่ง `syncedBy`, `lastRun` และข้อความ `reasons` ส่วน `asOf` = `d.syncedAt`
- `ppIrisReport(m, month) -> PageReport` โดย `m` มาจาก `dashboardModel`
  - title: `'PP Claim'`
  - tiles จาก `m.cards` (`sub` = unit)
  - chart `group` 'รายเดือน (มูลค่าตามสิทธิ / PP(AI) ที่ได้รับ)' ใช้เดือนเดียวกับที่หน้าแสดง
  - ตาราง 'รายกองทุน' (คอลัมน์ตามหน้า แต่ Executive Alert ใช้ `alertCell(...).text`) และ 'PP(AI) รายบริการ'
  - ห้ามมีคำว่า "SMT PP" (ตาม `tests/web/pp-dashboard.test.js`)
- view:
  - `params()` = `{ fy }` หรือ `{ fy, month }` ตาม `#pp-month` หลัง `load()` เสร็จ
  - `scopeLabel()` = `'ปีงบ <fy>'` หรือ `'ปีงบ <fy> · เดือน ' + monthLabelBE(month)`
  - เปลี่ยนเดือนแล้วเรียก `scopeChanged()`
  - ปุ่ม IRIS ต่อจากตัวเลือกเดือนใน `.phead-actions`
- เทสต์ที่ต้องมีเพิ่ม: `syncedBy: 'สมชาย ทดสอบ'` ต้องไม่อยู่ใน prompt, `empty` ได้ `IRIS_FEW` และไม่เรียก Gemini, และเดือนรูปแบบผิดได้ `INVALID_INPUT`
- Commit: `feat(iris): PP Claim dashboard, by the selected month`

### Task 13: ตรวจรวมทั้ง branch และรายการตรวจของเจ้าของ

**Files:** แก้ `docs/setup/07-BILL.md` (เพิ่มหัวข้อ "ตรวจรับ IRIS")

- [ ] **Step 1:** รัน `npm test` ต้องผ่านทั้งหมด แล้วจดจำนวนเทสต์ลง ledger
- [ ] **Step 2:** รัน `npm run dev` แล้วตรวจทั้ง 6 หน้าด้วยผู้ใช้ `admin` และ `viewer`
  - ปุ่ม IRIS การ์ด และรายงานต้องเปิดได้
  - เลือกเดือนใน PP และชาร์ต IP แล้ว subtitle ของรายงานต้องบอกเดือน
  - ตั้งตัวกรองลูกหนี้ IPD แล้วต้องมี filterNote
  - หน้า `#/admin/ai` บันทึก ทดสอบ และลบคีย์ได้
  - ตอนไม่ล็อกอินเห็นลิงก์ "เข้าสู่ระบบเพื่อใช้ IRIS"
- [ ] **Step 3:** เพิ่มหัวข้อ "ตรวจรับ IRIS" ใน 07-BILL
  - ขั้นตอน: `clasp push` (ดูคำเตือน "Skipping push." ในคู่มือ 01) แล้ว Deploy เป็น New version
  - ตั้งคีย์ที่หน้า "ตั้งค่า AI" แล้วกดทดสอบ
  - ลอง IRIS ทั้ง 6 หน้า
  - บันทึก PDF ใน Chrome และ Edge แล้วตรวจสระและวรรณยุกต์
  - วางข้อความที่คัดลอกลง LINE
  - ตรวจตัวเลขในคำบรรยายเทียบกับแดชบอร์ด
- [ ] **Step 4: Commit** `docs(iris): owner acceptance checklist`
