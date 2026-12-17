# แผน 4: ย้ายโมดูล INST (Smart Instruments) เข้า IRC

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ย้าย Smart Instruments (อุปกรณ์/อวัยวะเทียม) ทั้ง 7 หน้าเข้าเว็บ IRC แบบ proxy ผ่าน IRC Hub ความสามารถครบเท่าระบบเดิม หน้าตาชุดเดียวกับ Smart TB look ข้อมูลดิบรายบุคคลไม่ออกจากหลังบ้าน และแก้จุดที่ระบบเดิมใส่ข้อความลง HTML โดยไม่ escape

**Architecture:** หลังบ้าน (Apps Script, global scope เดียว) เรียก endpoint เดิมของ Smart Instruments ด้วย POST `{action, ...}` ผ่าน `postUpstream_` (แผน 3) ตรวจสิทธิ์ ตัดเหลือเฉพาะฟิลด์ที่หน้าใหม่ใช้ สรุปแดชบอร์ดที่หลังบ้าน และ cache เฉพาะผลที่ตัดแล้ว หน้าเว็บเป็น ES modules ตามแบบ `chart-*.js`/`ar-dashboard.js` ไฟล์ Excel/PDF อ่านในเบราว์เซอร์ (SheetJS 0.20.3 เดิม, pdf.js ปักรุ่น) ตัวแยกข้อมูลเป็นฟังก์ชันบริสุทธิ์ใน `web/js/inst/`

**Tech Stack:** Google Apps Script (V8), Node 22 `node --test`, ES modules ไม่มี build, Chart.js 4.4.7, SheetJS 0.20.3, lucide 0.263.0, pdfjs-dist 4.10.38 (ESM, โหลดเฉพาะหน้าซิงก์ราคา)

**Spec:** `docs/specs/2026-12-15-irc-phase1-design.md` — หัวข้อ 4.3, 5 (ไลบรารี: pdf.js), 6 (สิทธิ์ `inst.price.edit`), 7.2 (การ์ด INST), 7.4, 7.5 (บันทึกการแก้ราคา), 7.6 (INST 7 หน้า, AI ของ Smart Instruments, cache), 9, 11, 12 ขั้น 5–6; หน้าตา: `docs/superpowers/specs/2026-12-16-irc-smarttb-look-design.md`

## Global Constraints

- ไม่มี build step; CDN ที่ปักรุ่นเท่านั้น (Chart.js 4.4.7, SheetJS 0.20.3, lucide 0.263.0, **pdfjs-dist 4.10.38** จาก `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs` + `pdf.worker.min.mjs` เรียกด้วย `isEvalSupported: false` — ห้ามใช้ pdf.js 2.16.105 ของระบบเดิมเพราะรุ่น < 4.2.67 มีช่องโหว่ CVE-2024-4367; ห้ามใช้ SheetJS 0.18.5 ของระบบเดิม); UI ภาษาไทย วันที่ พ.ศ.; path relative ใน `web/`; เบราว์เซอร์เรียกได้เฉพาะ IRC Hub + CDN (spec 9)
- ห้ามแสดง 0 หรือเลขสมมติระหว่างโหลด; ไม่มีข้อมูล → "ยังไม่มีข้อมูล"; ทุกการตรวจสิทธิ์อยู่หลังบ้าน (`actionTable_` + `requireCap_`)
- รูปแบบคำตอบ/รหัส error 7 ตัวตามแผน 1; `gas/src`: top level มีแค่ `function` และ `const` แบบ literal, helper ลงท้าย `_`, ชื่อห้ามซ้ำข้ามไฟล์; แตะ Google เฉพาะใน Services/Store/Main/Setup
- **ข้อมูลรายบุคคลของ INST:** ห้ามมีชื่อหรือเลขบัตรในทุกคำตอบ; แถวดิบการใช้อุปกรณ์ (`ipUsage`/`opUsage` ของ `getDashboardData`) ห้ามออกจากหลังบ้าน และห้ามเก็บใน cache (cache เฉพาะผลสรุป); AN/HN จากไฟล์ Excel รายเดือนอยู่ในเบราว์เซอร์เท่านั้น — ส่งไปหลังบ้านและระบบเดิมเป็นเลขอ้างอิง `ref` แทน; HN ที่แสดงในหน้าเว็บเต็มเฉพาะผู้มี `view.hn` นอกนั้นปิดแบบ `maskHn_` (2 ตัวแรก + `*` + 2 ตัวท้าย); AN แสดงเต็ม
- ห้ามมีชื่อ เลขบัตร HN หรือ AN ใน AUDIT, log, ข้อความ error; เปิดหน้ารายบุคคล/วิเคราะห์รายบุคคล = บันทึก `view.individual`; แก้ราคา = บันทึก `inst.price.update` (รหัส ADP และสิทธิ ไม่ใช่ข้อมูลผู้ป่วย)
- ข้อความ error จากระบบเดิมห้ามส่งต่อถึงผู้ใช้: `{error:'forbidden'}` หรือหน้า HTML → `UPSTREAM_FAILED` 'ระบบต้นทางปฏิเสธการเข้าถึง'; `error` อื่น → `UPSTREAM_FAILED` พร้อมข้อความไทยคงที่ของ action นั้น
- **ห้ามเป็นตัวกลางส่งคำถามอิสระไป AI:** หลังบ้านสร้างข้อความถาม AI เองจากตัวเลข/รายการที่ตรวจรูปแบบแล้ว
- ทุกข้อความจากชีต ไฟล์ หรือ AI ต้องผ่าน `html`/`esc` (ระบบเดิมใช้ `innerHTML +=` ตรง ๆ ทุกหน้า); ข้อความ AI แสดงแบบ text (ขึ้นบรรทัดด้วย CSS `white-space: pre-wrap` ไม่ใช่ `<br>` ที่ประกอบเอง)
- cache: ผลสรุป/ตารางที่ตัดแล้ว 5 นาที (`CONFIG.UPSTREAM_TTL_SEC`) ผ่าน `cachePutJson_` คีย์ `up:INST:dash`, `up:INST:table`; ล้างได้ด้วย `clearUpstreamCache_(svc, 'INST:dash')` / `'INST:table'`; แก้ราคาสำเร็จ → ล้าง `up:INST:table`
- fixture/dev data สังเคราะห์ทั้งหมด (HN `99…`, AN `99…`, รหัส ADP สมมติ, ชื่อผู้ป่วยไม่มี); ห้าม commit `.xlsx/.xls/.csv/.pdf`, `data-private/`, โฟลเดอร์ระบบเดิม 5 โฟลเดอร์, `scripts/vendor/`
- ผู้ทำงานอ่านไฟล์ระบบเดิมได้เฉพาะ `C:/Projects/Intelligence Revenue Center/SMART-INSTRUMENTS-main/SMART-INSTRUMENTS-main/index.html` (อ่านอย่างเดียว เพื่อ port ตรรกะ; ผู้ควบคุมตรวจแล้ว: ไม่มีเลข 13 หลัก ไม่มีคีย์) ห้ามแก้หรือ commit; ห้ามแตะ `data-private/`
- ตัวเลขตรวจรับ (spec 11): แดชบอร์ด INST ต้องตรงกับหน้าเดิม — ผู้ใช้ตรวจหลัง deploy (คู่มือ 06)

## Review Focus

1. endpoint เดิมถูกล็อก (`{error:'forbidden'}`) หรือคืนหน้า HTML → 'ระบบต้นทางปฏิเสธการเข้าถึง' เฉพาะการ์ด/หน้า INST ขึ้น "โหลดไม่สำเร็จ" การ์ดอื่นปกติ; error อื่นของระบบเดิมไม่ถูกส่งต่อเป็นข้อความ (Task 1, 2)
2. แถวดิบการใช้อุปกรณ์และ AN/HN จากไฟล์ Excel ไม่ถึงเบราว์เซอร์/ระบบเดิม: `inst.dashboard` คืนเฉพาะยอดสรุป, `inst.analyzeBatch` ส่ง `ref` แทน AN/HN และคืน `ref` กลับ (Task 1, 2, 4)
3. VIEWER/EXECUTIVE/AUDITOR สั่งแก้ราคา → `FORBIDDEN`; ราคา ≤ 0, สิทธิที่ไม่รู้จัก, รหัสผิดรูป → `INVALID_INPUT`; แก้สำเร็จแล้วอ่านตารางอีกครั้งเห็นราคาใหม่ (cache ถูกล้าง) (Task 2)
4. ชื่ออุปกรณ์/ข้อความ AI ที่มี `<img onerror>` ถูก escape ทุกที่ (ตารางอ้างอิง, ผลค้นหา, ตะกร้า, รายงาน, ตรวจกลุ่ม, หน้าต่างรายละเอียด, ผล AI, ตารางซิงก์) (Task 3–5)
5. ไฟล์ Excel ที่ไม่มีหมวด 02 / เลือกไฟล์ผิด → ข้อความไทยชัดเจน ('ไม่พบข้อมูลหมวด 02') ไม่ใช่ตารางว่างหรือเลข 0; PDF/Excel ประกาศที่หาราคาไม่ได้ → 'ไม่พบราคาในไฟล์' (Task 4, 5)

---

### Task 1: proxy ของ Smart Instruments, แดชบอร์ด ตารางอ้างอิง การค้นหา และการ์ดหน้าแรก

**Files:**
- Create: `gas/src/Inst.js`, `tests/gas/inst.test.js`, `tests/fixtures/inst.js`
- Modify: `gas/src/Config.js` (`UPSTREAMS.INST`), `gas/src/Router.js`, `gas/src/Home.js`, `gas/src/Setup.js`, `tests/gas/router.test.js`, `tests/gas/home.test.js`

**Interfaces:**
- Consumes: `postUpstream_(svc, key, body)`, `cachePutJson_`/`cacheGetJson_`, `clearUpstreamCache_`, `apiError_`
- สัญญาของระบบเดิม (อ่านจาก `SMART-INSTRUMENTS-main/SMART-INSTRUMENTS-main/index.html` บรรทัด 254–256, 271, 278, 299–380): POST body `{action, ...params}` → JSON; ล้มเหลว = มีฟิลด์ `error`
  - `getDashboardData {}` → `{ monthly: [แถว], total: [แถว], ipUsage: [แถวดิบ], opUsage: [แถวดิบ] }`; หาคอลัมน์แบบ `includes` ตามบรรทัด 347–351 และ 367–368; แถวดิบ: ต่อทุกค่าในแถวเป็นข้อความเดียวแล้วหา `[... | 02 | ... ]` ตามบรรทัด 302–340
  - `searchSheet1Data {code, name}` → `{ data: [{ code, name, cat, unit, ofc, ucs, lgo, bkk, bmt, nhs, sss }] }`
  - `searchEquipmentData {keyword}` → `{ data: [{ code, name, unitcost, ofc, ucs, lgo, bkk, bmt, nhs, sss }] }`
- Produces:
  - `UPSTREAMS.INST = { url: 'https://script.google.com/macros/s/AKfycbxLy8-GzLbliBTDsQBLa1D0vDxyNbdiGSSAtPeOuOwQvZ9qyu70SuVcwy-dHbciwPU2jQ/exec' }` (spec 7.6)
  - `instPost_(svc, action, params, failMsg)` → body ของระบบเดิม; `error === 'forbidden'` → `UPSTREAM_FAILED` 'ระบบต้นทางปฏิเสธการเข้าถึง'; `error` อื่นหรือ body ไม่ใช่ object → `UPSTREAM_FAILED` `failMsg`
  - `instDashSummary_(body)` → `{ opCount, opComp, ipCount, ipComp, monthly: { labels, op, ip }, topOpComp: { labels, data }, topIpComp, topOpUsage, topIpUsage }` (เลขทุกตัวเป็น number; top = 10 อันดับ เรียงมากไปน้อย ชื่อเต็มไม่ตัด; ใช้ `monthly` ถ้ามีแถว ไม่งั้นใช้ `total` ตามบรรทัด 345) หรือ `null` เมื่อ `monthly` และ `total` ว่างทั้งคู่
  - `inst.dashboard {}` cap `view.summary` → `{ summary: <instDashSummary_> | null }`; cache ผลสรุปที่ `up:INST:dash` (ไม่ cache body ดิบ), `ctx.cachedAt` = เวลาที่ดึง
  - `instTableRows_(svc)` → แถวตาราง 11 ฟิลด์ (เลขเป็น number) cache ที่ `up:INST:table`
  - `inst.table { code = '', name = '' }` cap `view.summary` → `{ rows }` กรอง substring ไม่สนตัวพิมพ์ (code ≤ 30 ตัว, name ≤ 100 ตัว ไม่งั้น `INVALID_INPUT`)
  - `inst.search { keyword }` cap `view.summary` → `{ rows: [{ code, name, unitcost, ofc, ucs, lgo, bkk, bmt, nhs, sss }] }` (keyword 1–100 ตัว; ไม่ cache)
  - `instHomeCard_(svc, fy)` (ไม่ใช้ fy) → summary null → `{ state: 'nodata' }`; ok → `badge: null`, metrics `ชดเชย OP` (opComp, 'บาท'), `ชดเชย IP` (ipComp, 'บาท'); เพิ่ม `INST` ใน `homeProviders_`
  - Setup (เรียกจากปุ่ม Run): `makeUpstreamKeyInst()` = `newUpstreamKey_(svc, 'INST')` แล้ว log รหัสแบบเดียวกับ `makeUpstreamKey`; `clearUpstreamCacheInst()` ล้าง `INST:dash` และ `INST:table`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/gas/inst.test.js` (fixture สังเคราะห์ใน `tests/fixtures/inst.js`: monthly 3 เดือน, total 12 รายการ, ipUsage/opUsage แถวดิบที่มีชื่อผู้ป่วยสมมติ `นายทดสอบ อุปกรณ์` และ HN `990001` ปนอยู่)
  - `instDashSummary_` ตรงกับค่าที่คำนวณมือจาก fixture; top 10 เรียงถูก; แถวดิบที่ไม่มี `| 02 |` ไม่ถูกนับ; monthly/total ว่าง → null
  - `inst.dashboard` แบบไม่ล็อกอิน → ok; JSON ทั้งก้อนไม่มี `นายทดสอบ` และ `990001`; ค่าใน cache (`up:INST:dash`) ก็ไม่มี
  - `{error:'forbidden'}` → `UPSTREAM_FAILED` 'ระบบต้นทางปฏิเสธการเข้าถึง'; `{error:'อะไรก็ได้ SECRETTEXT'}` → ข้อความไม่มี `SECRETTEXT`; หน้า HTML → 'ระบบต้นทางปฏิเสธการเข้าถึง'
  - `inst.table` กรอง code/name ถูก, ครั้งที่ 2 ไม่เรียกระบบเดิม (cache); name ยาว 101 ตัว → `INVALID_INPUT`
  - `inst.search` ส่ง keyword ต่อ, ตัดฟิลด์เกินทิ้ง, keyword ว่าง → `INVALID_INPUT`
  - การ์ด: มีข้อมูล → ok metrics ตาม fixture badge null; summary null → nodata; ระบบเดิมล่ม → การ์ด INST error การ์ดอื่นปกติ
  - `router.test.js` เพิ่ม `inst.dashboard`, `inst.table`, `inst.search`; `home.test.js` providers มี `INST`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(inst): Smart Instruments proxy, dashboard summary, price table and home card"`

---

### Task 2: action รายบุคคล AI และการแก้ราคา

**Files:**
- Modify: `gas/src/Inst.js`, `gas/src/Router.js`, `tests/gas/inst.test.js`, `tests/gas/router.test.js`, `tests/fixtures/inst.js`

**Interfaces:**
- Consumes: `instPost_`, `instTableRows_`, `clearUpstreamCache_`, `audit_(svc, ctx, action, module, target, detail)`
- สัญญาของระบบเดิม (บรรทัด 270, 280–281, 283–288, 296):
  - `checkPatientRight {hn}` → `{ right: 'ucs'|'ofc'|… }`
  - `analyzeUploadedData {items:[{name, unit, rightStr, qty, unitPrice, adpCode}]}` → `{ data: [{ name, adpCode, rightUsed, qty, unit, unitPrice, coveredUnitPrice, totalPrice, totalCovered, excess }], summary: { totalCost, totalCovered, totalExcess } }`
  - `analyzeBatchData {patients:[{an, hn, date, rightStr, isPorRorBor, totalClaim, devices:[{name, adpCode, qty, unitPrice, totalPrice}]}]}` → `{ data: [{ an, hn, date, rightStr, mappedRight, totalClaim, status: 'ปกติ'|'ผิดปกติ', mismatchCount, isPorRorBor, devices: [{ name, adpCode, qty, unitPrice, totalPrice, coveredUnitPrice, isMismatch, excess }], totalCost, totalCovered, totalExcess }] }`
  - `analyzeAnomalyWithAI {devices:[{adpCode, name, qty}]}` / `generateAIResponse {prompt}` → `{ result: string }`
  - `updateSheet1Prices {updates:[{code, newPrice}], rights:[…]}` → ไม่มี `error` = สำเร็จ
- Produces:
  - `INST_RIGHTS_ = ['ucs', 'ofc', 'lgo', 'bkk', 'bmt', 'nhs', 'sss']`
  - `inst.right { hn }` cap `view.individual` → `{ right: <หนึ่งใน INST_RIGHTS_> | null }`; hn `/^[0-9A-Za-z-]{1,20}$/` ไม่งั้น `INVALID_INPUT`; audit `view.individual` module `inst` detail `{ page: 'calc', lookup: 'right' }` (ไม่มี HN); error ของระบบเดิม → failMsg 'ตรวจสิทธิไม่สำเร็จ'
  - `inst.analyzeItems { items }` cap `view.individual` → `{ rows, summary }` (ตัดเหลือฟิลด์ตามสัญญา); items 1–500 แถว, name ≤ 300, unit ≤ 50, adpCode ≤ 30, rightStr ∈ UCS/OFC/LGO/BKK/BMT/NHS/SSS, qty/unitPrice เป็นเลข ≥ 0; audit `view.individual` detail `{ page: 'verify', count }`
  - `inst.analyzeBatch { patients }` cap `view.individual` → `{ rows: [{ ref, mappedRight, status, mismatchCount, isPorRorBor, totalClaim, totalCost, totalCovered, totalExcess, devices }] }`; patients 1–300 ต่อครั้ง แต่ละรายมี `ref` (เลขจำนวนเต็ม ≥ 0) แทน AN/HN — **ถ้ามีฟิลด์ `an` หรือ `hn` → `INVALID_INPUT`**; ส่งต่อระบบเดิมเป็น `an: String(ref), hn: '-'` แล้วจับคู่ผลกลับด้วย `an`; devices ≤ 100 ต่อราย; audit `view.individual` detail `{ page: 'audit', count }`
  - `inst.aiItem { devices }` cap `view.individual` → `{ result }`; devices 1–100 `{adpCode ≤ 30, name ≤ 300, qty เลข}` ส่งต่อเฉพาะ 3 ฟิลด์นี้; result ตัดที่ 5000 ตัวอักษร
  - `inst.aiBatch { total, abnormal }` cap `view.individual` → `{ result }`; จำนวนเต็ม 0 ≤ abnormal ≤ total ≤ 100000; หลังบ้านสร้าง prompt เอง `'วิเคราะห์ ' + total + ' ราย ผิดปกติ ' + abnormal + ' ราย'` (ข้อความเดียวกับบรรทัด 288)
  - `inst.updatePrices { updates, rights }` cap `inst.price.edit` → `{ updated: n }`; updates 1–200 `{ code: /^[A-Za-z0-9-]{1,20}$/, newPrice: เลข > 0 และ ≤ 10000000 }`, rights ไม่ว่างและทุกตัว ∈ `INST_RIGHTS_`; สำเร็จ → `clearUpstreamCache_(svc, 'INST:table')` และ audit `inst.price.update` module `inst` detail `{ count, rights, codes }` (codes ≤ 50 ตัวแรก)

- [ ] **Step 1: เทสต์ที่ล้มเหลว**
  - สิทธิ์: `inst.right`/`analyzeItems`/`analyzeBatch`/`aiItem`/`aiBatch` ไม่มี token → `AUTH_REQUIRED`, VIEWER → `FORBIDDEN`, EXECUTIVE → ok; `inst.updatePrices` EXECUTIVE และ AUDITOR → `FORBIDDEN`, CLAIM_STAFF → ok
  - `inst.analyzeBatch`: คำขอที่ระบบเดิมได้รับ (`postCalls`) มี `hn: '-'` และ `an` เป็นเลข ref เท่านั้น; ผลมี `ref` ถูกคู่ ไม่มีฟิลด์ `an`/`hn`; patients ที่มี `hn` → `INVALID_INPUT`; 301 ราย → `INVALID_INPUT`
  - `inst.aiBatch` ส่ง prompt ตรงตามรูปแบบ; ฟิลด์ `prompt` ที่ผู้เรียกใส่มาถูกเมิน
  - `inst.updatePrices`: ราคา 0, สิทธิ `xyz`, รหัส `<b>` → `INVALID_INPUT`; สำเร็จ → `inst.table` ครั้งถัดไปเรียกระบบเดิมใหม่ (cache ถูกล้าง) และ AUDIT มี `inst.price.update`
  - AUDIT หลังทุก action ไม่มี HN ที่ส่งใน `inst.right`
  - `router.test.js` เพิ่ม 6 action
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(inst): patient-level analysis by reference, AI proxy with server-built prompts, price updates"`

---

### Task 3: หน้าเว็บ INST ชุดแรก — แดชบอร์ด ตารางอ้างอิง ประมาณราคาตามสิทธิ

**Files:**
- Create: `web/js/views/inst-dashboard.js`, `web/js/views/inst-table.js`, `web/js/views/inst-calc.js`, `web/js/inst/calc.js`, `tests/web/inst-views1.test.js`
- Modify: `web/js/nav.js`, `web/js/app.js`, `web/css/app.css` (class ใหม่เท่าที่ใช้), `tests/web/nav.test.js`

**Interfaces:**
- Consumes: `inst.dashboard`, `inst.table`, `inst.search`, `inst.right`; `pageHead`, `tlmKpiTileHtml`, `barChart({ horizontal })`, `chartRegistry()`, `CHART_COLORS`, `api`, `hasCap`, `html`/`esc`, `fmtNum`/`fmtBaht`, `fmtDateTimeBE`
- Produces:
  - nav: INST `live: true`, `routes: { dashboard: '#/inst' }`, `extra`:
    `{ label: 'ประมาณราคาตามสิทธิ', href: '#/inst/calc', cap: 'view.summary', icon: 'calculator' }`,
    `{ label: 'ตารางอ้างอิงราคา', href: '#/inst/table', cap: 'view.summary', icon: 'table' }`,
    `{ label: 'วิเคราะห์ Excel รายคน', href: '#/inst/verify', cap: 'view.individual', icon: 'file-search' }`,
    `{ label: 'ตรวจกลุ่มรายเดือน', href: '#/inst/audit', cap: 'view.individual', icon: 'shield-check' }`,
    `{ label: 'รายงานการใช้อุปกรณ์', href: '#/inst/report', cap: 'view.reports', icon: 'bar-chart-3' }`,
    `{ label: 'ซิงก์ราคาตามประกาศ', href: '#/inst/sync', cap: 'inst.price.edit', icon: 'refresh-cw' }`
    (หน้า verify/audit/report/sync มาใน Task 4–5; Task นี้ลง nav และ route ของ 3 หน้าแรก)
  - `instCartRows(cart, right)` → `{ rows: [{ code, name, qty, cost, covered, excess }], totals: { qty, cost, covered, excess } }` ตามบรรทัด 276 (`c = item[right] || 0`, `excess/หน่วย = max(unitcost − c, 0)`, ทุกค่าคูณ qty)
  - `instDashTiles(summary)` → 4 ไทล์ (รวมจำนวนครั้ง OP, ยอดชดเชย OP (บาท), รวมจำนวนครั้ง IP, ยอดชดเชย IP (บาท)); null → []
  - `instShortLabel(name)` → ตัดที่ 30 ตัว + '…' (ชื่อเต็มใน tooltip)
- หน้า (ทุกหน้า `pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title, desc })`):
  - `#/inst` แดชบอร์ด: ปุ่มรีเฟรช, ไทล์ 4 ใบ, กราฟแท่งแนวโน้มชดเชยรายเดือน OP/IP, กราฟแนวนอน 4 ชิ้น (top 10 ชดเชย OP, ปริมาณใช้ OP, ชดเชย IP, ปริมาณใช้ IP), เวลาข้อมูล; summary null → "ยังไม่มีข้อมูล"; ชุดข้อมูลกราฟว่าง → ข้อความ "ยังไม่มีข้อมูล" ในการ์ดกราฟนั้น (ไม่วาดแท่ง 0 แบบระบบเดิม); ทำลายกราฟเดิมทุกครั้งที่วาดใหม่ด้วย `chartRegistry()`
  - `#/inst/table`: ช่องรหัส ADP + ชื่อ + ปุ่มค้นหา (Enter ได้), ตาราง 11 คอลัมน์ (รหัส ชื่อ หมวด หน่วย OFC UCS LGO BKK BMT NHS SSS) โหลดทั้งหมดเมื่อเปิดหน้า, "แสดง n รายการ", ไม่พบ → "ไม่พบข้อมูลตามเงื่อนไขที่เลือก"
  - `#/inst/calc`: ช่อง HN + ปุ่มตรวจสอบสิทธิ (แสดงเฉพาะผู้มี `view.individual`; สำเร็จ → เลือกสิทธิให้อัตโนมัติ; ไม่ส่ง HN ไปที่อื่นและไม่ใส่ใน URL), เลือกสิทธิ 7 แบบ (ชื่อตามบรรทัด 108–110), ช่องค้นหาอุปกรณ์ → ตารางผล (รหัส ชื่อ ราคาต้นทุน ปุ่มเพิ่ม), ตะกร้า (จำนวนแก้ได้ ≥ 1, ลบ, ล้างข้อมูล) พร้อมแถวรวม; ตะกร้าอยู่ในหน่วยความจำของหน้าเท่านั้น
- เทสต์เดิมที่ใช้ INST เป็นตัวอย่างโมดูลที่ยังไม่ live (`tests/web/nav.test.js`, `tests/web/home.test.js`, `tests/web/dmis-views1.test.js` ถ้ามี) เปลี่ยนไปใช้ BILL หรือ EXEC โดยคงข้อตรวจเดิม
- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/inst-views1.test.js` — `instCartRows` (สิทธิ์ที่ราคาเกินต้นทุน → excess 0, ไม่มีราคาสิทธิ → covered 0, รวมถูก), `instDashTiles` (4 ไทล์, null → []), `instShortLabel`, ชื่ออุปกรณ์ `<img src=x onerror=alert(1)>` ใน HTML ของตารางอ้างอิง ผลค้นหา และตะกร้าถูก escape (ฟังก์ชันสร้าง HTML ของแต่ละตารางต้อง export ให้เทสต์เรียกได้); nav: INST live, มี extra 6 รายการพร้อม `icon`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน (`theme.test.js` ต้องผ่าน)
- [ ] **Step 5: Commit** — `git commit -m "feat(inst-web): dashboard, price table and rights-based price estimate"`

---

### Task 4: หน้าเว็บจากไฟล์ Excel — วิเคราะห์รายคน ตรวจกลุ่มรายเดือน รายงานการใช้

**Files:**
- Create: `web/js/inst/excel.js`, `web/js/views/inst-verify.js`, `web/js/views/inst-audit.js`, `web/js/views/inst-report.js`, `tests/web/inst-excel.test.js`
- Modify: `web/js/app.js`, `web/css/app.css` (ถ้าต้องใช้ class ใหม่)

**Interfaces:**
- Consumes: `inst.analyzeItems`, `inst.analyzeBatch`, `inst.aiItem`, `inst.aiBatch`; `globalThis.XLSX` (0.20.3 จาก `web/index.html`), `openModal`, `hasCap`, `html`/`esc`
- Produces (บริสุทธิ์ รับ `rows` = ผลของ `XLSX.utils.sheet_to_json(ws, { header: 1 })`):
  - `instRightFromFileName(name)` → 'UCS'|'OFC'|'LGO'|'BKK'|'BMT'|'NHS'|'SSS' (บรรทัด 280: หาคำในชื่อไฟล์ตัวพิมพ์ใหญ่ ไม่พบ → 'UCS')
  - `instParseVerify(rows, right)` → `[{ name, unit, rightStr, qty, unitPrice, adpCode }]` ตามบรรทัด 280 (เริ่มหลังแถวคอลัมน์ 0 ที่มี "[02] อวัยวะเทียม", หยุดที่ "หมวดค่ารักษา:", ชื่อคอลัมน์ 1, รหัสจาก `[...]` ตัวท้ายของชื่อ, หน่วยคอลัมน์ 2 ว่าง → '-', จำนวนคอลัมน์ 6, ราคาคอลัมน์ 7); ไม่พบรายการ → throw Error('ไม่พบข้อมูลหมวด 02')
  - `instParseAudit(rows)` → `[{ an, hn, date, rightStr, isPorRorBor, totalClaim, devices }]` ตามบรรทัด 283 (เริ่มแถว 1, คอลัมน์ 0 AN, 1 HN, 7 วันที่, 37 สิทธิ, 39 พ.ร.บ. → rightStr 'OFC' และ isPorRorBor true, 53 รายการอุปกรณ์ต้องมี "| 02 |", 54 ยอดรวม, แยก `[...]` ที่ส่วนที่ 2 = "02" และมี ≥ 6 ส่วน); ไม่มีรายใด → throw Error('ไม่พบข้อมูลหมวด 02')
  - `instBatchPayload(patients)` → `[{ ref, date, rightStr, isPorRorBor, totalClaim, devices }]` (ref = ลำดับใน patients; **ไม่มี an/hn**); `instChunk(list, 300)`
  - `instJoinBatch(patients, rows)` → แถวสำหรับตาราง `{ ...rows[i], an, hn, date, rightStr }` จับคู่ด้วย `ref`
  - `instAggregateUsage(rows)` → `[{ code, name, rawName, qty, unitPrice, total }]` เรียง total มากไปน้อย ตามบรรทัด 290 (คีย์รวม = rawName + '_' + unitPrice)
  - `instFilterUsage(list, code, name)` ตามบรรทัด 292
  - `maskHnWeb(hn)` → รูปแบบเดียวกับ `maskHn_` ของหลังบ้าน (≤ 4 ตัว → `*` ทั้งหมด; ไม่งั้น 2 ตัวแรก + `*` + 2 ตัวท้าย; ว่าง → '-')
- หน้า:
  - `#/inst/verify` (ต้องล็อกอิน `view.individual`): เลือกไฟล์ + ปุ่มวิเคราะห์ → ตารางรายชิ้น (แถวที่ราคาต่อหน่วยไม่ตรงอ้างอิงเน้นสีและแสดง "อ้างอิง: x" ตามบรรทัด 281) + สรุปยอดรวม 3 ช่อง; ไฟล์อ่านในเบราว์เซอร์ ส่งเฉพาะรายการอุปกรณ์
  - `#/inst/audit` (ต้องล็อกอิน `view.individual`): เลือกไฟล์ + ปุ่มเริ่มตรวจ → ส่งทีละชุด ≤ 300 ราย (แสดงความคืบหน้า "ตรวจแล้ว x จาก y ราย") → ตาราง (ลำดับ, AN เต็ม, HN ปิดด้วย `maskHnWeb` เว้นแต่ `hasCap('view.hn')`, วันที่, สิทธิ + สิทธิที่ใช้เทียบ, ยอดรวมเบิก, ป้าย ปกติ/ผิดปกติ (n), ปุ่มดู) → หน้าต่างรายละเอียด (`openModal`, หัวข้อมี AN และ HN ตามกฎเดียวกัน, "(สิทธิ พรบ.)" และ "(อ้างอิงราคา OFC)" ตามบรรทัด 285, ตารางอุปกรณ์ + แถวรวม, ปุ่มวิเคราะห์ด้วย AI → `inst.aiItem`); ปุ่มวิเคราะห์ภาพรวมด้วย AI → `inst.aiBatch { total, abnormal }`; ผล AI แสดงเป็นข้อความในกล่อง `white-space: pre-wrap`
  - `#/inst/report` (`view.reports`, ประมวลผลในเบราว์เซอร์ทั้งหมด ไม่เรียกหลังบ้าน): เลือกไฟล์ → ตาราง (ลำดับ รหัส ชื่อ จำนวนรวม ราคาหน่วย รวมสุทธิ) + ตัวกรองรหัส/ชื่อแบบพิมพ์แล้วกรองทันที + ปุ่มล้าง + แถว Grand Total + "n รายการ"
  - ทุกหน้า: ยังไม่เลือกไฟล์ → 'กรุณาเลือกไฟล์ก่อน'; XLSX โหลดไม่ได้ → ข้อความแบบเดียวกับ `dmis-import.js`
- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/inst-excel.test.js` ด้วย rows สังเคราะห์ (AN/HN `99…`, ไม่มีชื่อคน):
  - `instParseVerify` อ่านเฉพาะช่วงหมวด 02, รหัสจากวงเล็บท้าย, ไม่มีหมวด 02 → throw 'ไม่พบข้อมูลหมวด 02'; `instRightFromFileName('rep_OFC_01.xlsx')` → 'OFC'
  - `instParseAudit` แถว พ.ร.บ. → OFC + isPorRorBor; แถวไม่มี "| 02 |" ถูกข้าม; totalPrice ว่าง → qty × unitPrice
  - `instBatchPayload` ไม่มีคีย์ `an`/`hn` ในผล (ตรวจด้วย `JSON.stringify`); `instJoinBatch` คู่ด้วย ref แม้ผลสลับลำดับ; `instChunk` 650 → [300, 300, 50]
  - `instAggregateUsage` รวมชื่อเดียวกันราคาเดียวกัน แยกเมื่อราคาต่าง, เรียงถูก; `instFilterUsage`
  - `maskHnWeb('990001')` → `'99**01'`; HTML ของตารางตรวจกลุ่มและหน้าต่างรายละเอียดเมื่อชื่ออุปกรณ์เป็น `<img src=x onerror=alert(1)>` ถูก escape
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(inst-web): per-patient Excel check, monthly group audit by reference and usage report"`

---

### Task 5: หน้าซิงก์ราคาจากประกาศ PDF/Excel

**Files:**
- Create: `web/js/inst/sync.js`, `web/js/views/inst-sync.js`, `tests/web/inst-sync.test.js`
- Modify: `web/js/app.js`

**Interfaces:**
- Consumes: `inst.table` (ทั้งตาราง), `inst.updatePrices`; pdf.js ESM ปักรุ่นตาม Global Constraints โหลดด้วย `import()` ตอนกดตรวจไฟล์ PDF เท่านั้น
- Produces (บริสุทธิ์):
  - `instPdfPrices(text)` → `[{ code, price }]` ตามบรรทัด 295 (ยุบช่องว่าง, รหัส `\b([0-9]{4}[A-Z]?)\b` ยกเว้นปี 2566–2569 และเลขพัน 1000–9000, ราคา = เลขมีจุลภาคตัวสุดท้ายในช่วงจนถึงรหัสถัดไป หรือ "<หน่วย>ละ <เลข>", เอาเฉพาะ > 0, รหัสซ้ำเอาตัวแรก)
  - `instSheetPrices(rows)` → `[{ code, price }]` ตามบรรทัด 295 (หาแถวหัวใน 10 แถวแรกที่มี 'รหัส' และ 'อัตรา'|'ราคา')
  - `instSyncDiff(prices, table, rights)` → `[{ code, name, oldPrice, newPrice }]` เทียบกับคอลัมน์ของสิทธิแรกในกลุ่ม (`rights[0]`) รหัสไม่สนตัวพิมพ์ แสดงเฉพาะที่ต่างกัน ไม่ซ้ำรหัส
  - `INST_SYNC_GROUPS` = `[{ value: 'ucs', label: 'สปสช. (UCS)' }, { value: 'ofc,lgo,bkk,bmt', label: 'กรมบัญชีกลาง (OFC, LGO, BKK, BMT)' }, { value: 'sss', label: 'ประกันสังคม (SSS)' }, { value: 'nhs', label: 'รัฐวิสาหกิจ (NHS)' }]`
- โหลด pdf.js: `const pdfjs = await import(PDFJS_URL)`, ตั้ง `pdfjs.GlobalWorkerOptions.workerSrc` เป็น `pdf.worker.min.mjs` รุ่นเดียวกัน, `pdfjs.getDocument({ data, isEvalSupported: false })`; ต่อข้อความทุกหน้าแบบบรรทัด 295
- หน้า `#/inst/sync` (ต้องล็อกอิน `inst.price.edit`; ไม่มีสิทธิ์ → loginBox/noteBox แบบหน้าอื่น): เลือกไฟล์ (.pdf .xls .xlsx) + เลือกกลุ่มสิทธิ + ปุ่มตรวจสอบ → ข้อความสถานะ ("กำลังอ่านไฟล์…") → ตารางความแตกต่าง (รหัส ชื่อ ราคาเดิมขีดฆ่า ราคาใหม่ ปุ่มอัปเดต) → กดอัปเดตทีละแถว → `inst.updatePrices { updates: [{ code, newPrice }], rights }` → ปุ่มเปลี่ยนเป็น "สำเร็จ" (ล้มเหลว → toast ข้อความจากหลังบ้าน ปุ่มกดใหม่ได้); ไม่มีความต่าง → "ราคาในตารางตรงกับประกาศแล้ว"; หาราคาไม่ได้ → 'ไม่พบราคาในไฟล์'; pdf.js โหลดไม่ได้ → 'โหลดตัวอ่าน PDF ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต'
- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/inst-sync.test.js` — `instPdfPrices` กับข้อความสังเคราะห์ (ราคาแบบ "1,250.00", แบบ "ชิ้นละ 85", ปี 2568 ไม่ถูกนับเป็นรหัส, รหัสซ้ำ); `instSheetPrices` หัวตารางแถว 3; `instSyncDiff` ใช้สิทธิแรก รหัสตัวพิมพ์ต่าง ราคาเท่ากันไม่แสดง; HTML ตารางซิงก์ escape ชื่อ `<img onerror>`; ไฟล์ `inst-sync.js` อ้าง URL pdf.js `pdfjs-dist@4.10.38` และ `isEvalSupported: false` (ตรวจจากข้อความไฟล์)
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(inst-web): price sync from announcement PDF/Excel with per-item updates"`

---

### Task 6: ข้อมูลทดลอง และคู่มือ 06

**Files:**
- Modify: `scripts/dev-data.mjs` (`makeInstUpstream({ seed })` และ POST ของ INST ใน `makeLegacyFetch`), `scripts/dev-server.mjs` (ส่ง `instUrl`), `README.md`
- Create: `docs/setup/06-INST.md`, `tests/web/dev-data-inst.test.js`

**Interfaces:**
- `makeInstUpstream()` → ข้อมูลสังเคราะห์: ตารางราคา ≥ 120 รายการ (รหัส 4 หลัก ชื่ออุปกรณ์สมมติ ราคา 7 สิทธิ), `getDashboardData` (monthly 12 เดือน ปีงบ 2570, total, ipUsage/opUsage แถวดิบ ≥ 200 แถวที่มี `[... | 02 | ...]`), ผู้ป่วยสำหรับ `checkPatientRight` (HN `99…` → สิทธิ)
- fake POST ตอบทุก action ของระบบเดิม 9 ตัว ตามสัญญาใน Task 1–2: `analyzeUploadedData`/`analyzeBatchData` คำนวณราคาที่ครอบคลุมจากตารางจริง (ราคาไม่ตรง → `isMismatch`/`status: 'ผิดปกติ'`), AI ตอบข้อความคงที่ที่มีหลายบรรทัด, `updateSheet1Prices` แก้ตารางในหน่วยความจำ
- คู่มือ 06 (ไทย สำหรับเจ้าหน้าที่): ตรวจรับแดชบอร์ด INST เทียบหน้าเดิม (ตาราง 4 ไทล์ + ช่องให้กรอก) และลองตารางอ้างอิง/ประมาณราคา → ล็อกลิงก์ Smart Instruments เดิมหลังตรวจรับผ่าน: รัน `makeUpstreamKeyInst` ใน IRC Hub (ไม่ใช่ `makeUpstreamKey`) → ใส่ `HUB_KEY` ใน Script Properties ของ Smart Instruments → วางโค้ดตรวจรหัส (`e.parameter.k`) เป็นบรรทัดแรกใน **`doPost(e)`** (และ `doGet(e)` ถ้ามี) → deploy เวอร์ชันใหม่ → รัน `clearUpstreamCacheInst` → ตรวจว่าหน้า INST ใหม่ยังใช้ได้และลิงก์เดิมตอบ forbidden; หัวข้อเปลี่ยนรหัสใหม่; ตารางแก้ปัญหา
- [ ] **Step 1: เทสต์ที่ล้มเหลว** — ข้อมูลทดลองผ่าน `inst.dashboard`/`inst.table`/`inst.search`/`inst.right`/`inst.analyzeBatch`/`inst.updatePrices` ในของปลอมได้ ok; สรุปแดชบอร์ดตรงกับค่าที่คำนวณจากข้อมูลทดลองเอง; ไม่มีเลข 13 หลักในข้อมูลทดลอง
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน; รัน dev server ที่พอร์ตว่าง (`PORT=5175`) ล็อกอิน admin เรียก `inst.dashboard` และ `inst.table` ได้ ok แล้วหยุดเฉพาะโปรเซสที่ตัวเองเปิด
- [ ] **Step 5: Commit** — `git commit -m "feat(inst): dev data and setup guide 06"`

---

**ไม่อยู่ในแผนนี้:** Super-ERP และ Gemini ของ Super-ERP (แผน 5); การเปลี่ยนโค้ด Apps Script เดิมของ Smart Instruments นอกจากโค้ดตรวจรหัสที่ผู้ใช้วางเองตามคู่มือ 06
