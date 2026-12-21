# PP Claim ใน IRC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มโมดูล PP Claim (4 หน้า) ใต้ รายได้-การเงิน โดยย้ายเครื่องคิด Evidence-First ของแอปเดิมไปรันใน IRC Hub ซิงก์เป็นรอบ และเก็บผลกับการตัดสินของคนไว้ที่หลังบ้าน

**Architecture:**
- **เครื่องคิด:** พอร์ตโค้ดเดิมแบบคงชื่อฟังก์ชันและเนื้อในไว้ แบ่งเป็นไฟล์ `gas/src/PpEngine*.js` ไฟล์ละหนึ่ง factory
  - ทุก factory รับวัตถุกลาง `X` (มี `X.state` และ `X.opts`) แล้วคืนฟังก์ชันของส่วนนั้น
  - `ppEngineBuild_` เรียก factory ตามลำดับ ทุกรอบได้เครื่องคิดชุดใหม่ ไม่มี state ค้างข้ามรอบ
- **ความถูกต้อง:** มีสคริปต์รันในเครื่องดึงโค้ดเดิมจากไฟล์ที่ไม่อยู่ใน git มารันกับข้อมูลจำลอง แล้วคอมมิตเฉพาะผลที่คาดไว้ ทุกส่วนที่พอร์ตต้องให้ผลเท่ากับผลนี้
- **การซิงก์ (`PpSync.js`):** อ่านไฟล์ต้นทาง รันเครื่องคิด ตัดผลตามปีงบ แล้วเขียนลงช่อง A/B ของสเปรดชีต IRC-PP
- **หน้าเว็บ:** 4 หน้าอ่านผ่าน action ที่ปิดข้อมูลแล้ว

**Tech Stack:** Google Apps Script V8, vanilla ES modules, `node --test` (Node 22, ไม่มี dependency)

**Spec:** `docs/superpowers/specs/2026-12-21-irc-pp-claim-design.md`

## Global Constraints

**ที่ทำงานและ commit**
- ทำงานใน worktree `C:/Projects/irc-pp-claim` (branch `irc-pp-claim`) เท่านั้น
- ห้ามแตะ local main ห้าม push และห้ามเปิด PR
- commit เฉพาะไฟล์ที่ task ระบุ ด้วย `git add -- <paths>` และ `git commit -m "<msg>" -- <paths>`
- ข้อความ commit ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- ก่อนทุก commit ให้รัน `git diff --cached | grep -nE '[0-9]{13}|AIza'` ต้องไม่มีผล

**ข้อมูลจริงและแอปเดิม**
- ห้ามเปิด list glob หรือ grep อะไรใน `C:/Projects/Intelligence Revenue Center/data-private/`
- ห้ามเปิดโฟลเดอร์แอปเดิมอื่น ได้แก่ IP-Dashboard-main, Medical-Receivable-Management-System-main, SMART-INSTRUMENTS-main, SMART-TLM-main และ "Super-ERP-main (2)"
- แอปเดิม `C:/Projects/Intelligence Revenue Center/pp-claim-intelligence-main/`:
  - ห้ามแก้ ห้ามคอมมิต และห้ามเปิด `config.js`
  - อ่าน `index.html` ได้เฉพาะบรรทัด 2436–5597 และ 5793–6446
  - วิธีที่แนะนำคืออ่านจาก `scripts/vendor/pp-legacy/engine.js` ที่ Task 1 สร้าง ไฟล์นี้มีเลขบรรทัดตรงกับต้นฉบับ
  - ห้ามคัดลอกคอมเมนต์ที่มีตัวเลขยาว 7 หลักขึ้นไป ตัวสกัดลบให้แล้ว
- ข้อมูลจำลองทุกชิ้น:
  - HN ขึ้นต้นด้วย `99`
  - เลขบัตรจำลองยาวไม่เกิน 9 หลัก
  - ไม่มีตัวเลข 13 หลักในไฟล์ที่คอมมิต
  - ชื่อสมมติเท่านั้น ใช้ชุด `PP_PII` ใน `tests/helpers/pp.js` (Task 1)
- error, `console`, AUDIT, CASE_LOG และ SYNC_LOG ห้ามมีชื่อ เลขบัตร HN หรือ ID ไฟล์ชีต

**ข้อตกลงของโค้ด**
- ฟังก์ชัน GAS ส่วนตัวลงท้ายด้วย `_` ฟังก์ชันสาธารณะใหม่มีตัวเดียวคือ `ppNightlySync` (ให้ trigger เรียก)
- ส่งข้อมูลรายคนออกจากหลังบ้านผ่าน `maskPerson_(row, { name: 'name', cid: 'cid', hn: 'hn' }, ctx)` เสมอ
- โค้ดในส่วนเครื่องคิด (`gas/src/PpEngine*.js`):
  - ห้ามใช้ `document`, `window`, `localStorage`, `structuredClone`, `setTimeout`, `Math.random` และ `Date.now`
  - ใช้เวลาจาก `X.opts.nowMs` แทน
  - คง `?.` และ `??` ของโค้ดเดิมไว้ได้ เพราะ Apps Script V8 รองรับ แต่ IRC ยังไม่เคยใช้ เจ้าของจะรู้ผลตอน `clasp push` ครั้งแรก
- ห้ามพอร์ตฟังก์ชันที่ไม่มีใครเรียก: `solveGlobalAggregateClaim`, `deriveStatementComponentClaim`, `materializeVirtualComponents`, `solveClaimAllocation`, `uniqueDeterministicSubset`, `crossDateRepCandidatePool`

**ค่าที่ spec กำหนด**
- ปีงบ พ.ศ. N คือ `(N-544)-10-01` ถึง `(N-543)-09-30` ทุกแถวอยู่ในปีงบของวันที่ให้บริการ
- capability ใหม่:
  - `pp.cases.edit` ให้ AUDITOR, CLAIM_STAFF และ ADMIN
  - `pp.verify` ให้ CLAIM_STAFF และ ADMIN
- สถานะติดตามงานคือ `TODO`, `IN_PROGRESS`, `RESUBMITTED` และ `WONT_FIX` (`WONT_FIX` ต้องมีหมายเหตุ)
- การซิงก์:
  - สัญญาเช่า `PP_SYNC_LEASE` อายุ 480000 ms
  - งบเวลาก่อนเริ่มเขียน 240000 ms
  - ซิงก์อัตโนมัติด้วย trigger รายวัน 2 ตัว เวลา 02:00 และ 03:00
  - ปีงบก่อนหน้าซิงก์ต่อจนถึง `(N-543)-03-31`
- ยกรูปแบบเป็นตะกร้าได้เมื่อยืนยันครบ 3 รายขึ้นไป
- หน้าละ 100 แถว หมายเหตุยาวไม่เกิน 500 ตัวอักษร แก้หลายงานพร้อมกันได้ไม่เกิน 5000 งาน
- ป้ายเงินใช้คำว่า "PP(AI) ที่ได้รับ" ห้ามรวมกับยอด SMT PP ของ Claim Center และห้ามแก้ไฟล์ `Bill.js` หรือ `web/js/bill/*`

## Review Focus

1. **ผู้ดูแลวางลิงก์ชีตทั้งลิงก์แทน ID:** ระบบดึง ID ออกมาเองและบันทึกได้ (Task 11: `pp settings: saveFiles accepts a full sheet URL`)
2. **ใส่ไฟล์ผิดฝั่ง (เช่น ใส่ไฟล์ Statement เป็นไฟล์ทะเบียน) จนไม่มีแท็บทะเบียน:** ซิงก์ล้มพร้อมข้อความชัด และหน้าเว็บยังแสดงผลรอบก่อน (Task 12: `pp sync: registry with no service tab fails and keeps the previous slot`)
3. **เซลล์วันที่ในทะเบียนจัดรูปเป็นตัวเลข Excel ("45931") หรือเป็นปี พ.ศ. ("01/10/2568"):** แปลงได้ `2025-10-01` เหมือนแอปเดิม (Task 9: `pp source: dates as Excel serial and BE text`)
4. **เจ้าหน้าที่แก้สถานะงานระหว่างที่ซิงก์ทำงาน:** ซิงก์ไม่เขียนทับ `manual_state`, `assignee` หรือ `note` (Task 12: `pp sync: never overwrites manual_state, assignee or note`)
5. **ส่งออก CSV ที่มีจุลภาค เครื่องหมายคำพูด ขึ้นบรรทัดใหม่ และภาษาไทย:** Excel เปิดได้ถูกคอลัมน์ (Task 17: `pp csv: BOM, CRLF and quoting`)

---

## ภาพรวมไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `scripts/pp-legacy/{ranges,redact,extract,golden,diffpart}.mjs` | เครื่องมือในเครื่อง: สกัดโค้ดเดิม สร้างผลที่คาดไว้ และเทียบฟังก์ชันที่พอร์ต |
| `tests/fixtures/pp/{scenarios,helper-cases}.js`, `tests/fixtures/pp/expected/*.json` | ข้อมูลจำลองและผลที่คาดไว้จากเครื่องคิดเดิม |
| `tests/helpers/pp.js`, `tests/helpers/pp-snapshot.js` | ชุด PII จำลอง ตัวช่วยเตรียมข้อมูล และตัวสรุปผลเพื่อเทียบ |
| `gas/src/PpSeed.js` | ตารางราคา PPFS 2569 พร้อมรหัสคงที่ |
| `gas/src/PpEngine.js` | `ppNewState_`, `ppEngineBuild_`, `ppFyRange_`, `ppInFy_`, `ppRunEngine_`, `ppExceptionAnchor_` |
| `gas/src/PpEngineUtil.js` | `ppEngUtil_` (เดิม 2437–2873) |
| `gas/src/PpEngineRules.js` | `ppEngRules_`, `ppBindRules_` และตารางกฎ (เดิม 2875–3192, 3878–3904, 4256–4306) |
| `gas/src/PpEngineBasket.js` | `ppEngBasket_` (เดิม 3194–3630) |
| `gas/src/PpEngineRefs.js` | `ppEngRefs_` (เดิม 3631–4255) |
| `gas/src/PpEngineAlloc.js` | `ppEngAlloc_` (เดิม 4307–4787) |
| `gas/src/PpEngineRecon.js` | `ppEngRecon_` (เดิม 4788–4953) |
| `gas/src/PpEngineExceptions.js` | `ppEngExc_` (เดิม 4955–5513) |
| `gas/src/PpEngineSummary.js` | `ppEngSummary_`, `ppSummarize_` (เดิม 5794–6029) |
| `gas/src/PpSource.js` | แปลงแท็บชีตเป็นแถว และตั้งคีย์บริการ (เดิม 6261–6446) |
| `gas/src/PpSettings.js` | action ตั้งค่า ราคา ตรวจไฟล์ สุขภาพกฎ |
| `gas/src/PpSync.js` | `ppSync_`, `ppNightlySync`, action ซิงก์ |
| `gas/src/PpRead.js` | ช่องผลที่ใช้อยู่ แคช แดชบอร์ด หน้าตรวจรายคน การ์ดหน้าแรก |
| `gas/src/PpWork.js` | ศูนย์งาน: รายการ รายละเอียด แก้สถานะ ผู้รับผิดชอบ |
| `gas/src/PpVerify.js` | ยืนยันยอด ยกเลิก ยกรูปแบบเป็นตะกร้า |
| แก้ `gas/src/{Config,Roles,Services,Setup,Router,Home}.js`, `tests/helpers/fakes.js` | โครงพื้นฐาน |
| `web/js/pp/{model,work-model,audit-model,settings-model,csv}.js` | ตรรกะหน้าเว็บแบบบริสุทธิ์ (ทดสอบได้) |
| `web/js/views/pp-{dashboard,work,audit,settings}.js` | 4 หน้า |
| แก้ `web/js/nav.js`, `web/js/app.js`, `web/js/views/home.js` | เมนู route และหัวข้อการ์ดหน้าแรก |
| แก้ `scripts/dev-data.mjs`, `scripts/dev-server.mjs` | ข้อมูลจำลองตอน `npm run dev` |

**รูปข้อมูลกลาง** (ทุก task ใช้ชื่อเหล่านี้)

```text
ServiceRow   = รูปที่ loadServiceRegistryFromGoogle (6337–6365) สร้าง:
               { row, date, time, hn, cid, name, fund_sub, right_main, right_sub, rep_ref, seq, ppfs, items,
                 service_type, source_sheet, claim_expected, claim_reference, item_detail, aux_service_text }
               + _key (คีย์คงที่ Task 9) หรือ _fx (id ใน fixture)
StatementRow = รูปที่ loadStatementFromGoogle (6389–6446) สร้าง:
               { file, sheet, type, rep, tran, hn, cid, name, date, maininscl, pp_paid, pp_col_index,
                 pp_col_excel, pp_source, total_paid, source, seq } + _fx ใน fixture
PriceRow     = { code, category, name, rate:number, unit, source, evidence }
Verification = { stmKey, alloc: [{ svcKey, qty:number, amount:number }], note }
Pattern      = { patternId, components: [{ rule, qty }], total:number }
```

---

### Task 1: เครื่องมือสกัดโค้ดเดิม ข้อมูลจำลอง และผลที่คาดไว้

**Files:**
- Create: `scripts/pp-legacy/ranges.mjs`, `scripts/pp-legacy/redact.mjs`, `scripts/pp-legacy/extract.mjs`, `scripts/pp-legacy/golden.mjs`, `scripts/pp-legacy/diffpart.mjs`
- Create: `tests/fixtures/pp/scenarios.js`, `tests/fixtures/pp/helper-cases.js`, `tests/fixtures/pp/expected/*.json`
- Create: `tests/helpers/pp.js`, `tests/helpers/pp-snapshot.js`
- Test: `tests/gas/pp-legacy-tools.test.js`, `tests/gas/pp-fixtures.test.js`

**Interfaces:**
- Produces:
  - `LEGACY_RANGES = [[2436, 5597], [5793, 6446]]`
  - `ALLOWED_LONG_DIGIT_LINES = [2452, 2453, 2454, 2455, 2554, 4589, 5044]`
  - `redactLegacy(text: string, ranges, allowed): { code: string, redacted: number[] }` ผลมีจำนวนบรรทัดเท่าต้นฉบับ
    - บรรทัดนอกช่วงกลายเป็นบรรทัดว่าง
    - บรรทัดในช่วงที่มีตัวเลขยาว 7 หลักขึ้นไปและไม่อยู่ใน allowed กลายเป็นบรรทัดว่าง และถูกบันทึกใน `redacted`
    - throw เมื่อบรรทัดที่จะลบมี `/*` หรือ `*/` หรือเมื่อผลยังมี `AIza` หรือตัวเลข 13 หลัก
  - `node scripts/pp-legacy/extract.mjs <path/to/index.html>` เขียน `scripts/vendor/pp-legacy/engine.js` (โฟลเดอร์นี้ถูก gitignore แล้ว) และพิมพ์เฉพาะเลขบรรทัดที่ลบ
  - `node scripts/pp-legacy/golden.mjs`
    - โหลด `engine.js` เข้า `vm` พร้อม stub ได้แก่ `document` (getElementById/querySelector/querySelectorAll คืน null หรือ []), `localStorage` (ว่าง), `window = {}`, `firebaseConfigReady = () => false`, `isPPAdmin = () => true` และ `EMBEDDED = {}`
    - ตรึง `Date.now()` ไว้ที่ `Date.parse(PP_FIXED_NOW_ISO)`
    - เขียน `tests/fixtures/pp/expected/<id>.json` ต่อ scenario และ `expected/helpers.json`
    - ฟังก์ชัน UI ที่ถูกเรียกแต่ไม่อยู่ในช่วง ให้เพิ่มเป็น no-op ในรายการ `UI_STUBS` ของสคริปต์ทีละตัว พร้อมคอมเมนต์ว่าเป็น UI
  - `node scripts/pp-legacy/diffpart.mjs <gas/src/PpEngineX.js>`
    - หาทุก `function name(` ในไฟล์ แล้วเทียบเนื้อฟังก์ชันกับฟังก์ชันชื่อเดียวกันใน `engine.js`
    - ก่อนเทียบ ตัดช่องว่างและคอมเมนต์ และแปลง `X.name(` เป็น `name(`
    - พิมพ์ชื่อฟังก์ชันที่ต่าง ฟังก์ชันที่ไม่พบในต้นฉบับ และฟังก์ชันที่นับวงเล็บปีกกาไม่ลงตัว
  - `tests/helpers/pp.js`:
    - `PP_FIXED_NOW_ISO = '2026-12-15T10:00:00+07:00'`
    - `PP_PII = ['990000301','990000302','990000303','99003011','99003012','สมปอง ทดสอบ','มาลี ตัวอย่าง','จันทร์เพ็ญ สมมติ']`
    - `assertNoPpPii(value)` ทำงานแบบ `assertNoPii` ของ AR
  - `tests/helpers/pp-snapshot.js` มี `ppSnapshot(E, exceptions)` โดย `E` คือวัตถุที่มี `state`, `effectiveClaimREP`, `effectiveClaimSEQ` และ `exceptionExpectedAmount` คืนค่าเป็น:
    ```text
    { services:   [{ fx, status, expected, paid, rep, seq, alloc: [[stmFx, amount]] }] เรียงตาม fx,
      exceptions: [{ fx, type, score, level, risk }] เรียงตาม fx แล้วตาม type }
    ```
    - `alloc` อ่านจากอาร์เรย์การจัดสรรที่ `applyAllocations` (4458) เขียนลงแถว recon
    - เงินปัดเป็น 2 ตำแหน่ง
    - `fx` ของงานกลุ่มคือ fx ของแถว Statement
  - `tests/fixtures/pp/scenarios.js` มี `PP_SCENARIOS: [{ id, note, services: ServiceRow[], stm: StatementRow[], ledger?: object, expect: { status?: {[fx]: string}, exceptionTypes?: {[fx]: string} } }]`
  - `tests/fixtures/pp/helper-cases.js` มี `PP_HELPER_CASES: [[fnName, args[]]]`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
// tests/gas/pp-legacy-tools.test.js
test('redactLegacy keeps line count, blanks out-of-range and long-digit lines', () => {
  const src = ['a', '// rep 1234567', 'const H=2246822507;', 'b'].join('\n');
  const { code, redacted } = redactLegacy(src, [[2, 4]], [3]);
  assert.deepEqual(code.split('\n'), ['', '', 'const H=2246822507;', 'b']);
  assert.deepEqual(redacted, [2]);
});
test('redactLegacy refuses to blank a comment boundary', () => {
  assert.throws(() => redactLegacy('/* x 1234567', [[1, 1]], []), /comment/);
});
test('redactLegacy refuses output with a 13-digit run or a Google API key prefix', () => {
  assert.throws(() => redactLegacy('x="' + 'AI' + 'zaXX"', [[1, 1]], []));   // ต่อสตริงตอนรัน ไฟล์จึงไม่มีคำนี้
  assert.throws(() => redactLegacy('x=' + '1'.repeat(13), [[1, 1]], []));
});
// tests/gas/pp-fixtures.test.js
test('pp fixtures: unique ids, HN 99…, no 13-digit numbers, one expected file per scenario', () => { /* อ่านข้อความของไฟล์ fixture และ expected ทุกไฟล์ */ });
test('pp fixtures: each scenario hits its declared status and exception type', () => { /* อ่าน expected/<id>.json แล้วเทียบกับ expect */ });
```

- [ ] **Step 2: รัน `node --test tests/gas/pp-legacy-tools.test.js tests/gas/pp-fixtures.test.js` ต้องไม่ผ่าน (ยังไม่มีโมดูล)**

- [ ] **Step 3: เขียน `ranges.mjs`, `redact.mjs`, `extract.mjs` แล้วรัน extract กับไฟล์จริงของแอปเดิม**

Run: `node scripts/pp-legacy/extract.mjs "C:/Projects/Intelligence Revenue Center/pp-claim-intelligence-main/index.html"`
Expected: พิมพ์บรรทัดที่ลบ `2503, 3155, 4127` และ `git status --short` ไม่เห็นไฟล์ใน `scripts/vendor/`

- [ ] **Step 4: เขียน scenario ทั้ง 15 ชุด**
  - `paid-single`, `unpaid`, `partial`
  - `basket-implant-2500`, `basket-crossdate-375`, `composite-anc-1435`, `repeatable-pills`
  - `rep-first`, `claimref-backfill`
  - `ambiguous`, `statement-unmatched`, `residual`, `human-verified`
  - `duplicates`, `price-mismatch`

  แต่ละชุดมีเฉพาะแถวที่จำเป็น วันบริการอยู่ในปีงบ 2569 (2025-10-01 ถึง 2026-09-30) และใช้ HN/ชื่อจาก `PP_PII`
  `human-verified` ใช้ข้อมูลชุดเดียวกับ `ambiguous` บวก `ledger` ในรูปที่ 5072–5267 อ่าน

- [ ] **Step 5: เขียน `golden.mjs`, `pp-snapshot.js` และ `helper-cases.js` แล้วสร้างผลที่คาดไว้**

`helper-cases.js` ต้องครอบอย่างน้อย:
- `normHN('99003')`
- `normCID('99003011')`
- `normREPList('6.9E8, 690000001')`
- `thaiDateToISO('01/10/2568')`
- `thaiDateToISO('45931')`
- `correctServiceDateByVN('1925-10-01', '681001083000')`
- `monthKey('2025-10-15')`
- `splitItems('ก, ข')`

Run: `node scripts/pp-legacy/golden.mjs`
Expected: เขียน `expected/*.json` 16 ไฟล์ ถ้ามี scenario ไหนไม่ได้สถานะตาม `expect` สคริปต์ต้องจบด้วย exit 1 ให้ปรับข้อมูลของ scenario นั้นจนผ่าน ห้ามแก้ `expect`

- [ ] **Step 6: รัน `node --test tests/gas/pp-legacy-tools.test.js tests/gas/pp-fixtures.test.js` ต้องผ่านทั้งหมด**

- [ ] **Step 7: Commit** ไฟล์ทั้งหมดในรายการ Files ยกเว้น `scripts/vendor/` ข้อความ `test(pp): legacy engine extraction, scenarios and golden outputs`

---

### Task 2: เครื่องคิดส่วนที่ 1 ตัวช่วย คีย์ และการกันแถวซ้ำ

**Files:**
- Create: `gas/src/PpEngine.js`, `gas/src/PpEngineUtil.js`
- Test: `tests/gas/pp-engine-util.test.js`, `tests/gas/pp-engine-scope.test.js`

**Interfaces:**
- Consumes: `expected/helpers.json`, `PP_HELPER_CASES` (Task 1)
- Produces:
  - `ppNewState_(): object` คือ literal `state` ที่ต้นช่วง 2437 ตัดฟิลด์ที่ใช้กับ UI ออก
  - `ppFyRange_(fy): { start, end }` คือ `(fy-544)+'-10-01'` ถึง `(fy-543)+'-09-30'`
  - `ppInFy_(ymd, fy): boolean` เทียบสตริง `start <= ymd <= end`
  - `ppEngineBuild_(opts: { fy:number, nowMs:number, prices: PriceRow[], verifications?, patterns? }): X`
    - สร้าง `X = { state: ppNewState_(), opts }`
    - เรียก `ppEngineParts_()` ตามลำดับ แล้ว `Object.assign(X, part(X))`
    - `opts.fyStart` คำนวณเป็น `(fy-544)+'-10-01'`
  - `ppEngineParts_(): Function[]` เริ่มจาก `[ppEngUtil_]` task ต่อ ๆ ไปเติมตามลำดับ Util, Rules, Basket, Refs, Alloc, Recon, Exc, Summary
  - `ppEngUtil_(X)` คืนทุกฟังก์ชันที่นิยามใน 2437–2873 ยกเว้น:
    - ฟังก์ชันที่อ่านหรือเขียน `localStorage`
    - `statusBadge`
  - ฟังก์ชันที่ตั้งใจเปลี่ยนจากเดิม:
    - `serviceId(s, i)` คืน `s._key` ถ้ามี ถ้าไม่มี คืนสูตรเดิมแต่ไม่ใส่ `s.row ?? i`
    - `humanServiceKey(s)` คืน `'SVC-' + stableHash53(s._key || serviceId(s))`
- กติกาของทุกไฟล์ `PpEngine*.js`:
  - factory ดึงฟังก์ชันของส่วนก่อนหน้าด้วย `const { a, b } = X;` ที่บรรทัดแรก
  - เรียกฟังก์ชันของส่วนถัดไปด้วย `X.name(...)`
  - อ้าง `state` ผ่าน `const state = X.state;`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
// tests/gas/pp-engine-util.test.js
test('pp util: helpers match legacy outputs', () => {
  const E = G.ppEngineBuild_({ fy: 2569, nowMs: Date.parse(PP_FIXED_NOW_ISO), prices: [] });
  PP_HELPER_CASES.forEach(([fn, args], i) => assert.deepEqual(plain(E[fn](...args)), HELPERS[i], fn));
});
test('pp util: serviceId ignores the sheet row and uses _key', () => {
  const E = build();
  const a = { ...ROW, row: 5 }, b = { ...ROW, row: 9 };
  assert.equal(E.serviceId(a, 5), E.serviceId(b, 9));
  assert.equal(E.serviceId({ ...ROW, _key: 'K1' }), 'K1');
});
test('pp fy: ppFyRange_(2569) is 2025-10-01..2026-09-30; ppInFy_ on both edges and one day outside', () => {});
test('pp util: two engines do not share state', () => {
  const a = build(), b = build();
  a.state.services.push(1);
  assert.equal(b.state.services.length, 0);
});
// tests/gas/pp-engine-scope.test.js
test('pp engine files use no browser APIs, Date.now or Math.random', () => { /* regex ต่อไฟล์ PpEngine*.js */ });
test('pp engine files call only names they declare, import from X, take as params, or JS built-ins', () => { /* ดูวิธีด้านล่าง */ });
```

วิธีตรวจชื่อของเทสต์ข้อสุดท้าย:
- ชื่อที่ถูกเรียกคือ `\b([A-Za-z_$][\w$]*)\s*\(` ที่ไม่ได้ตามหลัง `.` และไม่ได้ตามหลังคำว่า `function`
- ชื่อที่ประกาศได้แก่:
  - `function n`
  - `const/let/var n`
  - ชื่อในวงเล็บ destructure ของ `= X`
  - ชื่อพารามิเตอร์ใน `function (...)` และ `(...) =>`
- built-ins ได้แก่ `Math Number String Object Array Set Map JSON Date RegExp Boolean parseInt parseFloat isNaN isFinite Symbol Error` และ keyword อย่าง `if for while switch catch return typeof`

- [ ] **Step 2: รัน `node --test tests/gas/pp-engine-util.test.js tests/gas/pp-engine-scope.test.js` ต้องไม่ผ่าน**

- [ ] **Step 3: เขียน `PpEngine.js` และ `PpEngineUtil.js`**
  - คัดลอกช่วง 2437–2873 จาก `scripts/vendor/pp-legacy/engine.js` ใส่ใน factory
  - ลบฟังก์ชัน localStorage กับ `statusBadge` แล้วแก้สองฟังก์ชันตาม Interfaces
  - ข้อมูล `OFFICIAL_PPFS69` (2436) ไม่อยู่ในไฟล์นี้ ไปอยู่ที่ Task 3

- [ ] **Step 4: รันเทสต์ทั้งสองไฟล์ต้องผ่าน และ `node scripts/pp-legacy/diffpart.mjs gas/src/PpEngineUtil.js` ต้องรายงานว่าต่างแค่ `serviceId` กับ `humanServiceKey`**

- [ ] **Step 5: `npm test` ต้องผ่านทั้งหมด แล้ว Commit** `feat(pp): engine util part`

---

### Task 3: ตารางราคา 2569 และการผูกกฎกับราคา

**Files:**
- Create: `gas/src/PpSeed.js`, `gas/src/PpEngineRules.js`
- Modify: `gas/src/PpEngine.js` (เพิ่ม `ppEngRules_` ใน parts)
- Test: `tests/gas/pp-rules.test.js`

**Interfaces:**
- Produces:
  - `PP_PPFS_2569_: PriceRow[]` มี 81 แถวตามลำดับของ `OFFICIAL_PPFS69` (2436)
    - `code` คือ `'PPFS-' + เลขลำดับ 3 หลักเริ่มที่ 001`
    - ทุกแถวมี `source: 'official'`
    - "แล็บ2" 190 คือ `PPFS-003` และ "ค่าบริการเคลือบฟลออไรด์ชนิดเข้มข้นสูง" 100 คือ `PPFS-069`
  - `ppSeedPriceRows_(fy:number): object[]` คืนแถวชีต PRICES มี `rate` เป็นสตริง และ `updated_by:'setup'`
  - ตารางนิยามกฎ (ข้อมูลเดิม คัดลอกเฉพาะโค้ด ไม่คัดลอกคอมเมนต์):
    - `PP_ALIAS_RULE_DEFS_` จาก 2875–3032 ใช้ `priceCode` แทน `rate`
    - `PP_BASKET_RULE_DEFS_` จาก 3046–3192 ไม่มี `total`
    - `PP_AUX_RULE_DEFS_` จาก 3878–3904
    - `PP_COMPOSITE_RULE_DEFS_` จาก 4256–4306 องค์ประกอบใช้ `priceCode` แทน `rate` และไม่มี `total`
  - `ppBindRules_(prices: PriceRow[]): { alias, basket, aux, composite, disabled: [{ id, kind:'alias'|'basket'|'composite', reason:'missing-price'|'zero-rate'|'component-disabled' }] }`
    - กฎระบุตัวได้ `rate` จากแถวราคาของ `priceCode`
    - ตะกร้าได้ `total = Σ rate(rule) × qty`
    - แพ็กเกจได้ `rate` ต่อองค์ประกอบ และ `total = Σ rate`
    - กฎที่ปิดไม่อยู่ในรายการที่คืน
  - `ppEngRules_(X)` คืน `{ OFFICIAL_SERVICE_ALIAS_RULES, VALIDATED_STATEMENT_BASKET_RULES, AUXILIARY_SERVICE_EVIDENCE_RULES, COMPOSITE_CLAIM_RULES, RULE_HEALTH }` จาก `ppBindRules_(X.opts.prices)` ใช้ชื่อเดิมเพื่อให้โค้ดส่วนอื่นเรียกได้โดยไม่ต้องแก้

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
const idTotal = (id) => Number(String(id).match(/_(\d+)$/)?.[1]);
test('pp rules: 2569 prices reproduce every legacy rate and total encoded in rule ids', () => {
  const b = plain(G.ppBindRules_(seed()));
  assert.deepEqual(b.disabled, []);
  b.alias.forEach((r) => assert.equal(r.rate, idTotal(r.id), r.id));      // 19 ข้อ
  b.basket.forEach((r) => assert.equal(r.total, idTotal(r.id), r.id));    // 19 ข้อ
  b.composite.forEach((r) => assert.equal(r.total, idTotal(r.id), r.id)); // 7 ข้อ
  // ถ้า id ใดไม่ได้ลงท้ายด้วยยอด ให้เทียบกับค่า rate/total ในโค้ดเดิมของกฎนั้นแทน และเขียนตารางค่านั้นไว้ในเทสต์
  assert.equal(b.alias.length, 19); assert.equal(b.basket.length, 19); assert.equal(b.composite.length, 7);
});
test('pp rules: the two name-mismatched rules bind by code', () => {
  const b = plain(G.ppBindRules_(seed()));
  assert.equal(b.alias.find((r) => r.id === 'ANC_LAB_TERM_30013_190').priceCode, 'PPFS-003');
  assert.equal(b.alias.find((r) => r.id === 'FLUORIDE_100').priceCode, 'PPFS-069');
});
test('pp rules: a price change flows into rules and basket totals', () => { /* ฝากครรภ์ 360→400: ANC_CARE_30011_360.rate 400, BASKET_ANC_CARE_US_760.total 800 */ });
test('pp rules: a deleted price row disables the rule and everything built on it', () => {
  // ลบแถวของ FP_IMPLANT_REMOVE_350: alias ปิดด้วย missing-price
  // BASKET_FP_IMPLANT_REMOVE_2500, BASKET_FP_DMPA_REMOVE_410 และ BASKET_FP_COC3_REMOVE_470 ปิดด้วย component-disabled
  // แพ็กเกจ FP_IMPLANT_INSERT_REMOVE_2500 ปิด
});
test('pp rules: renaming a price row keeps the binding; a zero rate disables it', () => {});
test('pp seed: 81 rows, codes PPFS-001..PPFS-081, no 13-digit numbers', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน**

- [ ] **Step 3: เขียน `PpSeed.js` และ `PpEngineRules.js` แล้วเติม `ppEngRules_` ใน `ppEngineParts_`**
  - จับคู่ `priceCode` ของกฎทั้ง 19 ข้อและองค์ประกอบแพ็กเกจทุกตัวด้วยหมวดและราคาเดิม
  - ถ้ายอดเดิมของตะกร้าหรือแพ็กเกจใดไม่ใช่ผลรวมขององค์ประกอบ ให้หยุดแล้วรายงาน BLOCKED พร้อมชื่อกฎ ห้ามใส่ตัวเลขยอดลงไปตรง ๆ

- [ ] **Step 4: รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 5: Commit** `feat(pp): PPFS 2569 seed and rules bound to price codes`

---

### Task 4: เครื่องคิดส่วนที่ 3 ตะกร้า หลักฐาน และราคา

**Files:**
- Create: `gas/src/PpEngineBasket.js`
- Modify: `gas/src/PpEngine.js` (เพิ่มใน parts)
- Test: `tests/gas/pp-engine-parts.test.js` (สร้างไฟล์นี้)

**Interfaces:**
- Consumes: ฟังก์ชันจาก `ppEngUtil_` และตารางกฎจาก `ppEngRules_`
- Produces: `ppEngBasket_(X)` คืนทุกฟังก์ชันที่นิยามใน 3194–3630 ฟังก์ชันที่ตั้งใจเปลี่ยนจากเดิม:
  - `buildInferredPrices()` คืน `[]` เพราะใน spec ข้อ 2.1 prefill ว่างเสมอ
  - ฟังก์ชันที่เดิมใช้ราคาที่เขียนในกฎเป็นทางสำรอง (`aliasRuleOfficialPrice`, `deterministicOfficialPriceForService`) อ่าน `rate` จากกฎที่ผูกแล้ว ไม่มีทางสำรองอื่น

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp parts: every part exports the functions it declares', () => {
  // ทุกไฟล์ PpEngine*.js: ทุก `function n(` ที่อยู่ใน factory ต้องเป็น key ของวัตถุที่ factory คืน
});
test('pp basket: deterministic price of an ANC care service comes from the bound rule', () => {
  const E = build(seedWith({ 'PPFS-001': 400 }));       // ฝากครรภ์ 360 → 400
  assert.equal(E.deterministicOfficialPriceForService(ANC_CARE_ROW)?.rate, 400);
});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน**

- [ ] **Step 3: คัดลอก 3194–3630 ใส่ factory ตามกติกาใน Task 2 แล้วแก้ตาม Interfaces**

- [ ] **Step 4: รันเทสต์ต้องผ่าน และ `diffpart.mjs gas/src/PpEngineBasket.js` ต้องต่างเฉพาะฟังก์ชันที่ระบุ**

- [ ] **Step 5: `npm test` ต้องผ่านทั้งหมด แล้ว Commit** `feat(pp): engine basket and pricing part`

---

### Task 5: เครื่องคิดส่วนที่ 4 เลขอ้างอิงและชุดบริการที่เป็นไปได้

**Files:**
- Create: `gas/src/PpEngineRefs.js`
- Modify: `gas/src/PpEngine.js`
- Test: `tests/gas/pp-engine-parts.test.js`

**Interfaces:**
- Produces: `ppEngRefs_(X)` คืนทุกฟังก์ชันที่นิยามใน 3631–4255 ยกเว้น:
  - ข้อมูล `AUXILIARY_SERVICE_EVIDENCE_RULES` ซึ่งอยู่ใน `ppEngRules_` แล้ว
  - `crossDateRepCandidatePool` ซึ่งไม่มีใครเรียก

  ไม่มีฟังก์ชันที่ตั้งใจเปลี่ยน

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp refs: a service without REP gets the unique statement REP (backfill)', () => {
  const E = build(seed());
  E.state.services = [svc({ _fx: 's1', rep_ref: '' })];
  E.state.stm = [stm({ _fx: 't1', rep: '690000001' })];
  E.enrichAllClaimReferences();
  assert.equal(E.effectiveClaimREP(E.state.services[0]), '690000001');
});
test('pp refs: two possible statements leave the REP empty', () => {});
```

- [ ] **Step 2–4: ทำแบบเดียวกับ Task 4** ได้แก่ รันเทสต์ให้ไม่ผ่าน คัดลอกโค้ด รันเทสต์ให้ผ่าน แล้วให้ `diffpart` ไม่รายงานความต่าง

- [ ] **Step 5: `npm test` ต้องผ่านทั้งหมด แล้ว Commit** `feat(pp): engine claim references part`

---

### Task 6: เครื่องคิดส่วนที่ 5 แพ็กเกจและการจัดสรร

**Files:**
- Create: `gas/src/PpEngineAlloc.js`
- Modify: `gas/src/PpEngine.js`
- Test: `tests/gas/pp-engine-parts.test.js`

**Interfaces:**
- Produces: `ppEngAlloc_(X)` คืนทุกฟังก์ชันที่นิยามใน 4307–4787 ยกเว้น:
  - ข้อมูล `COMPOSITE_CLAIM_RULES` ซึ่งอยู่ใน `ppEngRules_`
  - ฟังก์ชันที่ไม่มีใครเรียก ได้แก่ `solveGlobalAggregateClaim`, `deriveStatementComponentClaim`, `materializeVirtualComponents`, `solveClaimAllocation`, `uniqueDeterministicSubset`

  ไม่มีฟังก์ชันที่ตั้งใจเปลี่ยน

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp alloc: known composite 1435 solves only with all four actual services', () => {
  // บริการ 4 ตัว (30014, 30012, 30010, 30011) กับ Statement 1435: solveKnownCompositeClaim คืนผลที่ครบ 4 ตัว
  // ถ้าขาด 30010: คืน null
});
```

- [ ] **Step 2–4: ทำแบบเดียวกับ Task 4**

- [ ] **Step 5: `npm test` ต้องผ่านทั้งหมด แล้ว Commit** `feat(pp): engine composite and allocation part`

---

### Task 7: เครื่องคิดส่วนที่ 6 การจับคู่ งาน และทางเข้าของเครื่องคิด (ผลเท่าแอปเดิม)

**Files:**
- Create: `gas/src/PpEngineRecon.js`, `gas/src/PpEngineExceptions.js`
- Modify: `gas/src/PpEngine.js`
- Test: `tests/gas/pp-engine-parity.test.js`

**Interfaces:**
- Consumes: ทุกส่วนก่อนหน้า, `PP_SCENARIOS`, `expected/*.json`, `ppSnapshot`
- Produces:
  - `ppEngRecon_(X)` มาจาก 4788–4953 ฟังก์ชันที่ตั้งใจเปลี่ยน:
    - `CURRENT_FISCAL_YEAR_START` ใช้ `X.opts.fyStart`
    - ทุกฟังก์ชันที่ใช้ปีงบนั้นอ่านจากค่านี้
  - `ppEngExc_(X)` มาจาก 4955–5513 ตัดฟังก์ชันที่สร้าง HTML หรือแตะ DOM ออก ฟังก์ชันที่ตั้งใจเปลี่ยน:
    - `exceptionPriority` ใช้ `X.opts.nowMs`
    - `addException` ตั้ง `id` เป็น `type + '|' + (r._id || r.rep || r.tran || '')` ไม่ใช้ `Math.random`
    - เงื่อนไขที่สร้างงาน `source-conflict` ถูกลบ
  - `ppExceptionAnchor_(E, item): { kind: 'SVC'|'STM', key: string, svcKeys: string[] }`
    - งานกลุ่ม rep-confirmed (`_id` ขึ้นต้นด้วย `REP-GROUP|`) และงาน statement-unmatched, residual และ ambiguous ที่ผูกกับแถว Statement ได้ `STM` + `statementNaturalKey` ของแถวนั้น
    - งานอื่นได้ `SVC` + `_key` ของบริการ
    - ถ้าโค้ดเดิมรวมกลุ่ม ambiguous หรือ residual ต่างไปจากนี้ ให้ผูกกับคีย์ที่โค้ดเดิมใช้รวมกลุ่ม (spec ข้อ 7.2)
  - `ppRunEngine_(input): output` รับและคืนค่าตามนี้:

    ```text
    input  = { fy, nowMs, services: ServiceRow[], statements: StatementRow[], prices: PriceRow[],
               verifications: Verification[], patterns: Pattern[] }
    output = { E, recon, statements, exceptions: (item + { anchor }), ruleHealth,
               refSummary: { raw, sameDay, backfill, none }, warnings: string[] }
    ```

    ขั้นตอน:
    1. แปลง `verifications` เป็น `state.humanAllocationLedger[humanStatementId(stm)]` ในรูปที่ 5072–5267 ใช้ โดยหาบริการจาก `svcKey` ผ่าน `_key`
    2. แปลง `patterns` เป็น `state.humanValidatedBaskets`
    3. ตั้ง `state.services`, `state.stm` และ `state.prices` แล้วเรียก `recomputeAll()` และ `buildExceptionItems()`
    4. นับ `refSummary` จากฟิลด์ที่มาของเลขอ้างอิงที่ `enrichAllClaimReferences` เขียน

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
for (const sc of PP_SCENARIOS) {
  test(`pp parity: ${sc.id}`, () => {
    const out = G.ppRunEngine_({ fy: 2569, nowMs: NOW, services: clone(sc.services), statements: clone(sc.stm),
      prices: plain(G.PP_PPFS_2569_), verifications: ledgerToVerifications(sc), patterns: [] });
    assert.deepEqual(ppSnapshot(out.E, out.exceptions), EXPECTED[sc.id]);
  });
}
test('pp engine: no source-conflict jobs and deterministic ids', () => {});
test('pp engine: FY 2570 uses 2025→2026 boundary', () => {
  // บริการวันที่ 2026-09-30 กับ fy 2570: ได้สถานะ "ปีงบก่อน" แบบเดียวกับที่โค้ดเดิมให้กับแถวก่อนวันเริ่มปีงบ
});
test('pp engine: anchors are SVC for service jobs and STM for statement jobs', () => {});
```

`ledgerToVerifications(sc)` เป็นตัวช่วยในไฟล์เทสต์ แปลง `sc.ledger` ของ scenario `human-verified` เป็น `Verification[]`

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน**

- [ ] **Step 3: คัดลอก 4788–4953 และ 4955–5513 ใส่ factory แล้วแก้ตาม Interfaces และเขียน `ppRunEngine_` กับ `ppExceptionAnchor_`**

- [ ] **Step 4: รัน `node --test tests/gas/pp-engine-parity.test.js` ต้องผ่านทั้ง 15 scenario**
  ถ้าไม่ผ่าน ให้ใช้ `diffpart` หาฟังก์ชันที่ต่างจากเดิมโดยไม่ได้ตั้งใจ ห้ามแก้ไฟล์ `expected`

- [ ] **Step 5: วัดความเร็วด้วย `scripts/pp-bench.mjs` (สร้างไฟล์นี้)**
  - สคริปต์สร้างบริการ 30,000 แถวและ Statement 60,000 แถวแบบสุ่มจาก seed ตายตัว โดยใช้ผู้ป่วย 3,000 คน HN `99…` และไม่มีชื่อจริง
  - รัน `ppRunEngine_` หนึ่งครั้ง แล้วพิมพ์เวลาที่ใช้แยกตามช่วง (dedupe, recomputeAll, buildExceptionItems)

  Run: `node scripts/pp-bench.mjs`
  Expected: เขียนเวลาที่ได้ลงในรายงานของ task ถ้ารวมเกิน 120 วินาที ให้หยุดแล้วรายงาน BLOCKED พร้อมชื่อช่วงที่ช้าที่สุด ห้ามแก้อัลกอริทึมเอง

- [ ] **Step 6: `npm test` ต้องผ่านทั้งหมด แล้ว Commit** `scripts/pp-bench.mjs` กับไฟล์ของ task ข้อความ `feat(pp): engine recon, exceptions and parity with the legacy engine`

---

### Task 8: ตัวเลขสรุปสำหรับแดชบอร์ด

**Files:**
- Create: `gas/src/PpEngineSummary.js`
- Modify: `gas/src/PpEngine.js`, `scripts/pp-legacy/golden.mjs` (บันทึกผลของ `aggregateFundPortfolio()` และ `executiveAlertData(...)` ลง `expected/<id>.json` ใต้ key `summary`)
- Test: `tests/gas/pp-summary.test.js`

**Interfaces:**
- Produces:
  - `ppEngSummary_(X)` คืนฟังก์ชันคำนวณข้อมูลจาก 5794–6029 ได้แก่ `aggregateBy`, `aggregateFundPortfolio`, `fundAuditKey`, `executiveAlertData` และตัวช่วยของมัน
    - ไม่เอาส่วนที่สร้าง HTML
    - ส่วนที่อ่านตัวกรองจาก DOM เปลี่ยนเป็นรับพารามิเตอร์
  - `ppSummarize_(E, exceptions, fy): Summary` คืนค่าตามรูปด้านล่าง
    - ก่อนเรียกฟังก์ชันเดิม ให้ตั้ง `E.state.recon` เป็นเฉพาะแถวที่ `ppInFy_(r.date, fy)` และกรอง `exceptions` แบบเดียวกัน
    - คืน `E.state.recon` เดิมใน `finally`

    ```text
    Summary = { cards:   { expected, paid, atRisk, matchRate, critical },
                months:  [{ month, expected, paid, count, matched }],
                funds:   [{ fund, count, people, registered, expected, paid, outstanding, recovery,
                            alert: { level, score, reasons } }],
                services:[{ service, rate, count, expected, paid, topStatus }],
                refs:    { raw, sameDay, backfill, none } }
    ```

    - นิยามของ `cards` ใช้สูตรใน `renderOverview` (5795)
    - `atRisk` คือผลรวม `financialRisk` ของงาน
    - `critical` คือจำนวนงานระดับ critical

- [ ] **Step 1: สร้างผลที่คาดไว้ใหม่ด้วย `node scripts/pp-legacy/golden.mjs` ไฟล์ expected ต้องเปลี่ยนเฉพาะการเพิ่ม key `summary`**

- [ ] **Step 2: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
for (const sc of PP_SCENARIOS) test(`pp summary parity: ${sc.id}`, () => {
  const s = plain(G.ppSummarize_(out.E, out.exceptions, 2569));
  assert.deepEqual(s.funds.map(pickLegacyFundFields), EXPECTED[sc.id].summary.funds);
  assert.deepEqual(s.funds.map((f) => f.alert), EXPECTED[sc.id].summary.alerts);
});
test('pp summary: cards follow renderOverview formulas', () => {
  // รวมแถวของ paid-single กับ unpaid แล้วรันครั้งเดียว
  // expected = Σ exceptionExpectedAmount(r), paid = Σ r.paid, matchRate = แถวที่ isMatchedStatus / ทั้งหมด × 100,
  // atRisk = Σ financialRisk ของงาน และค่าทั้งหมดคำนวณในเทสต์จาก out.recon/out.exceptions
});
test('pp summary: rows outside the FY are left out and E.state.recon is restored', () => {});
```

- [ ] **Step 3: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 4: Commit** `feat(pp): dashboard summary numbers`

---

### Task 9: อ่านแท็บชีตเป็นแถว คีย์คงที่ และช่วงปีงบ

**Files:**
- Create: `gas/src/PpSource.js`
- Test: `tests/gas/pp-source.test.js`

**Interfaces:**
- Consumes: `ppEngineBuild_` (ใช้ตัวช่วย `normHN`, `normCID`, `thaiDateToISO`, `correctServiceDateByVN`, `normREP`, `num`, `normText`)
- Produces:
  - `SourceFile = { title, tabs: [{ title, values: string[][], rowCount, colCount }] }`
  - `ppParseServiceTabs_(E, file: SourceFile): { rows: ServiceRow[], tabsRead, tabsSkipped: string[], warnings: string[] }`
    - ใช้กติกา 6337–6365 อ่านคอลัมน์ A:AZ และหาแถวหัวใน 12 แถวแรก
    - ตัวช่วย `headerRowLocal`, `headerIdx`, `rowVal` และ `extractTime` มาจาก 6261–6313 ให้พอร์ตไว้ในไฟล์นี้เป็น `ppHeaderRow_`, `ppHeaderIdx_`, `ppRowVal_` และ `ppExtractTime_`
  - `ppParseStatementTabs_(E, file): { rows: StatementRow[], tabsRead, tabsSkipped, warnings }`
    - ใช้กติกา 6389–6446 โดยเงื่อนไข `columnCount<35` ใช้ `colCount` ของแท็บ
    - `file` ของแต่ละแถวใช้ชื่อไฟล์
  - `ppServiceKeyBase_(r): string` คือ `[r.hn || 'C' + r.cid, r.date, r.time, r.claim_reference, r.service_type, r.item_detail, r.source_sheet].join('|')`
  - `ppAssignServiceKeys_(rows): rows` ตั้ง `r._key` เป็น base และต่อ `'#' + n` เมื่อ base ซ้ำเป็นครั้งที่ n (n ≥ 2) ตามลำดับที่อ่าน
  - ข้อความใน `warnings` มีได้แค่ชื่อแท็บและจำนวน ห้ามมีค่าจากแถว

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp source: header on row 3, junk above, rows parsed like legacy', () => {});
test('pp source: tab without VN/HN/date header is skipped and named in tabsSkipped', () => {});
test('pp source: dates as Excel serial and BE text', () => {
  // วันที่ตรวจ '45931' และ '01/10/2568' ต้องได้ date '2025-10-01' ทั้งคู่
});
test('pp source: aux tail columns go to aux_service_text', () => {});
test('pp source: statement PP from column AI, or the PP header when the tab has < 35 columns', () => {});
test('pp source: keys survive inserted rows and a REP filled in later; identical rows get #2', () => {
  const k1 = keys(parse(TAB));
  const k2 = keys(parse(insertRowAbove(fillRep(TAB, 'R1'))));
  assert.deepEqual(k2.filter((k) => k1.includes(k)), k1);
});
test('pp source: warnings carry no cell values', () => { assertNoPpPii(result.warnings); });
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): parse service and statement tabs with stable keys`

---

### Task 10: ที่เก็บ IRC-PP สิทธิ์ setup และ trigger

**Files:**
- Modify:
  - `gas/src/Config.js` (เพิ่ม `SCHEMA.pp`, `PP_RESULT_COLUMNS`, ค่า `CONFIG.PP_*`)
  - `gas/src/Roles.js`, `gas/src/Services.js`, `gas/src/Setup.js`
  - `tests/helpers/fakes.js`, `tests/gas/roles.test.js`, `tests/gas/services.test.js`, `tests/gas/setup.test.js`
- Create: `gas/src/PpStore.js`

**Interfaces:**
- Produces:
  - `SCHEMA.pp`:
    ```text
    SETTINGS: key, value, updated_at, updated_by
    PRICES:   fy, code, category, name, rate, unit, source, evidence, updated_at, updated_by
    CASES:    case_key, case_id, fy, anchor_kind, exc_type, fund, month, service_label, svc_keys, manual_state,
              assignee, note, open, first_seen_run, last_seen_run, updated_at, updated_by
    CASE_LOG: ts, case_key, case_id, username, from_state, to_state, note, source
    VERIFY:   verify_id, fy, stm_key, alloc_json, note, status, by, at, revoked_by, revoked_at, revoke_note
    PATTERNS: pattern_id, fy, components_json, total, cases_n, active, promoted_by, promoted_at
    SYNC_LOG: run_id, fy, trigger, by, started_at, finished_at, status, slot, svc_rows, stm_rows, tabs_read,
              tabs_skipped, warnings, ms
    ```
  - `PP_RESULT_COLUMNS`:
    ```text
    SVC: run_id, svc_id, svc_key, case_id, date, month, fund, service, hn, cid, name, rep, seq, ref_source,
         expected, paid, status, rule, stm_ids
    STM: run_id, stm_id, stm_key, rep, date, month, pp, status, svc_ids
    EXC: run_id, case_id, type, score, level, risk, days, reason, recommendation, fund, month, service,
         hn, cid, name, svc_ids, stm_ids
    AGG: run_id, kind, key, value_json
    ```
  - ค่าคงที่ใน `CONFIG`:

    | ค่า | ขนาด |
    |---|---|
    | `PP_SYNC_LEASE_MS` | 480000 |
    | `PP_SYNC_BUDGET_MS` | 240000 |
    | `PP_PAGE_SIZE` | 100 |
    | `PP_NOTE_MAX` | 500 |
    | `PP_BULK_MAX` | 5000 |
    | `PP_PATTERN_MIN_CASES` | 3 |
    | `PP_PREV_FY_UNTIL_MMDD` | `'03-31'` |
    | `PP_NIGHTLY_HOURS` | `[2, 3]` |

  - `ROLE_CAPS`:
    - `pp.cases.edit` ให้ AUDITOR, CLAIM_STAFF และ ADMIN
    - `pp.verify` ให้ CLAIM_STAFF และ ADMIN
  - `svc.store('pp')` เป็น store ที่ใช้ lock และ `svc.store('pp:raw')` เป็น store ที่ไม่ใช้ lock โดยทั้งคู่ชี้ไปที่ Script Property `PP_SPREADSHEET_ID` ถ้ายังไม่มี property ให้ throw `apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน PP Claim กรุณารัน setup อีกครั้ง')`
  - `svc.source.tabs(id, endCol: 'AZ'|'AP'): SourceFile` อ่านด้วย `getDisplayValues` ช่วง A1:endCol ถึง `getLastRow()` โดย `rowCount`/`colCount` คือ `getMaxRows()`/`getMaxColumns()`
  - `svc.source.meta(id): { title, tabs: [{ title, rowCount, colCount }] }`
  - `svc.source.*` ที่เปิดไฟล์ไม่ได้ให้ throw `apiError_('UPSTREAM_FAILED', 'เปิดไฟล์ต้นทางไม่ได้ ตรวจ ID และสิทธิ์การอ่าน')`
  - `makeFakeSvc({ sources })` ใน fakes:
    - `sources = { [id]: SourceFile }`
    - `sheets.pp` มีชีตตาม `SCHEMA.pp`
    - `'pp:raw'` ใช้ข้อมูลเดียวกับ `pp` แต่ไม่ผ่าน `lockedStore_`
    - มี set `failSource` สำหรับ id ที่ต้องเปิดไม่ได้
  - `PpStore.js`:
    - `ppSettings_(svc): {[key]: string}`
    - `ppSetSettings_(svc, map, username)` อัปเดตแถวที่มีอยู่หรือเพิ่มแถวใหม่ภายใน lock
    - `ppPricesOf_(svc, fy): PriceRow[]` คืน `rate` เป็นตัวเลข
  - `Setup.js`:
    - เรียก `provisionSpreadsheet_(props, 'PP_SPREADSHEET_ID', 'IRC-PP', SCHEMA.pp, log)`
    - เรียก `seedIfEmpty_(pp.ss, 'PRICES', ppSeedPriceRows_(2569), log, SCHEMA.pp)`
    - เรียก `ppEnsureNightlyTriggers_(log)` ซึ่งติดตั้ง trigger รายวันของ `ppNightlySync` ที่ชั่วโมง 2 และ 3 เฉพาะชั่วโมงที่ยังไม่มี

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('roles: pp.cases.edit for AUDITOR/CLAIM_STAFF/ADMIN, pp.verify for CLAIM_STAFF/ADMIN only', () => {});
test('fakes: pp and pp:raw share rows; pp:raw writes do not take the lock', () => {});
test('services: store pp without PP_SPREADSHEET_ID says to run setup', () => {});
test('setup: IRC-PP provisioned, 81 prices for 2569, nightly triggers at 2 and 3 installed once across two runs', () => {
  // ใช้ stub ใน tests/helpers/sheets-stub.js และเพิ่ม ScriptApp stub ที่บันทึก newTrigger(...).timeBased().everyDays(1).atHour(h).create()
});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): IRC-PP store, caps, source reader, setup and triggers`

---

### Task 11: action ตั้งค่า (ไฟล์ ราคา ตรวจไฟล์ สุขภาพกฎ)

**Files:**
- Create: `gas/src/PpSettings.js`
- Modify: `gas/src/Router.js`, `tests/gas/router.test.js` (ถ้าเทสต์นั้นตรึงรายการ action ไว้)
- Test: `tests/gas/pp-settings.test.js`

**Interfaces:**
- Consumes: `ppSettings_`, `ppSetSettings_`, `ppPricesOf_`, `svc.source.meta/tabs`, `ppBindRules_`, `ppParseServiceTabs_`, `ppParseStatementTabs_`
- Produces (ทุก action ใช้ cap `admin`):
  - `ppParseSheetId_(text): string` รับ ID หรือ URL ที่มี `/d/<id>` แล้วคืน id ที่ตรง `^[A-Za-z0-9_-]{20,}$` ถ้าไม่ตรงให้ throw `INVALID_INPUT` ด้วยข้อความ "ID ไฟล์ไม่ถูกต้อง"
  - `pp.settings.get {fy}` ใช้ `ppSettingsGet_` คืนค่าดังนี้:
    ```text
    { fy, files: { service: string[], statement: string[] },
      neighborHints: [{ fy, side, id }],
      prices: PriceRow[], canCopyFrom: number|null,
      ruleHealth: disabled[], basketTotals: [{ id, label, total }],
      sync: { lastNightlyOn: ค่า fy.<fy>.nightly_on หรือ '', last: SYNC_LOG rows ≤ 10 },
      refSummary, patterns: PATTERNS rows ของปีงบ,
      promotable: [{ patternId, count }], staleVerifications: VERIFY rows ที่ status 'stale' }
    ```
    - `neighborHints` คือไฟล์ของปีงบ fy±1 ที่ยังไม่อยู่ในรายการของปีงบนี้
    - `refSummary` อ่านจาก AGG ของช่องที่ใช้อยู่
  - `pp.settings.saveFiles {fy, service: string[], statement: string[]}` ใช้ `ppSettingsSaveFiles_`
    - ทุกค่าผ่าน `ppParseSheetId_` แล้วตัดค่าซ้ำ
    - บันทึกลง `fy.<fy>.service_ids` และ `fy.<fy>.statement_ids` เป็น JSON
    - ถ้าปีงบนี้ยังไม่มีราคาแต่ปีก่อนมี ให้คัดลอกราคาปีก่อนมาพร้อม `code`
    - บันทึก AUDIT `pp.files.save` โดยใส่เฉพาะจำนวนไฟล์ ไม่ใส่ ID
  - `pp.sources.check {id}` ใช้ `ppSourcesCheck_` คืน `{ title, tabs: [{ title, rows, kind: 'service'|'statement'|'skip' }] }` โดยไม่คืนค่าในแถวใด ๆ
  - `pp.prices.save {fy, rows}` ใช้ `ppPricesSave_` แทนที่แถวทั้งปีงบ
    - คง `code` เดิมไว้ แถวใหม่ได้ `'P-' + uuid 8 ตัว`
    - `rate` ต้องเป็นตัวเลข ≥ 0 และ `name` ต้องไม่ว่าง
    - `code` ต้องไม่ซ้ำกัน
    - บันทึก AUDIT `pp.prices.save` ใส่ `{ fy, rows: n }`
  - `pp.prices.copyFrom {fy, fromFy}` ใช้ `ppPricesCopyFrom_` ถ้าปีงบปลายทางมีราคาอยู่แล้วให้ตอบ `CONFLICT`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp settings: saveFiles accepts a full sheet URL', () => {
  call(f, admin, 'pp.settings.saveFiles', { fy: 2570, service: ['https://docs.google.com/spreadsheets/d/' + ID_A + '/edit#gid=0'], statement: [ID_B] });
  assert.deepEqual(JSON.parse(setting(f, 'fy.2570.service_ids')), [ID_A]);
});
test('pp settings: a bad id is INVALID_INPUT', () => {});
test('pp settings: first saveFiles of an empty FY copies the previous FY prices with codes', () => {});
test('pp settings: neighbor hint when FY 2569 files are missing from FY 2570', () => {});
test('pp settings: prices.save keeps codes, gives new rows P- codes, rejects duplicate codes and negative rates', () => {});
test('pp settings: ruleHealth lists a rule whose price row was deleted', () => {});
test('pp settings: sources.check reports tab kinds and no cell values', () => { assertNoPpPii(res); });
test('pp settings: CLAIM_STAFF is FORBIDDEN; AUDIT rows carry no sheet ids', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ดและลง action ใน `actionTable_` → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): settings actions for files, prices and rule health`

---

### Task 12: การซิงก์

**Files:**
- Create: `gas/src/PpSync.js`
- Modify: `gas/src/Router.js`, `tests/helpers/pp.js` (เพิ่ม `toTabs(scenarioRows, kind): SourceFile` ที่แปลงแถวกลับเป็นแท็บพร้อมแถวหัวแบบเดียวกับไฟล์จริง)
- Test: `tests/gas/pp-sync.test.js`

**Interfaces:**
- Consumes: `svc.source.tabs`, `ppParse*`, `ppAssignServiceKeys_`, `ppRunEngine_`, `ppExceptionAnchor_`, `ppSummarize_`, `ppInFy_`, `ppPricesOf_`, `ppSettings_`, `ppSetSettings_`, `PP_RESULT_COLUMNS`
- Produces:
  - `ppSync_(svc, fy, opts: { trigger:'manual'|'nightly', username, budgetMs? }): { runId, status:'ok'|'failed'|'timeout', svcRows, stmRows, ms, message? }` ทำงานตามลำดับนี้:
    1. **จองสัญญาเช่า:** อ่านและเขียน `PP_SYNC_LEASE` = JSON `{fy, runId, exp}` ภายใน `svc.lock.withLock`
       - ถ้ามีสัญญาที่ `exp` ยังมากกว่าเวลาปัจจุบัน ให้ throw `CONFLICT` "กำลังซิงก์อยู่"
       - สัญญาที่หมดอายุแล้วแทนที่ได้
    2. **อ่านไฟล์:** อ่านทุกไฟล์ในรายการของปีงบตามลำดับในรายการ ฝั่งทะเบียนอ่าน `'AZ'` ฝั่ง Statement อ่าน `'AP'` แล้วแปลงเป็นแถวและตั้งคีย์
       - ถ้าแถวบริการรวมทุกไฟล์เป็น 0 ให้ล้มด้วยข้อความ "ไม่พบแถวบริการในไฟล์ทะเบียน ตรวจว่าใส่ไฟล์ถูกฝั่ง"
       - ถ้าปีงบนี้ไม่มีราคา ให้ล้มด้วยข้อความ "ยังไม่มีตารางราคาของปีงบนี้"
    3. **รันเครื่องคิด:** เรียก `ppRunEngine_` กับทุกแถวที่อ่านได้ ส่ง VERIFY ที่ `status='active'` และ PATTERNS ที่ `active='TRUE'` ของปีงบนี้เข้าไปด้วย
    4. **ตัดตามปีงบ:** เก็บเฉพาะบริการ แถว Statement และงานที่แถวยึดอยู่ในปีงบนี้ แล้วคำนวณ `ppSummarize_`
    5. **ตรวจเวลา:** ถ้าเวลาที่ใช้มากกว่า `budgetMs ?? CONFIG.PP_SYNC_BUDGET_MS` ให้จบด้วย `status:'timeout'` โดยไม่เขียนอะไร
    6. **เขียนช่องผล:**
       - ช่องที่จะเขียนคือช่องตรงข้ามกับ `fy.<fy>.slot` (ค่าเริ่มคือ A)
       - เรียก `ensureSheet` และ `writeAll` ของ `SVC_<fy>_<slot>`, `STM_…`, `EXC_…` และ `AGG_…` ผ่าน `svc.store('pp:raw')`
       - `svc_id` และ `stm_id` ตั้งด้วย `svc.crypto.uuid()` ตัดเหลือ 16 ตัวอักษร
       - AGG มีหนึ่งแถวต่อ `kind` ได้แก่ `cards`, `months`, `funds`, `services`, `refs` และ `ruleHealth` โดยใช้ `key` เป็น `''`
    7. **อัปเดต CASES ภายใน lock:** อ่าน CASES ตอนนั้นใหม่ แล้วใช้ `patchMany` หรือ `append` โดยไม่แตะ `manual_state`, `assignee` และ `note`
       - งานใหม่ได้ `case_id` สุ่ม `manual_state` เป็น `TODO` และ `open` เป็น `TRUE`
       - ถ้าประเภทเปลี่ยน ให้แก้ `exc_type` และเพิ่ม CASE_LOG `source:'sync'` ที่มี `note:'ประเภทงาน <old> → <new>'`
       - งานของปีงบนี้ที่ไม่ปรากฏในรอบนี้ ได้ `open` เป็น `FALSE` และเพิ่ม CASE_LOG `note:'ปิดจากข้อมูลต้นทาง'`
       - งานที่ปิดแล้วกลับมา ได้ `open` เป็น `TRUE` และเพิ่ม CASE_LOG `note:'เปิดใหม่จากข้อมูลต้นทาง'`
       - ตั้ง `last_seen_run` ทุกงานที่ปรากฏในรอบนี้
       - คอลัมน์ `fund`, `month`, `service_label` และ `svc_keys` ใช้ค่าล่าสุด
    8. **ตรวจการยืนยันที่หมดผล:** VERIFY `active` ของปีงบนี้ที่ `stm_key` ไม่อยู่ในแถว Statement ที่อ่านได้ ให้เปลี่ยนเป็น `stale`
    9. **สลับตัวชี้และบันทึก:** ตั้ง `fy.<fy>.slot`, `fy.<fy>.run_id` และ `fy.<fy>.synced_at` แล้วเพิ่มแถว SYNC_LOG
    10. **ปล่อยสัญญาเช่า:** ทำใน `finally` เฉพาะเมื่อ `runId` ยังตรงกับของเรา
  - เมื่อเกิด error ให้เพิ่มแถว SYNC_LOG `status:'failed'` พร้อมข้อความทั่วไป
    - ถ้าเป็น `apiError_` ใช้ `apiMessage`
    - ถ้าไม่ใช่ ใช้ "เกิดข้อผิดพลาดระหว่างซิงก์"
    - ซิงก์ที่สั่งเองให้ throw ต่อ ซิงก์อัตโนมัติให้คืนผล
  - `pp.sync.run {fy}` ใช้ cap `admin` เรียก `ppSync_` และบันทึก AUDIT `pp.sync` ใส่ `{fy, status, svcRows, stmRows}`
  - `pp.sync.log {fy}` ใช้ cap `admin` คืน SYNC_LOG 10 แถวล่าสุด
  - `ppNightlyFys_(today:string, configured:number[]): number[]` คืน `[ปีงบปัจจุบัน, ปีงบก่อน]` ตัดปีงบที่ไม่ได้ตั้งค่าออก โดยปีงบก่อนอยู่ในรายการเฉพาะเมื่อ `today <= (prev-543)+'-'+PP_PREV_FY_UNTIL_MMDD`
  - `ppNightly_(svc)` ซิงก์ปีงบแรกใน `ppNightlyFys_` ที่ `fy.<fy>.nightly_on` ไม่เท่ากับวันนี้ ตั้งค่า `nightly_on` แล้วจบ ทำครั้งละหนึ่งปีงบต่อการทำงาน
  - `function ppNightlySync() { ppNightly_(makeServices_()); }`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

ใช้ `sources` ในตัวปลอมที่สร้างจากแถวของ `PP_SCENARIOS` แปลงกลับเป็นแท็บ ด้วยตัวช่วย `toTabs` ใน `tests/helpers/pp.js`

```js
test('pp sync: writes slot A, flips pointer, logs ok, rows only in FY', () => {});
test('pp sync: second run writes slot B; first slot left untouched', () => {});
test('pp sync: a failed slot write keeps the pointer on the previous slot', () => { f.failAppend.add('EXC_2569_B'); });
test('pp sync: registry with no service tab fails and keeps the previous slot', () => {});
test('pp sync: budgetMs 0 ends with timeout and writes nothing', () => {});
test('pp sync: concurrent run is CONFLICT; an expired lease is taken over; lease released after failure', () => {});
test('pp sync: never overwrites manual_state, assignee or note', () => {
  // CASES ของ anchor ที่จะเกิดมี manual_state IN_PROGRESS, assignee claim1 และ note 'โทรแล้ว' ก่อนซิงก์: หลังซิงก์ต้องคงค่าเดิม
});
test('pp sync: type change unpaid→partial keeps the case and logs it; vanished case closes; reappearing reopens', () => {});
test('pp sync: rows from a second file of the next FY count only in their own FY; no baht counted twice', () => {});
test('pp sync: active verification whose statement disappeared becomes stale', () => {});
test('pp sync: SYNC_LOG, CASE_LOG and AUDIT carry no PII or sheet ids', () => { assertNoPpPii(...); });
test('pp nightly: picks current FY then previous until 03-31; one FY per run; skips unconfigured', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): sync into A/B slots with lease, cases and nightly runs`

---

### Task 13: action อ่าน (แดชบอร์ด หน้าตรวจรายคน การ์ดหน้าแรก)

**Files:**
- Create: `gas/src/PpRead.js`
- Modify: `gas/src/Router.js`, `gas/src/Home.js` (เพิ่ม `PP: ppHomeCard_` ใน `homeProviders_` และใส่ `ppVersion_` ในคีย์แคช `home:`)
- Test: `tests/gas/pp-read.test.js`, `tests/gas/home.test.js`

**Interfaces:**
- Produces:
  - `ppActiveSlot_(svc, fy): { slot, runId, syncedAt } | null`
  - `ppVersion_(svc): string` คือ run_id ล่าสุดของทุกปีงบที่ต่อกัน ใช้ในคีย์แคช
  - `ppReadSlot_(svc, fy, kind: 'SVC'|'STM'|'EXC'|'AGG'): object[]` ใช้ `cacheGetJson_`/`cachePutJson_` กับคีย์ `'pp:' + kind + ':' + fy + ':' + runId`
  - `pp.dashboard {fy, month?}` ใช้ cap `view.summary` คืนค่าดังนี้:
    - ถ้ายังไม่ได้ตั้งค่าไฟล์ คืน `{ fy, empty:'not-configured' }`
    - ถ้ายังไม่เคยซิงก์ คืน `{ fy, empty:'not-synced' }`
    - ถ้ามีข้อมูล คืน `{ fy, syncedAt, lastRun:{status, finished_at}, cards, months, funds, services }`
    - ถ้ามี `month` ให้คิด cards, funds และ services ใหม่จาก SVC/EXC ของเดือนนั้น
  - `pp.services.list {fy, fund?, month?, status?, q?, page}` ใช้ cap `view.individual` คืน `{ rows, total, page, pages, funds, months }`
    - `q` ตัดเหลือเฉพาะตัวเลข ถ้ายาว ≤ 9 หลักให้เทียบ `normHN` กับ hn ถ้ายาว 13 หลักให้เทียบ cid แบบตรงตัว
    - rows ผ่าน `maskPerson_`
  - `pp.services.get {fy, id}` ใช้ cap `view.individual` คืนบริการ (ผ่าน mask) พร้อม `statements: [{ rep, date, pp, amount }]`, `rule` และ `refSource`
  - `ppHomeCard_(svc, fy)` คืนค่าดังนี้:
    - ถ้าไม่มีช่องผล คืน `{ state:'nodata' }`
    - ถ้ามี คืน `{ state:'ok', badge:{ label:'ได้รับ', value: recoveryPct, unit:'%' }, metrics:[{ label:'PP(AI) ที่ได้รับ', value: paid, unit:'บาท' }, { label:'Revenue at Risk', value: atRisk, unit:'บาท' }] }`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp dashboard: not-configured, not-synced, then numbers from AGG', () => {});
test('pp dashboard: PUBLIC sees totals only (no per-person fields anywhere)', () => { assertNoPpPii(res); });
test('pp services: EXECUTIVE gets masked name/cid/hn; CLAIM_STAFF sees HN (view.hn)', () => {});
test('pp services: search by HN works for EXECUTIVE but rows stay masked', () => {});
test('pp services: filters fund/month/status and 100-row pages', () => {});
test('pp read: cache key changes after a sync', () => {});
test('home: PP card ok/nodata and home cache key includes the PP version', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): dashboard, service list and home card actions`

---

### Task 14: action ศูนย์งาน

**Files:**
- Create: `gas/src/PpWork.js`
- Modify: `gas/src/Router.js`
- Test: `tests/gas/pp-work.test.js`

**Interfaces:**
- Produces:
  - `pp.work.list {fy, type?, level?, fund?, month?, state?, assignee?, mine?, page}` ใช้ cap `view.individual` คืน `{ rows, total, page, pages, facets: { types, funds, months, assignees } }`
    - แถวมาจาก EXC ของช่องที่ใช้อยู่ join กับ CASES ด้วย `case_id` เรียงตาม `score` จากมากไปน้อย
    - `state`:
      - `'open'` (ค่าเริ่มต้น) คืนงานที่เปิดทุกสถานะ
      - `'closed'` คืน CASES ที่ `open='FALSE'` ของปีงบ โดยใช้ `fund`, `month` และ `service_label` จาก CASES
      - ค่าอื่นคือสถานะติดตาม `TODO`, `IN_PROGRESS`, `RESUBMITTED` หรือ `WONT_FIX`
    - rows ผ่าน mask
  - `pp.work.get {fy, id}` ใช้ cap `view.individual` คืนค่าดังนี้:
    - งาน
    - `services` และ `statements` ที่เกี่ยวข้อง ผ่าน mask
    - `history` คือ CASE_LOG ของงานนี้
    - `related` คืองานอื่น (CASES) ที่ `svc_keys` มีบริการร่วมกัน ส่งแค่ `{ case_id, exc_type, manual_state, note, open }`
  - `pp.work.update {id, state?, assignee?, note?}` และ `pp.work.bulkUpdate {ids, state?, assignee?, note?}` ใช้ cap `pp.cases.edit`
    - ตรวจข้อมูลแบบเดียวกับ `dmisParseCaseEdit_` แต่ผู้รับผิดชอบต้องมี cap `pp.cases.edit`
    - `WONT_FIX` ต้องมีหมายเหตุที่ไม่ว่าง อาจเป็นหมายเหตุใหม่หรือหมายเหตุเดิมก็ได้
    - หมายเหตุผ่าน `maskIdsInText_` และยาวไม่เกิน `PP_NOTE_MAX`
    - `ids` มีได้ไม่เกิน `PP_BULK_MAX`
    - ทุกการแก้เพิ่ม CASE_LOG `source:'user'` และบันทึก AUDIT `pp.case.update` ที่ target เป็น `case_id`
  - `pp.work.assignees` ใช้ cap `pp.cases.edit` คืนผู้ใช้ที่ active และมี `pp.cases.edit`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp work: list sorted by score, joined with manual state, masked for EXECUTIVE', () => {});
test('pp work: closed filter shows cases closed by source data', () => {});
test('pp work: AUDITOR can update; VIEWER is FORBIDDEN on list; EXECUTIVE is FORBIDDEN on update', () => {});
test('pp work: WONT_FIX without any note is INVALID_INPUT; note IDs are masked', () => {});
test('pp work: assignee must hold pp.cases.edit', () => {});
test('pp work: get returns history and related cases of the same services', () => {});
test('pp work: bulk over 5000 ids is INVALID_INPUT', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): work queue actions`

---

### Task 15: ยืนยันยอดและยกรูปแบบเป็นตะกร้า

**Files:**
- Create: `gas/src/PpVerify.js`
- Modify: `gas/src/Router.js`
- Test: `tests/gas/pp-verify.test.js`

**Interfaces:**
- Consumes: SVC/STM ของช่องที่ใช้อยู่, `ppBindRules_`, `ppSync_` (ใช้ในเทสต์รวม)
- Produces:
  - `pp.verify.save {fy, stmId, alloc: [{ svcId, qty, amount }], note}` ใช้ cap `pp.verify`
    - แปลง `stmId`/`svcId` เป็น `stm_key`/`svc_key` ผ่าน SVC/STM
    - บริการทุกตัวต้องเป็นของผู้ป่วยคนเดียวกับแถว Statement และอยู่ในช่วง ±120 วัน
    - `qty` ต้องเป็นจำนวนเต็ม ≥ 1
    - ผลรวม `amount` เทียบหน่วยสตางค์ต้องเท่ากับ `pp` ของแถว Statement ถ้าไม่เท่าให้ตอบ `INVALID_INPUT` "ยอดรวมไม่เท่ากับ PP(AI)"
    - ต้องมีหมายเหตุ เว้นแต่ทุกบรรทัดมี `amount === Number(SVC.expected) × qty` (เทียบหน่วยสตางค์) กรณีอื่นที่ไม่แน่ใจให้ถือว่าต้องมีหมายเหตุ
    - เพิ่มแถว VERIFY `status:'active'` เก็บ `alloc_json` เป็น `Verification.alloc` ที่ใช้ `svcKey`
    - การยืนยันที่ใช้อยู่เดิมของ `stm_key` เดียวกันเปลี่ยนเป็น `revoked` ด้วย `revoke_note:'แทนที่ด้วยการยืนยันใหม่'`
    - บันทึก AUDIT `pp.verify`
    - คืน `{ verifyId, effective:'next-sync' }`
  - `pp.verify.revoke {verifyId, note}` ใช้ cap `pp.verify` ต้องมีหมายเหตุ
  - `ppPatternCandidates_(svc, fy): [{ patternId, components, total, count }]` จัดกลุ่ม VERIFY ที่ active ตาม `humanPatternId` ของแอปเดิม (2437–2493)
  - `pp.patterns.promote {fy, patternId}` ใช้ cap `admin` ถ้า `count < PP_PATTERN_MIN_CASES` ให้ตอบ `CONFLICT` ถ้าถึงให้เพิ่มแถว PATTERNS และบันทึก AUDIT
  - `pp.patterns.setActive {patternId, active}` ใช้ cap `admin`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp verify: sum must equal PP to the satang', () => {});
test('pp verify: a service of another patient is INVALID_INPUT', () => {});
test('pp verify: AUDITOR is FORBIDDEN; CLAIM_STAFF saves; second save supersedes the first', () => {});
test('pp verify: note required unless every line is SVC.expected × qty', () => {});
test('pp verify: after the next sync the ambiguous scenario becomes paid', () => {
  // seed ข้อมูลชุด ambiguous → ppSync_ → verify.save → ppSync_ → SVC ของบริการที่เลือกมี status 'paid'
});
test('pp patterns: promote needs 3 confirmations; setActive toggles', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): human verification and pattern promotion`

---

### Task 16: หน้าเว็บ เมนู route แดชบอร์ด และหัวข้อการ์ดหน้าแรก

**Files:**
- Modify:
  - `web/js/nav.js`, `web/js/app.js`, `web/js/views/home.js` (`HOME_SECTIONS` ให้หัวข้อ claim เป็น `['BILL','DMIS','PP','TLM']`)
  - `tests/web/nav.test.js`, `tests/web/home.test.js`
- Create: `web/js/pp/model.js`, `web/js/views/pp-dashboard.js`
- Test: `tests/web/pp-dashboard.test.js`

**Interfaces:**
- Produces:
  - `MODULES` ได้รายการใหม่ วางหลัง `DMIS`:
    ```js
    { code: 'PP', title: 'PP Claim', desc: 'ตรวจเงินชดเชยบริการส่งเสริมสุขภาพและป้องกันโรค (PP Fee Schedule) จาก Statement รายบริการ',
      icon: 'heart-pulse', group: 'รายได้-การเงิน', live: true, routes: { dashboard: '#/pp' },
      sub: { label: 'PP Claim', icon: 'heart-pulse' },
      extra: [
        { label: 'ศูนย์งานที่ต้องดำเนินการ', href: '#/pp/work', cap: 'view.individual', icon: 'list-checks' },
        { label: 'ตรวจรายกองทุน/รายคน', href: '#/pp/audit', cap: 'view.individual', icon: 'search' },
        { label: 'ตั้งค่า PP Claim', href: '#/pp/settings', cap: 'admin', icon: 'settings' },
      ] }
    ```
  - route `pp`, `pp/work`, `pp/audit` และ `pp/settings` ใน `app.js`
  - `web/js/pp/model.js`:
    - `PP_EMPTY_TEXT = { 'not-configured': 'ยังไม่ได้ตั้งค่าไฟล์ของปีงบ {fy}', 'not-synced': 'ยังไม่ได้ซิงก์ข้อมูลของปีงบ {fy}' }`
    - `dashboardModel(data, fy): { empty?, asOf, cards: [{ key, label, value, unit }], months, funds, services }`
      - ป้ายการ์ดได้แก่ มูลค่าตามสิทธิ, PP(AI) ที่ได้รับ, Revenue at Risk, อัตราจับคู่ และงานวิกฤต
      - `asOf` อยู่ในรูป "ข้อมูล ณ <วันเวลา พ.ศ.> (ซิงก์อัตโนมัติ|ซิงก์โดยผู้ดูแล)"
  - `pp-dashboard.js` ทำตามแบบ `views/dmis-dashboard.js` ทั้งหัวหน้า การ์ด กราฟ และตาราง และโหลดใหม่เมื่อเกิด `fy-changed`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('modules', () => assert.deepEqual(MODULES.map((m) => m.code), ['EXEC','BILL','FIN','FKPI','STRAT','DMIS','PP','AR','CHART','TLM','INST']));
test('pp dashboard model: five cards in order with the PP(AI) label, empty states name the FY', () => {});
test('pp dashboard model: never labels money as SMT PP', () => {});
test('home: claim section is BILL, DMIS, PP, TLM', () => {});
```

แก้เทสต์เดิมใน `nav.test.js` ที่ตรึงรายการโมดูล live และรายการโมดูลที่มี `extra` ให้มี `PP`

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): menu, routes, dashboard page and home section`

---

### Task 17: หน้าเว็บ ศูนย์งานที่ต้องดำเนินการ

**Files:**
- Create: `web/js/pp/work-model.js`, `web/js/pp/csv.js`, `web/js/views/pp-work.js`
- Test: `tests/web/pp-work.test.js`

**Interfaces:**
- Produces:
  - `TYPE_LABEL` ใช้ `label` ของ `EXCEPTION_META` เดิม (4955–4965) ยกเว้น `source-conflict`
  - `LEVEL_LABEL = { critical:'วิกฤต', high:'สูง', medium:'กลาง', low:'ต่ำ' }`
  - `STATE_LABEL = { TODO:'รอดำเนินการ', IN_PROGRESS:'กำลังดำเนินการ', RESUBMITTED:'ส่งเบิกแก้ไขแล้ว', WONT_FIX:'ไม่ดำเนินการ', CLOSED:'ปิดจากข้อมูลต้นทาง' }`
  - `verifyCheck(lines, pp): { ok, diff }` เทียบหน่วยสตางค์
  - `toCsv(headers: string[], rows: any[][]): string` คืน `'\uFEFF'` + บรรทัดที่คั่นด้วย CRLF
    - ช่องที่มี `,` `"` `\r` หรือ `\n` ถูกครอบด้วย `"` และ `"` ข้างในกลายเป็น `""`
    - `null` และ `undefined` กลายเป็นค่าว่าง
  - `downloadCsv(filename, text)` สร้าง Blob ชนิด `text/csv;charset=utf-8`
  - `pp-work.js`:
    - มีตัวกรองตาม spec ข้อ 6.2
    - ใช้ `collectAllPages(api, 'pp.work.list', snap)` สำหรับส่งออก
    - แผงรายละเอียดเรียก `pp.work.get`
    - ปุ่มแก้แสดงเฉพาะเมื่อ `hasCap('pp.cases.edit')`
    - กล่องยืนยันยอดแสดงเฉพาะเมื่อ `hasCap('pp.verify')` และงานมีแถว Statement ให้เลือก หลังบันทึกแสดง toast "บันทึกแล้ว จะเห็นผลหลังซิงก์รอบถัดไป"

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp csv: BOM, CRLF and quoting', () => {
  const s = toCsv(['ก', 'b'], [['a,b', 'he said "x"'], ['บรรทัด\nใหม่', null]]);
  assert.equal(s, '\uFEFFก,b\r\n"a,b","he said ""x"""\r\n"บรรทัด\nใหม่",\r\n');
});
test('pp work model: labels cover every type the engine emits; no source-conflict', () => {});
test('pp work model: verifyCheck compares in satang (0.1 + 0.2 vs 0.3 is ok)', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): work queue page`

---

### Task 18: หน้าเว็บ ตรวจรายกองทุน/รายคน

**Files:**
- Create: `web/js/pp/audit-model.js`, `web/js/views/pp-audit.js`
- Test: `tests/web/pp-audit.test.js`

**Interfaces:**
- Produces:
  - `STATUS_LABEL` ใช้ข้อความของ `statusBadge` เดิม (2813)
  - `REF_SOURCE_LABEL = { raw:'ทะเบียน', sameDay:'บริการวันเดียวกัน', backfill:'Statement', none:'ไม่มี' }`
  - `normalizeQuery(q): string` คืนเฉพาะตัวเลขเมื่อยาว 1–9 หรือ 13 หลัก กรณีอื่นคืน `''`
  - `pp-audit.js` มีตัวกรองกองทุน เดือน และสถานะ ช่องค้นหา ปุ่มส่งออก CSV (`toCsv`) และแผงรายละเอียดที่เรียก `pp.services.get`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp audit: normalizeQuery keeps HN and 13-digit CID, drops names', () => {});
test('pp audit: labels for every status and ref source', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): fund and person audit page`

---

### Task 19: หน้าเว็บ ตั้งค่า PP Claim

**Files:**
- Create: `web/js/pp/settings-model.js`, `web/js/views/pp-settings.js`
- Test: `tests/web/pp-settings.test.js`

**Interfaces:**
- Produces:
  - `parseSheetId(text): string|null` ใช้กติกาเดียวกับ `ppParseSheetId_`
  - `priceRowsValid(rows): { ok, errors: [{ index, field, message }] }`
  - `syncRowLabel(row)` แปลงสถานะการซิงก์เป็นข้อความ ได้แก่ สำเร็จ, ล้ม — <ข้อความ> และ เกินเวลา
  - `pp-settings.js` แสดง 6 ส่วนตาม spec ข้อ 6.4
    - ปุ่ม "เพิ่มให้ปีงบนี้" ของแต่ละรายการใน `neighborHints`
    - ปุ่ม "ซิงก์ตอนนี้" เรียก `pp.sync.run` และปิดปุ่มระหว่างรอ
    - ผู้ที่ไม่มี cap `admin` เห็นข้อความไม่มีสิทธิ์ ตามแบบ `views/dmis-settings.js`

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('pp settings model: parseSheetId takes a URL or an id and rejects junk', () => {});
test('pp settings model: priceRowsValid flags empty names, negative or non-numeric rates, duplicate codes', () => {});
test('pp settings model: syncRowLabel for ok, failed, timeout', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: Commit** `feat(pp): settings page`

---

### Task 20: ข้อมูลจำลองสำหรับ `npm run dev` และการตรวจรอบสุดท้าย

**Files:**
- Modify: `scripts/dev-data.mjs`, `scripts/dev-server.mjs`
- Test: `tests/web/dev-data-pp.test.js`

**Interfaces:**
- Produces:
  - `makePpDevSources(): { files: { [fy]: { service: string[], statement: string[] } }, sources: { [id]: SourceFile } }` สร้างข้อมูลปีงบ 2569 และ 2570
    - ไฟล์ทะเบียนมีแท็บ "ฝากครรภ์", "วางแผนครอบครัว" และ "ทันตกรรม" ไฟล์ Statement มีแท็บ "Statement"
    - ข้อมูลครอบทุกประเภทงาน
    - มีบริการเดือน ก.ย./ต.ค. 2569 ที่คร่อมรอยต่อปีงบ
    - id ของไฟล์จำลองเป็นสตริงยาว 24 ตัวที่ขึ้นต้นด้วย `devpp`
  - dev server ตั้งไฟล์ของทั้งสองปีงบผ่าน `pp.settings.saveFiles` แล้วเรียก `ppSync_` ของปีงบ 2569 และ 2570 ตอนเริ่ม

- [ ] **Step 1: เขียนเทสต์ที่ต้องไม่ผ่าน**

```js
test('dev pp: HN 99…, no 13-digit numbers, fake names only', () => {});
test('dev pp: syncing both FYs gives non-empty AGG, open cases of every type, and no baht counted twice', () => {});
```

- [ ] **Step 2: รันเทสต์ต้องไม่ผ่าน → เขียนโค้ด → รันเทสต์ต้องผ่าน และ `npm test` ต้องผ่านทั้งหมด**

- [ ] **Step 3: ตรวจด้วยตา** รัน `npm run dev` แล้วเปิด `http://localhost:5173/#/pp` ตรวจ 4 หน้าด้วยบัญชี admin และบัญชี executive ตามรายการนี้:
  - executive เห็นชื่อ เลขบัตร และ HN ถูกปิด
  - เมนูตั้งค่าไม่แสดงให้ executive
  - การ์ดหน้าแรกอยู่ในหัวข้อ "การเรียกเก็บและเงินชดเชย"

- [ ] **Step 4: ตรวจรอบสุดท้าย**

Run: `git diff main --stat` และ `git diff main | grep -nE '[0-9]{13}|AIza'`
Expected: ไม่มีไฟล์ใน `pp-claim-intelligence-main/`, `scripts/vendor/` หรือ `data-private/` และคำสั่ง grep ต้องไม่มีผล

- [ ] **Step 5: Commit** `feat(pp): dev data and dev server sync`
