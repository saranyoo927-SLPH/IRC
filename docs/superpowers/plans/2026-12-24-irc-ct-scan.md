# ระบบติดตาม CT Scan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เมนูหลักใหม่ "ระบบติดตาม CT Scan" มี 4 หน้า ได้แก่ แดชบอร์ด รายการ CT นำเข้าข้อมูล CT และตั้งค่า CT ระบบรับรายงาน CT จาก HOSxP (และไฟล์ Excel เดิมของเจ้าหน้าที่) คิดต้นทุนกับยอดเรียกเก็บ แล้วดึงเงินชดเชยจากทะเบียนลูกหนี้ โดยนับเงินครั้งเดียวต่อแอดมิทหรือครั้งบริการ

**Architecture:**
- **หลังบ้าน:** สเปรดชีตใหม่ `IRC-CT` และไฟล์ `gas/src/Ct*.js` ห้าไฟล์ ได้แก่ ที่เก็บ คำนวณแบบ pure นำเข้า ดึงชดเชย และอ่าน/ตั้งค่า
- **การคิดยอด:** ทุกยอดคิดตอนอ่านจาก `ORDERS` + `LEGACY` + `EPISODES` + `RIGHTS` + `COSTS` ด้วยฟังก์ชัน pure ตัวเดียว (`ctBuildEpisodes_`) แดชบอร์ด รายการ และการ์ดหน้าแรกจึงได้ตัวเลขชุดเดียวกัน
- **การดึงชดเชย:** อ่านทะเบียนลูกหนี้นอก lock แล้วเขียน `EPISODES` ใหม่ทั้งชีต
- **หน้าเว็บ:** อ่านไฟล์ในเบราว์เซอร์ ทิ้ง PII แล้วส่งแถวที่กรองแล้วไปหลังบ้านในการเรียกครั้งเดียว (preview แล้ว commit)

**Tech Stack:**
- หลังบ้าน: Google Apps Script (V8) บน Google Sheets
- หน้าเว็บ: ES modules ไม่มี build step, SheetJS 0.20.3, Chart.js (CDN)
- ทดสอบ: `node --test` (`npm test`, Node ≥ 22, ไม่มี dependency)
- ตัวช่วยทดสอบ:
  - `tests/helpers/gas.js` (`loadGas`)
  - `tests/helpers/fakes.js` (`makeFakeSvc`)
  - `tests/helpers/dmis.js` (`loginAs`, `call`)
  - `tests/helpers/ar.js` (`seedAr`, `assertNoPii`)
  - `tests/helpers/fake-dom.js` (`installDom`, `fire`, `flush`, `xlsxFile`)

**Spec:** `docs/superpowers/specs/2026-12-24-irc-ct-scan-design.md` (อ่านคู่กับแผนนี้ทุก task เลขข้อในแผนอ้างเลขข้อในสเปก)

## Global Constraints

- **ที่ทำงาน:** worktree `C:/Projects/irc-ct-scan` (branch `irc-ct-scan`) เท่านั้น
  - ห้ามแก้หรือ checkout ในโฟลเดอร์หลัก `C:/Projects/Intelligence Revenue Center`
  - ห้ามแตะ worktree อื่น (`irc-iris-dashboard-deferred`, `irc-pp-hosxp`)
  - ห้าม push, เปิด PR หรือ merge
- **ข้อมูลผู้ป่วย:**
  - `C:/Projects/Intelligence Revenue Center/data-private/` มีข้อมูลผู้ป่วยจริง ห้าม subagent เปิด list glob หรือ grep โฟลเดอร์นี้
  - ห้าม commit คัดลอก เผยแพร่ หรือพิมพ์แถวจากโฟลเดอร์นี้
  - โฟลเดอร์ระบบเดิม (Super-ERP, SMART-INSTRUMENTS, AR, CHART, TLM, pp-claim-intelligence-main) ห้ามแตะ
  - Task 10 ขั้นตรวจกับไฟล์จริงเป็นงานของ controller เท่านั้น
- **fixture:**
  - ข้อมูลสังเคราะห์ทั้งหมด HN ขึ้นต้น `99` (2–6 หลัก) AN ขึ้นต้น `99` (9 หลัก)
  - VN 12 หลักเป็นวันที่ พ.ศ. ปี 69 (เช่น `690105103000`)
  - ห้ามมีตัวเลข 13 หลัก
- **ข้อความผิดพลาด AUDIT และ log:**
  - บอกได้แค่ "แถวที่ n" ชื่อไฟล์ ชื่อชีต ชื่อคอลัมน์ จำนวน ช่วงวันที่ ยอดเงิน ชื่อสิทธิ และชื่อชนิด CT
  - ห้ามมี HN, AN, VN, เลขบัตร หรือชื่อผู้ป่วย
- **คีย์ที่หลังบ้านรับ:** ทุกแถวนำเข้าต้องมีคีย์ใน `CT_ROW_KEYS` เท่านั้น ถ้ามีคีย์อื่น (`pid`, `name`, `cid`, `age` …) ให้ปฏิเสธทั้งคำขอ (สเปก 6.11)
- **ความลับ:** หน้าเว็บเป็นโค้ดสาธารณะ ห้ามฝังความลับ ราคาสัญญา หรือรายชื่อสิทธิในโค้ด
  - ต้นทุน CT และตารางสิทธิไม่มีค่าตั้งต้นในโค้ด (สเปก 6.4)
  - ค่าคงที่ที่มีในโค้ดได้มีแค่สิทธิหลัก 6 ค่าและการเรียกเก็บ 3 ค่า
- **สไตล์หลังบ้าน:**
  - `gas/src/*.js` เป็น global scope ไม่มี module ฟังก์ชันภายในลงท้าย `_`
  - ใช้ `const`/`let` และ callback แบบ `function (x) { … }` ตามไฟล์ AR
- **สไตล์หน้าเว็บ:**
  - ข้อความบนหน้าจอเป็นภาษาไทย
  - HTML ผ่าน `html` tag จาก `web/js/html.js`
  - ไอคอนใช้ได้เฉพาะชื่อที่ `hasIcon()` ใน `web/js/icons.js` รับ เช่น `activity`, `upload`, `settings`, `table`, `layout-dashboard`, `refresh-cw`, `file-search`, `bar-chart-3`, `search` (`scan`, `list`, `download` ไม่มี)
- **ค่าคงที่ (คัดลอกตามนี้):**
  - สิทธิหลัก `CT_MAIN_RIGHTS = ['UC ในCUP', 'UC นอกCUP', 'จ่ายตรง', 'ประกันสังคม', 'พรบ.', 'ชำระเงินเอง']`
  - การเรียกเก็บ `CT_BILLINGS = ['เหมาจ่ายรายหัวใน CUP', 'UC ในเครือข่ายจ.ร้อยเอ็ด', 'เรียกเก็บได้']`
  - ชื่อสิทธิ ชื่อชนิด CT สิทธิหลัก และการเรียกเก็บ เทียบกันหลังรวมช่องว่าง (`ctNorm_` = แบบ `arNormRight_`)
- **สถานะเงินชดเชย:** รหัสและลำดับตามสเปก 6.6 คือ `CT_STATUSES = ['AR_PAID', 'LEGACY', 'CAPITATION', 'SELF_PAY', 'WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND']`
  - "ยังรอเงิน" = `CT_WAITING = ['WAIT_REP', 'AMBIGUOUS', 'NOT_FOUND']`
  - ข้อความไทย: ได้ชดเชยแล้ว · ได้ชดเชย (ยอดไฟล์เดิม) · เหมาจ่ายรายหัว · ชำระเงินเอง · รอ REP · จับคู่ไม่ชัดเจน · ไม่พบในทะเบียนลูกหนี้
- **การทดสอบ:**
  - `npm test` ต้องผ่านทั้งชุดทุก task (ก่อนเริ่ม: 2214 เทสต์ผ่าน)
  - ถ้าเทสต์เดิมที่ตรึงรายการไว้ (action ใน router, กลุ่มเมนู, ROLE_CAPS) ต้องเปลี่ยน ให้แก้รายการนั้นใน task ที่เพิ่มของ
- **commit:** ทีละ path (`git add -- <paths>`) ทุก commit ลงท้ายด้วยบรรทัดว่างแล้ว `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

1. **deploy หลังบ้านแล้วแต่ยังไม่ได้รัน `setup()` ใหม่ (ไม่มี `CT_SPREADSHEET_ID`):**
   - ทุก action `ct.*` ตอบ INTERNAL "ยังไม่ได้ติดตั้งส่วน CT Scan กรุณารัน setup อีกครั้ง"
   - การ์ด CT บนหน้าแรกเป็น `nodata` (ไม่ใช่ `error`) หน้าแรกจึงยังแคชได้และการ์ดอื่นปกติ
   - เทสต์อยู่ใน Task 1 และ Task 5
2. **กดนำเข้าระหว่างที่การดึงชดเชยอีกรอบกำลังทำ (ตัวตั้งเวลาหรือปุ่ม):**
   - การนำเข้ายังสำเร็จ และผลบอก `sync: { ok: false, message }`
   - หน้าเว็บแสดง "นำเข้าแล้ว แต่ดึงเงินชดเชยไม่สำเร็จ…"
   - flag กันซ้อนถูกล้างเสมอแม้การดึงล้ม (`try/finally`)
   - เทสต์อยู่ใน Task 3 และ Task 4
3. **ทะเบียนลูกหนี้บางทะเบียนยังไม่ติดตั้ง (มีแค่ IPD หรือไม่มีเลย):**
   - การดึงชดเชยจบได้ ไม่โยน INTERNAL
   - รายที่ทะเบียนของตนไม่มีได้ `match = 'none'`
   - เทสต์อยู่ใน Task 4
4. **ชื่อสิทธิหรือชนิด CT ต่างกันแค่ช่องว่าง** (เว้นสองช่อง หรือมีช่องว่างท้าย) ระหว่างไฟล์ ตาราง `RIGHTS`/`COSTS` และ MAPPING ของลูกหนี้:
   - ชื่อเหล่านี้ต้องจับคู่กันได้
   - หน้าตั้งค่าบันทึกชื่อที่ซ้ำกันหลังรวมช่องว่างไม่ได้
   - เทสต์อยู่ใน Task 2 และ Task 5
5. **ไฟล์ที่ไม่มีแถวใช้ได้เลย หรือแถวของประเภทหนึ่งอ่านไม่ได้ทั้งหมด:**
   - ประเภทที่ไม่มีแถวใช้ได้ต้องไม่ถูกแตะ (ไม่มีช่วงวันที่ให้ลบ)
   - ไฟล์ที่ไม่มีแถวใช้ได้เลยขึ้น "ไม่พบแถวข้อมูลที่นำเข้าได้" และไม่มีการเขียนใด ๆ
   - เทสต์อยู่ใน Task 3 และ Task 6

---

## File Structure

| ไฟล์ | หน้าที่ |
|---|---|
| `gas/src/Config.js` (แก้) | `SCHEMA.ct`, ค่าคงที่ `CT_*`, `CONFIG.CT_NIGHTLY_HOURS`/`CT_PAGE_SIZE`/`CT_MAX_ROWS` |
| `gas/src/Services.js` (แก้) | db `'ct'` → `CT_SPREADSHEET_ID` |
| `gas/src/Roles.js`, `web/js/help/access.js` (แก้) | ความสามารถ `ct.import` |
| `gas/src/Setup.js` (แก้) | สร้าง `IRC-CT`, `ensureDailyTriggers_` ตัวกลาง, ตัวตั้งเวลา CT |
| `gas/src/PpStore.js` (แก้) | `ppEnsureNightlyTriggers_` เรียก `ensureDailyTriggers_` |
| `gas/src/CtStore.js` (ใหม่) | `ctStore_`, เลขเวอร์ชัน, `ctNorm_`, `ctNormHn_`, ตัวช่วยอ่านทั้งชุด |
| `gas/src/CtCalc.js` (ใหม่) | pure: ตารางสิทธิ ต้นทุน รวมรายแอดมิท สถานะ สูตร สรุป |
| `gas/src/CtImport.js` (ใหม่) | `ct.import.preview`, `ct.import.commit` |
| `gas/src/CtSync.js` (ใหม่) | `ctSync_`, `ct.sync`, `ctNightlySync` |
| `gas/src/CtRead.js` (ใหม่) | `ct.summary`, `ct.items`, `ct.settings.get`, `ct.settings.save`, `ctHomeCard_` |
| `gas/src/Home.js`, `gas/src/Router.js` (แก้) | การ์ดหน้าแรก, คีย์แคช, ตาราง action |
| `tests/helpers/fakes.js` (แก้), `tests/helpers/ct.js` (ใหม่) | db `ct` ในของปลอม, ตัวช่วยสร้างข้อมูล CT |
| `web/js/ct/labels.js` (ใหม่) | ค่าคงที่ฝั่งเว็บ (สำเนาของหลังบ้าน เทสต์คุมให้ตรง) |
| `web/js/ct/parse.js` (ใหม่) | อ่านชีต → แถวที่ส่งได้ (ไม่มี PII) |
| `web/js/views/ct-dashboard.js`, `ct-items.js`, `ct-import.js`, `ct-settings.js` (ใหม่) | 4 หน้า |
| `web/js/nav.js`, `web/js/app.js`, `web/js/views/home.js` (แก้) | เมนู, route, หมวดการ์ด |
| `web/js/help/menu.js` (แก้), `web/js/help/topics/ct.js` (ใหม่), `web/kb/manual.json` (สร้างใหม่ด้วยสคริปต์) | คู่มือ |
| `docs/setup/14-CT.md` (ใหม่), `README.md` (แก้) | ขั้นติดตั้ง |
| `scripts/dev-data.mjs`, `scripts/dev-server.mjs` (แก้) | ข้อมูล CT สังเคราะห์ใน dev server |
| `scripts/ct-verify.mjs` (ใหม่) | ตรวจไฟล์จริงบนเครื่อง พิมพ์เฉพาะยอดรวม |

---

### Task 1: ที่เก็บ CT สิทธิ์ และการติดตั้ง

**Files:**
- Modify: `gas/src/Config.js`, `gas/src/Services.js`, `gas/src/Roles.js`, `web/js/help/access.js`, `gas/src/Setup.js`, `gas/src/PpStore.js`, `tests/helpers/fakes.js`
- Create: `gas/src/CtStore.js`, `tests/helpers/ct.js`, `tests/gas/ct-store.test.js`
- Test: `tests/gas/roles.test.js`, `tests/gas/setup.test.js`, `tests/gas/ct-store.test.js`

**Interfaces:**
- Produces (Config.js):
  - `SCHEMA.ct`:
    ```js
    ct: {
      ORDERS: ['type', 'ep_key', 'hn', 'ct_date', 'ct_time', 'ct_order', 'qty', 'price', 'billed', 'right_name', 'import_id'],
      LEGACY: ['ep_key', 'comp', 'total', 'import_id'],
      EPISODES: ['ep_key', 'type', 'ar_reg', 'ar_found', 'has_rep', 'comp', 'total', 'match', 'synced_at'],
      RIGHTS: ['right_name', 'main_right', 'billing', 'updated_at', 'updated_by'],
      COSTS: ['ct_order', 'cost', 'from_date', 'updated_at', 'updated_by'],
      IMPORTS: ['import_id', 'username', 'started_at', 'finished_at', 'file_names', 'kind', 'row_count', 'range', 'result'],
      SYNC: ['key', 'value'],
    }
    ```
  - ค่าคงที่ `CT_MAIN_RIGHTS`, `CT_BILLINGS`, `CT_STATUSES`, `CT_WAITING` (ตาม Global Constraints)
  - `CT_ROW_KEYS = ['n', 'type', 'ep', 'hn', 'date', 'time', 'order', 'qty', 'price', 'billed', 'right', 'main_right', 'billing', 'cost', 'comp', 'total']`
  - `CONFIG.CT_NIGHTLY_HOURS: [4]`, `CONFIG.CT_PAGE_SIZE: 100`, `CONFIG.CT_MAX_ROWS: 20000`
- Produces (CtStore.js):
  - `ctStore_(svc)`: ถ้า `svc.props.get('CT_SPREADSHEET_ID')` ว่าง โยน `apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน CT Scan กรุณารัน setup อีกครั้ง')` ไม่อย่างนั้นคืน `svc.store('ct')`
  - `ctInstalled_(svc) -> boolean`
  - `ctVersion_(svc) -> string` (prop `CT_VER`, ค่าตั้งต้น `'0'`)
  - `ctBumpVersion_(svc) -> string`
  - `ctNorm_(s) -> string`: รวมช่องว่างภายในเป็นช่องเดียวแล้วตัดหัวท้าย (null/undefined → `''`)
  - `ctNormHn_(s) -> string`: `ctNorm_` แล้วตัดศูนย์นำหน้า (`'000123'` → `'123'`, `'0'` → `'0'`)
  - `ctReadAll_(svc) -> { orders, legacy, episodes, rights, costs, sync }`: อ่านทุกชีตข้อมูลของ `IRC-CT` ครั้งเดียว
  - `ctEnsureNightlyTriggers_(log)`
- Produces (Setup.js): `ensureDailyTriggers_(handler, hours, propKey, label, log)` ซึ่งเป็นตรรกะเดิมของ `ppEnsureNightlyTriggers_` ที่รับพารามิเตอร์
- Produces (tests/helpers/ct.js):
  - `ctFake(opts = {}) -> fake`: `makeFakeSvc` ที่มี props `PIN_PEPPER: 'pep'`, `CT_SPREADSHEET_ID: 'ct-test'` บวก `opts.props`
  - `seedCt(f, { orders = [], legacy = [], episodes = [], rights = [], costs = [], sync = [] })`: เติมแถวลง `f.sheets.ct` โดยเติมคอลัมน์ที่ขาดเป็น `''`
  - `ctOrder(o) -> object`: ค่าตั้งต้น `{ type: 'IP', ep_key: '990000001', hn: '99001', ct_date: '2026-10-05', ct_time: '10:00', ct_order: 'CT Brain', qty: '1', price: '3100', billed: '3100', right_name: 'สิทธิ ก', import_id: 'seed' }` ทับด้วย `o`

- [ ] **Step 1: เขียน test ที่ล้ม**

`tests/gas/ct-store.test.js`:

```js
test('ctStore_ without CT_SPREADSHEET_ID throws the setup message', () => {
  const { svc } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  assert.throws(() => G.ctStore_(svc), (e) => e.apiCode === 'INTERNAL' && /รัน setup อีกครั้ง/.test(e.apiMessage));
  assert.equal(G.ctInstalled_(svc), false);
});
test('ctStore_ with the property returns the ct store; version bumps', () => {
  const f = ctFake();
  assert.deepEqual(G.ctStore_(f.svc).read('ORDERS'), []);
  assert.equal(G.ctVersion_(f.svc), '0');
  assert.equal(G.ctBumpVersion_(f.svc), '1');
  assert.equal(G.ctVersion_(f.svc), '1');
});
test('ctNorm_ / ctNormHn_', () => {
  assert.equal(G.ctNorm_('  UC   ในCUP '), 'UC ในCUP');
  assert.equal(G.ctNorm_(null), '');
  assert.equal(G.ctNormHn_(' 000991 '), '991');
  assert.equal(G.ctNormHn_('0'), '0');
});
```

`tests/gas/roles.test.js`: เพิ่มแถว `'ct.import': [0, 0, 0, 0, 1, 1]` ใน `MATRIX`

`tests/gas/setup.test.js`: เพิ่มเทสต์แบบเทสต์ IRC-PP

```js
test('setup: IRC-CT provisioned with SCHEMA.ct sheets, empty RIGHTS/COSTS, one ctNightlySync trigger at 4, idempotent', async () => {
  // same harness as the IRC-PP test
  // id = store.CT_SPREADSHEET_ID; book.title === 'IRC-CT'
  // sheet names deep-equal Object.keys(SCHEMA.ct)
  // RIGHTS and COSTS have 0 rows (no seed in code)
  // sa.triggers for 'ctNightlySync' map to [['time', 1, 4]] after two setup() runs
  // the ppNightlySync triggers are still [2, 3]
});
```

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/gas/ct-store.test.js tests/gas/roles.test.js tests/gas/setup.test.js`
Expected: FAIL (`ctStore_` is not defined, `can_ CLAIM_STAFF ct.import` ได้ false, ไม่มี `CT_SPREADSHEET_ID`)

- [ ] **Step 3: ทำให้ผ่าน**

- Config.js: เพิ่ม `SCHEMA.ct`, ค่าคงที่ `CT_*` และค่า `CONFIG` ตาม Interfaces
- Services.js: เพิ่มกิ่ง `db === 'ct'` แบบกิ่ง `pp`
  - prop `CT_SPREADSHEET_ID`, ห่อด้วย `lockedStore_`
  - ไม่มี prop → `apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วน CT Scan กรุณารัน setup อีกครั้ง')`
- fakes.js: เพิ่ม `ct: Object.fromEntries(Object.keys(SCHEMA.ct).map((n) => [n, []]))` ใน `sheets`
- Roles.js และ `web/js/help/access.js`: ต่อ `'ct.import'` ท้ายรายการของ CLAIM_STAFF และ ADMIN (ADMIN วางก่อน `'admin'`) ให้สองไฟล์ตรงกัน (`tests/web/help-view.test.js` เทียบอยู่แล้ว)
- Setup.js:
  - ย้ายตัวของ `ppEnsureNightlyTriggers_` มาเป็น `ensureDailyTriggers_` ข้อความ log เป็น `'ติดตั้งตัวตั้งเวลา' + label + ' ตอน ' + h + ':00'`
  - `ppEnsureNightlyTriggers_(log)` เหลือบรรทัดเดียว: `ensureDailyTriggers_('ppNightlySync', CONFIG.PP_NIGHTLY_HOURS, 'PP_NIGHTLY_HOURS_INSTALLED', 'ซิงก์ PP', log)`
  - `ctEnsureNightlyTriggers_(log)`: `ensureDailyTriggers_('ctNightlySync', CONFIG.CT_NIGHTLY_HOURS, 'CT_NIGHTLY_HOURS_INSTALLED', 'ดึงเงินชดเชย CT', log)`
  - ใน `setup()` ต่อจาก PP: `provisionSpreadsheet_(props, 'CT_SPREADSHEET_ID', 'IRC-CT', SCHEMA.ct, log)` แล้ว `ctEnsureNightlyTriggers_(log)`
- `tests/helpers/ct.js`: ตาม Interfaces

- [ ] **Step 4: รันให้ผ่าน**

Run: `npm test`
Expected: PASS ทั้งชุด (เทสต์ PP trigger เดิมยังผ่าน)

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/Config.js gas/src/Services.js gas/src/Roles.js web/js/help/access.js gas/src/Setup.js gas/src/PpStore.js gas/src/CtStore.js tests/helpers/fakes.js tests/helpers/ct.js tests/gas/ct-store.test.js tests/gas/roles.test.js tests/gas/setup.test.js
git commit -m "feat(ct): IRC-CT store, ct.import capability, setup and nightly trigger"
```

---

### Task 2: การคำนวณรายแอดมิท (pure)

**Files:**
- Create: `gas/src/CtCalc.js`, `tests/gas/ct-calc.test.js`

**Interfaces:**
- Consumes: `ctNorm_`, `ctNormHn_`, `CT_*`, `fyOfYmd_`
- Produces:
  - `ctRightsIndex_(rights) -> { [normName]: { main_right, billing } }`
  - `ctCostsIndex_(costs) -> { [normOrder]: [{ cost: number, from_date: string }] }`: เรียง `from_date` จากน้อยไปมาก โดย `''` อยู่ก่อนสุด
  - `ctCostOf_(costsIdx, order, ymd) -> number | null`: แถวที่ `from_date` มากที่สุดซึ่งไม่เกิน `ymd` (`''` ใช้ได้ทุกวัน) ไม่มี → `null`
  - `ctBuildEpisodes_(data) -> Episode[]`
    - `data` = ผลของ `ctReadAll_`
    - ต่อหนึ่ง `ep_key` ของ `ORDERS`:
      ```
      { ep, type, hn, first_date, month: 'YYYY-MM', fy: number, right_name, right_mixed: boolean,
        main_right, billing,                 // 'ไม่ระบุ' when the right is not in RIGHTS
        ct_n, ct_billed, ct_cost,            // ct_n = Σ qty; ct_cost = Σ known item costs
        cost_missing: boolean, zero_price: boolean,
        status, comp, total, diff, comp_minus_cost, total_minus_cost, net,   // amounts number | null
        ar_reg, match,                       // from EPISODES, '' / 'none' when not synced
        items: [{ order, date, time, qty, price, billed, cost }] }           // cost number | null
      ```
  - `ctSummarize_(episodes) -> { kpi, months, by_main, by_order, statuses }` (รูปตาม Step 3)

- [ ] **Step 1: เขียน test ที่ล้ม**

`tests/gas/ct-calc.test.js` ใช้ `loadGas()` และสร้าง `data` ด้วยมือ (ไม่ต้องใช้ svc) ทุกเทสต์ใช้ fixture สังเคราะห์

```js
test('cost: from_date picks the latest row not after the CT date; blank from_date applies always; none -> null', () => {
  const idx = G.ctCostsIndex_([{ ct_order: 'CT  Brain', cost: '1980', from_date: '' }, { ct_order: 'CT Brain', cost: '2100', from_date: '2026-11-01' }]);
  assert.equal(G.ctCostOf_(idx, 'CT Brain', '2026-10-31'), 1980);
  assert.equal(G.ctCostOf_(idx, 'CT Brain ', '2026-11-01'), 2100);
  assert.equal(G.ctCostOf_(idx, 'CT Knee', '2026-11-01'), null);
});
test('episode: 3 CTs of one AN count comp/total/net once; qty 0 -> cost 0; first item sets right and month', () => {
  // orders: same ep '990000001', dates 2026-09-30 10:00 (right 'สิทธิ ก'), 2026-10-02 (qty '0'), 2026-10-03
  // legacy: { ep_key: '990000001', comp: '9000', total: '20000' }
  // costs: CT Brain 1980
  // expect: ct_n === 2, ct_cost === 3960, month === '2026-09', fy === 2569, status === 'LEGACY'
  // expect: comp === 9000, total === 20000, net === -11000
  // ctSummarize_([ep]).kpi.comp === 9000 (not 27000)
});
test('status order covers all 7 cases', () => {
  // AR_PAID: EPISODES ar_found 'Y', has_rep 'Y', comp '5000' AND a LEGACY row -> 'AR_PAID', comp 5000 (AR beats LEGACY)
  // LEGACY: EPISODES ar_found 'Y', has_rep '' AND a LEGACY row -> 'LEGACY' (LEGACY beats WAIT_REP)
  // CAPITATION: type OP, billing 'เหมาจ่ายรายหัวใน CUP', EPISODES ar_found 'Y', has_rep '' -> 'CAPITATION', comp null
  // SELF_PAY: OP, main_right 'ชำระเงินเอง', no EPISODES row -> 'SELF_PAY'
  // WAIT_REP: ar_found 'Y', has_rep '' -> 'WAIT_REP'
  // AMBIGUOUS: match 'ambiguous' -> 'AMBIGUOUS'
  // NOT_FOUND: nothing -> 'NOT_FOUND'
  // ctSummarize_(all seven).kpi.waiting_n === 3; kpi.no_comp_n === 2
});
test('formulas: diff = comp - billed, comp - cost, total - cost, net = comp - total; null comp -> all null and left out of sums', () => {
  // ep A: comp 9000, total 20000, billed 6200, cost 3960
  //   -> diff 2800, comp_minus_cost 5040, total_minus_cost 16040, net -11000
  // ep B: NOT_FOUND -> diff/comp_minus_cost/total_minus_cost/net all null
  // by_main for the shared main right: comp_n === 1, comp === 9000, comp_minus_cost === 5040
});
test('legacy row without total: comp figures computed, total-based figures null', () => { /* total_minus_cost null, net null */ });
test('rights match after whitespace normalisation; unknown right -> ไม่ระบุ', () => {
  // RIGHTS 'UC  ในCUP ' matches order right 'UC ในCUP'
  // a right missing from RIGHTS gives main_right 'ไม่ระบุ', billing 'ไม่ระบุ'
});
test('right_mixed when items of one episode carry different rights; first by date+time wins', () => {});
test('flags: zero_price when any item price 0; cost_missing when any item has no cost', () => {});
test('summary: months sorted, by_order uses Σ qty and the latest unit cost, statuses has all 7 keys', () => {});
```

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/gas/ct-calc.test.js`
Expected: FAIL (`ctCostsIndex_` is not defined)

- [ ] **Step 3: เขียน `gas/src/CtCalc.js`**

- **ลำดับรายการในราย:** เรียงตาม `ct_date`, ต่อด้วย `ct_time` (ค่าว่างมาก่อน) และลำดับแถวใน `ORDERS` รายการแรกให้ `right_name`, `first_date`, `month` และ `fy` (`fyOfYmd_`)
- **ตัวเลข:** อ่านแบบ `Number(x) || 0` ยกเว้น comp/total ที่ค่าว่างหมายถึง `null`
  - ต้นทุนของรายการ = `ctCostOf_ × qty` (qty 0 → 0)
  - ถ้า `ctCostOf_` เป็น `null` ต้นทุนของรายการเป็น `null` ไม่รวมใน `ct_cost` และ `cost_missing = true`
- **สถานะ:** ตามตารางสเปก 6.6
  - found = แถว `EPISODES` ที่ `ar_found === 'Y'`
  - rep = `has_rep === 'Y'`
  - `AR_PAID` ใช้ `comp`/`total` ของ `EPISODES` ส่วน `LEGACY` ใช้ของ `LEGACY` สถานะอื่น comp และ total เป็น `null`
- **สูตร:** ตามสเปก 6.6 ปัดสองตำแหน่งแบบ `arRound2_`
- **`ctSummarize_` (รับ episode ที่กรองแล้ว):**
  - `kpi = { items, ct_n, ep_n, cost, billed, comp, comp_n, waiting_n, no_comp_n }`
    - `items` = จำนวนรายการ CT
    - `comp`/`comp_n` รวมเฉพาะรายที่รู้ comp
    - `no_comp_n` = CAPITATION + SELF_PAY
  - `months = [{ month, ct_n, cost, comp }]`
  - `by_main = [{ main_right, ep_n, ct_n, billed, cost, comp_n, comp, comp_minus_cost, waiting_n }]`
  - `by_order = [{ ct_order, n, unit_cost, cost, billed }]`
    - `n` = Σ qty
    - `unit_cost` = ต้นทุนของแถว `from_date` ล่าสุดในตาราง หรือ `null`
  - `statuses = { AR_PAID: n, …ครบ 7 คีย์ }`
  - ตารางเรียงตามยอดต้นทุนจากมากไปน้อย ส่วน `months` เรียงตามเดือน

- [ ] **Step 4: รันให้ผ่าน**

Run: `node --test tests/gas/ct-calc.test.js` แล้ว `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/CtCalc.js tests/gas/ct-calc.test.js
git commit -m "feat(ct): per-admission figures, status order and summary (pure)"
```

---

### Task 3: นำเข้า (`ct.import.preview`, `ct.import.commit`)

**Files:**
- Create: `gas/src/CtImport.js`, `tests/gas/ct-import.test.js`
- Modify: `gas/src/Router.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: `ctStore_`, `ctReadAll_`, `ctNorm_`, `ctBumpVersion_`, `CT_ROW_KEYS`, `CT_MAIN_RIGHTS`, `CT_BILLINGS`, `CONFIG.CT_MAX_ROWS`, `audit_`
- Consumes (Task 4, เรียกผ่านชื่อ global): `ctSync_(svc, ctx, trigger)` ถ้ายังไม่มีฟังก์ชันนี้ (`typeof ctSync_ !== 'function'`) ให้ถือว่าดึงไม่สำเร็จ
- Produces:
  - `params = { fileName: string, sheet: string, rows: Row[] }`
  - `Row`:
    ```
    { n: int,                      // Excel row number
      type: 'IP' | 'OP', ep, hn,   // text
      date: 'YYYY-MM-DD', time: 'HH:MM' | '',
      order, right,                // text
      qty, price, billed,          // numbers
      main_right?, billing?,       // text, only when the file has the column
      cost?, comp?, total? }       // number | '', only when the file has the column
    ```
  - `ctImportPreview_(params, ctx, svc)` คืน
    ```
    { byType: { IP?: { n, min, max, replaced }, OP?: {...} },
      legacy: { n },
      rights: { add, conflicts: [name], unknown: [{ right_name, n }] },
      costs: { add, conflicts: [order], missing: [{ ct_order, n }] } }
    ```
  - `ctImportCommit_(params, ctx, svc)` คืนผลแบบ preview บวก `{ importId, sync: { ok: true, episodes } | { ok: false, message } }`
  - Router:
    - `'ct.import.preview': { fn: ctImportPreview_, cap: 'ct.import' }`
    - `'ct.import.commit': { fn: ctImportCommit_, cap: 'ct.import' }`

- [ ] **Step 1: เขียน test ที่ล้ม**

`tests/gas/ct-import.test.js` ใช้ `ctFake`, `loginAs(f, G, 'CLAIM_STAFF')` และ `call(f, G, token, action, params)` พร้อมตัวช่วยในไฟล์ `row(o)` ที่คืนแถว `Row` ค่าตั้งต้นสังเคราะห์

```js
test('rejects a row with a key outside CT_ROW_KEYS (pid / name / cid) and names only the row number', () => {
  for (const k of ['pid', 'name', 'cid', 'age']) {
    const r = call(f, G, token, 'ct.import.preview', { fileName: 'a.xlsx', sheet: 'S', rows: [{ ...row(), [k]: 'x' }] });
    assert.equal(r.ok, false); assert.equal(r.error.code, 'INVALID_INPUT');
    assert.match(r.error.message, /แถวที่ 2/);
    assert.doesNotMatch(r.error.message, /99\d{3,}/);
  }
  assert.equal(f.sheets.ct.ORDERS.length, 0);
});
test('rejects bad values: type, date, ep, numbers; over CONFIG.CT_MAX_ROWS; zero rows -> ไม่พบแถวข้อมูลที่นำเข้าได้', () => {});
test('replace: the same file twice keeps the same rows and totals', () => {});
test('replace: an IP-only file does not touch OP rows', () => {});
test('replace: a new full-month file drops rows missing from it in that range only', () => {
  // stored: IP rows 2026-11-01..2026-11-30 (3 rows) + 2026-10-31 (1 row)
  // file: IP rows 2026-11-01..2026-11-30 (2 rows)
  // -> November holds exactly the 2 file rows; 2026-10-31 is kept
});
test('replace: an admission with CTs across months keeps the earlier month row', () => {});
test('preview reports replaced counts and ranges per type and writes nothing', () => {});
test('LEGACY: one row per ep from the first numeric comp; blank / missing comp skipped; re-import overwrites', () => {
  // two rows of ep 990000001 comp 9000 total 20000
  // ep 990000002 comp '' (was รอ STM)
  // -> LEGACY has one row for 990000001 only
  // re-import with comp 9500 -> still one row, comp '9500'
});
test('RIGHTS filled from (right, main_right, billing): new names added, existing kept, conflicting pairs and unknown values not added', () => {
  // existing RIGHTS 'สิทธิ ก' -> main 'จ่ายตรง'; the file says 'UC ในCUP' -> unchanged
  // 'สิทธิ ข' appears with two different pairs -> in rights.conflicts, not added
  // 'สิทธิ ค' with main_right 'อื่นๆ' (not in CT_MAIN_RIGHTS) -> not added, counted in unknown
});
test('COSTS filled per order only when every row has the same numeric cost and the order has no COSTS row yet', () => {
  // 'CT Brain' all 1980 -> added with from_date ''
  // 'CT Chest' 3240 and 3300 -> in costs.conflicts
  // 'CT Knee' all '' -> not added, listed in costs.missing
});
test('commit writes IMPORTS + AUDIT with counts and dates only, bumps CT_VER, then syncs', () => {
  // assertNoPii on AUDIT and IMPORTS
  // IMPORTS.range mentions 'IP 2026-10-01..2026-10-31'
  // ctVersion_ increased; result.sync.ok === true
});
test('commit still succeeds when the sync fails (busy flag set) and reports sync.ok false', () => {
  f.svc.cache.put('ct:sync:busy', '1', 360);
  // commit -> r.ok true, r.data.sync.ok false, ORDERS written
});
test('VIEWER and EXECUTIVE get FORBIDDEN', () => {});
```

`tests/gas/router.test.js`: เพิ่ม `'ct.import.commit'` และ `'ct.import.preview'` ในรายการ action ที่เรียงไว้

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/gas/ct-import.test.js tests/gas/router.test.js`
Expected: FAIL (action ไม่รู้จัก)

- [ ] **Step 3: เขียน `gas/src/CtImport.js` และเพิ่ม router**

- `ctValidateRows_(params) -> Row[]` (ใช้ทั้งสอง action)
  - `rows` ต้องเป็น array ยาว 1–`CONFIG.CT_MAX_ROWS` ถ้าเป็น 0 ให้ใช้ข้อความ `'ไม่พบแถวข้อมูลที่นำเข้าได้'` ถ้าเกินให้ใช้ `'ไฟล์มีมากกว่า 20,000 แถว กรุณาแบ่งไฟล์เป็นรายเดือน'`
  - ทุกคีย์ต้องอยู่ใน `CT_ROW_KEYS`
  - `n` เป็นจำนวนเต็ม > 0
  - `type` ∈ IP/OP
  - `ep`/`hn` ตรง `/^[0-9A-Za-z-]{1,20}$/`
  - `date` เป็น ISO ที่มีอยู่จริง และ `time` เป็น `''` หรือ `HH:MM`
  - `order`/`right` เป็นข้อความไม่ว่าง ยาวไม่เกิน 200
  - `qty`/`price`/`billed` เป็นตัวเลข finite ≥ 0
  - `cost`/`comp`/`total` เป็นตัวเลข finite หรือ `''`
  - `fileName`/`sheet` เป็นข้อความไม่เกิน 200
  - ผิด → `apiError_('INVALID_INPUT', 'แถวที่ ' + n + ': ' + คำอธิบายฟิลด์)` เช่น `'แถวที่ 5: วันที่ไม่ถูกต้อง'` ห้ามใส่ค่าที่ส่งมา
- `ctPlan_(rows, data) -> { byType, ordersAfter, legacyAfter, rightsAdd, costsAdd, report }` (pure)
  - **กติกาแทนที่:** สเปก 6.3 ข้อ 1–4
  - **LEGACY:** แถวแรกของแต่ละ ep ที่ comp เป็นตัวเลข
  - **RIGHTS/COSTS:** เติมตามสเปก 6.4
    - `main_right`/`billing` ต้องอยู่ใน `CT_MAIN_RIGHTS`/`CT_BILLINGS` หลัง `ctNorm_` และเก็บค่าตามรายการ (ไม่ใช่ค่าจากไฟล์)
    - `unknown` = ชื่อสิทธิในไฟล์ที่ไม่มีใน RIGHTS และไม่ถูกเพิ่ม พร้อมจำนวนรายการ
    - `missing` = ชนิดที่หลังเติมแล้วยังไม่มีแถวต้นทุน พร้อมจำนวนรายการ
- **preview:** `ctReadAll_` → `ctPlan_` → คืน `report` ไม่เขียนอะไร
- **commit:**
  - ภายใน `svc.lock.withLock` ครั้งเดียว (ข้อมูล CT เล็ก):
    - อ่าน `ORDERS`/`LEGACY`/`RIGHTS`/`COSTS` แล้วเรียก `ctPlan_`
    - `writeAll('ORDERS')`
    - `writeAll('LEGACY')` เมื่อมีแถวที่มีคีย์ `comp`
    - `append` RIGHTS/COSTS (`updated_by` = ชื่อผู้ใช้)
    - `append` IMPORTS (`import_id = svc.crypto.uuid()`, `kind` `LEGACY` เมื่อมีคีย์ `comp` ไม่อย่างนั้น `HOSXP`, `range` เช่น `'IP 2026-10-01..2026-10-31; OP …'`, `result` = JSON ของ report)
    - `ctBumpVersion_`
  - ออกจาก lock แล้วจึง `audit_(svc, ctx, 'ct.import', 'ct', fileName, { rows, range, legacy, rightsAdded, costsAdded })`
  - สุดท้าย `try { ctSync_(svc, ctx, 'import') } catch (e) { sync = { ok: false, message: ข้อความของ apiError หรือ ERROR_MESSAGES.INTERNAL } }`
- Router: เพิ่มสอง action ตาม Interfaces

- [ ] **Step 4: รันให้ผ่าน**

Run: `npm test`
Expected: PASS (เทสต์ commit ที่คาด `sync.ok === true` จะผ่านหลัง Task 4 ระหว่างนี้ให้ assert `'sync' in r.data` แล้วรอเพิ่ม assert `ok` ใน Task 4 Step 1)

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/CtImport.js gas/src/Router.js tests/gas/ct-import.test.js tests/gas/router.test.js
git commit -m "feat(ct): import preview/commit with date-range replace, legacy amounts, rights/costs fill"
```

---

### Task 4: ดึงเงินชดเชยจากทะเบียนลูกหนี้ (`ct.sync`)

**Files:**
- Create: `gas/src/CtSync.js`, `tests/gas/ct-sync.test.js`
- Modify: `gas/src/Router.js`, `tests/gas/router.test.js`, `tests/gas/ct-import.test.js` (assert `sync.ok === true`)

**Interfaces:**
- Consumes: `ctStore_`, `ctNorm_`, `ctNormHn_`, `ctBumpVersion_`, `arStore_`, `arVersion_`, `arBaseOf_`, `arNormRight_`, `arOpdRightOwners_`, `arInstalledOpdRegs_`, `AR_REGISTERS`, `AR_VISIT_RE`, `arRound2_`
- Produces:
  - `ctVnVisitBase_(hn, vn) -> string | null`: VN `yymmddhhmmss` (yy = พ.ศ. สองหลัก) → `ctNormHn_(hn) + '|' + YYYY-MM-DD + '|' + HHMM` ตามกติกาเดียวกับ `vnDateTime` (`web/js/ar/opd-map.js:34-44`) วันหรือเวลาไม่มีจริง → `null`
  - `ctArFigures_(rows) -> { has_rep: boolean, comp: number, total: number }`: rows = แถว CASES ทั้งหมดของรายหนึ่ง
    - comp = Σ `comp` ทุกแถว
    - has_rep = แถวหลัก (`arBaseOf_(case_key) === case_key` และ `kind` เป็น `MAIN` หรือว่าง) มี `refs !== ''`
    - total = กติกา `ArReport.js:44-53`
  - `ctSync_(svc, ctx, trigger) -> { episodes: n, match: { an, vn, hn_date, ambiguous, none } }`
  - `ctSyncAction_(params, ctx, svc)` = `ctSync_(svc, ctx, 'button')`
  - `function ctNightlySync()` (global ไม่มี `_`) → `ctSync_(makeServices_(), { username: 'system', role: 'ADMIN' }, 'nightly')`
  - Router: `'ct.sync': { fn: ctSyncAction_, cap: 'ct.import' }`
  - `SYNC` เก็บแถว `{ key: 'last_sync_at', value: nowIso }` และ `{ key: 'AR_<REG>_VER', value }` ของทุกทะเบียนที่อ่านในรอบนั้น

- [ ] **Step 1: เขียน test ที่ล้ม**

`tests/gas/ct-sync.test.js` ใช้ `ctFake({ props: { AR_IPD_SPREADSHEET_ID: 'i', AR_OPD_UC_SPREADSHEET_ID: 'u', AR_OPD_OFC_SPREADSHEET_ID: 'o' } })`, `seedCt` และ `seedAr(f, {...}, reg)`

```js
test('VN decodes to the visit base with HN leading zeros stripped; impossible dates -> null', () => {
  assert.equal(G.ctVnVisitBase_('0099001', '690105103000'), '99001|2026-01-05|1030');
  assert.equal(G.ctVnVisitBase_('99001', '691305103000'), null);
});
test('IP: comp sums MAIN + AN:CR + AN:PRB; has_rep from MAIN only; total follows ArReport', () => {
  // AN 990000001: MAIN gross '20000' refs 'R1' comp '7000'; AN:CR comp '2000'; AN:PRB comp '500'
  //   -> comp 9500, total 20000, has_rep true, match 'an'
  // AN 990000002: MAIN refs '' ; AN:CR refs 'R2' comp '2000'
  //   -> has_rep false (CR alone is not paid)
  // AN 990000003: MAIN gross '' setup '15000'; CR setup '3000'; PRB setup '1000'
  //   -> total 19000
  // AN 990000004: no MAIN; CR setup '3000' PRB setup '1000'
  //   -> total 4000
});
test('OP: visit key first, then an = VN, then hn + date; two visits on that date -> ambiguous', () => {
  // ep VN 690105103000 hn '99001' vs OPD_UC case_key '0099001|2026-01-05|1030' -> match 'vn'
  // ep with the visit key absent but CASES.an === VN -> match 'an'
  // ep matched by hn + admit_date (one visit) -> match 'hn_date'
  // ep with two visits that day -> match 'ambiguous', ar_found ''
});
test('OP register choice: a right owned in MAPPING searches only that register; an unmapped right searches every installed one', () => {});
test('IPD not installed and no OPD registers -> sync completes, every episode match none', () => {});
test('writes EPISODES whole, SYNC last_sync_at + AR_<REG>_VER of registers read, bumps CT_VER', () => {});
test('never holds the script lock while reading AR registers', () => {
  // wrap f.svc.store so every read of an 'ar:*' store records f.lockHeld
  // run ct.sync -> every recorded value is false
});
test('a second sync while one runs -> CONFLICT; the busy flag is cleared after a failing sync', () => {
  // set cache 'ct:sync:busy' -> ct.sync answers CONFLICT
  // remove it; make the IPD read throw once -> sync fails, flag cleared, next sync succeeds
});
test('ctNightlySync is a global function', () => { assert.equal(typeof G.ctNightlySync, 'function'); });
```

`tests/gas/router.test.js`: เพิ่ม `'ct.sync'`

`tests/gas/ct-import.test.js`: ในเทสต์ commit เปลี่ยนเป็น `assert.equal(r.data.sync.ok, true)`

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/gas/ct-sync.test.js`
Expected: FAIL (`ctVnVisitBase_` is not defined)

- [ ] **Step 3: เขียน `gas/src/CtSync.js` และเพิ่ม router**

- **flag กันซ้อน:**
  - เริ่มต้น: ถ้ามี `svc.cache.get('ct:sync:busy')` → `apiError_('CONFLICT', 'กำลังดึงเงินชดเชยอยู่ กรุณารอสักครู่แล้วลองใหม่')`
  - ไม่มี → `svc.cache.put('ct:sync:busy', '1', 360)` แล้วทำงานใน `try`
  - `finally` → `svc.cache.remove('ct:sync:busy')`
- **อ่านนอก lock ทั้งหมด:**
  - `ORDERS` ได้ ep ไม่ซ้ำ พร้อม type, hn, วันที่รายการแรก และ right ของรายการแรก
  - `RIGHTS`
  - IPD: อ่านเมื่อ `svc.props.get(AR_REGISTERS.IPD.prop)` มีค่า แล้วจัดกลุ่ม `CASES` ตาม `ctNorm_(an)`
  - OPD:
    - ทะเบียนที่ต้องใช้ = เจ้าของจาก `arOpdRightOwners_(svc)` ของ `arNormRight_(right)` ถ้าชื่อไม่อยู่ใน MAPPING ใด ใช้ทุกทะเบียนใน `arInstalledOpdRegs_(svc)`
    - อ่าน `CASES` ทะเบียนละครั้ง จัดกลุ่มตาม `arBaseOf_(case_key)`
    - ทำดัชนีสามชุด: ฐานคีย์ครั้งบริการที่ HN ผ่าน `ctNormHn_`, `ctNorm_(an)`, และ `ctNormHn_(hn) + '|' + admit_date` (เก็บรายการฐานคีย์)
- **จับคู่ OP:** ทีละขั้นข้ามทุกทะเบียนที่ค้น
  - ขั้นใดได้หนึ่งราย ใช้รายนั้น ได้มากกว่าหนึ่ง → `ambiguous` ไม่ได้เลย → ขั้นถัดไป
  - หมดทุกขั้น → `none`
- **แถว EPISODES:**
  - `{ ep_key, type, ar_reg, ar_found: 'Y' | '', has_rep: 'Y' | '', comp, total, match, synced_at }`
  - comp/total เป็นข้อความตัวเลขเมื่อพบ เป็น `''` เมื่อไม่พบหรือ ambiguous
- **เขียน:** `writeAll('EPISODES')` และ `writeAll('SYNC')` (lockedStore_ ถือ lock เฉพาะตอนเขียน) แล้ว `ctBumpVersion_`
- **AUDIT:** เฉพาะ trigger `'button'` → `audit_(svc, ctx, 'ct.sync', 'ct', '-', { episodes, match })`

- [ ] **Step 4: รันให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/CtSync.js gas/src/Router.js tests/gas/ct-sync.test.js tests/gas/router.test.js tests/gas/ct-import.test.js
git commit -m "feat(ct): pull compensation from the AR registers outside the lock; nightly sync"
```

---

### Task 5: อ่านข้อมูล ตั้งค่า และการ์ดหน้าแรก

**Files:**
- Create: `gas/src/CtRead.js`, `tests/gas/ct-read.test.js`
- Modify: `gas/src/Home.js`, `gas/src/Router.js`, `tests/gas/router.test.js`, `tests/gas/home.test.js` (บรรทัด 66 ตรึงรายชื่อ provider: ต่อ `'CT'` ท้ายรายการ)

**Interfaces:**
- Consumes: `ctReadAll_`, `ctBuildEpisodes_`, `ctSummarize_`, `ctVersion_`, `ctInstalled_`, `arVersion_`, `maskHn_`, `can_`, `cacheGetJson_`, `cachePutJson_`, `tlmParseFy_`, `audit_`
- Produces:
  - `ctSummary_(params, ctx, svc)`
    - params: `{ fy, month?, type?, main_right? }`
      - `fy` เป็นตัวเลข พ.ศ. หรือ `'all'`
      - `month` เป็น `'YYYY-MM'` หรือ `''`
      - `type` เป็น `'IP'`, `'OP'` หรือ `''`
    - คืน
      ```
      { fy, last_sync_at, ar_changed, kpi, months, by_main, by_order, statuses,
        filters: { fys: [number] desc, months: ['YYYY-MM'], main_rights: [string] } }
      ```
  - `ctItems_(params, ctx, svc)`
    - params: `{ fy, month?, type?, main_right?, status?, below_cost?, zero_price?, no_cost?, q?, page?, all? }`
    - คืน `{ total, page, pageSize, rows }`
    - `rows` = episode ตาม Task 2 ที่ `ep`/`hn` ปิดด้วย `maskHn_` เมื่อ `!can_(ctx.role, 'view.hn')`
  - `ctSettingsGet_(params, ctx, svc)` คืน
    ```
    { rights: [{ right_name, main_right, billing }], costs: [{ ct_order, cost, from_date }],
      missing_rights: [{ right_name, n }], missing_costs: [{ ct_order, n }], right_mixed_n,
      main_rights: CT_MAIN_RIGHTS, billings: CT_BILLINGS }
    ```
  - `ctSettingsSave_(params, ctx, svc)`
    - params: `{ rights: [...], costs: [...] }` เป็นตารางเต็ม
    - คืน `{ rights: n, costs: n }`
  - `ctHomeCard_(svc, fy)`
  - Router:
    - `'ct.summary': view.reports`
    - `'ct.items': view.individual`
    - `'ct.settings.get': admin`
    - `'ct.settings.save': admin`
  - Home.js:
    - `homeProviders_()` เพิ่ม `CT: ctHomeCard_`
    - คีย์แคช `homeSummary_` ต่อท้าย `':' + (ctInstalled_(svc) ? ctVersion_(svc) : '-')`

- [ ] **Step 1: เขียน test ที่ล้ม**

`tests/gas/ct-read.test.js`:

```js
test('PUBLIC cannot call ct.summary (AUTH_REQUIRED or FORBIDDEN); VIEWER can', () => {});
test('summary filters fy / month / type / main_right and counts money once per admission', () => {});
test('summary fy all; filters list FYs desc, months and main rights present in data', () => {});
test('summary last_sync_at blank and ar_changed false before any sync', () => {});
test('ar_changed true once an AR register version moves past the value in SYNC', () => {});
test('summary is cached per CT_VER: a second call reads the cache; a bump recomputes', () => {});
test('items: EXECUTIVE sees masked HN and AN/VN; AUDITOR sees them in full', () => {
  // row.hn !== '99001' and row.ep !== '990000001' for EXECUTIVE; equal for AUDITOR
});
test('items: status, below_cost, zero_price, no_cost filters; q matches AN/VN or HN (leading zeros ignored)', () => {});
test('items: 100 per page, page 2 holds the rest; all:true returns every row', () => {});
test('settings save: validates lists, rejects duplicates after whitespace normalisation, writes AUDIT per changed row without patient data, bumps CT_VER', () => {
  // rights with 'สิทธิ ก' and 'สิทธิ  ก ' -> INVALID_INPUT
  // costs with ('CT Brain', '') twice -> INVALID_INPUT
  // main_right 'อื่นๆ' -> INVALID_INPUT
  // valid save: AUDIT rows have action 'ct.right' / 'ct.cost', target = the name, detail old -> new; assertNoPii(AUDIT)
});
test('settings get lists missing rights / costs with item counts and right_mixed_n', () => {});
test('non-admin gets FORBIDDEN on ct.settings.*', () => {});
test('home card: not installed -> nodata (home still cached); no episodes -> nodata; else CT count + waiting count, no money', () => {
  // metrics labels exactly ['รายการ CT', 'ยังรอเงิน']; no metric holds cost or comp
});
test('home cache key changes when CT_VER changes', () => {});
```

`tests/gas/router.test.js`: เพิ่ม 4 action

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/gas/ct-read.test.js`
Expected: FAIL

- [ ] **Step 3: เขียน `gas/src/CtRead.js` แก้ Home.js และ Router.js**

- **กรองราย:**
  - `fy`: `tlmParseFy_` (รับ `'all'`)
  - `month` เทียบ `ep.month`, `type` เทียบ `ep.type`, `main_right` เทียบ `ep.main_right`
- **แคช summary:**
  - คีย์ `'ct:sum:' + ctVersion_(svc) + ':' + fy + ':' + month + ':' + type + ':' + main_right` TTL 600 วินาที
  - การดึงชดเชยเพิ่ม `CT_VER` อยู่แล้ว จึงไม่ต้องใส่ `last_sync_at` ในคีย์
  - `ar_changed` คิดนอกแคช: อ่าน `SYNC` แล้วเทียบ `arVersion_` ของทุกคีย์ `AR_<REG>_VER` ที่บันทึกไว้
- **items:**
  - เรียง `first_date` ใหม่ไปเก่า แล้วตาม `ep`
  - `pageSize = CONFIG.CT_PAGE_SIZE`
  - `q` หลัง `ctNorm_` ตรงกับ `ep` หรือ `ctNormHn_(q) === ctNormHn_(hn)`
  - flag `below_cost` = `comp_minus_cost !== null && comp_minus_cost < 0`
- **settings save:** อ่านค่าเดิมแล้วตรวจทั้งหมดก่อนเขียน
  - `right_name`/`ct_order` ไม่ว่างและยาวไม่เกิน 200
  - `main_right` ∈ `CT_MAIN_RIGHTS`, `billing` ∈ `CT_BILLINGS`
  - `cost` เป็นตัวเลข finite ≥ 0
  - `from_date` เป็น `''` หรือ ISO ที่มีอยู่จริง
  - ห้ามซ้ำหลัง `ctNorm_` (สิทธิ: ชื่อ, ต้นทุน: ชนิด + from_date)
  - เขียน `writeAll` RIGHTS และ COSTS ใน `svc.lock.withLock` ครั้งเดียว
  - แถวที่ไม่เปลี่ยนคง `updated_at`/`updated_by` เดิม
  - ออกจาก lock แล้วลง AUDIT ทีละแถวที่เพิ่ม แก้ หรือลบ:
    - `audit_(svc, ctx, 'ct.right', 'ct', right_name, { main_right: [old, new], billing: [old, new] })`
    - `audit_(svc, ctx, 'ct.cost', 'ct', ct_order, { from_date, cost: [old, new] })`
  - `ctBumpVersion_`
- **home card:**
  - ไม่ได้ติดตั้ง → `{ state: 'nodata' }`
  - ราย fy นั้นไม่มี → `{ state: 'nodata' }`
  - มี → `{ state: 'ok', badge: null, metrics: [{ label: 'รายการ CT', value: kpi.ct_n, unit: 'รายการ' }, { label: 'ยังรอเงิน', value: kpi.waiting_n, unit: 'ราย' }] }`

- [ ] **Step 4: รันให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/CtRead.js gas/src/Home.js gas/src/Router.js tests/gas/ct-read.test.js tests/gas/router.test.js tests/gas/home.test.js
git commit -m "feat(ct): summary, items, settings actions and the home card"
```

---

### Task 6: อ่านไฟล์ในเบราว์เซอร์

**Files:**
- Create: `web/js/ct/labels.js`, `web/js/ct/parse.js`, `tests/web/ct-parse.test.js`

**Interfaces:**
- Consumes: `normText`, `toYmd`, `toAmount`, `toNum` จาก `web/js/ar/util.js` และ model ของ `readWorkbookModel` (`{ sheetNames, sheets: { [name]: { rows } } }`)
- Produces (labels.js):
  - `CT_MAIN_RIGHTS`, `CT_BILLINGS`, `CT_STATUSES`, `CT_WAITING` (สำเนาจาก Config.js)
  - `CT_STATUS_TEXT = { AR_PAID: 'ได้ชดเชยแล้ว', LEGACY: 'ได้ชดเชย (ยอดไฟล์เดิม)', CAPITATION: 'เหมาจ่ายรายหัว', SELF_PAY: 'ชำระเงินเอง', WAIT_REP: 'รอ REP', AMBIGUOUS: 'จับคู่ไม่ชัดเจน', NOT_FOUND: 'ไม่พบในทะเบียนลูกหนี้' }`
- Produces (parse.js):
  - `CT_HEADERS`: ฟิลด์ → ชื่อหัวที่รับ (เทียบหลัง `normText` + `toLowerCase`)
    ```js
    { type: ['ประเภท'], date: ['วันที่'], time: ['เวลา'], hn: ['hn'], ep: ['an/vn', 'an'], order: ['ct order'],
      qty: ['จำนวน'], price: ['ราคา'], billed: ['เรียกเก็บ'], right: ['สิทธิ'],
      main_right: ['สิทธิหลัก'], billing: ['การเรียกเก็บ'], cost: ['ต้นทุน'], comp: ['จ่ายชดเชย'], total: ['ค่าใช้จ่ายรวม'] }
    ```
  - `CT_REQUIRED = ['date', 'hn', 'ep', 'order', 'qty', 'price', 'billed', 'right']`
  - `ctTime(v) -> 'HH:MM' | ''`
  - `ctType(typeCell, ep) -> 'IP' | 'OP' | null`
  - `parseCtModel(model) -> ParseResult`
    - ไม่รู้จักไฟล์: `{ ok: false, error: 'ไม่รู้จักไฟล์นี้', missing: [ชื่อหัวที่ขาด] }` (เลือกชีตที่ขาดน้อยที่สุดมาบอก)
    - อ่านได้: `{ ok: true, sheet, rows: Row[], errors: [{ n, msg }], hasLegacy, byType: { IP?: { n, min, max }, OP?: {...} } }`
    - `Row` ตาม Task 3

- [ ] **Step 1: เขียน test ที่ล้ม**

`tests/web/ct-parse.test.js` สร้าง model ด้วยมือ (array ของแถว) ทุกค่าเป็นของสังเคราะห์

```js
test('legacy 24-column layout: fields found by header name; CID/Name/Age never reach a row; legacy fields kept', () => {
  // header: ลำดับ, ประเภท, วันที่, เวลา, HN, AN, CID, Name, Age, CT order, จำนวน, ราคา, เรียกเก็บ, สิทธิ,
  //         สิทธิหลัก, การเรียกเก็บ, month, ต้นทุน, จ่ายชดเชย, ส่วนต่าง, ค่าใช้จ่ายรวม, คจช.-CT, ชดเชย-CT, สุทธิ
  // data row with CID '9999999999' (10 digits), Name 'ทดสอบ สมมติ', Age 50
  // every row key is in the CT_ROW_KEYS list; JSON of rows has no 'ทดสอบ' and no '9999999999'
  // comp 'รอ STM' -> comp ''; hasLegacy === true
});
test('raw HOSxP layout with header on row 3: AN/VN wins over AN, PID and ชื่อ-สกุล dropped, no legacy keys', () => {});
test('missing required headers -> ไม่รู้จักไฟล์นี้ with the missing names', () => {});
test('first sheet with every required header is used', () => {});
test('type: column IP/IPD/OP/OPD/ผู้ป่วยใน/ผู้ป่วยนอก; else 9 digits IP, 12 digits OP; else row error ไม่รู้ว่าเป็น IP หรือ OP', () => {});
test('dates: Excel serial, dd/mm/yyyy B.E. and C.E., yyyymmdd; unreadable -> row error วันที่อ่านไม่ได้', () => {});
test('time: day fraction, datetime serial, HH:MM[:SS], blank -> ""', () => {
  assert.equal(ctTime(0.4375), '10:30');
  assert.equal(ctTime(46000.5), '12:00');
  assert.equal(ctTime('9:05:00'), '09:05');
  assert.equal(ctTime(''), '');
});
test('skips blank rows, rows starting with รวม and rows without AN/VN; n is the Excel row number', () => {});
test('row errors carry only the row number and a field message', () => {
  // each error msg has no digit run of 3+ besides n
});
test('byType ranges and counts; a type whose rows all failed is absent', () => {});
test('labels equal the backend constants', () => {
  // loadGas().ev('CT_MAIN_RIGHTS') etc. deep-equal the labels.js exports (plain())
});
```

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/ct-parse.test.js`
Expected: FAIL (module not found)

- [ ] **Step 3: เขียน `web/js/ct/labels.js` และ `web/js/ct/parse.js`**

- **หาแถวหัว:** ทุกชีตตามลำดับ ดูแถว 0–14 แถวแรกที่มีหัวบังคับครบคือแถวหัว ถ้าฟิลด์หนึ่งพบหลายคอลัมน์ ใช้คอลัมน์ซ้ายสุด ยกเว้น `ep` ที่ `an/vn` ชนะ `an`
- **อ่านเซลล์:**
  - ข้อความ: `normText`
  - `qty`/`price`/`billed`: `toAmount` (null → แถวผิด "จำนวนอ่านไม่ได้" / "ราคาอ่านไม่ได้" / "เรียกเก็บอ่านไม่ได้")
  - `cost`/`comp`/`total`: `toNum` แล้ว null → `''`
  - `date`: `toYmd`
- **แถวผิด:** HN ว่าง → "HN ว่าง" และชนิด CT หรือสิทธิว่าง → "ชนิด CT ว่าง" / "สิทธิว่าง"
- **ฟิลด์ไม่บังคับ:** ใส่คีย์ `main_right`, `billing`, `cost`, `comp`, `total` เฉพาะเมื่อไฟล์มีคอลัมน์นั้น
- **ช่วงวันที่ต่อประเภท:** `byType` คิดจากแถวที่ใช้ได้เท่านั้น

- [ ] **Step 4: รันให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- web/js/ct/labels.js web/js/ct/parse.js tests/web/ct-parse.test.js
git commit -m "feat(ct): read the CT report in the browser by header name, dropping CID/name/age"
```

---

### Task 7: หน้าแดชบอร์ดและรายการ CT

**Files:**
- Create: `web/js/views/ct-dashboard.js`, `web/js/views/ct-items.js`, `tests/web/ct-views.test.js`

**Interfaces:**
- Consumes:
  - `ct.summary`, `ct.items`, `ct.sync`, `audit.export` (Task 4–5)
  - `CT_STATUS_TEXT`, `CT_STATUSES` (Task 6)
  - `pageHead`, `barChart`, `chartRegistry`, `exportXlsxSheets`, `fmtNum`, `fmtBaht`, `fmtDateBE`, `fmtDateTimeBE`, `getFy` และ `hasCap` (`web/js/session.js`), `currentFyBE` (`web/js/views/home.js`)
- Produces:
  - `mount(root, { query })` ของแต่ละหน้า
  - query ที่หน้ารายการรับ: `fy`, `month`, `type`, `main`, `status`

- [ ] **Step 1: เขียน test ที่ล้ม**

`tests/web/ct-views.test.js` ใช้ `installDom({ api, caps })` แล้วเรียก `mount` ตรง

```js
test('dashboard: no 0 or placeholder figures while loading; KPI, by-main and by-order tables after load', async () => {});
test('dashboard: last sync line, ar_changed notice, sync button only with ct.import; never-synced text ยังไม่เคยดึงเงินชดเชย', async () => {});
test('dashboard: status counts link to #/ct/items?status=… only with view.individual', async () => {});
test('items: expanding a row shows its CT items; paging moves to page 2', async () => {});
test('items: export calls audit.export first with module ct.items, then writes two sheets รายแอดมิท and รายการ CT; the CT sheet has no compensation column', async () => {});
test('items: filters and search are sent to ct.items; query status preselects the filter', async () => {});
```

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/ct-views.test.js`
Expected: FAIL (module not found)

- [ ] **Step 3: เขียนสองหน้า**

ผังตามสเปก 6.7 และ 6.8

- **แดชบอร์ด:**
  - ปีงบตั้งต้นเป็น `getFy() ?? currentFyBE()`
  - ตัวกรองเปลี่ยนแล้วเรียก `ct.summary` ใหม่
  - การ์ด KPI 5 ใบ แสดงเงินเป็นล้านเมื่อเกินหนึ่งล้าน การ์ด "ชดเชยที่ได้" บอก "จาก n ราย"
  - กราฟ `barChart` สองชุด (ต้นทุน CT, ชดเชย) ป้ายแกนเป็นเดือน พ.ศ. พร้อมจำนวน CT ในวงเล็บ
  - ตาราง "แยกตามสิทธิหลัก" และ "แยกตามชนิด CT" ตามคอลัมน์ในสเปก
  - บรรทัดสถานะครบ 7 สถานะ
  - ปุ่ม "ดึงเงินชดเชยล่าสุด" เรียก `ct.sync` แล้วโหลดใหม่
- **รายการ:**
  - ตารางหนึ่งแถวต่อราย กดแถวแล้วแสดงรายการ CT ใต้แถว (ปุ่ม `aria-expanded`)
  - ตัวกรอง สถานะ ช่องติ๊ก 3 ช่อง และช่องค้นหา
  - ส่งออก: เรียก `ct.items` ด้วย `all: true` แล้วเรียก `api('audit.export', { module: 'ct.items', rowCount, masked: !hasCap('view.hn') })` ก่อน `exportXlsxSheets`
- **ไอคอน:** ใช้เฉพาะชื่อที่ `hasIcon()` รับ (`tests/web/icons.test.js` สแกน `web/js/views/*`)

- [ ] **Step 4: รันให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- web/js/views/ct-dashboard.js web/js/views/ct-items.js tests/web/ct-views.test.js
git commit -m "feat(ct): dashboard and per-admission list pages"
```

---

### Task 8: หน้านำเข้าและหน้าตั้งค่า

**Files:**
- Create: `web/js/views/ct-import.js`, `web/js/views/ct-settings.js`
- Modify: `tests/web/ct-views.test.js`

**Interfaces:**
- Consumes:
  - `parseCtModel` (Task 6), `readWorkbookModel` (`web/js/ar/view-util.js`)
  - `ct.import.preview`, `ct.import.commit`, `ct.settings.get`, `ct.settings.save`
  - `xlsxFile` จาก fake-dom ในเทสต์
- Produces: `mount(root)` ของสองหน้า

- [ ] **Step 1: เขียน test ที่ล้ม (ต่อในไฟล์เดิม)**

```js
test('import: unknown file shows ไม่รู้จักไฟล์นี้ and the missing headers; no api call', async () => {});
test('import: preview lists per-type rows, ranges (B.E.), replaced rows, legacy count, unknown rights, missing costs, row errors (แถวที่ n)', async () => {});
test('import: the rows sent to ct.import.preview / commit carry no CID, name or age', async () => {});
test('import: commit success with sync ok; sync failure shows นำเข้าแล้ว แต่ดึงเงินชดเชยไม่สำเร็จ and a sync button', async () => {});
test('import: cancel clears the preview; a file with no usable rows shows ไม่พบแถวข้อมูลที่นำเข้าได้', async () => {});
test('settings: edit a right main/billing, add and delete a cost row, save sends the whole tables; missing bars show counts', async () => {});
test('settings: a backend INVALID_INPUT message is shown and the edits stay on screen', async () => {});
```

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/ct-views.test.js`
Expected: FAIL

- [ ] **Step 3: เขียนสองหน้า**

- **นำเข้า:** ผังตามสเปก 6.3
  - ช่องเลือกไฟล์และลากวางรับทีละไฟล์
  - `readWorkbookModel` → `parseCtModel` → `ct.import.preview` ด้วย `{ fileName, sheet, rows }`
  - กล่องตรวจแสดงข้อมูลจากผล preview และรายการ `errors` 20 แถวแรกเป็น "แถวที่ n: msg"
  - ปุ่ม "นำเข้า" ส่ง `ct.import.commit` ด้วยแถวชุดเดิม
  - หัวหน้าบอกว่า "ดึงรายงาน CT จาก HOSxP ตามวันที่ทำ CT"
- **ตั้งค่า:** ผังตามสเปก 6.9
  - ตารางสิทธิ: ชื่อ (อ่านอย่างเดียว) และ select สิทธิหลัก/การเรียกเก็บ ชื่อที่ขาด (จาก `missing_rights`) ขึ้นเป็นแถวว่างให้เลือกค่า
  - ตารางต้นทุน: เพิ่มแถว ลบแถว แก้ชนิด CT ต้นทุน และ "ใช้ตั้งแต่วันที่" (`input type=date`)
  - ปุ่ม "บันทึก" ส่งทั้งสองตาราง

- [ ] **Step 4: รันให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- web/js/views/ct-import.js web/js/views/ct-settings.js tests/web/ct-views.test.js
git commit -m "feat(ct): import page with preview and the rights/costs settings page"
```

---

### Task 9: เมนู route คู่มือ และขั้นติดตั้ง

**Files:**
- Modify: `web/js/nav.js`, `web/js/app.js`, `web/js/views/home.js`, `web/js/help/menu.js`, `README.md`, `tests/web/nav.test.js`
- Create: `web/js/help/topics/ct.js`, `docs/setup/14-CT.md`
- Regenerate: `web/kb/manual.json` (`npm run kb:manual`)

**Interfaces:**
- Consumes: ไฟล์หน้าทั้ง 4 (Task 7–8)
- Produces:
  - `NAV_GROUPS` มี `'ระบบติดตาม CT Scan'` ต่อจาก `'ระบบติดตาม Chart IP'`
  - `MODULES` เพิ่มโมดูลต่อจาก CHART:
    ```js
    { code: 'CT', title: 'ติดตาม CT Scan', desc: 'ต้นทุน CT เทียบเงินชดเชย และรายที่ยังรอเงิน', icon: 'activity', group: 'ระบบติดตาม CT Scan', live: true,
      routes: { summary: '#/ct', individual: '#/ct/items' }, short: { summary: 'แดชบอร์ด', individual: 'รายการ CT' },
      sub: { label: 'ติดตาม CT Scan', icon: 'activity' },
      extra: [
        { label: 'นำเข้าข้อมูล CT', href: '#/ct/import', cap: 'ct.import', icon: 'upload' },
        { label: 'ตั้งค่า CT', href: '#/ct/settings', cap: 'admin', icon: 'settings' },
      ] }
    ```
    - ใช้ `routes.summary` (ไม่ใช่ `dashboard`) เพราะ `ROUTE_KINDS` ผูก `summary` กับ `view.reports`: `capOf('#/ct')` จึงได้ `view.reports` และปุ่มบนการ์ดหน้าแรกล็อกสำหรับผู้ที่ไม่มี `view.reports` (`web/js/views/home.js` `actionsOf`) ตามสเปก 6.10
  - `ROUTES` เพิ่ม `ct`, `ct/items`, `ct/import`, `ct/settings` → ไฟล์หน้าทั้งสี่
  - `HOME_SECTIONS` หมวด `ar` เป็น `codes: ['AR', 'CHART', 'CT']`
  - คู่มือ: `T('ct', 'ติดตาม CT Scan', 'activity', 'ต้นทุน CT เทียบเงินชดเชย นำเข้ารายงาน CT และตั้งค่าต้นทุน', ['แดชบอร์ด', 'รายการ CT', 'นำเข้าข้อมูล CT', 'ตั้งค่า CT'])` ต่อจาก `T('chart', …)` ไม่ส่ง cap (ค่าตั้งต้น `view.summary` เหมือน chart: ทุกคนอ่านคู่มือได้)

- [ ] **Step 1: แก้เทสต์ให้ล้ม**

`tests/web/nav.test.js`:
- เทสต์ลำดับกลุ่ม (บรรทัดราว 319): ใส่ `'ระบบติดตาม CT Scan'` ต่อจาก `'ระบบติดตาม Chart IP'`
- ตาราง MODULES (บรรทัดราว 140): เพิ่ม `['CT', 'ติดตาม CT Scan', 'ระบบติดตาม CT Scan', 'activity', true]`
- เพิ่มเทสต์:
  ```js
  test('CT menu rows and caps', () => {
    // rows('ระบบติดตาม CT Scan') deep-equals [['ติดตาม CT Scan', ['แดชบอร์ด', 'รายการ CT', 'นำเข้าข้อมูล CT', 'ตั้งค่า CT']]]
    // capOf: '#/ct' -> 'view.reports', '#/ct/items' -> 'view.individual', '#/ct/import' -> 'ct.import', '#/ct/settings' -> 'admin'
    // navFor(['view.summary']) shows every CT row locked
  });
  ```

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/nav.test.js tests/web/help-content.test.js`
Expected: FAIL (ยังไม่มีกลุ่ม CT ในเมนู)

- [ ] **Step 3: แก้เมนู route หมวดการ์ด และเขียนคู่มือ**

- nav.js, app.js และ home.js: ตาม Interfaces
- `web/js/help/topics/ct.js`: รูปแบบเดียวกับ `topics/chart.js` (`{ intro, pages: [{ title, href, what, steps, notes }] }`) 4 หน้าตามชื่อการ์ด สาระที่ต้องมี:
  - **นำเข้า:**
    - ดึงรายงาน CT ตามวันที่ทำ CT (สเปก 6.3)
    - วางไฟล์เดิมซ้ำได้ ระบบแทนที่ตามประเภทและช่วงวันที่
    - ไฟล์ Excel เดิมเติมตารางสิทธิ ต้นทุน และยอดชดเชยเดิม
  - **แดชบอร์ด:**
    - เงินนับครั้งเดียวต่อแอดมิท และทุกยอดลงเดือนของ CT รายการแรก
    - ความหมายของ 7 สถานะ และ "ยังรอเงิน"
  - **รายการ:**
    - HN และ AN/VN ปิดตามบทบาท
    - ส่งออก 2 ชีต
  - **ตั้งค่า:** สิทธิหลัก การเรียกเก็บ และ "ใช้ตั้งแต่วันที่"
- `docs/setup/14-CT.md` ขั้นตอน:
  1. `clasp push` และ deploy New version
  2. รัน `setup()` (สร้าง `IRC-CT` และตัวตั้งเวลา `ctNightlySync` ตอน 4:00)
  3. นำเข้าไฟล์ `CT SCan69-70.xlsx` หนึ่งครั้ง
  4. เปิดหน้าตั้งค่า เติมต้นทุน 3 ชนิดที่ขาด และตรวจชื่อสิทธิที่ขาด
  5. กด "ดึงเงินชดเชยล่าสุด"
- `README.md`: เพิ่มบรรทัด `14. [14 ระบบติดตาม CT Scan](docs/setup/14-CT.md)`
- รัน `npm run kb:manual` แล้วตรวจว่า `web/kb/manual.json` เปลี่ยน

- [ ] **Step 4: รันให้ผ่าน**

Run: `npm test`
Expected: PASS รวมถึง help-content, help-nav, icons และ nav

- [ ] **Step 5: Commit**

```bash
git add -- web/js/nav.js web/js/app.js web/js/views/home.js web/js/help/menu.js web/js/help/topics/ct.js web/kb/manual.json docs/setup/14-CT.md README.md tests/web/nav.test.js
git commit -m "feat(ct): CT Scan menu group, routes, home section, manual and setup doc"
```

---

### Task 10: ข้อมูลใน dev server สคริปต์ตรวจไฟล์จริง และตรวจทั้ง branch

**Files:**
- Modify: `scripts/dev-data.mjs`, `scripts/dev-server.mjs`
- Create: `scripts/ct-verify.mjs`
- Create: `tests/web/dev-data-ct.test.js` (แบบ `tests/web/dev-data-pp.test.js`)

**Interfaces:**
- Consumes: `parseCtModel`, `workbookToModel`, `ctFake`-แบบ `makeFakeSvc`, `loginAs`, `call`
- Produces:
  - `makeCtDev({ ipdAns, today }) -> { rows: Row[], fileName }`: แถวสังเคราะห์ราว 150 แถวในปีงบปัจจุบันและปีก่อน
    - IP ใช้ AN ส่วนหนึ่งจาก `ipdAns` (AN ของทะเบียน IPD ใน dev) จึงมีทั้งรายที่พบ ไม่พบ และมี LEGACY
    - OP ใช้ VN 12 หลักที่ถอดได้
    - มีคอลัมน์ legacy (`main_right`, `billing`, `cost`, `comp`, `total`) ในบางแถว
  - `node scripts/ct-verify.mjs <ไฟล์.xlsx>`: พิมพ์เฉพาะยอดรวม

- [ ] **Step 1: เขียน test ที่ล้มของ `makeCtDev`**

```js
test('makeCtDev: synthetic only (no 13-digit run), every row passes the backend validator, both IP and OP, some legacy', () => {});
```

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/dev-data-ct.test.js`
Expected: FAIL

- [ ] **Step 3: เขียน `makeCtDev` และต่อเข้า dev server**

- dev-server.mjs: หลังส่วน AR ให้ login ADMIN แล้ว `call(… 'ct.import.commit', { fileName, sheet: 'dev', rows })` พิมพ์ `CT dev data: n rows, sync ok|failed`
- `scripts/ct-verify.mjs` ตามแบบ `scripts/ar-verify.mjs`:
  - ใช้ SheetJS จาก `scripts/vendor` อ่านไฟล์ แล้วผ่าน `parseCtModel`
  - นำเข้าผ่าน `handle_` จริงบน `makeFakeSvc` ที่ตั้ง props CT
  - เรียก `ct.summary` ด้วย `fy: 'all'`
  - พิมพ์เฉพาะ:
    - จำนวนแถวที่อ่านได้ แถวผิด และแถวต่อประเภท
    - จำนวนราย
    - kpi.ct_n, kpi.billed, kpi.cost, kpi.comp, kpi.comp_n
    - statuses
    - จำนวนชื่อสิทธิ/ชนิด CT ที่เพิ่ม ขัดกัน หรือขาด
  - ห้ามพิมพ์แถว HN AN VN หรือชื่อสิทธิรายแถว
  - หัวไฟล์เขียนคำเตือนแบบ `ar-verify.mjs`

- [ ] **Step 4: รันเทสต์และ dev server**

Run: `npm test`
Expected: PASS

Run: `npm run dev` (หยุดเมื่อเห็นบรรทัด) แล้วดูบรรทัด `CT dev data: … sync ok`
Expected: ไม่มี error

- [ ] **Step 5: ตรวจกับไฟล์จริง (controller เท่านั้น ห้ามมอบให้ subagent)**

Run: `node scripts/fetch-sheetjs.mjs` แล้ว `node scripts/ct-verify.mjs "C:/Projects/Intelligence Revenue Center/data-private/CT scan/CT SCan69-70.xlsx"`

Expected (สเปกข้อ 7 ข้อ 16 และ 2.2):
- แถวที่อ่านได้ 3,798 (IP 3,409 / OP 389) แถวผิด 0
- ราย 2,879
- kpi.billed 18,229,700
- kpi.cost 10,826,220
- kpi.comp 10,008,220 และ kpi.comp_n 1,440 (สถานะ LEGACY 1,440 ราย เพราะทะเบียนลูกหนี้ในสคริปต์ว่าง)
- ชื่อสิทธิที่เพิ่ม 35 ขัดกัน 0
- ชนิด CT ที่เพิ่มต้นทุน 28 ขัดกัน 0 ขาด 3

ถ้าตัวเลขใดไม่ตรง ให้หาสาเหตุจากยอดรวมเท่านั้น (ห้ามพิมพ์แถว) แล้วแก้ใน task ที่เป็นเจ้าของโค้ด

- [ ] **Step 6: สแกน diff ทั้ง branch**

Run: `git diff origin/main...HEAD | grep -nE "[0-9]{13}|AIza"`
Expected: ไม่มีผลลัพธ์

Run: `git diff origin/main...HEAD --stat` แล้วตรวจว่าไม่มีไฟล์ใต้ `data-private/`, `icons/` หรือโฟลเดอร์ระบบเดิม

- [ ] **Step 7: Commit**

```bash
git add -- scripts/dev-data.mjs scripts/dev-server.mjs scripts/ct-verify.mjs tests/web/dev-data-ct.test.js
git commit -m "chore(ct): synthetic CT data in the dev server; totals-only check script for the real file"
```
