# แผน 7: ทะเบียนคุมลูกหนี้ IPD ใน IRC (R1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เจ้าหน้าที่งานประกันทำทะเบียนลูกหนี้ผู้ป่วยในใน IRC ได้ครบ แทน Google Sheet ได้แก่ นำเข้าไฟล์ตั้งหนี้ HOSxP นำเข้า REP/Statement ปรับปรุงลูกหนี้รายตัว ลงรับเงินต่องวด ดูรายงาน และย้ายทะเบียนเดิมเข้ามาครั้งเดียว

**Architecture:** ทะเบียนเก็บในสเปรดชีตของตัวเอง ("IRC-AR-IPD") ผ่าน `svc.store('ar:IPD')` โดยมี CASES หนึ่งแถวต่อลูกหนี้ LOG แบบเพิ่มอย่างเดียว RESULTS ต่อ (ราย × งวด) และ REFS ต่องวด กติกาคำนวณอยู่ในฟังก์ชันบริสุทธิ์ `arCaseCalc_` ที่ทุกหน้าใช้ร่วมกัน ไฟล์ Excel อ่านในเบราว์เซอร์เป็นแถวเรียบ แล้วส่งเป็นชุดเข้า STAGE (begin → chunk → preview → commit) เพื่อให้หลังบ้านตรวจซ้ำ/ขัดแย้งก่อนเขียนจริงในครั้งเดียว

**Tech Stack:** Google Apps Script (V8), Node 22 `node --test`, ES modules ไม่มี build, SheetJS 0.20.3 (มีอยู่แล้ว), Chart.js 4.4.7, lucide 0.263.0

**Spec:** `docs/superpowers/specs/2026-12-17-irc-ar-register-design.md` (ทั้งฉบับ, R1 = หัวข้อ 6 และ 7) · กติกาเดิม: `docs/specs/2026-12-15-irc-phase1-design.md` หัวข้อ 7.4, 7.5

## Global Constraints

- ไม่มี build step; CDN ที่ปักรุ่นเท่านั้น; UI ภาษาไทย วันที่แสดงเป็น พ.ศ.; ไม่แสดง 0 หรือเลขสมมติระหว่างโหลด ไม่มีข้อมูล → "ยังไม่มีข้อมูล"
- รูปแบบคำตอบและรหัส error 7 ตัวตามแผน 1; ทุกการตรวจสิทธิ์อยู่หลังบ้าน (`actionTable_` + `requireCap_`)
- `gas/src`: top level มีแค่ `function` และ `const` แบบ literal, helper ลงท้าย `_`, ชื่อห้ามซ้ำข้ามไฟล์ (ชื่อใน `Ar.js` เดิม: `arCanon_ arNum_ arExtract_ arFindHeader_ arRow_ arNormalize_ arLoad_ arData_ arHomeCard_`); แตะ Google เฉพาะใน Services/Store/Main/Setup
- เก็บทุกค่าเป็นข้อความ: วันที่ `YYYY-MM-DD` ค.ศ., เงินปัด 2 ตำแหน่ง (`arRound2_`) เขียนเป็น `String(n)`; ชื่อสิทธิเทียบกันหลังตัดช่องว่างซ้ำ (`arNormRight_`)
- **การปิดข้อมูล:** ไม่เก็บ CID; เบราว์เซอร์อ้างรายตัวด้วย `case_id` (สุ่ม) เท่านั้น ไม่ใช้ `case_key`; ชื่อผ่าน `maskName_` เว้นแต่ `ctx.unmasked`; AN และ HN เต็มเฉพาะผู้มี `view.hn` ผู้อื่นได้ `maskHn_`; ค้นด้วย AN/HN: ผู้มี `view.hn` ค้นบางส่วนได้ ผู้อื่นต้องตรงทั้งเลข; ค้นด้วยชื่อเฉพาะตอน unmasked
- **ห้ามมีชื่อ HN หรือ AN ใน AUDIT, log, ข้อความ error** — error อ้าง "แถวที่ n" เท่านั้น; AUDIT ใช้ module `'ar'` target เป็นรหัสทะเบียน เลขงวด หรือ `case_id`
- ทุกการเขียนอยู่ใน `svc.lock.withLock`; ทุก action ที่เปลี่ยนข้อมูลเรียก `arBumpVersion_(svc, reg)` หนึ่งครั้ง; cache ผลสรุปใส่เลขรุ่นในคีย์ อายุ `CONFIG.AR_CACHE_TTL_SEC` (600)
- ข้อความจากไฟล์และชีตผ่าน `html`/`esc` ทุกที่
- **ข้อมูลจริง (คัดจาก memory `irc-data-private-rule` ห้ามละเว้น):** `C:/Projects/Intelligence Revenue Center/data-private/` มีข้อมูลผู้ป่วยจริง (ชื่อ, CID, HIV DNAP) — subagent ห้ามเปิด list glob หรือ grep โฟลเดอร์นี้; ผู้ควบคุมพิมพ์ได้เฉพาะยอดรวมหรือหัวคอลัมน์ (ปิด CID และชื่อ); ห้าม commit คัดลอก เผยแพร่ หรือพิมพ์แถวจากโฟลเดอร์นี้; โฟลเดอร์ระบบเดิม 5 โฟลเดอร์ห้าม track และห้ามแก้; fixture สังเคราะห์เท่านั้น (HN/AN `99…`, ไม่มีเลข 13 หลัก); ก่อนรวมงานสแกน diff หาเลข 13 หลักและ `AIza`
- ห้าม commit `.xlsx/.xls/.csv`, `data-private/`, `scripts/vendor/`

## Review Focus

1. นำเข้าไฟล์ตั้งหนี้เดิมซ้ำ หรือ REP ไฟล์เดิมซ้ำ → ยอดไม่เพิ่ม: ตั้งหนี้ซ้ำยอดเท่าเดิมถูกข้าม, ยอดต่างขึ้นเป็นรายการขัดแย้ง และกด "ปรับตามไฟล์ใหม่" ซ้ำไม่บวกซ้ำ; REP (ราย, งวด) เดิมถูกนับเป็น "ซ้ำ" (Task 3, 4)
2. AN/HN/ชื่อจากไฟล์ไม่ไปโผล่ใน AUDIT หรือข้อความ error ของทุก action (begin/chunk/preview/commit/adjust/receive/void) และ EXECUTIVE เห็น AN/HN แบบปิดในรายการ รายงาน และรายการขัดแย้ง (Task 2–6)
3. เบราว์เซอร์ปิดหน้าไประหว่างนำเข้า → ข้อมูลไม่เข้าทะเบียนครึ่งเดียว (STAGE ไม่ถูกนับ), ผู้อื่นนำเข้าพร้อมกันได้ `CONFLICT`, ตัวเองเริ่มใหม่ได้ทันทีโดยของค้างถูกล้าง (Task 3)
4. ไฟล์ HOSxP ที่ตัวเลขเป็นข้อความมีจุลภาค วันที่เป็นเลขลำดับ Excel หรือปี ค.ศ. แถว "รวม" และแถวว่าง → อ่านถูกและข้าม; ไฟล์ผิดชนิด → ข้อความไทยชัดเจน ไม่ใช่ตารางว่าง (Task 7)
5. ลงรับเงินงวดหนึ่งของรายที่มีสองงวด → ยังเป็น "ค้างชำระ" จนลงรับครบทุกงวด; REP งวดใหม่เข้ามาหลังลงรับแล้ว → กลับเป็นค้างชำระ (Task 4, 5)

---

### Task 1: ที่เก็บทะเบียน สิทธิ์ และ `patchMany`

**Files:**
- Create: `gas/src/ArStore.js`, `tests/gas/ar-store.test.js`
- Modify: `gas/src/Config.js`, `gas/src/Services.js`, `gas/src/Store.js`, `gas/src/Setup.js`, `gas/src/Roles.js`, `tests/helpers/fakes.js`, `tests/gas/sheets-store.test.js`, `tests/gas/services.test.js`, `tests/gas/setup.test.js`, `tests/gas/roles.test.js`, `tests/gas/fakes.test.js`

**Interfaces:**
- Produces (Config.js):
  - `CONFIG.AR_CHUNK_MAX: 500`, `AR_MAX_ROWS: 30000`, `AR_IMPORT_IDLE_SEC: 600`, `AR_CELL_WARN: 8000000`, `AR_CELL_LIMIT: 10000000`, `AR_CACHE_TTL_SEC: 600`, `AR_PAGE_SIZE: 100`
  - `AR_REGISTERS = { IPD: { prop: 'AR_IPD_SPREADSHEET_ID', title: 'IRC-AR-IPD', label: 'ผู้ป่วยใน' } }`
  - `SCHEMA.ar`:
    - `CASES: ['case_key','case_id','an','hn','name','admit_date','disch_date','right_name','origin_right','kind','setup_amount','gross_amount','adj_amount','comp','refs','received_date','receipt_no','source','import_id','note','created_at','updated_at']`
    - `RESULTS: ['case_key','ref','payer','comp','import_id','created_at','void']`
    - `REFS: ['ref','payer','n_cases','total_comp','received_date','receipt_no','voucher_no','note','updated_at','updated_by']`
    - `LOG: ['ts','username','case_key','action','field','before','after','amount','right','ref','reason']` — `right` = ชื่อสิทธิที่ `amount` (ส่วนเปลี่ยนของ due) ลงบัญชี (ใช้ในรายงาน 5)
    - `MAPPING: ['right_name','group','ar_account','rev_account']`
    - `TEMPLATES: ['name','payer','signature','spec','updated_at','updated_by']`
    - `IMPORTS: ['import_id','kind','username','started_at','finished_at','file_names','row_count','rows_received','chunks_done','state','meta','result']`
    - `STAGE: ['import_id','seq','i','data']`
    - `SETTINGS: ['key','value','updated_at','updated_by']`
  - `AR_SETTING_DEFAULTS = { cr_right: 'กองทุนย่อยCENTRAL REIMBURSE', prb_right: '32 รถมี พ.ร.บ. (ส่งหลักฐานครบ)' }`
  - `AR_PAYERS = ['UC','จ่ายตรง','อปท.','กทม.','ขสมก./รฟท./ครูเอกชน','ประกันสังคม','พ.ร.บ.','ชำระเงิน','อื่น ๆ']`
  - `AR_TEMPLATE_SEED` = 4 แม่แบบ (spec ตาม Task 4): `จ่ายตรง IP` {payer 'จ่ายตรง', an 'AN', ref {col 'REP'}, comp ['พึงรับทั้งหมด'], cr []}; `อปท. IP` {payer 'อปท.', ref {col 'REP'}, comp ['ชดเชยสุทธิ']}; `ประกันสังคม IP` {payer 'ประกันสังคม', ref {col 'REP'}, comp ['พึงรับทั้งหมด']}; `UC IP Statement` {payer 'UC', ref {fixed: true}, comp ['ยอดชดเชยทั้งสิ้น'], cr []}
- Produces (Store/Services):
  - `store.patchMany(name, keyCol, patches)` — `patches` = `{ [key]: { col: value } }`; แก้แถวแรกที่ keyCol ตรง คอลัมน์ที่ไม่มีในหัวถูกข้าม; คืนจำนวน key ที่พบ ของจริง: อ่าน `getDataRange().getDisplayValues()` ครั้งเดียว แล้วเขียนคอลัมน์ที่แตะ คอลัมน์ละหนึ่ง `setValues` สูงเต็มข้อมูล (ค่าเดิมผ่าน `sheetCell_(sheetValue_(v))`); `lockedStore_` ครอบด้วย lock; fake ทำแบบเดียวกันในหน่วยความจำ
  - `svc.store('ar:IPD')` อ่าน Script Property ตาม `AR_REGISTERS[reg].prop`; reg ไม่รู้จัก → throw Error; property ว่าง → throw Error เหมือน DMIS
  - fake: `sheets['ar:IPD']` มีทุกชีตของ `SCHEMA.ar` ว่าง; `sheetColumns` ของ db ที่ขึ้นต้น `ar:` ใช้ `SCHEMA.ar`
- Produces (ArStore.js):
  - `arParseReg_(v)` → `'IPD'` หรือ `INVALID_INPUT` 'ไม่พบทะเบียนนี้'
  - `arStore_(svc, reg)` → `svc.store('ar:' + reg)`
  - `arVersion_(svc, reg)` → props `AR_<REG>_VER` หรือ `'0'`; `arBumpVersion_(svc, reg)`
  - `arRegSettings_(store)` → `{ cr_right, prb_right }` (SETTINGS ทับค่าตั้งต้น)
  - `arNewCaseId_(svc)` → 12 ตัวอักษรฐาน 16 จาก `svc.crypto.uuid()`
  - `arRound2_(n)` → number; `arNormRight_(s)` → ข้อความตัดช่องว่างซ้ำและหัวท้าย
  - `arTemplateSignature_(spec)` → ชื่อคอลัมน์ที่ spec อ้าง (an, ref.col, comp, cr) ไม่ซ้ำ เรียง ต่อด้วย `|`
  - `arSetupRows_()` → `{ SETTINGS: [2 แถวจาก AR_SETTING_DEFAULTS], TEMPLATES: [4 แถวจาก AR_TEMPLATE_SEED, spec เป็น JSON, signature จาก arTemplateSignature_] }`
- Setup: `setup()` เรียก `provisionSpreadsheet_(props, 'AR_IPD_SPREADSHEET_ID', 'IRC-AR-IPD', SCHEMA.ar, log)` ต่อทุก register แล้ว `seedIfEmpty_` SETTINGS และ TEMPLATES
- Roles: เพิ่ม `ar.import`, `ar.edit` ให้ CLAIM_STAFF และ ADMIN

- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - `sheets-store.test.js`: `patchMany('CASES','case_key',{K1:{comp:'5'},K3:{refs:'R1',ghost:'x'},NOPE:{comp:'1'}})` คืน 2; แถว K1/K3 เปลี่ยนเฉพาะคอลัมน์ที่สั่ง; ค่า `=1+1` ในแถวอื่นของคอลัมน์ที่แตะยังเป็นข้อความ (มี `'` นำ); stub นับ `setValues` = 2 (comp, refs)
  - `fakes.test.js`: `store('ar:IPD').read('CASES')` = []; patchMany ทำงานใต้ lock (appendLog held)
  - `services.test.js`: `store('ar:IPD')` ใช้ `AR_IPD_SPREADSHEET_ID`; `store('ar:XXX')` throw
  - `setup.test.js`: สร้าง IRC-AR-IPD ครบ 9 ชีต, SETTINGS 2 แถว, TEMPLATES 4 แถว; รันซ้ำไม่สร้างซ้ำไม่ seed ซ้ำ
  - `roles.test.js`: CLAIM_STAFF/ADMIN มี `ar.import`,`ar.edit`; AUDITOR/EXECUTIVE/VIEWER ไม่มี
  - `ar-store.test.js`: `arParseReg_('OPD_UC')` → INVALID_INPUT; `arRound2_(0.1+0.2)===0.3`; `arRound2_(-1.005)` ปัดแบบ half-away (`-1.01`); `arNormRight_('  32 รถมี  พ.ร.บ. ')==='32 รถมี พ.ร.บ.'`; `arBumpVersion_` 0→1→2; `arRegSettings_` ใช้ค่าตั้งต้นเมื่อ SETTINGS ว่าง
- [ ] **Step 2:** `npm test` → ล้มตามที่คาด
- [ ] **Step 3:** เขียนโค้ดตาม Interfaces
- [ ] **Step 4:** `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): register store, patchMany, setup and caps for the IPD register"`

---

### Task 2: กติกาคำนวณและการอ่านทะเบียน

**Files:**
- Create: `gas/src/ArCalc.js`, `gas/src/ArCases.js`, `tests/gas/ar-calc.test.js`, `tests/gas/ar-cases.test.js`, `tests/helpers/ar.js`
- Modify: `gas/src/Router.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: Task 1 ทั้งหมด, `dmisDayNum_(ymd)`, `maskName_`, `maskHn_`, `can_`, `audit_`
- Produces (ArCalc.js, บริสุทธิ์):
  - `AR_UNMAPPED = 'ยังไม่จับคู่สิทธิ'`, `AR_AGE_LABELS = ['30 วัน','90 วัน','ไม่เกิน 1 ปี','เกิน 1 ปี']`, `AR_AGE_NONE = 'ไม่ระบุ'`
  - `arMappingIndex_(rows)` → `{ [arNormRight_(right_name)]: { group, ar_account, rev_account } }`
  - `arAgeBucket_(days)` → ≤30 / ≤90 / ≤365 / มากกว่า (ติดลบนับเป็น '30 วัน'; null → `AR_AGE_NONE`)
  - `arCaseCalc_(c, mapIdx, today)` → `{ due, comp, hasRep, high, low, net, paid, received, outstanding, accrued, accruedLeft, group, arAccount, revAccount, mapped, setupMonth, paidMonth, ageDays, ageBucket }` ตาม spec 6.2 โดย `hasRep = c.refs !== ''`, **`paid = c.receipt_no !== ''`** (CASES.receipt_no ถูกตั้งเมื่อทุกงวดลงรับแล้วเท่านั้น ดู `arReceiptOf_`; ทะเบียนเดิมย้ายมาตามชีต), `setupMonth`/`paidMonth` = `'YYYY-MM'` หรือ `''`
  - `arReceiptOf_(refs, refMap)` → `{ received_date, receipt_no }`: refs ว่างหรือมีงวดที่ยังไม่มี receipt_no → ทั้งคู่ `''`; ครบ → ของงวดที่ received_date มากสุด (เท่ากันใช้ตัวท้ายในรายการ)
  - `arRefList_(s)` → array จาก `'R1|R2'` (ว่าง → [])
  - `arMonthBE_(ym)` → `'11/2569'` จาก `'2026-11'`, ว่าง → `'ไม่ระบุ'`
- Produces (ArCases.js):
  - `arLoadCases_(svc, reg)` → `{ store, cases, mapIdx, settings, today }` (อ่าน CASES กับ MAPPING ครั้งเดียว)
  - `arMaskCase_(c, calc, ctx)` → รูปเดียวที่ออกจากหลังบ้าน: `{ id, part, kind, an, hn, name, admit_date, disch_date, right_name, origin_right, group, ar_account, setup_amount, adj_amount, due, comp, high, low, net, received, outstanding, accrued, refs, received_date, receipt_no, status, ageBucket, note }` — `part` = ส่วนหลัง `:` ของ case_key (`''`, `CR`, `PRB`, `2`…), `status` = 'ชำระแล้ว'|'ค้างชำระ'; ไม่มี case_key
  - `ar.meta { reg }` cap `view.reports` → `{ reg, label, payers: AR_PAYERS, settings, mapping: [MAPPING rows], groups: [กลุ่มไม่ซ้ำ เรียง], counts: { cases, unmapped }, source }` (`source` จาก Task 6 ถ้ายังไม่มีให้คืน `'legacy'`)
  - `ar.cases.list { reg, group, right, kind, status ('paid'|'unpaid'|''), rep ('rep'|'norep'|''), month ('YYYY-MM'|''), ref, age, q, page }` cap `view.individual` → `{ rows, total, page, pageSize, totals: { due, comp, net, received, outstanding } }` เรียง disch_date ใหม่ก่อน แล้ว case_key; AUDIT `view.individual` target reg detail `{ page, hasQuery }`
  - `ar.cases.get { reg, id }` cap `view.individual` → `{ case: <arMaskCase_>, results: [{ref, payer, comp, void, created_at}], log: [{ts, username, action, field, before, after, amount, ref, reason}] }` (log ของแถวนี้ เรียงใหม่ก่อน; ฟิลด์ before/after ที่เป็น name ถูกปิดตามบทบาท); id ไม่พบ → INVALID_INPUT; AUDIT `view.individual` target id
- `tests/helpers/ar.js`: `seedAr(fake, { mapping, cases, results, refs })` เติมชีต `ar:IPD` ตรง ๆ, `AR_PII` = รายการ AN/HN/ชื่อสังเคราะห์ที่ใช้, `assertNoPii(rows)` ตรวจว่า JSON ไม่มีค่าใดใน `AR_PII`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (`today = '2026-12-15'`)
  - A: setup 10000 adj −500 comp 9000 refs 'R1' receipt '' → due 9500, high 500, low 0, net 9000, paid false, received 0, outstanding 9000
  - B: setup 8000 comp 8500 refs 'R2' receipt 'RC-1' received 2026-11-20 → high 0, low 500, net 8000, paid, received 8000, outstanding 0, accrued 500, accruedLeft 0, paidMonth '2026-11'
  - C: setup 5000 refs '' → hasRep false, high 0, low 0, net 5000, outstanding 5000
  - อายุ: disch 2026-11-15 → 30 '30 วัน'; 2026-11-14 → '90 วัน'; 2025-12-15 → 365 'ไม่เกิน 1 ปี'; 2025-12-14 → 'เกิน 1 ปี'; '' → 'ไม่ระบุ'
  - right ไม่อยู่ใน MAPPING → group 'ยังไม่จับคู่สิทธิ', mapped false; right มีช่องว่างซ้ำ → จับคู่ได้
  - `arReceiptOf_(['R1','R2'], {R1:{receipt_no:'A1',received_date:'2026-11-01'},R2:{receipt_no:''}})` → ว่าง; R2 = 'A2' 2026-11-10 → `{received_date:'2026-11-10', receipt_no:'A2'}`; `[]` → ว่าง
  - `arMonthBE_('2026-11') === '11/2569'`
  - list: EXECUTIVE เห็น `an` = `maskHn_`, ชื่อปิด, ไม่มีคีย์ `case_key`; CLAIM_STAFF เห็น AN เต็ม ชื่อปิด; unmasked เห็นชื่อ; q = AN เต็มของ EXECUTIVE หาเจอ, q บางส่วนของ EXECUTIVE ไม่เจอ แต่ CLAIM_STAFF เจอ; กรอง status/rep/month/group ถูก; page 2 ของ 150 ราย ได้ 50; VIEWER → FORBIDDEN
  - get: results และ log ครบ; id มั่ว → INVALID_INPUT; `assertNoPii(sheets.core.AUDIT)`
  - `router.test.js` เพิ่ม `ar.meta`, `ar.cases.list`, `ar.cases.get`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): calculation rules and register read actions"`

---

### Task 3: นำเข้าเป็นชุด (STAGE) สำหรับตั้งหนี้และย้ายทะเบียนเดิม

**Files:**
- Create: `gas/src/ArImport.js`, `gas/src/ArSetupImport.js`, `tests/gas/ar-import.test.js`
- Modify: `gas/src/Router.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: Task 1–2
- Produces (ArImport.js, ใช้ร่วมทุกชนิด):
  - ตัวกัน: Script Property `AR_IMPORT_<REG>` = JSON `{ importId, username, ms }` มีชีวิตเมื่อ `nowMs − ms < AR_IMPORT_IDLE_SEC*1000`
  - `ar.import.begin { reg, kind ('SETUP'|'REP'|'MIGRATE'), fileNames: string[] (1–200, ชื่อละ ≤ 120 หลังตัด path), rowCount (1..AR_MAX_ROWS), meta }` cap `ar.import` → `{ importId }`
    - `MIGRATE` ต้อง `admin` และ CASES ว่าง ไม่งั้น `CONFLICT` 'ทะเบียนมีข้อมูลแล้ว ย้ายทะเบียนเดิมได้ครั้งเดียว'
    - `REP`: `meta = { payer ∈ AR_PAYERS, template: string ≤ 60 }`; ชนิดอื่น meta `{}`
    - ตัวกันของผู้อื่นยังมีชีวิต → `CONFLICT` 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่'; ของตัวเองที่ค้าง → ล้าง STAGE ของ import เก่า และตั้ง IMPORTS เก่าเป็น `cancelled`
    - `cellCount() >= AR_CELL_LIMIT` → `CONFLICT` 'พื้นที่เก็บข้อมูลเต็ม'
    - เขียน IMPORTS state `staging`
  - `ar.import.chunk { reg, importId, seq, rows (1..AR_CHUNK_MAX) }` → `{ received, duplicate }`; seq ซ้ำ → duplicate true ไม่เขียนซ้ำ; รวมเกิน row_count → INVALID_INPUT; แต่ละแถวตรวจด้วย validator ของ kind แล้ว append STAGE `{import_id, seq, i: seq*AR_CHUNK_MAX+index, data: JSON}`; error อ้าง `แถวที่ ${i+1}`
  - `ar.import.preview { reg, importId }` → ต้องได้แถวครบ row_count; คืนผลของ kind (ด้านล่าง) ไม่เขียนทะเบียน
  - `ar.import.commit { reg, importId, applyRows?: number[], applyAll?: boolean }` → เขียนจริงใน lock เดียว ล้าง STAGE ของ import นี้ IMPORTS → `done` + result JSON, AUDIT `import` target reg detail `{ kind, rows, files: n, ...ยอดรวม }`, ล้างตัวกัน, bump version, คืนผลของ kind + `capacityWarn`
  - `ar.import.cancel { reg, importId }` → ล้าง STAGE, `cancelled`, ล้างตัวกัน
  - `ar.imports.list { reg }` → 50 รายการล่าสุด `{ import_id, kind, username, started_at, finished_at, file_names, row_count, state, result }`
  - `arStagedRows_(store, importId)` → แถว data ที่ parse แล้ว เรียงตาม i
  - ตารางของแต่ละ kind: `arImportKinds_()` → `{ SETUP: { validate, preview, commit }, MIGRATE: {...}, REP: {...} }` (REP เติมใน Task 4; ก่อนนั้น kind REP → INVALID_INPUT)
- Produces (ArSetupImport.js):
  - แถว SETUP: `{ an (/^[0-9A-Za-z-]{1,20}$/), hn (≤20), name (≤120), admit_date, disch_date ('YYYY-MM-DD'|''), right_name (1–120), gross (finite), cr (≥0, และ cr ≤ gross เมื่อ cr > 0) }`; AN ซ้ำในการนำเข้าเดียว → INVALID_INPUT 'AN ซ้ำ แถวที่ n'
  - สถานะต่อ AN: **new** ไม่มีทั้ง `AN` และ `AN:CR`; **same** มี MAIN และ setup_amount = gross − cr และ right เท่ากัน (normalize) และ CR เดิม (setup_amount ของ `AN:CR` หรือ 0) = cr; อื่น ๆ = **conflict**
  - preview SETUP → `{ kind, total, counts: {new, same, conflict}, byAccount: [{ ar_account, group, n, gross, main, cr }] (เฉพาะ new), unmapped: [{ right_name, n }], zero, negative, conflicts: [{ i, an, name, old: {right, setup, cr}, new: {right, setup, cr} }] (≤500, an/name ปิดตามบทบาท), conflictTotal }`
  - commit SETUP: new → MAIN `{case_key: an, kind 'MAIN', setup_amount: gross−cr, gross_amount: gross, adj_amount 0, comp 0, refs '', source 'SETUP', origin_right = right_name}` + ถ้า cr > 0 แถว `AN:CR` kind 'CR' right_name = `cr_right`, origin_right = right ของไฟล์; conflict ที่อยู่ใน applyRows/applyAll → ตั้ง `setup_amount`, `gross_amount`, `right_name`, `origin_right` ของ MAIN ใหม่ และ CR (สร้าง/ตั้งยอดใหม่ รวมเป็น 0 ได้) **ไม่แตะ adj_amount**; LOG action `resetup` reason 'ตั้งหนี้ใหม่ยอดเปลี่ยน' before/after = setup เดิม/ใหม่: MAIN สิทธิเดิม → หนึ่งแถว amount = setup ใหม่ − เดิม right = สิทธินั้น; MAIN สิทธิเปลี่ยน → สองแถว (right เดิม amount −due เดิม, right ใหม่ amount +due ใหม่); CR ยอดเปลี่ยน → หนึ่งแถว amount = cr ใหม่ − เดิม right = `cr_right`; คืน `{ created, crCreated, same, conflicts, applied }`
  - แถว MIGRATE: `{ key, an, hn, name, admit_date, disch_date, right_name, origin_right, kind ('MAIN'|'CR'|'PRB'|'EXTRA'), setup_amount, gross_amount ('' ได้), adj_amount, comp, refs (≤ 64 ตัว, ไม่มี '|'), received_date, receipt_no (≤ 40) }`; key ซ้ำ → INVALID_INPUT; key ต้องตรงรูป `an`, `an:CR`, `an:PRB`, `an:<n>`
  - preview MIGRATE → `{ kind, total, byGroup: [{ group, n, due, comp, net, received, outstanding }], unmapped: [{ right_name, n }] }` คิดด้วย `arCaseCalc_` บนแถว staged กับ MAPPING ปัจจุบัน
  - commit MIGRATE: CASES (source 'MIGRATE'), RESULTS หนึ่งแถวต่อรายที่มี refs (payer '', comp), REFS ต่องวด (n_cases, total_comp, received_date/receipt_no = ค่าแรกที่ไม่ว่างของงวดนั้น); ไม่เขียน LOG รายตัว; คืน `{ cases, results, refs }`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (ใช้ CLAIM_STAFF กับ ADMIN ผ่าน `loginAs`)
  - SETUP 3 แถว: 9900001 gross 12000 cr 5280, 9900002 gross 700 cr 0, 9900003 gross 0 cr 0 → preview new 3, zero 1, byAccount ตรง; หลัง chunk ครบแต่ยังไม่ commit `ar.cases.list` total 0; commit → CASES 4 แถว (MAIN 6720 + `9900001:CR` 5280), STAGE ว่าง, IMPORTS done
  - นำเข้าไฟล์เดิมซ้ำ → same 3, commit ไม่เพิ่มแถว
  - 9900001 gross 13000 cr 5280 → conflict (old setup 6720 → new 7720); commit ไม่มี applyRows → ไม่เปลี่ยน; commit applyRows [0] → setup 7720, adj เดิมไม่เปลี่ยน, LOG resetup amount 1000; นำเข้าไฟล์ 13000 อีกครั้ง → same
  - สิทธิเปลี่ยนใน conflict → LOG สองแถว amount −due เดิม / +due ใหม่
  - cr > gross → INVALID_INPUT 'แถวที่ 1'; AN ซ้ำ → INVALID_INPUT; chunk seq ซ้ำ → duplicate true; preview ก่อนครบ → INVALID_INPUT
  - ตัวกัน: claim begin แล้ว admin begin → CONFLICT; หลัง 601 วินาที admin begin ได้; claim begin ซ้ำของตัวเอง → import เก่า cancelled STAGE ว่าง
  - `cellCountOverride: 10000000` → begin CONFLICT
  - MIGRATE: CLAIM_STAFF → FORBIDDEN; CASES ไม่ว่าง → CONFLICT; 4 แถว (MAIN มี refs R1 receipt 'Q1', CR, PRB, EXTRA `9900005:2`) → preview byGroup ตามมือ; commit → RESULTS 1, REFS R1 receipt 'Q1'
  - `assertNoPii(sheets.core.AUDIT)` และข้อความ error ทุกตัวในไฟล์เทสต์ไม่มีค่าใน `AR_PII`
  - router: 6 action ใหม่
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): staged import for setup files and the legacy register"`

---

### Task 4: นำเข้า REP/Statement แม่แบบ และยกเลิกผลของงวด

**Files:**
- Create: `gas/src/ArRep.js`, `tests/gas/ar-rep.test.js`
- Modify: `gas/src/ArImport.js` (ลง kind REP), `gas/src/Router.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: Task 1–3
- Produces:
  - spec แม่แบบ (JSON ใน TEMPLATES.spec): `{ an: string, ref: { col: string } | { fixed: true } | { fileName: true }, comp: string[1..10], cr: string[0..10] }` ชื่อคอลัมน์ ≤ 80 ตัว; `signature` = `arTemplateSignature_(spec)` (Task 1)
  - `ar.templates.list { reg }` cap `ar.import` → `{ templates: [{ name, payer, spec, updated_at, updated_by }] }`
  - `ar.templates.save { reg, name (1–60), payer ∈ AR_PAYERS, spec }` cap `ar.import` → upsert ตาม name, AUDIT `template.save` target name
  - `ar.templates.delete { reg, name }` cap `admin`
  - แถว REP: `{ an, ref (1–64 ไม่มี '|' และอักขระควบคุม), comp (finite), cr (finite | null) }`; ในการนำเข้าเดียว (an, ref) ซ้ำ → รวมยอด (`merged` นับแถวที่ถูกรวม)
  - preview REP → `{ kind, total, merged, refs: [{ ref, rows, comp }], matched: { n, comp, cr }, notFound: [{ i, an }] (≤500, an ปิดตามบทบาท), notFoundTotal, dup: { n, comp }, crMissing: { n, amount } }` — matched = มี MAIN (`case_key === an`) และยังไม่มี RESULTS ที่ไม่ void ของ (an, ref); ส่วน cr > 0 ลง `AN:CR` ถ้าไม่มีแถวนั้น → crMissing (ข้ามส่วนนั้น)
  - commit REP: RESULTS (payer จาก meta), `patchMany` CASES (`comp` += , `refs` เพิ่มงวด, `received_date`/`receipt_no` = `arReceiptOf_` ใหม่, `updated_at`), REFS upsert (`n_cases`, `total_comp` นับใหม่จาก RESULTS ที่ไม่ void ของงวดนั้น, payer) ด้วย writeAll, LOG `result` ต่อแถวที่เปลี่ยน (amount ว่าง, ref), AUDIT หนึ่งแถว detail `{ kind, rows, results, comp }`; คืน `{ results, cases, notFound, dup, crMissing }`
  - `arRecomputeFromResults_(store, caseKeys, refMap, now)` → patches `{ comp, refs, received_date, receipt_no, updated_at }` จาก RESULTS ที่ไม่ void (ใช้ใน void และ Task 5)
  - `ar.refs.void { reg, ref, reason (1–200) }` cap `admin`: งวดที่ลงรับแล้ว → `CONFLICT` 'ยกเลิกการลงรับเงินของงวดนี้ก่อน'; ตั้ง RESULTS.void = 'Y' ของงวด (writeAll), คิด CASES ที่เกี่ยวข้องใหม่, REFS ของงวด n_cases '0' total_comp '0' note 'ยกเลิกผล', LOG `void` ต่อราย, AUDIT target ref

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (ทะเบียนตั้งต้นจาก `seedAr`: MAIN 9900001 due 7720, CR 9900001:CR 5280)
  - แถว [{9900001,R1,6000,5000},{9900001,R1,100,null},{9900009,R1,50,null}] → preview matched n 1 comp 6100 cr 5000, merged 1, notFound 1 (CLAIM_STAFF มี view.hn จึงเห็น AN เต็ม); commit → MAIN comp 6100 refs 'R1', CR comp 5000 refs 'R1', REFS R1 n_cases 2 total_comp 11100
  - นำเข้าไฟล์เดิมซ้ำ → dup n 1, commit ไม่เปลี่ยน comp
  - REP งวด R2 ของ 9900001 หลัง R1 ลงรับแล้ว (ตั้ง REFS R1 receipt ใน seed) → MAIN refs 'R1|R2' receipt_no ''
  - ไม่มีแถว CR → crMissing n 1, MAIN ยังได้ comp
  - templates: save แล้ว list เห็น, signature ถูก, spec ผิดรูป (comp ว่าง, ref ไม่มีรูปที่รู้จัก) → INVALID_INPUT, payer นอกรายการ → INVALID_INPUT; delete ต้อง admin
  - void R1 → comp กลับเป็น 0 refs '' ทั้งสองแถว, REFS n_cases '0'; void งวดที่ลงรับแล้ว → CONFLICT
  - `assertNoPii(sheets.core.AUDIT)`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): REP/statement import with column templates and ref void"`

---

### Task 5: ปรับปรุงลูกหนี้รายตัวและลงรับเงินต่องวด

**Files:**
- Create: `gas/src/ArAdjust.js`, `gas/src/ArRefs.js`, `tests/gas/ar-adjust.test.js`, `tests/gas/ar-refs.test.js`
- Modify: `gas/src/Router.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: Task 1–4 (`arRecomputeFromResults_`, `arReceiptOf_`, `arMaskCase_`)
- Produces:
  - `ar.cases.adjust { reg, id, action, reason, ... }` cap `ar.edit` → `{ case: <arMaskCase_> , created?: <arMaskCase_> }`; reason 1–200 ตัว บังคับทุก action ยกเว้น `note`
    - `right { right_name (ต้องมีใน MAPPING), amount? }`: right_name ใหม่; ถ้ามี amount → adj += amount − due เดิม; LOG สองแถว (right เดิม −due เดิม, right ใหม่ +due ใหม่) field 'right_name' before/after = สิทธิเดิม/ใหม่
    - `amount { amount ≠ 0 }`: adj += amount; LOG field 'adj_amount' amount, right = right ปัจจุบัน
    - `splitPrb { amount > 0 และ ≤ due }` และ `splitCr { ... }`: ทำได้เฉพาะ kind MAIN; แถวปลายทาง (`AN:PRB` / `AN:CR`) มีแล้ว → `CONFLICT` 'มีแถว พ.ร.บ. แล้ว' / 'มีแถว CR แล้ว'; สร้างแถวใหม่ (setup_amount = amount, right_name = `prb_right`/`cr_right`, origin_right = ของ MAIN, an/hn/name/วันที่คัดจาก MAIN, source 'SPLIT') และ MAIN adj −= amount; LOG สองแถว (MAIN −amount, ใหม่ +amount)
    - `result { ref, payer ∈ AR_PAYERS, amount (finite ≠ 0) }`: (case, ref) ที่ไม่ void มีแล้ว → `CONFLICT` 'มีผลของงวดนี้แล้ว'; RESULTS + คิด CASES ใหม่ + REFS upsert + LOG `result`
    - `note { note ≤ 500 }`: LOG field 'note'
    - AUDIT `adjust` target id detail `{ action, amount }`; bump version
  - `ar.refs.list { reg, open?: boolean }` cap `view.reports` → `{ rows: [{ ref, payer, n_cases, total_comp, net, accrued, received_date, receipt_no, voucher_no, note, status ('ลงรับแล้ว'|'รอรับเงิน') }] }` (net/accrued = ผลรวม `net`/`low` ของรายที่มีงวดนี้) เรียงงวดที่ยังไม่ลงรับก่อน แล้วตามชื่องวด
  - `ar.refs.receive { reg, ref, received_date (YYYY-MM-DD), receipt_no (1–40), voucher_no (≤40), note (≤200) }` cap `ar.edit`: งวดไม่มี → INVALID_INPUT; ลงรับแล้ว → `CONFLICT` 'งวดนี้ลงรับแล้ว'; ใน lock เดียว: REFS, `patchMany` CASES ทุกรายที่มีงวดนี้ด้วย `arReceiptOf_`, LOG `receive` ต่อราย (ref), AUDIT `receive` target ref detail `{ receipt_no, n }` → `{ ref, cases: n, paid: จำนวนรายที่กลายเป็นชำระแล้ว }`
  - `ar.refs.unreceive { reg, ref, reason }` cap `admin`: ล้างสามช่องของ REFS คิด CASES ใหม่ LOG `unreceive` AUDIT

- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - splitPrb บน MAIN due 40000 amount 30000 → `9900001:PRB` setup 30000 right `prb_right`, MAIN due 10000, LOG 2 แถว (−30000 right เดิม, +30000 prb_right); splitPrb ซ้ำ → CONFLICT; splitPrb บนแถว CR → INVALID_INPUT; amount 40001 → INVALID_INPUT
  - right + amount 9000 บน due 10000 → adj −1000, right ใหม่; right ที่ไม่มีใน MAPPING → INVALID_INPUT
  - result ซ้ำ → CONFLICT; result ใหม่ → comp เพิ่ม refs เพิ่ม
  - reason ว่าง → INVALID_INPUT; AUDITOR → FORBIDDEN
  - receive: รายที่มีงวด R1 อย่างเดียว → ชำระแล้ว; รายที่มี R1|R2 → ยังค้าง จนลงรับ R2; receive ซ้ำ → CONFLICT; unreceive (admin) → กลับเป็นค้าง; CLAIM_STAFF unreceive → FORBIDDEN
  - refs.list open true เห็นเฉพาะงวดที่ยังไม่ลงรับ
  - `assertNoPii(sheets.core.AUDIT)`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): case adjustments and per-ref receipts"`

---

### Task 6: รายงาน ตั้งค่า แดชบอร์ดเดิม และการ์ดหน้าแรก

**Files:**
- Create: `gas/src/ArReport.js`, `gas/src/ArSettings.js`, `tests/gas/ar-report.test.js`, `tests/gas/ar-settings.test.js`
- Modify: `gas/src/Ar.js`, `gas/src/Home.js`, `gas/src/Router.js`, `gas/src/ArCases.js` (`ar.meta` source), `tests/gas/ar.test.js`, `tests/gas/home.test.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: Task 1–5
- Produces:
  - `ar.report { reg, kind, from?, to?, month?, ref? }` cap `view.reports`; ผลสรุป (setup/outstanding/aging/adjust) cache คีย์ `ar:<reg>:rep:<kind>:<พารามิเตอร์>:<version>`
    - `setup { from, to }` (disch_date ช่วงไม่เกิน 366 วัน) → `{ rows: [{ ar_account, group, right, n, gross, main, cr, prb }], totals }` — ทุก kind ใช้ `origin_right` หาบัญชี; gross/main จาก MAIN, cr จาก CR, prb จาก PRB
    - `outstanding` → `{ rows: [{ group, month, n, due, comp, high, low, net, accrued, received, accruedReceived, outstanding, accruedLeft }] }` เรียงกลุ่ม แล้วเดือน
    - `aging` → `{ rows: [{ ar_account, group, buckets: { '30 วัน': {n, amount}, ... } }] }` เฉพาะ outstanding ≠ 0
    - `receipt { ref }` → `{ totals: [{ ar_account, group, n, net, accrued }], rows? }` — rows (รายตัวแบบ `arMaskCase_`) เฉพาะผู้มี `view.individual` และบันทึก AUDIT `view.individual`
    - `adjust { month: 'YYYY-MM' }` → จาก LOG ที่ ts อยู่ในเดือนนั้นและ amount ไม่ว่าง จัดตาม MAPPING ของคอลัมน์ `right` → `{ rows: [{ ar_account, group, increase, decrease, net }] }`
  - `ar.mapping.save { reg, rows: [{ right_name, group, ar_account, rev_account }] (1–500) }` cap `admin` → แทนที่ MAPPING ทั้งหมด (right_name ซ้ำหลัง normalize → INVALID_INPUT), AUDIT `mapping.save` detail `{ rows }`, bump
  - `ar.settings.save { reg, source?: 'legacy'|'irc', cr_right?, prb_right? }` cap `admin` → source เขียน SETTINGS ของ IRC-Core คีย์ `ar.<REG>.source`; cr_right/prb_right (1–120) เขียน SETTINGS ของทะเบียน; AUDIT
  - `arSource_(svc, reg)` → `'legacy'` (ค่าตั้งต้น) หรือ `'irc'`
  - `arIrcRows_(svc, reg)` → 9 ฟิลด์ต่อราย: fn=group, db=due, cp=comp, pd=received, ou=outstanding, md=`arMonthBE_(setupMonth)`, st='ชำระแล้ว'|'ค้างชำระ', ag=ageBucket, cl = hasRep ? 'ได้รับ REP แล้ว' : 'รอ REP'; cache `ar:<reg>:rows:<version>` ผ่าน `cachePutJson_`
  - `arData_`: source irc → `{ asOf: today, rows: arIrcRows_ }` (ctx.cachedAt = เวลาสร้าง); legacy เหมือนเดิม
  - `arHomeCard_(svc)`: source irc → การ์ดรูปเดิมคิดจาก `arIrcRows_`; legacy เหมือนเดิม
  - `homeSummary_`: คีย์ cache เป็น `'home:' + fy + ':' + dmisVersion_(svc) + ':' + arVersion_(svc, 'IPD')`

- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - setup report ช่วง 2026-11-01..2026-11-30 จาก MAIN 2 ราย + CR 1 + PRB 1 ได้ยอดตามมือ; ช่วงยาว 400 วัน → INVALID_INPUT
  - outstanding และ aging ตรงกับค่าที่คิดมือจาก seed; aging ไม่นับรายที่ outstanding 0
  - receipt: VIEWER ได้ totals ไม่มี rows; EXECUTIVE ได้ rows แบบปิด + AUDIT view.individual
  - adjust: LOG splitPrb ในเดือน 2026-12 → บัญชี MAIN ลด 30000 บัญชี พ.ร.บ. เพิ่ม 30000
  - mapping.save แทนที่ทั้งหมด; ซ้ำ → INVALID_INPUT; CLAIM_STAFF → FORBIDDEN
  - `ar.data` เมื่อ source irc ไม่เรียกระบบเดิม (fetchCalls ว่าง) ได้ 9 ฟิลด์ทุกแถว และ JSON ไม่มีค่าใน `AR_PII`; legacy ยังผ่านเทสต์เดิม
  - การ์ด AR เมื่อ irc: metrics ตามมือ; หลังเขียนทะเบียน (bump) `home.summary` ไม่ใช้ cache เก่า
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): reports, settings and the dashboard/home source switch"`

---

### Task 7: ตัวอ่านไฟล์ในเบราว์เซอร์ (ฟังก์ชันบริสุทธิ์)

**Files:**
- Create: `web/js/ar/util.js`, `web/js/ar/setup-parse.js`, `web/js/ar/rep-map.js`, `web/js/ar/migrate-parse.js`, `web/js/ar/import-run.js`, `tests/web/ar-parse.test.js`, `tests/web/ar-import-run.test.js`
- Modify: ไม่มี

**Interfaces:**
- Consumes: `workbookToModel` (โมเดล `{ sheetNames, sheets: { [name]: { rows, merges } } }`), `composeHeaders(sheet, fromRow1, toRow1)` จาก `web/js/dmis/rep-parse.js`, `chunkRows`, `RETRYABLE` จาก `web/js/dmis/import-run.js`; action ของ Task 3–4
- Produces:
  - `util.js`: `toYmd(v)` (เลขลำดับ Excel 20000–100000 / `dd/mm/yyyy` ปี ≥ 2400 เป็น พ.ศ. น้อยกว่าเป็น ค.ศ. / `yyyy-mm-dd`; อ่านไม่ได้ → `''`), `toNum(v)` (ตัด `,` ช่องว่าง `฿`; ว่าง/อ่านไม่ได้ → `null`), `normText(v)` (ตัดช่องว่างซ้ำ), `findHeaderRow(rows, required, limit = 15)` → index ของแถวแรกที่มีทุกคำใน required (เทียบหลัง `normText`) หรือ -1
  - `setup-parse.js`:
    - `detectSetupKind(headers)` → `'MAIN'` (มี AN, ชื่อสิทธิ, ภาระหนี้) | `'INST'` (AN, Instrument) | `'REFER'` (AN, 50 กม.แรก, เกิน 50 กม.) | `null`
    - `parseSetupFile(model)` → `{ kind, rows, skipped }` หรือ `{ error }` ('ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก'); ข้ามแถวที่คอลัมน์ "ที่" เป็น "รวม" และแถวไม่มี AN; MAIN: ภาระหนี้ว่าง → ค่าใช้จ่าย − ส่วนลด − ชำระแล้ว; REFER: ใช้คู่ "50 กม.แรก"/"เกิน 50 กม." **ตัวแรก** (ของ HOSxP)
    - `combineSetup(files)` (files = ผลของ parseSetupFile เรียงตามชื่อไฟล์) → `{ rows: [{ an, hn, name, admit_date, disch_date, right_name, gross, cr }], stats: { zero, negative, crOverGross, crNoMain, dupAcross } }` — AN ซ้ำข้ามไฟล์ MAIN ใช้ค่าจากไฟล์หลังสุด; cr = ΣInstrument + Σ(50 กม.แรก + เกิน 50 กม.); cr > gross → cr 0 และนับ crOverGross; AN ใน INST/REFER ที่ไม่มีใน MAIN → crNoMain
  - `rep-map.js`:
    - `findRepHeader(sheet)` → `{ headers, dataStart, anIndex }` หรือ `null`: แถวหัวคือแถวแรก (≤ 20) ที่มีเซลล์ `AN` (ตัดช่องว่าง ไม่สนตัวพิมพ์); หัวรวมด้วย `composeHeaders` ตั้งแต่แถวนั้นถึงแถวก่อนแถวแรกที่คอลัมน์ AN เป็นตัวเลข ≥ 6 หลัก
    - `pickRepSheet(model)` → `{ name, block }` แผ่นแรกที่หาหัวเจอ หรือ `null`
    - `columnIndex(headers, name)` → เทียบหลัง normText ตรงตัว หรือหัวที่ลงท้าย `/ name`; -1 ถ้าไม่พบ
    - `matchTemplate(headers, templates)` → แม่แบบแรกที่ทุกคอลัมน์ที่อ้างหาเจอ หรือ `null`
    - `applyTemplate(sheet, block, spec, { fileName, fixedRef })` → `{ rows: [{ an, ref, comp, cr }], skipped, errors }`; ref จาก col / `fixedRef` / ชื่อไฟล์ตัดนามสกุล; ref ว่าง → error 'ไม่มีงวด แถวที่ n'
  - `migrate-parse.js`:
    - `parseMapping(model)` → `{ rows: [{ right_name, group, ar_account, rev_account }] }` จากแผ่น `MAPPING` หัว 'ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ IPD', 'รายรับ IPD' หรือ `{ error }`
    - `parseRegister(model, { crRight, prbRight })` → `{ rows, sheetTotals: { [Y]: { n, due, comp, net, received, outstanding } }, renamed }` หรือ `{ error }`: แผ่นที่ชื่อ trim แล้วเป็น `ทะเบียนคุมลูกหนี้`, แถวหัวมี 'ภาระหนี้ รอชำระ' ที่คอลัมน์ I; คอลัมน์ตามตำแหน่ง A key, B HN, C ชื่อ, D รับรักษา, E จำหน่าย, F สิทธิ, G, H, I, J งวด, K, N, P, Q, R, T, Y
    - คีย์: `^(\S+)\s+\d{1,2}/\d{1,2}/\d{4}$` → `AN:CR` kind CR; `^(\S+)-(\d+)$` → F = prbRight (normalize) ? `AN:PRB` kind PRB : `AN:n` kind EXTRA; อื่น → `AN` kind MAIN; ชนกันใช้ `:n` ถัดไป (นับใน `renamed`)
    - origin_right ของแถวที่ไม่ใช่ MAIN = F ของ MAIN ที่ AN เดียวกัน (ไม่มี → F ตัวเอง); gross_amount ของ MAIN = G ตัวเอง + G ของ CR/PRB ที่ AN เดียวกัน
    - refs = J ที่ไม่ว่างและไม่ตรง `/รอ\s*REP/`; comp = refs ? K : 0
  - `import-run.js`:
    - `runArImport(apiFn, { reg, kind, fileNames, rows, meta }, { onProgress, retries = 3, sleep })` → `{ importId, preview }` (begin → chunk ทีละชุด retry เมื่อ code อยู่ใน `RETRYABLE` → preview)
    - `commitArImport(apiFn, { reg, importId, applyRows, applyAll })` → ผล commit

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (โมเดลสังเคราะห์สร้างในเทสต์ ไม่มีไฟล์ .xlsx)
  - `toYmd(45962) === '2025-11-01'`, `toYmd('15/11/2569') === '2026-11-15'`, `toYmd('15/11/2026') === '2026-11-15'`, `toYmd('x') === ''`; `toNum('1,234.50') === 1234.5`, `toNum('') === null`
  - MAIN: แถว 1 ชื่อรายงาน แถว 2 หัว แถว 3 "รวม" → ข้าม; ภาระหนี้ว่าง → คิดจาก 3 คอลัมน์; INST สองแถวต่อ AN; REFER หัวซ้ำสองคู่ ใช้คู่แรก (500+280)
  - combine: 9900001 gross 12000 INST 3000+1500 REFER 780 → cr 5280; 9900002 gross 700 REFER 780 → cr 0 crOverGross 1; AN ซ้ำสองไฟล์ → ค่าจากไฟล์หลัง dupAcross 1
  - ไฟล์ที่ไม่มี AN → error
  - REP หัวสองแถว (merge 'พึงรับ' เหนือ 'IP' และ 'ทั้งหมด') → headers มี 'พึงรับ / IP'; matchTemplate เลือกแม่แบบที่ครบ; ref จากชื่อไฟล์ 'REP_123.xls' → 'REP_123'
  - register: คีย์ 4 รูปแบบและการชน; origin_right/gross ตามกติกา; sheetTotals ตามกลุ่ม Y
  - `runArImport`: 1001 แถว → chunk 3 ชุด seq 0..2, retry CONFLICT แล้วผ่าน, ได้ preview
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): browser parsers for setup files, REP templates and the legacy register"`

---

### Task 8: หน้าเว็บ ทะเบียน นำเข้าตั้งหนี้ และนำเข้า REP

**Files:**
- Create: `web/js/views/ar-cases.js`, `web/js/views/ar-setup.js`, `web/js/views/ar-rep.js`, `web/js/ar/view-util.js`, `tests/web/ar-views1.test.js`
- Modify: `web/js/app.js`, `web/js/nav.js`, `web/css/app.css`, `tests/web/nav.test.js`

**Interfaces:**
- Consumes: Task 2–4, 7; `pageHead`, `openModal`, `toast`, `exportXlsx`, `pageSlice`/`pagerHtml`/`loginBox`/`noteBox` จาก `web/js/dmis/view-util.js`, `hasCap`, `getSession`
- Produces:
  - routes: `ar/:reg/cases`, `ar/:reg/setup`, `ar/:reg/rep` (ใน `ROUTES` ก่อน `''`); reg ที่ไม่ใช่ `IPD` → noteBox 'ไม่พบทะเบียนนี้'
  - nav AR: `extra` = ทะเบียน IPD (`#/ar/IPD/cases`, view.individual, list-checks), นำเข้าข้อมูลตั้งหนี้ (`#/ar/IPD/setup`, ar.import, upload), นำเข้า REP/Statement (`#/ar/IPD/rep`, ar.import, file-check), รับเงิน/ตัดลูกหนี้ (`#/ar/IPD/receipts`, view.reports, receipt), รายงานลูกหนี้ (`#/ar/IPD/reports`, view.reports, line-chart), ตั้งค่าลูกหนี้ (`#/ar/settings`, admin, settings, tail) — หน้าใน Task 9 ใช้ลิงก์เดียวกัน; `nav.test.js` เพิ่ม `'AR'` ในรายการโมดูลที่มี extra
  - `view-util.js`: `arRegOf(params)` → `'IPD'` | `null`, `fmtSigned(n)`
  - เทสต์หน้าเว็บของ repo ไม่จำลอง DOM: แต่ละ view export ฟังก์ชันบริสุทธิ์ที่ตัดสินผลไว้ให้เทสต์ — `ar-cases.js`: `caseRowsHtml(rows, { canEdit })`, `listParams(values)` → params ของ `ar.cases.list`, `adjustPayload(action, values)` → `{ error }` | params ของ `ar.cases.adjust`; `ar-setup.js`: `fileKindsHtml(results)`, `conflictTableHtml(conflicts, selected)`, `commitPayload(reg, importId, selected, all)`; `ar-rep.js`: `templateFromForm(values)` → `{ error }` | spec, `notFoundRows(rows, notFound)` → แถวส่งออก `[แถวที่, AN, งวด, ยอด]`
  - ar-cases: ตัวกรอง (กลุ่ม สิทธิ ชนิด สถานะ REP เดือนตั้งหนี้ งวด อายุ ค้นหา) แถวสรุปยอดของผลกรอง ตาราง 100 แถว/หน้า ปุ่มส่งออก (`audit.export` module `ar.cases`); คลิกแถว → modal รายละเอียด (`ar.cases.get`) ผล REP ประวัติ และปุ่มปรับปรุง 6 แบบ (เห็นเฉพาะ `ar.edit`) แต่ละปุ่มเปิดฟอร์มที่บังคับเหตุผล; splitPrb ใส่ค่าตั้งต้น min(due, 30000)
  - ar-setup: เลือกหลายไฟล์ (.xlsx/.xls ≤ 25 MB) → `parseSetupFile` ทีละไฟล์ แสดงชนิดที่ตรวจพบต่อไฟล์ → `combineSetup` → `runArImport` → หน้าตรวจ (ยอดตามบัญชี สิทธิที่ยังไม่จับคู่ รายการขัดแย้งพร้อมกล่องเลือก/เลือกทั้งหมด จำนวนยอด 0/ติดลบ คำเตือน crOverGross/crNoMain/dupAcross) → ปุ่ม "นำเข้า" / "ยกเลิก" (`ar.import.cancel`) → สรุปผล; ประวัติ `ar.imports.list`
  - ar-rep: เลือกไฟล์ → `pickRepSheet` → แม่แบบที่ตรง (หรือฟอร์มเลือกคอลัมน์ AN/งวด/ยอดชดเชย/ส่วน CR และผู้จ่าย พร้อมปุ่มบันทึกแม่แบบ) → พรีวิวแถวที่อ่านได้ → `runArImport` kind REP → หน้าตรวจ (งวด ยอด จับคู่ ไม่พบ ซ้ำ crMissing; ปุ่มส่งออก "ไม่พบรายใน IRC" ใช้ AN จากไฟล์ในเบราว์เซอร์) → นำเข้า

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (`tests/web/ar-views1.test.js` เรียกฟังก์ชันที่ export แบบ `tests/web/dmis-cases.test.js` ตั้ง `globalThis.location` ก่อน import)
  - `caseRowsHtml`: ชื่อและหมายเหตุที่มี `<img onerror>` ถูก escape; `canEdit: false` → ไม่มีปุ่มปรับปรุง
  - `adjustPayload('amount', { amount: '500', reason: '' })` → `{ error }`; `adjustPayload('splitPrb', { amount: '30000', reason: 'แยก' })` → `{ action: 'splitPrb', amount: 30000, reason: 'แยก' }`; amount ไม่ใช่ตัวเลข → `{ error }`
  - `listParams` ตัดค่าว่างทิ้งและ page เป็น number
  - `fileKindsHtml` ของไฟล์ผิดชนิด → มี 'ไม่ใช่ไฟล์ตั้งหนี้ที่รู้จัก'; `conflictTableHtml` escape และติ๊กตาม selected; `commitPayload('IPD','imp1',new Set([3]),false)` → `{ reg:'IPD', importId:'imp1', applyRows:[3] }`
  - `templateFromForm` ไม่มี AN หรือยอดชดเชย → `{ error }`; `notFoundRows` คืน AN เต็มจากแถวในเบราว์เซอร์ตามดัชนี i
  - nav: เมนู AR มี 5 รายการในกลุ่มย่อย + ตั้งค่าแบบ tail; VIEWER เห็นรายการที่ต้องสิทธิ์เป็น locked
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): register, setup import and REP import pages"`

---

### Task 9: หน้าเว็บ รับเงิน รายงาน และตั้งค่า

**Files:**
- Create: `web/js/views/ar-receipts.js`, `web/js/views/ar-reports.js`, `web/js/views/ar-settings.js`, `tests/web/ar-views2.test.js`
- Modify: `web/js/app.js`, `web/css/app.css`

**Interfaces:**
- Consumes: Task 4–7; ชิ้นส่วน UI เดิม
- Produces:
  - routes: `ar/:reg/receipts`, `ar/:reg/reports`, `ar/settings`
  - export บริสุทธิ์สำหรับเทสต์: `ar-receipts.js` `receivePayload`, `refsRowsHtml`; `ar-reports.js` `reportTable`; `ar-settings.js` `compareTotals`
  - ar-receipts: ตาราง REFS (`ar.refs.list`) ตัวกรอง "ยังไม่ลงรับเงิน" ปุ่ม "ลงรับเงิน" ต่องวด (ar.edit; ฟอร์มวันที่รับเงิน เลขที่ใบเสร็จ เลขที่ใบสำคัญ หมายเหตุ) ปุ่ม "ยกเลิกการลงรับ" และ "ยกเลิกผลงวดนี้" (admin, ต้องใส่เหตุผล และยืนยัน)
  - ar-reports: แท็บ 5 รายงาน (ตั้งลูกหนี้ตามผังบัญชี: ช่วงวันที่ตั้งต้นเป็นเดือนปัจจุบัน; คงเหลือตามเดือน; อายุลูกหนี้; ตัดลูกหนี้ตามงวด; ปรับปรุงประจำเดือน) ทุกแท็บมีปุ่ม "ส่งออก Excel" (`exportXlsx` + `audit.export` module `ar.report`) ชื่อไฟล์ `ar-IPD-<kind>-<วันที่>.xlsx`
  - ar-settings (admin): (1) MAPPING: ตาราง แก้ไขได้ และ "นำเข้าจากไฟล์ทะเบียนเดิม" (`parseMapping` → `ar.mapping.save`); (2) ย้ายทะเบียนเดิม: เลือกไฟล์ → `parseRegister` → `runArImport` kind MIGRATE → ตารางเทียบต่อกลุ่ม "ยอดในชีต" กับ "ยอดที่ IRC คิด" (n, due, comp, net, received, outstanding) แถวที่ต่างเกิน 0.01 ถูกเน้นสีและต้องติ๊ก "ยืนยันนำเข้าทั้งที่ยอดไม่ตรง" ก่อนกด → commit; (3) ชื่อสิทธิ CR/พ.ร.บ.; (4) แหล่งข้อมูลหน้า "ลูกหนี้ IPD": legacy/irc (`ar.settings.save`)

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (`tests/web/ar-views2.test.js`)
  - `receivePayload(values)`: วันที่ว่างหรือเลขที่ใบเสร็จว่าง → `{ error }`; ครบ → params ของ `ar.refs.receive`; `refsRowsHtml(rows, { canEdit, isAdmin })` ไม่มีปุ่มเมื่อไม่มีสิทธิ์และ escape ชื่องวด
  - `reportTable(kind, data)` → `{ headers, rows }` ที่ใช้ทั้งตารางและส่งออก: หัวภาษาไทยครบตามรายงาน 5 ชนิด เลขเป็น number
  - `compareTotals(sheetTotals, byGroup)` → แถวต่อกลุ่ม (รวมกลุ่มที่มีฝั่งเดียว) พร้อม `diff` และ `mismatch` เมื่อ |diff| > 0.01 ข้อใดข้อหนึ่ง
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): receipts, reports and settings pages"`

---

### Task 10: ข้อมูลทดลอง คู่มือ 07 และสคริปต์ตรวจยอด

**Files:**
- Create: `scripts/ar-verify.mjs`, `scripts/ar-verify-core.mjs`, `docs/setup/07-AR-ทะเบียนลูกหนี้.md`, `tests/web/dev-data-ar.test.js`, `tests/gas/ar-verify.test.js`
- Modify: `scripts/dev-data.mjs`, `scripts/dev-server.mjs`, `README.md` (ลิงก์คู่มือ 07 ถ้ามีรายการคู่มือ)

**Interfaces:**
- Consumes: ทุก Task
- Produces:
  - `makeArIpdDev()` ใน `dev-data.mjs` → `{ mapping, registerRows }` สังเคราะห์: 12 สิทธิ 6 กลุ่ม, 300 ราย ย้อนหลัง 14 เดือน (AN `99…` 7 หลัก, HN `99…` 6 หลัก, ชื่อสมมติ) มี CR, PRB, EXTRA, ราย รอ REP, รายที่มี REP ยังไม่ลงรับ และลงรับแล้ว; ไม่มีเลข 13 หลัก
  - dev-server: หลังสร้างผู้ใช้ ให้ admin `ar.mapping.save` แล้วนำเข้า MIGRATE ผ่าน action จริง พิมพ์ "AR dev data: n cases"
  - `ar-verify-core.mjs`: `verifyRegister({ mapping, parsed })` → บรรทัดข้อความ ต่อกลุ่ม: n, ยอดชีต vs ยอด IRC (due, comp, net, received, outstanding) และส่วนต่าง โดยรันหลังบ้านจริงบน `makeFakeSvc` (mapping.save → MIGRATE begin/chunk/preview); `verifySetup({ mapping, files, from, to })` → ยอดตามผังบัญชี (gross, main, cr) ของ `combineSetup` ในช่วงวันจำหน่าย
  - `ar-verify.mjs`: `node scripts/ar-verify.mjs register <ไฟล์ทะเบียน.xlsx>` และ `node scripts/ar-verify.mjs setup <ไฟล์ทะเบียน.xlsx> <โฟลเดอร์ไฟล์ตั้งหนี้> <from> <to>` ใช้ SheetJS ที่ `scripts/vendor/xlsx-0.20.3.mjs`; พิมพ์เฉพาะยอดรวม ไม่พิมพ์แถว
  - คู่มือ 07: ติดตั้ง (รัน `setup` ใหม่ → ได้ IRC-AR-IPD), ตั้งค่า MAPPING, ย้ายทะเบียนเดิมและตรวจยอดเทียบชีต, เปลี่ยนแหล่งข้อมูลแดชบอร์ดเป็น irc, งานประจำสัปดาห์ (นำเข้าตั้งหนี้ 3 ไฟล์ → ตรวจรายการขัดแย้ง → นำเข้า REP → ลงรับเงิน → รายงานสิ้นเดือน), สิ่งที่ยังไม่ทำ (OPD ใน R2/R3, ส่วน พ.ร.บ. แยกด้วยมือ)
- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - dev data: 300 ราย, ทุก AN/HN ขึ้นต้น `99`, ไม่มี `\d{13}`, มีอย่างน้อยหนึ่งรายของแต่ละ kind
  - `verifyRegister` บน dev data: ทุกกลุ่มส่วนต่าง 0.00
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน; `node scripts/dev-server.mjs` เปิดได้และพิมพ์จำนวนราย (ปิดเองหลังตรวจ)
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): dev data, setup guide 07 and the local verify script"`

---

### หลังจบทุก Task (ผู้ควบคุมทำเอง)

- [ ] ผู้ควบคุม (ไม่ใช่ subagent) รัน `node scripts/ar-verify.mjs register "<ไฟล์ทะเบียน IPD 2570 ใน data-private>"` และโหมด setup ช่วง 2026-11-01..2026-11-30 เทียบกับรายงานการตั้งลูกหนี้เดือน 11 — พิมพ์เฉพาะยอดรวม; ถ้าไม่ตรงให้หาสาเหตุ (systematic-debugging) แล้วแก้ในโค้ดพร้อมเทสต์สังเคราะห์
- [ ] merge `main` ล่าสุดเข้า branch, `npm test` ผ่านทั้งหมด, สแกน `git diff main... | grep -nE "[0-9]{13}|AIza"` ต้องว่าง, ตรวจ `git ls-files` ไม่มี `.xlsx`
- [ ] รีวิวทั้ง branch แล้วรายงาน branch `irc-plan7-ar` พร้อมเปิด PR (ไม่ push)
