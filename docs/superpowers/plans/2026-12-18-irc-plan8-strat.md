# แผน 8 (STRAT): ย้ายโมดูลแผนยุทธศาสตร์ (KPI ยุทธศาสตร์ และแผนงบ/โครงการ ของ Super-ERP)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ย้ายแท็บ `erp-kpi` (KPI ยุทธศาสตร์ 5 ยุทธศาสตร์) และ `overview` (แผนงบประมาณ/โครงการ รวมการดูไฟล์ CSV) ของ Super-ERP เข้า IRC เป็นโมดูล STRAT สองหน้า พร้อมการ์ดหน้าแรก (ป้าย "% KPI ผ่าน", ตัวเลข "KPI ผ่าน x/N" และ "งบใช้ไป %") โดยข้อมูลผ่าน IRC Hub และไม่มีตัวเลขสมมติ

**Architecture:** upstream ใหม่ `KPI` (เว็บแอป KPI70 ของระบบเดิม `?action=kpi&fy=`) คืนสองบล็อก `kpi` และ `budget` ในการเรียกครั้งเดียว ตัวโหลด `stratLoad_` ใน `gas/src/Strat.js` แปลงด้วยฟังก์ชันบริสุทธิ์สองตัว เก็บผลที่ตัดแล้วใน cache คีย์ `up:KPI:<fy>` action `erp.kpi` และ `erp.budget` คืนคนละบล็อก (ชื่อผู้รับผิดชอบส่งเฉพาะผู้ที่ล็อกอิน) สถานะผ่าน/ไม่ผ่านของ KPI คำนวณที่หลังบ้านที่เดียว หน้าเว็บสองหน้าใช้ตัวโหลดร่วม `web/js/strat/page.js` ตรรกะแสดงผลเป็นฟังก์ชันบริสุทธิ์ใน `web/js/strat/` การดูไฟล์ CSV ทำในเบราว์เซอร์เท่านั้น ไม่ส่งไฟล์ไปที่ใด

**Tech Stack:** Google Apps Script (V8), Node 22 `node --test`, ES modules ไม่มี build, Chart.js 4.4.7 (ผ่าน `web/js/ui/charts.js` และ `drawSpecs` ของ `web/js/fkpi/page.js`), ไอคอนใน `web/js/icons.js`

**Spec:** `docs/specs/2026-12-15-irc-phase1-design.md` — หัวข้อ 2 (ห้ามตัวเลขสมมติ), 6 (สิทธิ์), 7.2 (การ์ด STRAT: ป้าย "% KPI ผ่าน", ตัวเลข "KPI ผ่าน x/82 / งบใช้ไป %"), 7.6 (Super-ERP: "KPI 82 ตัว 5 ยุทธศาสตร์", "แผนงบ/โครงการ (มีอัปโหลด CSV)", ตัดตัวเลขสำรอง, แก้แท็ก `<t id="projectTable"` และ `id="projectModal"` ซ้ำ, cache 5–10 นาที, ตารางแหล่งข้อมูลแถว `KPI_WEB_APP_URL`), 9 (`erp.kpi`), 10, 11; หน้าตา: `docs/superpowers/specs/2026-12-16-irc-smarttb-look-design.md`. แผนที่ระบบเดิม (สรุปจากโค้ดในช่วงบรรทัดที่อนุญาต): `C:/Users/user/AppData/Local/Temp/claude/s/475796561577/scratchpad/plan8-strat-map.md`

**ขอบเขต:** STRAT สองหน้า (`#/strat` KPI, `#/strat/budget` แผนงบ/โครงการ) + การ์ดหน้าแรก + การดูไฟล์ CSV ในเบราว์เซอร์ + ข้อมูลจำลอง + คู่มือ 10

**นอกขอบเขต (คำตัดสิน ดูท้ายแผน):** แหล่ง `GS_WEB_APP_URL?action=all` และ gviz, ชุด KPI ปี 2569 ที่ฝังในโค้ด (`kpiData`, `scoringCriteria`, คะแนนถ่วงน้ำหนัก), ข้อมูลตัวอย่าง `MOCK_CSV` และ `realProjects`, การบันทึกไฟล์ CSV เข้าระบบ, การ์ดภาพรวม EXEC (แผน 9)

## Global Constraints

- ไม่มี build step; CDN ปักรุ่นเท่านั้น (Chart.js 4.4.7 เดิม); UI ภาษาไทย วันที่ พ.ศ.; path relative ใน `web/`; เบราว์เซอร์เรียกได้เฉพาะ IRC Hub + CDN (spec 9)
- ไอคอน: ใช้ชื่อที่มีใน `web/js/icons.js` เท่านั้น (เทสต์ `tests/web/icons.test.js` ต้องสแกน `web/js/strat/` เพิ่ม); ชื่อที่ใช้ได้ในแผนนี้: target, folder, banknote, wallet, percent, check-circle, x-circle, alert-triangle, clock, list-checks, upload, bar-chart, line-chart, search, table, calendar-check, file-text, users, rotate-ccw; ชื่อที่ **ไม่มี**: pie-chart, folder-open, file-up, file-spreadsheet, layout-list, list, info, hourglass, x, trending-up, layers, dollar-sign; HTML ที่ใส่หลัง mount ต้องเรียก `createIcons(root)`
- ห้ามแสดง 0 หรือเลขสมมติระหว่างโหลด; ไม่มีข้อมูล → "ยังไม่มีข้อมูล"; **ตัดตัวเลขสำรองของระบบเดิมทั้งหมด**: `kpiData` (ชุด 2569), `scoringCriteria` + `calculateScore` + ไทล์ "คะแนนเฉลี่ยถ่วงน้ำหนัก" + `weight`, หัวข้อ "ปีงบประมาณ 2569" และตัวเลือกเดือน `ต.ค. 68`…`ก.ย. 69` ที่ฝัง, เลข 82 ตายตัว (ใช้จำนวนจริง N), ข้อความ "ยังแสดง KPI ปี 2569 ชุดเดิม", `MOCK_CSV` (โหลดตอนเปิดหน้า), `realProjects`; ทุกการตรวจสิทธิ์อยู่หลังบ้าน (`actionTable_` + `requireCap_`)
- **กติกาแสดงผล** ของระบบเดิมใช้ต่อได้ (ไม่ใช่ตัวเลขสำรอง): ชื่อยุทธศาสตร์ 1 `PP&P Excellence` / 2 `Service Excellence` / 3 `People Excellence` / 4 `Governance Excellence` / 5 `Health Economic`; สียุทธศาสตร์ `#6366f1 #10b981 #f97316 #ec4899 #8b5cf6`; สีผล ผ่าน `#10b981` ไม่ผ่าน `#f43f5e` รอข้อมูล `#64748b`; กติกา `isPassed` (`> < >= <=` แล้วค่อย `lowerIsBetter`); "ล่าสุด" = เดือนสุดท้ายที่มีค่าของแต่ละ KPI; `projectType === 'ในแผน'` แยกในแผน/นอกแผน; ตำแหน่งคอลัมน์ CSV เดิม
- รูปแบบคำตอบ/รหัส error 7 ตัวตามแผน 1; `gas/src`: top level มีแค่ `function` และ `const` แบบ literal, helper ลงท้าย `_`, ชื่อห้ามซ้ำข้ามไฟล์; แตะ Google เฉพาะใน Services/Store/Main/Setup
- **ตัดตามรายการฟิลด์เสมอ:** คำตอบและ cache มีแค่อ็อบเจ็กต์ที่หลังบ้านสร้าง (`KpiOut`, `BudgetOut` ใน Task 1); ส่วนดิบ (`kpi.items`, `kpiMonthly`, `budget.projects`, `totalBudget` ฯลฯ, `weight`) ห้ามถึงเบราว์เซอร์และห้ามเข้า cache; ข้อความจากชีตเป็นสตริงตัดที่ 200 ตัวอักษรด้วย `billStr_`
- ข้อความ error จากระบบเดิมห้ามส่งต่อถึงผู้ใช้: หน้า HTML/`{error:'forbidden'}` → `UPSTREAM_DENIED`; อื่น ๆ → ข้อความไทยคงที่ (`kpi.error` `budget.error` และข้อความ error ของต้นทางไม่ถูกส่งต่อ)
- ทุกข้อความจากชีตหรือไฟล์ (ชื่อ/รหัส/เป้าหมาย/หน่วย/ผู้รับผิดชอบ KPI, ชื่อเดือน, `warnings`, ชื่อ/ยุทธศาสตร์/ผู้รับผิดชอบ/ประเภท/สถานะโครงการ, ทุกช่องของ CSV) ต้องผ่าน `html`/`esc` รวมตัวเลือกใน dropdown และ modal (ระบบเดิมใส่ลง `innerHTML` ตรง ๆ); label ในกราฟ (canvas) ไม่ต้อง escape
- ตัวเลข: ค่าจากชีตผ่าน `fkpiNum_` (แผน 7) เป็นเลข finite ปัด 2 ตำแหน่ง หรือ `null`; ค่าที่คำนวณไม่ได้เป็น `null` ไม่ใช่ 0
- **ชื่อผู้รับผิดชอบ** (`owner` ของ KPI, `responsible` ของโครงการ) เป็นชื่อบุคลากร: `erp.kpi`/`erp.budget` ส่งให้เฉพาะผู้มีสิทธิ์ `view.reports` (ล็อกอินแล้ว) ผู้ไม่ล็อกอินได้ `null` และ `namesHidden: true`; ห้ามอยู่ใน AUDIT, log หรือข้อความ error
- cache: ผลที่ตัดแล้ว `CONFIG.UPSTREAM_TTL_SEC` คีย์ `up:KPI:<fy>`; ความล้มเหลวระดับการเรียกห้าม cache; สถานะระดับบล็อก (`nodata`/`error`) cache ได้
- ไฟล์ CSV: อ่านในเบราว์เซอร์เท่านั้น (`file.text()`), ไม่ส่งถึง IRC Hub, ไม่บันทึก, ไม่ log เนื้อหา; ไม่เกิน 2 MB; ชื่อลงท้าย `.csv` (ไม่สนตัวพิมพ์)
- fixture/dev data สังเคราะห์ทั้งหมด (ชื่อ "ตัวชี้วัดทดสอบ…", "โครงการทดสอบ…", ผู้รับผิดชอบ "ผู้รับผิดชอบ ทดสอบ n" หรือ "กลุ่มงานทดสอบ n"); CSV ในเทสต์เป็นสตริงในไฟล์ `.js`; ห้าม commit `.xlsx/.xls/.csv/.pdf/.docx`, `data-private/`, โฟลเดอร์ระบบเดิม 5 โฟลเดอร์
- ผู้ทำงานอ่านไฟล์ระบบเดิมได้เฉพาะ `C:/Projects/Intelligence Revenue Center/Super-ERP-main (2)/Super-ERP-main/index.html` **บรรทัด 1477–1585, 2516–2645, 2693–3280, 3345–3450, 3639–3723, 3724–3800, 5003–5099, 5101–5226** (อ่านอย่างเดียว; ผู้ควบคุมตรวจแล้ว: ไม่มีเลข 13 หลัก ไม่มีคีย์/ID ไม่มีเบอร์โทร ไม่มีคำนำหน้าชื่อ — ส่วนอื่นของไฟล์ เช่น `MOCK_CSV` `kpiData` `realProjects` มีชื่อบุคคล ห้ามเปิด) และแผนที่ข้างบน; ห้ามคัด URL/ID ของ deployment หรือชีตจากไฟล์เดิม (URL ของ `KPI` เอาจากตารางแหล่งข้อมูลใน spec 7.6 แถว `KPI_WEB_APP_URL` เท่านั้น); ห้ามแก้หรือ commit; ห้ามแตะ `data-private/`
- ตัวเลขตรวจรับ (spec 11): สองหน้า STRAT ต้องตรงกับแท็บ KPI ยุทธศาสตร์และแผนงบประมาณเดิมของปีงบ 2570 — ผู้ใช้ตรวจหลัง deploy (คู่มือ 10)
- พอร์ต dev server ของแผนนี้: **5179** (5173 เป็นของโปรแกรมอื่น)

## Review Focus

1. KPI ที่เป้าหมายว่าง (`null` หรือ `''`) แต่มีผลงาน → "ยังไม่กำหนดเป้า" ไม่ใช่ผ่าน/ไม่ผ่าน; ผลงานว่าง → "รอข้อมูล"; เดือนหลังว่างแต่เดือนก่อนมีค่า → "ล่าสุด" ใช้เดือนก่อน; เป้า `'60'` เป็นสตริง → เทียบเป็นเลข (Task 1, 3)
2. ต้นทางตอบ `fiscalYear` คนละปีกับที่ขอ → หน้าเว็บขึ้น "ข้อมูลที่ได้เป็นของปีงบ X" และการ์ดหน้าแรกเป็น `nodata` (Task 2, 3, 4)
3. ผู้ไม่ล็อกอินเรียก `erp.kpi`/`erp.budget` → ไม่มีชื่อผู้รับผิดชอบในคำตอบ (cache ฝั่งหลังบ้านยังเก็บไว้), หน้าเว็บแสดง "—" พร้อมบอกให้ล็อกอิน; ผู้ล็อกอินเห็นชื่อ (Task 2, 3, 4)
4. ข้อความ `<img src=x onerror=alert(1)>` ในชื่อ/เป้าหมาย/หน่วย/ผู้รับผิดชอบ KPI, ชื่อเดือน, `warnings`, ชื่อ/ยุทธศาสตร์/สถานะ/ประเภทแผนโครงการ และทุกช่องของ CSV → escape ทุกที่ รวมตัวเลือก dropdown, modal รายละเอียดโครงการ, ตารางรายเดือน (Task 3, 4, 5)
5. ไฟล์ CSV: มี BOM, เซลล์มีเครื่องหมายคำพูดที่มี `,` และขึ้นบรรทัดใหม่, `\r\n`, แถวสั้น, ตัวเลข `'1,234.50'` `'(500)'` `'-'` `''` และเลขไทย, ไม่มีแถวหัว, ไฟล์เกิน 2 MB หรือไม่ใช่ `.csv` → ไม่พัง แสดง "ไม่พบข้อมูลโครงการในไฟล์ CSV" หรือข้อความปฏิเสธ และข้อมูลระบบเดิมยังอยู่ (Task 5)

---

### Task 1: ตัวแปลงบล็อก `kpi` และ `budget` (ฟังก์ชันบริสุทธิ์ ไม่เรียกเครือข่าย)

**Files:**
- Create: `gas/src/Strat.js`, `tests/gas/strat-parse.test.js`, `tests/fixtures/strat.js`

**Interfaces:**
- Consumes: `billStr_`, `billIsObj_` (Bill.js), `finWarnings_` (Fin.js), `fkpiNum_` (Fkpi.js)
- Produces:
  - ค่าคงที่: `STRAT_KPI_MAX = 150`, `STRAT_PROJECTS_MAX = 500`, `STRAT_OPS = ['>', '<', '>=', '<=']`, `STRAT_TH_MONTHS = ['ต.ค.','พ.ย.','ธ.ค.','ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.']`
  - `stratMonths_(fy)` → 12 ป้าย `ต.ค.<yy-1>`…`ก.ย.<yy>` (2570 → `'ต.ค.69'`…`'ก.ย.70'`); `fy` ไม่ใช่เลข → `null`
  - `stratMonthly_(arr)` → อาร์เรย์ยาว 12 ของ `fkpiNum_` (ไม่ใช่อาร์เรย์ → 12 ตัว `null`; ยาวเกินตัดทิ้ง ขาดเติม `null`)
  - `stratStatus_(item, v)` → `'notarget'` ถ้า `item.target === null`; `'wait'` ถ้า `v === null`; ไม่งั้นตาม `item.targetOp` (`'>'` v>t, `'<'` v<t, `'>='` v>=t, `'<='` v<=t) หรือถ้า op เป็น `null` → `lowerIsBetter ? v<=t : v>=t`; ผลเป็น `'pass'` หรือ `'fail'`
  - `stratKpiParse_(src, fy)` → `KpiOut`:
    - ไม่ใช่อ็อบเจ็กต์ → `{ state: 'nodata', fy }`; `src.error` มีค่า → `{ state: 'error', message: 'อ่านชีต KPI ไม่สำเร็จ' }`
    - รายการ (`src.items` array, อ็อบเจ็กต์เท่านั้น, ไม่เกิน `STRAT_KPI_MAX` นับหลังกรอง): `id` = `billStr_(id).trim()` (ตัวเลขเป็นสตริง) ตัดถ้าว่างหรือซ้ำ (ตัวแรกชนะ); `strategy` = จำนวนเต็ม 1–5 จาก `fkpiNum_` ไม่งั้นตัด; `name` = `billStr_().trim()` ตัดถ้าว่าง; `target` `lastYear` = `fkpiNum_`; `targetOp` = ค่าใน `STRAT_OPS` หลัง trim ไม่งั้น `null`; `targetText` `unit` = `billStr_().trim()`; `lowerIsBetter` = `=== true`; `owner` = `billStr_().trim()` หรือ `null` ถ้าว่าง; `monthly` = `stratMonthly_(src.kpiMonthly[id])` (`kpiMonthly` ไม่ใช่อ็อบเจ็กต์ → ว่างทั้งหมด); `st` = 12 ค่า `stratStatus_(item, monthly[i])`; `latestIdx` = ดัชนีสุดท้ายที่ `monthly` ไม่เป็น `null` หรือ `null`; `latestSt` = `st[latestIdx]` หรือ (`'notarget'` ถ้าไม่มีเป้า ไม่งั้น `'wait'`); `lastYearSt` = `stratStatus_(item, lastYear)`
    - `months` = `src.months` ถ้าเป็นอาร์เรย์ยาว 12 (แต่ละตัว `billStr_().trim()`) ไม่งั้น `stratMonths_(fy)`; `lastYearLabel` = `billStr_().trim()`
    - `warnings`: จาก `finWarnings_(src.warnings)` ตัวที่ตรง `/ยังไม่มีเป้าหมาย/` นับเป็น `noTargetCount` และไม่อยู่ในรายการ
    - เหลือ 0 รายการ → `{ state: 'nodata', fy, warnings }`; สำเร็จ → `{ state: 'ok', fy, months, lastYearLabel, warnings, noTargetCount, items: [{ id, strategy, name, target, targetOp, targetText, unit, lowerIsBetter, lastYear, lastYearSt, owner, monthly, st, latestIdx, latestSt }] }`
  - `stratBudgetParse_(src, fy)` → `BudgetOut`:
    - ไม่ใช่อ็อบเจ็กต์ → `{ state: 'nodata', fy }`; `src.error` → `{ state: 'error', message: 'อ่านชีตแผนงบประมาณไม่สำเร็จ' }`
    - โครงการ (`src.projects` array, อ็อบเจ็กต์, ไม่เกิน `STRAT_PROJECTS_MAX`): `name` `strategy` `projectType` `planType` `status` = `billStr_().trim()` (ตัดถ้า `name` ว่าง); `strategyNo` = เลขหลักแรกของ `strategy` ที่เป็น 1–5 (`/^\s*([1-5])/`) หรือ `null`; `responsible` = `billStr_().trim()` หรือ `null`; `budget` `approved` `spent` = `fkpiNum_`; `remaining` = `fkpiNum_(remain)` ถ้าได้เลข ไม่งั้น `budget - spent` (ปัด 2) ถ้าทั้งคู่เป็นเลข ไม่งั้น `null`; `monthly` = `stratMonthly_(p.monthly)`; `id` = ลำดับหลังกรอง เริ่ม 1
    - ไม่ใช้ `totalBudget` `totalSpent` `totalRemain` `totalProjects` ของต้นทาง (หน้าเว็บรวมจากโครงการเอง)
    - เหลือ 0 โครงการ → `{ state: 'nodata', fy, warnings }`; สำเร็จ → `{ state: 'ok', fy, months: stratMonths_(fy), warnings, projects }`
- [ ] **Step 1: เขียน fixture สังเคราะห์และเทสต์ที่ล้มเหลว** — `tests/fixtures/strat.js` export `kpiBody()` (ทั้งคำตอบ `{ success: true, fiscalYear: 2570, kpi, budget }`, อ็อบเจ็กต์ใหม่ทุกครั้ง), `kpiSource()` = `kpiBody().kpi`, `budgetSource()` = `kpiBody().budget`; เทสต์เรียกผ่าน `loadGas()` + `plain()` แบบ `fkpi-parse.test.js`
  - `kpi`: `months` 12 ป้าย `'ต.ค.69'`…`'ก.ย.70'`, `lastYearLabel: '2569'`, `warnings: ['ตัวชี้วัด K05 ยังไม่มีเป้าหมาย', 'ตัวชี้วัด K06 ยังไม่มีเป้าหมาย', 'ชีตบางแถวว่าง']`, `items` ตามลำดับ (id, strategy, name, target, targetOp, targetText, unit, lowerIsBetter, lastYear, owner):
    `K01` 1 'ตัวชี้วัดทดสอบ คัดกรอง' 90 '>=' '≥ 90' '%' – 88 'กลุ่มงานทดสอบ 1' · `K02` '2' 'ตัวชี้วัดทดสอบ รอคอย' '60' '' '≤ 60' 'นาที' true 55 'กลุ่มงานทดสอบ 2' · `K03` 3 'ตัวชี้วัดทดสอบ ลาออก' 5 '<' '< 5' '%' – null '' · `K04` 4 'ตัวชี้วัดทดสอบ ตรวจสอบ' 3 '>' '> 3' 'คะแนน' – 2 – · `K05` 5 'ตัวชี้วัดทดสอบ กำไร' null – '' 'ล้านบาท' – 10 – · `K06` 5 'ตัวชี้วัดทดสอบ ต้นทุน' '' – '' 'บาท' – – – · `K07` 2 'ตัวชี้วัดทดสอบ พึงพอใจลดลง' 85 ' <= ' '≤ 85' '%' – – – · `K08` 9 'ยุทธศาสตร์ผิด' · `''` 1 'ไม่มีรหัส' · `K01` 1 'ซ้ำ' · `'x'`
  - `kpiMonthly`: `K01 [80, 92]` (ที่เหลือไม่ส่ง), `K02 [70, 50, 45, null]`, `K03` ไม่มีคีย์, `K04 [3]`, `K05 [5]`, `K06 [100]`, `K07 ['84.5']`
  - `budget`: `fiscalYear: 2570`, `totalBudget: 999999`, `warnings: ['ตัวอย่างคำเตือน']`, `projects` (name, strategy, responsible, budget, projectType, planType, status, approved, spent, remain, monthly):
    'โครงการทดสอบ ก' '1 PP&P Excellence' 'ผู้รับผิดชอบ ทดสอบ 1' 100000 'ในแผน' 'เงินบำรุง' 'ดำเนินโครงการ' 100000 '40,000' 60000 `[10000, 30000]` · 'โครงการทดสอบ ข' '2 Service Excellence' 'ผู้รับผิดชอบ ทดสอบ 2' 50000 'นอกแผน' 'งบ สปสช.' 'ปิดโครงการ' 50000 50000 (ไม่มี remain) `[0, 0, 50000]` · 'โครงการทดสอบ ค' '' '' 20000 '' '' '' – null – null · `{ name: '' }` · `'x'`
  - เทสต์ (ชื่อและค่าที่ต้องได้):
    - `stratKpiParse_: items, status per month and latest` — 7 รายการ id `K01 K02 K03 K04 K05 K06 K07`; `K01.st` = `['fail','pass','wait',…×10]`, `latestIdx 1`, `latestSt 'pass'`, `lastYearSt 'fail'`; `K02.target === 60`, `targetOp === null`, `st.slice(0,4)` = `['fail','pass','pass','wait']`, `latestIdx 2`, `lastYearSt 'pass'`; `K03` `latestIdx null` `latestSt 'wait'` `lastYearSt 'wait'` `owner null`; `K04.latestSt 'fail'` (3 > 3 ไม่ผ่าน) `lastYearSt 'fail'`; `K05` และ `K06` `target null` `latestSt 'notarget'` `st[0] 'notarget'`; `K07` `targetOp '<='` `monthly[0] === 84.5` `latestSt 'pass'`; `K07.strategy === 2`; ไม่มีคีย์ `weight` ในผล
    - `stratKpiParse_: warnings, months and labels` — `noTargetCount 2`, `warnings` `['ชีตบางแถวว่าง']`, `lastYearLabel '2569'`, `months[0] 'ต.ค.69'`; ไม่ส่ง `months` → `stratMonths_(2570)` (ตัวแรก `'ต.ค.69'` ตัวสุดท้าย `'ก.ย.70'`)
    - `stratKpiParse_: nodata, error and caps` — `null` → `{ state:'nodata', fy: 2570 }`; `{ error:'x' }` → error ข้อความตรงตัว; ไม่มีรายการที่ใช้ได้ → nodata มี `warnings`; 200 รายการ → 150
    - `stratBudgetParse_: projects, numbers and remaining` — 3 โครงการ `id 1,2,3`; ตัวแรก `deepEqual { id:1, name:'โครงการทดสอบ ก', strategy:'1 PP&P Excellence', strategyNo:1, responsible:'ผู้รับผิดชอบ ทดสอบ 1', budget:100000, approved:100000, spent:40000, remaining:60000, projectType:'ในแผน', planType:'เงินบำรุง', status:'ดำเนินโครงการ', monthly:[10000,30000,null×10] }`; ตัวที่สอง `remaining 0`; ตัวที่สาม `strategyNo null` `responsible null` `spent null` `remaining null` `monthly` เป็น `null` 12 ตัว; `months[0] 'ต.ค.69'`; ไม่มีคีย์ `totalBudget`
    - `stratBudgetParse_: nodata, error and caps` — `null` → nodata; `{ error:'x' }` → error; 600 โครงการ → 500
    - `stratStatus_: operators and lowerIsBetter` — `{target:5,targetOp:'<'}` 4 → pass 5 → fail; `{target:5,targetOp:'<='}` 5 → pass; `{target:5,targetOp:null,lowerIsBetter:true}` 5 → pass 6 → fail; `{target:5,targetOp:null}` 5 → pass 4 → fail; `{target:null}` 1 → notarget; `{target:5}` null → wait
- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้มเหลว** — `node --test tests/gas/strat-parse.test.js` → FAIL (`stratKpiParse_` is not a function)
- [ ] **Step 3: เขียน `gas/src/Strat.js`** ตาม Interfaces
- [ ] **Step 4: รันเทสต์ให้ผ่าน** — `node --test tests/gas/strat-parse.test.js` แล้ว `npm test` → ผ่านทั้งหมด
- [ ] **Step 5: Commit** — `git add gas/src/Strat.js tests/gas/strat-parse.test.js tests/fixtures/strat.js && git commit -m "feat(strat): parsers for the KPI and budget blocks of the KPI70 endpoint"`

### Task 2: upstream `KPI`, ตัวโหลด, action `erp.kpi` `erp.budget`, การ์ดหน้าแรก และคำสั่งตั้งค่า

**Files:**
- Modify: `gas/src/Config.js`, `gas/src/Strat.js`, `gas/src/Router.js`, `gas/src/Home.js`, `gas/src/Setup.js`
- Test: `tests/gas/strat.test.js` (ใหม่), `tests/gas/router.test.js`, `tests/gas/home.test.js`

**Interfaces:**
- Consumes: Task 1; `upstreamQueryOk_`, `cacheGetJson_`, `cachePutJson_`, `clearUpstreamCache_`, `newUpstreamKey_`, `billParseFy_`, `billFyInRange_`, `can_`, `fyOfYmd_`
- Produces:
  - `UPSTREAMS.KPI = { url }` (URL จาก spec 7.6 แถว `KPI_WEB_APP_URL`); `STRAT_FAILED = 'โหลดข้อมูลแผนยุทธศาสตร์ไม่สำเร็จ'`
  - `stratLoad_(svc, fy)` → `{ kpi, budget, fyReturned, fetchedAt }`: cache `'up:KPI:' + fy` ใช้เมื่อมีครบ `kpi && budget && fetchedAt`; ไม่งั้น `upstreamQueryOk_(svc, 'KPI', { action: 'kpi', fy }, STRAT_FAILED)`; `fyReturned` อ่านจาก `body.fiscalYear` แบบ `billLoad_`; `kpi = stratKpiParse_(body.kpi, fyReturned ?? fy)`, `budget = stratBudgetParse_(body.budget, fyReturned ?? fy)`; เขียน cache แบบ best effort
  - `stratHideNames_(sec, ctx)` → ถ้า `can_(ctx.role, 'view.reports')` คืน `sec` เดิม ไม่งั้นสำเนาที่ `owner`/`responsible` ทุกแถวเป็น `null` (ไม่แก้อ็อบเจ็กต์ใน cache)
  - `stratKpiErp_(params, ctx, svc)` → `{ kpi, fyReturned, namesHidden }`; `stratBudgetErp_(params, ctx, svc)` → `{ budget, fyReturned, namesHidden }` (`billParseFy_` ก่อน, `ctx.cachedAt = fetchedAt`, `namesHidden = !can_(ctx.role, 'view.reports')`); router: `'erp.kpi': { fn: stratKpiErp_, cap: 'view.summary' }`, `'erp.budget': { fn: stratBudgetErp_, cap: 'view.summary' }`
  - `stratKpiCounts_(kpi)` → `{ total, pass, fail, wait, notarget }` จาก `latestSt` ของทุกรายการ; `stratBudgetTotals_(budget)` → `{ budget, spent }` ผลรวมค่าที่เป็นเลข (ไม่มีเลขเลย → `null`)
  - `stratHomeCard_(svc, fy)`: ปีงบนอกช่วง → `{ state:'nodata' }`; `fyReturned` เป็นเลขและไม่ตรง → nodata; `kpi` และ `budget` เป็น `error` ทั้งคู่ → throw `UPSTREAM_FAILED` ด้วยข้อความของ `kpi`; ใช้ไม่ได้ทั้งคู่ → nodata; ไม่งั้น `{ state:'ok', badge, metrics }`:
    - `badge` = `{ label:'% KPI ผ่าน', value: round1(pass / total * 100), unit:'%' }` เมื่อ `kpi.state === 'ok'` ไม่งั้น `null` (ตัวหารคือ KPI ทั้งหมด รวมที่ยังไม่กำหนดเป้า แบบกราฟรายยุทธศาสตร์ของระบบเดิม)
    - `metrics[0]` = `{ label:'KPI ผ่าน', value: pass, unit: '/ ' + total }` (KPI ใช้ไม่ได้ → `{ label:'KPI ผ่าน', value: null, unit: '' }`)
    - `metrics[1]` = `{ label:'งบใช้ไป', value: round1(spent / budget * 100), unit:'%' }` (budget ใช้ไม่ได้ หรือผลรวมงบเป็น `null`/0 → `value: null`)
  - `homeProviders_()` เพิ่ม `STRAT: stratHomeCard_`
  - Setup: `makeUpstreamKeyKpi()` (แบบ `makeUpstreamKeyBill`), `clearUpstreamCacheKpi(fy)` (ไม่ระบุปีงบ → ล้างปีงบปัจจุบันและปีก่อน แบบ `clearUpstreamCacheBill`)
- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** `tests/gas/strat.test.js` (ใช้ `makeFakeSvc` และ `kpiBody()`; URL ได้จาก `upstreamUrl_` ห้ามเขียน ID ลงเทสต์):
  - `erp.kpi: parsed KPI block, cached, raw keys never cached` — คำขอแรกเรียกต้นทาง 1 ครั้งด้วย `action=kpi` และ `fy=2570`, ครั้งที่สองไม่เรียก; cache `up:KPI:2570` มี `kpi.state 'ok'` และไม่มีคีย์ `items[].weight` หรือ `budget.totalBudget`
  - `erp.kpi and erp.budget: names only for logged-in roles` — PUBLIC: `namesHidden true`, ทุก `owner`/`responsible` เป็น `null`, ค่าใน cache ยังมีชื่อ; VIEWER: `namesHidden false`, `K01.owner === 'กลุ่มงานทดสอบ 1'`
  - `erp.kpi: upstream failures` — HTML/`forbidden` → `UPSTREAM_FAILED` ข้อความ `UPSTREAM_DENIED`; `{ success:false, error:'boom' }` → ข้อความ `STRAT_FAILED` และไม่มี 'boom'; HTTP 500 → `STRAT_FAILED`; ความล้มเหลวไม่ถูก cache (เรียกซ้ำแล้วเรียกต้นทางอีก)
  - `erp.kpi: fiscal year guard and fyReturned` — `fy: 2550` → `INVALID_INPUT`; ต้นทางตอบ `fiscalYear: 2569` ขณะขอ 2570 → `fyReturned 2569`
  - `stratHomeCard_: badge and metrics` — fixture → `badge { label:'% KPI ผ่าน', value: 42.9, unit:'%' }` (ผ่าน 3 จาก 7), `metrics` `[{ label:'KPI ผ่าน', value:3, unit:'/ 7' }, { label:'งบใช้ไป', value:52.9, unit:'%' }]` (90,000 / 170,000)
  - `stratHomeCard_: partial, mismatch and failure` — `kpi` error + `budget` ok → badge `null`, metric แรก `value null`, metric สอง 52.9; ปีงบที่ต้นทางตอบไม่ตรง → nodata; ทั้งสองบล็อก error → throw `UPSTREAM_FAILED`; ปีงบนอกช่วง → nodata ไม่เรียกต้นทาง
  - แก้รายการใน `tests/gas/router.test.js` (เพิ่ม `erp.budget` `erp.kpi`) และ `tests/gas/home.test.js` (เพิ่ม STRAT)
- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้มเหลว** — `node --test tests/gas/strat.test.js` → FAIL
- [ ] **Step 3: เขียนโค้ด** ตาม Interfaces
- [ ] **Step 4: รันเทสต์ให้ผ่าน** — `node --test tests/gas/strat.test.js tests/gas/router.test.js tests/gas/home.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(strat): KPI upstream, erp.kpi and erp.budget, home card and setup helpers"` (เฉพาะไฟล์ของ Task นี้)

### Task 3: หน้า KPI ยุทธศาสตร์ (`#/strat`), ตัวโหลดร่วม และเมนู

**Files:**
- Create: `web/js/strat/common.js`, `web/js/strat/page.js`, `web/js/strat/kpi.js`, `web/js/views/strat-kpi.js`, `tests/web/strat-kpi.test.js`
- Modify: `web/js/fkpi/page.js` (`drawSpecs` รองรับ `type: 'doughnut'` และเส้น `line: true` ไม่ซ้อนกับแท่ง stacked), `web/js/fin/parts.js` (`specHasData` รู้จัก doughnut), `web/js/nav.js`, `web/js/app.js`, `tests/web/icons.test.js`, `tests/web/nav.test.js` (และเทสต์ที่ตรึงจำนวนเมนูหรือการ์ดถ้ามี)

**Interfaces:**
- Consumes: `erp.kpi` (Task 2); `drawSpecs`, `cardOf` (fkpi/page.js); `noteHtml`, `chartCard`, `emptyCard`, `skeleton`, `errorBox`, `specHasData` (fin/parts.js); `isNum` (fkpi/common.js); `billFyNote` (bill/model.js); `tlmKpiTileHtml` (views/tlm-dashboard.js); `doughnutChart` (ui/charts.js)
- Produces:
  - `drawSpecs`: spec `{ type:'doughnut', title, labels, values, colors }` วาดด้วย `doughnutChart`; `specHasData` นับ doughnut ว่ามีข้อมูลเมื่อมีค่าบวกอย่างน้อยหนึ่งค่า; dataset ของ `line: true` ได้ `stack` เฉพาะตัว `'_line' + i` เพื่อไม่ถูกบวกซ้อนบนแท่งเมื่อ `options.stacked` (กราฟ FIN/FKPI เดิมต้องเหมือนเดิม)
  - `web/js/strat/common.js`: `STRAT_NAMES` (5 ชื่อตาม Global Constraints), `STRAT_COLORS`, `ST_PASS = '#10b981'`, `ST_FAIL = '#f43f5e'`, `ST_WAIT = '#64748b'`, `fyMonths(fy)` (แบบ `stratMonths_`), `NAMES_NOTE = 'เข้าสู่ระบบเพื่อดูชื่อผู้รับผิดชอบ'`
  - `web/js/strat/page.js`: `mountStrat(root, cfg)` โดย `cfg = { action, section, eyebrow, title, desc, onData(body, sec, info) }`: วางหัวหน้า (`pageHead`, `ปีงบ <fy> · desc`), บรรทัดแคช, skeleton; เรียก `api(cfg.action, { fy }, { withMeta: true })` พร้อมตัวกันโหลดซ้อน (`loadSeq`); สำเร็จเรียก `onData(body, sec, { fy, fyNote: billFyNote(fy, fyReturned), namesHidden })` (`sec` ไม่ใช่อ็อบเจ็กต์ → `{ state:'nodata' }`); ล้มเหลว → `errorBox`
  - `web/js/strat/kpi.js` (บริสุทธิ์ ไม่แตะ DOM):
    - `kpiMonthOptions(kpi)` → `[{ value:'latest', label:'ผลงานล่าสุด' }, { value:'0', label: months[0] }, …]`
    - `kpiRows(kpi, { strategy, q, month })` → `[{ item, value, st }]`: `strategy` `'all'` หรือ 1–5; `q` ค้นใน `name` แบบไม่สนตัวพิมพ์; `month` `'latest'` → `value = monthly[latestIdx]` (หรือ `null`) `st = latestSt` ไม่งั้นดัชนี `m` → `monthly[m]`, `st[m]`
    - `kpiTiles(rows, kpi)` → 5 ไทล์ `{ icon, st, label, value, sub }`: `'KPI ทั้งหมด'` (target, info), `'ผ่านเกณฑ์'` (check-circle, ok), `'ไม่ผ่านเกณฑ์'` (x-circle, bad), `'รอข้อมูล'` (clock, warn; รวม wait + notarget), `'ผลงานปี <lastYearLabel || 'ก่อน'> ผ่านเป้าปีนี้'` (calendar-check, info) value `'<lyP>/<lyH>'` (lyH 0 → `'—'`) sub `'<n> ตัวยังไม่กำหนดเป้า'` โดย withT = แถวที่ `target` เป็นเลข, lyH = withT ที่ `lastYear` เป็นเลข, lyP = withT ที่ `lastYearSt === 'pass'`, n = แถวทั้งหมด − withT
    - `kpiStrategyRows(kpi)` → 5 แถว `{ no, name, n, pass, pct }` จากทุกรายการ (ไม่สนตัวกรอง) ใช้ `latestSt`; `pct = round(pass / n * 100)`; `n === 0` → `pct null`
    - `kpiBadge(st)` → `{ text, tone }`: pass `'✓ ผ่าน'` ok, fail `'✗ ไม่ผ่าน'` bad, notarget `'ยังไม่กำหนดเป้า'` warn, wait `'รอข้อมูล'` none
    - `kpiChartSpecs(rows, kpi)` → `{ kpi_pie: { type:'doughnut', title:'สัดส่วนผลการดำเนินงาน', labels:['ผ่านเกณฑ์','ไม่ผ่าน','รอข้อมูล'], values:[pass, fail, wait+notarget], colors:[ST_PASS, ST_FAIL, ST_WAIT] }, kpi_bar: { type:'bar', title:'ผลงานตามยุทธศาสตร์', labels: STRAT_NAMES, series:[{ label:'% ผ่านเกณฑ์', data: pct ทั้ง 5, colors: STRAT_COLORS }], options:{ horizontal:true, yMax:100, yUnit:'%' } } }`
  - `web/js/views/strat-kpi.js` `mount(root, query)`: หัวข้อ `'KPI ยุทธศาสตร์สุขภาพ'` eyebrow `'ยุทธศาสตร์'` desc `'<N> ตัวชี้วัด'` (ก่อนโหลดใช้ `'ตัวชี้วัดตามแผนยุทธศาสตร์'`); ลำดับ: แถบแจ้ง (`noteHtml` ปีงบ/คำเตือน + `fyNote` + `'ยังไม่กำหนดเป้า <noTargetCount> ตัวชี้วัด'` ถ้ามี + `NAMES_NOTE` ถ้า `namesHidden`) → ตัวกรอง (เดือน/ยุทธศาสตร์ `'ทุกยุทธศาสตร์'` + `'ยุทธศาสตร์ที่ n <name>'` / ค้นหา `'ค้นหาตัวชี้วัด'`) → 5 ไทล์ → กราฟสองใบ (`cardOf`) → การ์ด `'สรุปตามยุทธศาสตร์'` (`'ยุทธศาสตร์ n: name'`, `'<n> ตัวชี้วัด'`, `'<pct>%'` หรือ `'—'`) → ตาราง `'รายละเอียดตัวชี้วัด'` คอลัมน์ `ลำดับ | ยุทธศาสตร์ |` (หัวคอลัมน์คือ "ยุทธศาสตร์" ส่วนเซลล์แสดง "ยุทธ.n") `| ตัวชี้วัด | เป้าหมาย | ผลงาน | ผลงานปี <label> | ผู้รับผิดชอบ | สถานะ` (เป้าหมาย = `targetText` หรือ `target` + หน่วย หรือ `'—'`; ค่าว่าง `'—'`; ไม่มีแถว → `'ไม่พบตัวชี้วัด'`); เปลี่ยนตัวกรองแล้ววาดไทล์ กราฟ ตารางใหม่ (ไม่เรียก API ซ้ำ); `nodata` → "ยังไม่มีข้อมูล"; `error` → ข้อความของบล็อก
  - เมนู: STRAT `live: true`, `routes: { dashboard: '#/strat' }`, รูปแบบเดียวกับรายการ FKPI (`sub` ป้าย `'KPI ยุทธศาสตร์'` ไอคอน `target`, `short.dashboard: 'KPI'`, `extra` `{ label:'แผนงบ/โครงการ', href:'#/strat/budget', icon:'folder' }`); route `strat` ใน `app.js`
- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** `tests/web/strat-kpi.test.js` (KpiOut จาก `G.stratKpiParse_(kpiSource(), 2570)`):
  - `kpiRows: latest by default, month index, strategy and search` — latest: K01 `value 92 st 'pass'`, K03 `value null st 'wait'`; เดือน `'0'`: K01 `value 80 st 'fail'`; strategy 5 → `['K05','K06']`; q `'รอคอย'` → `['K02']`
  - `kpiTiles: counts and last-year tile` — ทั้งหมด 7, ผ่าน 3, ไม่ผ่าน 1, รอข้อมูล 3; ไทล์ห้า label `'ผลงานปี 2569 ผ่านเป้าปีนี้'` value `'1/3'` sub `'2 ตัวยังไม่กำหนดเป้า'`
  - `kpiStrategyRows: all items, latest` — pct `[100, 100, 0, 0, 0]`, n `[1, 2, 1, 1, 2]`
  - `kpiChartSpecs: doughnut and strategy bar` — `kpi_pie.values` `[3, 1, 3]`; `kpi_bar.series[0].data` `[100,100,0,0,0]`, `colors` เท่ากับ `STRAT_COLORS`, `options` `{ horizontal:true, yMax:100, yUnit:'%' }`
  - `strat-kpi view: escapes every sheet string` — ทุกสตริงของชีต (name, targetText, unit, owner, months, lastYearLabel, warnings) เป็น `'<img src=x onerror=alert(1)>'` → HTML ที่ได้ไม่มี `<img` (ทดสอบฟังก์ชันสร้าง HTML ที่ view export เช่น `kpiBodyHtml(sec, ui, info)`)
  - `strat-kpi view: names hidden, nodata and error` — `namesHidden` → คอลัมน์ผู้รับผิดชอบเป็น `'—'` และมี `NAMES_NOTE`; nodata → `'ยังไม่มีข้อมูล'` ไม่มีไทล์; error → ข้อความของบล็อก
  - `drawSpecs: doughnut and unstacked line` — ใช้ fake Chart หรือฟังก์ชันสร้าง dataset ที่ export ได้: dataset ของ `line: true` มี `stack` แบบ `'_line' + i` (เฉพาะตัว); spec doughnut เรียก `doughnutChart` ด้วย `values`
  - แก้ `icons.test.js` ให้สแกน `web/js/strat/`; แก้ `nav.test.js` (STRAT live, จำนวนเมนูย่อย)
- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้มเหลว** — `node --test tests/web/strat-kpi.test.js` → FAIL
- [ ] **Step 3: เขียนโค้ด** ตาม Interfaces (view ใช้ `createIcons(body)` หลังวาด)
- [ ] **Step 4: รันเทสต์ให้ผ่าน** — `node --test tests/web/strat-kpi.test.js tests/web/icons.test.js tests/web/nav.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(strat): strategic KPI page"` (เฉพาะไฟล์ของ Task นี้)

### Task 4: หน้าแผนงบ/โครงการ (`#/strat/budget`)

**Files:**
- Create: `web/js/strat/budget.js`, `web/js/views/strat-budget.js`, `tests/web/strat-budget.test.js`
- Modify: `web/js/app.js`

**Interfaces:**
- Consumes: `erp.budget` (Task 2); `mountStrat`, `STRAT_COLORS`, `NAMES_NOTE` (Task 3); `drawSpecs`, `cardOf`; `pageSlice`, `pagerHtml` (dmis/view-util.js); `openModal` (ui/modal.js); `tabsHtml`, `noteHtml`, `emptyCard` (fin/parts.js)
- Produces (`web/js/strat/budget.js` บริสุทธิ์; รับ `projects` รูปแบบเดียวกับ `BudgetOut.projects` เพื่อใช้กับ CSV ใน Task 5):
  - `BUDGET_TABS = [{ key:'ov', label:'ภาพรวม' }, { key:'projects', label:'โครงการ' }, { key:'monthly', label:'รายเดือน' }]`, `budgetTabOf(query)`, `BUDGET_PAGE_SIZE = 25`
  - `budgetTotals(projects)` → `{ count, budget, spent, remaining, pct }`: ผลรวมค่าที่เป็นเลข (ไม่มีเลข → `null`), `remaining = budget - spent` เมื่อทั้งคู่เป็นเลข, `pct = round1(spent / budget * 100)` เมื่อ budget > 0 ไม่งั้น `null`
  - `budgetGroups(projects, key)` → `[{ label, count, budget, spent, pct }]` ตามค่าของ `key` (`'planType'` หรือ `'status'`; ว่าง → `'ไม่ระบุ'`) ลำดับตามที่พบครั้งแรก
  - `statusTone(status)` → `'ดำเนินโครงการ'` ok; `'เสร็จสิ้น'` `'ปิดโครงการ'` info; `'รอดำเนินการ'` `'จัดทำโครงการ'` warn; อื่น ๆ none
  - `budgetFilterOptions(projects)` → `{ statuses, strategies }` ค่าไม่ว่างที่ไม่ซ้ำ เรียงตามที่พบ
  - `budgetFilter(projects, { q, status, strategy })` → ค้น `q` ใน `name` และ `responsible` (ไม่สนตัวพิมพ์; `responsible` เป็น `null` ข้ามได้), `status`/`strategy` ตรงตัว (`''` = ทั้งหมด)
  - `budgetMonthSums(projects)` → `{ inPlan[12], outPlan[12], all[12], cumAll[12] }`: ผลรวมรายเดือน (`projectType === 'ในแผน'` vs อื่น ๆ); เดือนที่ไม่มีเลขเลย → `null`; `cumAll` สะสม (เดือนว่างนับ 0 แต่ก่อนเดือนแรกที่มีเลขเป็น `null`)
  - `budgetTimeline(projects)` → `{ rows: [{ id, name, monthly, total }], totals: { monthly, total } }` เฉพาะโครงการที่มีเดือนใดเป็นเลข > 0
  - `budgetChartSpecs(projects, months)` → `{ strat_byStrategy, strat_inOut, strat_monthly, strat_perProject }`:
    - `strat_byStrategy`: title `'งบประมาณตามยุทธศาสตร์'`, กลุ่มตาม `strategy` (ว่าง `'ไม่ระบุ'`) เรียงตาม `strategyNo` (ไม่มีอยู่ท้าย), ป้าย `strategy` ตัดที่ 20 ตัว + `'…'`, series `งบประมาณ` (สี `STRAT_COLORS` จางตาม `strategyNo`) และ `เบิกจ่าย`
    - `strat_inOut`: title `'งบเบิกจ่ายสะสมรายเดือน (ในแผน/นอกแผน)'`, labels `months`, series `ในแผน` `'rgba(99,102,241,.75)'`, `นอกแผน` `'rgba(236,72,153,.75)'`, `สะสมรวม` (`line: true`, `'#f59e0b'`), `options: { stacked: true }`
    - `strat_monthly`: title `'การเบิกจ่ายรายเดือน'`, series `เบิกจ่ายรายเดือน` (`'#6366f1'`) + `สะสม` (`line: true`)
    - `strat_perProject`: title `'การเบิกจ่ายแต่ละโครงการ (งบสูงสุด 15 โครงการ)'`, 15 โครงการที่ `budget` สูงสุด, ป้ายตัดที่ 25 ตัว + `'…'`, series `งบประมาณ` `'#3b82f6'` และ `เบิกจ่าย` `'#f59e0b'`, `options: { horizontal: true }`
  - `projectDetailHtml(p)` (ใช้ `html`): ป้าย `ยุทธศาสตร์` `ผู้รับผิดชอบ` `ประเภทโครงการ` `ประเภทแผน` `สถานะ` `งบที่ขออนุมัติ` แล้ว `งบประมาณ` `เบิกจ่ายแล้ว` `คงเหลือ` `อัตราเบิกจ่าย`; ค่าว่าง `'—'`; มีเดือนใด > 0 → ตาราง `เดือน | จำนวนเงิน (บาท) | สัดส่วน` 12 เดือน + แถว `รวม`; ไม่งั้น `'ยังไม่มีข้อมูลการเบิกจ่ายรายเดือน'`
- `web/js/views/strat-budget.js` `mount(root, query)` + export `budgetBodyHtml(sec, ui, info)`: หัวข้อ `'แผนงบประมาณ/โครงการ'` eyebrow `'ยุทธศาสตร์'`; แถบแจ้ง (ปีงบ/คำเตือน/`fyNote`/`NAMES_NOTE`) → แท็บ:
  - `ov`: ไทล์ `'โครงการทั้งหมด'` (folder) `'งบประมาณรวม'` (banknote) `'เบิกจ่ายแล้ว'` (wallet) `'คงเหลือ'` (wallet) `'อัตราการเบิกจ่าย'` (percent); การ์ด `'แยกตามประเภทแผน'` และ `'สถานะโครงการ'` (`'<count> (<pct>%)'`); กราฟสี่ใบ (`cardOf`)
  - `projects`: ตัวกรอง (ค้นหา `'ค้นหาโครงการหรือผู้รับผิดชอบ'`, `'ทุกสถานะ'`, `'ทุกยุทธศาสตร์'`) → ตาราง `# | โครงการ | ยุทธศาสตร์ | ผู้รับผิดชอบ | งบประมาณ | เบิกจ่าย | คงเหลือ | % เบิกจ่าย | สถานะ` (ชื่อโครงการเป็นปุ่มเปิด `openModal({ title: name, bodyHtml: projectDetailHtml(p) })`; ไม่มีแถว `'ไม่พบโครงการ'`) → `pagerHtml` ทีละ 25; เปลี่ยนตัวกรองกลับไปหน้า 1
  - `monthly`: ตาราง `โครงการ | <12 เดือน> | รวม` + แถว `'รวมทั้งหมด'` (0 หรือว่างแสดง `'—'`; ไม่มีแถว → "ยังไม่มีข้อมูล")
  - แท็บเลือกด้วย `data-tab` + `history.replaceState('#/strat/budget?tab=…')` แบบหน้า FKPI; route `strat/budget` ใน `app.js`
- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** `tests/web/strat-budget.test.js` (โครงการจาก `G.stratBudgetParse_(budgetSource(), 2570).projects`):
  - `budgetTotals and groups` — `{ count:3, budget:170000, spent:90000, remaining:80000, pct:52.9 }`; `budgetGroups(…,'status')` labels `['ดำเนินโครงการ','ปิดโครงการ','ไม่ระบุ']`; `statusTone` ครบห้าคำ + `'อื่น'` → none
  - `budgetFilter and options` — q `'ทดสอบ 2'` → id `[2]`; status `'ปิดโครงการ'` → `[2]`; options.strategies `['1 PP&P Excellence','2 Service Excellence']`
  - `budgetMonthSums and timeline` — `inPlan[0..1]` `[10000, 30000]`, `outPlan[2] 50000`, `all[3] null`, `cumAll[0..2]` `[10000, 40000, 90000]`; timeline rows id `[1, 2]` totals.total 90000
  - `budgetChartSpecs` — ป้าย `strat_byStrategy` `['1 PP&P Excellence','2 Service Excellence','ไม่ระบุ']`; `strat_inOut.options` `{ stacked: true }` และ series ตัวที่สาม `line: true`; `strat_perProject` 3 ป้าย เรียงงบมากไปน้อย; ชื่อยาว 40 ตัว → ป้ายยาว 26 ตัวลงท้าย `'…'`
  - `strat-budget view: escapes, names hidden, pager, empty states` — ทุกสตริงเป็น `'<img src=x onerror=alert(1)>'` ทั้งสามแท็บและ `projectDetailHtml` → ไม่มี `<img`; `namesHidden` → ผู้รับผิดชอบ `'—'` + `NAMES_NOTE`; 60 โครงการ → หน้า 1 มี 25 แถว และ `'หน้า 1 / 3'`; nodata → "ยังไม่มีข้อมูล"
- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้มเหลว** — `node --test tests/web/strat-budget.test.js` → FAIL
- [ ] **Step 3: เขียนโค้ด** ตาม Interfaces
- [ ] **Step 4: รันเทสต์ให้ผ่าน** — `node --test tests/web/strat-budget.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(strat): budget and project page"` (เฉพาะไฟล์ของ Task นี้)

### Task 5: ดูไฟล์ CSV ในเบราว์เซอร์

**Files:**
- Create: `web/js/strat/csv.js`, `tests/web/strat-csv.test.js`
- Modify: `web/js/views/strat-budget.js`, `tests/web/strat-budget.test.js`

**Interfaces:**
- Consumes: Task 4 (`budgetBodyHtml` และ model ทั้งหมดรับ `projects` เดียวกัน); รูปแบบช่องวางไฟล์ของ `web/js/views/dmis-import.js` (`.imp-drop`, `input.sr-only`, ปุ่ม label, คีย์ Enter/Space)
- Produces (`web/js/strat/csv.js` บริสุทธิ์):
  - `parseCsv(text)` → อาร์เรย์ของแถว (อาร์เรย์สตริง): ตัด BOM ต้นไฟล์, รองรับ `"…"` ที่มี `,` และขึ้นบรรทัดใหม่ข้างใน, `""` เป็น `"`, `\r\n` และ `\n`
  - `csvNum(s)` → เลข finite ปัด 2 หรือ `null`: trim, ลบ `,` ช่องว่าง `'฿'` `'บาท'`, เลขไทย `๐–๙` → `0–9`, `'(x)'` → `-x`, `''` `'-'` `'—'` → `null`, ต้องตรง `/^[-+]?\d+(\.\d+)?$/`
  - `CSV_MAX_BYTES = 2 * 1024 * 1024`, `CSV_MAX_ROWS = 500`
  - `projectsFromCsv(text)` → `{ projects, truncated }`: แถวหัว = แถวแรกที่มีเซลล์ (trim) เท่ากับ `'โครงการ'` หรือ `'ลำดับ'` (ไม่พบ → `projects: []`); แถวข้อมูลถัดไป ข้ามแถวที่คอลัมน์ 1 ว่าง; คอลัมน์ 0 ลำดับ (ไม่ใช้เป็น id), 1 `name`, 2 `strategy`, 3 `responsible`, 4 `budget`, 5 `projectType`, 6 `planType`, 7 `status`, 8 `approved`, 9 `spent`, 10 `remaining`, 11–22 เดือน ต.ค.–ก.ย.; แถวสั้นเติมช่องว่าง; ตัวเลขผ่าน `csvNum`; ข้อความ trim ตัดที่ 200 ตัว; `strategyNo` และ `remaining` ใช้กติกาเดียวกับ `stratBudgetParse_`; `id` ตามลำดับเริ่ม 1; เกิน `CSV_MAX_ROWS` ตัดและ `truncated: true`
  - `csvFileProblem(file)` → `null` หรือข้อความ: ชื่อไม่ลงท้าย `.csv` (ไม่สนตัวพิมพ์) → `'รองรับเฉพาะไฟล์ .csv'`; ขนาดเกิน → `'ไฟล์ใหญ่เกิน 2 MB'`
- view: การ์ด `'ดูจากไฟล์ CSV'` (ไอคอน upload) อยู่เหนือแท็บ: ช่องวาง/เลือกไฟล์ + คำอธิบาย `'ไฟล์อ่านในเครื่องนี้เท่านั้น ไม่ส่งเข้าระบบและไม่บันทึก'`; อ่านด้วย `await file.text()`; ได้โครงการ → ใช้แทนข้อมูลระบบในทั้งสามแท็บ แถบแจ้ง `'ข้อมูลจากไฟล์ <ชื่อไฟล์> · <n> โครงการ · ยังไม่บันทึกในระบบ'` (+ `' · แสดง 500 แถวแรก'` เมื่อ truncated) และปุ่ม `'กลับไปใช้ข้อมูลระบบ'` (rotate-ccw); ไม่พบ → แถบแจ้ง `'ไม่พบข้อมูลโครงการในไฟล์ CSV'` ข้อมูลเดิมไม่เปลี่ยน; ไฟล์ไม่ผ่าน `csvFileProblem` → แสดงข้อความนั้น; ข้อมูลจากไฟล์แสดงชื่อผู้รับผิดชอบตามไฟล์ (ไฟล์ของผู้ใช้เอง) และไม่ส่งออกจากเบราว์เซอร์; ใช้ได้แม้ระบบโหลดข้อมูลไม่สำเร็จหรือ nodata
- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** `tests/web/strat-csv.test.js` (CSV เป็นสตริงในไฟล์เทสต์):
  - `parseCsv: BOM, quotes, newlines and CRLF` — `'\uFEFFa,"b,1","c ""q"""\r\n"x\ny",2'` → `[['a','b,1','c "q"'], ['x\ny','2']]`
  - `csvNum: cleaning rules` — `'1,234.50'` 1234.5, `' ฿ 200 '` 200, `'(500)'` -500, `'๑๒๓'` 123, `'-'` null, `''` null, `'12a'` null, `'5 บาท'` 5
  - `projectsFromCsv: header search, columns and skipped rows` — CSV ที่มีบรรทัดชื่อแผนก่อนหัว, หัว `ลำดับ,โครงการ,…`, แถวข้อมูลสองแถว (แถวสองสั้นมีแค่ 5 ช่อง), แถวที่ชื่อว่าง → 2 โครงการ; ตัวแรกตรวจ `name strategy strategyNo responsible budget spent remaining monthly[0]` ด้วยค่าที่เขียนในเทสต์; ตัวสอง `monthly` เป็น `null` 12 ตัว `remaining null` (ไม่มี spent)
  - `projectsFromCsv: no header, garbage and cap` — ไม่มีหัว → `[]`; ข้อความสุ่ม → `[]`; 600 แถว → 500 + `truncated: true`
  - `csvFileProblem` — `'a.CSV'` ขนาด 10 → `null`; `'a.xlsx'` → `'รองรับเฉพาะไฟล์ .csv'`; ขนาด 3 MB → `'ไฟล์ใหญ่เกิน 2 MB'`
  - เพิ่มใน `strat-budget.test.js`: `budgetBodyHtml` ที่ `info.source === 'csv'` มีแถบแจ้งข้อมูลจากไฟล์ ปุ่ม `'กลับไปใช้ข้อมูลระบบ'` และ escape ชื่อไฟล์กับทุกช่องของ CSV
- [ ] **Step 2: รันเทสต์ให้เห็นว่าล้มเหลว** — `node --test tests/web/strat-csv.test.js` → FAIL
- [ ] **Step 3: เขียนโค้ด** ตาม Interfaces (ห้ามมี `fetch`/`api` ในเส้นทางของไฟล์)
- [ ] **Step 4: รันเทสต์ให้ผ่าน** — `node --test tests/web/strat-csv.test.js tests/web/strat-budget.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(strat): view a project CSV in the browser"` (เฉพาะไฟล์ของ Task นี้)

### Task 6: ข้อมูลจำลองสำหรับ dev, คู่มือ 10 และการลองรันจริง

**Files:**
- Modify: `scripts/dev-data.mjs`, `scripts/dev-server.mjs`, `README.md`
- Create: `docs/setup/10-STRAT.md`, `tests/web/dev-data-strat.test.js`

**Interfaces:**
- Consumes: `makeLegacyFetch`, `mulberry32` เดิม; `erp.kpi`, `erp.budget`, การ์ด STRAT (Task 2)
- Produces: `makeKpiUpstream({ seed })` คืนคำตอบ `{ success: true, fiscalYear: 2570, kpi, budget }` สังเคราะห์จาก `seed`: `kpi.items` 82 ตัว (5 ยุทธศาสตร์ทุกตัวมีรายการ, ชื่อ `'ตัวชี้วัดทดสอบ <n>'`, `owner` `'กลุ่มงานทดสอบ <k>'`, ใช้ `targetOp` ครบสี่แบบ + ไม่มี op แบบ `lowerIsBetter`, มีตัวที่ไม่มีเป้าอย่างน้อย 3 ตัวและ warning `'… ยังไม่มีเป้าหมาย'` ตามจำนวน), `kpiMonthly` กรอก 6 เดือนแรก (บางตัวว่างทั้งปี), `months` 12 ป้าย `'ต.ค.69'`…, `lastYearLabel: '2569'`; `budget.projects` 30 โครงการ (`'โครงการทดสอบ <n>'`, `'ผู้รับผิดชอบ ทดสอบ <n>'`, ยุทธศาสตร์ `'<d> <ชื่อยุทธศาสตร์>'`, สถานะผสมทั้งห้าคำ, ในแผน/นอกแผน, เบิก 6 เดือนแรก); `makeLegacyFetch({ …, kpiUrl })` ตอบเมื่อ `action === 'kpi'` และมี `fy`; `dev-server.mjs` ส่ง `kpiUrl: urlOf('KPI')`
- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/dev-data-strat.test.js`: ผ่าน `makeLegacyFetch({ kpiUrl })` + `G.handle_` → `erp.kpi` (fy 2570) state ok, `items.length === 82`, ทุกยุทธศาสตร์ 1–5 มีรายการ, มี `latestSt` ครบสี่แบบ; `erp.budget` state ok `projects.length === 30`; ผู้ไม่ล็อกอิน `namesHidden true`; การ์ด STRAT มี badge `% KPI ผ่าน` และ metrics สองค่าเป็นเลข; seed เดิมได้ผลเดิม
- [ ] **Step 2: รันให้เห็นว่าล้มเหลว** → FAIL
- [ ] **Step 3: เขียน generator และต่อสาย dev-server**
- [ ] **Step 4: เขียนคู่มือ `docs/setup/10-STRAT.md`** (สำหรับเจ้าหน้าที่ รูปแบบคู่มือ 09): ข้อควรรู้ (ใช้เว็บแอป KPI70 เดิม URL ตั้งไว้แล้ว, ข้อมูลเป็นของปีงบที่เลือก, ไม่มีตัวเลขสำรอง, แคช 5 นาที, ชื่อผู้รับผิดชอบเห็นเฉพาะผู้ล็อกอิน, ไฟล์ CSV ดูได้ในเครื่องเท่านั้นไม่บันทึก); ขั้น 0 เผยแพร่เวอร์ชันใหม่ + `clearUpstreamCacheKpi`; ขั้นล็อกลิงก์เดิม (แนะนำ เพราะคำตอบมีชื่อบุคลากร): `makeUpstreamKeyKpi`, วางโค้ดตรวจรหัสต้น `doGet(e)` ของสคริปต์ KPI70 พร้อมข้อควรระวัง `doPost` แบบคู่มือ 07 (ถ้าสคริปต์ KPI70 อยู่โปรเจกต์เดียวกับระบบเรียกเก็บ ให้ใช้ `HUB_KEY` เดียวกันได้เฉพาะเมื่อระบบเรียกเก็บล็อกแล้ว); ตารางตรวจรับ (KPI: ไทล์ 5 ใบ, % รายยุทธศาสตร์ 5 แถว, ผลงานและสถานะของ KPI 5 ตัวที่สุ่ม, จำนวน KPI ทั้งหมด; แผนงบ: ไทล์ 5 ใบ, จำนวนโครงการ, งบตามยุทธศาสตร์, รายละเอียดโครงการ 3 โครงการ); สิ่งที่ **ไม่ต้องเทียบ** (คะแนนถ่วงน้ำหนักและชุด KPI ปี 2569, หัวข้อ "2569", ข้อมูลตัวอย่างที่หน้าเดิมขึ้นก่อนอัปโหลด, หน้ารายงานแผนงานที่ไม่มีเมนู) และข้อต่างที่ตั้งใจ (จำนวน KPI ตามจริงไม่ใช่ 82 ตายตัว, ยังไม่กำหนดเป้า นับใน "รอข้อมูล" แต่ไม่นับว่าผ่าน, ยอดรวมคำนวณจากรายการโครงการ, สถานะสีตามคำ, กราฟรายโครงการแสดง 15 โครงการงบสูงสุด, ไฟล์ CSV ไม่ทับข้อมูลระบบหลังรีเฟรช); คำถามที่ควรถามเจ้าของชีต (คำสถานะที่ใช้จริง, ความหมายของ ในแผน/นอกแผน กับ ประเภทแผน, ตัวหารของ % KPI ผ่าน); "ถ้าเกิดปัญหา" (แถบปีงบไม่ตรง, error ระบบต้นทางปฏิเสธการเข้าถึง, ไฟล์ CSV อ่านไม่ออกเพราะไม่ใช่ UTF-8 → บันทึกจาก Excel เป็น "CSV UTF-8", ล้างแคชด้วย `clearUpstreamCacheKpi` และการ์ดหน้าแรกรออีกไม่เกิน 10 นาที)
- [ ] **Step 5: README** เพิ่มบรรทัดคู่มือ 10 ต่อจากบรรทัดคู่มือ 09
- [ ] **Step 6: `npm test`** → ผ่านทั้งหมด
- [ ] **Step 7: ลองรันจริง** — ตรวจว่าพอร์ต 5179 ว่าง แล้ว `PORT=5179 node scripts/dev-server.mjs` (เบื้องหลัง), เรียก `erp.kpi` `erp.budget` (fy 2570, ทั้งไม่ล็อกอินและล็อกอิน viewer) และ `home.summary` ผ่าน HTTP → state ok, ชื่อซ่อน/แสดงถูก, การ์ด STRAT มี badge; หยุดเฉพาะโปรเซสที่ตัวเองเปิด; บันทึกผลใน report
- [ ] **Step 8: Commit** — `git commit -m "docs(strat): dev data, setup guide 10 and README"`

---

## คำตัดสินที่ใช้ในแผนนี้ (ผู้ควบคุม)

- เขียนและลงมือแผนนี้โดยไม่รอผู้ใช้ทบทวน — ผู้ใช้สั่ง "ทำต่อได้เลย จนจบได้เลยไม่ต้องถามอีกก็ได้" — ถ้าผิด: ผู้ใช้ทบทวนใน PR และสั่งแก้
- แหล่งข้อมูลเดียวคือ `KPI_WEB_APP_URL ?action=kpi&fy=` (บล็อก `kpi` และ `budget` ในคำตอบเดียว) ไม่เรียก `GS_WEB_APP_URL?action=all` และ gviz — เหตุผล: ระบบเดิมใช้บล็อก `budget` ของ KPI70 ทับข้อมูล GS เมื่อมี (ปีงบ 2570), GS ไม่มีพารามิเตอร์ปีงบและโค้ดอ่านคำตอบอยู่นอกช่วงที่ตรวจแล้ว — ถ้าผิด: โครงการที่มีเฉพาะใน GS ไม่ขึ้น เพิ่มแหล่งได้ภายหลัง
- action สองตัว `erp.kpi` (ชื่อตาม spec 9) และ `erp.budget` ใช้ตัวโหลดและ cache เดียวกัน สิทธิ์ `view.summary` — เหตุผล: แต่ละหน้าโหลดเฉพาะส่วนของตัวเอง ข้อมูลระดับองค์กร — ถ้าผิด: เปลี่ยนสิทธิ์ในตาราง action
- ชื่อผู้รับผิดชอบ (`owner`, `responsible`) เป็นชื่อบุคลากร ไม่ใช่ผู้ป่วย: ส่งเฉพาะผู้ล็อกอิน (`view.reports`) ไม่ต้องขอเปิดและไม่บันทึกการเปิด — เหตุผล: หน้าเดิมเปิดสาธารณะ แต่ PDPA ไม่ควรเปิดชื่อบุคคลต่อผู้ไม่ล็อกอิน — ถ้าผิด: ผู้ไม่ล็อกอินไม่เห็นคอลัมน์ผู้รับผิดชอบ (หรือถ้าต้องเข้มกว่านี้ ย้ายไป `view.individual`)
- ผ่าน/ไม่ผ่านคำนวณที่หลังบ้านที่เดียว (`st[12]`, `latestSt`, `lastYearSt`) หน้าเว็บและการ์ดใช้ค่าเดียวกัน — ถ้าผิด: ไม่มี (ตรรกะเดียวกับ `isPassed`)
- KPI ที่ไม่มีเป้าเป็นสถานะ `notarget` เสมอ (แม้มีผลงาน), ไทล์ "รอข้อมูล" รวม `notarget` แบบระบบเดิม, `%` รายยุทธศาสตร์และ `% KPI ผ่าน` ของการ์ดหารด้วย KPI ทั้งหมด (แบบกราฟรายยุทธศาสตร์เดิม) และการ์ดใช้ `x/N` ตามจำนวนจริงแทน 82 — ถ้าผิด: ตัวหารต่างจากที่เจ้าของชีตคาด (คู่มือ 10 ให้ถาม)
- ตัดคะแนนถ่วงน้ำหนัก (`scoringCriteria`, `calculateScore`, `weight`) เพราะผูกกับลำดับ KPI ปี 2569 และระบบเดิมปิดไว้ในโหมด KPI70 — ถ้าผิด: เพิ่มกลับเมื่อมีเกณฑ์ของปีปัจจุบันจากต้นทาง
- ยอดรวมแผนงบคำนวณจากรายการโครงการ (แบบแท็บที่มีเมนูของระบบเดิม) ไม่ใช้ `totalBudget` ของต้นทาง; `remaining` ใช้ค่าจากชีตก่อน ไม่มีจึงคำนวณ — ถ้าผิด: ยอดรวมต่างจากหน้ารายงานแผนงานเดิมที่ไม่มีเมนู
- หน้า `erp-budget` ที่ไม่มีเมนู: นำเฉพาะกราฟงบเทียบเบิกจ่ายรายโครงการ (15 โครงการงบสูงสุด) และคอลัมน์คงเหลือ/% เบิกจ่าย มารวมในหน้าแผนงบ ส่วนที่ซ้ำตัดทิ้ง — ถ้าผิด: เพิ่มหน้าได้ภายหลัง
- คำสถานะเป็นข้อความอิสระจากชีต: สีตามคำที่รู้จักห้าคำ (`ดำเนินโครงการ` / `เสร็จสิ้น` `ปิดโครงการ` / `รอดำเนินการ` `จัดทำโครงการ`) อื่น ๆ สีเทา; ในแผน/นอกแผน ใช้ `projectType === 'ในแผน'` แบบเดิม — ถ้าผิด: สีหรือการแบ่งกลุ่มต่างจากที่เจ้าของชีตตั้งใจ
- ไฟล์ CSV ดูในเบราว์เซอร์เท่านั้นแบบระบบเดิม (ไม่บันทึก ไม่ส่ง) ทุกบทบาทใช้ได้ มีแถบบอกชัดว่าไม่ได้บันทึกและปุ่มกลับไปใช้ข้อมูลระบบ; ตำแหน่งคอลัมน์เดิม; ตัวเลขที่อ่านไม่ได้เป็น `null` — ถ้าผิด: ถ้าผู้ใช้ต้องการให้ไฟล์เป็นแหล่งข้อมูลถาวร ต้องทำที่เก็บและสิทธิ์นำเข้าเพิ่ม (งานแยก)
- ตารางโครงการทีละ 25 แถว ตาราง KPI ไม่แบ่งหน้า (ระบบเดิมเลื่อนดู) — ถ้าผิด: ปรับขนาดหน้า
- cache `up:KPI:<fy>` และคำสั่งล้าง `clearUpstreamCacheKpi(fy)` แบบ BILL — ถ้าผิด: ไม่มี
- พอร์ต dev server 5179
- dataset ของเส้นแต่ละเส้นได้ stack key ของตัวเอง `'_line' + i` ไม่ใช่ `'_line'` ร่วมกัน เพราะ key ร่วมจะบวกเส้นซ้อนกันในกราฟที่ไม่ stack — ถ้าผิด: เส้นถูกบวกรวมกัน
- หัวคอลัมน์ตาราง KPI คือ "ยุทธศาสตร์" ส่วนเซลล์แสดง "ยุทธ.n" (ไม่ใช่หัว "ยุทธศาสตร์ (ยุทธ.n)") — ถ้าผิด: ไม่มี
- ป้ายสถานะใช้คลาส CSS ที่มีอยู่แล้ว: ok เป็น `badge-ok`, warn เป็น `badge-warn`, bad เป็น `badge-error`, none เป็น `badge-muted`; สถานะโครงการ info ใช้ `st-progress` — ถ้าผิด: สีป้ายต่างไปจากที่คาด ไม่เพิ่ม CSS ใหม่
- การ์ดสรุปกลุ่มตามหน้าเดิม: ประเภทแผนแสดงงบเป็นบาท และ เบิกจ่าย %; สถานะแสดงจำนวนและสัดส่วน % — ถ้าผิด: ตัวเลขการ์ดต่างจากหน้าเดิม
- ไทล์ "คงเหลือ" คือ Σงบ ลบ Σเบิกจ่าย (บันทึกไว้ในคู่มือ 10) ส่วนคอลัมน์ในตารางใช้ค่าของแต่ละโครงการ — ถ้าผิด: ไทล์ต่างจากหน้าเดิมเมื่อชีตมีคงเหลือไม่เท่า งบ ลบ เบิกจ่าย
- `mountStrat` มี hook `onError` เพื่อให้ดูไฟล์ CSV ได้แม้โหลดข้อมูลจากระบบไม่สำเร็จ — ถ้าผิด: หน้าแสดงเฉพาะกล่องข้อผิดพลาด
- การอ่าน CSV ข้ามแถวที่ช่องลำดับว่าง (แถวรวม/หัวกลุ่ม) ตามระบบเดิม (`processCSV`) และอ้างอิงเลข `id` นับเฉพาะแถวที่เก็บ — ถ้าผิด: แถวรวมถูกนับเป็นโครงการและยอดรวมซ้ำ
- กราฟแท่งแนวนอนที่ไม่ระบุ `yUnit` แสดงบาทจากแกน x (`parsed.x`) ไม่ใช่ดัชนีหมวด (`parsed.y`) — ถ้าผิด: tooltip ขึ้น ฿0 ฿1 …
- เพิ่ม `shareUpstreamKeyKpiWithBill()` แบบ `shareUpstreamKeyD70WithBill` สำหรับกรณี KPI70 อยู่โปรเจกต์เดียวกับระบบเรียกเก็บที่ล็อกแล้ว คู่มือ 10 ไม่ให้เขียนทับ `HUB_KEY` — ถ้าผิด: การเขียนทับ `HUB_KEY` ทำให้ BILL, FIN, FKPI อ่านข้อมูลไม่ได้
