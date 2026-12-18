# แผน R2: ทะเบียนลูกหนี้ OPD UC ใน IRC

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มทะเบียน `OPD_UC` (ผู้ป่วยนอก UC) ข้างทะเบียน IPD ให้เจ้าหน้าที่ตั้งหนี้ ลง REP ปรับปรุง รับเงิน ดูรายงาน และย้ายทะเบียนเดิมได้ โดยไฟล์ทุกชนิดของ OPD อ่านผ่านแม่แบบจับคอลัมน์

**Architecture:** ทะเบียนทุกตัวใช้เครื่องคิดและชีตชุดเดียวกัน (`svc.store('ar:'+reg)`) ต่างกันที่ `rule` ของทะเบียน (`'IPD'` | `'OPD'`) ซึ่งกำหนดคีย์หลัก กติกาคำนวณ และป้าย คีย์หลัก ("base") ของรายคือ AN สำหรับ IPD และ `HN|YYYY-MM-DD|HHMM` สำหรับ OPD ทุกที่ที่เคยใช้ `r.an` เป็นคีย์เปลี่ยนไปใช้ `r.base` เบราว์เซอร์อ่านไฟล์ OPD ด้วยแม่แบบที่มี `spec.type` (`REP` `SETUP` `CR` `MIGRATE`) เก็บในชีต TEMPLATES เดิม

**Tech Stack:** Google Apps Script (V8), Node 22 `node --test`, ES modules ไม่มี build, SheetJS 0.20.3 (มีอยู่แล้ว)

**Spec:** `docs/superpowers/specs/2026-12-18-irc-ar-opd-uc-design.md` (ทั้งฉบับ) ต่อจาก `docs/superpowers/specs/2026-12-17-irc-ar-register-design.md` (R1)

## Global Constraints

- ไม่มี build step; UI ภาษาไทย วันที่แสดงเป็น พ.ศ.; ไม่แสดง 0 หรือเลขสมมติระหว่างโหลด ไม่มีข้อมูล → "ยังไม่มีข้อมูล"
- รูปแบบคำตอบและรหัส error 7 ตัวเดิม; ทุกการตรวจสิทธิ์อยู่หลังบ้าน (`actionTable_` + `requireCap_`); action ใหม่ไม่มี (ใช้ action AR เดิมทั้งหมดผ่าน `reg`)
- `gas/src`: top level มีแค่ `function` และ `const` แบบ literal, helper ลงท้าย `_`, ชื่อห้ามซ้ำข้ามไฟล์; แตะ Google เฉพาะใน Services/Store/Main/Setup
- เก็บทุกค่าเป็นข้อความ: วันที่ `YYYY-MM-DD` ค.ศ., เงินปัด 2 ตำแหน่ง (`arRound2_` / `round2`); ชื่อสิทธิเทียบหลัง `arNormRight_`
- **คีย์ OPD:** แถวหลัก `HN|YYYY-MM-DD|HHMM` (HN `[0-9A-Za-z-]{1,20}`, เวลา 4 หลัก 0000–2359), แถว CR `คีย์:CR`, แถวแยก `คีย์:2`…; คีย์ยาวไม่เกิน 40; ส่วนหลัก (base) ของทุกคีย์ = ข้อความก่อน `:` ตัวแรก
- **กติกา OPD:** `dec` = มี REP ? max(due − comp, 0) : 0 (เก็บในฟิลด์ `high`), `inc` = มี REP ? max(comp − due, 0) : 0 (ฟิลด์ `low`), `net` = due − dec + inc, `accrued` = `accruedLeft` = 0; ป้าย "ปรับปรุงลดลูกหนี้" และ "ปรับปรุงเพิ่มรายได้และลูกหนี้"; ไม่แสดงคอลัมน์รายได้ค้างรับ
- **IPD ต้องไม่เปลี่ยน:** ตัวเลข ป้าย ลายเซ็นแม่แบบเดิม และเทสต์เดิมทุกตัวผ่านโดยไม่แก้ความคาดหวัง (แก้ได้เฉพาะเทสต์ที่ไล่รายชื่อทะเบียน/เส้นทางเมนูที่แผนนี้เพิ่ม)
- **การปิดข้อมูล:** เบราว์เซอร์อ้างรายด้วย `case_id` เท่านั้น ไม่ใช้ `case_key`; VN อยู่ในคอลัมน์ `an` และปิดแบบเดียวกับ AN (`maskHn_` เว้นแต่ `view.hn`); ห้ามมี HN AN VN หรือชื่อใน AUDIT, log, ข้อความ error (อ้าง "แถวที่ n" เท่านั้น) และคำเตือนในหน้า (นับจำนวน/เลขแถวเท่านั้น; ชื่อสิทธิแสดงได้)
- ทุกการเขียนอยู่ใน `svc.lock.withLock`; ทุก action ที่เปลี่ยนข้อมูลเรียก `arBumpVersion_(svc, reg)` หนึ่งครั้ง
- ข้อความจากไฟล์และชีตผ่าน `html`/`esc` ทุกที่
- **ข้อมูลจริง (คัดจาก memory `irc-data-private-rule` ห้ามละเว้น):** `C:/Projects/Intelligence Revenue Center/data-private/` มีข้อมูลผู้ป่วยจริง — subagent ห้ามเปิด list glob หรือ grep โฟลเดอร์นี้; ห้าม commit คัดลอก เผยแพร่ หรือพิมพ์แถวจากโฟลเดอร์นี้; โฟลเดอร์ระบบเดิม 5 โฟลเดอร์ (Super-ERP, SMART-INSTRUMENTS, AR, CHART, TLM) ห้าม track และห้ามแก้; fixture สังเคราะห์เท่านั้น (HN/AN/VN ขึ้นต้น `99`, ไม่มีเลข 13 หลัก); ก่อนรวมงานสแกน diff หาเลข 13 หลักและ `AIza`
- ห้าม commit `.xlsx/.xls/.csv`, `data-private/`, `scripts/vendor/`
- commit ทุกครั้งลงท้าย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

1. HN เดียวมาสองครั้งในวันเดียว แล้ว REP หรือไฟล์ CR ไม่มีเวลา → ไม่ลงทั้งสองครั้ง นับเป็น "กำกวม" พร้อมเลขแถว; มีเวลา → ลงตรงครั้ง (Task 3, 4)
2. เวลาในไฟล์หลายรูป `08:30`, `8:30`, `0830`, `08.30`, `08:30:15`, เศษวันของ Excel (0.3541…) → `0830`; เวลาเกิน 23:59 หรืออ่านไม่ได้ → แถวผิดพลาด ไม่ใช่ 0000 (Task 4)
3. นำเข้าไฟล์ตั้งหนี้ OPD ไฟล์เดิมซ้ำ → ทุกแถว "ซ้ำยอดเท่าเดิม"; ครั้งบริการที่ยอดเปลี่ยน → ขัดแย้ง; ไม่มีการตั้งหนี้ซ้ำ (Task 3)
4. ทะเบียน IPD เหมือนเดิมทุกตัวเลข: แม่แบบ IPD เดิมได้ลายเซ็นเดิม, `arCaseCalc_` ของ IPD ได้ค่าเดิม, รายงาน IPD เดิม (Task 1–3, 7)
5. ไฟล์ HOSxP OPD ไฟล์เดียวมีหลายสิทธิ → แถวสิทธิที่ไม่อยู่ใน MAPPING ของทะเบียนไม่ถูกนำเข้า แสดงชื่อสิทธิพร้อมจำนวน; สิทธิ UC ที่ตกหล่นจาก MAPPING จึงเห็นได้ (Task 4, 5)

---

### Task 1: ทะเบียน OPD_UC และ rule

**Files:**
- Modify: `gas/src/Config.js`, `gas/src/ArStore.js`, `gas/src/Setup.js`, `tests/helpers/fakes.js`, `tests/helpers/ar.js`, `web/js/ar/view-util.js`
- Create: `web/js/ar/registers.js`, `tests/web/ar-registers.test.js`
- Test: `tests/gas/ar-store.test.js`, `tests/gas/setup.test.js`, `tests/gas/services.test.js`, `tests/gas/fakes.test.js`

**Interfaces:**
- Produces (backend):
  - `AR_REGISTERS = { IPD: { prop: 'AR_IPD_SPREADSHEET_ID', title: 'IRC-AR-IPD', label: 'ผู้ป่วยใน', rule: 'IPD' }, OPD_UC: { prop: 'AR_OPD_UC_SPREADSHEET_ID', title: 'IRC-AR-OPD-UC', label: 'ผู้ป่วยนอก UC', rule: 'OPD' } }`
  - `arRule_(reg)` → `'IPD'` | `'OPD'` (reg ที่ผ่าน `arParseReg_` แล้ว)
  - `arSetupRows_(reg)` → IPD: เหมือนเดิม (SETTINGS 2 แถว + TEMPLATES 4 แถว); OPD: SETTINGS แถวเดียว `cr_right` (ค่าเดียวกับ `AR_SETTING_DEFAULTS.cr_right`), TEMPLATES ว่าง
  - Setup.js เรียก `arSetupRows_(reg)` ต่อทะเบียน
- Produces (tests): fakes มีชีต `ar:<reg>` ของทุกทะเบียนใน `AR_REGISTERS`; `seedAr(f, data, reg = 'IPD')`
- Produces (web, `web/js/ar/registers.js`):
  - `AR_REGS = { IPD: { label: 'ผู้ป่วยใน', short: 'IPD', rule: 'IPD' }, OPD_UC: { label: 'ผู้ป่วยนอก UC', short: 'OPD UC', rule: 'OPD' } }`
  - `arRegOf(params)` → reg ที่มีใน `AR_REGS` หรือ `null` (view-util.js re-export ชื่อเดิม)
  - `figureLabels(rule)` → IPD `{ high: 'ส่วนสูง', low: 'ส่วนต่ำ', accrued: 'รายได้ค้างรับ', accruedReceived: 'รับรายได้ค้างรับ', accruedLeft: 'รายได้ค้างรับคงเหลือ' }`; OPD `{ high: 'ปรับปรุงลดลูกหนี้', low: 'ปรับปรุงเพิ่มรายได้และลูกหนี้', accrued: null, accruedReceived: null, accruedLeft: null }`

- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - ar-store: `AR_REGISTERS` เท่ากับค่าข้างบนทุกฟิลด์; `arRule_('OPD_UC') === 'OPD'`, `arRule_('IPD') === 'IPD'`; `arSetupRows_('OPD_UC')` → SETTINGS `[cr_right]`, TEMPLATES `[]`; `arSetupRows_('IPD')` เท่ากับผลเดิม
  - setup: สร้างสเปรดชีต "IRC-AR-IPD" และ "IRC-AR-OPD-UC" ครั้งละ 9 ชีต ตั้ง `AR_OPD_UC_SPREADSHEET_ID`; รันซ้ำไม่สร้างใหม่
  - services: `svc.store('ar:OPD_UC')` ไม่มี property → INTERNAL ข้อความมี "ผู้ป่วยนอก UC"
  - fakes: มีชีต `ar:OPD_UC` ครบ 9 ชีต; `seedAr(f, {cases:[…]}, 'OPD_UC')` เขียนเข้าชีตนั้น
  - web: `arRegOf({reg:'OPD_UC'}) === 'OPD_UC'`, `arRegOf({reg:'opd_uc'}) === null`, `arRegOf({reg:'__proto__'}) === null`; `figureLabels('OPD').accrued === null`
- [ ] **Step 2–4:** รันให้ล้ม (`node --test tests/gas/ar-store.test.js tests/web/ar-registers.test.js`) → เขียน → `npm test` ผ่านทั้งหมด
- [ ] **Step 5: Commit** — `feat(ar): OPD_UC register and register rule`

---

### Task 2: กติกาคำนวณ OPD และคีย์หลัก

**Files:**
- Modify: `gas/src/ArCalc.js`, `gas/src/ArCases.js`, `gas/src/ArReport.js`, `gas/src/ArRefs.js`, `gas/src/ArSetupImport.js` (เฉพาะ migrate preview), `gas/src/ArAdjust.js`
- Test: `tests/gas/ar-calc.test.js`, `tests/gas/ar-cases.test.js`, `tests/gas/ar-report.test.js`, `tests/gas/ar-adjust.test.js`

**Interfaces:**
- Consumes: Task 1 `arRule_`
- Produces:
  - `AR_VISIT_RE = /^[0-9A-Za-z-]{1,20}\|\d{4}-\d{2}-\d{2}\|([01]\d|2[0-3])[0-5]\d$/`
  - `arVisitKey_(hn, ymd, hhmm)` → `hn + '|' + ymd + '|' + hhmm`
  - `arBaseOf_(caseKey)` → ส่วนก่อน `:` ตัวแรก (ไม่มี `:` → ทั้งคีย์)
  - `arCaseCalc_(c, mapIdx, today, rule)` — `rule` ไม่ส่ง = `'IPD'` (ผลเดิมทุกฟิลด์); `'OPD'` ตาม Global Constraints
  - `arLoadCases_(svc, reg)` คืน `rule` เพิ่ม และทุกที่ที่เรียก `arCaseCalc_` กับข้อมูลทะเบียนส่ง `L.rule` (ArCases, ArReport, ArRefs, migrate preview); `Ar.js` (แดชบอร์ด IPD) ไม่แก้
  - `arMaskCase_(c, calc, ctx)` เพิ่ม `service_time`: คีย์หลักตรง `AR_VISIT_RE` → `'HH:MM'` จากคีย์, นอกนั้น `''`
  - `arReportSetup_` จัดกลุ่มรายด้วย `arBaseOf_(c.case_key)` แทน `c.an`
  - `ar.cases.adjust` op `splitPrb` ในทะเบียน rule OPD → INVALID_INPUT `'ทะเบียนนี้ไม่มีส่วน พ.ร.บ.'`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (`today = '2026-12-15'`, rule `'OPD'`)
  - A: setup 1000 refs 'R1' comp 800 → high (dec) 200, low (inc) 0, net 800, accrued 0
  - B: setup 1000 refs 'R1' comp 1300 → high 0, low 300, net 1300, accrued 0, accruedLeft 0; receipt 'RC1' → received 1300, outstanding 0
  - C: setup 1000 refs '' → high 0, low 0, net 1000
  - IPD (ไม่ส่ง rule): เทสต์เดิมใน ar-calc.test.js ผ่านโดยไม่แก้ตัวเลขใด
  - `arVisitKey_('990001','2026-11-05','0830') === '990001|2026-11-05|0830'`; `AR_VISIT_RE` ไม่รับ `…|2400`, `…|0860`, `…|08:30`; `arBaseOf_('990001|2026-11-05|0830:CR') === '990001|2026-11-05|0830'`, `arBaseOf_('AN99:2') === 'AN99'`
  - OPD_UC ที่ seed 3 ราย (หนึ่งรายมี `:CR`): `ar.cases.list {reg:'OPD_UC'}` คืน `service_time '08:30'`, `high`/`low` ตามกติกา OPD; EXECUTIVE เห็น `an` (VN) และ `hn` แบบ `maskHn_`; `assertNoPii`
  - รายงาน outstanding ของ OPD_UC: `accrued` และ `accruedLeft` ทุกแถวเป็น 0; รายงาน setup ของ OPD_UC นับราย 2 (MAIN + CR ของครั้งเดียวกันเป็นหนึ่งราย) และ cr ถูกต้อง
  - `splitPrb` ใน OPD_UC → INVALID_INPUT; `splitCr` ใน OPD_UC สร้าง `คีย์:CR`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `feat(ar): OPD calculation rule and visit keys`

---

### Task 3: นำเข้า OPD ในหลังบ้าน (SETUP, REP, MIGRATE) และแม่แบบแบบมีชนิด

**Files:**
- Modify: `gas/src/ArImport.js`, `gas/src/ArSetupImport.js`, `gas/src/ArRep.js`, `gas/src/ArStore.js`
- Test: `tests/gas/ar-import.test.js`, `tests/gas/ar-rep.test.js`, `tests/gas/ar-store.test.js`

**Interfaces:**
- Consumes: Task 1, Task 2 (`AR_VISIT_RE`, `arVisitKey_`, `arBaseOf_`, `arRule_`)
- Produces:
  - validate ของทุกชนิดรับ `(raw, i, rule)`; `arImportChunk_` ส่ง `arRule_(reg)`; ทุกแถวที่ validate แล้วมี `base`
  - SETUP OPD แถวเข้า: `{ key, vn, hn, name, service_date, right_name, gross, cr }` — `key` ตรง `AR_VISIT_RE` และส่วน HN/วันที่ของ key ต้องเท่ากับ `hn`/`service_date` (ไม่ตรง → `'คีย์ไม่ตรงกับ HN หรือวันที่ แถวที่ n'`); `vn` ≤ 20 ว่างได้; ออก `{ base: key, an: vn, hn, name, admit_date: service_date, disch_date: service_date, right_name, gross, cr }` แล้ว plan/preview/commit เดิมใช้ `r.base` แทน `r.an` ทุกที่ (ข้อความ "AN ซ้ำ" ของ OPD เป็น "ครั้งบริการซ้ำ")
  - REP OPD แถวเข้า: `{ key, ref, comp, cr }` หรือ `{ hn, date, ref, comp, cr }` (ไม่มีเวลา); plan หา MAIN: มี key → ตรงตัว; ไม่มี → MAIN ที่ `arBaseOf_` ขึ้นต้นด้วย `hn + '|' + date + '|'` หนึ่งราย → จับคู่, หลายราย → กลุ่มใหม่ `ambiguous`, ไม่มี → `notFound`; preview คืน `ambiguous: { n, rows: [เลขแถว 1-based, สูงสุด 100] }`; commit ไม่แตะ ambiguous; merge ซ้ำ (ราย, งวด) ใช้ base ที่หาได้
  - MIGRATE OPD แถวเข้า: `{ key, vn, hn, name, service_date, right_name, origin_right, kind, setup_amount, gross_amount, adj_amount, comp, refs, received_date, receipt_no }` (`key` ยาว ≤ 40, `arBaseOf_(key)` ตรง `AR_VISIT_RE` และส่วน HN/วันที่ตรงกับ `hn`/`service_date`, ส่วนท้ายเป็น `CR` หรือเลข 1–4 หลัก, ไม่มี `PRB`; กติกาอื่นเหมือน R1) ออก `{ key, base, an: vn, admit_date: service_date, disch_date: service_date, … }`
  - IPD: แถวเข้าและข้อความ error เหมือนเดิมทุกตัว
  - `arTemplateSpec_(spec, rule)`:
    - IPD ไม่มี `type` → เหมือนเดิม (คืน `{an, ref, comp, cr}` ไม่มี type)
    - `type: 'REP'` (OPD): `{ type, key, ref, comp, cr }`
    - `type: 'SETUP'`: `{ type, key, vn?, name?, right, amount }` โดย `amount` = `{ col }` หรือ `{ cost, discount?, paid? }`
    - `type: 'CR'`: `{ type, key, amount }` โดย `amount` = `{ col, factor }` (factor จำนวนบวก ≤ 100000) หรือ `{ fixed }` (จำนวนบวก)
    - `type: 'MIGRATE'`: `{ type, key, vn?, name?, right, setup, adj?, ref?, comp?, received?, receipt?, due?, net?, paidAmt?, outstanding? }` (สามตัวท้ายเป็นคอลัมน์ยอดที่ชีตคิดไว้ ใช้เทียบ)
    - `key` = `{ hn, date, time? }` | `{ hn, vn }` | `{ col }`; ทุกชื่อคอลัมน์ผ่าน `arTemplateText_`; คีย์อื่น → INVALID_INPUT `'แม่แบบไม่ถูกต้อง'`; ชนิด SETUP/CR/MIGRATE ในทะเบียน IPD → INVALID_INPUT
  - `arTemplateSignature_(spec)`: ไม่มี type → ผลเดิม; มี type → `type + ':' + ` คอลัมน์ทั้งหมดของ spec (รวม key) ไม่ซ้ำ เรียง คั่น `|`
  - `ar.templates.list` คืน spec ที่มี type ด้วย; ชื่อแม่แบบไม่ซ้ำภายในทะเบียน (เหมือนเดิม)

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (OPD_UC, HN `990001`, `990002`)
  - SETUP: 3 ครั้งบริการใหม่ (`990001|2026-11-05|0830`, `990001|2026-11-05|1400`, `990002|2026-11-06|0915` cr 500) → new 3; commit → CASES 4 แถว (`:CR` หนึ่งแถว) `an` = VN, `admit_date` = `disch_date` = วันบริการ; นำเข้าไฟล์เดิมซ้ำ → same 3; เปลี่ยน gross หนึ่งครั้ง → conflict 1; key ไม่ตรง hn → INVALID_INPUT มี "แถวที่ 1"; คีย์ `…|08:30` → INVALID_INPUT
  - REP: `{ key: '990002|2026-11-06|0915', ref:'R1', comp: 900 }` → matched; `{ hn:'990002', date:'2026-11-06' }` → matched (ครั้งเดียว); `{ hn:'990001', date:'2026-11-05' }` → ambiguous rows `[เลขแถว]` และ commit ไม่เปลี่ยน CASES ของ 990001; `{ hn:'990009', date:'2026-11-05' }` → notFound; นำเข้าซ้ำ → dup
  - MIGRATE: แถว `990001|2026-11-05|0830`, `990001|2026-11-05|0830:CR`, `990001|2026-11-05|0830:2` → ผ่าน; `…:PRB` → INVALID_INPUT; คีย์ยาว 41 → INVALID_INPUT
  - แม่แบบ: บันทึก/อ่าน SETUP, CR (`{col, factor: 3}` และ `{fixed: 10000}`), REP, MIGRATE ของ OPD_UC ได้; `factor: 0` → INVALID_INPUT; SETUP ใน IPD → INVALID_INPUT; ลายเซ็นแม่แบบ seed IPD ทั้ง 4 เท่ากับค่าที่คำนวณก่อนแก้ (ฝังค่าคาดหวังเป็นสตริงในเทสต์)
  - ทุกกรณี: `assertNoPii(f.sheets.core.AUDIT)` และข้อความ error ไม่มี HN
  - IPD: เทสต์ ar-import / ar-rep เดิมผ่านโดยไม่แก้
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `feat(ar): OPD setup, REP and migration imports with typed templates`

---

### Task 4: ตัวอ่านไฟล์ OPD ในเบราว์เซอร์ (ฟังก์ชันบริสุทธิ์)

**Files:**
- Create: `web/js/ar/opd-map.js`, `tests/web/ar-opd-map.test.js`
- Modify: `web/js/ar/migrate-parse.js` (`parseMapping` รับ rule)

**Interfaces:**
- Consumes: `web/js/ar/util.js` (`normText`, `toYmd`, `toAmount`, `amountError`, `round2`), `columnIndex` จาก `rep-map.js`, รูปแบบ workbook model เดิม (`{ sheetNames, sheets: { [name]: { rows } } }`)
- Produces (`opd-map.js`):
  - `parseTime(v)` → `'HHMM'` | `null`: รับ `'08:30'`, `'8:30'`, `'0830'`, `'08.30'`, `'08:30:15'`, `'8.30 น.'`, เศษวัน Excel 0 ≤ v < 1 (ปัดลงเป็นนาที), เลข 830 → `'0830'`; ชั่วโมง > 23 หรือนาที > 59 → `null`
  - `vnDateTime(vn)` → `{ ymd, hhmm }` | `null`: VN 12 หลัก `yymmddhhmmss` โดย yy เป็นปี พ.ศ. 2 หลัก (2500 + yy − 543 = ปี ค.ศ.); วันที่ไม่จริงหรือเวลาเกิน → `null`
  - `visitKey(hn, ymd, hhmm)` → `hn|ymd|hhmm`
  - `findHeaderBySpec(rows, columns, limit = 15)` → ดัชนีแถวแรกที่มีทุกชื่อใน `columns` (เทียบหลัง `normText`) หรือ `-1`
  - `specColumnsOf(spec)` → ชื่อคอลัมน์ทั้งหมดของ spec ที่มี type (key, amount, …) ไม่ซ้ำ
  - `matchTypedTemplate(rows, templates, type)` → `{ template, candidates, headerRow }`: แม่แบบชนิด `type` ที่ `findHeaderBySpec(rows, specColumnsOf(spec))` เจอแถวหัว เป็น candidates (แต่ละตัวมี `headerRow` ของตัวเอง); เลือกเองเฉพาะเมื่อมีตัวเดียว (`template` = ตัวนั้น, `headerRow` ของมัน) นอกนั้น `template: null`, `headerRow: -1`
  - `readKey(row, idx, key)` → `{ hn, ymd, hhmm }` | `{ error }`: `{hn,date,time}` อ่านสามคอลัมน์ (time ว่าง → hhmm `''`); `{hn,vn}` ใช้ `vnDateTime`; `{col}` อ่าน `'HN  dd/mm/yyyy hh:mm'` (ปี พ.ศ. หรือ ค.ศ., ช่องว่างกี่ช่องก็ได้)
  - `applySetupTemplate(rows, headerRow, spec)` → `{ rows: [{ key, vn, hn, name, service_date, right_name, gross }], skipped, errors }` — gross จาก `amount.col` หรือ cost − discount − paid; แถวไม่มี HN ข้าม; เวลาอ่านไม่ได้ → error `'เวลาอ่านไม่ได้ แถวที่ n'`; ยอดอ่านไม่ได้ → `amountError`
  - `applyCrTemplate(rows, headerRow, spec)` → `{ rows: [{ hn, ymd, hhmm, amount }], skipped, errors }` (amount = col × factor ปัด 2 ตำแหน่ง หรือ fixed)
  - `combineOpdSetup({ setupFiles, crFiles }, mappingRows)` → `{ rows: [{ key, vn, hn, name, service_date, right_name, gross, cr }], skippedRights: [{ right, n }] (เรียงจำนวนมากก่อน), stats: { dupAcross, crNotFound, crAmbiguous, crOverGross, zero, negative }, winners }` — ไฟล์ตั้งหนี้เรียงด้วย `orderSetupFiles` (R19) ไฟล์หลังชนะต่อคีย์; แถวที่ `arNormRight`-เทียบแล้วไม่อยู่ใน mappingRows ไม่นำเข้า; แถว CR จับกับแถวตั้งหนี้ของชุดนี้: มี hhmm → คีย์ตรง, ไม่มี → HN+วันที่ที่มีครั้งเดียว (หลายครั้ง → crAmbiguous, ไม่มี → crNotFound); cr รวมทุกไฟล์ต่อคีย์; cr > gross → crOverGross และไม่ใส่ cr ของคีย์นั้น
  - `applyOpdRepTemplate(rows, headerRow, spec, { fileName, fixedRef })` → `{ rows: [{ key } | { hn, date }, ref, comp, cr], skipped, errors }` (cr `null` เมื่อแม่แบบไม่มีคอลัมน์ CR)
  - `applyMigrateTemplate(rows, headerRow, spec, { crRight })` → `{ rows: [แถว MIGRATE OPD ตาม Task 3], sheetTotals: { [right]: { n, due, net, received, outstanding } }, renamed, errors }` — คีย์ซ้ำได้ `:2`, `:3`…; สิทธิ = crRight → kind CR คีย์ `:CR` (ชน → เลขถัดไป kind CR); `sheetTotals` รวมเฉพาะคอลัมน์ยอดที่แม่แบบจับไว้
- Produces: `parseMapping(model, { rule = 'IPD' } = {})` — OPD อ่านหัว `'ลูกหนี้ OPD'`, `'รายรับ OPD'` แทน IPD

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (model สังเคราะห์, HN `99…`)
  - `parseTime`: ทุกรูปใน Review Focus 2 → `'0830'`; `'24:00'`, `'08:60'`, `'abc'` → `null`; `0.5` → `'1200'`
  - `vnDateTime('691105083012')` → `{ ymd: '2026-11-05', hhmm: '0830' }`; `'691331083012'` → `null`
  - `readKey` `{col}`: `'990001  05/11/2569 08:30'` → `{ hn:'990001', ymd:'2026-11-05', hhmm:'0830' }`
  - `applySetupTemplate`: หัวอยู่แถว 3 (`findHeaderBySpec`), 4 แถว (หนึ่งแถว HN ว่างถูกข้าม, หนึ่งแถวเวลา `'25:00'` → error มี "แถวที่"), gross จาก cost/discount/paid ถูก
  - `combineOpdSetup`: สิทธิ "ข้าราชการ" ไม่อยู่ใน MAPPING 2 แถว → skippedRights `[{right:'ข้าราชการ', n:2}]`; CR ไม่มีเวลา + HN มาสองครั้งวันนั้น → crAmbiguous 1 และไม่มี cr ลงทั้งสองครั้ง; CR มีเวลา → cr ลงครั้งนั้น; CR × 3 (CLOPIDOGREL 4 เม็ด) → 12; fixed 10000 → 10000; ไฟล์ตั้งหนี้สองไฟล์คีย์ซ้ำ → ไฟล์ lastModified ใหม่กว่าชนะ
  - `applyOpdRepTemplate`: key แบบ `{hn,date}` → แถว `{ hn, date }`; แบบ `{hn,date,time}` → `{ key }`; แถว "รวม" ที่ HN ไม่มีตัวเลขถูกข้าม
  - `applyMigrateTemplate`: คีย์ซ้ำ 2 แถว → `:2` renamed 1; สิทธิ crRight → `:CR`; sheetTotals ต่อสิทธิถูก
  - `parseMapping(model, { rule: 'OPD' })` อ่านหัว OPD; IPD เดิมไม่เปลี่ยน
  - ข้อความ error ทุกตัวไม่มี HN (ตรวจด้วยรายการ HN สังเคราะห์)
- [ ] **Step 2–4:** รันให้ล้ม (`node --test tests/web/ar-opd-map.test.js`) → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `feat(ar): OPD file readers with typed column templates`

---

### Task 5: หน้านำเข้าตั้งหนี้และ REP ของ OPD

**Files:**
- Modify: `web/js/views/ar-setup.js`, `web/js/views/ar-rep.js`, `web/css/app.css` (ถ้าต้องมีคลาสใหม่ ให้ขึ้นต้น `ar-`)
- Create: `web/js/ar/opd-forms.js`, `tests/web/ar-opd-views.test.js`

**Interfaces:**
- Consumes: Task 1 (`AR_REGS`, `arRegOf`), Task 3 (preview `ambiguous`, actions เดิม), Task 4 ทั้งหมด
- Produces (`opd-forms.js`, ส่งออกเพื่อเทสต์):
  - `typedTemplateFormHtml(type, headers, spec, { payers, tplName })` → ฟอร์มจับคอลัมน์ของชนิดนั้น (key: เลือกโหมด HN+วันที่+เวลา / HN+VN / คอลัมน์คีย์; ชนิด CR: วิธีคิดยอด "คอลัมน์ยอด", "จำนวน × ตัวคูณ", "ยอดคงที่ต่อแถว"; SETUP: ภาระหนี้ หรือ ค่าใช้จ่าย/ส่วนลด/ชำระแล้ว)
  - `typedTemplateFromForm(type, values)` → `{ spec, error }` (spec รูปตาม Task 3; ช่องบังคับว่าง → error ภาษาไทย)
  - `vnSampleHtml(samples)` → ตารางตัวอย่างวันเวลาที่ถอดจาก VN (แสดงเฉพาะวันที่ พ.ศ. และเวลา ไม่มี HN/VN) ให้ผู้ใช้ยืนยันก่อนบันทึกแม่แบบโหมด VN
  - `skippedRightsHtml(list)` → "สิทธิไม่อยู่ในทะเบียนนี้" ชื่อสิทธิ + จำนวน (5 รายการแรก แล้ว "และอีก n สิทธิ")
  - `ambiguousHtml(amb)` → "กำกวม n แถว (HN เดียวหลายครั้งในวันเดียว ไฟล์ไม่มีเวลา)" + เลขแถว
- หน้า `#/ar/OPD_UC/setup`: เลือกหลายไฟล์ → แต่ละไฟล์: หาแม่แบบชนิด SETUP หรือ CR ที่ตรง (`matchTypedTemplate`); ไม่ตรง → ปุ่ม "จับคอลัมน์" เปิดฟอร์ม (เลือกชนิด SETUP/CR + แถวหัว) บันทึกแม่แบบด้วย `ar.templates.save` → ตรวจด้วย `combineOpdSetup` กับ MAPPING จาก `ar.meta` → แสดง skippedRights, stats, winners → `runArImport` kind `SETUP` → preview/conflict/commit แบบเดิม
- หน้า `#/ar/OPD_UC/rep`: เหมือน IPD แต่ใช้แม่แบบชนิด REP (`matchTypedTemplate` + `applyOpdRepTemplate`), ฟอร์มจับคอลัมน์มี key แทน AN, preview แสดง `ambiguousHtml`
- หน้า IPD ทั้งสองเหมือนเดิมทุกอย่าง (แยกทางด้วย `AR_REGS[reg].rule`)

- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - `typedTemplateFromForm('CR', { keyMode:'hnDateTime', hn:'HN', date:'วันที่', time:'เวลา', amountMode:'factor', amountCol:'จำนวน', factor:'3' })` → spec `{ type:'CR', key:{hn:'HN',date:'วันที่',time:'เวลา'}, amount:{col:'จำนวน', factor:3} }`; factor `'0'` → error; amountMode `'fixed'` fixed `'10000'` → `{fixed:10000}`
  - `typedTemplateFromForm('SETUP', …)` โหมด VN → `key:{hn, vn}`; ไม่เลือกสิทธิ → error
  - `vnSampleHtml` ไม่มีเลข HN/VN สังเคราะห์ในผล; แสดง `'05/11/2569 08:30'`
  - `skippedRightsHtml` 7 สิทธิ → แสดง 5 + "และอีก 2 สิทธิ"; escape ชื่อสิทธิ `<b>`
  - `ambiguousHtml({ n: 2, rows: [4, 9] })` มี "กำกวม 2 แถว" และ "4, 9"
  - หน้า IPD: เทสต์ views เดิมผ่านโดยไม่แก้
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `feat(ar): OPD setup and REP import pages`

---

### Task 6: ตั้งค่าแยกทะเบียน ย้ายทะเบียนเดิม OPD และ MAPPING OPD

**Files:**
- Modify: `web/js/app.js`, `web/js/views/ar-settings.js`, `web/js/nav.js`
- Test: `tests/web/ar-views2.test.js` (หรือไฟล์เทสต์ settings เดิม), `tests/web/nav.test.js`, `tests/web/ar-views1.test.js`

**Interfaces:**
- Consumes: Task 1, Task 3 (MIGRATE OPD, แม่แบบ MIGRATE), Task 4 (`applyMigrateTemplate`, `parseMapping({rule})`), Task 5 (`typedTemplateFormHtml`, `typedTemplateFromForm`)
- Produces:
  - เส้นทาง `ar/:reg/settings`; `ar/settings` เดิมยังเปิดได้และเป็น IPD
  - หน้าตั้งค่าอ่าน `params.reg`: หัวเรื่อง "ตั้งค่าทะเบียนลูกหนี้ " + label; MAPPING นำเข้าด้วย `parseMapping(model, { rule })`; ชื่อสิทธิ CR (OPD ไม่มีช่อง พ.ร.บ.); สวิตช์แหล่งข้อมูล legacy/irc แสดงเฉพาะ IPD
  - ย้ายทะเบียนเดิม OPD: เลือกไฟล์ → เลือกชีต → `matchTypedTemplate(…, 'MIGRATE')` หรือฟอร์มจับคอลัมน์ชนิด MIGRATE → `applyMigrateTemplate` → `runArImport` kind `MIGRATE` → ตารางเทียบยอดต่อกลุ่ม (กลุ่มจาก MAPPING ของ IRC ทั้งสองฝั่ง เฉพาะยอดที่แม่แบบจับไว้) → ยืนยันนำเข้าทั้งที่ไม่ตรงได้แบบ IPD
  - `compareTotals(sheetTotals, byGroup, fields)` รับรายชื่อฟิลด์ที่จะเทียบ (ค่าตั้งต้น = ชุดเดิมของ IPD)
  - `settingsSections(rule)` → IPD `['mapping', 'migrate', 'rights', 'source']`, OPD `['mapping', 'migrate', 'rights']`; `rightFields(rule)` → IPD `['cr_right', 'prb_right']`, OPD `['cr_right']`
- เมนู (`nav.js`): โมดูล AR เปลี่ยน title เป็น `'ลูกหนี้ค่ารักษาพยาบาล'` desc `'ทะเบียนลูกหนี้ผู้ป่วยในและผู้ป่วยนอก UC การตั้งหนี้ REP และการรับเงิน'`; รายการเดิมของ IPD คงไว้ (href เดิม, ตั้งค่า IPD ใช้ `#/ar/IPD/settings`) แล้วต่อด้วย OPD UC: `'ทะเบียน OPD UC'` `#/ar/OPD_UC/cases` (view.individual), `'นำเข้าตั้งหนี้ OPD UC'` `#/ar/OPD_UC/setup` (ar.import), `'นำเข้า REP OPD UC'` `#/ar/OPD_UC/rep` (ar.import), `'รับเงิน OPD UC'` `#/ar/OPD_UC/receipts` (view.reports), `'รายงาน OPD UC'` `#/ar/OPD_UC/reports` (view.reports), `'ตั้งค่าลูกหนี้ OPD UC'` `#/ar/OPD_UC/settings` (admin, tail)

- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - nav: รายการ AR มี href ทั้ง 12 ข้างบนตามลำดับ (IPD 6 แล้ว OPD UC 6) พร้อม cap; title ใหม่
  - `compareTotals(sheet, irc, ['n','due','net'])` เทียบเฉพาะสามฟิลด์; ไม่ส่ง fields → ผลเดิมของเทสต์ IPD
  - router ฝั่งเว็บ: `matchRoute` ของ `ar/OPD_UC/settings` ได้ reg `OPD_UC`; `ar/settings` ยังเจอ
  - `settingsSections('OPD')` ไม่มี `source`, `rightFields('OPD')` ไม่มี `prb_right`; IPD มีครบ
  - แก้เทสต์ nav/home ที่ตรวจ title `'ลูกหนี้ IPD'` เป็น title ใหม่ (การเปลี่ยนนี้แผนนี้สั่ง)
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `feat(ar): per-register settings, OPD migration and menu`

---

### Task 7: ป้ายและคอลัมน์ตามทะเบียนในหน้ารายการ รายงาน และรับเงิน

**Files:**
- Modify: `web/js/views/ar-cases.js`, `web/js/views/ar-reports.js`, `web/js/views/ar-receipts.js`
- Test: `tests/web/ar-views1.test.js`, `tests/web/ar-views2.test.js`

**Interfaces:**
- Consumes: Task 1 (`AR_REGS`, `figureLabels`), Task 2 (`service_time`, กติกา OPD)
- Produces:
  - `caseRowsHtml(rows, { canEdit, rule = 'IPD' })`: OPD คอลัมน์ `VN`, `HN`, `ชื่อ-สกุล`, `วันที่รับบริการ` (พ.ศ. + เวลา `service_time`), `สิทธิ`, `ชนิด`, ยอดเดิม
  - `caseExportRows(rows, rule = 'IPD')` และ `CASE_EXPORT_HEADERS_OPD`: VN, HN, ชื่อ-สกุล, วันที่รับบริการ, เวลา, สิทธิ, กลุ่ม, ชนิด, ภาระหนี้, ประมาณการชดเชย, ปรับปรุงลดลูกหนี้, ปรับปรุงเพิ่มรายได้และลูกหนี้, ลูกหนี้รอชำระ, รับชำระลูกหนี้, ลูกหนี้คงเหลือ, งวด, วันที่รับเงิน, เลขที่ใบเสร็จ
  - `opsFor(rule)` → IPD `['right', 'amount', 'splitPrb', 'splitCr', 'result', 'note']`, OPD เหมือนกันแต่ไม่มี `splitPrb`; เมนูปรับปรุงสร้างจาก `opsFor`
  - `reportTable(kind, data, rule = 'IPD')`: outstanding ของ OPD ใช้หัว ภาระหนี้, ประมาณการชดเชย, ปรับปรุงลดลูกหนี้, ปรับปรุงเพิ่มรายได้และลูกหนี้, ลูกหนี้รอชำระ, รับชำระลูกหนี้, ลูกหนี้คงเหลือ (ไม่มีคอลัมน์รายได้ค้างรับ 3 คอลัมน์); receipt ของ OPD ไม่มีคอลัมน์รายได้ค้างรับ/รับรายได้ค้างรับ; setup ของ OPD ไม่มีคอลัมน์ พ.ร.บ.
  - `receiptCaseTable(data, rule = 'IPD')` และ `refsRowsHtml(rows, { …, rule = 'IPD' })` ของ OPD ไม่มีคอลัมน์รายได้ค้างรับ
  - หัวเรื่องหน้า: `'ทะเบียนลูกหนี้ ' + AR_REGS[reg].short` (IPD ได้ข้อความเดิม `'ทะเบียนลูกหนี้ IPD'`) และแบบเดียวกันในหน้าอื่น
- IPD: ทุก helper ที่ไม่ส่ง rule ได้ผลเดิม (เทสต์เดิมผ่านโดยไม่แก้)

- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - `reportTable('outstanding', data, 'OPD').headers` เท่ากับรายการ OPD ข้างบนนำหน้าด้วย `'กลุ่ม', 'เดือนตั้งหนี้', 'ราย'`; ไม่มีคำ "รายได้ค้างรับ"
  - `reportTable('receipt', {pending:false, totals:[…]}, 'OPD').headers` ไม่มี "รับรายได้ค้างรับ"
  - `caseRowsHtml([{… service_time:'08:30', disch_date:'2026-11-05', an:'99…'}], { rule:'OPD' })` มี `'05/11/2569 08:30'` และหัว `VN`
  - `caseExportRows(rows, 'OPD')[0]` ยาวเท่า `CASE_EXPORT_HEADERS_OPD`
  - `opsFor('OPD')` ไม่มี `splitPrb`; `opsFor('IPD')` เท่ากับ `AR_ADJUST_ACTIONS` เดิม
  - เทสต์ IPD เดิมทั้งหมดผ่าน
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `feat(ar): OPD labels and columns in register, reports and receipts`

---

### Task 8: ข้อมูลทดลอง OPD UC และคู่มือ

**Files:**
- Modify: `scripts/dev-data.mjs`, `scripts/dev-server.mjs`, `docs/setup/08-AR-ทะเบียนลูกหนี้.md`
- Test: `tests/web/dev-data-ar.test.js`

**Interfaces:**
- Consumes: Task 3 (MIGRATE OPD), Task 4 (`applyMigrateTemplate`), actions เดิม
- Produces:
  - `makeArOpdDev({ today, seed = 21, n = 400 })` → `{ mapping: [หัว OPD + แถว], registerRows }` ครั้งบริการสังเคราะห์ (HN `99…`, VN 12 หลักขึ้นต้น `69`, บางรายมาสองครั้งในวันเดียวคนละเวลา, บางรายมี CR, บางรายมี REP และใบเสร็จ) และ `arOpdDevSpec` = แม่แบบ MIGRATE ที่ตรงกับหัวของ `registerRows`
  - dev-server: บันทึก MAPPING OPD และแม่แบบ, ย้ายทะเบียนทดลองเข้า `OPD_UC` ผ่าน action จริง (ar.mapping.save, ar.templates.save, ar.import.begin/chunk/preview/commit) แล้วพิมพ์ `AR OPD UC dev data: <n> visits`
  - คู่มือ 08 เพิ่มหัวข้อ "ทะเบียน OPD UC" ตาม spec ข้อ 6.9: ติดตั้ง (รัน setup ใหม่ได้ `AR_OPD_UC_SPREADSHEET_ID`), นำเข้า MAPPING OPD, สร้างแม่แบบตั้งหนี้/CR/REP/ทะเบียนเดิมครั้งแรก, ตรวจตัวอย่างวันเวลาจาก VN ก่อนบันทึก, "กำกวม" คืออะไรและแก้อย่างไร (ใช้ไฟล์ที่มีเวลา หรือบันทึกผลที่หน้ารายตัว), สิทธิไม่อยู่ในทะเบียนนี้, สาเหตุยอดไม่ตรงที่พบบ่อย (ไม่มีตัวเลขหรือชื่อจริง)
- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - `makeArOpdDev` ผลแน่นอนต่อ seed; ไม่มีเลข 13 หลัก; HN ขึ้นต้น `99`; อย่างน้อยหนึ่ง HN มีสองครั้งในวันเดียว
  - ผ่าน `applyMigrateTemplate(…, arOpdDevSpec)` แล้วเข้า fake store ด้วย MIGRATE: preview ตารางเทียบยอดต่างกัน 0.00 ทุกกลุ่ม (ยอดที่ชีตคิดไว้สร้างด้วยกติกา OPD)
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน; `PORT=5197 node scripts/dev-server.mjs` พิมพ์บรรทัด AR OPD UC (ปิดเซิร์ฟเวอร์หลังเห็น)
- [ ] **Step 5: Commit** — `feat(ar): OPD UC dev data and guide`

---

### หลังทำครบทุก Task

- [ ] merge `main` ล่าสุดเข้า branch, `npm test` ผ่านทั้งหมด, สแกน diff กับ main หาเลข 13 หลักและ `AIza` ต้องว่าง (นอกจากข้อความแผนที่อธิบายกติกานี้), `git ls-files` ไม่มี `.xlsx/.xls/.csv` หรือ `scripts/vendor/`
- [ ] รีวิวทั้ง branch และลองหน้าเว็บกับข้อมูลทดลอง แล้วรายงาน branch `irc-ar-opd-uc` พร้อมเปิด PR (ไม่ push) โดยบอกว่าต้อง merge PR ของ `irc-plan7-ar` ก่อน
