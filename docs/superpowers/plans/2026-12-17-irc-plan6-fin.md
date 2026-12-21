# แผน 6: ย้ายโมดูล FIN (แผนเงินบำรุง + PlanFin ของ Super-ERP)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ย้ายแท็บ "แผนเงินบำรุง" (`finance`) และ "PlanFin" (`planfin`) ของ Super-ERP เข้า IRC เป็นโมดูล FIN (การเงินการคลัง) ครบความสามารถเดิม (ไทล์ แท็บย่อย กราฟ 13+6 ชุด ตารางรายได้ การ์ดดุลรายเดือน) โดยข้อมูลผ่าน IRC Hub และไม่มีตัวเลขสมมติ

**Architecture:** หลังบ้านเรียก `DATA70_URL?action=all` แบบ GET ด้วย `fetchUpstreamQuery_` แล้ว **คำนวณบนหลังบ้าน** ตามสูตรของแท็บเดิม: ส่วน `fin` (ตาราง gviz ~50 คอลัมน์) ถูกแปลงเป็นอ็อบเจ็กต์สรุปเดียวกับ `d` ของระบบเดิม ส่วน `planfin` (คำนวณมาแล้วจากต้นทาง) ถูกตัดตามรายการฟิลด์และแปลงเป็นหน่วยล้านบาทหน่วยเดียว ผลที่ตัดแล้วเท่านั้นเข้า cache (`up:D70`, ทุกปีงบใช้ร่วม เพราะต้นทางคืนปีงบของตัวเอง) ตารางดิบ `hrd` `tps` `risk` `uc` และคีย์อื่นไม่ถูกเก็บ หน้าเว็บเป็น ES modules ตามแบบหน้า BILL: ตรรกะแสดงผลเป็นฟังก์ชันบริสุทธิ์ใน `web/js/fin/` แท็บย่อยเลือกด้วย `?tab=`

**Tech Stack:** Google Apps Script (V8), Node 22 `node --test`, ES modules ไม่มี build, Chart.js 4.4.7 (ผ่าน `web/js/ui/charts.js`), ไอคอนใน `web/js/icons.js`

**Spec:** `docs/specs/2026-12-15-irc-phase1-design.md` — หัวข้อ 6 (สิทธิ์), 7.2 (การ์ด FIN: "ตามแท็บแรกของระบบเดิม"), 7.6 (Super-ERP: ตัดตัวเลขสำรอง, cache 5–10 นาที), 9 (`erp.fin`), ตารางแหล่งข้อมูล (DATA70_URL ใช้ใน FIN/FKPI/EXEC), 11, 12 ขั้น 5; หน้าตา: `docs/superpowers/specs/2026-12-16-irc-smarttb-look-design.md`. แผนที่ระบบเดิม (ผู้ควบคุมสรุปจากโค้ด): แท็บ `finance` + `planfin` ของ `Super-ERP-main/index.html`

**ขอบเขต:** แผนนี้ทำเฉพาะ FIN + ตัวโหลด DATA70 ที่ FKPI/EXEC จะต่อยอด (แผน 7 เพิ่มส่วน `tps` `risk` `uc` ในตัวโหลดเดียวกัน) รวมงานค้างจากแผน 5: รวมการตรวจคำตอบ upstream ที่ซ้ำกัน (T1 M5) และทางแก้ HUB_KEY ชนกัน (T6 M6)

## Global Constraints

- ไม่มี build step; CDN ปักรุ่นเท่านั้น (Chart.js 4.4.7 เดิม); UI ภาษาไทย วันที่ พ.ศ.; path relative ใน `web/`; เบราว์เซอร์เรียกได้เฉพาะ IRC Hub + CDN (spec 9)
- ไอคอน: ใช้ชื่อที่มีใน `web/js/icons.js` เท่านั้น (เทสต์ `tests/web/icons.test.js` ตรวจทุกชื่อใน nav/views); HTML ที่ใส่หลัง mount ต้องเรียก `createIcons(root)`; ชื่อที่ **ไม่มี**: pie-chart, trending-up, sparkles, download, copy, info, layers
- ห้ามแสดง 0 หรือเลขสมมติระหว่างโหลด; ไม่มีข้อมูล → "ยังไม่มีข้อมูล"; **ตัดตัวเลขสำรองของระบบเดิมทั้งหมด**: HTML ตัวอย่างของทั้งสองแท็บ (127.51, 131.06, 182.02, "ผ่าน 3/5" ฯลฯ), `renderFinanceCharts` / `renderPlanFinCharts`, ค่า `21.69` และ `26.17`, ชื่อเดือนสำรองปีงบ 2569, เส้น "เป้าหมาย" ของกราฟเงินคงเหลือ, การอ่าน gviz ตรง (`FIN_SHEET_ID`, `PLANFIN_SHEET_ID`), `FIN_WEBAPP_URL`, `PF_WEBAPP_URL`, การกระจายเชิงเส้น (`numMonths = 6`), ข้อความ insight ตัวอย่างที่ค้างเมื่อเงื่อนไขไม่เข้า; ทุกการตรวจสิทธิ์อยู่หลังบ้าน (`actionTable_` + `requireCap_`)
- รูปแบบคำตอบ/รหัส error 7 ตัวตามแผน 1; `gas/src`: top level มีแค่ `function` และ `const` แบบ literal, helper ลงท้าย `_`, ชื่อห้ามซ้ำข้ามไฟล์; แตะ Google เฉพาะใน Services/Store/Main/Setup
- **ตัดตามรายการฟิลด์เสมอ:** คำตอบและ cache มีแค่อ็อบเจ็กต์ที่หลังบ้านสร้าง (`FinOut`, `PfOut` ใน Task 1); ตารางดิบ `fin.table`, `hrd`, `tps`, `risk`, `uc`, `sources` และคีย์อื่นห้ามถึงเบราว์เซอร์และห้ามเข้า cache; ข้อความจากชีตเป็นสตริงตัดที่ 200 ตัวอักษร (ลบอักขระควบคุมแบบ `billStr_`)
- ข้อความ error จากระบบเดิมห้ามส่งต่อถึงผู้ใช้: หน้า HTML/`{error:'forbidden'}` → `UPSTREAM_FAILED` 'ระบบต้นทางปฏิเสธการเข้าถึง'; อื่น ๆ → ข้อความไทยคงที่ใน Task 1/2 (`fin.error`/`planfin.error` จากต้นทางไม่ถูกส่งต่อ)
- ทุกข้อความจากชีต (ชื่อรายการ ชื่อเดือน `period` `warnings` ป้ายผลประเมิน) ต้องผ่าน `html`/`esc` (ระบบเดิมใส่ลง `innerHTML` ตรง ๆ); label ในกราฟ (canvas) ไม่ต้อง escape
- หน่วย: เงินทุกค่าที่ออกจากหลังบ้านเป็น **ล้านบาท ทศนิยม 2 ตำแหน่ง** (`toM(v) = Math.round(Number(v) / 10000) / 100`, ผลรวม/ผลต่าง `round2(x) = Math.round(x * 100) / 100`); เปอร์เซ็นต์เป็นตัวเลขหน่วย % ; ค่าที่คำนวณไม่ได้ (แผนเป็น 0, ต้นทางไม่ส่ง) เป็น `null` ไม่ใช่ 0
- cache: ผลที่ตัดแล้ว `CONFIG.UPSTREAM_TTL_SEC` (5 นาที) คีย์ `up:D70`; ความล้มเหลวระดับการเรียก (HTTP, HTML, `success` ไม่จริง) ห้าม cache; สถานะระดับชีต (`nodata`/`error` ของแต่ละส่วน) cache ได้
- fixture/dev data สังเคราะห์ทั้งหมด; ห้าม commit `.xlsx/.xls/.csv/.pdf/.docx`, `data-private/`, โฟลเดอร์ระบบเดิม 5 โฟลเดอร์
- ผู้ทำงานอ่านไฟล์ระบบเดิมได้เฉพาะ `C:/Projects/Intelligence Revenue Center/Super-ERP-main (2)/Super-ERP-main/index.html` **บรรทัด 1762–1894, 3454–3535, 5305–5687, 6253–6965** (อ่านอย่างเดียว; ผู้ควบคุมตรวจแล้ว: ไม่มีเลข 13 หลัก ไม่มีคีย์ ไม่มีเบอร์โทร ไม่มีคำนำหน้าชื่อ — ส่วนอื่นของไฟล์มีชื่อบุคคล ห้ามเปิด) ห้ามแก้หรือ commit; ห้ามแตะ `data-private/`
- ตัวเลขตรวจรับ (spec 11): หน้า FIN ต้องตรงกับแท็บแผนเงินบำรุงและ PlanFin เดิม — ผู้ใช้ตรวจหลัง deploy (คู่มือ 08)

## Review Focus

1. DATA70 ถูกล็อก/คืนหน้า HTML/`success:false`/หมดเวลา → หน้า FIN และการ์ด FIN ขึ้นข้อความไทยคงที่ ไม่ cache ความล้มเหลว การ์ดอื่นปกติ (Task 2)
2. คำตอบต้นทางมี `hrd` `tps` คีย์แปลก และตารางดิบ `fin.table` → ไม่ถึงเบราว์เซอร์และไม่อยู่ใน cache (Task 2)
3. ชีตเปลี่ยนชื่อแถวรวม/ไม่มี `monthLabels` 12 ชื่อ/`monthsFilled: 0`/ส่วน `fin.error` → สถานะ `error` หรือ `nodata` ที่ระบุชัด หน้าแสดงข้อความ ไม่ใช่ไทล์เลข 0 (Task 1, 3)
4. ชื่อรายการ/ชื่อเดือน/`period`/`warnings`/ป้ายผลประเมินที่มี `<img onerror>` ถูก escape ทุกที่ (ไทล์ insight การ์ดดุล ตาราง การ์ดกองทุน แถบหมายเหตุ) (Task 3, 4)
5. ปีงบของข้อมูลไม่ตรงปีที่เลือก (เช่น ชีตยังเป็น 2569 ขณะเลือก 2570) → แถบ "ข้อมูลที่ได้เป็นของปีงบ …" ในหน้า และการ์ดหน้าแรกเป็น nodata; ปีงบนอกช่วง → `INVALID_INPUT` (Task 2, 3, 4)

---

### Task 1: ตัวแปลงส่วน `fin` และ `planfin` (ฟังก์ชันบริสุทธิ์ ไม่เรียกเครือข่าย)

**Files:**
- Create: `gas/src/Fin.js`, `tests/gas/fin-parse.test.js`, `tests/fixtures/fin.js`

**Interfaces:**
- Consumes: `billStr_`, `billIsObj_` (Bill.js)
- Produces:
  - `finParse_(src)` → `FinOut` จาก `D70.fin` ตามสูตรแท็บเดิม (บรรทัด 6420–6686):
    - `src` ไม่ใช่อ็อบเจ็กต์ → `{ state: 'nodata', fy: null }`
    - `src.error` มีค่า หรือไม่มี `src.table.rows` เป็น array → `{ state: 'error', message: 'อ่านชีตแผนเงินบำรุงไม่สำเร็จ' }`
    - `Number(src.monthsFilled) === 0` → `{ state: 'nodata', fy, period, warnings }`
    - `monthLabels` ไม่ใช่ array ของ 12 ค่า → `{ state: 'error', message: 'ชีตแผนเงินบำรุงไม่มีชื่อเดือนครบ 12 เดือน' }` (ตัดชื่อเดือนสำรองของระบบเดิม)
    - `rows.length < 20` → `{ state: 'error', message: 'ข้อมูลในชีตแผนเงินบำรุงไม่พอ' }`
    - ไม่พบแถว `รวมรายรับ` หรือ `รวมรายจ่าย` → `{ state: 'error', message: 'ไม่พบแถวรวมรายรับหรือรวมรายจ่ายในชีตแผนเงินบำรุง' }`
    - ไม่มีเดือนที่มีผล → `{ state: 'nodata', fy, period, warnings }`
    - สำเร็จ → `{ state: 'ok', fy, period, warnings, monthCount, monthLabels, lastMonthLabel, overview, charts, balanceCards }`
  - การอ่านเซลล์ `cv(r, c)` = `rows[r].c[c].v` ถ้าไม่มี → 0, ค่า falsy → 0 (เหมือนเดิม); ตัวเลขผ่าน `Number()` แล้ว NaN → 0 ก่อน `toM`
  - คอลัมน์ (0-based): ชื่อแถว **2**, แผนทั้งปี **3**, แผนรายเดือน `[4, 8, …, 48]`, ผลรายเดือน `[5, 9, …, 49]`
  - หาแถว (รอบ 1, ข้อความคอลัมน์ 2 ตัดช่องว่าง, `if/else if` ตามลำดับนี้, แถวสุดท้ายที่ตรงชนะ): `/รวมรายรับ/` `/รวมรายจ่าย/` `/รายรับสูง\(ต่ำ/` (หาแต่ไม่ใช้) `/รวมเงินคงเหลือทั้งสิ้น/` `/ประเภทออมทรัพย์/` `/เงินฝากคลัง/` (เฉพาะเมื่อพบแถวรวมรายจ่ายแล้ว) `/หักภาระผูกพัน/`
  - แถวย่อย (รอบ 2): ข้ามถ้าชื่อว่างหรือตรง `/รวมรายรับ|รวมรายจ่าย|รายรับสูง|เงินคงเหลือ|ภาระผูกพัน|กองทุนรอ/`; เก็บเมื่อผลเดือนใดเดือนหนึ่ง `> 0` หรือแผนทั้งปี `> 0`; แถวก่อนแถวรวมรายรับ = รายรับ, ระหว่างสองแถวรวม = รายจ่าย, หลังแถวรวมรายจ่าย = ไม่ใช้
  - กลุ่มรายละเอียด (ใช้คำตรงตามนี้ ตัวแรกที่ตรงชนะ):
    - รายรับดำเนินงาน `/UC|สุขภาพถ้วนหน้า|EMS|ฉุกเฉิน|เบิกจ่ายตรง|กรมบัญชีกลาง|ต้นสังกัด|อปท|ประกันสังคม|แรงงานต่างด้าว|การบริการอื่น|ค่ารักษาพยาบาล/`; รายรับอื่น `/บริจาค|ดอกเบี้ย|อุดหนุน|ช่วยเหลือ|รายรับอื่น/`; ไม่ตรงทั้งคู่ → ดำเนินงาน
    - รายจ่ายบุคลากร `/ค่าจ้าง|ลูกจ้าง|พนักงานกระทรวง|ล่วงเวลา|ค่าตอบแทน|เวรผลัด|เวชปฏิบัติ|เบี้ยเลี้ยง|ฉ\.?5|ฉ\.?11|ฉ\.?12|พ\.ต\.ส|SMC|คลินิกพิเศษ|บุคลากรอื่น|นอกเวลา/`; ดำเนินงาน `/ค่ายา|เวชภัณฑ์|วัสดุการแพทย์|วิทยาศาสตร์|เภสัช|ทันตกรรม|เอ็กซเรย์|ค่าวัสดุ$|สาธารณูปโภค|ค่าใช้สอย|ค่าใช้จ่ายดำเนินงาน/`; ลงทุน `/ครุภัณฑ์|ที่ดิน|สิ่งก่อสร้าง|ค่าเสื่อม/`; อื่น
  - กลุ่มกราฟซ้อน (ตัวแรกที่ตรงชนะ): รายรับ UC `/UC|สปสช|สุขภาพถ้วนหน้า|EMS|ฉุกเฉิน/`, เบิกจ่ายตรง `/เบิกจ่ายตรง|กรมบัญชีกลาง/`, ค่ารักษาอื่น `/ค่ารักษาพยาบาล|ประกันสังคม|ต้นสังกัด|อปท|แรงงานต่างด้าว|การบริการอื่น/`; รายจ่ายบุคลากร `/ค่าจ้าง|ค่าตอบแทน|เบี้ยเลี้ยง|พ\.ต\.ส|ฉ\.?5|ฉ\.?11|ฉ\.?12|SMC|ล่วงเวลา|บุคลากร/`, ยา `/^ค่ายา$/` (ชื่อหลังตัดช่องว่าง), วัสดุการแพทย์ `/วัสดุการแพทย์/`
  - เดือนที่มีผล = เดือน `m` ที่ผลของแถวรวมรายรับ `> 0` (**ไม่จำเป็นต้องต่อกัน** เหมือนเดิม); `mc` = จำนวนเดือนนั้น; `monthLabels` = ชื่อเดือนของเดือนที่มีผลเท่านั้น
  - `overview`: `incTotal` `expTotal` (ผลรวมผล), `incPlanAccum` `expPlanAccum` (ผลรวมแผนรายเดือนของเดือนที่มีผล), `incPlanYear` `expPlanYear` (คอลัมน์ 3), `incPctYear` `expPctYear` = `Math.round(act / planYear * 10000) / 100` (แผนทั้งปี ≤ 0 → `null`), `balTotal`, `deficitMonths` (จำนวนเดือนที่ `incTotal[i] - expTotal[i] < 0`), `cashTotal` `cashSavings` `cashTreasury` (ค่าของเดือนที่มีผลเดือนสุดท้าย; ไม่พบแถว → `null`), `obligation` (คอลัมน์ 3 ของแถวหักภาระผูกพัน; ไม่พบ → `null`), `netCash` = `cashTotal - obligation` (ตัวใดเป็น null → `null`)
  - `charts` (array ยาว `mc`): `incTotal` `expTotal` `balance` `cashTotal` `cashSavings` `cashTreasury` (ไม่พบแถว → `[]`), `incPlan` `expPlan` (แผนรายเดือนของเดือนที่มีผล), `incUC` `incCBC` `incSVC`, `incOther` = **ส่วนที่เหลือ** `incTotal - UC - CBC - SVC` (round2; ตรงกับกราฟเดิม), `expPers` `expDrug` `expMed`, `expOther` = `expTotal - pers - drug - med`, `incPlanMonthly` = `round2(incPlanAccum / mc)` (สเกลาร์), รายละเอียด `incOpsDetail` `incOtherDetail` `expPersDetail` `expOpsDetail` `expInvestDetail` `expOtherDetail` = `[{ name, monthly[] }]` เฉพาะแถวที่มีค่าเดือนที่มีผล `> 0`, สูงสุด 40 รายการต่อกลุ่ม
  - `balanceCards` = `[{ label: monthLabels[i], value: balance[i] }…, { label: 'รวม ' + mc + ' เดือน', value: balTotal }]`
  - `fy` = `Number(src.fy)` ถ้าเป็นเลข 4 หลักไม่งั้น `null`; `period` สตริง; `warnings` = สตริงไม่เกิน 10 ข้อ; ชื่อทุกตัวผ่าน `billStr_`
  - `pfClean_(src)` → `PfOut` จาก `D70.planfin`:
    - ไม่ใช่อ็อบเจ็กต์ → `{ state: 'nodata', fy: null }`; `src.error` มีค่า → `{ state: 'error', message: 'อ่านชีต PlanFin ไม่สำเร็จ' }`; `src.status !== 'ok'` → `{ state: 'nodata', fy }`
    - `monthLabels` สตริงไม่เกิน 12; `monthCount` = `Number(src.monthCount)` ถ้าเป็นเลข 1–12 ไม่งั้น `monthLabels.length` (ตัดค่าเริ่ม 6 ของระบบเดิม); ได้ 0 → `{ state: 'nodata', fy }`
    - เงิน `pfMoney_(obj, base)`: `obj[base + 'M']` ถ้าเป็นเลข finite → round2; ไม่งั้น `obj[base]` เลข finite → `round2(obj[base] / 1e6)`; ไม่งั้น `null`
    - สำเร็จ → `{ state: 'ok', fy, period, monthCount, monthLabels, lastMonthLabel, revenue: { planYear, planMonth, actual }, expense: { planYear, planMonth, actual }, netIncome, ebitda, niMargin, assessment, revItems, expItems, trend: { revPlan, revAct, expPlan, expAct, ni }, niMonthly, pctDiff: { rev, exp } }`
    - `netIncome` = `pfMoney_(src.netIncome, 'actual')`, `ebitda` = `pfMoney_(src.ebitda, 'actual')`, `niMargin` = เลข finite → round2 ไม่งั้น `null`, `assessment` = `billStr_(src.assessment.label)` หรือ `null`
    - รายการ `revItems`/`expItems` (สูงสุด 60): `{ name, planYear, planMonth, actual, pct }` เงินผ่าน `pfMoney_`; `pct` = `src.pct` ถ้าเลข finite (round2) ไม่งั้น `(actual - planMonth) / planMonth * 100` (round2) เมื่อ `planMonth > 0` ไม่งั้น `null`
    - `trend.*` และ `pctDiff.*`: array ไม่เกิน 12 ค่า แต่ละค่าเลข finite → round2 ไม่งั้น `null`; `trend` เป็น **ยอดสะสม** (เหมือนเดิม); `niMonthly[0] = ni[0]`, `niMonthly[j] = round2(ni[j] - ni[j-1])` (ค่าใดเป็น null → null; ไม่เติม 0)

- [ ] **Step 1: fixture สังเคราะห์** `tests/fixtures/fin.js` export `finTableRows()` (ตาราง gviz `{ c: [{ v }] }` 23 แถว 50 คอลัมน์; 3 เดือนแรกมีผล เดือนอื่นผล 0), `FIN_MONTHS` (12 ชื่อ `'ต.ค.69'`…`'ก.ย.70'`), `finSource()` = `{ table: { rows }, monthLabels: FIN_MONTHS, monthsFilled: 3, fy: 2570, period: 'ต.ค. 69 – ธ.ค. 69' }`, `pfSource()` ตามค่าใน Step 2; แถว (ชื่อ คอลัมน์ 2 · แผนทั้งปีคอลัมน์ 3 · แผนรายเดือนทุกเดือน · ผล 3 เดือน หน่วยบาท):
  - 0 `'แผนเงินบำรุง'`, 1 `'รายรับ'` (ไม่มีตัวเลข)
  - 2 `'รายรับค่ารักษาพยาบาล UC สำหรับโครงการสุขภาพถ้วนหน้า'` 120e6 · 10e6 · [12e6, 9e6, 11e6]
  - 3 `'รายรับค่ารักษาเบิกจ่ายตรงกรมบัญชีกลาง'` 36e6 · 3e6 · [3e6, 2.5e6, 3.5e6]
  - 4 `'รายรับประกันสังคม'` 12e6 · 1e6 · [1e6, 1e6, 1e6]
  - 5 `'รายรับเงินบริจาค'` 1.2e6 · 0.1e6 · [0.2e6, 0, 0.1e6]
  - 6 `'ดอกเบี้ยเงินฝาก'` 0.6e6 · 0.05e6 · [0, 0, 0.15e6]
  - 7 `'ค่าธรรมเนียมจอดรถ'` 3.6e6 · 0.3e6 · [0.3e6, 0.3e6, 0.3e6]
  - 8 `'รวมรายรับ'` 173.4e6 · 14.45e6 · [16.5e6, 12.8e6, 16.05e6]
  - 9 `'รายจ่าย'` (ไม่มีตัวเลข)
  - 10 `'ค่าจ้างลูกจ้างชั่วคราว'` 24e6 · 2e6 · [2e6, 2e6, 2.2e6]
  - 11 `'ค่าตอบแทนเวรผลัด'` 18e6 · 1.5e6 · [1.5e6, 1.5e6, 1.5e6]
  - 12 `'ค่ายา'` 48e6 · 4e6 · [5e6, 3e6, 6e6]
  - 13 `'ค่าวัสดุการแพทย์'` 12e6 · 1e6 · [1e6, 1e6, 1e6]
  - 14 `'ค่าสาธารณูปโภค'` 6e6 · 0.5e6 · [0.5e6, 0.5e6, 0.5e6]
  - 15 `'ค่าครุภัณฑ์'` 6e6 · 0.5e6 · [0, 5e6, 0]
  - 16 `'ค่าใช้จ่ายอื่น'` 2.4e6 · 0.2e6 · [0.2e6, 0.2e6, 0.2e6]
  - 17 `'รวมรายจ่าย'` 116.4e6 · 9.7e6 · [10.2e6, 13.2e6, 11.4e6]
  - 18 `'รายรับสูง(ต่ำ)กว่ารายจ่าย'` · · [6.3e6, -0.4e6, 4.65e6]
  - 19 `'เงินฝากธนาคารประเภทออมทรัพย์'` · · [20e6, 19.6e6, 24.25e6]
  - 20 `'เงินฝากคลัง'` · · [5e6, 5e6, 5e6]
  - 21 `'รวมเงินคงเหลือทั้งสิ้น'` · · [25e6, 24.6e6, 29.25e6]
  - 22 `'หักภาระผูกพัน'` 30e6 · ·
- [ ] **Step 2: เทสต์ที่ล้มเหลว** `tests/gas/fin-parse.test.js`
  - `finParse_(finSource())`: `state 'ok'`, `monthCount 3`, `monthLabels ['ต.ค.69','พ.ย.69','ธ.ค.69']`, `lastMonthLabel 'ธ.ค.69'`; `overview` = `{ incTotal 45.35, incPlanAccum 43.35, incPlanYear 173.4, incPctYear 26.15, expTotal 34.8, expPlanAccum 29.1, expPlanYear 116.4, expPctYear 29.9, balTotal 10.55, deficitMonths 1, cashTotal 29.25, cashSavings 24.25, cashTreasury 5, obligation 30, netCash -0.75 }`
  - `charts`: `incTotal [16.5,12.8,16.05]`, `expTotal [10.2,13.2,11.4]`, `balance [6.3,-0.4,4.65]`, `incUC [12,9,11]`, `incCBC [3,2.5,3.5]`, `incSVC [1,1,1]`, `incOther [0.5,0.3,0.55]`, `expPers [3.5,3.5,3.7]`, `expDrug [5,3,6]`, `expMed [1,1,1]`, `expOther [0.7,5.7,0.7]`, `incPlanMonthly 14.45`, `incPlan [14.45,14.45,14.45]`; ชื่อใน `incOpsDetail` = แถว 2,3,4,7; `incOtherDetail` = แถว 5,6; `expPersDetail` = 10,11; `expOpsDetail` = 12,13,14; `expInvestDetail` = 15; `expOtherDetail` = 16
  - `balanceCards` ตัวสุดท้าย `{ label: 'รวม 3 เดือน', value: 10.55 }`
  - เดือนไม่ต่อกัน: ผลแถว 8 เดือนที่ 2 = 0 → `monthCount 2`, `monthLabels ['ต.ค.69','ธ.ค.69']`
  - สถานะ: `monthsFilled: 0` → nodata มี `warnings`; `error: 'x'` → error ข้อความไม่มี `x`; `monthLabels` 11 ชื่อ → error; ตัดแถวเหลือ 19 → error; เปลี่ยนชื่อแถว 8 เป็น `'รวมรับ'` → error 'ไม่พบแถวรวม…'; ไม่มีแถว 22 → `obligation null`, `netCash null`; `planYear` แถว 8 = 0 → `incPctYear null`
  - ชื่อแถว 2 = `'<img src=x onerror=alert(1)>UC'` ผ่านได้เป็นสตริงตัด 200 (escape ที่หน้าเว็บ); ชื่อยาว 300 ตัว → 200
  - `pfSource()` = `{ status: 'ok', fy: 2570, period: 'ต.ค. 69 – ธ.ค. 69', monthCount: 3, monthLabels: ['ต.ค.69','พ.ย.69','ธ.ค.69'], lastMonthLabel: 'ธ.ค.69', revenue: { planYear: 180e6, planMonth: 45e6, actual: 46.8e6, planYearM: 180, planMonthM: 45, actualM: 46.8 }, expense: { planYear: 170e6, planMonth: 42.5e6, actual: 41e6 }, netIncome: { actualM: 5.8 }, ebitda: { actualM: 7.1 }, niMargin: 12.39, assessment: { label: 'ผ่าน 2/3' }, revItems: [{ name: 'รายได้ค่ารักษา UC', planYear: 120e6, planMonth: 30e6, actual: 31.5e6, pct: 5 }, { name: 'รายได้อื่น', planYear: 0, planMonth: 0, actual: 0.3e6 }], expItems: [{ name: 'ค่าตอบแทน', planYear: 60e6, planMonth: 15e6, actual: 14e6 }], trend: { revPlan: [15,30,45], revAct: [16,31,46.8], expPlan: [14,28.3,42.5], expAct: [13.5,27,41], ni: [2.5,4,5.8] }, pctDiff: { rev: [6.67,3.33,4], exp: [-3.57,-4.59,-3.53] }, secretRows: [{ hn: '1' }] }`
  - `pfClean_(pfSource())`: `revenue { planYear 180, planMonth 45, actual 46.8 }`, `expense { planYear 170, planMonth 42.5, actual 41 }` (จากเงินดิบ), `netIncome 5.8`, `ebitda 7.1`, `niMargin 12.39`, `assessment 'ผ่าน 2/3'`, `revItems[0].pct 5`, `revItems[1].pct null`, `expItems[0].pct -6.67`, `niMonthly [2.5,1.5,1.8]`; ผลไม่มีคีย์ `secretRows`; `monthCount` หายและ `monthLabels` 3 ชื่อ → 3; `status: 'error'` → nodata; `error: 'SECRET'` → error ข้อความไม่มี `SECRET`; ไม่มี `ebitda` → `null`
- [ ] **Step 3: รันให้ล้ม** — `node --test tests/gas/fin-parse.test.js` → FAIL (ยังไม่มี `finParse_`)
- [ ] **Step 4: เขียน** `gas/src/Fin.js` ตาม Interfaces (ค่าคงที่เป็น literal `const` เช่น `FIN_PLAN_COLS`, `FIN_RESULT_COLS`, regex ทั้งชุด)
- [ ] **Step 5: รันผ่าน** — `node --test tests/gas/fin-parse.test.js` แล้ว `npm test`
- [ ] **Step 6: Commit** — `git commit -m "feat(fin): finance sheet parser and PlanFin cleaner (legacy formulas, million baht)"`

---

### Task 2: หลังบ้าน `erp.fin`, ตัวโหลด DATA70, การ์ดหน้าแรก FIN และ Setup

**Files:**
- Modify: `gas/src/Fin.js`, `gas/src/Config.js` (`UPSTREAMS.D70`), `gas/src/Upstream.js`, `gas/src/Router.js`, `gas/src/Home.js`, `gas/src/Setup.js`, `tests/gas/router.test.js`, `tests/gas/home.test.js`, `tests/gas/upstream.test.js` (ถ้าต้องเพิ่ม), `tests/gas/setup.test.js`
- Create: `tests/gas/fin.test.js`

**Interfaces:**
- Consumes: `finParse_`, `pfClean_` (Task 1), `fetchUpstreamQuery_`, `cachePutJson_`/`cacheGetJson_`, `clearUpstreamCache_`, `newUpstreamKey_`, `billParseFy_`, `billFyInRange_`, `apiError_`, `isApiError_`
- Produces:
  - `UPSTREAMS.D70 = { url: 'https://script.google.com/macros/s/AKfycbyMOLe9Dv8tbAbDPlybZW0z1E8UekssbqQ1LMToivA_PvuGvKAIEcc9OF-qtxnQx2iPMA/exec' }`
  - **รวมการตรวจคำตอบ (งานค้าง M5):** `upstreamParse_(res)` ใน Upstream.js รับผล `svc.http.*` → อ็อบเจ็กต์ที่ parse แล้ว; ไม่ใช่ 200 → `UPSTREAM_FAILED`; ข้อความขึ้นต้น `<` → 'ระบบต้นทางปฏิเสธการเข้าถึง'; JSON เสีย/ไม่ใช่อ็อบเจ็กต์ → `UPSTREAM_FAILED`; `fetchUpstream_`, `fetchUpstreamQuery_`, `postUpstream_` ใช้ตัวนี้ **พฤติกรรมเดิมทุกกรณี** (รวมกรณี array ที่แต่ละตัวรับ/ไม่รับเหมือนเดิม และกฎ `error` ของแต่ละตัว) — เทสต์ upstream/bill/inst/chart เดิมต้องผ่านโดยไม่แก้
  - `d70Load_(svc)` → `{ fiscalYear, fin, planfin, fetchedAt }` cache `up:D70`; เรียก `fetchUpstreamQuery_(svc, 'D70', { action: 'all' })`; `body.error === 'forbidden'` → 'ระบบต้นทางปฏิเสธการเข้าถึง'; `success !== true` หรือ error อื่นจากการเรียก → `UPSTREAM_FAILED` 'ดึงข้อมูลการเงินไม่สำเร็จ' (ไม่ cache); `fin` = `finParse_(body.fin)`, `planfin` = `pfClean_(body.planfin)`, `fiscalYear` = เลข 4 หลักหรือ `null`; ของที่ cache มีแค่ 4 คีย์นี้
  - action `erp.fin { fy }` cap `view.summary` → `{ fin, planfin }` (ผลของ `d70Load_`); `fy` ผ่าน `billParseFy_` (นอกช่วง `CONFIG.FIRST_FY`..ปีงบปัจจุบัน หรือ `'all'` → `INVALID_INPUT`); `ctx.cachedAt = fetchedAt`; ต้นทางไม่รับ `fy` — หน้าเว็บเทียบ `fin.fy`/`planfin.fy` กับปีที่เลือกเอง
  - `finHomeCard_(svc, fy)` (ลงทะเบียน `FIN` ใน `homeProviders_`): `!billFyInRange_(svc, fy)` → `{ state: 'nodata' }`; `fin.state === 'error'` → throw `UPSTREAM_FAILED` ด้วย `fin.message`; `fin.state !== 'ok'` หรือ `fin.fy` เป็นเลขที่ไม่ใช่ `fy` → `{ state: 'nodata' }`; ไม่งั้น `{ state: 'ok', badge: null, metrics: [{ label: 'รายรับรวม', value: overview.incTotal, unit: 'ล้านบาท' }, { label: 'รายจ่ายรวม', value: overview.expTotal, unit: 'ล้านบาท' }] }` (spec 7.2: ป้ายหลัก "–", ตัวเลขตามไทล์ 1–2 ของแท็บแผนเงินบำรุง)
  - Setup (editor): `makeUpstreamKeyD70()` (ข้อความ log แบบ `makeUpstreamKeyBill`), `shareUpstreamKeyD70WithBill()` คัดลอกค่า `UPSTREAM_KEY_BILL` ไปเป็น `UPSTREAM_KEY_D70` แล้วล้าง cache `D70` (ใช้เมื่อ DATA70 อยู่ในโปรเจกต์ Apps Script เดียวกับระบบเรียกเก็บ จึงมี HUB_KEY ตัวเดียว — งานค้าง M6; ไม่มีคีย์ BILL → log ข้อความไทยว่าให้รัน `makeUpstreamKeyBill` ก่อน ไม่เขียนอะไร; ห้าม log ค่าคีย์), `clearUpstreamCacheD70()`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/gas/fin.test.js` (ใช้ `finSource()`/`pfSource()` จาก Task 1 ห่อเป็น `{ success: true, fiscalYear: 2570, sources: { fin: 'x' }, fin, planfin, hrd: { grandTotal: 9, staff: [{ name: 'ก' }] }, tps: { score: 1 }, debug: 'x' }`)
  - `erp.fin { fy: 2570 }` เรียก URL ที่มี `action=all` (และ `k=` เมื่อตั้ง `UPSTREAM_KEY_D70`); คำตอบมีแค่ `fin` และ `planfin`; ข้อความ JSON ของคำตอบและของ cache `up:D70` ไม่มี `hrd`, `tps`, `debug`, `sources`, `table`, `secretRows`; เรียกซ้ำภายใน TTL ไม่เรียก upstream ใหม่; `meta.cachedAt` มีค่า
  - fy `'abc'`/`2400`/`'all'` → `INVALID_INPUT`; ไม่มี token → ok
  - upstream `success:false` → `UPSTREAM_FAILED` 'ดึงข้อมูลการเงินไม่สำเร็จ' และครั้งถัดไปไปถึง upstream อีก; หน้า HTML / `{error:'forbidden'}` → 'ระบบต้นทางปฏิเสธการเข้าถึง'; `{error:'SECRETTEXT'}` → ข้อความไม่มี `SECRETTEXT`; HTTP 500 → `UPSTREAM_FAILED`
  - `fin.error` ในต้นทาง → `fin.state 'error'` แต่ `planfin.state 'ok'` (ส่วนหนึ่งเสียไม่ล้มทั้งหมด)
  - การ์ด: ok พร้อม `metrics` 45.35 / 34.8 หน่วย 'ล้านบาท' `badge null`; `fin.fy` 2569 ขณะขอ 2570 → nodata; `monthsFilled 0` → nodata; `fin.error` → การ์ด FIN เป็น error การ์ดอื่นปกติ; upstream ล้ม → การ์ด FIN error การ์ดอื่นปกติ
  - Setup: `shareUpstreamKeyD70WithBill` ตั้ง `UPSTREAM_KEY_D70` เท่ากับ `UPSTREAM_KEY_BILL`; ไม่มีคีย์ BILL → ไม่ตั้งค่า; log ไม่มีค่าคีย์
  - router test: รายการ action มี `erp.fin`
- [ ] **Step 2: รันให้ล้ม** — `node --test tests/gas/fin.test.js` → FAIL
- [ ] **Step 3: เขียน** ตาม Interfaces (รวม `upstreamParse_` โดยไม่เปลี่ยนพฤติกรรม)
- [ ] **Step 4: รันผ่าน** — `node --test tests/gas/fin.test.js tests/gas/upstream.test.js tests/gas/router.test.js tests/gas/home.test.js tests/gas/setup.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(fin): erp.fin via DATA70 with whitelist cache, FIN home card, setup; share upstream response checks"`

---

### Task 3: หน้าเว็บ `#/fin` (แผนเงินบำรุง) และเมนู FIN

**Files:**
- Create: `web/js/fin/model.js`, `web/js/views/fin-dashboard.js`, `tests/web/fin-views.test.js`
- Modify: `web/js/ui/charts.js`, `web/js/nav.js`, `web/js/app.js`, `tests/web/nav.test.js`

**Interfaces:**
- Consumes: `erp.fin` → `{ fin: FinOut, planfin: PfOut }` (Task 1–2); `billFyNote(fy, fyReturned)` (`web/js/bill/model.js`); `tlmKpiTileHtml` (`{ icon, st, label, value, sub }`, st ∈ ok/warn/bad/info/none); `barChart`, `lineChart`, `chartRegistry`, `CHART_COLORS`; `pageHead`; `getFy() ?? currentFyBE()`
- Produces:
  - charts.js: `barChart` รับ `s.colors` (array สีรายแท่ง แทน `color`); `lineChart` รับ `s.dash` (`borderDash`) และ `yUnit` แบบเดียวกับ `barChart` (ticks และ tooltip ต่อท้ายหน่วย ไม่ใช้รูปแบบบาท) — การเรียกเดิมทุกที่ทำงานเหมือนเดิม
  - `FIN_TABS = [{ key: 'ov', label: 'ภาพรวม' }, { key: 'income', label: 'วิเคราะห์รายรับ' }, { key: 'expense', label: 'วิเคราะห์รายจ่าย' }, { key: 'balance', label: 'ดุลรายรับ–รายจ่าย' }, { key: 'cash', label: 'เงินคงเหลือ' }]`; `finTabOf(query)` → key ที่ถูกต้องหรือ `'ov'`
  - `fmtM(v)` → เงินล้านบาททศนิยม 2 ตำแหน่ง **เสมอ** (`Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })`, null → '—'; `fmtNum` ใช้ไม่ได้เพราะเลขเต็มแสดงไม่มีทศนิยม); เปอร์เซ็นต์ของแผนปีใช้ `toFixed(1)` เหมือนระบบเดิม
  - `finTiles(f)` → 4 ไทล์:
    1. `wallet` `'รายรับรวม ' + mc + ' เดือน'`, value `incTotal + ' ล้านบาท'`, sub `'แผนสะสม X ลบ. · Y% ของแผนปี'`, st `ok` ถ้า `incPctYear >= 40` ไม่งั้น `warn` (null → sub แสดง '—' และ st `none`)
    2. `receipt` `'รายจ่ายรวม ' + mc + ' เดือน'`, st `bad` ถ้า `expPctYear > 50` ไม่งั้น `warn`
    3. `activity` `'ดุลสะสม'`, value มีเครื่องหมาย `+`/`−` (U+2212), sub `'รายรับมากกว่ารายจ่าย'`/`'รายจ่ายมากกว่ารายรับ'`, st `ok`/`bad`
    4. `banknote` `'เงินคงเหลือ ' + lastMonthLabel`, value `cashTotal`, sub `'ออมทรัพย์ X ลบ. + ฝากคลัง Y ลบ.'`, st `info`; `cashTotal null` → value '—'
  - `finInsights(f)` → `{ ov, income, expense, cash }` แต่ละตัว `{ tone: 'good'|'warn', strong, text }` หรือ `null` (ไม่มีข้อความตัวอย่าง):
    - ov: `balTotal < 0` → warn `'รายจ่ายสูงกว่ารายรับสะสม X ล้านบาท'` + (ถ้า `deficitMonths > 0`) `'ใน N เดือนมีเดือนรายจ่ายสูงกว่ารายรับ D เดือน'`; ไม่งั้น good `'รายรับสูงกว่ารายจ่ายสะสม X ล้านบาท'`
    - income: เดือนที่ `incUC` สูงสุด เทียบ `incPlanMonthly`: `pct = Math.round((maxUC - incPlanMonthly) / incPlanMonthly * 100)` เมื่อแผน > 0; เฉพาะ `pct > 50` → warn `'<เดือน> รายรับ UC สูงผิดปกติ X ล้านบาท'` text `'เทียบแผนรายเดือน P ลบ. (+pct%)'`; ไม่งั้น `null`
    - expense: `max(expDrug) > 5` → warn `'ค่ายา <เดือน> สูง X ล้านบาท'`; ไม่งั้น `null`
    - cash: `obligation > 0` → `'เงินคงเหลือ <เดือน> = X ลบ. แต่ภาระผูกพัน Y ลบ.'` text `'สุทธิ = Z ลบ.'`, tone warn ถ้า `netCash < 0` ไม่งั้น good; ไม่งั้น `null`
  - `finBalanceCards(f)` → `[{ label, value, st, pill }]`: st `ok` (`>= 0`) / `warn` (`> -2`) / `bad`; pill `'บวก ✓'`/`'ลบ ✗'`; การ์ดรวม (ตัวสุดท้าย) pill `'เกินดุล'`/`'ต้องติดตาม'`; value `'+X M฿'`/`'−X M฿'`
  - `finCumulative(f)` → `{ inc[], exp[] }` ยอดสะสม round2
  - `finDetailSeries(list, palette, labelFn)` → series `[{ label, data, color }]` สีวนตาม palette; ชื่อในกราฟ: รายรับดำเนินงานตัด `'รายรับค่ารักษาพยาบาล'` และ `'สำหรับโครงการสุขภาพถ้วนหน้า '`; รายรับอื่นตัด `'รายรับ'`; รายจ่ายบุคลากร/ลงทุน/อื่นตัดที่ 25 ตัว ดำเนินงาน 20 ตัว (palette ตามระบบเดิมในแผนที่ บรรทัด 6827–6875)
  - view `#/fin` (`mount(root, { query })`): หัวหน้า `pageHead({ eyebrow: 'รายได้-การเงิน', title: 'แผนเงินบำรุง', desc: 'ปีงบ ' + fy + ' · รายงานรายรับ–รายจ่ายเงินบำรุง' })`; skeleton ขณะโหลด (`aria-busy`); แถบหมายเหตุ: `billFyNote(fy, fin.fy)`, `period`, `warnings` (escape); `state 'error'` → กล่อง error พร้อม `fin.message`; `nodata` → "ยังไม่มีข้อมูล"; ปุ่มแท็บ `data-tab` `aria-pressed` เปลี่ยนแท็บด้วย `history.replaceState` เป็น `#/fin?tab=<key>` แล้ววาดใหม่ (ทำลายกราฟเก่าด้วย `chartRegistry`); กราฟต่อแท็บตามแผนที่ (หน่วยแกน ' ลบ.'):
    - ov: ไทล์ 4, insight ov, `fin_bar` (รายรับ/รายจ่าย + เส้นประ `'แผนเฉลี่ย X ลบ./เดือน'` จาก `incPlanMonthly`), `fin_bal` (สีรายแท่งเขียว/แดง), `fin_cumulative` (เส้นสะสม 2 เส้น)
    - income: `fin_inc` (UC/เบิกจ่ายตรง/ค่ารักษาอื่น/รายรับอื่น + เส้นแผนเฉลี่ย), `fin_inc_ops`, `fin_inc_other` (ซ้อน), insight income
    - expense: `fin_expStack` (บุคลากร/ยา/วัสดุการแพทย์/อื่น ๆ ซ้อน), `fin_exp_pers`, `fin_exp_ops`, `fin_exp_invest`, `fin_exp_other` (ซ้อน), insight expense
    - balance: การ์ดดุลรายเดือน, `fin_bal_compare`, `fin_bal_bar`
    - cash: `fin_cash` (เส้นเงินคงเหลือ **ไม่มีเส้นเป้าหมาย**), insight cash
    - กลุ่มรายละเอียดว่าง → การ์ดนั้นแสดง "ยังไม่มีข้อมูล" แทนกราฟ; ไม่มี Chart.js → ซ่อนกล่องกราฟ
  - nav: FIN `live: true`, `routes: { dashboard: '#/fin' }`, `sub: { label: 'การเงินการคลัง', icon: 'wallet' }`, `short: { dashboard: 'แผนเงินบำรุง' }`, `extra: [{ label: 'PlanFin', href: '#/fin/planfin', cap: 'view.summary', icon: 'line-chart' }]`; app.js เพิ่ม pattern `'fin'` (pattern `'fin/planfin'` เพิ่มใน Task 4)

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/fin-views.test.js` (ข้อมูลจาก `G.finParse_(finSource())` ผ่าน `loadGas` แบบ `bill-views.test.js`)
  - `finTiles`: 4 ไทล์; ไทล์ 1 value `'45.35 ล้านบาท'` sub มี `'43.35'` และ `(26.15).toFixed(1) + '%'` st `warn`; ไทล์ 2 st `warn`; ไทล์ 3 value ขึ้นต้น `'+'` st `ok`; ไทล์ 4 label `'เงินคงเหลือ ธ.ค.69'` value `'29.25 ล้านบาท'` sub มี `'ฝากคลัง 5.00 ลบ.'`
  - `finInsights`: ov good; ตั้ง `balTotal -3` `deficitMonths 0` → warn และไม่มีคำว่า `'0 เดือน'`; income `null` (UC สูงสุด 12 เทียบ 14.45); ตั้ง `incUC [30, 9, 11]` → มี `'+108%'`; expense ได้ (ค่ายา 6 > 5) มี `'ธ.ค.69'`; cash tone warn (`netCash -0.75`); `obligation null` → cash `null`
  - `finBalanceCards`: 4 ใบ; `-0.4` → st `warn` pill `'ลบ ✗'`; ใบรวม pill `'เกินดุล'`; value `'−0.40 M฿'`
  - `finCumulative`: `inc [16.5, 29.3, 45.35]`
  - `finTabOf({ tab: 'cash' })` → `'cash'`; `{ tab: 'x' }` → `'ov'`
  - escape: ชื่อเดือนและ `period`/`warnings` เป็น `<img src=x onerror=alert(1)>` → HTML ของไทล์ insight การ์ดดุล และแถบหมายเหตุไม่มี `<img` ดิบ (ใช้ฟังก์ชันสร้าง HTML ที่ export จาก view เช่น `finBodyHtml(f, tab, fy)`)
  - สถานะ: `{ state: 'nodata' }` → HTML มี 'ยังไม่มีข้อมูล' ไม่มีไทล์; `{ state: 'error', message: 'ข' }` → มี 'ข'; `fin.fy 2569` ขอ 2570 → มี 'ข้อมูลที่ได้เป็นของปีงบ 2569'
  - charts.js: ด้วย `globalThis.Chart` ปลอมที่เก็บ config — `barChart` ที่มี `colors` ได้ `backgroundColor` เป็น array; `lineChart` ที่มี `dash` ได้ `borderDash`; `yUnit: ' ลบ.'` ticks ต่อท้าย ' ลบ.'
  - nav test: FIN live, เมนูย่อย 'การเงินการคลัง' มี 'แผนเงินบำรุง' และ 'PlanFin'
- [ ] **Step 2: รันให้ล้ม** — `node --test tests/web/fin-views.test.js` → FAIL
- [ ] **Step 3: เขียน** ตาม Interfaces
- [ ] **Step 4: รันผ่าน** — `node --test tests/web/fin-views.test.js tests/web/nav.test.js tests/web/icons.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(fin): finance plan page with five tabs, legacy charts and no sample figures"`

---

### Task 4: หน้าเว็บ `#/fin/planfin`

**Files:**
- Create: `web/js/fin/planfin.js`, `web/js/views/fin-planfin.js`, `tests/web/fin-planfin.test.js`
- Modify: `web/js/app.js`

**Interfaces:**
- Consumes: `erp.fin` → `planfin: PfOut` (Task 1–2); charts.js (`colors`, `dash`, `yUnit` จาก Task 3); `doughnutChart`; `billFyNote`; `tlmKpiTileHtml`; รูปแบบแท็บ/แถบหมายเหตุของ `fin-dashboard.js`
- Produces:
  - `PF_TABS = [{ key: 'ov', label: 'ภาพรวม' }, { key: 'rev', label: 'วิเคราะห์รายได้' }, { key: 'exp', label: 'วิเคราะห์ค่าใช้จ่าย' }, { key: 'assess', label: 'ผลประเมิน' }]`; `pfTabOf(query)`
  - `pfDerived(p)` → `{ revPct, expPct, niPlan, niDiffPct, margin, expSaved }`: `revPct` = `(actual - planMonth) / planMonth * 100` round2 (`planMonth > 0` ไม่งั้น `null`), `expPct` เช่นเดียวกัน; `niPlan` = `revenue.planMonth - expense.planMonth` (ตัวใด null → null); `niDiffPct` = `(netIncome - niPlan) / |niPlan| * 100` ทศนิยม 1 (`niPlan` 0/null → null); `margin` = `niMargin` ถ้ามี ไม่งั้น `netIncome / revenue.actual * 100` ทศนิยม 1 (`actual > 0`); `expSaved` = `expense.planMonth - expense.actual`
  - `pfTiles(p)` → 6 ไทล์: `'รายได้สะสม'` (sub `'แผน X ลบ. · ปี Y ลบ.'` + `'▲ +x% vs แผน'`/`'▼ x% vs แผน'`, st `ok` ถ้า `revPct >= -5` ไม่งั้น `warn`), `'ค่าใช้จ่ายสะสม'` (`'▼ ประหยัด x%'` เมื่อ `expPct <= 0` ไม่งั้น `'▲ เกิน +x%'`; st `ok` ถ้า `expPct <= 5` ไม่งั้น `bad`), `'กำไรสุทธิ (NI)'` (sub `'แผน X ลบ.'` + ทิศทาง `niDiffPct`; st `ok`/`warn`), `'EBITDA'` (ค่าอย่างเดียว ไม่มีแผน/% — ระบบเดิมไม่เคยมีค่าจริง), `'ผลประเมิน PlanFin'` (value = `assessment` หรือ '—'), `'NI Margin'` (`margin + '%'`, sub `'NI X / รายได้ Y'`); ค่า null → '—'
  - `pfInsight(p)` → `{ tone, strong, text }`: `'NI สะสม X ล้านบาท'`, text `'ค่าใช้จ่ายประหยัด Y ลบ.'` (`expSaved >= 0`) / `'ค่าใช้จ่ายเกิน Y ลบ.'`; tone good ถ้า `netIncome >= 0`; `expSaved null` → ไม่มีส่วน text
  - `pfRevKpis(p)` → 3 ไทล์: `'รวมรายได้ทั้งหมด'` (ผลรวมทั้งหมด `revenue.actual` เทียบ `revenue.planMonth`), `'รายได้สูงสุด'` (รายการ `actual` มากสุด, sub = ชื่อ), `'ต่ำกว่าแผนมากสุด'` (รายการ `pct` ต่ำสุดที่ไม่ใช่ null; st `warn` ถ้า `>= -5` ไม่งั้น `bad`); ไม่มีรายการ → `[]`
  - `pfItemRows(items)` → `[{ name, planYear, planMonth, actual, diff, pct, status }]` `diff = round2(actual - planMonth)` (null-safe), status `'สูงกว่า'` (`pct >= 0`) / `'ใกล้เคียง'` (`>= -5`) / `'ต่ำกว่า'` / `'—'` (pct null); แถวรวมคำนวณจากผลรวมรายการ (ทุกค่าเป็นล้านบาท 2 ตำแหน่ง — ระบบเดิมแสดงเป็นบาท)
  - `pfFundCards(items)` → `[{ name, pct, planMonth, actual, diff, barPct, st }]`: `barPct = min(actual / planMonth * 100, 100)` (แผน 0/null → `null` แสดง '—'); st ตามเกณฑ์เดียวกับ status
  - view `#/fin/planfin`: หัวหน้า `'PlanFin'`; แถบหมายเหตุ (`billFyNote(fy, planfin.fy)`, `period`); สถานะ error/nodata แบบ Task 3; แท็บ `?tab=`:
    - ov: 6 ไทล์, insight, `pf_trend` (เส้นสะสม 4 เส้น แผนเป็นเส้นประ หน่วย ' ลบ.'), `pf_ni` (แท่ง `niMonthly` สีเขียว/แดงรายแท่ง; ค่า null ไม่วาด)
    - rev: 3 ไทล์ `pfRevKpis`, การ์ดกองทุน, ตารางรายการ (หัว `'แผนปีงบ ' + (planfin.fy ?? fy)` — ไม่ใช่ 2569 ตายตัว), `pf_pie` (โดนัทจาก `actual > 0` วาด **ครั้งเดียว**)
    - exp: `pf_exp` (แท่งแผนสะสม `planMonth` เทียบผล — **ไม่ใช้แผนทั้งปีแทน**, แผน null → ไม่มีแท่งแผน; แท่งผลแดงเมื่อเกินแผน) และตารางรายการค่าใช้จ่ายรูปแบบเดียวกับรายได้ (แทนไทล์ตัวอย่างเดิม)
    - assess: ไทล์ผลประเมิน (`assessment`), `pf_revpct` (`pctDiff.rev` + เส้นเกณฑ์ −5 ประ), `pf_exppct` (`pctDiff.exp` + เส้นเกณฑ์ +5 ประ), หน่วย '%'; ไม่มีการ์ดผ่าน/ไม่ผ่านรายเดือน (ระบบเดิมเป็นตัวอย่างตายตัว และไม่รู้กฎ)
  - app.js: pattern `'fin/planfin'`

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/fin-planfin.test.js` (ข้อมูลจาก `G.pfClean_(pfSource())`)
  - `pfDerived`: `revPct 4`, `expPct -3.53`, `niPlan 2.5`, `niDiffPct 132`, `margin 12.39`, `expSaved 1.5`; ตั้ง `niMargin null` → `margin 12.4`; `revenue.planMonth null` → `revPct null`, `niPlan null`
  - `pfTiles`: 6 ไทล์; ไทล์ 1 sub มี `'▲ +4.00% vs แผน'` st `ok`; ไทล์ 2 มี `'ประหยัด'` st `ok`; ไทล์ 5 value `'ผ่าน 2/3'`; `assessment null` → '—'
  - `pfInsight`: strong `'NI สะสม 5.80 ล้านบาท'` text มี `'ประหยัด 1.50'`
  - `pfRevKpis`: 3 ไทล์ สูงสุด = 'รายได้ค่ารักษา UC'; ต่ำสุด = 'รายได้ค่ารักษา UC' (รายการเดียวที่ pct ไม่ null)
  - `pfItemRows`: แถว 2 `pct null` status '—'; `pfFundCards` แถว 2 `barPct null`
  - escape: ชื่อรายการ `<img src=x onerror=alert(1)>` และ `assessment` เดียวกัน → HTML ของตาราง การ์ดกองทุน ไทล์ ไม่มี `<img` ดิบ (ใช้ `pfBodyHtml(p, tab, fy)` ที่ export จาก view)
  - หัวตารางมี `'แผนปีงบ 2570'`; สถานะ nodata/error/ปีไม่ตรง เหมือน Task 3
- [ ] **Step 2: รันให้ล้ม** — `node --test tests/web/fin-planfin.test.js` → FAIL
- [ ] **Step 3: เขียน** ตาม Interfaces
- [ ] **Step 4: รันผ่าน** — `node --test tests/web/fin-planfin.test.js tests/web/icons.test.js` แล้ว `npm test`
- [ ] **Step 5: Commit** — `git commit -m "feat(fin): PlanFin page with four tabs, one unit, no invented series"`

---

### Task 5: ข้อมูลสังเคราะห์สำหรับ dev server และคู่มือ 08

**Files:**
- Modify: `scripts/dev-data.mjs`, `scripts/dev-server.mjs`, `README.md`
- Create: `docs/setup/08-FIN.md`, `tests/web/dev-data-fin.test.js`

**Interfaces:**
- Consumes: `finTableRows()`/`pfSource()` เป็นแบบ (ห้าม import fixture ของเทสต์จาก scripts — สร้างใหม่ใน dev-data ด้วย seed); `makeLegacyFetch`
- Produces:
  - `makeD70Upstream({ seed = 1 } = {})` → `{ success: true, fiscalYear: 2570, sources: { fin: 'dev', planfin: 'dev' }, fin: { table: { rows }, monthLabels: 12 ชื่อ ต.ค.69–ก.ย.70, monthsFilled: 6, fy: 2570, period }, planfin: { status: 'ok', … 6 เดือน } }` ตัวเลขสุ่มด้วย `mulberry32(seed)`; ตารางมีแถวทุกแบบที่ Task 1 อ่าน (≥ 20 แถว, มีทั้งเดือนดุลบวกและลบ, มีภาระผูกพัน) และรายการรายละเอียดอย่างน้อย 3 แถวต่อกลุ่ม
  - `makeLegacyFetch({ …, d70Url })`: GET `d70Url?action=all…` → `makeD70Upstream({ seed })`; dev-server ส่ง `d70Url: urlOf('D70')`
  - `docs/setup/08-FIN.md` แบบเดียวกับคู่มือ 07: ขั้น 0 เผยแพร่เวอร์ชันใหม่, ขั้น 1 ตรวจรับเทียบหน้า "แผนเงินบำรุง" กับแท็บแผนเงินบำรุงเดิม (ไทล์ 4 ใบ, ดุลสะสม, การ์ดดุลรายเดือน, เงินคงเหลือ, ภาระผูกพัน) และหน้า PlanFin กับแท็บ PlanFin เดิม (รายได้สะสม ค่าใช้จ่ายสะสม NI NI Margin ผลประเมิน แถวรวมรายได้) ตารางกรอก "หน้าเดิม / หน้า IRC / ตรงกัน"; หมายเหตุความต่างที่ตั้งใจ (ไม่มีตัวเลขสำรอง, ไม่มีเส้นเป้าหมายเงินคงเหลือ, PlanFin หน่วยล้านบาทหน่วยเดียว, ไม่มีการ์ดผ่าน/ไม่ผ่านรายเดือน, กราฟแผนค่าใช้จ่ายไม่ใช้แผนทั้งปีแทน, ข้อมูลเป็นปีงบที่ชีตต้นทางตั้งไว้), ขั้นล็อก DATA70 (ไม่บังคับ): ถ้า DATA70 อยู่ในโปรเจกต์ Apps Script เดียวกับระบบเรียกเก็บ ให้รัน `shareUpstreamKeyD70WithBill` แทน `makeUpstreamKeyD70`, ไม่งั้นรัน `makeUpstreamKeyD70` แล้วทำตามคู่มือ 07 ขั้นล็อกกับสคริปต์ DATA70; **ข้อควรระวัง: DATA70 ใช้ร่วมกับ FKPI และ EXEC ในแผนถัดไป ล็อกแล้วทุกที่ที่อ่านตรงจะเลิกทำงาน (รวมหน้า Super-ERP เดิม)**; แก้ปัญหา: "อ่านชีตแผนเงินบำรุงไม่สำเร็จ", "ไม่พบแถวรวม…", แถบปีงบไม่ตรง, `clearUpstreamCacheD70`
  - README: เพิ่มบรรทัดคู่มือ 08 ในรายการคู่มือ

- [ ] **Step 1: เทสต์ที่ล้มเหลว** `tests/web/dev-data-fin.test.js`: `G.finParse_(makeD70Upstream().fin)` → `state 'ok'`, `monthCount 6`, `deficitMonths >= 1`, `obligation > 0`, ทุกกลุ่มรายละเอียดมี ≥ 1 รายการ; `G.pfClean_(makeD70Upstream().planfin)` → `state 'ok'`, `monthCount 6`, `niMonthly.length 6`; seed เดียวกันได้ผลเหมือนกัน; `makeLegacyFetch({ d70Url: U })` ตอบ `U + '?action=all'` ด้วย JSON ที่มี `success: true`
- [ ] **Step 2: รันให้ล้ม** — `node --test tests/web/dev-data-fin.test.js` → FAIL
- [ ] **Step 3: เขียน** dev data, dev-server, คู่มือ 08, README
- [ ] **Step 4: รันผ่าน** — `node --test tests/web/dev-data-fin.test.js` แล้ว `npm test`; เปิด dev server บนพอร์ตว่าง (`PORT=5177 node scripts/dev-server.mjs`, ห้ามใช้ 5173) แล้วเรียก `erp.fin` ผ่าน API ของ dev server ได้ `fin.state 'ok'` (หยุดเฉพาะโปรเซสที่ตัวเองเปิด)
- [ ] **Step 5: Commit** — `git commit -m "feat(fin): synthetic DATA70 for the dev server and setup guide 08"`
