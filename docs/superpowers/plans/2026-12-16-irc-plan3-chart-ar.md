# แผน 3: ย้ายโมดูล CHART (IP Dashboard) และ AR (ลูกหนี้ IPD) เข้า IRC

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ย้าย IP Dashboard (โมดูล CHART) และระบบลูกหนี้ IPD (โมดูล AR) เข้าเว็บ IRC แบบ proxy ผ่าน IRC Hub ให้ความสามารถครบเท่าระบบเดิม หน้าตาชุดเดียวกับ Smart TB look และข้อมูลรายบุคคลผ่านการปิดข้อมูลที่หลังบ้าน

**Architecture:** หลังบ้าน (Apps Script, global scope เดียว) เรียก endpoint เดิมด้วย `UrlFetchApp` (GET แบบ cache เดิม + POST ใหม่สำหรับ IP Dashboard ที่ต้องล็อกอินด้วยผู้ใช้บริการ) แล้วตรวจสิทธิ์ ปิดข้อมูล และส่งเฉพาะฟิลด์ที่หน้าใหม่ใช้ หน้าเว็บเป็น ES modules ตามแบบ `tlm-*.js` ใช้ `pageHead` และ `kpi-tile` ของ Smart TB look

**Tech Stack:** Google Apps Script (V8), Node 22 `node --test`, ES modules ไม่มี build, Chart.js 4.4.7 (CDN เดิม), lucide 0.263.0

**Spec:** `docs/specs/2026-12-15-irc-phase1-design.md` — หัวข้อ 4.3, 6, 7.2, 7.4, 7.6 (CHART, AR, cache), 9, 10, 11, 12 ขั้น 5; หน้าตา: `docs/superpowers/specs/2026-12-16-irc-smarttb-look-design.md`

## Global Constraints

- ไม่มี build step; CDN ที่ปักรุ่นเท่านั้น (Chart.js 4.4.7, SheetJS 0.20.3, lucide 0.263.0); UI ภาษาไทย วันที่ พ.ศ. ปีงบ ต.ค.–ก.ย.; path relative ใน `web/`; เบราว์เซอร์เรียกได้เฉพาะ IRC Hub + CDN (spec 9)
- ห้ามแสดง 0 หรือเลขสมมติระหว่างโหลด; ไม่มีข้อมูล → "ยังไม่มีข้อมูล"; ทุกการตรวจสิทธิ์อยู่หลังบ้าน (`actionTable_` + `requireCap_`)
- รูปแบบคำตอบ/รหัส error 7 ตัวตามแผน 1; `gas/src`: top level มีแค่ `function` และ `const` แบบ literal, helper ลงท้าย `_`, ชื่อห้ามซ้ำข้ามไฟล์; แตะ Google เฉพาะใน Services/Store/Main/Setup
- **ปิดข้อมูล (spec 7.4):** ชื่อและเลขบัตรปิดเสมอ (`maskName_`/`maskCid_`) เว้นแต่มีสิทธิ์เปิดที่ยังไม่หมดอายุ; HN เต็มเฉพาะผู้มี `view.hn` นอกนั้น `maskHn_`; **AN แสดงเต็มในโมดูล CHART**; ค้นหาได้เฉพาะ HN/AN ไม่ค้นจากชื่อหรือเลขบัตร; ขณะ HN ถูกปิด การค้น HN ต้องตรงทั้งค่า (กันการต่อเลขทีละส่วนแบบ `tlmMatchRow_`)
- ห้ามมีชื่อ เลขบัตร HN หรือ AN ใน AUDIT, log, ข้อความ error; เปิดหน้ารายบุคคล = บันทึก `view.individual`
- **AR ไม่มีข้อมูลรายบุคคลในคำตอบ:** หลังบ้านส่งเฉพาะ 9 ฟิลด์ `fn, db, cp, pd, ou, md, st, ag, cl` ต่อแถว คอลัมน์อื่นของทะเบียนลูกหนี้ (ชื่อ, HN, AN ฯลฯ) ห้ามออกจากหลังบ้าน
- ความลับไม่อยู่ใน repo: ผู้ใช้บริการ IP Dashboard เก็บใน Script Properties `CHART_SVC_USER`, `CHART_SVC_PIN`; ห้ามมี PIN ใน log/error/AUDIT
- cache: คำตอบ endpoint เดิม 5 นาที (`CONFIG.UPSTREAM_TTL_SEC`), แบ่งคีย์ ≤ 100 KB (`cachePutJson_`), ปิดข้อมูลทุกครั้งที่ตอบ
- fixture/dev data สังเคราะห์ทั้งหมด (HN `99…`, CID ขึ้นต้น `9`, ชื่อสมมติ); ห้าม commit `.xlsx/.xls/.csv`, `data-private/`, โฟลเดอร์ระบบเดิม 5 โฟลเดอร์, `scripts/vendor/`
- ผู้ทำงานอ่านไฟล์ระบบเดิมได้เฉพาะ `IP-Dashboard-main/IP-Dashboard-main/index.html` และ `Medical-Receivable-Management-System-main/Medical-Receivable-Management-System-main/index.html` (อ่านอย่างเดียว เพื่อ port ตรรกะ/กราฟ) ห้ามแก้หรือ commit; ห้ามแตะ `data-private/`
- ตัวเลขตรวจรับ (spec 11): หน้าหลักของแต่ละโมดูลในปีงบ 2570 ต้องตรงกับระบบเดิม — ผู้ใช้ตรวจหลัง deploy (คู่มือ 05)

## Review Focus

1. token ผู้ใช้บริการของ IP Dashboard หมดอายุกลางทาง → ล็อกอินใหม่ 1 ครั้งแล้วลองซ้ำ ไม่วนไม่จบ; PIN ผิดหรือยังไม่ตั้ง → ข้อความไทยชัดเจน ไม่มี PIN ในข้อความ (Task 1)
2. endpoint เดิมคืน `{status:'error'}` / หน้า HTML / JSON เสีย → `UPSTREAM_FAILED` เฉพาะการ์ดนั้นขึ้น "โหลดไม่สำเร็จ" การ์ดอื่นปกติ (Task 1, 2, 3)
3. ทะเบียนลูกหนี้มีคอลัมน์ชื่อ/HN → คำตอบ `ar.data` มีแค่ 9 คีย์ต่อแถว (Task 3)
4. EXECUTIVE (ไม่มี `view.hn`) พิมพ์ HN บางส่วน → ไม่พบ; พิมพ์ HN เต็ม → พบ; AN บางส่วน → พบ (Task 2)
5. ปีงบที่ไม่มีข้อมูล/อายุหนี้ `#REF!` → "ยังไม่มีข้อมูล" ไม่ใช่ 0; `#REF!` แสดง "ต้องตรวจสอบสูตรอายุหนี้" และเรียงท้ายสุด (Task 2, 3, 5)

---

### Task 1: POST ไปยัง endpoint เดิม และ session ผู้ใช้บริการของ IP Dashboard

**Files:**
- Modify: `gas/src/Services.js` (http.postText), `gas/src/Config.js` (UPSTREAMS.CHART, UPSTREAMS.AR), `gas/src/Upstream.js` (postUpstream_), `tests/helpers/fakes.js` (POST ในของปลอม)
- Create: `gas/src/ChartIp.js` (ส่วน session), `tests/gas/chart-session.test.js`

**Interfaces:**
- Produces:
  - `svc.http.postText(url, bodyObj): { status, text }` — `UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain;charset=utf-8', payload: JSON.stringify(bodyObj), muteHttpExceptions: true, followRedirects: true })`
  - fakes: `makeFakeSvc({ fetch })` — POST เรียก `fetch(url, { method: 'POST', body })` (body เป็น object ที่ parse แล้ว); `postCalls` เก็บ `{ url, body }` แต่ **ห้ามเก็บ pin** (แทนด้วย `'***'`); `fetchCalls` ของ GET คงเดิม
  - `UPSTREAMS.CHART.url` / `UPSTREAMS.AR.url` = URL ใน spec 7.6 (ID ของ IP Dashboard และ ลูกหนี้ IPD `DATA_URL`)
  - `postUpstream_(svc, key, body): object` — ไม่ cache; error handling เหมือน `fetchUpstream_` (status ≠ 200 / HTML / JSON เสีย → `UPSTREAM_FAILED`, HTML → 'ระบบต้นทางปฏิเสธการเข้าถึง'); ต่อ `?k=` ตาม `upstreamUrl_`
  - `chartToken_(svc): string` — cache คีย์ `chart:tok` 3000 วินาที; ไม่มี → `postUpstream_(svc, 'CHART', { action: 'login', username, pin })` จาก props `CHART_SVC_USER`/`CHART_SVC_PIN`; props ว่าง → `apiError_('UPSTREAM_FAILED', 'ยังไม่ได้ตั้งผู้ใช้บริการของ IP Dashboard')`; `status !== 'ok'` → `apiError_('UPSTREAM_FAILED', 'ผู้ใช้บริการของ IP Dashboard เข้าสู่ระบบไม่ได้')`
  - `chartPost_(svc, body): object` — ใส่ token แล้ว POST; ถ้าได้ `status: 'unauthorized'` ล้าง `chart:tok` ล็อกอินใหม่และลองซ้ำ **1 ครั้ง**; ครั้งที่สองยัง unauthorized หรือ `status !== 'ok'` → `UPSTREAM_FAILED`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/gas/chart-session.test.js`
  - `chartToken_ logs in once and caches` — fetch ปลอมนับการ login; เรียก 2 ครั้ง → login 1 ครั้ง
  - `chartPost_ re-logs in once on unauthorized` — patients ตอบ unauthorized ครั้งแรก ok ครั้งที่สอง → login 2 ครั้ง ผล ok; unauthorized ตลอด → `UPSTREAM_FAILED` และ login แค่ 2 ครั้ง
  - `missing service user → Thai error, no PIN anywhere` — props ว่าง → message 'ยังไม่ได้ตั้งผู้ใช้บริการของ IP Dashboard'; login ล้มเหลว → ข้อความไม่มีค่า PIN; `postCalls` ไม่มีค่า PIN
  - `postUpstream_ HTML → ระบบต้นทางปฏิเสธการเข้าถึง`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(hub): POST to legacy endpoints and IP Dashboard service session"`

---

### Task 2: action ของ CHART และการ์ดหน้าแรก

**Files:**
- Modify: `gas/src/ChartIp.js`, `gas/src/Router.js`, `gas/src/Home.js`, `tests/gas/router.test.js`
- Create: `tests/gas/chart.test.js`, `tests/fixtures/chart.js` (ข้อมูลสังเคราะห์รูปแบบ IP Dashboard)

**Interfaces:**
- Consumes: `fetchUpstream_` (GET สถิติสาธารณะ), `chartPost_` (Task 1), `maskName_`/`maskCid_`/`maskHn_`, `audit_`, `tlmParseFy_`
- รูปแบบข้อมูลเดิม (อ่านจาก `IP-Dashboard-main/IP-Dashboard-main/index.html` บรรทัด 280–305, 385–395, 539–577, 645–675):
  - GET → `{ fiscalYears: [2570, …], months: ['<ชื่อชีตเดือน>', …], monthFY: { '<เดือน>': 2570 }, overall: Stat, overallByFY: { '2570': Stat }, monthlyDetails: { '<เดือน>': Stat }, warnings? , status?: 'error', message? }`; `Stat = { patients|total, due, notDue, insSent, dueNotSent, onTime, late, lateDaysDist: { '<วัน>': n } }`
  - POST `{action:'patients', token}` → `{ status, rawData: [{ an, hn, name, cid, admitDate, dcDate, dueDate, status, isSent, isOverdue, lateDays, month, fy }] }`
- Produces:
  - `chart.summary { fy }` cap `view.summary` → `{ fy, months: string[] /* เดือนของปีงบนี้ตามลำดับเดิม */, overall: Stat|null, monthly: { [month]: Stat } }` (Stat ผ่าน `chartStat_` → ตัวเลขทุกตัวเป็น number, `patients` = `patients ?? total`); body `status === 'error'` → `UPSTREAM_FAILED`
  - `chart.patients { fy, month = 'all', status = 'all'|'overdue'|'sent'|'waiting', q = '', page = 1 }` cap `view.individual` → `{ rows, total, page, pageSize: 100 }`; แถว `{ an, hn, name, cid, admitDate, dcDate, dueDate, statusText, state: 'sent'|'overdue'|'waiting', lateDays }` ปิดข้อมูลตาม Global Constraints; `statusText` ตามตรรกะเดิมบรรทัด 604–608; ค้น q (≤ 40 ตัว) ใน AN แบบ substring, HN แบบ substring เมื่อมี `view.hn`/เปิดข้อมูล ไม่งั้นต้องตรงทั้งค่า; audit `view.individual` module `chart` detail `{ fy, month, status, page, hasQuery, unmasked }`
  - `chart.overdue { fy, month = 'all' }` cap `view.individual` → `{ rows }` เฉพาะ `isOverdue` เรียง `lateDays` มากไปน้อย ฟิลด์ `{ hn, an, name, cid, admitDate, dcDate, dueDate, lateDays }` ปิดข้อมูลแบบเดียวกัน; audit `view.individual` detail `{ fy, month, report: 'line' }`
  - `chartHomeCard_(svc, fy)` → nodata เมื่อไม่มี `overallByFY[fy]` หรือ patients = 0; ok → `badge: { label: 'ส่งทันเวลา', value: onTime/(onTime+late)*100, unit: '%' }` (ไม่มีส่ง → badge null), metrics `ค้างส่ง` (dueNotSent, 'ราย'), `ส่งช้า` (late, 'ราย'); เพิ่มใน `homeProviders_`
  - ค่าตัวเลขของปีงบ: `fy` ตาม `tlmParseFy_`; เดือนกรองด้วย `monthFY`
  - `chartPatientsRaw_(svc): { rows, fetchedAt }` — cache ข้อมูลดิบที่ตัดเหลือ 13 ฟิลด์ข้างบน คีย์ `up:CHART:patients` อายุ `CONFIG.UPSTREAM_TTL_SEC` ผ่าน `cachePutJson_` (best effort: put ล้มเหลวก็ยังตอบได้); ปิดข้อมูลทุกครั้งที่ตอบ; `ctx.cachedAt = fetchedAt`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/gas/chart.test.js`
  - สิทธิ์ (spec 11): `chart.patients`/`chart.overdue` ไม่มี token → `AUTH_REQUIRED`; VIEWER → `FORBIDDEN`; EXECUTIVE → ชื่อ/บัตร/HN ถูกปิด AN เต็ม; AUDITOR → HN เต็ม ชื่อ/บัตรปิด; AUDITOR หลัง `auth.unmask` → เต็มทั้งหมด
  - ค้นหา: EXECUTIVE HN บางส่วน → 0 แถว, HN เต็ม → 1, AN บางส่วน → พบ; ชื่อ → 0
  - `chart.summary` fy 2570 → months เฉพาะของ 2570, overall ตรง fixture; upstream `{status:'error'}` → `UPSTREAM_FAILED`
  - AUDIT หลัง patients/overdue ไม่มีชื่อ, CID, HN, AN ของ fixture
  - การ์ด: ปีงบที่มีข้อมูล → badge/metrics ตาม fixture; ปีงบไม่มี → `{ state: 'nodata' }`; upstream ล้ม → การ์ด CHART error การ์ดอื่นปกติ
  - `router.test.js`: เพิ่ม `chart.summary`, `chart.patients`, `chart.overdue` ในรายการ action
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(chart): IP Dashboard summary, masked patient list and overdue report"`

---

### Task 3: action ของ AR และการ์ดหน้าแรก

**Files:**
- Create: `gas/src/Ar.js`, `tests/gas/ar.test.js`, `tests/fixtures/ar.js`
- Modify: `gas/src/Router.js`, `gas/src/Home.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: `fetchUpstream_(svc, 'AR')`
- ตรรกะเดิมที่ต้อง port (จาก `Medical-Receivable-Management-System-main/.../index.html` บรรทัด 455–588): `extractPayload` (array หรือ key `rows|data|items|values|records|result`), `{ ok: false }` → error, 2D array → `findHeaderRow` (สแกน 15 แถวแรก ต้องเจอ ≥ 3 ใน 4 หัว 'ภาระหนี้ รอชำระ', 'ประมาณการชดเชย', 'ลูกหนี้คงเหลือ', 'เดือนตั้งหนี้' แบบ `canon`), `normalizeRow` (ชื่อคอลัมน์สำรองครบตามเดิม, เลขตัด `,` `฿` `บาท` ช่องว่าง วงเล็บ = ติดลบ, `#REF!` ในอายุหนี้ → 'ต้องตรวจสอบสูตรอายุหนี้', ตัดแถวที่ไม่มีความหมาย)
- Produces:
  - `ar.data {}` cap `view.summary` → `{ asOf: string|null, rows: [{ fn, db, cp, pd, ou, md, st, ag, cl }] }` — **ทุกแถวมีแค่ 9 คีย์นี้**; อ่านได้แต่ไม่มีแถว → `{ asOf, rows: [] }` (หน้าเว็บแสดง "ยังไม่มีข้อมูล"); upstream ล้ม → `UPSTREAM_FAILED`
  - `arNormalize_(body): { asOf, rows }`, `arCanon_(v)`, `arNum_(v)` (helper ทดสอบได้)
  - `arHomeCard_(svc)` (ไม่ขึ้นกับปีงบ เพราะทะเบียนลูกหนี้เป็นยอดสะสม) → rows ว่าง → nodata; ok → `badge: { label: 'เก็บได้', value: Σpd/Σcp*100, unit: '%' }` (Σcp = 0 → null), metrics `ลูกหนี้คงเหลือ` (Σou, 'บาท'), `จำนวนราย` (rows.length, 'ราย'); เพิ่มใน `homeProviders_` (signature `(svc, fy)` ไม่ใช้ fy)

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/gas/ar.test.js`
  - `arNormalize_ 2D array with summary row above header` — fixture แถว 1 สรุป แถว 2 หัว (มีคอลัมน์ 'ชื่อ-สกุล', 'HN' ด้วย) → rows ถูกต้อง และทุกแถวมี `Object.keys` = 9 คีย์พอดี; ค่า '1,234.50 บาท' → 1234.5; '(500)' → -500; `#REF!` → 'ต้องตรวจสอบสูตรอายุหนี้'; แถวว่าง/สูตรเปล่าถูกตัด
  - `arNormalize_ object rows with alternate header names` และ `{ data: [...] }`
  - `ar.data` ผ่าน handle_ แบบไม่ล็อกอิน → ok; JSON ทั้งก้อนไม่มีชื่อ/HN ของ fixture; `{ ok:false }` → `UPSTREAM_FAILED`; หาแถวหัวไม่เจอ → `rows: []`
  - การ์ด AR ตาม fixture; ไม่มีแถว → nodata
  - router.test: เพิ่ม `ar.data`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar): receivables data without personal columns and home card"`

---

### Task 4: หน้าเว็บ CHART (แดชบอร์ด รายชื่อ รายงาน LINE)

**Files:**
- Create: `web/js/views/chart-dashboard.js`, `web/js/views/chart-patients.js`, `web/js/views/chart-report.js`, `tests/web/chart-views.test.js`
- Modify: `web/js/nav.js` (CHART `live: true`, routes `{ dashboard: '#/chart', individual: '#/chart/patients' }`, extra `{ label: 'รายงานส่งกลุ่ม LINE', href: '#/chart/report', cap: 'view.individual', icon: 'message-square' }`), `web/js/app.js` (3 routes), `web/js/ui/charts.js` (เพิ่ม `doughnutChart(canvas, { labels, values, colors })` และ `barChart` รองรับ `horizontal`/`yMax`/`yUnit` ถ้ายังไม่มี), `web/css/app.css` (class ใหม่เท่าที่ใช้), `tests/web/nav.test.js`

**Interfaces:**
- Consumes: `chart.summary`, `chart.patients`, `chart.overdue`; `pageHead`, `kpi-tile` (ดู `tlmKpiTileHtml`), `CHART_COLORS`, `getFy`, `api`, `hasCap`, `loginBox`/`noteBox` แบบเดียวกับ DMIS
- Produces (ฟังก์ชันบริสุทธิ์ที่ทดสอบได้):
  - `chartKpiTiles(stat)` → 5 ไทล์: ผู้ป่วยจำหน่าย (patients), ถึงกำหนดส่ง (due), ยังไม่ถึงกำหนด (notDue), ส่งแล้ว (insSent), ค้างส่ง (dueNotSent, data-st `bad` เมื่อ > 0); stat null → ไม่มีไทล์ (หน้าแสดง "ยังไม่มีข้อมูล")
  - `chartMonthSeries(months, monthly, month)` → ข้อมูลกราฟแท่งซ้อน 3 ชุด (ส่งแล้ว / รอส่ง = max(patients − insSent − dueNotSent, 0) / ค้างส่ง) และกราฟ % ทันเวลา (onTime% ปัด 1 ตำแหน่ง, late% = 100 − onTime%) ตามบรรทัด 700–766 ของระบบเดิม
  - `chartHistSeries(lateDaysDist)` → label 'n วัน' เรียงตามตัวเลข
  - `lineReportText({ rows, fy, month, today })` → ข้อความรายงานตามรูปแบบเดิมบรรทัด 656–673 (ใช้ชื่อ/บัตรที่หลังบ้านปิดแล้ว, ปีงบเป็น `ปีงบ 2570 (ต.ค.69–ก.ย.70)`, ไม่มีรายการ → '✅ ยอดเยี่ยม! วันนี้ไม่มีชาร์ทค้างส่งครับ')
- หน้า:
  - `#/chart` แดชบอร์ด: ตัวกรองเดือน (ทุกเดือน + เดือนของปีงบ), ไทล์ 5 ใบ, กราฟ 4 ชิ้น (แท่งซ้อนรายเดือน, โดนัท ทันเวลา/ช้า, % รายเดือน, ฮิสโตแกรมวันเกินกำหนด)
  - `#/chart/patients` (ต้องล็อกอิน `view.individual`): ตัวกรองเดือน + สถานะ (ทั้งหมด/เกินกำหนด/ส่งแล้ว/รอส่ง), ค้นหา HN/AN, ตาราง 100 แถว/หน้า, pager, ป้ายสถานะ badge-ok/badge-error/badge-warn, วันเกินกำหนด
  - `#/chart/report` (ต้องล็อกอิน): textarea readonly + ปุ่มคัดลอก (clipboard + fallback), ตัวกรองเดือน
  - ทุกหน้าใช้ `pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title, desc })`
  - **งานค้างจากแผน 2 (แก้ใน nav.js ที่แตะอยู่แล้ว):** crumb ของหน้ากองทุน DMIS ใช้กลุ่ม `'Seamless For DMIS'` แต่กลุ่มเมนูคือ `'Seamless DMIS'` → เปลี่ยนเป็น `'Seamless DMIS'` และแก้ความคาดหวังใน `tests/web/nav.test.js`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/chart-views.test.js` — `chartKpiTiles` (5 ไทล์, null → []), `chartMonthSeries` (รอส่งไม่ติดลบ, % รวม 100.0), `chartHistSeries` เรียง '2 วัน' ก่อน '10 วัน', `lineReportText` (หัวรายงาน, ลำดับ, ข้อความกรณีว่าง, ไม่มี CID เต็มของ fixture); nav: CHART live มี 3 รายการพร้อม `icon`
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน (`theme.test.js` ต้องผ่าน)
- [ ] **Step 5: Commit** — `git commit -m "feat(chart-web): dashboard, masked patient list and LINE report"`

---

### Task 5: หน้าเว็บ AR

**Files:**
- Create: `web/js/views/ar-dashboard.js`, `tests/web/ar-views.test.js`
- Modify: `web/js/nav.js` (AR `live: true`, routes `{ dashboard: '#/ar' }`), `web/js/app.js`, `web/js/ui/charts.js` (`gaugeChart(canvas, pct)` ครึ่งวง ถ้ายังไม่มี), `web/css/app.css` (funnel, progress), `tests/web/nav.test.js`

**Interfaces:**
- Consumes: `ar.data`
- Produces (บริสุทธิ์):
  - `arFilterOptions(rows)` → `{ fn, ag, st, md, cl }` ค่าไม่ซ้ำ ไม่รวม 'ไม่ระบุ'; md เรียงตาม `parseMonthYear` (ดด/ปปปป), ag เรียงตาม `AGE_ORDER = ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี']` ค่าอื่นท้ายสุด, ที่เหลือเรียงตัวอักษร
  - `arApplyFilters(rows, f)`; `arTotals(rows)` → `{ db, cp, pd, ou, count, pComp, pPaid, pOut }` (% ปัด 1 ตำแหน่ง, ตัวหาร 0 → null)
  - `arAgg(rows, key, limit = 0)` → เรียง ou มากไปน้อยตามเดิม
  - `arFundTable(rows)` → แถวกองทุน + แถวรวม (อัตราเก็บ = pd/cp)
- หน้า `#/ar` (สาธารณะ `view.summary`): ตัวกรอง 5 ช่อง + ล้างตัวกรอง, "แสดง x จาก y รายการ", ไทล์ 4 ใบ (ภาระหนี้, ประมาณการชดเชย, รับชำระแล้ว, ลูกหนี้คงเหลือ พร้อม % บริบทตามเดิม), แถบ insight 2 ข้อ, funnel 4 แท่ง (ความกว้างขั้นต่ำ 5%), gauge อัตราจัดเก็บ, กราฟ 5 ชิ้น (กองทุน top 10 สี่ชุด, อัตราจัดเก็บแนวนอน, อายุหนี้, สถานะเคลม top 10, แนวโน้มรายเดือน), ตารางกองทุนพร้อมแถวรวม, เวลาข้อมูล `asOf`/`cachedAt`
  - **แก้บั๊กเดิม (spec 7.6):** ทุกค่าใน `renderTable` และ `populateFilters` ผ่าน `html`/`esc` (option value ด้วย)
  - ไม่มีแถวหลังกรอง → "ไม่พบข้อมูลตามตัวกรอง"; ไม่มีแถวเลย → "ยังไม่มีข้อมูล"

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/ar-views.test.js` — ตัวเลือกกรองเรียงถูก (อายุหนี้ตาม AGE_ORDER, ค่าอื่นท้าย; เดือน '2/2569' ก่อน '11/2569'), `arTotals` ตัวหาร 0 → null, `arFundTable` แถวรวม, ค่า `<img onerror>` ในชื่อกองทุนถูก escape ทั้งใน option และตาราง; nav: AR live
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(ar-web): receivables dashboard with filters, funnel, gauge and fund table"`

---

### Task 6: ข้อมูลทดลอง และคู่มือ

**Files:**
- Modify: `scripts/dev-data.mjs` (`makeChartUpstream({ seed })`, `makeArUpstream({ seed })`), `scripts/dev-server.mjs` (GET/POST ปลอมของ CHART และ AR, ตั้ง props `CHART_SVC_USER`/`CHART_SVC_PIN` ค่าทดลอง), `README.md`
- Create: `docs/setup/05-CHART-AR.md`, `tests/web/dev-data-chart-ar.test.js`

**Interfaces:**
- `makeChartUpstream()` → `{ summary: <GET body>, patients: <rawData> }` 2 ปีงบ (2569, 2570) × 12 เดือน ≥ 400 ราย HN `99…` CID ขึ้นต้น `9` ชื่อสมมติ มีทั้งส่งแล้ว/เกินกำหนด/รอส่ง และ summary ที่คำนวณจาก rawData จริง (ตัวเลขสอดคล้องกัน)
- `makeArUpstream()` → 2D array แบบทะเบียนลูกหนี้ (แถวสรุป + หัวตารางแถว 2 + คอลัมน์ชื่อ/HN สมมติ) ≥ 150 แถว ครบทุกช่วงอายุหนี้และ 1 แถว `#REF!`
- dev-server: POST login ตรวจ user/pin ทดลอง คืน token; patients ตรวจ token
- คู่มือ 05 (ไทย สำหรับผู้ใช้): เพิ่มผู้ใช้บริการในชีต Users ของ IP Dashboard → ใส่ `CHART_SVC_USER`/`CHART_SVC_PIN` ใน Script Properties → deploy เวอร์ชันใหม่ (อ้างคู่มือ 01) → ตรวจรับ: เทียบตัวเลขหน้าหลัก CHART และ AR ปีงบ 2570 กับหน้าเว็บเดิม (ตารางช่องให้กรอก) → เมื่อยอมรับแล้วค่อยเลิกใช้หน้าเดิม (spec 12 ขั้น 6, ไม่บังคับใส่รหัสลับเพราะ AR ไม่มีข้อมูลรายบุคคล แต่ IP Dashboard มี จึงแนะนำให้ใส่รหัสลับตามคู่มือ 03)

- [ ] **Step 1: เทสต์ที่ล้มเหลว** — dev data ผ่าน `chart.summary`/`chart.patients`/`ar.data` ในของปลอมได้ ok; summary ตรงกับ rawData; HN/CID สังเคราะห์ทั้งหมด
- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน; `npm run dev` แล้วล็อกอิน admin เรียก `chart.summary` fy 2570 และ `ar.data` ได้ ok
- [ ] **Step 5: Commit** — `git commit -m "feat(chart,ar): dev data and setup guide 05"`

---

**ไม่อยู่ในแผนนี้:** INST (แผน 4), Super-ERP และ Gemini (แผน 5), การใส่รหัสลับใน Apps Script เดิมของ IP Dashboard (ผู้ใช้ทำตามคู่มือ 03/05), `changePin` ของ IP Dashboard (spec 7.6 ไม่ย้าย)
