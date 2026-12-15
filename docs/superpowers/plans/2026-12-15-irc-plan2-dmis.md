# IRC แผน 2: Seamless For DMIS — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** สร้างโมดูล Seamless For DMIS ครบวงจรบนแกนของแผน 1: นำเข้าไฟล์ REP (อ่านในเบราว์เซอร์ ส่งเป็นชุด), เก็บใน IRC-DMIS, การ์ดกองทุน, แดชบอร์ด, เปรียบเทียบปีงบ, รายงาน Summary, รายงานรายบุคคล, งานติดตามรายการไม่ชดเชย, ตั้งค่า และคู่มือ

**Architecture:** ใช้สถาปัตยกรรมเดิมของแผน 1 ทั้งหมด (หลังบ้าน global-scope `.js` + `svc` ที่ฉีดเข้าไป, หน้าเว็บ ES modules ไม่มี build) เบราว์เซอร์อ่านไฟล์ REP ด้วย SheetJS แปลงเป็น "model" ที่ทดสอบได้ใน Node แล้วตัวแยกข้อมูล (pure) คืนสรุป REP + แถวรายการ ส่งให้หลังบ้านทีละชุด ≤ 500 แถว หลังบ้านเก็บลงสเปรดชีต IRC-DMIS คำนวณยอดสรุป (`AGG`) และงานติดตาม (`CASES`) ด้วยฟังก์ชัน pure ที่ทดสอบได้ใน Node

**Tech Stack:** เหมือนแผน 1 (Apps Script V8 + clasp, Google Sheets, Node ≥ 22 `node --test` + `node:vm`, vanilla ES modules, Chart.js 4.4.7, SheetJS 0.20.3, lucide 0.263.0)

**Spec:** `docs/specs/2026-12-15-irc-phase1-design.md` (หัวข้อ 8 ทั้งหมด, 6, 7.4, 7.5, 7.7, 9, 10, 11, 12)

**แผนนี้เป็นแผนที่ 2 จาก 3:** แผน 1 (แกน + TLM) merge เข้า `main` แล้ว แผนนี้ทำตามลำดับการสร้างข้อ 3–4 ในหัวข้อ 12 ของ spec แผน 3 = ย้าย CHART/AR/INST/Super-ERP

## Global Constraints

- กติกาทั้งหมดของแผน 1 ยังผูกทุก task: หน้าเว็บไม่มี build step, CDN ล็อกเวอร์ชัน (Chart.js 4.4.7, SheetJS 0.20.3 จาก cdn.sheetjs.com, lucide 0.263.0), ห้าม Tailwind CDN/Babel/React UMD, ธีม emerald `#059669` ฟอนต์ Sarabun ภาษาไทย วันที่แสดง พ.ศ., ปีงบ = 1 ต.ค.–30 ก.ย., path ใน `web/` เป็น relative, หน้าเว็บเรียกได้เฉพาะ `HUB_URL` และ CDN, ห้ามแสดงเลขสมมติหรือเลข 0 ระหว่างโหลด ไม่มีข้อมูลต้องแสดง "ยังไม่มีข้อมูล", ทุกการตรวจสิทธิ์ทำที่หลังบ้าน (`actionTable_` + `requireCap_`)
- รูปแบบคำขอ/คำตอบ/รหัสผิดพลาดตามแผน 1 (`{ok, data, meta:{masked, cachedAt, unmaskUntil}}` / `{ok:false, error:{code, message}}`, 7 รหัส)
- กติกาโค้ด `gas/src/`: ระดับบนสุดมีแค่ `function` และ `const` ค่าตรง ๆ, ฟังก์ชันที่ไม่ใช่จุดเข้าลงท้าย `_`, ไฟล์ที่เรียก Google ได้มีแค่ `Services.js` `Store.js` `Main.js` `Setup.js`
- **ข้อมูลผู้ป่วย:** ห้ามมีชื่อหรือเลขบัตร/PID เต็มใน AUDIT, CASE_LOG.note, log, ข้อความ error (ข้อความ error ของแถวอ้างได้แค่ "แถวที่ n"); คำตอบที่ปิดข้อมูลต้องไม่มี PID/ชื่อเต็มที่ใดใน JSON
- **`case_key` (มี PID อยู่ข้างใน) ห้ามออกจากหลังบ้าน** เบราว์เซอร์อ้างงานด้วย `case_id` = 16 ตัวอักษรแรกของ `svc.crypto.uuid()` ที่ตัด `-` ออก สุ่มครั้งเดียวตอนเปิดงานและคงที่ตลอด (**ห้ามคำนวณจาก hash ของ case_key** เพราะเลขบัตรแบบปิดเหลือให้เดาแค่ 6 หลัก)
- DNAP (เอชไอวี): แถวรายการ งานติดตาม ประวัติงาน และผลค้นหาของ DNAP ออกได้เฉพาะ `dmis.dnap.individual` (CLAIM_STAFF, ADMIN) ยอดสรุประดับกองทุนแสดงได้ตามปกติ
- ห้าม commit ไฟล์ `.xlsx`/`.xls`/`.csv`, `data-private/`, โฟลเดอร์ระบบเดิมทั้ง 5 และ `scripts/vendor/`; fixture ทดสอบเป็นข้อมูลสังเคราะห์ทั้งหมด (PID ขึ้นต้น `9` หรือ `ANTIHIV-99999-`)
- **subagent ห้ามเปิด อ่าน หรือ list `data-private/`** และห้ามรัน `scripts/dmis-verify.mjs` กับไฟล์จริง (ผู้ควบคุมรันเองบนเครื่องผู้ใช้หลังจบแผน)
- ค่าคงที่ DMIS: รหัสหน่วยบริการตั้งต้น `11069`; ชุดละไม่เกิน `500` แถว; ไฟล์ละไม่เกิน `25` MB; ลองส่งชุดซ้ำ `3` ครั้ง; ปีงบและเดือนนับตาม **วันที่ REP**; เลข REP `/^([A-Z]{2,8})(\d{2})(\d{2})(\d{2})(\d{5})$/` (= กองทุน, ปี พ.ศ. 2 หลัก, เดือน, วัน, ลำดับ) ระบุตัวตนด้วยเลข REP เต็มเท่านั้น; รหัส "แก้ไม่ได้" ตั้งต้น `TB104, TB311, TB312, NA002, NA034, KT005, KT006, KT099`; DMTB ส่งแก้ได้ `360` วันนับจากวันรับบริการ กองทุนอื่นเว้นว่าง
- `case_key = fund + '|' + pid + '|' + service_date + '|' + normItem` โดย `normItem` = trim + ยุบช่องว่างที่ติดกัน (`/\s+/g` → `' '`)
- ยอดสรุป รายงาน การ์ด และงานติดตาม **นับเฉพาะ REP ที่ `state = active`** REP ที่ค้าง `importing` ไม่นับที่ใดเลย
- `LockService` (ผ่าน `svc.lock.withLock`) ครอบ importBegin, importChunk, importCommit, deleteRep และทุกการเขียน CASES; นำเข้าได้ทีละงานทั้ง รพ.
- ตัวเลขตรวจรับจากไฟล์จริง (spec 8.5) ต้องตรงทุกตัว: DKTP69113000050 เรียกเก็บ 36,720 ชดเชย 36,640 ไม่ชดเชย 80 (99.8%); DMTB69103100115 50,240 / 38,220 / 12,020 (76.1%); DNAP69113000128 75,026 / 30,072 / 44,954 (40.1%)

## Review Focus

1. **การนำเข้าที่ตายกลางทาง** (ปิดเบราว์เซอร์หลังส่งชุดที่ 3 จาก 14): REP นั้นต้องไม่โผล่ในการ์ด รายงาน หรืองานติดตาม และการนำเข้าครั้งถัดไปของ REP เดิมต้องไม่มีแถวซ้ำ → เทสต์ใน Task 6 (`stale importing` + ส่งชุดซ้ำ) และ Task 7 (การอ่านทุก action ข้าม REP ที่ไม่ active)
2. **ไฟล์เดิมนำเข้าซ้ำ / สองคนนำเข้าพร้อมกัน** ต้องได้ `CONFLICT` ภาษาไทย ไม่มีแถวซ้ำ ไม่มีข้อมูลหาย → เทสต์ใน Task 6
3. **คำตอบแบบปิดข้อมูลของ items/cases/history/search** ต้องไม่มี PID/ชื่อเต็ม/case_key ที่ใดใน JSON และแถว DNAP ไม่ถึงบทบาทที่ไม่มี `dmis.dnap.individual` → เทสต์ตารางสิทธิ์ใน Task 5 และ Task 7
4. **หัวคอลัมน์จริงที่ต่างกันตามกองทุน** (คอลัมน์ I = `HCODE` หรือ `หน่วยบริการแม่ข่าย (HmainOP)`, J มีสองชื่อ, AA มีบางไฟล์, `ลำดับที่` ซ้ำสองคอลัมน์, ตารางรหัสในส่วนท้าย, ตัวเลขเป็นข้อความมีจุลภาค, วันที่เป็นข้อความหรือ serial) → เทสต์ใน Task 4
5. **ข้อความที่ผู้ใช้พิมพ์** (หมายเหตุงานติดตาม, ชื่อกองทุน) ที่มี HTML หรือเลขบัตร: แสดงเป็นตัวอักษรเสมอ และเลขบัตรถูกปิดก่อนเก็บ (รวมเลขไทยและตัวคั่นแบบอื่น) → เทสต์ใน Task 1, Task 5 และ Task 11

---

## โครงไฟล์ (เพิ่ม/แก้จากแผน 1)

```
.gitignore                         + scripts/vendor/  *.xls  *.csv
gas/src/Config.js                  + CONFIG.DMIS_*, SCHEMA.dmis, DMIS_ITEM_COLUMNS, DMIS_FUND_SEED, DMIS_UNFIXABLE_DEFAULT, DMIS_MANUAL_STATES
gas/src/Mask.js                    maskId_ ใหม่, + maskIdsInText_
gas/src/Auth.js                    ใช้ maskIdsInText_ กับเหตุผลขอเปิดข้อมูล
gas/src/Store.js                   + writeAll, ensureSheet, cellCount; บังคับ '@' ก่อนเขียน
gas/src/Services.js                + store('dmis'); lockedStore_ ครอบ writeAll/ensureSheet
gas/src/Setup.js                   + สร้าง IRC-DMIS และค่าตั้งต้น
gas/src/DmisCore.js                ใหม่: ฟังก์ชัน pure (เลข REP, case key, สถานะงาน, AGG, ตรวจแถว)
gas/src/DmisCases.js               ใหม่: คำนวณงานใหม่ + dmis.cases.* + dmis.assignees
gas/src/DmisImport.js              ใหม่: precheck/begin/chunk/commit/deleteRep/imports.list + version + guard
gas/src/Dmis.js                    ใหม่: funds/dashboard/compare/reps/items/search/codes + การ์ดหน้าแรก
gas/src/DmisSettings.js            ใหม่: dmis.settings.*
gas/src/Router.js, Home.js         + action ใหม่, การ์ด DMIS, cache key หน้าแรกผูก version
tests/helpers/fakes.js             + db 'dmis', writeAll, ensureSheet, cellCount
tests/fixtures/dmis/reps.js        ใหม่: REP สังเคราะห์ (รูปแบบผลลัพธ์ของ parseRep)
tests/fixtures/dmis/rep-model.js   ใหม่: สร้าง model แบบ SheetJS จาก REP สังเคราะห์
tests/gas/dmis-*.test.js  tests/web/dmis-*.test.js
web/js/dmis/xlsx-model.js  rep-parse.js  import-run.js
web/js/views/dmis-funds.js dmis-dashboard.js dmis-compare.js dmis-summary.js dmis-items.js dmis-cases.js dmis-import.js dmis-settings.js dmis-guide.js
web/js/nav.js app.js shell.js ui/cmdk.js ui/charts.js views/home.js
scripts/dev-data.mjs dev-server.mjs  + fetch-sheetjs.mjs  dmis-verify.mjs
docs/setup/04-DMIS.md  (+ แก้ 01 และ README)
```

**สัญญา `svc.store(db)` ที่เพิ่ม** (ของจริงใน Store.js และของปลอมใน fakes.js ต้องทำงานเหมือนกัน):

```js
svc.store('core' | 'dmis') = {
  read(sheet), append(sheet, rows), update(sheet, keyCol, key, patch),     // เดิม
  writeAll(sheet: string, rows: Object[]): void,     // แทนที่แถวข้อมูลทั้งหมด (หัวแถว 1 คงไว้); rows ว่าง = ล้างข้อมูล
  ensureSheet(sheet: string, columns: string[]): boolean,   // สร้างชีต + หัว + รูปแบบ '@' ถ้ายังไม่มี; คืน true ถ้าสร้างใหม่
  cellCount(): number,                               // Σ maxRows × maxColumns ทุกชีตของไฟล์
}
```

**ชีตของ IRC-DMIS** (`SCHEMA.dmis`; ทุกค่าเก็บเป็นข้อความ ตัวเลขเป็นทศนิยมแบบ `String(number)`):

| ชีต | คอลัมน์ (ตามลำดับ) |
|---|---|
| `REPS` | rep_no, fund, period, rep_date, fy, rep_month, hcode, normal_claim_n, normal_claim, normal_pay_n, normal_pay, normal_deny_n, normal_deny, appeal_orig_claim_n, appeal_orig_claim, appeal_orig_pay_n, appeal_orig_pay, appeal_new_claim_n, appeal_new_claim, appeal_new_pay_n, appeal_new_pay, appeal_add_n, appeal_add, appeal_recall_n, appeal_recall, row_count, file_name, state, import_id, imported_at, imported_by, chunks_done, rows_received |
| `ITEMS_<FUND>` (`DMIS_ITEM_COLUMNS`) | rep_no, trans_id, hn, an, pid, name, right, hmain, date_j, service_date, item_seq, item, qty, unit_price, ceiling, claim, ps_code, ps_pct, pay, deny, add, recall, status, deny_code, stm_note, hsend, case_key, import_id |
| `CASES` | case_key, case_id, fund, pid, name, right, service_date, item, claim_amount, first_rep, first_rep_date, first_code, last_rep, last_rep_date, last_code, resubmit_count, derived_state, deny_rep_dates, trans_ids, manual_state, manual_state_at, manual_by, assignee, note, recovered_amount, paid_rep, paid_rep_date, deadline_date, state, failed_n, updated_at |
| `CASE_LOG` | ts, case_key, case_id, username, from_state, to_state, note, source |
| `DENY_CODES` | code, fund, description, fixable, first_seen_rep, updated_by |
| `FUNDS` | code, name_th, description, icon, deadline_days, assignee, sort, active |
| `AGG` | rep_no, fund, fy, rep_month, dimension, key, n, claim, pay, deny |
| `IMPORTS` | import_id, username, started_at, finished_at, files, result, rep_no, fund, row_count |

ค่าตั้งของรหัสหน่วยบริการเก็บใน `SETTINGS` ของ IRC-Core (key `dmis.hcode`) ไม่มีแถว = `CONFIG.DMIS_HCODE`

**ไม่อยู่ในแผนนี้:** `admin.settings.*` ของแกน, Gemini, การย้ายโมดูลอื่น (แผน 3), การแยกปีงบเก่าไปไฟล์อื่น, สูตรอุทธรณ์ที่ตรวจกับข้อมูลจริงแล้ว (ค่าอุทธรณ์เป็น 0 ทุกไฟล์ตัวอย่าง)

---

### Task 1: ปิดเลขบัตรแบบมีตัวคั่น และปิดเลขในข้อความอิสระ

**Files:**
- Modify: `gas/src/Mask.js`, `gas/src/Auth.js`, `tests/gas/mask.test.js`

**Interfaces:**
- Produces: `maskId_(v): string` (แทนของเดิม), `maskIdsInText_(s: string): string`
- Consumes: `maskCid_`, `cleanVal_`

กติกาใหม่ของ `maskId_` (ใช้กับ PID ของ DMIS ทั้งเลขบัตรและรหัสโครงการ เช่น `ANTIHIV-11069-5601-2010765`):
1. `cleanVal_` เป็น `'-'` → `'-'`
2. แปลงเลขไทย `๐–๙` เป็น `0–9` ก่อน
3. ตัดตัวคั่น (ช่องว่างทุกชนิด, `.`, `-`, `‐‑‒–—―`, `_`, `/`) ออกแล้วเหลือตัวเลขล้วน 13 หลัก → `maskCid_(ตัวเลข 13 หลัก)`
4. มีตัวเลขอย่างน้อย 1 ตัว → แทนตัวเลขทุกตัวด้วย `*` ยกเว้นตัวเลข 3 ตัวสุดท้าย คงตัวอักษรและตัวคั่นไว้ (ตัวเลขรวม ≤ 3 ตัว → แทนทั้งหมด)
5. ไม่มีตัวเลข → ของเดิม (≤ 6 ตัว แทนทั้งหมด, ยาวกว่านั้นเหลือ 3 ตัวแรก 3 ตัวท้าย)

`maskIdsInText_(s)`: แปลงเลขไทยเป็นอารบิก แล้วแทนทุกช่วงที่เป็นตัวเลข 13 ตัวซึ่งคั่นด้วยตัวคั่นข้างบนกี่ตัวก็ได้ (`/\d(?:[\s.\-‐‑‒–—―_\/]*\d){12}/g`) ด้วย `maskCid_(ตัวเลขของช่วงนั้น)` ช่วงตัวเลขอื่นที่ถูกปิดไปด้วยถือว่าปลอดภัย `authUnmask_` เปลี่ยนไปใช้ฟังก์ชันนี้แทน regex เดิม

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('maskId_ separators, Thai digits, project ids', () => {
  assert.equal(G.maskId_('1-1037-00012-34-5'), '110******2345');
  assert.equal(G.maskId_('๑๑๐๓๗๐๐๐๑๒๓๔๕'), '110******2345');
  assert.equal(G.maskId_('1103700012345'), '110******2345');
  assert.equal(G.maskId_('ANTIHIV-11069-5601-2010765'), 'ANTIHIV-*****-****-****765');
  assert.equal(G.maskId_('V99-12345'), 'V**-**345');
  assert.equal(G.maskId_('AB-12'), 'AB-**');
  assert.equal(G.maskId_(''), '-');
});
test('maskIdsInText_ catches every separator form', () => {
  for (const s of ['1103700012345', '1 1037 00012 34 5', '1  1037  00012  34  5', '1.1037.00012.34.5',
                   '1–1037–00012–34–5', '๑๑๐๓๗๐๐๐๑๒๓๔๕', '1/1037/00012/34/5']) {
    const out = G.maskIdsInText_('ตรวจ ' + s + ' ด่วน');
    assert.ok(!/1037000?12/.test(out.replace(/\D/g, '')), s);
    assert.ok(out.includes('110******2345'), s);
  }
  assert.equal(G.maskIdsInText_('ขอดูข้อมูลเคส 12'), 'ขอดูข้อมูลเคส 12');
});
test('auth.unmask reason uses maskIdsInText_', () => {
  // ล็อกอิน AUDITOR, unmask ด้วยเหตุผล 'ตรวจ ๑๑๐๓๗๐๐๐๑๒๓๔๕' → แถว AUDIT action 'unmask' detail ไม่มี '1037' และมี '110******2345'
});
```

- [ ] **Step 2: รันให้เห็นว่าล้มเหลว** — `node --test tests/gas/mask.test.js` → FAIL
- [ ] **Step 3: แก้ `maskId_`, เพิ่ม `maskIdsInText_`, ให้ `authUnmask_` ใช้**
- [ ] **Step 4: รันทั้งชุด** — `npm test` → PASS ทุกเทสต์ (เทสต์เดิมของ maskId_ ที่ขัดกับกติกาใหม่ ให้แก้ค่าที่คาดตามกติกาใหม่และเขียนเหตุผลใน report)
- [ ] **Step 5: Commit** — `git commit -m "fix(mask): mask separated/Thai-digit IDs and project IDs"`

---

### Task 2: ที่เก็บ IRC-DMIS (store, services, setup, ของปลอม)

**Files:**
- Modify: `gas/src/Config.js`, `gas/src/Store.js`, `gas/src/Services.js`, `gas/src/Setup.js`, `tests/helpers/fakes.js`, `.gitignore`, `docs/setup/01-ติดตั้งหลังบ้าน.md`
- Test: `tests/gas/store.test.js`, `tests/gas/fakes.test.js`, `tests/gas/setup.test.js`

**Interfaces:**
- Produces (Config.js):
  - `CONFIG.DMIS_HCODE = '11069'`, `CONFIG.DMIS_CHUNK_MAX = 500`, `CONFIG.DMIS_MAX_ROWS = 20000`, `CONFIG.DMIS_IMPORT_IDLE_SEC = 600`, `CONFIG.DMIS_CELL_WARN = 8000000`, `CONFIG.DMIS_CELL_LIMIT = 10000000`, `CONFIG.DMIS_CACHE_TTL_SEC = 600`, `CONFIG.DMIS_PAGE_SIZE = 100`
  - `SCHEMA.dmis` = ตาราง "ชีตของ IRC-DMIS" ข้างบน (ไม่รวม ITEMS), `DMIS_ITEM_COLUMNS` = คอลัมน์ของ ITEMS ตามตาราง
  - `DMIS_FUND_SEED` = `[code, name_th, description, icon, deadline_days, sort]`:
    `['DCKD','ไตวายเรื้อรัง','บริการผู้ป่วยไตวายเรื้อรัง','droplet','',10]`, `['DDSA','ฟื้นฟูสมรรถภาพ','บริการฟื้นฟูสมรรถภาพด้านการแพทย์','activity','',20]`, `['DTTM','แพทย์แผนไทย','บริการการแพทย์แผนไทย','leaf','',30]`, `['DMOR','หมอพร้อม','บริการผ่านระบบหมอพร้อม','smartphone','',40]`, `['DMTB','วัณโรค','บริการผู้ป่วยวัณโรค','microscope','360',50]`, `['DTDT','ธาลัสซีเมีย','บริการผู้ป่วยธาลัสซีเมีย','test-tube','',60]`, `['DKTP','Krungthai Digital Health','บริการผ่าน Krungthai Digital Health','monitor','',70]`, `['DNAP','เอชไอวี/เอดส์','บริการป้องกันและดูแลเอชไอวี/เอดส์','heart-pulse','',80]`
  - `DMIS_UNFIXABLE_DEFAULT` = 8 รหัสใน Global Constraints, `DMIS_MANUAL_STATES = ['TODO','IN_PROGRESS','RESUBMITTED','WONT_FIX']`
- Produces (Store.js): `rowsToValues_(head: string[], rows: Object[]): string[][]` (pure; ใช้ `sheetCell_`, ทั้ง append และ writeAll เรียกตัวนี้), `writeAll`, `ensureSheet`, `cellCount` ตามสัญญาข้างบน; `append` และ `writeAll` ตั้ง `setNumberFormat('@')` ให้ช่วงที่จะเขียนก่อน `setValues` (กัน Sheets แปลง `2026-10-31` เป็นวันที่หรือ `00114` เป็นตัวเลข); `writeAll` เขียนแถวใหม่ทับตั้งแต่แถว 2 แล้ว `clearContent` แถวที่เหลือ
- Produces (Services.js): `svc.store('dmis')` เปิดสเปรดชีตจาก Script Property `DMIS_SPREADSHEET_ID`; ไม่มีค่า → `throw apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน DMIS กรุณารัน setup อีกครั้ง')`; `lockedStore_` ครอบ `append`, `writeAll`, `ensureSheet` ด้วย lock (read/update/cellCount ผ่านตรง)
- Produces (Setup.js): `dmisSeedRows_(): { FUNDS: Object[], DENY_CODES: Object[] }` (pure: FUNDS จาก `DMIS_FUND_SEED` active `'Y'` assignee `''`; DENY_CODES 8 รหัสแก้ไม่ได้ fixable `'N'` fund `''` description `''` updated_by `'setup'`); `setup()` สร้าง IRC-DMIS ถ้า `DMIS_SPREADSHEET_ID` ยังไม่มี, สร้างทุกชีตใน `SCHEMA.dmis` ที่ยังไม่มี (หัว + `'@'` + freeze แถว 1 แบบเดียวกับ core), ใส่ค่าตั้งต้นเฉพาะตอนชีต FUNDS/DENY_CODES เพิ่งถูกสร้าง, ลบชีตตั้งต้นของไฟล์ใหม่ **ด้วยการอ้างถึงชีตแรกที่ได้มาตอนสร้างไฟล์** (ไม่ใช่ด้วยชื่อ `Sheet1` เพราะบัญชีภาษาไทยตั้งชื่อต่างไป — ทำแบบเดียวกันกับ IRC-Core ด้วย)
- Produces (fakes.js): `makeFakeSvc()` มี `sheets.dmis = {REPS:[],CASES:[],CASE_LOG:[],DENY_CODES:[],FUNDS:[],AGG:[],IMPORTS:[]}` และ store ทั้ง 2 db มี `writeAll` (แทนที่ทั้ง array ด้วยแถวที่แปลงเป็น string), `ensureSheet` (สร้าง array ถ้าไม่มี คืน true/false), `cellCount` (Σ จำนวนแถว+1 × จำนวนคอลัมน์ของหัว ใช้ `DMIS_ITEM_COLUMNS` สำหรับ ITEMS_*, คอลัมน์ของ SCHEMA สำหรับชีตอื่น) และ option `cellCountOverride` สำหรับเทสต์การเตือนความจุ; `writeAll`/`ensureSheet` ผ่าน `lockedStore_` จริงเหมือน `append` และบันทึกลง `appendLog` แบบเดียวกัน; `store(db)` ของ db ที่ไม่รู้จัก throw
- `.gitignore` เพิ่ม `scripts/vendor/`, `*.xls`, `*.csv`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('dmisSeedRows_', () => {
  const s = plain(G.dmisSeedRows_());
  assert.deepEqual(s.FUNDS.map(f => f.code), ['DCKD','DDSA','DTTM','DMOR','DMTB','DTDT','DKTP','DNAP']);
  assert.equal(s.FUNDS.find(f => f.code === 'DMTB').deadline_days, '360');
  assert.equal(s.FUNDS.find(f => f.code === 'DKTP').deadline_days, '');
  assert.deepEqual(s.DENY_CODES.map(c => [c.code, c.fixable]), G.DMIS_UNFIXABLE_DEFAULT.map(c => [c, 'N']));
});
test('fake dmis store: writeAll / ensureSheet / cellCount under the lock', () => {
  const f = makeFakeSvc(); const st = f.svc.store('dmis');
  assert.equal(st.ensureSheet('ITEMS_DMTB', G.DMIS_ITEM_COLUMNS), true);
  assert.equal(st.ensureSheet('ITEMS_DMTB', G.DMIS_ITEM_COLUMNS), false);
  st.append('ITEMS_DMTB', [{ rep_no: 'X', claim: 20 }]);
  st.writeAll('ITEMS_DMTB', [{ rep_no: 'Y', claim: 5 }, { rep_no: 'Z' }]);
  assert.deepEqual(st.read('ITEMS_DMTB').map(r => [r.rep_no, r.claim]), [['Y', '5'], ['Z', '']]);
  assert.ok(f.appendLog.filter(a => a.sheet === 'ITEMS_DMTB').every(a => a.held));
  assert.equal(typeof st.cellCount(), 'number');
  assert.throws(() => f.svc.store('nope'));
});
test('rowsToValues_ keeps text in header order', () => {
  assert.deepEqual(plain(G.rowsToValues_(['a', 'b', 'c'], [{ b: '=1+1', a: 0 }, { c: 'x' }])), [['0', "'=1+1", ''], ['', '', 'x']]);
});
```

- [ ] **Step 2: รัน** `node --test tests/gas/` → FAIL
- [ ] **Step 3: ทำ Config, Store, Services, Setup, fakes, .gitignore ตาม Interfaces** และเพิ่มในคู่มือ 01 หนึ่งหัวข้อ: "อัปเดตโค้ดแล้วรัน `setup` อีกครั้ง เพื่อสร้าง IRC-DMIS" (รันซ้ำได้ ไม่ลบข้อมูล, Script Property `DMIS_SPREADSHEET_ID` เกิดเอง)
- [ ] **Step 4: รัน** `npm test` → PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis): IRC-DMIS store, services, setup and fakes"`

---

### Task 3: แกนคำนวณ DMIS (pure)

**Files:**
- Create: `gas/src/DmisCore.js`, `tests/gas/dmis-core.test.js`

**Interfaces:**
- Consumes: `fyOfYmd_`, `apiError_`, `toNumeric_`
- Produces:
  - `dmisParseRepNo_(repNo): {fund, ymd} | null` — ตาม regex ใน Global Constraints; `ymd` เป็น ค.ศ. (`'69'` → 2569 → 2026); เดือน/วันที่ไม่มีจริง → null
  - `dmisNormItem_(s): string`, `dmisCaseKey_(fund, pid, serviceDate, item): string` (ตาม Global Constraints)
  - `dmisRound2_(n): number` (ปัดทศนิยม 2 ตำแหน่ง), `dmisPct_(pay, claim): number|null` (claim = 0 → null, ไม่ปัด)
  - `dmisRepFromParams_(raw, hcode): RepRow` — ตรวจและทำความสะอาดสรุป REP จากเบราว์เซอร์: rep_no ผ่าน regex, `fund` และวันที่ **คำนวณจาก rep_no** แล้วต้องตรงกับ `raw.rep_date` (ISO), `hcode` ต้องเท่ากับค่าที่ตั้ง, ตัวเลข 18 ค่า (normal 6 + appeal 12) ต้องเป็นตัวเลขจำกัดค่า, `row_count` จำนวนเต็ม 1..`DMIS_MAX_ROWS`; คืน `fy = fyOfYmd_(rep_date)`, `rep_month = rep_date.slice(0,7)`; ผิด → `INVALID_INPUT` พร้อมข้อความไทยที่ไม่มีข้อมูลผู้ป่วย
  - `dmisNormalizeItemRow_(raw, repNo, index): ItemRow` — เก็บเฉพาะคอลัมน์ใน `DMIS_ITEM_COLUMNS` (ยกเว้น case_key, import_id), ทุกค่าเป็น string ตัดหัวท้าย ยาวไม่เกิน 500; ต้องมี: `rep_no === repNo`, `trans_id`, `pid`, `service_date` แบบ `YYYY-MM-DD`, `item`, `status` เป็น `'ชดเชย'` หรือ `'ไม่ชดเชย'`; `claim pay deny add recall` เป็นตัวเลข (ว่าง → `'0'`); ผิด → `INVALID_INPUT` ข้อความ `'แถวที่ ' + (index + 1) + ': <เหตุผล>'`
  - `dmisDeriveCase_(rows: ItemRow[], repDates: {[rep_no]: 'YYYY-MM-DD'}): Derived | null` — อัลกอริทึมข้างล่าง
  - `Derived = { derived: 'OPEN'|'PAID', first_rep, first_rep_date, first_code, last_rep, last_rep_date, last_code, resubmit_count, claim_amount, recovered_amount, paid_rep, paid_rep_date, deny_rep_dates: string[] }`
  - `dmisCaseState_(derived, manual: {manual_state, manual_state_at}, fixable: boolean): { state, failed_n }`
  - `dmisBuildAgg_(rep: RepRow, rows: ItemRow[]): AggRow[]` — `AggRow = {rep_no, fund, fy, rep_month, dimension, key, n, claim, pay, deny}` (n/claim/pay/deny เป็น number)

**อัลกอริทึม `dmisDeriveCase_`** (spec 8.6): แถวนับว่า "ได้ชดเชย" เมื่อ `status === 'ชดเชย'` หรือ `add > 0` จัดกลุ่มตาม rep_no เรียงกลุ่มตาม `(repDates[rep_no], rep_no)` ในกลุ่มคงลำดับแถวตามที่ส่งเข้ามา แล้วไล่ทีละกลุ่ม:
1. ยังไม่มีงานและกลุ่มมีแถวได้ชดเชย → คืน `null` ทันที (ไม่มีงาน ตลอดไป)
2. ยังไม่มีงานและทุกแถวไม่ได้ชดเชย → เปิดงาน: first_* และ last_* = REP นี้, code = `deny_code` ของแถวแรก, `claim_amount` = claim ของแถวแรก, `resubmit_count = 0`, เพิ่มวันที่ลง `deny_rep_dates`
3. มีงานเปิดอยู่และทุกแถวไม่ได้ชดเชย → `resubmit_count + 1`, last_* = REP นี้ (code ของแถวแรก), เพิ่มวันที่ลง `deny_rep_dates`
4. มีงานเปิดอยู่และกลุ่มมีแถวได้ชดเชย → `derived = 'PAID'`, `recovered_amount = Σ(pay + add)` ของทุกแถวในกลุ่มนี้, `paid_rep`/`paid_rep_date` = REP นี้ แล้วหยุด (REP หลังจากนั้นไม่มีผล)

**กฎ `dmisCaseState_`** (`manualDate = manual_state_at.slice(0,10)`):
- `derived === 'PAID'` → `PAID`, failed_n 0
- manual `WONT_FIX` → `WONT_FIX`, 0
- manual `RESUBMITTED` หรือ `IN_PROGRESS`: ถ้า `deny_rep_dates` มีวันใด ≥ manualDate → `TODO`, failed_n = resubmit_count; ไม่มี → state ตาม manual, 0
- manual `TODO` → `TODO`, failed_n = resubmit_count
- ไม่มี manual และ `fixable === false` → `NO_ACTION`, 0
- ไม่มี manual และแก้ได้ → `TODO`, failed_n = resubmit_count

**AGG ต่อ REP** มี 4 มิติ: `right` (key = right หรือ `'(ไม่ระบุ)'`), `status` (key = status), `item` (key = `dmisNormItem_(item)`), `deny_code` (เฉพาะแถว `status === 'ไม่ชดเชย'` ที่ deny_code ไม่ว่าง); n = จำนวนแถว, claim/pay/deny = ผลรวม (`dmisRound2_`); เรียง dimension ตามลำดับข้างบน แล้วเรียง key ตามลำดับที่พบครั้งแรก

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** (สร้างแถวด้วย helper `row(rep, status, {pay, deny, add, code, claim})` ในไฟล์เทสต์)

```js
const D = { R1: '2026-08-31', R2: '2026-09-15', R3: '2026-10-31', R4: '2026-11-30' };
test('dmisParseRepNo_', () => {
  assert.deepEqual(plain(G.dmisParseRepNo_('DMTB69103100115')), { fund: 'DMTB', ymd: '2026-10-31' });
  assert.equal(G.dmisParseRepNo_('DMTB69133100115'), null);
  assert.equal(G.dmisParseRepNo_('dmtb69103100115'), null);
});
test('derive: first REP paid → no case, even when later denied', () => {
  assert.equal(G.dmisDeriveCase_([row('R1','ชดเชย',{pay:20}), row('R1','ไม่ชดเชย',{deny:20,code:'TB104'}), row('R2','ไม่ชดเชย',{code:'TB104'})], D), null);
});
test('derive: denied, denied, paid → PAID with one resubmit (input out of order)', () => {
  const d = plain(G.dmisDeriveCase_([row('R3','ชดเชย',{pay:300,claim:300}), row('R1','ไม่ชดเชย',{claim:300,code:'TB305'}), row('R2','ไม่ชดเชย',{claim:300,code:'TB305'})], D));
  assert.equal(d.derived, 'PAID'); assert.equal(d.resubmit_count, 1); assert.equal(d.first_rep, 'R1'); assert.equal(d.last_rep, 'R2');
  assert.equal(d.recovered_amount, 300); assert.equal(d.paid_rep, 'R3'); assert.deepEqual(d.deny_rep_dates, ['2026-08-31', '2026-09-15']);
});
test('derive: PAID stays PAID (TB104 → paid → TB104)', () => {
  const d = G.dmisDeriveCase_([row('R2','ไม่ชดเชย',{code:'TB104'}), row('R3','ชดเชย',{pay:50}), row('R4','ไม่ชดเชย',{code:'TB104'})], D);
  assert.equal(d.derived, 'PAID'); assert.equal(d.recovered_amount, 50); assert.equal(d.resubmit_count, 0);
});
test('derive: add > 0 counts as paid and adds to recovered', () => {
  const d = G.dmisDeriveCase_([row('R1','ไม่ชดเชย',{claim:200,code:'TB301'}), row('R2','ไม่ชดเชย',{add:200})], D);
  assert.equal(d.derived, 'PAID'); assert.equal(d.recovered_amount, 200);
});
test('derive: several codes in one REP → first row code; open case', () => {
  const d = G.dmisDeriveCase_([row('R1','ไม่ชดเชย',{code:'TB301'}), row('R1','ไม่ชดเชย',{code:'TB305'})], D);
  assert.equal(d.derived, 'OPEN'); assert.equal(d.first_code, 'TB301'); assert.equal(d.resubmit_count, 0);
});
test('state rules', () => {
  const open1 = { derived: 'OPEN', resubmit_count: 1, deny_rep_dates: ['2026-10-31', '2026-11-30'] };
  const st = (d, m, fx) => plain(G.dmisCaseState_(d, m, fx));
  assert.deepEqual(st({ ...open1, derived: 'PAID' }, { manual_state: 'WONT_FIX' }, true), { state: 'PAID', failed_n: 0 });
  assert.deepEqual(st(open1, {}, true), { state: 'TODO', failed_n: 1 });
  assert.deepEqual(st(open1, {}, false), { state: 'NO_ACTION', failed_n: 0 });
  assert.deepEqual(st(open1, { manual_state: 'TODO', manual_state_at: '2026-12-01T09:00:00+07:00' }, false), { state: 'TODO', failed_n: 1 });
  assert.deepEqual(st(open1, { manual_state: 'RESUBMITTED', manual_state_at: '2026-11-30T09:00:00+07:00' }, true), { state: 'TODO', failed_n: 1 });
  assert.deepEqual(st(open1, { manual_state: 'RESUBMITTED', manual_state_at: '2026-12-01T09:00:00+07:00' }, true), { state: 'RESUBMITTED', failed_n: 0 });
  assert.deepEqual(st(open1, { manual_state: 'WONT_FIX', manual_state_at: '2026-12-01T09:00:00+07:00' }, true), { state: 'WONT_FIX', failed_n: 0 });
});
test('dmisNormalizeItemRow_ errors never echo patient data', () => {
  assert.throws(() => G.dmisNormalizeItemRow_({ rep_no: 'X', pid: '9000000000011', name: 'นาย ทดสอบ' }, 'Y', 4),
    (e) => e.apiCode === 'INVALID_INPUT' && e.apiMessage.startsWith('แถวที่ 5') && !e.apiMessage.includes('9000000000011') && !e.apiMessage.includes('ทดสอบ'));
});
test('dmisBuildAgg_', () => {
  // REP สังเคราะห์ 5 แถว: (UCS, ชดเชย, claim 20 pay 20), (UCS, ไม่ชดเชย, claim 20 deny 20 TB104), (WEL, ไม่ชดเชย, claim 300 deny 300 TB305),
  // ('' , ไม่ชดเชย, claim 160 deny 0 KT099), (SSS, ชดเชย, claim 100 pay 100)
  // → right: UCS n2 claim40 pay20 deny20; WEL n1 300/0/300; (ไม่ระบุ) n1 160/0/0; SSS n1 100/100/0
  // → status: ชดเชย n2 claim120 pay120; ไม่ชดเชย n3 claim480 deny320
  // → deny_code: TB104 n1 deny20; TB305 n1 deny300; KT099 n1 deny0 (ลำดับตามที่พบ)
});
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน `DmisCore.js` → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis): pure core — REP numbers, case derivation, states, aggregates"`

---

### Task 4: ตัวอ่านไฟล์ REP ในเบราว์เซอร์ (pure) และ fixture สังเคราะห์

**Files:**
- Create: `web/js/dmis/xlsx-model.js`, `web/js/dmis/rep-parse.js`, `tests/fixtures/dmis/reps.js`, `tests/fixtures/dmis/rep-model.js`, `tests/web/dmis-parse.test.js`

**Interfaces:**
- Produces:
  - `Model = { sheetNames: string[], sheets: { [name]: { rows: any[][], merges: {s:{r,c}, e:{r,c}}[] } } }` — `rows[r][c]` ตรงกับตำแหน่งจริงใน Excel (r = 0 คือแถว 1, c = 0 คือคอลัมน์ A), ช่องว่าง = `null`
  - `workbookToModel(XLSX, wb): Model` (xlsx-model.js) — วนทุกช่องตาม `XLSX.utils.decode_range(ws['!ref'])` จากแถว/คอลัมน์ 0 เสมอ ใช้ค่า `cell.v`; ใช้แค่ `XLSX.utils.decode_range` และ `XLSX.utils.encode_cell` (เทสต์ส่ง XLSX ปลอมที่มีแค่สองฟังก์ชันนี้)
  - `composeHeaders(sheet, fromRow1, toRow1): string[]` (rep-parse.js) — ชื่อหัวต่อคอลัมน์จากแถว fromRow1..toRow1 (นับแบบ Excel): ช่องที่อยู่ใน merge ใช้ค่าของมุมซ้ายบนของ merge, ตัดส่วนที่ว่างและส่วนที่ซ้ำกับส่วนก่อนหน้าติดกัน, ยุบช่องว่าง, ต่อด้วย `' / '`
  - `parseRep(model, { hcode = '11069' } = {}): ParseResult`
  - `ParseResult = { ok: true, rep: RepParsed, items: ItemParsed[], denyCodes: {code, description}[], checks: { sumPay, sumDeny, sumPayOk, sumDenyOk }, warnings: string[] } | { ok: false, error: string }`
  - `RepParsed` = คอลัมน์ของ REPS ตั้งแต่ rep_no ถึง row_count (ตัวเลขเป็น number), `ItemParsed` = คอลัมน์ ITEMS ยกเว้น case_key, import_id (claim pay deny add recall เป็น number, ที่เหลือ string ว่าง = `''`)
  - `SUMMARY_FIELDS`, `ITEM_FIELDS` (ตารางชื่อหัว → ฟิลด์ ข้างล่าง), `REQUIRED_ITEM_FIELDS`

**การอ่าน (ข้อเท็จจริงจากไฟล์จริง ตรวจหัวแล้ว 13 ไฟล์มาตรฐาน)**
- ไม่มีชีต `Individual` → `{ok:false, error:'ไฟล์นี้ไม่มีชีต Individual กรุณาดาวน์โหลดแบบเต็ม'}` (รวมไฟล์ที่มีแค่ `Sheet1`); ไม่มี `Summary` → `'ไฟล์นี้ไม่มีชีต Summary กรุณาดาวน์โหลดแบบเต็ม'`
- เทียบชื่อหัวแบบตัดช่องว่างทุกตัวและไม่สนตัวพิมพ์เล็กใหญ่
- **Summary:** หัว = `composeHeaders(Summary, 6, 11)`, ข้อมูล = แถว 12; ฟิลด์ตามชื่อ: `เขต`, `จังหวัด`, `รหัสหน่วยบริการ`→hcode, `ชื่อหน่วยบริการ`, `งวด/เลขที่เบิกจ่าย`→period, `REP NO.`→rep_no, `REP Date`→rep_date, `ข้อมูลปกติ / เรียกเก็บ / รายการ|บาท`→normal_claim_n/normal_claim, `ข้อมูลปกติ / ชดเชย / …`→normal_pay_n/normal_pay, `ข้อมูลปกติ / ไม่ชดเชย / …`→normal_deny_n/normal_deny, `ข้อมูลอุทธรณ์ / ข้อมูลเดิม / เรียกเก็บ|ชดเชย / รายการ|บาท`→appeal_orig_*, `ข้อมูลอุทธรณ์ / ข้อมูลที่ขออุทธรณ์ใหม่ / …`→appeal_new_*, `ข้อมูลอุทธรณ์ / ชดเชยสุทธิ / จ่ายเพิ่ม|เรียกคืน / …`→appeal_add_*/appeal_recall_*; คอลัมน์ที่ไม่รู้จัก (Z เป็นต้นไป) ข้าม
- **Individual:** หัว = `composeHeaders(Individual, 6, 8)`, ข้อมูลเริ่มแถว 9 ถึงแถวสุดท้ายที่คอลัมน์ A เป็นจำนวนเต็ม; แถวในช่วงนั้นที่ A ไม่ใช่จำนวนเต็มให้ข้ามและเตือน; ส่วนท้ายหลังจากนั้นไม่ใช่ข้อมูล
- ชื่อหัว → ฟิลด์ (`ITEM_FIELDS`): `ลำดับที่` ครั้งแรก→(ลำดับแถว ไม่เก็บ), `REP No.`→rep_no, `Trans ID`→trans_id, `HN`→hn, `AN`→an, `VCTID,NAPNumber,PID`→pid, `ชื่อ-สกุล`→name, `สิทธิการรักษาพยาบาล`→right, `หน่วยบริการแม่ข่าย (HmainOP)` **หรือ** `HCODE`→hmain, `วันที่ส่งข้อมูล` **หรือ** `วันที่ลงทะเบียน`→date_j, `วันที่เข้ารักษา/วันที่รับบริการ`→service_date, `ลำดับที่` ครั้งที่สอง→item_seq, `รายการประเภทที่ขอเบิก`→item, `เรียกเก็บ / จำนวน|ราคาต่อหน่วย|ราคาเพดาน|รวมเงินที่ขอเบิก`→qty/unit_price/ceiling/claim, `ล่าช้า (PS) / PS CODE|%`→ps_code/ps_pct, `ชดเชย`→pay, `ชดเชย / ไม่ชดเชย|จ่ายเพิ่ม|เรียกคืน`→deny/add/recall, `สถานะ`→status, `หมายเหตุ`→deny_code, `หมายเหตุอื่นๆ (STMID)`→stm_note, `หน่วยบริการที่ส่งข้อมูล (HSEND)`→hsend (ไม่มี = `''`)
- ขาดฟิลด์จำเป็น (`rep_no, trans_id, pid, service_date, item, claim, pay, deny, status, deny_code`) → `{ok:false, error:'ไฟล์นี้ขาดคอลัมน์: <ชื่อหัวภาษาไทยของคอลัมน์ที่ขาด คั่นด้วย , >'}`
- วันที่: ข้อความ `dd/mm/yyyy` (ปี > 2400 ถือเป็น พ.ศ. ลบ 543), ตัวเลข serial ของ Excel, หรือ `Date` → `YYYY-MM-DD`; วันรับบริการอ่านไม่ได้ → error `'แถวที่ n: อ่านวันรับบริการไม่ได้'` (n = เลขแถว Excel); date_j อ่านไม่ได้ → `''`
- ตัวเลข: number หรือข้อความที่มีจุลภาค/ช่องว่าง; ช่องว่าง → 0 (ฟิลด์เงิน) หรือ `''` (qty, unit_price, ceiling, ps_pct เก็บเป็นข้อความเดิม); ข้อความที่ไม่ใช่ตัวเลขในฟิลด์เงิน → error ระบุแถว
- PID/Trans ID ที่เป็น number → `String` ของจำนวนเต็ม (ไม่มีเลขยกกำลัง)
- `status` ไม่ใช่ `ชดเชย`/`ไม่ชดเชย` → error ระบุแถว; `rep_no` ของแถวไม่ตรงกับ Summary → error ระบุแถว
- **ตรวจ:** `hcode` ≠ ค่าที่ตั้ง → error `'รหัสหน่วยบริการในไฟล์ (<x>) ไม่ใช่ <hcode>'`; rep_no ไม่ตรงรูปแบบ หรือวันที่ในเลข REP ≠ REP Date → error; `Σpay ≠ normal_pay` หรือ `Σdeny ≠ normal_deny` (เทียบหลังปัด 2 ตำแหน่ง) → ok แต่ `checks.*Ok = false` และเตือน `'ยอดชดเชยในรายการ (x) ไม่ตรงกับ Summary (y)'`; **ห้ามเทียบ normal_claim กับ Σclaim**
- `rep.fund` จากตัวอักษรนำหน้าเลข REP, `fy`/`rep_month` จาก rep_date (ปีงบ พ.ศ., เดือน `YYYY-MM` ค.ศ.), `row_count = items.length`
- **DENY CODE:** ข้อมูลเริ่มแถว 2, A = code, B = description, ข้ามแถวที่ code ว่าง; ไม่มีชีตนี้ → `denyCodes: []` และเตือน

**fixture สังเคราะห์** `tests/fixtures/dmis/reps.js` (export `PEOPLE`, `REPS`; ใช้ซ้ำใน Task 5–7, 14) — ผลลัพธ์ที่ `parseRep` ต้องได้ ทุกแถว `hmain:'11069'`, `hn/an/date_j/ps_code/ps_pct/stm_note/hsend: ''`, `qty:'1'`, `unit_price` = claim เป็นข้อความ, `item_seq` นับ 1.. ในแต่ละ REP, add/recall = 0 ถ้าไม่บอก; `trans_id` 12 หลักขึ้นต้น `9` ไม่ซ้ำ; สรุป REP คำนวณจากแถว (`normal_pay_n` = จำนวนแถวชดเชย, `normal_pay` = Σpay, `normal_deny_n` = จำนวนแถวไม่ชดเชย, `normal_deny` = Σdeny, `normal_claim_n` = จำนวนแถว, `normal_claim` = Σpay + Σdeny, appeal ทั้งหมด 0)

PEOPLE: P1 `9000000000011` `นาย ทดสอบ หนึ่ง`, P2 `9000000000029` `นาง ทดสอบ สอง`, P3 `9000000000037` `นางสาว ทดสอบ สาม`, P4 `9000000000045` `นาย ทดสอบ สี่`, N1 `ANTIHIV-99999-0001-0000011` ชื่อ `''`

| REP | rep_no | rep_date | แถว: คน, วันบริการ, รายการ, สิทธิ, claim, สถานะ, pay, deny, add, รหัส |
|---|---|---|---|
| A | DMTB69083100901 | 2026-08-31 | a1 P1 2026-08-01 `ตรวจเสมหะ AFB` UCS 20 ชดเชย 20/0; a2 P1 2026-08-01 `ตรวจเสมหะ  AFB ` UCS 20 ไม่ชดเชย 0/20 TB104; a3 P2 2026-08-05 `ค่ายา` UCS 300 ไม่ชดเชย 0/300 TB305; a4 P3 2026-08-07 `ค่าบริการ` `''` 200 ไม่ชดเชย 0/200 TB301 |
| B | DMTB69091500901 | 2026-09-15 | b1 P2 2026-08-05 `ค่ายา` UCS 300 ไม่ชดเชย 0/300 TB305; b2 P3 2026-08-07 `ค่าบริการ` UCS 200 ไม่ชดเชย 0/0 add 200 `''`; b3 P4 2026-09-01 `ค่ายา` WEL 160 ไม่ชดเชย 0/0 KT099 |
| C | DMTB69103100902 | 2026-10-31 | c1 P2 2026-08-05 `ค่ายา` UCS 300 ชดเชย 300/0; c2 P1 2026-10-02 `ค่าบริการ` UCS 100 ไม่ชดเชย 0/100 TB332; c3 P4 2026-10-03 `ตรวจเสมหะ AFB` SSS 20 ชดเชย 20/0 |
| D | DNAP69113000903 | 2026-11-30 | d1 N1 2026-11-01 `ยาต้านไวรัส` UCS 1000 ไม่ชดเชย 0/1000 NA040; d2 N1 2026-11-01 `ตรวจ CD4` UCS 500 ชดเชย 500/0 |
| F | DMTB69121000904 | 2026-12-10 | f1 P1 2026-10-02 `ค่าบริการ` UCS 100 ไม่ชดเชย 0/100 TB332 |
| E | DMTB69123100905 | 2026-12-31 | e1 P1 2026-10-02 `ค่าบริการ` UCS 100 ไม่ชดเชย 0/100 TB332 |

DENY CODE ของทุก REP: `TB104 เคยจ่ายแล้ว`, `TB301 ข้อมูลไม่ครบ`, `TB305 ไม่พบผลตรวจ`, `TB332 ส่งข้อมูลซ้ำซ้อน`, `KT099 กองทุนอื่นจ่าย`, `NA040 ไม่พบการลงทะเบียน` (ข้อความสังเคราะห์)

`tests/fixtures/dmis/rep-model.js` export `makeRepModel(def, opts)` → Model ที่เลียนไฟล์จริง: ชีต `Summary, Detail, Individual, DENY CODE`; Summary หัวแถว 6–11 แบบ merge ที่ประกอบแล้วได้ชื่อตามตารางข้างบน ข้อมูลแถว 12 (A–D = `'7','ร้อยเอ็ด',hcode,'รพ.ทดสอบ'`, G = REP Date `dd/mm/yyyy` ค.ศ.) และคอลัมน์ Z ที่หัวเป็น `ATK / ค่าบริการแจกชุดตรวจโควิด-19 / ข้อมูลปกติ / เรียกเก็บ / รายการ` มีตัวเลขสุ่ม; Individual หัวแถว 6–8 แบบ merge (`เรียกเก็บ` ครอบ N6:Q6, `ล่าช้า (PS)` R6:S6, `ชดเชย` T6:W6 และแถว 7 ของ T = `ชดเชย`, คอลัมน์เดี่ยว merge แนวตั้ง 6–8), ข้อมูลจากแถว 9 (A = 1..n), ตามด้วยแถวว่าง, แถว A = `'หมายเหตุ'`, และตารางรหัส B–C 3 แถว; `opts`: `{ iHeader: 'HCODE' | 'หน่วยบริการแม่ข่าย (HmainOP)', jHeader: 'วันที่ลงทะเบียน' | 'วันที่ส่งข้อมูล', withAA: false, numbersAsText: false, serialDates: false, summaryPatch: {}, dropColumn: null, hcode: '11069' }`; `makeSheet1Model()` → ชีตเดียว `Sheet1`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** `tests/web/dmis-parse.test.js`

```js
import { parseRep, composeHeaders } from '../../web/js/dmis/rep-parse.js';
import { workbookToModel } from '../../web/js/dmis/xlsx-model.js';
import { REPS } from '../fixtures/dmis/reps.js';
import { makeRepModel, makeSheet1Model } from '../fixtures/dmis/rep-model.js';

test('parses every synthetic REP exactly', () => {
  for (const k of ['A', 'B', 'C', 'D', 'E', 'F']) {
    const r = parseRep(makeRepModel(REPS[k]));
    assert.equal(r.ok, true, k);
    assert.deepEqual(r.items, REPS[k].items, k);
    assert.deepEqual(r.rep, REPS[k].rep, k);
    assert.deepEqual(r.denyCodes, REPS[k].denyCodes, k);
  }
});
test('header variants: HCODE vs HmainOP, both J names, optional AA', () => {
  for (const opts of [{ iHeader: 'หน่วยบริการแม่ข่าย (HmainOP)', jHeader: 'วันที่ส่งข้อมูล', withAA: true }, { iHeader: 'HCODE', jHeader: 'วันที่ลงทะเบียน' }]) {
    const r = parseRep(makeRepModel(REPS.C, opts));
    assert.equal(r.ok, true); assert.equal(r.items[0].hmain, '11069');
    assert.equal(r.items[0].hsend, opts.withAA ? '11069' : '');
  }
});
test('numbers as text with commas, serial dates', () => {
  const r = parseRep(makeRepModel(REPS.D, { numbersAsText: true, serialDates: true }));
  assert.equal(r.ok, true); assert.equal(r.items[0].claim, 1000); assert.equal(r.items[0].service_date, '2026-11-01');
});
test('rejects: Sheet1 file, missing column, wrong hcode, REP date mismatch, bad status', () => {
  assert.equal(parseRep(makeSheet1Model()).error, 'ไฟล์นี้ไม่มีชีต Individual กรุณาดาวน์โหลดแบบเต็ม');
  assert.match(parseRep(makeRepModel(REPS.C, { dropColumn: 'สถานะ' })).error, /ขาดคอลัมน์: .*สถานะ/);
  assert.match(parseRep(makeRepModel(REPS.C, { hcode: '10999' })).error, /10999/);
  assert.equal(parseRep(makeRepModel(REPS.C, { summaryPatch: { G: '30/10/2026' } })).ok, false);
});
test('sum mismatch is a warning, never a block; KT099 claim excess is not checked', () => {
  const r = parseRep(makeRepModel(REPS.C, { summaryPatch: { K: 999 } }));
  assert.equal(r.ok, true); assert.equal(r.checks.sumPayOk, false); assert.equal(r.warnings.length, 1);
  assert.equal(parseRep(makeRepModel(REPS.B)).warnings.length, 0);   // B มี KT099 claim 160 ที่ไม่อยู่ใน normal_claim
});
test('errors never contain patient data', () => {
  const r = parseRep(makeRepModel(REPS.C, { rowPatch: { 1: { status: 'อื่น ๆ' } } }));
  assert.equal(r.ok, false); assert.match(r.error, /^แถวที่ 10/); assert.ok(!r.error.includes('900000000'));
});
test('workbookToModel keeps absolute positions', () => {
  // XLSX ปลอม: decode_range('B2:C3') → {s:{r:1,c:1}, e:{r:2,c:2}}, encode_cell({r,c}) → 'A1' style
  // sheet ที่มี !ref 'B2:C3' และช่อง B2 = 'x' → rows[1][1] === 'x', rows[0][0] === null, merges ส่งต่อจาก ws['!merges'] (ไม่มี → [])
});
```

(`rowPatch` เป็น option เพิ่มของ `makeRepModel`: `{ [indexของแถวข้อมูล]: {field: value} }`)

- [ ] **Step 2–4:** รันให้ล้ม → เขียน fixture, builder, `xlsx-model.js`, `rep-parse.js` → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis): browser REP parser with synthetic fixtures"`

---

### Task 5: งานติดตาม — คำนวณใหม่ และ `dmis.cases.*`

**Files:**
- Create: `gas/src/DmisCases.js`, `tests/gas/dmis-cases.test.js`, `tests/helpers/dmis.js`
- Modify: `gas/src/Router.js`

**Interfaces:**
- Consumes: Task 3 ทั้งหมด, `maskPerson_`/`maskId_`/`maskName_`, `maskIdsInText_`, `audit_`, `requireCap_`, `can_`, `findUser_`
- Produces:
  - `dmisRecomputeCases_(svc, fund, keys: string[], source: 'import'|'delete', actor: string): { total, opened, paid, changed, removed }` — ต้องถูกเรียกภายใน `svc.lock.withLock` (ตัวมันเองเรียก withLock ซ้อนได้เพราะ lock re-entrant): อ่าน REPS (เฉพาะ active → `repDates`), `ITEMS_<fund>` (แถวที่ case_key อยู่ใน keys และ rep_no active), CASES, DENY_CODES, FUNDS; ต่อคีย์: `dmisDeriveCase_` → null = ลบแถว CASES ของคีย์นั้น (ถ้ามี) และ log `to_state ''`; ไม่ null = สร้าง/แทนแถว (คงฟิลด์ manual_*, assignee, note, case_id เดิม; งานใหม่ได้ case_id สุ่มตาม Global Constraints) แล้วคำนวณ `state`/`failed_n` ด้วย `dmisCaseState_` (fixable ของ `last_code`; รหัสที่ไม่มีใน DENY_CODES = แก้ได้), `deadline_date` = service_date + deadline_days ของกองทุน (ว่างถ้าไม่ได้ตั้ง), `deny_rep_dates`/`trans_ids` เก็บแบบคั่นด้วย `,`; state เปลี่ยน (รวมงานใหม่) → แถว CASE_LOG `{source, username: actor}`; เขียน CASES ด้วย `writeAll` ครั้งเดียว และ append CASE_LOG ครั้งเดียว; `total` = จำนวนคีย์ที่มีงานหลังคำนวณ, `opened` = state ∈ TODO/IN_PROGRESS/RESUBMITTED, `paid` = PAID
  - `dmisRestateCases_(svc, pred: (caseRow) => boolean, source: 'settings', actor): number` — คำนวณ state/failed_n/deadline_date ใหม่จากข้อมูลใน CASES (ไม่อ่าน ITEMS) สำหรับแถวที่ pred เป็นจริง, log ที่เปลี่ยน, คืนจำนวนที่เปลี่ยน
  - `dmisMaskCase_(c, ctx, today): MaskedCase` — `MaskedCase = { id: case_id, fund, code: last_code, pid, name, service_date, item, claim_amount: number, state, failed_n: number, resubmit_count: number, assignee, note, recovered_amount: number, first_rep_date, age_days: number /* today − first_rep_date */, deadline_date, remaining_days: number|null }`; pid ผ่าน `maskId_`, name ผ่าน `maskName_` เมื่อ `!ctx.unmasked`; **ห้ามมี case_key**
  - คำสั่ง (ลงทะเบียนใน `actionTable_`):
    - `dmis.cases.list` (view.individual) `{ fund = 'OVERVIEW', code = '', state = '', assignee = '', failedOnly = false, fy = '', q = '', page = 1 }` → `{ rows: MaskedCase[], total, page, pageSize: 100, openCount, openAmount, codes: string[] }` — fund `OVERVIEW` = ทุกกองทุน (ไม่มี `dmis.dnap.individual` → ตัด DNAP), fund `DNAP` โดยไม่มีสิทธิ์ → `FORBIDDEN`; `fy` = ปีงบของ first_rep_date; `q` ตรงตัวกับ trans_ids หรือ pid (ปิดข้อมูลอยู่: pid ต้องตรงทั้งตัวหลังตัดตัวคั่น; เปิดข้อมูลอยู่: pid ค้นแบบ substring ได้); เรียง: เหลือเวลาน้อยก่อน (null ท้าย), แล้ว claim_amount มากก่อน; `openCount/openAmount` = งาน TODO/IN_PROGRESS/RESUBMITTED ของกองทุนที่กรอง (ไม่สนตัวกรองอื่น ไม่กรองปีงบ); AUDIT `view.individual` module `dmis.cases` target fund detail `{ page, hasQuery }`
    - `dmis.cases.update` (dmis.cases.edit) `{ id, state?, assignee?, note? }` → MaskedCase — state ∈ `DMIS_MANUAL_STATES` เท่านั้น; `WONT_FIX` ต้องมี note ≥ 3 ตัว; note ≤ 500 ตัว ผ่าน `maskIdsInText_` ก่อนเก็บ; assignee = `''` หรือ username ที่ active และบทบาทมี `dmis.cases.edit`; งาน PAID → `CONFLICT 'งานนี้ได้ชดเชยแล้ว'`; ตั้ง manual_state_at = now, manual_by; คำนวณ state ใหม่; log `source 'manual'`; AUDIT `case.update` module `dmis` target case_id detail `{ state, assigned: assignee !== undefined }`
    - `dmis.cases.bulkUpdate` (dmis.cases.edit) `{ ids?: string[] (≤ 5000), filter?: <พารามิเตอร์ของ list ยกเว้น page>, state?, assignee?, note? }` → `{ updated, skipped }` — ใช้ ids หรือ filter อย่างใดอย่างหนึ่ง; ข้าม PAID; เขียน CASES ครั้งเดียว; AUDIT 1 แถว detail `{ updated, state, byFilter: !!filter }`
    - `dmis.cases.history` (view.individual) `{ id }` → `{ case: MaskedCase, reps: [{ rep_no, rep_date, rows: [{ trans_id, status, deny_code, claim, pay, deny, add }] }], log: [{ ts, username, from_state, to_state, note, source }] }` — reps จาก ITEMS ของคีย์ (REP active เรียงตามวันที่); DNAP ต้องมีสิทธิ์; AUDIT `view.individual` module `dmis.cases` target case_id
    - `dmis.assignees` (dmis.cases.edit) → `[{ username, displayName }]` ผู้ใช้ active บทบาท AUDITOR/CLAIM_STAFF/ADMIN
  - `id` ที่ไม่พบ → `INVALID_INPUT 'ไม่พบงานนี้'`

- งานใหม่ได้ `assignee` ตั้งต้นจาก `FUNDS.assignee` ของกองทุน (งานเดิมคง assignee ของตัวเอง)
- **version ของข้อมูล DMIS** ประกาศใน DmisCases.js: `dmisVersion_(svc)` = `svc.props.get('DMIS_VER') || '0'`, `dmisBumpVersion_(svc)` ตั้งเป็น `String(Number(ver) + 1)`; คำสั่งที่เปลี่ยนข้อมูล (update, bulkUpdate และคำสั่งใน Task 6, 8) bump หนึ่งครั้งต่อคำขอ ส่วน `dmisRecomputeCases_`/`dmisRestateCases_` **ไม่ bump เอง**
- ทุกการเขียน CASES/CASE_LOG อยู่ใน `svc.lock.withLock`
- `tests/helpers/dmis.js` (สร้างใน task นี้ ใช้ซ้ำใน Task 6–8, 12, 14): `loginAs(f, G, role): token` (สร้างผู้ใช้ VIEWER→`viewer1`, EXECUTIVE→`exec1`, AUDITOR→`audit1`, CLAIM_STAFF→`claim1`, ADMIN→`admin1` PIN `123456` ถ้ายังไม่มี แล้วล็อกอินผ่าน `G.handle_`), `call(f, G, token, action, params)` (= `plain(G.handle_({action, token, ...params}, f.svc))`), `seedDmis(f, G, repKeys: string[])` (ใส่ `dmisSeedRows_`, REPS active, ITEMS_* พร้อม case_key จาก fixture ตรงลงชีตปลอม โดยไม่ผ่านการนำเข้า)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** — เตรียมข้อมูลโดยใส่แถวตรงลงของปลอม: REPS (A, B, C, D active), ITEMS_DMTB/ITEMS_DNAP จาก fixture (เติม case_key ด้วย `dmisCaseKey_`, import_id `'t'`), DENY_CODES จาก `dmisSeedRows_`, FUNDS จาก seed; แล้วเรียก `dmisRecomputeCases_` ต่อกองทุนด้วย keys ทั้งหมด

```js
test('recompute over A+B+C (DMTB) and D (DNAP)', () => {
  // DMTB → total 4: K(P2 ค่ายา) PAID resubmit 1 recovered 300 paid_rep DMTB69103100902;
  //   K(P3 ค่าบริการ) PAID resubmit 0 recovered 200 paid_rep DMTB69091500901;
  //   K(P4 ค่ายา KT099) NO_ACTION; K(P1 ค่าบริการ TB332) TODO failed_n 0 deadline_date '2027-09-27'
  //   ไม่มีงานของ P1 ตรวจเสมหะ (REP แรกได้ชดเชย) และ P4 ตรวจเสมหะ
  // DNAP → total 1 TODO NA040 claim 1000
  // CASE_LOG มี 5 แถว source 'import' (งานใหม่ทุกงาน)
});
test('import order does not matter', () => {
  // ใส่ REP C ก่อน (recompute) → ไม่มีงานของ P2 ค่ายา; เพิ่ม A (recompute) → PAID resubmit 0; เพิ่ม B → PAID resubmit 1 — ผลสุดท้ายตรงกับเทสต์ก่อน
});
test('manual RESUBMITTED: older REP keeps it, newer REP reverts to TODO', () => {
  // now 2026-12-15: update TB332 case → RESUBMITTED
  // เพิ่ม F (2026-12-10) + recompute → state RESUBMITTED, resubmit_count 1
  // เพิ่ม E (2026-12-31) + recompute → state TODO, failed_n 2; CASE_LOG มีแถว RESUBMITTED→TODO source 'import'
});
test('list: masking, DNAP gate, no case_key anywhere', () => {
  // EXECUTIVE list OVERVIEW → rows ไม่มี DNAP; JSON.stringify(res) ไม่มี '9000000000029', 'ทดสอบ สอง', '|' + '2026-08-05'
  // EXECUTIVE list fund DNAP → FORBIDDEN; CLAIM_STAFF list fund DNAP → 1 แถว pid 'ANTIHIV-*****-****-****011'
  // CLAIM_STAFF ที่ unmask แล้ว → pid เต็ม, meta.masked false
  // q '9000000000029' (EXECUTIVE) → 1 แถว; q '9000000000' → 0 แถว; q = trans_id ของ b1 → 1 แถว
  // openCount/openAmount ของ DMTB = 1 / 100
});
test('permissions table', () => {
  // ไม่มี token: list/history → AUTH_REQUIRED; VIEWER: list → FORBIDDEN; EXECUTIVE: update → FORBIDDEN; AUDITOR: update → ok
});
test('update rules', () => {
  // state 'PAID' → INVALID_INPUT; WONT_FIX ไม่มี note → INVALID_INPUT; งาน PAID → CONFLICT
  // note 'ผู้ป่วย 1 1037 00012 34 5 <b>x</b>' → เก็บและคืน note ที่มี '110******2345' และไม่มี '1037'
  // assignee 'viewer1' (VIEWER) → INVALID_INPUT; assignee 'claim1' → ok
  // AUDIT detail ไม่มี note
});
test('bulkUpdate by filter skips PAID and writes CASES once', () => {
  // AUDITOR bulkUpdate { filter: { fund: 'DMTB', state: '' }, assignee: 'claim1' } → { updated: 2, skipped: 2 } (PAID 2 งานถูกข้าม)
  // appendLog/writeAll ของ CASES เกิด 1 ครั้งในคำขอนั้น; DMIS_VER เพิ่ม 1
});
test('history: reps and log, masked', () => {
  // history ของงาน P2 ค่ายา → reps = [A (ไม่ชดเชย TB305), B (ไม่ชดเชย TB305), C (ชดเชย 300)] ตามวันที่; log มีแถวเปิดงาน
  // JSON ไม่มี '9000000000029' และไม่มี case_key; งาน DNAP โดย EXECUTIVE → FORBIDDEN
});
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน `DmisCases.js` + ลงทะเบียน action → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis): case tracking — recompute, list, update, bulk, history"`

---

### Task 6: นำเข้า REP ฝั่งหลังบ้าน และลบ REP

**Files:**
- Create: `gas/src/DmisImport.js`, `tests/gas/dmis-import.test.js`
- Modify: `gas/src/Router.js`, `tests/helpers/dmis.js`

**Interfaces:**
- Consumes: Task 2, 3, 5 (`dmisRecomputeCases_`, `dmisVersion_`, `dmisBumpVersion_`), `audit_`
- Produces:
  - `dmisHcode_(svc): string` — แถว `dmis.hcode` ใน SETTINGS ของ core หรือ `CONFIG.DMIS_HCODE`
  - คำสั่ง:
    - `dmis.precheck` (dmis.import) `{ repNos: string[] (1..100) }` → `{ results: { [repNo]: 'new'|'duplicate'|'stale' }, hcode }` (duplicate = active, stale = importing; hcode = `dmisHcode_(svc)` ให้หน้านำเข้าใช้ตรวจไฟล์)
    - `dmis.importBegin` (dmis.import) `{ rep: RepParsed, denyCodes, fileName, rowCount }` → `{ importId }`
    - `dmis.importChunk` (dmis.import) `{ importId, seq, rows }` → `{ received, duplicate }`
    - `dmis.importCommit` (dmis.import) `{ importId }` → `{ repNo, fund, rowCount, cases: {total, opened, paid, changed}, capacityWarn: boolean }`
    - `dmis.deleteRep` (admin) `{ repNo }` → `{ repNo, removedRows, cases: {...} }`
    - `dmis.imports.list` (dmis.import) → `{ imports: [{ import_id, username, rep_no, fund, files, started_at, finished_at, result, row_count }] (ใหม่ก่อน 200 แถว), stale: [{ rep_no, fund, imported_at, imported_by }] }`
  - เพิ่มใน `tests/helpers/dmis.js`: `importRep(f, G, token, def, { chunkSize = 2 } = {})` เรียก begin → chunks → commit ผ่าน `call` แล้วคืนผลของ commit (ใช้ซ้ำใน Task 7, 8, 14)

**ลำดับในแต่ละคำสั่ง** (ทุกคำสั่งที่เขียน ทำใน `svc.lock.withLock`):
- **guard การนำเข้า:** Script Property `DMIS_IMPORT_ACTIVE` = JSON `{importId, username, at}`; ถือว่าค้างเมื่อ `now − at > CONFIG.DMIS_IMPORT_IDLE_SEC`; begin ของผู้ใช้อื่นขณะ guard ยังไม่ค้าง → `CONFLICT 'มีการนำเข้าไฟล์อยู่ กรุณารอสักครู่แล้วลองใหม่'`; ผู้ใช้เดิม begin ซ้ำ → แทนที่ guard ได้; chunk ต่ออายุ `at`; commit และ deleteRep ของ REP นั้นล้าง guard
- **begin:** `dmisRepFromParams_(rep, dmisHcode_(svc))`; `rowCount === rep.row_count`; fileName ตัดเหลือชื่อไฟล์ ≤ 200 ตัว; denyCodes ≤ 500 แถว code `/^[A-Z0-9]{1,12}$/` description ≤ 300; REPS มี rep_no นี้แบบ active → `CONFLICT 'REP <rep_no> นำเข้าแล้ว'`; แบบ importing → ลบแถว ITEMS ของ rep_no นั้น, แถว AGG, แถว REPS เดิมก่อน; FUNDS ยังไม่มีกองทุนนี้ → เพิ่ม `{code, name_th: code, description: '', icon: 'folder', deadline_days: '', assignee: '', sort: '999', active: 'Y'}`; `ensureSheet('ITEMS_' + fund, DMIS_ITEM_COLUMNS)`; DENY_CODES: รหัสใหม่เพิ่ม (fixable `'N'` ถ้าอยู่ใน `DMIS_UNFIXABLE_DEFAULT` ไม่งั้น `'Y'`, fund, first_seen_rep, updated_by `'import'`), รหัสเดิมเติมเฉพาะ description ที่ว่าง; REPS append state `importing`, `chunks_done ''`, `rows_received '0'`; IMPORTS append; ตั้ง guard
- **chunk:** importId ต้องตรงกับ REPS ที่ importing; seq จำนวนเต็ม 0..999; rows 1..500 แถว; seq อยู่ใน `chunks_done` แล้ว → `{received, duplicate: true}` โดยไม่เขียน; ไม่งั้น `dmisNormalizeItemRow_` ทุกแถว (index = seq × 500 + i), เติม `case_key`, `import_id`, append ทีเดียว, อัปเดต `chunks_done`/`rows_received` (เกิน row_count → `INVALID_INPUT`)
- **commit:** rows_received ต้องเท่ากับ row_count และจำนวนแถว ITEMS ที่ import_id นี้ต้องเท่ากัน ไม่งั้น `INVALID_INPUT 'ข้อมูลไม่ครบ ได้ x จาก y แถว กรุณานำเข้าใหม่'` (คง importing); เขียน AGG ของ REP (ลบของเดิมของ rep_no + append `dmisBuildAgg_`); REPS → `active`, `imported_at`; `dmisRecomputeCases_` ด้วย case_key ทั้งหมดของ REP; IMPORTS → finished_at, result `'ok'`; AUDIT `import` module `dmis` target rep_no detail `{ fund, rows }`; bump version; `capacityWarn = cellCount() ≥ CONFIG.DMIS_CELL_WARN`
- **deleteRep:** REP ไม่พบ → `INVALID_INPUT`; REP ที่ guard ยังไม่ค้างและกำลังนำเข้า → `CONFLICT`; ลบแถว ITEMS ของ rep_no (เก็บ case_key ไว้), AGG, REPS; `dmisRecomputeCases_(…, 'delete', …)`; AUDIT `delete` module `dmis` target rep_no detail `{ fund, rows }`; bump version

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('happy path A, B, C, D in chunks of 2', () => {
  // หลัง import 4 REP: REPS 4 แถว active; ITEMS_DMTB 10 แถว, ITEMS_DNAP 2 แถว; CASES ตรงกับเทสต์แรกของ Task 5
  // AGG ของ C มีมิติ status: ชดเชย n2 claim 320 pay 320 / ไม่ชดเชย n1 claim 100 deny 100
  // AUDIT มี 4 แถว action 'import'; DMIS_VER = '4'; FUNDS ยังมี 8 กองทุน (DMTB/DNAP มีอยู่แล้ว)
});
test('precheck: new / duplicate / stale', () => {
  // หลัง import A และ begin B (ไม่ commit): precheck [A, B, C] → { A: 'duplicate', B: 'stale', C: 'new' }; repNos 101 ตัว → INVALID_INPUT; VIEWER → FORBIDDEN
});
test('chunk resend is idempotent; out-of-range rows rejected', () => {
  // ส่ง seq 0 สองครั้ง → ครั้งที่สอง duplicate true, ITEMS ไม่เพิ่ม; ส่งแถวเกิน row_count → INVALID_INPUT
});
test('dead import never shows and re-import starts clean', () => {
  // begin C + chunk 0 แล้วหยุด → precheck C = 'stale'; dmis.funds / dmis.reps ไม่นับ C (ตรวจใน Task 7 ด้วย)
  // import C ใหม่ทั้งหมด → ITEMS_DMTB มีแถวของ C 3 แถวพอดี; REPS มี C แถวเดียว
});
test('duplicate active REP → CONFLICT; concurrent importer → CONFLICT; stale guard taken over', () => {
  // claim1 begin A (ไม่ commit); admin begin B → CONFLICT ข้อความไทย
  // setNow +11 นาที → admin begin B → ok
});
test('commit with missing rows → INVALID_INPUT and stays importing', () => {
  // begin C (rowCount 3) + chunk ที่มี 2 แถว → commit → INVALID_INPUT ข้อความมี 'ได้ 2 จาก 3'; REPS ของ C ยัง importing; CASES ไม่เปลี่ยน
});
test('new fund code from file: FUNDS row and ITEMS sheet created', () => {
  // REP สังเคราะห์ DXYZ69103100906 → FUNDS มี DXYZ name_th 'DXYZ'; sheets.dmis.ITEMS_DXYZ มีอยู่
});
test('deleteRep (admin only) recomputes cases', () => {
  // หลัง import A,B,C: claim1 deleteRep → FORBIDDEN; admin deleteRep C → งาน P2 ค่ายา กลับเป็น TODO failed_n 1, งาน TB332 ถูกลบ
  // AUDIT action 'delete'
});
test('wrong hcode and REP number/date mismatch rejected at begin', () => {
  // rep.hcode '10999' → INVALID_INPUT; rep.rep_date '2026-10-30' กับ rep_no ...1031... → INVALID_INPUT; rowCount ≠ rep.row_count → INVALID_INPUT
});
test('imports.list shows finished imports and stale REPs', () => {
  // หลัง import A และ begin B ค้าง → imports มี A result 'ok' (ใหม่ก่อน) และแถวของ B ที่ finished_at ว่าง; stale = [{ rep_no: B, … }]
});
test('capacityWarn follows cellCount', () => {
  // makeFakeSvc({ cellCountOverride: 8000000 }) → commit.capacityWarn === true
});
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน `DmisImport.js`, helper, ลงทะเบียน action → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis): chunked REP import, delete and import history"`

---

### Task 7: คำสั่งอ่านข้อมูล DMIS และการ์ดหน้าแรก

**Files:**
- Create: `gas/src/Dmis.js`, `tests/gas/dmis-read.test.js`
- Modify: `gas/src/Router.js`, `gas/src/Home.js`, `tests/gas/home.test.js`, `tests/gas/admin.test.js` (สิทธิ์ audit.export)

**Interfaces:**
- Consumes: Task 2–6, `cacheGetJson_`, `cachePutJson_`, `maskPerson_`, `maskId_`, `audit_`
- Produces:
  - `dmisParseFy_(v): number` (จำนวนเต็ม 2500–2700 ไม่งั้น `INVALID_INPUT`), `dmisParseFund_(v, { allowOverview = true }): string` (`OVERVIEW` หรือ `/^[A-Z]{2,8}$/`)
  - `dmisActiveReps_(svc): RepRow[]` — แถว REPS ที่ `state === 'active'` เท่านั้น
  - คำสั่งที่ cache ได้ (key `'dmis:' + dmisVersion_(svc) + ':' + action + ':' + params ที่ใช้`, TTL `CONFIG.DMIS_CACHE_TTL_SEC`, ตั้ง `ctx.cachedAt` เมื่ออ่านจาก cache):
    - `dmis.funds` (view.summary) `{ fy }` → `{ fy, cards: FundCard[] }` ใบแรก code `OVERVIEW`; ต่อจากนั้นกองทุนที่ `active === 'Y'` เรียงตาม sort แล้ว code — `FundCard = { code, name, description, icon, hasData, repCount, itemCount, claim, pay, deny, pct: number|null, openCount, openAmount, recovered }`; claim/pay/deny จาก REPS (normal_*) ของปีงบ, itemCount = Σrow_count, open = งาน TODO/IN_PROGRESS/RESUBMITTED ทั้งหมด (ไม่กรองปีงบ), recovered = Σrecovered_amount ของงาน PAID ที่ปีงบของ paid_rep_date = fy; `hasData = repCount > 0`
    - `dmis.dashboard` (view.summary) `{ fy, fund }` → `{ fund, fy, kpi: { claim, pay, deny, pct, netPay, openCount, openAmount, recovered }, monthly: [{ monthKey, pay: number|null, deny: number|null }] /* 12 เดือน ต.ค.–ก.ย. ไม่มี REP = null */, topDeny: [{ code, description, fixable, n, amount }] /* จาก AGG deny_code เรียง amount มากไปน้อย 10 อันดับ */, byRight: [{ key, n, claim, pay, deny }], byItem: [...] /* 20 อันดับ claim มากสุด */, codeResults: [{ code, description, cases, amount, resubmitted, paidAfter, successPct, warn }] }` — `netPay = Σnormal_pay + Σappeal_add − Σappeal_recall`; codeResults จากงานที่ first_rep_date อยู่ในปีงบ จัดกลุ่มตาม first_code: `resubmitted` = จำนวนงานที่ resubmit_count > 0 หรือ PAID, `paidAfter` = จำนวน PAID, `successPct = paidAfter / resubmitted × 100` (resubmitted 0 → null), `warn = resubmitted ≥ 5 && paidAfter === 0`, เรียง cases มากไปน้อย แล้ว amount มากไปน้อย
    - `dmis.compare` (view.summary) `{ fy, baseFy }` → `{ fy, baseFy, months: ['ต.ค.', …, 'ก.ย.'], series: { fy: (number|null)[12], base: (number|null)[12] } /* ชดเชยรายเดือน */, byFund: [{ code, name, fy: {claim, pay, pct}, base: {claim, pay, pct} }] }`
    - `dmis.reps` (view.reports) `{ fy, fund }` → `{ rows: [{ rep_no, fund, period, rep_date, normal_* (6 ค่า), appeal_* (12 ค่า), pct, netPay }] }` เรียง rep_date ใหม่ก่อน (ตัวเลขเป็น number)
    - `dmis.codes` (view.summary) → `{ funds: [{ code, name }], codes: [{ code, description, fixable }] }`
  - คำสั่งที่ไม่ cache:
    - `dmis.items` (view.individual) `{ fund = 'OVERVIEW', rep = '', status = '', code = '', right = '', from = '', to = '', q = '', page = 1 }` → `{ rows, total, page, pageSize: 100 }` — แถวจาก ITEMS ของ REP active เท่านั้น เรียง rep_date ใหม่ก่อนแล้วตามลำดับในชีต; ฟิลด์ที่ส่ง: `rep_no, trans_id, pid, name, hn, an, right, service_date, item, claim, pay, deny, add, recall, status, deny_code, stm_note` (ไม่มี case_key, import_id); ปิดด้วย `maskPerson_(row, {name:'name', id:'pid', hn:'hn'}, ctx)`; กติกา DNAP และ q แบบเดียวกับ `dmis.cases.list` (q ตรงกับ trans_id หรือ pid); AUDIT `view.individual` module `dmis.items` target fund detail `{ rep, page, hasQuery }`
    - `dmis.search` (view.individual) `{ q }` → `{ results: [{ kind: 'rep', rep_no, fund, rep_date } | { kind: 'item', rep_no, trans_id, fund, pid /*ปิดแล้ว*/, service_date, item }] }` สูงสุด 20 — q ตัดช่องว่าง ยาว ≥ 4; REP: rep_no มี q (ไม่สนตัวพิมพ์); item: อ่าน ITEMS ทุกกองทุนเฉพาะเมื่อ q เป็นเลข 12 หลัก (trans_id ตรงตัว) หรือเป็น PID ตรงตัว (ตัวเลข 13 หลักหลังตัดตัวคั่น หรือข้อความที่มีทั้งตัวอักษรและตัวเลข ยาว ≥ 8 ตรงทั้งตัว); ไม่รวม DNAP ถ้าไม่มีสิทธิ์; AUDIT `search` module `dmis` detail `{ hasQuery: true, results: n }`
  - `dmisHomeCard_(svc, fy): Card` — ไม่มี REP active ในปีงบ → `{state:'nodata'}`; มี → `{ state: 'ok', badge: { label: 'ชดเชย', value: pct, unit: '%' }, metrics: [{ label: 'ชดเชย', value: pay, unit: 'บาท' }, { label: 'REP · รายการ', value: repCount, unit: 'REP', value2: itemCount, unit2: 'รายการ' }] }`
  - Home.js: `homeProviders_()` เพิ่ม `DMIS: dmisHomeCard_`; cache key หน้าแรกเป็น `'home:' + fy + ':' + dmisVersion_(svc)`
  - Router: `audit.export` เปลี่ยน cap เป็น `view.reports` (VIEWER ส่งออกรายงาน Summary ได้และต้องถูกบันทึก) — ปรับเทสต์เดิมที่คาด FORBIDDEN ให้เป็น ok สำหรับ VIEWER และคงเทสต์ PUBLIC → AUTH_REQUIRED

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** (นำเข้า A, B, C, D ด้วย `importRep` ก่อนทุกเทสต์)

```js
test('dmis.funds fy 2570', () => {
  // OVERVIEW: repCount 2, itemCount 5, claim 1920, pay 820, deny 1100, pct ≈ 42.708333, openCount 2, openAmount 1100, recovered 300
  // DMTB: repCount 1, itemCount 3, claim 420, pay 320, deny 100, pct ≈ 76.190476, openCount 1, openAmount 100, recovered 300
  // DNAP: claim 1500 pay 500 deny 1000 pct ≈ 33.333333 openCount 1 openAmount 1000 recovered 0
  // DCKD: hasData false, pct null, claim 0
});
test('dmis.funds fy 2569 and PUBLIC access', () => {
  // ไม่มี token → ok; DMTB repCount 2 itemCount 7 claim 840 pay 20 pct ≈ 2.380952 recovered 200
});
test('stale importing REP is invisible everywhere', () => {
  // begin E + chunk แล้วหยุด → funds/dashboard/reps/items/cases ของ fy 2570 เหมือนก่อน begin ทุกตัว
});
test('dmis.dashboard DMTB fy 2569', () => {
  // monthly: index 10 (ส.ค.) pay 20 deny 520; index 11 (ก.ย.) pay 0 deny 300; index อื่น null
  // topDeny: [TB305 n2 600, TB301 n1 200, TB104 n1 20, KT099 n1 0]
  // codeResults: TB305 {cases 1, amount 300, resubmitted 1, paidAfter 1, successPct 100}, TB301 {1, 200, 1, 1, 100}, KT099 {1, 160, 0, 0, null}
});
test('dmis.compare 2570 vs 2569 OVERVIEW', () => {
  // series.fy[0] 320, series.fy[1] 500, อื่น null; series.base[10] 20, series.base[11] 0
});
test('dmis.reps needs VIEWER; appeal columns present', () => {
  // PUBLIC → AUTH_REQUIRED; VIEWER fy 2569 fund DMTB → rows [B, A] (ใหม่ก่อน), A.normal_claim 540, A.appeal_add 0, A.pct ≈ 3.703704
});
test('dmis.items masking + DNAP gate + paging + audit without query', () => {
  // EXECUTIVE OVERVIEW fy-less → total 10 (DMTB เท่านั้น); ไม่มี PID/ชื่อเต็ม/case_key ใน JSON; AUDITOR เห็น hn เต็ม (ว่าง)
  // CLAIM_STAFF fund DNAP → 2 แถว; EXECUTIVE fund DNAP → FORBIDDEN; q '9000000000029' → 3 แถว (a3, b1, c1)
});
test('dmis.search: REP prefix, exact trans_id, exact PID only, DNAP gated', () => {
  // q 'DMTB6909' → 1 rep; q = trans_id ของ c2 → 1 item; q '90000000000' → 0 item; q 'ANTIHIV-99999-0001-0000011' โดย EXECUTIVE → 0, โดย CLAIM_STAFF → 2
  // AUDIT detail ไม่มี q
});
test('cache: second call cached, version bump invalidates', () => {
  // dmis.funds สองครั้ง → ครั้งที่สอง meta.cachedAt ไม่ null; cases.update (bump) → dmis.funds ครั้งถัดไป meta.cachedAt null
});
test('home.summary includes DMIS card and refreshes after import', () => {
  // fy 2570 → cards.DMIS.badge.value ≈ 42.708333, metrics[1] {value 2, value2 5}
  // import F (fy 2570) → home.summary ใหม่ (ไม่ใช่ของ cache) metrics[1].value === 3
});
test('permission table for every individual-level DMIS action', () => {
  // สำหรับ ['dmis.items', 'dmis.search', 'dmis.cases.list', 'dmis.cases.history']: ไม่มี token → AUTH_REQUIRED, VIEWER → FORBIDDEN, EXECUTIVE → ok และ meta.masked true
});
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน `Dmis.js`, แก้ Home.js/Router.js → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis): read actions, search and home card"`

---

### Task 8: ตั้งค่า DMIS ฝั่งหลังบ้าน

**Files:**
- Create: `gas/src/DmisSettings.js`, `tests/gas/dmis-settings.test.js`
- Modify: `gas/src/Router.js`

**Interfaces:**
- Consumes: `dmisRestateCases_`, `dmisBumpVersion_`, `dmisHcode_`, `audit_`
- Produces (ทุกคำสั่ง cap `admin`):
  - `dmis.settings.get` → `{ hcode, funds: FundRow[] (ทุกแถว รวม inactive), codes: CodeRow[], cellCount, cellWarn: boolean, cellLimit }`
  - `dmis.settings.saveFund` `{ code, name_th, description, icon, deadline_days, assignee, sort, active }` → FundRow — code `/^[A-Z]{2,8}$/` (ใหม่ได้), name_th 1–80, description ≤ 200, icon `/^[a-z0-9-]{1,40}$/`, deadline_days `''` หรือจำนวนเต็ม 1–3650, assignee `''` หรือผู้ใช้ตาม `dmis.assignees`, sort จำนวนเต็ม 0–9999, active `Y|N`; deadline_days เปลี่ยน → `dmisRestateCases_` เฉพาะงานของกองทุนนั้น; AUDIT `settings` module `dmis` target code detail `{ field: [ชื่อฟิลด์ที่เปลี่ยน] }`
  - `dmis.settings.saveCode` `{ code, description, fixable }` → CodeRow — fixable `Y|N`; fixable เปลี่ยน → restate งานที่ `last_code === code`; AUDIT
  - `dmis.settings.saveHcode` `{ hcode }` — `/^\d{5}$/`; upsert แถว `dmis.hcode` ใน SETTINGS ของ core (`updated_at`, `updated_by`); AUDIT
  - ทุกการบันทึก bump version (การ์ดและแดชบอร์ดเห็นค่าใหม่ทันที)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('only ADMIN', () => { /* CLAIM_STAFF → FORBIDDEN ทุกคำสั่ง; ไม่มี token → AUTH_REQUIRED */ });
test('saveCode TB332 fixable N → open case becomes NO_ACTION and logs source settings', () => {});
test('saveCode KT099 fixable Y → NO_ACTION case becomes TODO', () => {});
test('saveFund DMTB deadline 30 → deadline_date recomputed; dmis.funds shows new name after save', () => {});
test('saveHcode then importBegin with old hcode → INVALID_INPUT', () => {});
test('validation', () => { /* icon 'x y' → INVALID_INPUT; deadline_days '0' → INVALID_INPUT; name_th '' → INVALID_INPUT */ });
test('cellWarn', () => { /* cellCountOverride 8000000 → cellWarn true */ });
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis): settings — funds, deny codes, hcode"`

---

### Task 9: หน้าเว็บ DMIS ชุดแรก — เมนู การ์ดกองทุน แดชบอร์ด เปรียบเทียบปีงบ คู่มือ

**Files:**
- Create: `web/js/views/dmis-funds.js`, `web/js/views/dmis-dashboard.js`, `web/js/views/dmis-compare.js`, `web/js/views/dmis-guide.js`, `tests/web/dmis-views1.test.js`
- Modify: `web/js/nav.js`, `web/js/app.js`, `web/js/views/home.js`, `web/js/ui/charts.js`, `web/css/app.css`, `tests/web/nav.test.js`, `tests/web/home.test.js`

**Interfaces:**
- Consumes: `api`, `html`/`esc`, `fmtBaht`/`fmtPct`/`fmtNum`/`fmtDateBE`/`monthLabelBE`, `getFy`, `currentFyBE`, `hasCap`, `barChart`
- Produces:
  - nav.js: MODULES ของ DMIS → `live: true, routes: { dashboard: '#/dmis', summary: '#/dmis/OVERVIEW/summary', individual: '#/dmis/OVERVIEW/items' }, extra: [{ label: 'เปรียบเทียบปีงบ', href: '#/dmis/compare', cap: 'view.summary' }, { label: 'ติดตามรายการไม่ชดเชย', href: '#/dmis/cases', cap: 'view.individual' }, { label: 'นำเข้าไฟล์ REP', href: '#/dmis/import', cap: 'dmis.import' }, { label: 'ตั้งค่า DMIS', href: '#/dmis/settings', cap: 'admin' }, { label: 'คู่มือ DMIS', href: '#/dmis/guide', cap: 'view.summary' }]`; `navFor` และ `searchIndex` แสดง extra ต่อท้าย routes ของโมดูล (locked เมื่อไม่มี cap) — โมดูลอื่นไม่มี `extra`
  - app.js ROUTES เพิ่ม: `dmis`, `dmis/compare`, `dmis/cases`, `dmis/import`, `dmis/settings`, `dmis/guide`, `dmis/:fund/dashboard`, `dmis/:fund/summary`, `dmis/:fund/items` (view ของ cases/import/settings/summary/items สร้างใน Task 10–13: task นี้ลงทะเบียน route ของหน้าที่ยังไม่มีไว้เป็น view ชั่วคราวที่แสดง "กำลังพัฒนา" ในไฟล์ `web/js/views/dmis-pending.js`)
  - home.js: `metricText` รองรับ `value2`/`unit2` → `'<value> <unit> · <value2> <unit2>'`
  - charts.js: `barChart(canvas, { labels, series, stacked = false })` และ `lineChart(canvas, { labels, series })` (null ใน data = ไม่วาดจุดนั้น)
  - dmis-funds.js: `buildFundCards(data, caps, { filter = 'all', q = '' }): { counts: {all, has, none}, cards: FundCardModel[] }`; `FundCardModel` มี `actions: [{label:'แดชบอร์ด →', href:'#/dmis/<code>/dashboard', locked:false}, {label:'Summary', href:'#/dmis/<code>/summary', locked: !view.reports}, {label:'รายบุคคล', href:'#/dmis/<code>/items', locked: !view.individual || (code==='DNAP' && !dmis.dnap.individual)}]` (OVERVIEW ใช้ code `OVERVIEW`); การ์ด `hasData === false` แสดง "ยังไม่มีข้อมูล" แทนตัวเลข; ป้าย % เป็น `—` เมื่อ pct null; `renderFundCards(model)`; `mount(root)` (หัวหน้า + ช่องค้นหา + ชิป ทั้งหมด/มีข้อมูล/ยังไม่มีข้อมูล + ตาราง skeleton ระหว่างโหลด)
  - dmis-dashboard.js: `dashboardTiles(kpi): [{label, value, unit}]` 6 ช่องตามลำดับ เรียกเก็บ, ชดเชย, ไม่ชดเชย, % ชดเชย, ค้างแก้ (`฿ / n รายการ`), ได้คืน; `codeResultRows(rows)` (ใส่ `⚠` เมื่อ warn); `mount(root, { params })` — fund ไม่ผ่าน `/^(OVERVIEW|[A-Z]{2,8})$/` → แสดง "ไม่พบกองทุนนี้"; กราฟแท่งซ้อน ชดเชย/ไม่ชดเชย ตามเดือน; ตาราง topDeny (แก้ได้/แก้ไม่ได้), byRight, byItem, codeResults
  - dmis-compare.js: `compareRows(data)`; ตัวเลือกปีฐาน (ค่าตั้งต้น fy − 1) เปลี่ยนแล้วโหลดใหม่; กราฟเส้น 2 ชุด
  - dmis-guide.js: เนื้อหาคงที่ภาษาไทย 3 ส่วน: วิธีดาวน์โหลด REP จากเว็บ Seamless For DMIS (เลือกไฟล์แบบเต็มที่มีชีต Individual), วิธีนำเข้า (ลากไฟล์ ตรวจ ตาราง นำเข้า ความหมายของ ใหม่/ซ้ำ/ผิดรูปแบบ/ค้าง), ความหมายของสถานะงานติดตาม 6 สถานะ (ตามตาราง spec 8.6) + ตารางรหัสไม่ชดเชยจาก `dmis.codes` (แถวที่ตรงกับ `query.code` ถูกไฮไลต์และเลื่อนมาให้เห็น)
- ข้อความทุกช่องผ่าน `html`/`esc` (ชื่อกองทุนและคำอธิบายมาจากชีตที่ ADMIN แก้ได้)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('nav: DMIS live routes + extras with locks', () => {
  const g = navFor(['view.summary']).find(x => x.group === 'Seamless DMIS');
  assert.deepEqual(g.items.map(i => [i.label, i.locked]), [
    ['Seamless For DMIS', false], ['Seamless For DMIS · สรุป', true], ['Seamless For DMIS · รายชื่อผู้ป่วย', true],
    ['เปรียบเทียบปีงบ', false], ['ติดตามรายการไม่ชดเชย', true], ['นำเข้าไฟล์ REP', true], ['ตั้งค่า DMIS', true], ['คู่มือ DMIS', false]]);
});
test('buildFundCards: filters, DNAP lock, no fake numbers', () => {
  // data จากผลของ dmis.funds fy 2570 (เขียนตรงในเทสต์) → counts {all 9, has 3, none 6}; filter 'none' → 6 ใบ ไม่มีตัวเลขใด
  // EXECUTIVE caps → การ์ด DNAP ปุ่มรายบุคคล locked; DMTB ไม่ locked
  // q 'วัณ' → การ์ด DMTB ใบเดียว
});
test('renderFundCards escapes admin-edited text', () => { /* name '<img src=x>' → '&lt;img' */ });
test('dashboardTiles / codeResultRows', () => {
  // kpi {claim 420, pay 320, deny 100, pct 76.190476, openCount 1, openAmount 100, recovered 300} → labels ['เรียกเก็บ','ชดเชย','ไม่ชดเชย','% ชดเชย','ค้างแก้','ได้คืน']; pct null → แสดง '—'
  // codeResultRows([{code:'TB305', warn:true, …}]) มี '⚠'; warn false ไม่มี
});
test('home metric with value2', () => { /* 'REP · รายการ' → '2 REP · 5 รายการ' */ });
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน และ `node --check` ทุกไฟล์ที่แก้
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis-web): nav, fund cards, dashboard, compare, guide"`

---

### Task 10: รายงาน Summary และรายงานรายบุคคล

**Files:**
- Create: `web/js/views/dmis-summary.js`, `web/js/views/dmis-items.js`, `tests/web/dmis-reports.test.js`
- Modify: `web/js/app.js` (ชี้ route ไปไฟล์จริง), `web/js/views/tlm-patients.js` (ถ้าแยก helper ร่วม)

**Interfaces:**
- Produces:
  - dmis-summary.js (route `dmis/:fund/summary`, ต้องมี `view.reports` ไม่งั้นแสดงกล่องให้เข้าสู่ระบบ): `SUMMARY_HEADERS` (เลข REP, กองทุน, งวด, วันที่ REP, เรียกเก็บ (รายการ), เรียกเก็บ (บาท), ชดเชย (รายการ), ชดเชย (บาท), ไม่ชดเชย (รายการ), ไม่ชดเชย (บาท), อุทธรณ์ 12 คอลัมน์ ตามชื่อหัว Summary, % ชดเชย, ชดเชยสุทธิ), `summaryExportRows(rows): any[][]` (วันที่เป็น พ.ศ., ตัวเลขเป็น number); ตัวกรองข้อความบนเลข REP/งวด และ `query.rep` (มาจาก Ctrl+K) ตั้งค่าเริ่มต้นของตัวกรอง; ส่งออก: เช็ก `XLSX` ก่อน → `audit.export {module:'dmis.reps', rowCount, masked:true}` → ไฟล์ `dmis-summary-<fund>-<fy>.xlsx`
  - dmis-items.js (route `dmis/:fund/items`, ต้องมี `view.individual`): ตัวกรอง REP, สถานะ, รหัส, สิทธิ, ช่วงวันรับบริการ, ช่องค้น PID/Trans ID; **q ไม่ลง hash**; `query.trans` (มาจาก Ctrl+K) ใส่เป็นค่าเริ่มต้นของช่องค้น; แบ่งหน้า 100 แถว (เลขหน้าเก็บใน hash ได้); ลำดับการโหลดกันผลเก่าทับผลใหม่แบบ loadSeq ของ TLM; ส่งออก: `collectDmisItems(apiFn, filter, { maxPages = 50 }): { rows, masked, total }` (snapshot ตัวกรองตอนกด) → เช็ก XLSX → audit `dmis.items` (masked ตามผลจริง) → ไฟล์; `itemExportRows(rows)`
  - ทั้งสองหน้าแสดง "ยังไม่มีข้อมูล" เมื่อไม่มีแถว และ skeleton ระหว่างโหลด

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('summaryExportRows: BE date, numbers, appeal columns', () => {
  // แถว rep_date '2026-10-31' → '31/10/2569'; normal_claim 420 เป็น number; ความยาวแถว === SUMMARY_HEADERS.length
});
test('collectDmisItems: snapshots filter, refuses > maxPages before fetching more, masked=false if any page unmasked', () => {
  // fake apiFn: total 250 pageSize 100 → เรียก 3 หน้า ด้วยตัวกรองเดิมแม้ตัวกรองต้นทางถูกแก้ระหว่างรอ
  // total 5100 maxPages 50 → reject หลังหน้าแรก (เรียก 1 ครั้ง); หน้า 2 meta.masked false → masked false
});
test('itemExportRows keeps masked values as given', () => { /* pid '900******0029' ออกมาตามเดิม, service_date เป็น พ.ศ. */ });
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis-web): summary and individual reports with audited export"`

---

### Task 11: หน้าติดตามรายการไม่ชดเชย

**Files:**
- Create: `web/js/views/dmis-cases.js`, `tests/web/dmis-cases.test.js`
- Modify: `web/js/app.js`, `web/css/app.css`

**Interfaces:**
- Consumes: `dmis.cases.list`, `dmis.cases.update`, `dmis.cases.bulkUpdate`, `dmis.cases.history`, `dmis.assignees`, `openModal`, `toast`
- Produces:
  - `STATE_LABEL = { TODO: 'รอแก้', IN_PROGRESS: 'กำลังแก้', RESUBMITTED: 'ส่งใหม่แล้ว', PAID: 'ได้ชดเชยแล้ว', WONT_FIX: 'ไม่แก้', NO_ACTION: 'ไม่ต้องแก้' }`
  - `remainingClass(days: number|null): '' | 'warn' | 'over'` (null → `''`, < 0 → `'over'`, ≤ 30 → `'warn'`)
  - `caseRowsHtml(rows, { selectable }): string` — คอลัมน์ตามภาพใน spec 8.6 (กองทุน, รหัส/เหตุผล, PID, วันบริการ, รายการ, ฿, สถานะ + ธง `ส่งใหม่ไม่ผ่าน (ครั้งที่ n)` เมื่อ failed_n > 0, ค้างมา (วัน), เหลือเวลา); ทุกค่าผ่าน esc
  - `mount(root)`: หัว "ติดตามรายการไม่ชดเชย · ปีงบ ____ ค้างแก้ n รายการ · ฿x"; ตัวกรอง กองทุน (จาก `dmis.codes`), รหัส, สถานะ (ค่าเริ่ม รอแก้), ผู้รับผิดชอบ, ☐ส่งใหม่ไม่ผ่าน, ปีงบ (ว่าง = ทุกปี), ช่องค้น PID/Trans ID (ไม่ลง hash); ผู้ที่มี `dmis.cases.edit`: ช่องเลือกรายแถว + "เลือกทั้งหมดที่กรอง (n)" + เมนูเปลี่ยนสถานะ (ไม่มี PAID/NO_ACTION; WONT_FIX ถามเหตุผลใน modal) + มอบหมาย → `dmis.cases.bulkUpdate` (เลือกทั้งหมดที่กรอง = ส่ง `filter`, เลือกเอง = ส่ง `ids`) แล้วโหลดใหม่และ toast จำนวนที่เปลี่ยน; กดแถว → modal ประวัติ (REP ทั้งหมดของงาน + CASE_LOG) พร้อมแก้สถานะ/ผู้รับผิดชอบ/หมายเหตุทีละงาน; ส่งออก Excel (เก็บทุกหน้า + audit `dmis.cases` ก่อนสร้างไฟล์)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('remainingClass', () => { assert.equal(remainingClass(null), ''); assert.equal(remainingClass(-1), 'over'); assert.equal(remainingClass(30), 'warn'); assert.equal(remainingClass(31), ''); });
test('caseRowsHtml escapes note/item and shows failed flag', () => {
  // item '<script>' → '&lt;script&gt;'; failed_n 2 → 'ส่งใหม่ไม่ผ่าน (ครั้งที่ 2)'; selectable false → ไม่มี checkbox
});
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis-web): case tracking page with bulk actions and history"`

---

### Task 12: หน้านำเข้าไฟล์ REP

**Files:**
- Create: `web/js/dmis/import-run.js`, `web/js/views/dmis-import.js`, `tests/web/dmis-import.test.js`
- Modify: `web/js/app.js`, `web/css/app.css`

**Interfaces:**
- Consumes: `workbookToModel`, `parseRep`, `api`, `ApiError` (มี `.code`), `openModal`, `toast`, `hasCap`
- Produces:
  - `chunkRows(rows, size = 500): any[][]`
  - `RETRYABLE = ['NETWORK', 'INTERNAL', 'CONFLICT', 'UPSTREAM_FAILED']`
  - `runImport(apiFn, parsed: ParseResult(ok), { fileName, onProgress = () => {}, retries = 3, sleep = (ms) => new Promise(r => setTimeout(r, ms)) }): Promise<CommitResult>` — begin → ทุกชุด (seq 0..) → commit; แต่ละคำขอลองใหม่สูงสุด `retries` ครั้งเมื่อ error code อยู่ใน RETRYABLE รอ 1, 2, 4 วินาที; code อื่นโยนทันที; `onProgress({ sent, total })` หลังแต่ละชุด
  - `checkRows(files: [{ name, size, result: ParseResult }], precheck: { [repNo]: status }): [{ name, fund, repNo, repDate, rows, claim, pay, deny, verdict: 'ใหม่'|'ซ้ำ'|'ผิดรูปแบบ'|'ค้างจากการนำเข้าที่ล้มเหลว', importable: boolean, message, warnings }]` — ไฟล์ > 25 MB → ผิดรูปแบบ "ไฟล์ใหญ่เกิน 25 MB"; parse ไม่ผ่าน → ผิดรูปแบบ + error; ไฟล์สองไฟล์ที่เป็น REP เดียวกัน → ไฟล์หลังเป็น "ซ้ำ"; `stale` → importable (จะล้างของค้างก่อน)
  - `mount(root)` (route `dmis/import`, cap `dmis.import`): พื้นที่ลากไฟล์ + ปุ่มเลือกไฟล์ (`.xlsx` หลายไฟล์) → อ่านด้วย `XLSX.read(arrayBuffer)` (ถ้าไม่มี XLSX แสดงข้อความ) → `parseRep(model, { hcode })` (hcode ใช้ค่าที่ `dmis.precheck` คืนมา: parse ครั้งแรกด้วย '11069' แล้ว parse ใหม่ถ้า precheck บอก hcode อื่น) → `dmis.precheck` → ตารางตรวจ (คำเตือนยอดไม่ตรงแสดงพร้อม checkbox ยืนยันนำเข้าต่อ) → ปุ่ม "นำเข้า n REP" → `runImport` ทีละ REP แสดงแถบความคืบหน้า → สรุปผล (งานติดตามใหม่/ได้ชดเชย) และคำเตือนความจุเมื่อ `capacityWarn` (แสดงเฉพาะ ADMIN); ล่างสุด: ประวัติการนำเข้า (`dmis.imports.list`) และ REP ค้าง; ADMIN มีปุ่มลบ REP ทุกแถวในประวัติ (modal ยืนยันโดยพิมพ์เลข REP) → `dmis.deleteRep`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('chunkRows', () => { assert.deepEqual(chunkRows([1,2,3,4,5], 2), [[1,2],[3,4],[5]]); assert.deepEqual(chunkRows([], 500), []); });
test('runImport: retries CONFLICT then succeeds; stops on INVALID_INPUT; progress', async () => {
  // fake api: importChunk seq 1 ล้ม CONFLICT 2 ครั้งแล้วผ่าน → sleep ถูกเรียก [1000, 2000]; คำขอ seq 1 ส่ง 3 ครั้งด้วย seq เดิม
  // importChunk โยน INVALID_INPUT → runImport reject ทันที ไม่เรียก commit
});
test('checkRows verdicts', () => {
  // [ok ใหม่, ok ซ้ำ(precheck duplicate), ok stale, parse error, ไฟล์ 26 MB, ไฟล์ซ้ำในชุดเดียวกัน] → verdict ตามลำดับ และ importable [true,false,true,false,false,false]
});
test('runImport against the real backend (fake svc) imports REP C', async () => {
  // ใช้ loadGas + makeFakeSvc + handle_ เป็น apiFn (ล็อกอิน claim) → commit.cases.total ตามที่คาดและ ITEMS_DMTB 3 แถว
});
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis-web): REP import page with chunked upload and history"`

---

### Task 13: หน้าตั้งค่า DMIS และค้นหา Ctrl+K ในข้อมูล DMIS

**Files:**
- Create: `web/js/views/dmis-settings.js`, `tests/web/dmis-settings-cmdk.test.js`
- Modify: `web/js/ui/cmdk.js`, `web/js/shell.js`, `web/js/app.js`, `tests/web/foundation.test.js` (ถ้ามีเทสต์ cmdk เดิม)

**Interfaces:**
- Produces:
  - dmis-settings.js (route `dmis/settings`, cap `admin`): ส่วนรหัสหน่วยบริการ (แก้ + บันทึก), ตารางกองทุน (แก้ทุกฟิลด์ในแถว + เพิ่มกองทุน), ตารางรหัสไม่ชดเชย (สลับ แก้ได้/แก้ไม่ได้ + แก้คำอธิบาย), กล่องความจุ "ใช้ไป x จาก 10,000,000 เซลล์" (เตือนเมื่อ cellWarn: "ใกล้เต็มแล้ว ควรเริ่มย้ายเข้าระยะ 2"); `fundFormToParams(form)`, `validateFundParams(p): string|null` (ข้อความไทยตามกติกา Task 8)
  - cmdk.js: `openPalette(items, onPick, { remote } = {})` — `remote(q): Promise<item[]>` ถูกเรียกเมื่อ q ยาว ≥ 4 หลังหยุดพิมพ์ 350 ms; ผลแสดงต่อท้ายผลเมนูใต้หัว "ข้อมูล DMIS"; ผลที่มาช้ากว่าคำค้นปัจจุบันถูกทิ้ง; remote error → แสดง "ค้นหาไม่สำเร็จ" ไม่ปิดหน้าต่าง
  - `dmisPaletteItems(codesData): item[]` (ใน shell.js หรือไฟล์ใหม่ `web/js/dmis/palette.js`): กองทุน → `{ label: 'กองทุน <code> · <name>', href: '#/dmis/<code>/dashboard' }`, รหัส → `{ label: 'รหัส <code> · <description>', href: '#/dmis/guide?code=<code>' }`; ทุกคนค้นได้ (โหลด `dmis.codes` ครั้งแรกที่เปิด palette แล้วเก็บไว้ในหน่วยความจำ)
  - `dmisRemoteResults(res): item[]`: REP → `{ label: 'REP <rep_no> · <fund> · <วันที่ พ.ศ.>', href: '#/dmis/<fund>/summary?rep=<rep_no>' }`, item → `{ label: '<pid ที่ปิดแล้ว> · <วันบริการ พ.ศ.> · <item>', href: '#/dmis/<fund>/items?trans=<trans_id>' }` (**ห้ามใส่ PID ใน href**); shell ส่ง `remote` เฉพาะเมื่อ `hasCap('view.individual')`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('validateFundParams', () => { /* icon 'x y' → ข้อความ; deadline_days '0' → ข้อความ; ค่าถูก → null */ });
test('dmisRemoteResults never puts pid in href', () => {
  // { results: [{kind:'item', rep_no:'DMTB69103100902', trans_id:'900000000009', fund:'DMTB', pid:'900******0029', service_date:'2026-08-05', item:'ค่ายา'}] }
  // → href '#/dmis/DMTB/items?trans=900000000009'; label มี '900******0029' และ '05/08/2569'; href ไม่มี '0029'
});
test('dmisPaletteItems', () => {
  // { funds:[{code:'DMTB', name:'วัณโรค'}], codes:[{code:'TB305', description:'ไม่พบผลตรวจ'}] }
  // → [{label:'กองทุน DMTB · วัณโรค', href:'#/dmis/DMTB/dashboard'}, {label:'รหัส TB305 · ไม่พบผลตรวจ', href:'#/dmis/guide?code=TB305'}]
});
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis-web): settings page and DMIS search in Ctrl+K"`

---

### Task 14: ข้อมูลทดลอง สคริปต์ตรวจกับไฟล์จริง และคู่มือ

**Files:**
- Create: `scripts/fetch-sheetjs.mjs`, `scripts/dmis-verify.mjs`, `scripts/dmis-verify-core.mjs`, `docs/setup/04-DMIS.md`, `tests/web/dmis-verify.test.js`
- Modify: `scripts/dev-data.mjs`, `scripts/dev-server.mjs`, `README.md`

**Interfaces:**
- Produces:
  - dev-data.mjs: `makeDmisReps({ seed = 2 })` → REP สังเคราะห์รูปแบบเดียวกับ `tests/fixtures/dmis/reps.js` อย่างน้อย 3 กองทุน (DMTB, DKTP, DNAP) × 6 REP ช่วง ต.ค. 2568 – ธ.ค. 2569, รวม ≥ 300 แถว มีงานที่ส่งใหม่ไม่ผ่าน ได้ชดเชยภายหลัง และรหัสแก้ไม่ได้; PID ขึ้นต้น `99` / `ANTIHIV-99999-`
  - dev-server.mjs: ตอนเริ่ม เรียก `setup` แบบของปลอม (ใส่ `dmisSeedRows_` ลงชีตปลอม) แล้วนำเข้า `makeDmisReps()` ผ่าน `handle_` ในบทบาท admin (ลำดับสลับเพื่อจำลองการนำเข้าไม่ตามลำดับ)
  - `scripts/fetch-sheetjs.mjs`: ดาวน์โหลด `https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs` ไปที่ `scripts/vendor/xlsx-0.20.3.mjs` (ไม่ดาวน์โหลดซ้ำถ้ามีแล้ว)
  - `scripts/dmis-verify-core.mjs`: `verifySummary(parsedList: ParseResult[], fileNames: string[]): string[]` — คืนบรรทัดข้อความ **ตัวเลขรวมเท่านั้น**: ต่อไฟล์ `ชื่อไฟล์ | กองทุน | เลข REP | แถว | เรียกเก็บ | ชดเชย | ไม่ชดเชย | % | ตรวจ T=K U=M` หรือ `ชื่อไฟล์ | ไม่รับ: <error>`; จากนั้นนำทุก REP ที่ผ่านเข้า backend จำลอง (`loadGas` + `makeFakeSvc` + `handle_`, ลำดับเรียงจากเลข REP ย้อนหลัง เพื่อทดสอบลำดับไม่มีผล) แล้วสรุปต่อกองทุน: งานที่เปิดทั้งหมด, ได้ชดเชยภายหลัง, ส่งใหม่แล้วยังไม่ผ่าน (OPEN และ resubmit_count > 0), ไม่กลับมาอีก (OPEN และ resubmit_count = 0), และ 10 รหัสแรกตามจำนวนงาน (งาน, ฿, ส่งใหม่, ได้ชดเชย, จำนวนครั้งที่ส่งซ้ำรวม); **ห้ามมี PID ชื่อ Trans ID หรือแถวข้อมูลในผลลัพธ์**
  - `scripts/dmis-verify.mjs <โฟลเดอร์>`: import SheetJS จาก vendor (ไม่มี → บอกให้รัน fetch-sheetjs ก่อน), อ่าน `.xlsx` ทุกไฟล์ในโฟลเดอร์ → `workbookToModel` → `parseRep` → `verifySummary` → พิมพ์
  - `docs/setup/04-DMIS.md` (สำหรับผู้ใช้ ภาษาไทย): อัปเดตโค้ดหลังบ้าน (clasp push + deploy เวอร์ชันใหม่ตามคู่มือ 01) → รัน `setup` อีกครั้ง → ตรวจว่ามีไฟล์ IRC-DMIS → ตั้งรหัสหน่วยบริการถ้าไม่ใช่ 11069 → นำเข้าไฟล์แรก → **ตรวจรับ** ด้วยตัวเลข 3 ชุดใน Global Constraints (ต้องตรงทุกตัว) → การตั้งผู้รับผิดชอบกองทุน → ความหมายของคำเตือนความจุ; ภาคผนวก: รัน `node scripts/fetch-sheetjs.mjs` แล้ว `node scripts/dmis-verify.mjs data-private` บนเครื่องตัวเอง (ผลมีแต่ตัวเลขรวม, **ห้าม commit หรือส่งไฟล์ REP ให้ใคร**)
  - README: เพิ่มบรรทัดลิงก์ไปคู่มือ 04

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** `tests/web/dmis-verify.test.js`

```js
test('verifySummary on synthetic REPs prints aggregates only', () => {
  // parsedList = parseRep(makeRepModel(REPS[k])) สำหรับ A..F + makeSheet1Model()
  // บรรทัดของ C มี 'DMTB69103100902' และ '420' '320' '100' '76.2'
  // บรรทัดของ Sheet1 มี 'ไม่รับ'
  // สรุป DMTB: เปิดทั้งหมด 4, ได้ชดเชยภายหลัง 2 ... (ตาม recompute ของ A,B,C,E,F)
  // ไม่มีสตริงใดของ PEOPLE (pid/name) และไม่มี trans_id ใดในผลลัพธ์ทั้งหมด
});
test('dev data imports cleanly', () => { /* makeDmisReps() ผ่าน parse-free import ใน fake svc ทั้งหมด, ไม่มี pid ที่ไม่ขึ้นต้น 99/ANTIHIV-99999 */ });
```

- [ ] **Step 2–4:** รันให้ล้ม → เขียน → `npm test` ผ่าน; เปิด `npm run dev` แล้วเรียก `curl -s -X POST localhost:5173/hub -d '{"action":"dmis.funds","fy":2570}'` ต้องได้ `ok:true` และการ์ด DMTB มีข้อมูล
- [ ] **Step 5: Commit** — `git commit -m "feat(dmis): dev data, local verification script and DMIS guide"`

---

## หลังจบทุก task (ผู้ควบคุมทำเอง ไม่ใช่ subagent)

1. รัน `node scripts/fetch-sheetjs.mjs` และ `node scripts/dmis-verify.mjs data-private` บนเครื่องผู้ใช้ เทียบกับ spec 8.5 (ต้องตรงทุกตัว) และ 8.6 (ตัวเลขอ้างอิง ถ้าต่างให้หาสาเหตุ ห้ามสรุปทันทีว่าฝั่งใดผิด)
   Expected: บรรทัดของ DKTP69113000050 = `36720 | 36640 | 80 | 99.8`, DMTB69103100115 = `50240 | 38220 | 12020 | 76.1`, DNAP69113000128 = `75026 | 30072 | 44954 | 40.1`; ไฟล์ DMTB69091400115 = `ไม่รับ: ไฟล์นี้ไม่มีชีต Individual กรุณาดาวน์โหลดแบบเต็ม`
2. ผลลัพธ์ของสคริปต์ห้ามถูกคัดลอกลง repo หรือรายงานที่เผยแพร่ ถ้าตัวเลขไม่ตรงให้แก้ตัวอ่านแล้วเพิ่มกรณีนั้นเป็น fixture สังเคราะห์
