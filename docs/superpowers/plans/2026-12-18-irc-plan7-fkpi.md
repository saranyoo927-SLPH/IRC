# แผน 7 (FKPI): ย้ายโมดูลตัวชี้วัดการเงิน (TPS, Risk Score, Unit Cost ของ Super-ERP)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ย้ายแท็บ `tps-score`, `risk-score`, `unitcost` ของ Super-ERP เข้า IRC เป็นโมดูล FKPI (ตัวชี้วัดการเงิน) สามหน้า พร้อมการ์ดหน้าแรก (ป้าย "เกรด TPS", ตัวเลข "คะแนน TPS / Risk Score") โดยข้อมูลผ่าน IRC Hub และไม่มีตัวเลขสมมติ

**Architecture:** ตัวโหลด DATA70 ของแผน 6 (`d70Load_` ใน `gas/src/Fin.js`) แปลงเพิ่มอีกสามส่วน `tps` `risk` `uc` ด้วยฟังก์ชันบริสุทธิ์ใหม่ใน `gas/src/Fkpi.js` เก็บเฉพาะผลที่ตัดแล้วใน cache คีย์เดิม `up:D70` (การตรวจ cache ต้องมีครบห้าส่วน รายการเก่าของแผน 6 จึงถูกโหลดใหม่) action ใหม่ `erp.fkpi` คืน `{ tps, risk, uc }` หน้าเว็บสามหน้าใช้ตัวช่วย mount ร่วมกัน (`web/js/fkpi/page.js`) ตรรกะแสดงผลเป็นฟังก์ชันบริสุทธิ์ใน `web/js/fkpi/` และแท็บย่อยเลือกด้วย `?tab=` แบบหน้า FIN

**Tech Stack:** Google Apps Script (V8), Node 22 `node --test`, ES modules ไม่มี build, Chart.js 4.4.7 (ผ่าน `web/js/ui/charts.js`), ไอคอนใน `web/js/icons.js`

**Spec:** `docs/specs/2026-12-15-irc-phase1-design.md` — หัวข้อ 6 (สิทธิ์), 7.2 (การ์ด FKPI: ป้าย "เกรด TPS", ตัวเลข "คะแนน TPS / Risk Score"), 7.6 (Super-ERP: รวมตรรกะ `tps_live_patch.js` `risk_live_patch.js` `unitcost_update.js`, ตัดตัวเลขสำรอง TPS 9/15 เกรด C และ Risk 3, ถ้าไม่มีข้อมูลแสดง "ยังไม่มีข้อมูล", cache 5–10 นาที), ตารางแหล่งข้อมูล (DATA70 ใช้ใน FKPI), 11, 12 ขั้น 5; หน้าตา: `docs/superpowers/specs/2026-12-16-irc-smarttb-look-design.md`. แผนที่ระบบเดิม (ผู้ควบคุมสรุปจากโค้ด): `C:/Users/user/AppData/Local/Temp/claude/s/475796561577/scratchpad/plan7-fkpi-map.md`

**ขอบเขต:** FKPI สามหน้า + การ์ด + งานค้างจากแผน 6 ที่อยู่ในพื้นที่เดียวกัน: รวมการแปลง error ของ upstream ที่ซ้ำกันระหว่าง `billLoad_` กับ `d70Load_` และใช้ข้อความ "ปฏิเสธการเข้าถึง" ค่าคงที่เดียว (T2 M5) พร้อมเทสต์ที่ขาด (T2 M1–M4), ตัวตรวจ "กราฟมีข้อมูล" ที่ซ้ำ (N3), ทศนิยมการ์ดหน้าแรก (m3), หมายเหตุ HUB_KEY ในคู่มือ 08 (T5 M4)

**นอกขอบเขต (คำตัดสิน ดูท้ายแผน):** แหล่งสำรองของระบบเดิม (`TPS__WEB_APP_URL`, `GS_WEB_APP_URL?action=risk`, gviz, `UC_WEBAPP_URL`), การเทียบไตรมาสก่อน (`UC_Q4`), กราฟเรดาร์และกราฟกระจาย, แท็บย่อย "ข้อมูลการเงิน" ของ TPS, การแยก `finParse_` (T1 M4) และอาร์เรย์กราฟ FIN ที่ยังไม่มีผู้ใช้ (m4, รอแผน EXEC)

## Global Constraints

- ไม่มี build step; CDN ปักรุ่นเท่านั้น (Chart.js 4.4.7 เดิม); UI ภาษาไทย วันที่ พ.ศ.; path relative ใน `web/`; เบราว์เซอร์เรียกได้เฉพาะ IRC Hub + CDN (spec 9)
- ไอคอน: ใช้ชื่อที่มีใน `web/js/icons.js` เท่านั้น (เทสต์ `tests/web/icons.test.js` ตรวจทุกชื่อใน nav/views และต้องสแกน `web/js/fkpi/` ด้วย); ชื่อที่ใช้ได้ในแผนนี้: gauge, shield-check, calculator, activity, percent, wallet, banknote, check-circle, alert-triangle, line-chart, bar-chart; ชื่อที่ **ไม่มี**: pie-chart, trending-up, trending-down, sparkles, download, copy, info, layers, trophy, award, scale; HTML ที่ใส่หลัง mount ต้องเรียก `createIcons(root)`
- ห้ามแสดง 0 หรือเลขสมมติระหว่างโหลด; ไม่มีข้อมูล → "ยังไม่มีข้อมูล"; **ตัดตัวเลขสำรองของระบบเดิมทั้งหมด**: HTML ตัวอย่างของสามแท็บ (เกรด C, 9/15, แท่ง 2/2 0/3…, ตารางเกณฑ์ที่ไฮไลต์ C, Risk 3/6 "ก.พ.69", CR 1.06 ฯลฯ), `RISK_FALLBACK`, `UC_Q4`, ตัวเลข Q1 ใน `renderUnitCostFromData(null)`, `unitcost_update.js` ทั้งไฟล์, ค่าเริ่ม `totalMax 15` `grade 'C'` `latest.riskScore || 3` `opdMean 1010` `ipdMean 16120` `cashVal 0.26` และเกณฑ์กราฟที่ฝัง (180/60/60/60, OM 16.68, ROA 7.23, LC/MC); ทุกการตรวจสิทธิ์อยู่หลังบ้าน (`actionTable_` + `requireCap_`)
- เกณฑ์ที่เป็น **กติกาแสดงผล** ของระบบเดิมใช้ต่อได้ (ไม่ใช่ตัวเลขสำรอง): ป้ายเกรด A ดีมาก / B ดี / C พอใช้ / D ต้องปรับปรุง / F ไม่ผ่าน, ป้ายระดับความเสี่ยง 1 ดีมาก / 2 ดี / 3 พอใช้ / 4 เสี่ยง / 5 เสี่ยงสูง / 6 วิกฤต, ค่ากลาง Current Ratio 1.5 / Quick Ratio 1.0 / Cash Ratio 0.8, ตารางช่วงคะแนน TPS 5 แถว
- รูปแบบคำตอบ/รหัส error 7 ตัวตามแผน 1; `gas/src`: top level มีแค่ `function` และ `const` แบบ literal, helper ลงท้าย `_`, ชื่อห้ามซ้ำข้ามไฟล์; แตะ Google เฉพาะใน Services/Store/Main/Setup
- **ตัดตามรายการฟิลด์เสมอ:** คำตอบและ cache มีแค่อ็อบเจ็กต์ที่หลังบ้านสร้าง (`TpsOut`, `RiskOut`, `UcOut` ใน Task 1 + `FinOut`, `PfOut` เดิม); ส่วนดิบ `tps.indicators` `risk.monthly` `uc.data` (คีย์คอลัมน์ A–K) `hrd` `sources` และคีย์อื่นห้ามถึงเบราว์เซอร์และห้ามเข้า cache; ข้อความจากชีตเป็นสตริงตัดที่ 200 ตัวอักษรด้วย `billStr_`
- ข้อความ error จากระบบเดิมห้ามส่งต่อถึงผู้ใช้: หน้า HTML/`{error:'forbidden'}` → `UPSTREAM_FAILED` 'ระบบต้นทางปฏิเสธการเข้าถึง'; อื่น ๆ → ข้อความไทยคงที่ (ส่วน `tps.error` `risk.error` `uc.error` จากต้นทางไม่ถูกส่งต่อ)
- ทุกข้อความจากชีต (รหัส/ชื่อ/หน่วย/เกณฑ์/ผลตัวชี้วัด, ชื่อเดือน, `period`, `warnings`, ชื่อโรงพยาบาลและจังหวัด) ต้องผ่าน `html`/`esc` (ระบบเดิมใส่ลง `innerHTML` ตรง ๆ ที่ tps:1299/1305/1315/1363/1381/1394, risk:95/107/118-120/213-226); label ในกราฟ (canvas) ไม่ต้อง escape
- ตัวเลข: ค่าจากชีตผ่าน `fkpiNum_` (Task 1) เป็นเลข finite ปัด 2 ตำแหน่ง หรือ `null`; ค่าที่คำนวณไม่ได้เป็น `null` ไม่ใช่ 0; หลังบ้านไม่คำนวณเกรดหรือคะแนน Risk เอง (อ่านจากต้นทางเท่านั้น)
- cache: ผลที่ตัดแล้ว `CONFIG.UPSTREAM_TTL_SEC` คีย์ `up:D70` เดิม; ความล้มเหลวระดับการเรียกห้าม cache; สถานะระดับชีต (`nodata`/`error` ของแต่ละส่วน) cache ได้
- ชื่อโรงพยาบาลของเราไม่ฝังในโค้ดหน้าเว็บ: หลังบ้านหาแถวของเราด้วย `CONFIG.DMIS_HCODE` (`'11069'`) แล้วค่อยใช้ชื่อ (`CONFIG.HOSPITAL_NAME` ตัด `รพ.` ข้างหน้า); หน้าเว็บใช้ชื่อจากแถวนั้น
- fixture/dev data สังเคราะห์ทั้งหมด (โรงพยาบาลอื่นใช้รหัส 9xxxx และชื่อ "รพ.ทดสอบ…"); ห้าม commit `.xlsx/.xls/.csv/.pdf/.docx`, `data-private/`, โฟลเดอร์ระบบเดิม 5 โฟลเดอร์
- ผู้ทำงานอ่านไฟล์ระบบเดิมได้เฉพาะ `C:/Projects/Intelligence Revenue Center/Super-ERP-main (2)/Super-ERP-main/index.html` **บรรทัด 1586–1761, 1895–1940, 3454–3535, 3700–3760, 5288–5295, 6966–7426, 7960–7975** และไฟล์ `tps_live_patch.js` `risk_live_patch.js` `unitcost_update.js` ในโฟลเดอร์เดียวกันทั้งไฟล์ (อ่านอย่างเดียว; ผู้ควบคุมตรวจแล้ว: ไม่มีเลข 13 หลัก ไม่มีคีย์ ไม่มีเบอร์โทร ไม่มีคำนำหน้าชื่อ — ส่วนอื่นของ index.html มีชื่อบุคคล ห้ามเปิด) ห้ามคัด URL/ID ของ deployment หรือชีตจากไฟล์เดิม; ห้ามแก้หรือ commit; ห้ามแตะ `data-private/`
- ตัวเลขตรวจรับ (spec 11): สามหน้า FKPI ต้องตรงกับแท็บ TPS / Risk Score / Unit Cost เดิม — ผู้ใช้ตรวจหลัง deploy (คู่มือ 09)
- พอร์ต dev server ของแผนนี้: **5178** (5173 เป็นของโปรแกรมอื่น)

## Review Focus

1. cache `up:D70` ที่แผน 6 เขียนไว้ (มีแค่ `fin` `planfin`) ยังไม่หมดอายุตอน deploy → `erp.fkpi` ต้องโหลดใหม่ ไม่ใช่คืน `undefined` (Task 2)
2. ส่วนเดียวเสีย (`tps.error`) ขณะส่วนอื่นดี → หน้า TPS ขึ้นข้อความ error, หน้า Risk/Unit Cost และ FIN ปกติ, การ์ดหน้าแรกแสดงตัวเลขที่มี อีกค่าเป็น "—" (Task 2)
3. ข้อความชีตที่มี `<img src=x onerror=alert(1)>` ในชื่อ/หน่วย/เกณฑ์/ผลตัวชี้วัด, ชื่อเดือน, `period`, `warnings`, ชื่อโรงพยาบาล/จังหวัด → escape ทุกที่ (ไทล์ แถบแจ้ง ตาราง รายการจุดแข็ง) (Task 3, 4, 5)
4. เดือนที่ยังไม่กรอก (แถวเป็น 0 ทั้งแถว, `riskScore` ว่างหรือ 0) และไม่มี `annual` → ไม่วาดเป็น 0, "ล่าสุด" คือเดือนสุดท้ายที่มีคะแนน, กราฟรายปีขึ้น "ยังไม่มีข้อมูล" (Task 1, 4)
5. ไม่พบแถวของเราในชีต Unit Cost / พบด้วยชื่อเท่านั้น / Mean+1SD ว่าง → `nodata` หรือผลประเมินเป็น "—" อันดับนับถูก ไม่มีค่า 1010/16120 (Task 1, 5)

---

### Task 1: ตัวแปลงส่วน `tps` `risk` `uc` (ฟังก์ชันบริสุทธิ์ ไม่เรียกเครือข่าย)

**Files:**
- Create: `gas/src/Fkpi.js`, `tests/gas/fkpi-parse.test.js`, `tests/fixtures/fkpi.js`

**Interfaces:**
- Consumes: `billStr_`, `billIsObj_` (Bill.js), `finRound2_`, `finFy_`, `finWarnings_` (Fin.js)
- Produces:
  - `fkpiNum_(v)`: number finite → `finRound2_(v)`; string → ลบ `,` และช่องว่าง แล้วตรง `/^[-+]?\d+(\.\d+)?$/` → `finRound2_(Number(s))`; อื่น ๆ (รวม boolean, `''`, `'-'`) → `null`
  - `tpsParse_(src)` → `TpsOut` จาก `D70.tps`:
    - ไม่ใช่อ็อบเจ็กต์ → `{ state: 'nodata', fy: null }`; `src.error` มีค่า → `{ state: 'error', message: 'อ่านชีต TPS ไม่สำเร็จ' }`
    - `fy = finFy_(src.fy)`, `period = billStr_(src.period)`, `quarter` = จำนวนเต็ม 1–4 จาก `fkpiNum_` ไม่งั้น `null`, `warnings = finWarnings_(src.warnings)`
    - ตัวชี้วัด (`src.indicators` array, อ็อบเจ็กต์เท่านั้น, ไม่เกิน `FKPI_ITEMS_MAX = 60`): `code` = `billStr_(code).trim()` ถ้าว่างใช้รหัสนำหน้าชื่อตาม `FKPI_RE_CODE = /^\s*(\d+(?:\.\d+)+)/`; `name` = ชื่อที่ตัดรหัสนำหน้าและช่องว่างออก (ถ้าตัดแล้วว่างใช้ชื่อเดิม); `unit` `criteria` `result` = `billStr_(…).trim()`; `actual` `score` `maxScore` = `fkpiNum_`; `benchmark` = `fkpiNum_(ind.benchmark)` ถ้าได้เลข ไม่งั้นเลขตัวแรกใน `criteria` หลังลบ `,` (`/(\d+(?:\.\d+)?)/`) ไม่งั้น `null`
    - หมวดจากรหัส (เช็กตามลำดับ, `code === p` หรือขึ้นต้น `p + '.'`): `1.3.1`→cost, `1.3.2`→accounting, `1.3.3`→output, `1.1`→planfin, `1.2`→asset, `2.1`→profit, `2.2`→liquidity, ที่เหลือที่ขึ้นต้น `1.3`→cost; ไม่เข้าหมวด → ตัดทิ้ง (ไม่ดูชื่อตัวชี้วัด)
    - ตัดแถวหัวข้อ: รหัสเป็นคำนำหน้า (`code + '.'`) ของแถวอื่น หรือ `actual` `score` `maxScore` เป็น `null` ทั้งสามตัว
    - เหลือ 0 แถว หรือ `Number(src.monthsFilled) === 0` → `{ state: 'nodata', fy, period, warnings }`
    - `cats` = 7 แถวตามลำดับ `[planfin, asset, cost, accounting, output, profit, liquidity]` ป้าย `'1.1 บริหารแผน Planfin'`, `'1.2 บริหารสินทรัพย์'`, `'1.3 บริหารต้นทุน/จัดการ'`, `'1.3 บัญชี/งบทดลอง'`, `'1.3 ผลผลิต'`, `'2.1 ความสามารถกำไร'`, `'2.2 สภาพคล่อง'`; `score` = ผลรวม `score` ที่เป็นเลข, `max` = ผลรวม `maxScore` ที่เป็นเลข (round2)
    - `summary` = `{ totalScore: fkpiNum_, totalMax: fkpiNum_, grade }` จาก `src.summary` โดย `grade` = สตริงตัดช่องว่างตัวพิมพ์ใหญ่ที่ตรง `/^[ABCDF]$/` ไม่งั้น `null` — **ไม่มีค่าเริ่ม** (ตัด 15 และ 'C')
    - สำเร็จ → `{ state: 'ok', fy, period, quarter, warnings, summary, cats, indicators: [{ code, name, unit, criteria, result, actual, benchmark, score, maxScore, category }] }`
  - `riskParse_(src)` → `RiskOut` จาก `D70.risk`:
    - ไม่ใช่อ็อบเจ็กต์ → `{ state: 'nodata', fy: null }`; `src.error` → `{ state: 'error', message: 'อ่านชีต Risk Score ไม่สำเร็จ' }`
    - `monthly` (array, อ็อบเจ็กต์, ไม่เกิน `FKPI_MONTHS_MAX = 24`) → `{ month: billStr_(…).trim(), currentRatio, quickRatio, cashRatio, nwc, niDep, ebitda, netCash, riskScore }` (`fkpiNum_`; `riskScore` เป็นจำนวนเต็ม 1–6 ไม่งั้น `null`); ตัดแถวที่ `riskScore` เป็น `null` และค่าเจ็ดตัวที่เหลือเป็น `null` หรือ 0 ทั้งหมด (เดือนยังไม่กรอก)
    - `annual` (ไม่เกิน `FKPI_YEARS_MAX = 20`) → `{ year, currentRatio, quickRatio, cashRatio, riskScore }`, `year` = จำนวนเต็ม 2500–2700 ไม่งั้นตัดแถว; ไม่ส่งมา → `[]` (ตัด `RISK_FALLBACK.annual`)
    - `latest` = แถวสุดท้ายของ `monthly` ที่ `riskScore !== null` หรือ `null` (ไม่ใช้ `src.latest`)
    - `monthly` ว่าง → `{ state: 'nodata', fy, period, warnings }`; สำเร็จ → `{ state: 'ok', fy, period, warnings, monthly, annual, latest }`
  - `ucParse_(src, hcode, nameHint)` → `UcOut` จาก `D70.uc`:
    - ไม่ใช่อ็อบเจ็กต์ → `{ state: 'nodata', fy: null }`; `src.error` → `{ state: 'error', message: 'อ่านชีต Unit Cost ไม่สำเร็จ' }`; `src.ok === false` → `{ state: 'nodata', fy, period, warnings }`
    - แถว (`src.data` array, อ็อบเจ็กต์, ไม่เกิน `FKPI_UC_ROWS_MAX = 150`) → `{ code: billStr_(B).trim(), name: billStr_(C).trim(), province: billStr_(A).trim(), opdCost, opdMean, ipdCost, ipdMean, opdTotal, opdVisits, ipdTotal, adjRW, isOwn }`: ต้นทุนและ Mean+1SD (`F` `G` `J` `K`) และ `E` = `Math.round(fkpiNum_)` หรือ `null`; `D` `H` `I` = `fkpiNum_` (ค่าว่าง → `null` ไม่ใช่ 0)
    - ตัดแถวที่ไม่มีทั้งชื่อและรหัส หรือ `opdCost` และ `ipdCost` เป็น `null` ทั้งคู่
    - แถวของเรา = แถวแรกที่ `code === hcode` ไม่งั้นแถวแรกที่ `nameHint` ไม่ว่างและ `name.includes(nameHint)`; ไม่พบ → `{ state: 'nodata', fy, period, warnings }`
    - สำเร็จ → `{ state: 'ok', fy, period, quarter, warnings, own, hospitals }` (`hospitals` ลำดับเดิม, แถวของเรา `isOwn: true` อื่น ๆ `false`; `own` คือแถวเดียวกัน)

- [ ] **Step 1: เขียน fixture สังเคราะห์และเทสต์ที่ล้มเหลว** — `tests/fixtures/fkpi.js` export `tpsSource()`, `riskSource()`, `ucSource()` (คืนอ็อบเจ็กต์ใหม่ทุกครั้ง); `tests/gas/fkpi-parse.test.js` เรียกผ่าน `loadGas()` + `plain()` แบบ `fin-parse.test.js`
  - `tpsSource()`: `fy: 2570`, `period: 'Q1/2570 (ต.ค.–ธ.ค. 69)'`, `quarter: '1'`, `warnings: ['ตัวอย่างคำเตือน']`, `summary: { totalScore: 9.5, totalMax: 15, grade: ' c ' }`, ตัวชี้วัดตามลำดับ (code, name, unit, criteria, actual, score, maxScore, result):
    `1.1` '1.1 การบริหารแผน Planfin' (ค่าว่างทั้งหมด) · `1.1.1` '1.1.1 มิติรายได้' % '±5%' -1.5 1 1 'ผ่าน' · `1.1.2` 'มิติค่าใช้จ่าย' % '±5%' '-6.25' 0 1 'ไม่ผ่าน' · `1.2.1` 'ระยะเวลาชำระเจ้าหนี้การค้า' วัน '≤ 90 วัน' 120 0 1 · `1.2.2` 'ระยะเรียกเก็บหนี้สิทธิ UC' วัน '≤ 60 วัน' 45 0.5 0.5 · `1.2.3` 'ระยะเรียกเก็บหนี้สิทธิ OFC' วัน '≤ 60 วัน' 65 0 0.5 · `1.2.4` 'การบริหารสินค้าคงคลัง' วัน '≤ 60 วัน' 50 1 1 · `1.3.1` 'การบริหารต้นทุนและค่าใช้จ่าย' (ว่าง) · `1.3.1.1` 'OPD Unit Cost' บาท/ครั้ง 'ค่ากลาง 1,010' '1,038' 0 1 · `1.3.1.2` 'IPD Unit Cost' บาท/AdjRW 'ค่ากลาง 16,120' 10743 1 1 · `1.3.1.3` 'LC ค่าแรงบุคลากร' % 'ค่ากลาง 49.09' 45.2 null 0 · `1.3.2` 'งบทดลองผ่านการตรวจ' คะแนน 'ผ่าน' 300 1 1 · `1.3.3` 'ผลผลิต (PRODUCTIVITY)' (ว่าง) · `1.3.3.1` 'อัตราครองเตียง' % '≥ 80%' 98.1 1 1 · `1.3.3.2` 'SumAdjRW' '' 'ผ่านเกณฑ์' 3808 1 1 · `2.1.1` 'Operating Margin' % '≥ ค่ากลาง 17.83' 13.87 0 1 · `2.1.2` 'ROA' % '≥ ค่ากลาง 3.02' 4.2 1 1 · `2.1.3` 'EBITDA' ล้านบาท '≥ 0' 14.08 1 1 · `2.2.1` 'NWC' ล้านบาท '≥ 0' 7.53 1 1 · `2.2.2` 'Cash Ratio' เท่า '≥ 0.8' 0.26 0 1 · (ไม่มี code) '2.2.3 ทุนสำรองสุทธิ' ล้านบาท '≥ 0' -2 0 0 · `'x'` (ไม่ใช่อ็อบเจ็กต์) · `''` 'หมายเหตุ' (ว่าง) · `3.1` 'ตัวชี้วัดอื่น' '' '' 5 1 1
  - `riskSource()`: `fy: 2570`, `period: 'ต.ค.–ธ.ค. 69'`, `monthly`: `ต.ค.69` 1.2/0.95/0.46/19.28/22.66/20.92/-51.4/3 · `พ.ย.69` '1.10'/0.85/0.3/-2.5/11.13/12.25/-60.1/4 · `ธ.ค.69` 1.06/0.79/0.26/7.53/13.49/14.08/-62.83/'3' · `ม.ค.70` ศูนย์ทั้งแถว riskScore 0 · `ก.พ.70` ค่า null ทั้งแถว · `'x'` (ลำดับค่า currentRatio/quickRatio/cashRatio/nwc/niDep/ebitda/netCash/riskScore); `annual`: `{2568, 0.9, 0.6, 0.2, 6}`, `{'2569', 1.2, 0.95, 0.46, 3}`, `{'abc', 1, 1, 1, 1}`
  - `ucSource()`: `status: 'ok'`, `ok: true`, `fy: 2570`, `period: 'Q1/2570'`, `quarter: 1`, `data` (A จังหวัด, B รหัส, C ชื่อ, D, E, F, G, H, I, J, K): `ร้อยเอ็ด 11069 'รพ.เสลภูมิ' 59551810.74 57366 1038.2 1010.4 42464368.44 3952.77 10743.4 16120` (B เป็น number) · `ร้อยเอ็ด '90001' 'รพ.ทดสอบเหนือ' 1000000 924 1082 1010 2000000 146.34 13667 16120` · `ร้อยเอ็ด '90002' 'รพ.ทดสอบใต้' 2000000 1869 '1,070' 1010 3000000 186.37 16097 16120` · `ขอนแก่น '90003' 'รพ.ทดสอบตะวันออก' 500000 577 867 950 1000000 60.14 16628 17000` · `มหาสารคาม '90004' 'รพ.ทดสอบตะวันตก'` F `''` J `null` · `{A:'',B:'',C:''}` · `'x'`
  - เทสต์ (ชื่อและค่าที่ต้องได้):
    - `tpsParse_: indicators, categories and summary from the sheet` — 18 ตัวชี้วัด รหัสตามลำดับ `1.1.1 1.1.2 1.2.1 1.2.2 1.2.3 1.2.4 1.3.1.1 1.3.1.2 1.3.1.3 1.3.2 1.3.3.1 1.3.3.2 2.1.1 2.1.2 2.1.3 2.2.1 2.2.2 2.2.3`; ตัวแรก `deepEqual { code:'1.1.1', name:'มิติรายได้', unit:'%', criteria:'±5%', result:'ผ่าน', actual:-1.5, benchmark:5, score:1, maxScore:1, category:'planfin' }`; `1.1.2.actual === -6.25`; `1.3.1.1` actual 1038 benchmark 1010; `1.3.2.benchmark === null`; ตัวสุดท้าย code `2.2.3` name `ทุนสำรองสุทธิ` category `liquidity`; `cats` = planfin 1/2, asset 1.5/3, cost 1/2, accounting 1/1, output 2/2, profit 2/3, liquidity 1/2 (พร้อมป้ายตามด้านบน); `summary` `{ totalScore: 9.5, totalMax: 15, grade: 'C' }`; `quarter === 1`; `warnings` `['ตัวอย่างคำเตือน']`
    - `tpsParse_: no defaults for a missing summary` — ไม่มี `summary` → `{ totalScore: null, totalMax: null, grade: null }`; grade `'E'` → `null`
    - `tpsParse_: nodata, error and caps` — `null` → `{ state:'nodata', fy:null }`; `{ error:'x' }` → error message ตรงตัว; `monthsFilled: 0` → nodata มี `fy` `period`; มีแต่แถวหัวข้อ → nodata; 70 ตัวชี้วัด → ไม่เกิน 60
    - `riskParse_: filled months only, latest scored month, annual whitelist` — `monthly` 3 แถว `deepEqual` ค่าตาม fixture (`พ.ย.69.currentRatio === 1.1`, `ธ.ค.69.riskScore === 3`); `latest.month === 'ธ.ค.69'`; `annual` 2 แถว ปี `[2568, 2569]`; riskScore 7 หรือ 2.5 → `null`
    - `riskParse_: no annual and no scored month` — ไม่ส่ง `annual` → `[]`; ทุกเดือนไม่มี riskScore แต่มี ratio → `latest === null` และ state ok; error/nodata ตาม Interfaces
    - `ucParse_: own row by code, blanks stay null` — `ucParse_(ucSource(), '11069', 'เสลภูมิ')`: `hospitals.length === 4`; `own` `deepEqual { code:'11069', name:'รพ.เสลภูมิ', province:'ร้อยเอ็ด', opdCost:1038, opdMean:1010, ipdCost:10743, ipdMean:16120, opdTotal:59551810.74, opdVisits:57366, ipdTotal:42464368.44, adjRW:3952.77, isOwn:true }`; แถว `90002.opdCost === 1070`; มี `isOwn: true` แถวเดียว; ไม่มีคีย์ `A`…`K` ในผล
    - `ucParse_: name fallback, missing own row, ok false` — รหัสแถวเราว่างและชื่อ `'โรงพยาบาลเสลภูมิ'` → พบด้วยชื่อ; ไม่พบทั้งรหัสและชื่อ → nodata; `ok: false` → nodata; Mean+1SD ว่าง → `opdMean === null`
- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้มเหลว** — `node --test tests/gas/fkpi-parse.test.js` → FAIL (`tpsParse_` is not a function)
- [ ] **Step 3: เขียน `gas/src/Fkpi.js`** ตาม Interfaces (ค่าคงที่ระดับไฟล์เป็น literal; ตารางหมวดเป็น `const FKPI_CATS = [[key, prefix, label], …]`)
- [ ] **Step 4: รันเทสต์ให้ผ่าน** — `node --test tests/gas/fkpi-parse.test.js` แล้ว `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: Commit** — `git add gas/src/Fkpi.js tests/gas/fkpi-parse.test.js tests/fixtures/fkpi.js && git commit -m "feat(fkpi): parsers for the TPS, Risk Score and Unit Cost sections of DATA70"`

### Task 2: ตัวโหลด, action `erp.fkpi`, การ์ดหน้าแรก และรวมการแปลง error ของ upstream

**Files:**
- Modify: `gas/src/Upstream.js`, `gas/src/Bill.js`, `gas/src/Fin.js`, `gas/src/Fkpi.js`, `gas/src/Router.js`, `gas/src/Home.js`, `web/js/views/home.js`
- Test: `tests/gas/fkpi.test.js` (ใหม่), `tests/gas/fin.test.js`, `tests/gas/bill.test.js`, `tests/gas/router.test.js`, `tests/gas/home.test.js`, `tests/web/home.test.js`

**Interfaces:**
- Consumes: Task 1 ทั้งหมด; `d70Load_`, `fetchUpstreamQuery_`, `billParseFy_`, `billFyInRange_`, `cacheGetJson_`, `cachePutJson_`
- Produces:
  - `const UPSTREAM_DENIED = 'ระบบต้นทางปฏิเสธการเข้าถึง'` ใน Upstream.js ใช้แทน literal ทุกที่ใน Upstream.js และแทน `BILL_DENIED` `FIN_DENIED` (ลบสองตัวนี้)
  - `upstreamQueryOk_(svc, key, query, failedMsg)` → body: เรียก `fetchUpstreamQuery_`; ข้อผิดพลาดที่ข้อความเป็น `UPSTREAM_DENIED` ส่งต่อ อื่น ๆ → `UPSTREAM_FAILED` + `failedMsg`; `body.error === 'forbidden'` → `UPSTREAM_DENIED`; `body.success !== true` → `failedMsg`. `billLoad_` และ `d70Load_` ใช้ตัวนี้ (พฤติกรรมเดิมไม่เปลี่ยน)
  - `d70Load_(svc)` คืน `{ fiscalYear, fin, planfin, tps, risk, uc, fetchedAt }`; ใช้ cache เมื่อมีครบ `fin && planfin && tps && risk && uc && fetchedAt` เท่านั้น; `tps` `risk` `uc` ผ่าน `withFy` เดิม; `uc` = `ucParse_(body.uc, CONFIG.DMIS_HCODE, CONFIG.HOSPITAL_NAME.replace(/^รพ\.\s*/, ''))`
  - `fkpiErp_(params, ctx, svc)` → `{ tps, risk, uc }` (`billParseFy_` ก่อน, `ctx.cachedAt = fetchedAt`); router: `'erp.fkpi': { fn: fkpiErp_, cap: 'view.summary' }`
  - `fkpiHomeCard_(svc, fy)`: ปีงบนอกช่วง → `{ state:'nodata' }`; `tps` และ `risk` เป็น `error` ทั้งคู่ → throw `UPSTREAM_FAILED` ด้วยข้อความของ `tps`; ส่วนที่ใช้ได้ = state `ok` และ (`fy` ไม่ใช่เลข หรือเท่ากับปีที่ขอ), risk ต้องมี `latest`; ใช้ไม่ได้ทั้งคู่ → nodata; ไม่งั้น `{ state:'ok', badge, metrics }`:
    - `badge` = `{ label:'เกรด TPS', value: grade, unit: label }` เมื่อ TPS ใช้ได้และมีเกรด (`FKPI_GRADE_LABELS = { A:'ดีมาก', B:'ดี', C:'พอใช้', D:'ต้องปรับปรุง', F:'ไม่ผ่าน' }`) ไม่งั้น `null`
    - `metrics[0]` = `{ label:'คะแนน TPS', value: totalScore, unit: totalMax === null ? '' : '/ ' + totalMax }` (TPS ใช้ไม่ได้ → `value: null, unit: ''`)
    - `metrics[1]` = `{ label:'Risk Score (' + latest.month + ')', value: latest.riskScore, unit:'/ 6' }` (ใช้ไม่ได้ → `{ label:'Risk Score', value:null, unit:'' }`)
  - `homeProviders_()` เพิ่ม `FKPI: fkpiHomeCard_`
  - `finHomeCard_` ส่ง `dp: 2` ในทั้งสอง metric; `web/js/views/home.js`: metric ที่มี `dp === 2` และค่าเป็นเลขแสดงทศนิยม 2 ตำแหน่งเสมอ (จัดหลักแบบ `fmtNum`) และ badge ที่ `value` เป็นสตริงแสดงเป็นข้อความตรง ๆ ต่อด้วย unit (เช่น "C พอใช้")
- [ ] **Step 1: เทสต์ที่ล้มเหลว** ใน `tests/gas/fkpi.test.js` (ตัวช่วยแบบ `fin.test.js`; body ต้นทาง = `success:true, fiscalYear:2570, fin, planfin, tps: tpsSource(), risk: riskSource(), uc: ucSource(), hrd, sources`):
  - `erp.fkpi: one GET, three parsed sections, cache reuse, cachedAt` — key `['risk','tps','uc']`; `tps.summary.grade === 'C'`; เรียกซ้ำไม่ fetch เพิ่ม; ค่าที่อยู่ใน cache (ต่อทุกชิ้นของ `up:D70`) ไม่มี `"F":`, `"hrd"` และ `"sources"`
  - `erp.fkpi: a Plan 6 cache entry without the new sections is refetched` — ใส่ cache `up:D70` ที่มีแค่ `fin` `planfin` `fetchedAt` ด้วย `cachePutJson_` แล้วเรียก → fetch 1 ครั้งและได้ `tps.state === 'ok'`
  - `erp.fkpi: one broken section does not touch the others` — `tps: { error: 'boom' }` → `tps` `{ state:'error', message:'อ่านชีต TPS ไม่สำเร็จ' }`, `risk.state === 'ok'`, และ `erp.fin` ยังได้ `fin.state === 'ok'`; ข้อความ `'boom'` ไม่อยู่ในคำตอบ
  - `erp.fkpi: sections without fy take the workbook year` — ลบ `fy` จากสามส่วน → `fy === 2570` ทุกส่วน
  - `erp.fkpi: public caller allowed; fy out of range → INVALID_INPUT`
  - `home FKPI card: grade badge, TPS score and latest Risk Score` — `deepEqual { state:'ok', badge:{ label:'เกรด TPS', value:'C', unit:'พอใช้' }, metrics:[{ label:'คะแนน TPS', value:9.5, unit:'/ 15' }, { label:'Risk Score (ธ.ค.69)', value:3, unit:'/ 6' }] }`
  - `home FKPI card: one side missing, year mismatch, both broken` — risk nodata → `metrics[1]` `{ label:'Risk Score', value:null, unit:'' }`; `tps.fy` 2569 และ risk nodata → nodata; ทั้งคู่ error → การ์ด `state:'error'`; DATA70 ตอบ HTTP 500 → การ์ด FKPI และ FIN เป็น error ข้อความ `'ดึงข้อมูลการเงินไม่สำเร็จ'` และผล home ไม่ถูก cache
  - เทสต์ที่ขาดจากแผน 6 (ใส่ใน `fin.test.js`/`bill.test.js`): `{ error:'forbidden' }` → ข้อความ `'ระบบต้นทางปฏิเสธการเข้าถึง'` ทั้ง DATA70 และ BILL; `{ error:'other' }` ไม่มี `success` → ข้อความ denied (ตรึงพฤติกรรมเดิม); HTTP 500 → `assert.equal(message, 'ดึงข้อมูลการเงินไม่สำเร็จ')` ตรงตัว; `clearUpstreamCacheD70()` แล้ว `erp.fin` fetch ใหม่
  - `tests/web/home.test.js`: badge `{ label:'เกรด TPS', value:'C', unit:'พอใช้' }` แสดง "C พอใช้"; metric `{ value:120, unit:'ล้านบาท', dp:2 }` แสดง "120.00 ล้านบาท"; ไม่มี `dp` ยังแสดง "120 ล้านบาท"
  - อัปเดตเทสต์เดิมที่ตรึงรายชื่อ action (`router.test.js`) และ provider (`home.test.js`) ให้มี `erp.fkpi` / `FKPI`; เทสต์ `finHomeCard_` เดิมที่ `deepEqual` metric ให้มี `dp: 2`
- [ ] **Step 2: รันให้เห็นว่าล้มเหลว** — `node --test tests/gas/fkpi.test.js` → FAIL
- [ ] **Step 3: แก้โค้ดตาม Interfaces** (refactor Upstream/Bill/Fin ก่อน แล้วรัน `npm test` ให้ผ่านก่อนเพิ่ม FKPI)
- [ ] **Step 4: `npm test`** → ผ่านทั้งหมด
- [ ] **Step 5: Commit** — `git commit -m "feat(fkpi): erp.fkpi action, DATA70 loader sections and the FKPI home card"` (เพิ่มเฉพาะไฟล์ในรายการ)

### Task 3: หน้า TPS (`#/fkpi`), ตัวช่วยหน้าร่วม และเมนู FKPI

**Files:**
- Create: `web/js/fkpi/common.js`, `web/js/fkpi/page.js`, `web/js/fkpi/tps.js`, `web/js/views/fkpi-tps.js`, `tests/web/fkpi-tps.test.js`
- Modify: `web/js/nav.js`, `web/js/app.js`, `web/js/fin/parts.js`, `web/js/fin/planfin.js`, `web/js/views/fin-dashboard.js`, `web/js/views/fin-planfin.js`, `tests/web/icons.test.js`, `tests/web/nav.test.js`

**Interfaces:**
- Consumes: `TpsOut` (Task 1) ผ่าน `erp.fkpi` (Task 2); `noteHtml`, `insightHtml`, `chartCard`, `emptyCard`, `tabsHtml`, `skeleton`, `errorBox` (fin/parts.js); `tlmKpiTileHtml`; `barChart`, `lineChart`, `chartRegistry`
- Produces:
  - `web/js/fin/parts.js`: `specHasData(spec)` (ย้ายจาก `pfSpecHasData`: doughnut ดู `values`, อื่น ๆ ดู series ที่ไม่ใช่ `ref`); `planfin.js` คง `pfSpecHasData` เป็นชื่อเดียวกันที่ re-export; `fin-dashboard.js` ใช้ `specHasData` แทนตัวที่เขียนซ้ำ (N3)
  - `web/js/fkpi/common.js` (บริสุทธิ์): สี `GREEN '#10b981'`, `AMBER '#f59e0b'`, `RED '#ef4444'`, `INDIGO '#6366f1'`, `SLATE '#94a3b8'`, `BENCH 'rgba(245,158,11,.35)'`, `OTHER 'rgba(99,102,241,.4)'`; `ST_COLOR = { ok: GREEN, warn: AMBER, bad: RED, info: SLATE, none: SLATE }`; `fmtVal(v)` (th-TH ทศนิยมไม่เกิน 2, `null` → '—'); `fmtInt(v)` (th-TH ไม่มีทศนิยม)
  - `web/js/fkpi/page.js`: `drawSpecs(body, specs, registry)` วาด spec `{ type:'bar'|'line', labels, series, options }`; series ที่มี `line: true` วาดเป็นเส้นประทับกราฟแท่ง (`borderDash: s.dash || [6,3]`, ไม่มีจุด) แบบ `meanLine` ของ FIN; และ `mountFkpi(root, query, cfg)` โดย `cfg = { section, route, eyebrow, title, desc, tabOf, bodyHtml(sec, tab, fy), specsOf(sec, tab) }`: ทำงานแบบ `mount` ของ `fin-dashboard.js` (เรียก `api('erp.fkpi', { fy }, { withMeta: true })`, ใช้ `data[cfg.section]`, แคชเมื่อ, แท็บด้วย `data-tab`, `history.replaceState` ไป `#/` + route + `?tab=`, กันผลเก่าด้วยลำดับการโหลด, error → `errorBox`)
  - `web/js/fkpi/tps.js` (บริสุทธิ์):
    - `TPS_TABS` = ov 'ภาพรวม TPS', p1 '1.1 Planfin', p2 '1.2 สินทรัพย์', p3 '1.3 ต้นทุน/บัญชี/ผลผลิต', r1 '2.1 กำไร', r2 '2.2 สภาพคล่อง'; หมวดของแท็บ p1 [planfin], p2 [asset], p3 [cost, accounting, output], r1 [profit], r2 [liquidity]; `tpsTabOf(query)` ค่าไม่รู้จัก → 'ov'
    - `TPS_GRADE_ROWS` = `[['> 12','A','ดีมาก'], ['> 10.5 – 12','B','ดี'], ['> 9 – 10.5','C','พอใช้'], ['> 7.5 – 9','D','ต้องปรับปรุง'], ['< 7.5','F','ไม่ผ่าน']]`; `tpsGradeInfo(grade)` → `{ grade, label, st }` (A ok, B info, C warn, D bad, F bad) หรือ `null`
    - `tpsIndSt(ind)`: `maxScore > 0` → `score >= maxScore` ok / `score > 0` warn / อื่น ๆ bad; ไม่คิดคะแนน → info
    - `tpsCatRows(t)` → 7 แถว + แถว `{ key:'total', label:'รวมทั้งหมด', score: totalScore, max: totalMax }`, ทุกแถวมี `pct` = `Math.round(score / max * 100)` (คำนวณไม่ได้ → 0) และ `st` (pct ≥ 100 ok, > 0 warn, อื่น ๆ bad; แถวรวมใช้ st ของเกรด หรือ none)
    - `tpsTiles(t, tab)` → ไทล์ต่อหนึ่งตัวชี้วัดของแท็บ `{ icon:'gauge', st: tpsIndSt, label: code + ' ' + name, value: fmtVal(actual) + (unit ? ' ' + unit : ''), sub }` โดย `sub` = ส่วนที่มีค่าจาก `'เกณฑ์ ' + criteria`, `result`, (`maxScore > 0` ? `'คะแนน ' + fmtVal(score) + '/' + fmtVal(maxScore)` : `'ไม่คิดคะแนน'`) คั่นด้วย `' · '`
    - `tpsAlert(t, tab)` → `null` เมื่อแท็บไม่มีตัวชี้วัดที่คิดคะแนน; ทุกตัว ok → `{ tone:'good', strong:'ผ่านเต็ม ' + s + '/' + m + ' คะแนน', text: ชื่อตัวชี้วัดที่คิดคะแนนคั่น ' และ ' + ' อยู่ในเกณฑ์' }`; ไม่งั้นตัวแรกที่ไม่ ok → `{ tone:'bad', strong:'ไม่ผ่านเกณฑ์ (' + s + '/' + m + ' คะแนน)', text: name + ' พบค่า ' + value + ' (เกณฑ์: ' + (criteria || 'เกณฑ์ที่กำหนด') + ')' }` (s/m = ผลรวมคะแนนของแท็บ)
    - `tpsChartSpecs(t, tab)`: ov → `{ tps_score: { type:'bar', title:'คะแนนได้เทียบคะแนนเต็ม', labels: ป้าย 7 หมวด, series:[{ label:'คะแนนได้', data, color: AMBER }, { label:'คะแนนเต็ม', data, color: SLATE }] } }`; แท็บอื่น → หนึ่ง spec ต่อหนึ่งหน่วย (ตามลำดับที่พบ, เฉพาะตัวชี้วัดที่ `actual` เป็นเลข) id `tps_<tab>_<i>` title `'ค่าจริงเทียบเกณฑ์'` + (หน่วยไม่ว่าง ? `' (' + unit + ')'` : ''), labels = `code + ' ' + name`, series `[{ label:'ผลการดำเนินงาน', data: actual, colors: ST_COLOR ตาม tpsIndSt }, { label:'เกณฑ์/ค่ากลาง', data: benchmark, color: BENCH }]` (ตัด series เกณฑ์ถ้าเป็น null ทั้งหมด)
  - `web/js/views/fkpi-tps.js`: `export function tpsBodyHtml(t, tab, fy)` (บริสุทธิ์) + `mount` ผ่าน `mountFkpi` (section 'tps', route 'fkpi', eyebrow 'ตัวชี้วัดการเงิน', title 'Total Performance Score (TPS)'); ov = ไทล์เกรด (`tlmKpiTileHtml({ icon:'gauge', st, label:'ระดับการประเมิน', value: grade + ' ' + label, sub:'คะแนน ' + score + ' / ' + max })`, เกรด null → value '—'), แถบคะแนนรายหมวด (`.fund-bar` กว้าง `pct%`, ข้อความ score / max), กราฟ `tps_score`, ตารางเกณฑ์ `TPS_GRADE_ROWS` หัวคอลัมน์ ช่วงคะแนน / ระดับ / ความหมาย / ผลของโรงพยาบาล โดยแถวเกรดปัจจุบันมี `aria-current="true"` และช่องท้าย `'← ' + score + ' คะแนน'` ที่เหลือ '—'; แท็บย่อย = `insightHtml(tpsAlert)` + ไทล์ + การ์ดกราฟตาม spec (ไม่มี spec → `emptyCard`); หมายเหตุใช้ `noteHtml({ fyView: fy, fy: t.fy, period: t.period, warnings: t.warnings })`; error → `errorBox(message)`; ไม่ ok → "ยังไม่มีข้อมูล"
  - nav FKPI: `live: true`, `routes: { dashboard: '#/fkpi' }`, `sub: { label:'ตัวชี้วัดการเงิน', icon:'gauge' }`, `short: { dashboard:'TPS' }`, `extra: [{ label:'Risk Score', href:'#/fkpi/risk', cap:'view.summary', icon:'shield-check' }, { label:'Unit Cost', href:'#/fkpi/unitcost', cap:'view.summary', icon:'calculator' }]`; route `fkpi` ใน app.js (`fkpi/risk`, `fkpi/unitcost` เพิ่มใน Task 4/5)
- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/fkpi-tps.test.js` (สร้าง `TpsOut` ด้วย `G.tpsParse_(tpsSource())` แบบ `fin-views.test.js`):
  - `tpsCatRows: seven categories plus the total` — planfin `{ score:1, max:2, pct:50, st:'warn' }`, accounting pct 100 ok, แถวรวม `{ score:9.5, max:15, pct:63, st:'warn' }`
  - `tpsTiles: p2 tiles carry criteria, result and score` — 4 ไทล์, ตัวแรก label `'1.2.1 ระยะเวลาชำระเจ้าหนี้การค้า'` value `'120 วัน'` st bad sub มี `'เกณฑ์ ≤ 90 วัน'` และ `'คะแนน 0/1'`; ไทล์ `1.2.2` st ok; ไทล์ `1.3.1.3` (แท็บ p3) st info sub มี `'ไม่คิดคะแนน'`
  - `tpsAlert: full pass and first failure` — p3 ไม่ผ่าน: strong `'ไม่ผ่านเกณฑ์ (4/5 คะแนน)'` text ขึ้นต้น `'OPD Unit Cost พบค่า 1,038 บาท/ครั้ง (เกณฑ์: ค่ากลาง 1,010)'`; แท็บที่ทุกตัวผ่าน (แก้ fixture ให้ 2.2.2 ได้ 1) → tone good, strong `'ผ่านเต็ม 2/2 คะแนน'`, text `'NWC และ Cash Ratio อยู่ในเกณฑ์'`
  - `tpsChartSpecs: one chart per unit` — p3 มี 5 spec (บาท/ครั้ง, บาท/AdjRW, %, คะแนน, หน่วยว่าง); spec % labels `['1.3.1.3 LC ค่าแรงบุคลากร', '1.3.3.1 อัตราครองเตียง']` เกณฑ์ `[49.09, 80]`; spec คะแนน ไม่มี series เกณฑ์; ov spec data คะแนนได้ `[1, 1.5, 1, 1, 2, 2, 1]`
  - `tpsBodyHtml: grade C, criteria table, no fallback numbers` — มี 'C พอใช้' และ 'คะแนน 9.5 / 15', แถว C มี `aria-current="true"` และ '← 9.5 คะแนน'; summary ว่าง → ไทล์เกรดมีค่า '—', ไม่มีแถว `aria-current` และไม่มี '/ 15'; state nodata → 'ยังไม่มีข้อมูล'; error → ข้อความ error
  - `tpsBodyHtml: sheet text is escaped` — ชื่อ หน่วย เกณฑ์ ผล `period` `warnings` = `'<img src=x onerror=alert(1)>'` → ไม่มี `<img` ใน HTML ทุกแท็บ
  - `specHasData` ใน parts.js: ref-only → false; doughnut ใช้ `values`; `pfSpecHasData === specHasData`
  - nav/icons: FKPI live มี 3 ลิงก์ (`#/fkpi`, `#/fkpi/risk`, `#/fkpi/unitcost`); icons.test สแกน `web/js/fkpi/`; ปรับตัวเลขนับใน nav.test ที่เปลี่ยนเพราะ FKPI live
- [ ] **Step 2: รันให้เห็นว่าล้มเหลว** — `node --test tests/web/fkpi-tps.test.js` → FAIL
- [ ] **Step 3: เขียนโค้ดตาม Interfaces**
- [ ] **Step 4: `npm test`** → ผ่านทั้งหมด
- [ ] **Step 5: Commit** — `git commit -m "feat(fkpi): TPS page, shared FKPI page helper and the FKPI menu"`

### Task 4: หน้า Risk Score (`#/fkpi/risk`)

**Files:**
- Create: `web/js/fkpi/risk.js`, `web/js/views/fkpi-risk.js`, `tests/web/fkpi-risk.test.js`
- Modify: `web/js/app.js`

**Interfaces:**
- Consumes: `RiskOut` (Task 1); `mountFkpi`, `drawSpecs`, `common.js` (Task 3); `fmtM` (fin/model.js)
- Produces (`web/js/fkpi/risk.js`, บริสุทธิ์):
  - `RISK_TABS` = ov 'ภาพรวม', liq 'Liquidity Ratios', nwc 'NWC & เงินบำรุง', ebitda 'EBITDA & NI', year 'แนวโน้มรายปี'; `riskTabOf(query)`
  - `RISK_LABELS = ['', 'ดีมาก', 'ดี', 'พอใช้', 'เสี่ยง', 'เสี่ยงสูง', 'วิกฤต']`; `RISK_BENCH = { currentRatio: 1.5, quickRatio: 1.0, cashRatio: 0.8 }`; `RISK_COLORS = ['', '#10b981', '#84cc16', '#f59e0b', '#f97316', '#ef4444', '#7c3aed']`; `riskSt(score)` ≤ 2 ok, 3 warn, ≥ 4 bad, `null` none
  - `riskTiles(r)` → 6 ไทล์จากแถว `r.latest ?? แถวสุดท้ายของ monthly` (เดือน = `month`):
    1. `{ icon:'shield-check', label:'Risk Score ล่าสุด (' + month + ')', value: score + ' / 6', sub:'ระดับ ' + score + ' = ' + RISK_LABELS[score], st: riskSt }` (ไม่มีคะแนน → value '—', sub '', st none)
    2–4. `'Current Ratio (' + month + ')'` / `'Quick Ratio (…)'` / `'Cash Ratio (…)'`, icon 'percent', value `fmtVal(v) + ' เท่า'`, sub `'ค่ากลาง ' + bench.toFixed(1) + ' · ' + (v >= bench ? 'ผ่านเกณฑ์' : 'ต่ำกว่าเกณฑ์')`, st ok / warn (`null` → '—', none)
    5. `'NWC (' + month + ')'`, icon 'wallet', value `fmtM(v) + ' ลบ.'`, sub 'เป็นบวก' / 'ติดลบ', st ok / bad (≥ 0 คือบวก)
    6. `'เงินบำรุงคงเหลือสุทธิ (' + month + ')'`, icon 'banknote', แบบเดียวกับข้อ 5
  - `riskInsight(r, tab)`: ov → เดือนที่มีคะแนน ถ้าคะแนนเท่ากันทุกเดือน `{ strong:'Risk Score ระดับ ' + s + ' ทุกเดือน', text: first + '–' + last }` ไม่งั้น `{ strong:'Risk Score ' + first + '–' + last, text: 'm=s' คั่น ', ' }`, tone good เมื่อคะแนนสูงสุด ≤ 2 ไม่งั้น warn; liq → สามประโยคคั่น ' · ' ต่อ ratio: (bench แสดงด้วย `toFixed(1)`) ต่ำกว่าเกณฑ์ทุกเดือน `'<ชื่อ> ต่ำกว่าค่ากลาง <bench> ทุกเดือน'`, บางเดือน `'<ชื่อ> ต่ำกว่าค่ากลาง <bench> <k> จาก <n> เดือน'`, ไม่มี `'<ชื่อ> ผ่านเกณฑ์ทุกเดือน'` (strong 'สภาพคล่องเทียบค่ากลาง', tone good เมื่อผ่านทุกเดือนทั้งสามตัว); แท็บอื่น → `null`
  - `riskChartSpecs(r, tab)`: ov → `risk_monthly` (bar, เดือน, คะแนน, `colors` ตาม `RISK_COLORS`, `options: { yMax: 6 }`) และ `risk_yearly` (bar จาก `annual`, ป้ายปีเป็นสตริง) เฉพาะเมื่อ `annual` มีแถว; liq → `risk_ratios` (line: Current `INDIGO`, Quick `GREEN`, Cash `'#f97316'` + เส้นเกณฑ์ `ref: true, dash: [5, 4]` 'ค่ากลาง CR 1.5' / 'ค่ากลาง QR 1.0' / 'ค่ากลาง Cash 0.8'); nwc → `risk_nwc` และ `risk_netcash` (bar, `colors` GREEN เมื่อ ≥ 0 ไม่งั้น RED); ebitda → `risk_ebitda` (bar สองชุด 'EBITDA' GREEN, 'Ni+Dep' INDIGO); year → `risk_yrRatio` (line สามชุดจาก `annual`) เฉพาะเมื่อ `annual` มีแถว
- `web/js/views/fkpi-risk.js`: `export function riskBodyHtml(r, tab, fy)` + `mount` (section 'risk', route 'fkpi/risk', title 'Risk Score'); ov = ไทล์ 6 ใบ + insight + การ์ดกราฟ (spec ที่ไม่มี → `emptyCard` 'Risk Score รายปี'); route `fkpi/risk` ใน app.js
- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/fkpi-risk.test.js` (`G.riskParse_(riskSource())`):
  - `riskTiles: latest scored month` — ไทล์แรก `{ label:'Risk Score ล่าสุด (ธ.ค.69)', value:'3 / 6', sub:'ระดับ 3 = พอใช้', st:'warn' }`; Current `'1.06 เท่า'` st warn sub `'ค่ากลาง 1.5 · ต่ำกว่าเกณฑ์'`; NWC `'7.53 ลบ.'` ok 'เป็นบวก'; เงินบำรุง `'-62.83 ลบ.'` bad 'ติดลบ'
  - `riskInsight: monthly scores and liquidity` — ov strong `'Risk Score ต.ค.69–ธ.ค.69'` text `'ต.ค.69=3, พ.ย.69=4, ธ.ค.69=3'` tone warn; คะแนน 2 ทุกเดือน → strong `'Risk Score ระดับ 2 ทุกเดือน'` tone good; liq text มี `'Current Ratio ต่ำกว่าค่ากลาง 1.5 ทุกเดือน'`, `'Quick Ratio ต่ำกว่าค่ากลาง 1.0 ทุกเดือน'` และ `'Cash Ratio ต่ำกว่าค่ากลาง 0.8 ทุกเดือน'`
  - `riskChartSpecs: colours by level and sign, no annual means no yearly chart` — `risk_monthly.series[0].colors` = `['#f59e0b', '#f97316', '#f59e0b']`; `risk_netcash` สีแดงทั้งหมด, `risk_nwc` = `[GREEN, RED, GREEN]`; ตัด `annual` → ไม่มี `risk_yearly` และแท็บ year ไม่มี spec
  - `riskBodyHtml: escaping and empty states` — `month`/`period`/`warnings` ที่เป็น `<img …>` ไม่หลุด; nodata → 'ยังไม่มีข้อมูล'; ov ไม่มี annual → การ์ด 'Risk Score รายปี' ขึ้น 'ยังไม่มีข้อมูล'
- [ ] **Step 2: รันให้เห็นว่าล้มเหลว** → FAIL
- [ ] **Step 3: เขียนโค้ด**
- [ ] **Step 4: `npm test`** → ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(fkpi): Risk Score page"`

### Task 5: หน้า Unit Cost (`#/fkpi/unitcost`)

**Files:**
- Create: `web/js/fkpi/unitcost.js`, `web/js/views/fkpi-unitcost.js`, `tests/web/fkpi-unitcost.test.js`
- Modify: `web/js/app.js`

**Interfaces:**
- Consumes: `UcOut` (Task 1); `mountFkpi`, `drawSpecs`, `common.js` (Task 3)
- Produces (`web/js/fkpi/unitcost.js`, บริสุทธิ์):
  - `UC_TABS` = ov 'ภาพรวม', prov 'เทียบในจังหวัด', zone 'เทียบทั้งเขต', sum 'สรุป'; `ucTabOf(query)`
  - `ucDerived(u)` → `{ own, opdPass, ipdPass, opdPct, ipdPct, rank, rankN, rankText, province }`: pass = `cost <= mean` (ตัวใดเป็น `null` → `null`); pct = `Math.round((cost - mean) / mean * 1000) / 10` (mean ไม่เป็นบวก → `null`); อันดับ IPD = ตำแหน่งของแถว `isOwn` เมื่อเรียงแถวที่มี `ipdCost` จากน้อยไปมาก (เท่ากันคงลำดับเดิม), `rankN` = จำนวนแถวนั้น, `rankText` = อันดับ 1 → `'อันดับ 1/' + N + ' (ต่ำสุด)'` อื่น ๆ → `'อันดับ ' + r + '/' + N` (ไม่มี ipdCost → `null` และ ''); `province` = แถวที่ `province === own.province` (จังหวัดว่าง → `[own]`)
  - `ucTiles(u)` → 4 ไทล์: `{ icon:'calculator', label:'OPD Unit Cost', value: fmtInt(opdCost) + ' บาท/ครั้ง', sub: mean ? 'Mean+1SD ' + fmtInt(mean) + (opdPass === false ? ' · เกิน ' + opdPct + '%' : '') : 'ไม่มีค่า Mean+1SD', st: opdPass ? 'ok' : opdPass === false ? 'warn' : 'none' }`; IPD แบบเดียวกัน หน่วย 'บาท/AdjRW' และต่อท้าย `' · ' + rankText` เมื่อมี; ไทล์ 'ผลประเมิน OPD' / 'ผลประเมิน IPD' (icon 'check-circle') value 'ผ่าน' / 'ไม่ผ่าน' / '—', sub 'OPD ≤ Mean+1SD' / 'OPD เกิน Mean+1SD' / '', st ok / bad / none
  - `ucInsights(u)` → สองรายการ: OPD ผ่าน → `{ tone:'good', strong:'OPD Unit Cost ' + X + ' บาท/ครั้ง', text:'ผ่านเกณฑ์ ต่ำกว่า Mean+1SD (' + M + ')' }`; ไม่ผ่าน → `{ tone:'warn', strong: เดียวกัน, text:'สูงกว่า Mean+1SD (' + M + ') เกิน ' + p + '%' }`; IPD ใช้ `ipdPass` (ไม่ใช้อันดับ) ข้อความแบบเดียวกันหน่วย 'บาท/AdjRW' ต่อท้าย `' · ' + rankText`; pass เป็น `null` → ไม่มีรายการนั้น
  - `ucSummary(u)` → `{ good, warn }`: good = (rank ≤ 3 → `'IPD Unit Cost ' + rankText`), (ipdPass → `'IPD ' + X + ' ต่ำกว่า Mean+1SD ' + M`), (opdPass → `'OPD ผ่านเกณฑ์ Mean+1SD'`); warn = (opdPass === false → `'OPD ' + X + ' เกิน Mean+1SD (' + M + ')'`), (ipdPass === false → แบบเดียวกัน IPD); good ว่าง → `['ไม่มีข้อมูล']`, warn ว่าง → `['ผ่านเกณฑ์ทั้งหมด']`
  - `ucChartSpecs(u, tab)`: prov → `uc_opdProv` และ `uc_ipdProv` (bar, ป้าย = ชื่อ + `' ★'` สำหรับแถวเรา, `colors` INDIGO สำหรับแถวเรา OTHER สำหรับแถวอื่น, เส้น `{ label:'Mean+1SD ' + fmtInt(mean), data: ค่าเดียวทุกป้าย, color: AMBER, line: true, ref: true }` เมื่อ mean มีค่า); zone → `uc_opdZone` (ทุกแถวที่มี opdCost เรียงมากไปน้อย) และ `uc_ipdZone` (เรียงน้อยไปมาก) สีและเส้นแบบเดียวกัน; ov และ sum → `{}`
- `web/js/views/fkpi-unitcost.js`: `export function ucBodyHtml(u, tab, fy)` + `mount` (section 'uc', route 'fkpi/unitcost', title 'Unit Cost'); หัวการ์ดใช้ชื่อจาก `own.name`; ov = ไทล์ + insights; prov/zone = การ์ดกราฟ; sum = สองการ์ด 'จุดแข็ง' / 'ต้องติดตาม' เป็นรายการ `<ul>`; route `fkpi/unitcost` ใน app.js
- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/fkpi-unitcost.test.js` (`G.ucParse_(ucSource(), '11069', 'เสลภูมิ')`):
  - `ucDerived: pass, percent and IPD rank` — `opdPass === false`, `opdPct === 2.8`, `ipdPass === true`, `ipdPct === -33.4`, `rank === 1`, `rankN === 4`, `rankText === 'อันดับ 1/4 (ต่ำสุด)'`, province 3 แถว; แถวเราพบด้วยชื่อ (รหัสว่าง) อันดับยังเป็น 1 (ไม่ใช่ 0)
  - `ucTiles: legacy tile wording` — OPD `{ value:'1,038 บาท/ครั้ง', sub:'Mean+1SD 1,010 · เกิน 2.8%', st:'warn' }`; IPD value `'10,743 บาท/AdjRW'` sub `'Mean+1SD 16,120 · อันดับ 1/4 (ต่ำสุด)'` st ok; ผลประเมิน OPD 'ไม่ผ่าน' bad; Mean ว่าง → sub 'ไม่มีค่า Mean+1SD' และผลประเมิน '—'
  - `ucSummary: strengths and concerns` — good `['IPD Unit Cost อันดับ 1/4 (ต่ำสุด)', 'IPD 10,743 ต่ำกว่า Mean+1SD 16,120']`, warn `['OPD 1,038 เกิน Mean+1SD (1,010)']`
  - `ucChartSpecs: province from column A, zone order` — `uc_opdProv.labels` = `['รพ.เสลภูมิ ★', 'รพ.ทดสอบเหนือ', 'รพ.ทดสอบใต้']`; `uc_opdZone.labels` = `['รพ.ทดสอบเหนือ', 'รพ.ทดสอบใต้', 'รพ.เสลภูมิ ★', 'รพ.ทดสอบตะวันออก']`; `uc_ipdZone.series[0].data` = `[10743, 13667, 16097, 16628]`; Mean ว่าง → ไม่มี series `line`
  - `ucBodyHtml: escaping and empty states` — ชื่อ/จังหวัดโรงพยาบาลที่เป็น `<img …>` ไม่หลุดในหัวการ์ดและรายการสรุป; nodata → 'ยังไม่มีข้อมูล'; ไม่มีเลข 1010/16120 เมื่อ Mean ว่าง
- [ ] **Step 2: รันให้เห็นว่าล้มเหลว** → FAIL
- [ ] **Step 3: เขียนโค้ด**
- [ ] **Step 4: `npm test`** → ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(fkpi): Unit Cost page"`

### Task 6: ข้อมูลจำลองสำหรับ dev, คู่มือ 09 และการลองรันจริง

**Files:**
- Modify: `scripts/dev-data.mjs`, `README.md`, `docs/setup/08-FIN.md`
- Create: `docs/setup/09-FKPI.md`, `tests/web/dev-data-fkpi.test.js`

**Interfaces:**
- Consumes: `makeD70Upstream({ seed })` เดิม; `d70Load_`, `erp.fkpi`, การ์ด FKPI (Task 2)
- Produces: `makeD70Upstream` คืนเพิ่ม `tps` `risk` `uc` สังเคราะห์ (ตัวเลขจาก `seed`, `fy: 2570`, ปีเดียวกับ `fin`): `tps` ตัวชี้วัดครบ 7 หมวดตามรหัสใน Task 1 คะแนนเต็มรวม 15 (มีแถวหัวข้อ `1.3.1` `1.3.3` และตัวที่ไม่คิดคะแนนอย่างน้อยหนึ่งตัว) โดย `summary.totalScore` = ผลรวมคะแนนจริง, `totalMax` = 15, `grade` ตามตาราง `TPS_GRADE_ROWS`; `risk` 6 เดือนที่กรอกแล้วตามป้ายเดือนของ `D70_LABELS` + 6 เดือนที่ยังเป็น 0 + `annual` 2562–2569; `uc` 15 โรงพยาบาล (แถวเรา `B: '11069'`, `C: 'รพ.เสลภูมิ'`, `A: 'ร้อยเอ็ด'`; ที่เหลือรหัส `9xxxx` ชื่อ 'รพ.ทดสอบ <n>' สองจังหวัด)
- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/dev-data-fkpi.test.js`: ผ่าน `makeLegacyFetch({ d70Url })` + `G.handle_({ action:'erp.fkpi', fy: 2570 })` → สามส่วน state ok; `tps.summary.totalScore` เท่ากับผลรวม `cats[].score`; เกรดตรงตาราง; `risk.monthly.length === 6` และ `latest.month === 'มี.ค.70'`; `uc.own.code === '11069'` และ `uc.hospitals.length === 15`; seed เดิมได้ผลเดิม
- [ ] **Step 2: รันให้เห็นว่าล้มเหลว** → FAIL
- [ ] **Step 3: เขียน generator** ใน `scripts/dev-data.mjs`
- [ ] **Step 4: เขียนคู่มือ `docs/setup/09-FKPI.md`** (สำหรับเจ้าหน้าที่ ไม่ใช่นักพัฒนา, รูปแบบคู่มือ 08): ข้อควรรู้ (ไม่ต้องตั้งค่าเพิ่ม ใช้ DATA70 เดิม, ข้อมูลเป็นของปีงบที่ชีตตั้ง, ไม่มีตัวเลขสำรอง, แคช 5 นาที, ระบบไม่เรียกแหล่งสำรองเดิม); ขั้น 0 เผยแพร่เวอร์ชันใหม่; ขั้น 1 ตารางตรวจรับสามชุด (TPS: เกรด คะแนนรวม คะแนนรายหมวด 7 แถว ค่าตัวชี้วัดทุกแท็บย่อย; Risk: ไทล์ 6 ใบ คะแนนรายเดือน ratio รายเดือน; Unit Cost: ไทล์ 4 ใบ อันดับ IPD ผลประเมิน) พร้อมบอกสิ่งที่ **ไม่ต้องเทียบ** เพราะตัดไป (เรดาร์, กราฟกระจาย, การเทียบ Q4/Q1, แท็บ "ข้อมูลการเงิน" ของ TPS, ข้อความสรุปตัวอย่างที่ไม่เปลี่ยนตามข้อมูล, ตัวเลขที่แท็บเดิมขึ้นเมื่อโหลดไม่ได้) และข้อต่างที่ตั้งใจ (ระดับ 3 ใช้คำ "พอใช้", "ล่าสุด" คือเดือนสุดท้ายที่มีคะแนน, เทียบในจังหวัดใช้คอลัมน์จังหวัดของแถวเรา, กราฟเกณฑ์ใช้ค่าจากคอลัมน์เกณฑ์ของชีต); คำถามที่ควรถามเจ้าของชีต (ช่วงคะแนนเกรดที่ 9 และ 7.5, Mean+1SD เป็นของจังหวัดหรือเขต, ข้อมูล Unit Cost เป็นรายไตรมาสหรือสะสม); "ถ้าเกิดปัญหา" (แถบปีงบไม่ตรง, ขึ้น error เฉพาะหน้าเดียว, ล้างแคชด้วย `clearUpstreamCacheD70`)
- [ ] **Step 5: แก้คู่มือ 08 (T5 M4 แผน 6):** ประโยค "HUB_KEY เดียวกัน" ให้บอกว่าใช้ได้เมื่อสคริปต์เรียกเก็บถูกล็อกไว้แล้วเท่านั้น และเพิ่มข้อควรระวังเรื่อง `doPost` แบบคู่มือ 07; README เพิ่มบรรทัดคู่มือ 09
- [ ] **Step 6: `npm test`** → ผ่านทั้งหมด
- [ ] **Step 7: ลองรันจริง** — ตรวจว่าพอร์ต 5178 ว่าง แล้ว `PORT=5178 node scripts/dev-server.mjs` (เบื้องหลัง), เรียก `erp.fkpi` (fy 2570) และ `home.summary` ผ่าน HTTP → สามส่วน ok และการ์ด FKPI มี badge เกรด; หยุดเฉพาะโปรเซสที่ตัวเองเปิด; บันทึกผลใน report
- [ ] **Step 8: Commit** — `git commit -m "docs(fkpi): dev data, setup guide 09 and the guide 08 HUB_KEY note"`

---

## คำตัดสินที่ใช้ในแผนนี้ (ผู้ควบคุม)

- DATA70 อย่างเดียว ไม่เรียก `TPS__WEB_APP_URL`, `GS_WEB_APP_URL?action=risk`, gviz และ `UC_WEBAPP_URL` (spec 7.6 บรรยายลำดับการโหลดเดิมว่า d70 → GAS → gviz) — เหตุผล: แบบเดียวกับแผน 6, แหล่งสำรองตรวจปีงบไม่ได้ (gviz ไม่มี `fy`, ตัดหัวด้วยตำแหน่งตายตัว, ค่าว่างกลายเป็น 0), DATA70 คือแหล่งแรกของระบบเดิมและอ่านชีตชุดเดียวกัน — ถ้าผิด: เมื่อ DATA70 เสียแต่เว็บแอปเดิมยังใช้ได้ IRC จะขึ้น error ขณะระบบเดิมสลับแหล่งได้ เพิ่มแหล่งสำรองที่มี `fy` ได้ในงานเล็กภายหลัง
- `erp.fkpi` สิทธิ์ `view.summary` (แบบ `erp.fin`; ข้อมูลระดับโรงพยาบาล ไม่มีรายบุคคล; ชื่อโรงพยาบาลอื่นในชีต Unit Cost เป็นหน่วยงาน) — ถ้าผิด: ผู้ไม่ล็อกอินเห็นต้นทุนเปรียบเทียบที่หน้าเดิมเปิดไว้อยู่แล้ว
- หมวด TPS จากรหัสเท่านั้น (เลิกเดาจากชื่อ) — ถ้าผิด: ตัวชี้วัดที่รหัสนอกแบบหายจากหน้า (คู่มือ 09 ให้ตรวจจำนวนตัวชี้วัด)
- เกรดและคะแนนรวมอ่านจาก `summary` เท่านั้น ไม่คำนวณเอง ไม่มีค่าเริ่ม; ตารางช่วงคะแนนแสดงตามข้อความเดิม (รวมช่วงที่ขัดกันที่ 9 และ 7.5) และไฮไลต์ตามเกรดจากต้นทาง — ถ้าผิด: ตารางต้องแก้ข้อความเมื่อเจ้าของชีตยืนยันช่วงจริง
- แท็บย่อยใช้กราฟ "ค่าจริงเทียบเกณฑ์" หนึ่งกราฟต่อหน่วย สีตามคะแนนจากต้นทาง แทนกราฟเฉพาะตัวที่ฝังเกณฑ์ (180/60/±5) — ถ้าผิด: รูปกราฟต่างจากเดิม ตัวเลขเท่าเดิม
- ตัดเรดาร์ TPS (ซ้ำกับกราฟแท่งคะแนน), เรดาร์ Unit Cost (ปนแกนต้นทุนกับปริมาณ), กราฟกระจาย, แท็บ "ข้อมูลการเงิน" ของ TPS (ตัวเลขชุดเดียวกับหน้า Risk และกรองด้วยคำ 'ni' ผิด), กราฟ `risk_yrRisk` (ซ้ำ), การเทียบ Q4 (ค่าฝังในโค้ด) — ถ้าผิด: เพิ่มกลับเป็นงานเล็ก
- Risk ระดับ 3 ใช้คำ "พอใช้" ตาม `getRiskLabel`; สีไม่ผ่านของ ratio ทั้งสามเป็น warn เท่ากัน; กราฟเงินบำรุงมีสีตามเครื่องหมาย — ถ้าผิด: เปลี่ยนคำ/สี
- Unit Cost: ค่าว่างเป็น `null` (ไม่ใช่ 0 ที่ทำให้ "ผ่าน" ผิด ๆ), เทียบในจังหวัดตามคอลัมน์ A ของแถวเรา, อันดับนับจากแถวเราเสมอ, ข้อความ IPD ใช้ผลผ่าน/ไม่ผ่าน ไม่ใช่อันดับ, ตัด "AdjRW = n" และ "ทบทวน DRG/ICD coding" ออกจากสรุป (ไม่ใช่ผลการทดสอบเกณฑ์) — ถ้าผิด: ข้อความสรุปต่างจากเดิม
- ตรวจ cache ด้วยการมีครบห้าส่วนแทนการเปลี่ยนชื่อคีย์ (คำสั่งล้างแคช `clearUpstreamCacheD70` เดิมใช้ต่อได้) — ถ้าผิด: ไม่มี
- พักต่อ: แผน 6 T1 M4 (แยก `finParse_`; พฤติกรรมตรึงด้วยเทสต์แล้ว ไม่คุ้มการแก้), m4 (อาร์เรย์กราฟ FIN ที่ยังไม่มีผู้ใช้ รอแผน EXEC), T3 M6/M8 (ชื่อเทสต์และ nit)
