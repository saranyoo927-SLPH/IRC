# แผน 5: ย้ายโมดูล BILL (การเรียกเก็บ สปสช. ของ Super-ERP) พร้อม AI หลังบ้านและรายงาน Word

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ย้ายแท็บ "การเรียกเก็บ" (`erp-billing`) ของ Super-ERP เข้า IRC เป็นโมดูล BILL ครบความสามารถเดิม (ไทล์ ตารางกองทุน กราฟรายเดือน ตาราง 14 ชุด รายงาน AI ผู้บริหาร รายงาน Word) โดยข้อมูลผ่าน IRC Hub, คีย์ Gemini อยู่หลังบ้าน, และไม่มีตัวเลขสมมติ

**Architecture:** หลังบ้านเรียก `NHSO_BILLING_URL?action=all&fy=<ปีงบ>` แบบ GET ผ่าน helper ใหม่ `fetchUpstreamQuery_` ตัดเหลือฟิลด์ตามรายการที่อนุญาต แล้ว cache ผลที่ตัดแล้วต่อปีงบ AI (Gemini) เรียกจากหลังบ้านด้วยคีย์ใน Script Properties และ prompt ที่หลังบ้านสร้างเองจากข้อมูลที่ตัดแล้ว หน้าเว็บเป็น ES modules ตามแบบหน้า INST/CHART ตรรกะคำนวณเป็นฟังก์ชันบริสุทธิ์ใน `web/js/bill/` รายงาน Word สร้างในเบราว์เซอร์ด้วย docx 8.5.0 ที่โหลดเมื่อกดปุ่มเท่านั้น

**Tech Stack:** Google Apps Script (V8), Node 22 `node --test`, ES modules ไม่มี build, Chart.js 4.4.7, docx 8.5.0 (UMD), ไอคอนชุด IconSaga ใน `web/js/icons.js`

**Spec:** `docs/specs/2026-12-15-irc-phase1-design.md` — หัวข้อ 5 (ไลบรารี docx 8.5.0), 6 (สิทธิ์), 7.2 (การ์ด BILL), 7.6 (Super-ERP: AI, Word, ตัดตัวเลขสำรอง, cache), 9 (`erp.billing`, `erp.ai`), 11, 12 ขั้น 5; หน้าตา: `docs/superpowers/specs/2026-12-16-irc-smarttb-look-design.md`. แผนที่ระบบเดิม (ผู้ควบคุมสรุปจากโค้ด): แท็บ `erp-billing` ของ `Super-ERP-main/index.html`

**ขอบเขต:** แผนนี้ทำเฉพาะ BILL + โครง ERP ที่ BILL ใช้ (GET upstream มีพารามิเตอร์, Gemini หลังบ้าน) FIN, FKPI, STRAT, EXEC และ AI วิเคราะห์ภาพรวม (A2 ของระบบเดิม) อยู่ในแผนถัดไป

## Global Constraints

- ไม่มี build step; CDN ปักรุ่นเท่านั้น (Chart.js 4.4.7 เดิม; **docx 8.5.0** จาก `https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js` โหลดด้วยแท็ก `<script>` ที่สร้างตอนกดปุ่มสร้างรายงาน Word เท่านั้น ได้ `globalThis.docx`); ห้ามใช้ Tailwind CDN, esm.sh หรือ docx 9.x ของระบบเดิม; UI ภาษาไทย วันที่ พ.ศ.; path relative ใน `web/`; เบราว์เซอร์เรียกได้เฉพาะ IRC Hub + CDN (spec 9)
- ไอคอน: ใช้ชื่อที่มีใน `web/js/icons.js` เท่านั้น (เทสต์ `tests/web/icons.test.js` ตรวจทุกชื่อใน nav/views/`web/js/inst`); HTML ที่ใส่หลัง mount ต้องเรียก `createIcons(root)` จาก `web/js/icons.js`
- ห้ามแสดง 0 หรือเลขสมมติระหว่างโหลด; ไม่มีข้อมูล → "ยังไม่มีข้อมูล"; **ตัดตัวเลขสำรองของระบบเดิมทั้งหมด** (`billingMonthly`, `billingFunds`, `loadSampleData`, ค่า 130,797,692.08, การประมาณรายเดือนจากสัดส่วน); ทุกการตรวจสิทธิ์อยู่หลังบ้าน (`actionTable_` + `requireCap_`)
- รูปแบบคำตอบ/รหัส error 7 ตัวตามแผน 1; `gas/src`: top level มีแค่ `function` และ `const` แบบ literal, helper ลงท้าย `_`, ชื่อห้ามซ้ำข้ามไฟล์; แตะ Google เฉพาะใน Services/Store/Main/Setup
- **ข้อมูลการเรียกเก็บเป็นยอดรวม แต่หลังบ้านต้องตัดตามรายการฟิลด์ที่อนุญาตเสมอ:** คีย์อื่นจาก upstream ห้ามถึงเบราว์เซอร์และห้ามเข้า cache; `smt.quality.duplicateRows` และ `codeFixedItems` ส่งเป็นจำนวนเท่านั้น (แถวอาจมีข้อมูลรายบุคคล)
- **AI (Gemini):** คีย์อยู่ใน Script Property `GEMINI_API_KEY` เท่านั้น ส่งด้วย header `x-goog-api-key` (ห้ามอยู่ใน URL, log, AUDIT, ข้อความ error หรือคำตอบ); รุ่นจาก `GEMINI_MODEL` (ค่าเริ่ม `gemini-2.5-flash`); **ห้ามเป็นตัวกลางส่งคำถามอิสระไป AI** — หลังบ้านสร้าง prompt เองจากข้อมูลการเรียกเก็บที่ตัดแล้ว ตัดโหมด "custom" ของระบบเดิมทิ้ง; ข้อความ AI แสดงแบบ text (`white-space: pre-wrap`) ไม่แปลง markdown เป็น HTML; ตัดการเก็บคีย์ใน `localStorage` และช่องกรอกคีย์ในหน้าเว็บ
- ข้อความ error จากระบบเดิมหรือ Gemini ห้ามส่งต่อถึงผู้ใช้: หน้า HTML/`{error:'forbidden'}` → `UPSTREAM_FAILED` 'ระบบต้นทางปฏิเสธการเข้าถึง'; อื่น ๆ → ข้อความไทยคงที่ของ action นั้น
- ทุกข้อความจาก upstream หรือ AI ต้องผ่าน `html`/`esc` (ระบบเดิมใช้ template string ลง `innerHTML` และ `onclick="showFundChart('...')"` ตรง ๆ)
- cache: ข้อมูลที่ตัดแล้ว 5 นาที (`CONFIG.UPSTREAM_TTL_SEC`) คีย์ `up:BILL:<fy>`; ผล AI 10 นาที คีย์ `ai:bill:<fy>:<mode>:<fetchedAt>`; ผลล้มเหลวห้าม cache
- fixture/dev data สังเคราะห์ทั้งหมด; ห้าม commit `.xlsx/.xls/.csv/.pdf/.docx`, `data-private/`, โฟลเดอร์ระบบเดิม 5 โฟลเดอร์
- ผู้ทำงานอ่านไฟล์ระบบเดิมได้เฉพาะ `C:/Projects/Intelligence Revenue Center/Super-ERP-main (2)/Super-ERP-main/index.html` **บรรทัด 2024–2515, 3860–4632, 5688–5951, 6046–6251, 7977–8235** (อ่านอย่างเดียว; ผู้ควบคุมตรวจแล้ว: ไม่มีเลข 13 หลัก ไม่มีคีย์ — ส่วนอื่นของไฟล์มีชื่อบุคคล ห้ามเปิด) ห้ามแก้หรือ commit; ห้ามแตะ `data-private/`
- ตัวเลขตรวจรับ (spec 11): หน้า BILL ต้องตรงกับแท็บการเรียกเก็บเดิม — ผู้ใช้ตรวจหลัง deploy (คู่มือ 07)

## Review Focus

1. endpoint เดิมถูกล็อก/คืนหน้า HTML/`success:false` → การ์ดและหน้า BILL ขึ้นข้อความไทยคงที่ ไม่ cache ความล้มเหลว การ์ดอื่นปกติ (Task 1)
2. upstream ส่งคีย์แปลก (เช่น `patients`, `debug`) หรือแถวรายบุคคลใน `smt.quality.duplicateRows` → ไม่ถึงเบราว์เซอร์และไม่อยู่ใน cache (Task 1)
3. AI: ไม่ได้ตั้งคีย์ → ข้อความไทยคงที่และไม่เรียก Gemini; คีย์ไม่ปรากฏใน URL คำตอบ AUDIT หรือ error; `prompt`/`customText` ที่ผู้เรียกส่งมาถูกเมิน; ไม่ล็อกอิน → `AUTH_REQUIRED`; Gemini 429/503 → 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง' (Task 2)
4. ชื่อกองทุน/ชื่อรายการ KTP/MOPH/ข้อความ AI ที่มี `<img onerror>` ถูก escape ทุกที่ (ไทล์, การ์ดกองทุน, หน้าต่างกราฟ, ตาราง, หน้ารายงาน) (Task 3–5)
5. ปีงบที่ยังไม่มีข้อมูล (`months` ว่าง) → "ยังไม่มีข้อมูล" ไม่ใช่ตาราง/กราฟเลข 0; upstream คืน `fiscalYear` ไม่ตรงที่ขอ → แถบแจ้ง "ข้อมูลที่ได้เป็นของปีงบ …" (Task 1, 3)

---

### Task 1: หลังบ้าน `erp.billing` และการ์ดหน้าแรก BILL

**Files:**
- Create: `gas/src/Bill.js`, `tests/gas/bill.test.js`, `tests/fixtures/bill.js`
- Modify: `gas/src/Config.js` (`UPSTREAMS.BILL`), `gas/src/Upstream.js` (`fetchUpstreamQuery_`), `gas/src/Router.js`, `gas/src/Home.js`, `gas/src/Setup.js`, `tests/gas/router.test.js`, `tests/gas/home.test.js`

**Interfaces:**
- Consumes: `upstreamUrl_`, `cachePutJson_`/`cacheGetJson_`, `clearUpstreamCache_`, `newUpstreamKey_`, `tlmParseFy_`, `apiError_`, `svc.http.fetchText` (fake: `fetchCalls`)
- Produces:
  - `UPSTREAMS.BILL = { url: 'https://script.google.com/macros/s/AKfycbx_yyoCV0PONUepW6R4jIYP_0dkepKBdk5AGQqEN-AouPLT2LaJDfBW_axvORe6gTN2HQ/exec' }`
  - `fetchUpstreamQuery_(svc, key, query)` → body (object) ไม่ cache; สร้าง URL จาก `upstreamUrl_` + query (`encodeURIComponent` ทุกค่า, ต่อด้วย `&` ถ้ามี `?` แล้ว — รวมกรณีมี `k=`); ความล้มเหลวเหมือน `fetchUpstream_` (ไม่ใช่ 200 → `UPSTREAM_FAILED`; หน้า HTML หรือ `error` โดยไม่มีข้อมูล → 'ระบบต้นทางปฏิเสธการเข้าถึง'; JSON เสีย → `UPSTREAM_FAILED`)
  - `billLoad_(svc, fy)` → `{ data, fyReturned, fetchedAt }` (cache `up:BILL:<fy>`); `success` ไม่จริง → `UPSTREAM_FAILED` 'ดึงข้อมูลการเรียกเก็บไม่สำเร็จ' ไม่ cache
  - `data` = ผลตัดของ body ตามรายการนี้เท่านั้น (ตัวเลข → `Number` ที่ finite ไม่งั้น 0, ข้อความ → `String` ตัดที่ 200 ตัวอักษร, array ตัดตามเพดาน: months ≤ 24, items/funds/byFund/mappings ≤ 300):
    - `timestamp` (ข้อความ), `pivot{funds[{name, amount, count}], totalAmount}`, `pivotMap{mappings[{shortCode, mainFund, subFund}]}`
    - `smt{summary{totalAmount, totalNet, totalDeferred, totalDeducted, totalRecords, heldPending, heldPendingCount}, byFund[{code, name, count, amount, net, totalAmt, totalNet, records, remain}], byMonth[{month, amount, deferred, deducted, remain, net, byFund{<code>: number}}], quality{duplicateCount, duplicateNet, codeFixedCount}}` (`byFund` ใน byMonth: คีย์ตรง `/^[A-Za-z0-9_-]{1,20}$/` สูงสุด 60 คีย์)
    - `op{summary{…12 ฟิลด์ total*}, months[…16 ฟิลด์]}`, `opFixed{totalIn, totalOut, net, items[{month, item, amount, note}]}`, `ip{summary, months}`, `ipSum{laborCut68, laborCutCum, laborCutRemain}`, `anc{summary, months}`, `ofc`, `lgo`, `telemed`, `kidney{summary, months, items}`, `rh{summary{totalComp}, months[{month, comp}]}`, `hcDrug`, `otherFunds`, `ktpClaim{summary, items[{code, name, count, comp}]}`, `mophClaim{summary, items}` — ชื่อฟิลด์ตามที่แท็บเดิมอ่าน (บรรทัด 3860–4632) ห้ามเพิ่มฟิลด์ที่แท็บเดิมไม่อ่าน
  - `fyReturned` = `Number(body.fiscalYear)` ถ้าเป็นเลข ไม่งั้น `null`
  - action `erp.billing { fy }` cap `view.summary` → `{ data, fyReturned }`; `ctx.cachedAt = fetchedAt`
  - `billHomeCard_(svc, fy)` (ลงทะเบียนใน `homeProviders_` เป็น `BILL`): `fy === 'all'` หรือ `smt.byMonth` ว่าง → `{ state: 'nodata' }`; ไม่งั้น `{ state: 'ok', badge: 'ชดเชย ' + pct + '%', metrics: [{ label: 'ยอดชดเชย (บาท)', value: totalNet }, { label: 'จำนวนกองทุน', value: pivot.funds.length || smt.byFund.length }] }` โดย `pct = Math.round(totalNet / totalAmount * 100)` (totalAmount ≤ 0 → badge `null`); รูปแบบ badge/metrics ให้ตรงกับการ์ดอื่นที่มีอยู่
  - Setup (editor): `makeUpstreamKeyBill()`, `clearUpstreamCacheBill(fy)` (ไม่ส่ง fy → ล้างปีงบปัจจุบันและปีก่อน)

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (`tests/gas/bill.test.js`, fixture สังเคราะห์ใน `tests/fixtures/bill.js` ครบ 17 คีย์ + คีย์แปลก `patients`, `debug` + `quality.duplicateRows` ที่มีฟิลด์ `hn`)
  - `erp.billing {fy: 2570}` เรียก URL ที่มี `action=all` และ `fy=2570` (และ `k=` เมื่อตั้ง `UPSTREAM_KEY_BILL`); คำตอบไม่มี `patients`, `debug`, `duplicateRows`, `hn`; `quality.duplicateCount` = จำนวนแถว; เรียกซ้ำภายใน TTL ไม่เรียก upstream ใหม่; cache (`up:BILL:2570`) ไม่มีคีย์แปลก
  - fy `'abc'`/`2400` → `INVALID_INPUT`; ไม่มี token → ok (view.summary)
  - upstream: `success:false` → `UPSTREAM_FAILED` 'ดึงข้อมูลการเรียกเก็บไม่สำเร็จ' และเรียกครั้งถัดไปไปถึง upstream อีก (ไม่ cache); หน้า HTML / `{error:'forbidden'}` → 'ระบบต้นทางปฏิเสธการเข้าถึง'; `{error:'SECRETTEXT'}` → ข้อความไม่มี `SECRETTEXT`
  - `fiscalYear: 2569` ขณะขอ 2570 → `fyReturned: 2569`
  - การ์ด: ok พร้อม badge/metrics ตามสูตร; `byMonth` ว่าง → nodata; upstream ล้ม → การ์ด BILL เป็น error การ์ดอื่นปกติ
  - router test: รายการ action มี `erp.billing`
- [ ] **Step 2: รันให้ล้ม** — `node --test tests/gas/bill.test.js` → FAIL (ยังไม่มี action)
- [ ] **Step 3: เขียน** ตาม Interfaces
- [ ] **Step 4: รันผ่าน** — `node --test tests/gas/bill.test.js tests/gas/router.test.js tests/gas/home.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(bill): erp.billing proxy with field whitelist, per-FY cache and home card"`

### Task 2: AI หลังบ้าน (Gemini) — `erp.ai` รายงานผู้บริหารการเรียกเก็บ

**Files:**
- Create: `gas/src/Ai.js`, `tests/gas/ai.test.js`
- Modify: `gas/src/Services.js` (`http.postJson`), `tests/helpers/fakes.js` (`aiCalls` + คำตอบปลอม), `gas/src/Router.js`, `gas/src/Setup.js`, `tests/gas/router.test.js`, `tests/gas/services.test.js` ถ้ามีเทสต์รูปร่าง services

**Interfaces:**
- Consumes: `billLoad_` (Task 1), `cachePutJson_`/`cacheGetJson_`, `svc.props`
- Produces:
  - `svc.http.postJson(url, bodyObj, headers)` → `{ status, text }` (`contentType: 'application/json'`, `muteHttpExceptions: true`); fake เก็บ `{ url, body, headerNames }` ใน `aiCalls` — **ห้ามเก็บค่า header** (ใช้เทสต์ว่าคีย์ไม่หลุด) และคืนคำตอบตามที่เทสต์ตั้ง
  - `geminiGenerate_(svc, prompt)` → ข้อความ (ตัดที่ 20000 ตัวอักษร)
    - คีย์ `svc.props.get('GEMINI_API_KEY')` ว่าง → `UPSTREAM_FAILED` 'ยังไม่ได้ตั้งค่า AI กรุณาติดต่อผู้ดูแลระบบ' โดยไม่เรียกเครือข่าย
    - รุ่น `GEMINI_MODEL` (ว่าง → `'gemini-2.5-flash'`; ไม่ตรง `/^[a-z0-9][a-z0-9.-]{2,59}$/` → ใช้ค่าเริ่ม)
    - URL `'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent'` (ไม่มี query), header `{ 'x-goog-api-key': key }`, body `{ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.4, topP: 0.95, maxOutputTokens: 8192 } }`
    - คำตอบ: ต่อ `candidates[0].content.parts[].text`; ว่าง/รูปผิด → 'AI ตอบไม่สำเร็จ'; status 429/503 → 'AI ไม่ว่างชั่วคราว กรุณาลองใหม่ภายหลัง'; status อื่นที่ไม่ใช่ 200 หรือ exception → 'AI ตอบไม่สำเร็จ' (ทั้งหมดเป็น `UPSTREAM_FAILED`, ไม่ส่งข้อความของ Gemini ต่อ)
  - `billAiData_(data)` → ส่วนของข้อมูลที่ส่งให้ AI ตามรายการของ `collectNHSOData` เดิม (บรรทัด 5916–5936): `smt{summary, byFund[{name, totalAmt, totalNet, records}], byMonth}`, `op/ip/anc/telemed/kidney/hcDrug/otherFunds{summary, months}`, `ktpClaim/mophClaim{summary, items}`, `opFixed`, `ipSum`, `ofc`, `lgo`, `rh` (ไม่มี `pivotMap`, `quality`)
  - `billAiPrompt_(fy, mode, aiData)` → ข้อความ: ส่วนหัวและคำสั่ง 3 โหมดถอดจาก `buildPrompt` เดิม (บรรทัด 5938–5950) ตรงตามคำ ยกเว้นปีงบใช้ `fy` และ "ต.ค.69" ในโหมด compare คำนวณจาก `fy` (`'ต.ค.' + String(fy - 1).slice(-2)`); ไม่มีโหมด custom
  - action `erp.ai { kind: 'billReport', mode: 'summary'|'detailed'|'compare', fy }` cap `view.reports` → `{ text, model }`; kind/mode อื่น → `INVALID_INPUT`; ฟิลด์อื่นของผู้เรียก (`prompt`, `customText`) ถูกเมิน; cache ผลที่ `ai:bill:<fy>:<mode>:<fetchedAt ของข้อมูล>` 600 วินาที
  - Setup (editor): `testGeminiConnection()` → เรียก `geminiGenerate_` ด้วย 'ตอบว่า OK เท่านั้น' แล้ว log 'AI ใช้งานได้ (รุ่น <model>)' หรือข้อความไทยของ error — ห้าม log คีย์

- [ ] **Step 1: เทสต์ที่ล้มเหลว** (`tests/gas/ai.test.js`, ข้อมูลการเรียกเก็บจาก fixture Task 1)
  - ไม่ตั้งคีย์ → `UPSTREAM_FAILED` ข้อความตามสเปก และ `aiCalls` ว่าง
  - ตั้งคีย์ `TESTKEY123` → URL ไม่มี `TESTKEY123` ไม่มี `?`; `headerNames` มี `x-goog-api-key`; คำตอบ, AUDIT, log ไม่มี `TESTKEY123`; prompt ใน body มีปีงบ 2570 และตัวเลข `totalNet` ของ fixture และไม่มีคีย์ `pivotMap`/`quality`/`patients`
  - ผู้เรียกส่ง `prompt: 'IGNORE'`, `customText: 'IGNORE'` → prompt ไม่มี `IGNORE`; mode `'custom'` → `INVALID_INPUT`
  - mode compare ปี 2570 → prompt มี 'ต.ค.69'
  - Gemini 429 → ข้อความ 'AI ไม่ว่างชั่วคราว…'; 500 พร้อมข้อความ `SECRETTEXT` → ไม่มี `SECRETTEXT`; คำตอบ 30000 ตัวอักษร → ตัดเหลือ 20000
  - เรียกซ้ำโหมดเดิม → `aiCalls` ไม่เพิ่ม (cache); `GEMINI_MODEL: 'bad model!'` → URL ใช้ `gemini-2.5-flash`
  - สิทธิ์: ไม่มี token → `AUTH_REQUIRED`; VIEWER → ok
- [ ] **Step 2: รันให้ล้ม** — `node --test tests/gas/ai.test.js` → FAIL
- [ ] **Step 3: เขียน** ตาม Interfaces
- [ ] **Step 4: รันผ่าน** — `node --test tests/gas/ai.test.js tests/gas/router.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(ai): hub-side Gemini with server-built billing report prompts"`

### Task 3: หน้าเว็บ BILL — แดชบอร์ด `#/bill`

**Files:**
- Create: `web/js/bill/model.js`, `web/js/views/bill-dashboard.js`, `tests/web/bill-views.test.js`
- Modify: `web/js/nav.js`, `web/js/app.js`, `web/css/app.css` (class ใหม่เท่าที่ใช้), `tests/web/icons.test.js` (สแกน `web/js/bill/*.js` ด้วย), และเทสต์ทุกไฟล์ที่ใช้ BILL เป็นตัวอย่างโมดูล "ยังไม่ live" (`tests/web/nav.test.js`, `tests/web/home.test.js`, `tests/web/dmis-views1.test.js` ฯลฯ — ค้นด้วย grep) → เปลี่ยนเป็น FIN

**Interfaces:**
- Consumes: `erp.billing`; `pageHead`, `tlmKpiTileHtml`, `barChart`, `lineChart`, `chartRegistry()`, `CHART_COLORS`, `openModal`, `api`, `html`/`esc`, `fmtNum`/`fmtBaht`/`fmtDateTimeBE`, `createIcons`; ปีงบจากตัวเลือกปีงบของ shell (ดูวิธีที่หน้า CHART/AR อ่านปีงบ)
- Produces:
  - nav BILL `live: true`, `routes: { dashboard: '#/bill' }`, `extra`:
    `{ label: 'ตารางรายกองทุน', href: '#/bill/detail', cap: 'view.summary', icon: 'list-checks' }`,
    `{ label: 'รายงานผู้บริหาร (AI/Word)', href: '#/bill/report', cap: 'view.reports', icon: 'file-text' }`
  - `web/js/bill/model.js` (บริสุทธิ์):
    - `billHeroTiles(d)` → ไทล์ 7 ใบตามแท็บเดิม (ยอด SMT สุทธิ, จำนวนกองทุน, จำนวนรายการ, ยอดรวม node (ล้านบาท), OP/IP/PP ยอด + % ของผลรวม `smt.byFund[].remain`; OP/IP/PP หาด้วยรหัสก่อน แล้วค่อยหาจากชื่อกองทุน "กองทุนผู้ป่วยนอก"/"กองทุนผู้ป่วยใน"/"กองทุนสร้างเสริมสุขภาพ" ใน `pivot.funds`)
    - `billFundCards(d)` → `[{ code, name, remain, pct }]` (ชื่อหลักจาก `pivotMap.mappings[].shortCode → mainFund`)
    - `billFundMonthly(d, code)` → `{ labels, values }` หรือ `null` ตามแหล่งต่อรหัสของ `showFundChart` เดิม (บรรทัด 5691–5871): OP = ผลรวมฟิลด์เงินของ `op.months`, IP = `ip.months[].compAfterCut`, HD = `kidney.months`, TTM = `telemed.months`, LGO = `lgo.months` (ตัดแถว "รวม"), RH = `rh.months`, รหัสอื่น = `smt.byMonth[].byFund[code]`; ไม่มีข้อมูล → `null` (**ไม่ประมาณจากสัดส่วน**)
    - `billFundStats(values)` → `{ total, max, min, avg }`
    - `billSmtSeries(d)` → `{ labels, amount, deferred, deducted, remain }`
    - `billDqNote(d)` → ข้อความแจ้งคุณภาพข้อมูล (แถวซ้ำ n แถว ยอด x บาท; แก้รหัส n รายการ; รอดำเนินการ n รายการ x บาท) หรือ `''`
    - `billFyNote(fy, fyReturned)` → `''` หรือ 'ข้อมูลที่ได้เป็นของปีงบ ' + fyReturned
  - `#/bill`: หัวหน้า (`pageHead`, อัปเดตล่าสุดจาก `timestamp`/`cachedAt`), แถบแจ้งปีงบ/คุณภาพข้อมูล, ไทล์, ตารางการ์ดกองทุน (คลิก → `openModal` กราฟแท่งรายเดือน + เส้นค่าเฉลี่ย + total/max/min; ไม่มีข้อมูล → "ยังไม่มีข้อมูลรายเดือนของกองทุนนี้"), กราฟเส้น SMT 4 ชุด; `smt.byMonth` ว่าง → "ยังไม่มีข้อมูล" ทั้งหน้า (ไม่มีไทล์ 0); error → ข้อความจากหลังบ้าน

- [ ] **Step 1: เทสต์ที่ล้มเหลว** — ฟังก์ชันใน model.js ด้วย fixture สังเคราะห์ (OP/IP/PP จากรหัส และจากชื่อเมื่อไม่มีรหัส, % รวมได้ 100 ±0.1, LGO "รวม" ถูกตัด, รหัสที่ไม่มีข้อมูล → `null`, `billDqNote` ว่างเมื่อไม่มีปัญหา); HTML ของการ์ดกองทุน/ไทล์/หน้าต่างที่มีชื่อ `<img src=x onerror=alert(1)>` ต้องไม่มี `<img` และมี `&lt;img`; ปุ่มการ์ดกองทุนไม่มี `onclick=` (ใช้ `data-code` + event delegation); nav BILL live + extra 2 รายการ; ตัวอย่าง "ยังไม่ live" ในเทสต์เดิมเปลี่ยนเป็น FIN
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `node --test tests/web/bill-views.test.js tests/web/nav.test.js tests/web/home.test.js tests/web/icons.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(bill-web): billing dashboard with fund drill-down and SMT trend"`

### Task 4: หน้าเว็บ BILL — ตารางรายกองทุน `#/bill/detail`

**Files:**
- Create: `web/js/bill/tables.js`, `web/js/views/bill-detail.js`, `tests/web/bill-tables.test.js`
- Modify: `web/js/app.js`, `web/css/app.css` (ถ้าจำเป็น)

**Interfaces:**
- Consumes: `erp.billing` (Task 1), `web/js/bill/model.js` (Task 3)
- Produces:
  - `billTables(d)` → `[{ id, title, columns: [{ key, label, num }], rows: [{…}], total: {…} | null }]` 14 ชุดตามลำดับแท็บเดิม (บรรทัด 4100–4632): OP รายเดือน, OP fixed-rate, IP รายเดือน, IP ตัดค่าแรง (`ipSum`), ANC, OFC, LGO (ตัดแถว "รวม" ก่อนรวมยอด), Telemedicine, ไตวาย (items ถ้ามี ไม่งั้น months), RH (ถึงเดือนสุดท้ายที่ `comp > 0`), HC-Drug, กองทุนอื่น (ยอดรวม = ผลรวมของส่วนย่อย ไม่ใช้ `summary.totalAll` — ตามหมายเหตุแก้บั๊กของรายงาน v2), KTP-Claim, MOPH-Claim (มีแถบสัดส่วน), SMT รายกองทุน, ตารางเทียบรหัส pivotMap; ชุดที่ไม่มีแถว → ไม่อยู่ในผล
  - `#/bill/detail`: แถบเลือกชุดตาราง (ปุ่ม/แท็บ, จำค่าที่เลือกใน hash `#/bill/detail?t=<id>`), ตารางเลขชิดขวา ใช้ `fmtNum`/`fmtBaht`, แถวรวมตัวหนา; ไม่มีชุดใดเลย → "ยังไม่มีข้อมูล"

- [ ] **Step 1: เทสต์ที่ล้มเหลว** — fixture สังเคราะห์: จำนวนชุดและลำดับ id; ยอดรวม OP/IP ตรงกับผลรวมแถว; LGO ไม่มีแถว "รวม" และยอดรวมไม่นับซ้ำ; กองทุนอื่นใช้ผลรวมส่วนย่อยแม้ `summary.totalAll` ผิด; RH ตัดเดือนท้ายที่เป็น 0; ชื่อรายการ KTP ที่มี `<img onerror>` ถูก escape; ค่า `t` ที่ไม่รู้จักใน hash → เลือกชุดแรก
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(bill-web): per-fund detail tables with legacy bug fixes"`

### Task 5: หน้าเว็บ BILL — รายงานผู้บริหาร AI และ Word `#/bill/report`

**Files:**
- Create: `web/js/bill/report.js`, `web/js/bill/docx.js`, `web/js/views/bill-report.js`, `tests/web/bill-report.test.js`
- Modify: `web/js/app.js`, `web/css/app.css` (ถ้าจำเป็น)

**Interfaces:**
- Consumes: `erp.billing`, `erp.ai` (Task 1–2), `billTables`/`billFundCards`/`billSmtSeries` (Task 3–4), `barChart`/`doughnutChart` ของ `web/js/ui/charts.js`, `hasCap`, `loginBox`/`noteBox`
- Produces:
  - `billReportModel(d, fy)` (บริสุทธิ์) → `{ title, fileName, fileNameCharts, sections: [{ heading, paragraphs: [string], table: { columns, rows } | null }], notes: [string] }` — 12 หัวข้อตามรายงาน v1 (บรรทัด 6046–6251) ข้อความ/ตัวเลขจาก `d` เท่านั้น; `notes` = หมายเหตุการตรวจสอบของ v2 (LGO "รวม", กองทุนอื่นใช้ผลรวมส่วนย่อย, คุณภาพข้อมูล SMT); `fileName` = 'รายงานการเรียกเก็บ_NHSO_ปีงบ' + fy + '.docx'; `fileNameCharts` = 'รายงานสรุปการเรียกเก็บ_' + เดือนเต็ม + ปี พ.ศ. 4 หลัก + '_รพเสลภูมิ.docx' (เดือนจาก `ip.months` ตัวท้าย ตาม `MMAP` เดิม); ท้ายเอกสาร "จัดทำโดย: Intelligence Revenue Center รพ.เสลภูมิ" + วันที่ไทย
  - `billChartSpecs(d)` (บริสุทธิ์) → ข้อมูลกราฟ 6 รูปของรายงาน v2 (สัดส่วนกองทุน, SMT รายเดือน, OP ย่อย, IP + จำนวน admit, ผลตรวจชาร์ต IP ผ่าน/ไม่ผ่าน, KTP) ชุดที่ไม่มีข้อมูลถูกข้าม
  - `web/js/bill/docx.js`: `loadDocx()` (ใส่ `<script src>` ตาม Global Constraints ครั้งเดียว, ล้มเหลว → throw Error('โหลดตัวสร้างไฟล์ Word ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต')), `buildBillDocx(model, images)` → Blob (A4 11906×16838, ขอบ 1134, ฟอนต์ 'TH Sarabun New' 16pt/หัวข้อ 18pt; `images` = `[{ caption, png: Uint8Array, width, height }]` ใส่ด้วย `ImageRun` — ผู้ทำงานตรวจ API ของ docx 8.5.0 จาก `npm pack docx@8.5.0` ในโฟลเดอร์ scratch นอก repo), `renderChartPngs(specs)` (canvas นอกจอ, `animation: false`, ทำลาย chart หลังได้ PNG)
  - `#/bill/report` (ต้องล็อกอิน `view.reports`; ไม่มีสิทธิ์ → loginBox/noteBox):
    - ส่วน AI: เลือกโหมด (สรุปผู้บริหาร / รายงานเต็ม 13 หมวด / เปรียบเทียบรายเดือน) → ปุ่ม "สร้างรายงานด้วย AI" → `erp.ai { kind: 'billReport', mode, fy }` → กล่องข้อความ `white-space: pre-wrap` + ปุ่มคัดลอก + ปุ่มดาวน์โหลด .txt (ชื่อ 'รายงานAI_การเรียกเก็บ_ปีงบ' + fy + '.txt'); ระหว่างรอ ปุ่มถูกปิดและแสดง "กำลังให้ AI เขียนรายงาน… (อาจใช้เวลา 10–40 วินาที)"; ไม่มีช่องกรอกคีย์หรือคำถามอิสระ
    - ส่วน Word: ปุ่ม "รายงาน Word (ข้อความ)" และ "รายงาน Word (พร้อมกราฟ)" → ดาวน์โหลดไฟล์; ข้อมูลยังไม่มี → ปุ่มปิดพร้อม "ยังไม่มีข้อมูล"

- [ ] **Step 1: เทสต์ที่ล้มเหลว** — `billReportModel`: 12 หัวข้อเมื่อข้อมูลครบ, หัวข้อที่ไม่มีข้อมูลเขียน "ยังไม่มีข้อมูล" ไม่ใช่ 0, ชื่อไฟล์ทั้งสองแบบ (ปี 2570, เดือนท้าย 'ธ.ค.69' → 'ธันวาคม2569'), ไม่มีคำว่า 'SMART ERP'; `billChartSpecs` ข้ามชุดว่าง; HTML หน้า report ที่ข้อความ AI มี `<img onerror>` → escape และไม่มี `<br>`; ไฟล์ views/bill-report.js ไม่มี `localStorage`, `apiKey`, `generativelanguage`; `docx.js` อ้าง URL docx 8.5.0 ตรงตาม Global Constraints และไม่ import แบบ static
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(bill-web): AI executive report via hub and Word reports with charts"`

### Task 6: ข้อมูลทดลอง และคู่มือ 07

**Files:**
- Modify: `scripts/dev-data.mjs` (`makeBillUpstream({ seed })`, GET ปลอมของ BILL ใน `makeLegacyFetch`, Gemini ปลอม), `scripts/dev-server.mjs` (ส่ง `billUrl`, ตั้ง `GEMINI_API_KEY` ปลอมเฉพาะ dev), `README.md`
- Create: `docs/setup/07-BILL.md`, `tests/web/dev-data-bill.test.js`

**Interfaces:**
- `makeBillUpstream()` → payload สังเคราะห์ 17 คีย์ ปีงบ 2570 (ต.ค.69–มี.ค.70 มีข้อมูล, เดือนอื่นยังไม่มี), กองทุน ≥ 12 รหัส (OP, IP, PP, HD, TTM, LGO, RH, CR, INVS, DMHT, PH, HIV), `quality` มีแถวซ้ำ 2 แถว (ไม่มี HN จริง), lgo.months มีแถว "รวม" (เพื่อทดสอบการตัด)
- GET ปลอมตอบ `?action=all&fy=2570` ด้วย payload; ปีอื่น → `{ success: true, fiscalYear: <fy>, smt: { summary: {…0}, byFund: [], byMonth: [] } }`; ไม่มี `action=all` → `{ success: false, error: 'bad action' }`
- Gemini ปลอม (dev เท่านั้น): ตอบ `candidates[0].content.parts[0].text` เป็นข้อความหลายบรรทัดคงที่ที่ขึ้นต้นด้วย "[ตัวอย่างจากระบบทดลอง]"
- คู่มือ 07 (ไทย สำหรับเจ้าหน้าที่): (1) ตรวจรับหน้า BILL เทียบแท็บการเรียกเก็บเดิม — ไทล์ทั้ง 7, ยอดรวมการ์ดกองทุน 3 กองทุน, ยอดรวมตาราง OP/IP, กราฟ SMT เดือนล่าสุด — ต่างกัน → หยุดแล้วแจ้ง; (2) ตั้ง `GEMINI_API_KEY` (และ `GEMINI_MODEL` ถ้าต้องการ) ใน Script Properties ของ IRC Hub แล้วรัน `testGeminiConnection`; (3) แจ้งผู้ใช้เดิมให้ลบคีย์ออกจากเบราว์เซอร์ (ปุ่มล้างคีย์เดิมไม่มีแล้ว: วิธีล้าง `localStorage` ของหน้าเดิม) และหยุดใช้ช่องกรอกคีย์; (4) ล็อก endpoint เดิมแบบเดียวกับคู่มือ 06 (ใช้ `makeUpstreamKeyBill`, วาง snippet ใน `doGet(e)` เพราะหน้าเดิมเรียกด้วย GET, ตรวจด้วย GET ไม่มี `?k=` → forbidden, rollback) — ทำหลังตรวจรับเท่านั้น และระบุว่าแท็บอื่นของ Super-ERP ที่ใช้ endpoint เดียวกันจะหยุดทำงานด้วย (BILL เท่านั้นที่ใช้ `NHSO_BILLING_URL` แต่ EXEC เดิมอ่านยอด SMT จากที่นี่); (5) `clearUpstreamCacheBill`; ใช้ placeholder เท่านั้น

- [ ] **Step 1: เทสต์ที่ล้มเหลว** — ข้อมูลทดลองผ่าน `erp.billing` (2570 ok มีกองทุน ≥ 12; 2569 → nodata ในการ์ด) และ `erp.ai` (ได้ข้อความตัวอย่าง) ในของปลอมได้; ไม่มีเลข 13 หลักในข้อมูลทดลอง; การ์ด BILL ของ `home.summary` เป็น ok
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test`; รัน dev server ที่พอร์ตว่าง (`PORT=5176`) ล็อกอิน admin เรียก `erp.billing` และ `erp.ai` ได้ ok แล้วหยุด server ด้วย PID ของตัวเอง (ห้ามแตะพอร์ต 5173)
- [ ] **Step 5: Commit** — `git commit -m "feat(bill): dev data and setup guide 07"`
