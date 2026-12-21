# ทะเบียนลูกหนี้ OPD สิทธิอื่น (R3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มทะเบียน OPD อีก 4 ตัว (`OPD_OFC`, `OPD_LGO`, `OPD_SSS`, `OPD_OTH`) บนเครื่องคิด OPD เดิม พร้อมเมนูชุดเดียวที่มีแถบเลือกทะเบียน กฎ "สิทธิหนึ่งอยู่ได้ทะเบียน OPD เดียว" การบอกสิทธิที่ตกหล่น และการใช้แม่แบบข้ามทะเบียน

**Architecture:** ทะเบียนใหม่เป็นแค่ค่าตั้งใน `AR_REGISTERS` (gas) และ `AR_REGS` (web) เพราะทุก action และทุกหน้าทำงานตาม `reg` อยู่แล้ว ส่วนที่เพิ่มมีสามส่วน คือ backend อ่าน MAPPING ของทะเบียน OPD อื่นที่ติดตั้งแล้ว (ไม่อ่าน CASES), หน้าเว็บมีแถบลิงก์สลับทะเบียนและให้เมนูเทียบหน้า LGO/SSS/OTH เป็นหน้า OFC, และโมดูล `web/js/ar/borrow.js` ที่ยืมแม่แบบจากทะเบียน OPD อื่น

**Tech Stack:** Google Apps Script (`gas/src`, โหลดในเทสต์ด้วย `tests/helpers/gas.js`), ES modules ไม่มี build step (`web/js`), `node --test` (`npm test`)

**Spec:** `docs/superpowers/specs/2026-12-21-irc-ar-opd-other-design.md` (อ่านคู่กับ R1 `2026-12-17-irc-ar-register-design.md` และ R2 `2026-12-18-irc-ar-opd-uc-design.md`)

## Global Constraints

- `gas/src`: ที่ top level มีได้เฉพาะ `function` และ `const` ที่เป็น literal, helper ลงท้ายด้วย `_`, และชื่อห้ามซ้ำข้ามไฟล์ (ทุกไฟล์ใช้ namespace เดียวกัน)
- รหัส error ใช้ของเดิมใน `gas/src/Errors.js` เท่านั้น (`INVALID_INPUT`, `CONFLICT`, `FORBIDDEN`, …)
- ข้อมูลผู้ป่วย: fixture และ dev data เป็นข้อมูลสังเคราะห์ (HN/AN ขึ้นต้น `99`) ห้ามมีเลข 13 หลัก ห้ามเปิด อ่าน glob หรือ grep `data-private/` และโฟลเดอร์ระบบเดิม (`Super-ERP-main (2)`, `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `IP-Dashboard-main`, `Medical-Receivable-Management-System-main`) ห้ามมี HN, VN หรือชื่อใน AUDIT, log หรือข้อความ error
- การอ่านข้ามทะเบียนอ่านได้เฉพาะ `MAPPING`, `TEMPLATES`, `SETTINGS` ห้ามอ่าน `CASES` ของทะเบียนอื่น
- ทะเบียนที่ "ติดตั้งแล้ว" คือทะเบียนที่มี Script Property ของตัวเอง (`svc.props.get(AR_REGISTERS[reg].prop)` ไม่ว่าง) ทะเบียนที่ยังไม่ติดตั้งให้ข้ามไป ไม่ทำให้งานล้ม
- ตัวเลขและพฤติกรรมของ IPD และ OPD UC ต้องไม่เปลี่ยน และ `npm test` ต้องผ่านทั้งชุดทุก task
- ข้อความบนหน้าจอเป็นภาษาไทย ค่าที่ไม่ใช่ข้อความคงที่ต้องผ่าน html`` เพื่อ escape
- ทุก commit ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

1. ทะเบียน OPD ที่ยังไม่ได้รัน `setup` (ไม่มี Script Property) ตอนบันทึก MAPPING, ตอนเรียก `ar.mappings` และตอนยืมแม่แบบ: ต้องข้ามทะเบียนนั้น ไม่ error (Task 2 และ Task 5)
2. ชื่อสิทธิที่ต่างกันแค่ช่องว่าง (`'UC  ใน จังหวัด'` กับ `'UC ใน จังหวัด'`) ต้องนับเป็นสิทธิเดียวกันทั้งตอนตรวจชนและตอนหาทะเบียนปลายทาง (Task 2 และ Task 4)
3. ชื่อสิทธิ CR (`cr_right` ของทะเบียน) อยู่ใน MAPPING ของหลายทะเบียน OPD ได้ ต้องไม่นับเป็นการชน (Task 2)
4. แม่แบบที่ยืมมาชื่อซ้ำกับแม่แบบของทะเบียนนี้ ต้องไม่ทับแม่แบบเดิม (`ar.templates.save` บันทึกทับตามชื่อ) (Task 5)
5. `#/ar/OPD_LGO/reports?x=1` ต้องเทียบเป็นหน้ารายงาน OPD สิทธิอื่นโดยยังมี query เดิม ส่วน `#/ar/OPD_UC/...` และ `#/ar/IPD/...` ต้องไม่ถูกเทียบ (Task 3)

---

### Task 1: ทะเบียน 4 ตัวทั้ง backend และหน้าเว็บ

**Files:**
- Modify: `gas/src/Config.js` (`AR_REGISTERS`)
- Modify: `gas/src/ArStore.js` (คอมเมนต์ของ `arParseReg_` ที่ยังเขียนว่า "(IPD, OPD_UC)")
- Modify: `web/js/ar/registers.js`
- Test: `tests/gas/ar-store.test.js`, `tests/gas/setup.test.js`, `tests/web/ar-registers.test.js`

**Interfaces:**
- Produces (gas): `AR_REGISTERS` มี 6 รายการตามลำดับ `IPD, OPD_UC, OPD_OFC, OPD_LGO, OPD_SSS, OPD_OTH`
- Produces (web, `web/js/ar/registers.js`):
  - `AR_REGS` มี 6 รายการ แต่ละรายการเป็น `{ label, short, rule }`
  - `export const OPD_REGS = ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']`
  - `export const OPD_OTHER_REGS = ['OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']`

ค่าที่ spec กำหนด (ข้อ 6.1):

| reg | prop | title | label | short |
|---|---|---|---|---|
| `OPD_OFC` | `AR_OPD_OFC_SPREADSHEET_ID` | `IRC-AR-OPD-OFC` | `ผู้ป่วยนอก จ่ายตรง` | `OPD จ่ายตรง` |
| `OPD_LGO` | `AR_OPD_LGO_SPREADSHEET_ID` | `IRC-AR-OPD-LGO` | `ผู้ป่วยนอก อปท./กทม./ขสมก.` | `OPD อปท.` |
| `OPD_SSS` | `AR_OPD_SSS_SPREADSHEET_ID` | `IRC-AR-OPD-SSS` | `ผู้ป่วยนอก ประกันสังคม` | `OPD ประกันสังคม` |
| `OPD_OTH` | `AR_OPD_OTH_SPREADSHEET_ID` | `IRC-AR-OPD-OTH` | `ผู้ป่วยนอก สิทธิอื่น` | `OPD อื่น ๆ` |

ทุกตัว `rule: 'OPD'`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

`tests/gas/ar-store.test.js` เทสต์ `'SCHEMA.ar and AR constants'`: เปลี่ยน `deepEqual(plain(ev('AR_REGISTERS')), …)` ให้มีครบ 6 รายการตามตารางข้างบน (IPD และ OPD_UC คงค่าเดิม)

`tests/gas/setup.test.js`: เปลี่ยนชื่อเทสต์เป็น `'setup() provisions all six AR registers with 9 sheets each, seeds once, and is idempotent'` แล้วเพิ่มต่อจากส่วน OPD_UC:
```js
for (const [prop, title] of [['AR_OPD_OFC_SPREADSHEET_ID', 'IRC-AR-OPD-OFC'], ['AR_OPD_LGO_SPREADSHEET_ID', 'IRC-AR-OPD-LGO'],
  ['AR_OPD_SSS_SPREADSHEET_ID', 'IRC-AR-OPD-SSS'], ['AR_OPD_OTH_SPREADSHEET_ID', 'IRC-AR-OPD-OTH']]) {
  const id = store[prop];
  assert.ok(id, prop);
  assert.equal(stub.books.get(id).title, title);
  assert.equal(stub.books.get(id).api.getSheets().length, 9);
  const s = GG.makeSheetStore_(id);
  assert.deepEqual([...s.read('SETTINGS').map((x) => x.key)], ['cr_right']);
  assert.equal(s.read('TEMPLATES').length, 0);
}
```
หลัง `GG.setup()` รอบที่สอง ต้องยังมีจำนวน book เท่าเดิม (assert เดิมครอบไว้แล้ว) และ Script Property ทั้ง 4 ตัวยังเป็น id เดิม

`tests/web/ar-registers.test.js`:
- เทสต์ `'AR_REGS lists IPD and OPD_UC with their rule'` เปลี่ยนชื่อเป็น `'AR_REGS lists the six registers with their rule'` และ deepEqual กับ 6 รายการ (label/short/rule ตามตาราง)
- เพิ่มเทสต์ `'OPD_REGS and OPD_OTHER_REGS'`: deepEqual กับค่าใน Interfaces
- เพิ่มใน `'arRegOf accepts only exact register keys'`: `arRegOf({ reg: 'OPD_SSS' }) === 'OPD_SSS'`, `arRegOf({ reg: 'opd_sss' }) === null`
- เพิ่มเทสต์ `'web AR_REGS and gas AR_REGISTERS have the same keys, labels and rules'` ใช้ `loadGas` จาก `../helpers/gas.js` แล้วเทียบ `Object.keys`, `label`, `rule` ทุกตัว

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/gas/ar-store.test.js tests/gas/setup.test.js tests/web/ar-registers.test.js`
Expected: FAIL ที่ AR_REGISTERS/AR_REGS deepEqual และ `store.AR_OPD_OFC_SPREADSHEET_ID` เป็น undefined

- [ ] **Step 3: เพิ่มทะเบียนใน `gas/src/Config.js` และ `web/js/ar/registers.js`**

`setup()` วนตาม `AR_REGISTERS` และ `arSetupRows_` แยกตาม rule อยู่แล้ว จึงไม่ต้องแก้ `Setup.js` ส่วนคอมเมนต์ใน `ArStore.js` ให้เขียนว่า "A key of AR_REGISTERS"

- [ ] **Step 4: รันให้ผ่าน แล้วรันทั้งชุด**

Run: `node --test tests/gas/ar-store.test.js tests/gas/setup.test.js tests/web/ar-registers.test.js` แล้วรัน `npm test`
Expected: ผ่านทั้งหมด ถ้าเทสต์อื่นล้มเพราะนับจำนวนทะเบียน (เช่น `tests/helpers/fakes.js` สร้าง store ตาม `AR_REGISTERS`) ให้แก้เทสต์นั้นตามจำนวนใหม่ แต่ห้ามแก้พฤติกรรมของ IPD/OPD UC

- [ ] **Step 5: Commit**

```bash
git add gas/src/Config.js gas/src/ArStore.js web/js/ar/registers.js tests/gas/ar-store.test.js tests/gas/setup.test.js tests/web/ar-registers.test.js
git commit -m "feat(ar): four more OPD registers (OFC, LGO, SSS, OTH)"
```

---

### Task 2: สิทธิหนึ่งอยู่ได้ทะเบียน OPD เดียว และ action `ar.mappings`

**Files:**
- Modify: `gas/src/ArSettings.js`
- Modify: `gas/src/Router.js`
- Test: `tests/gas/ar-settings.test.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: `AR_REGISTERS` (Task 1), `arStore_`, `arRule_`, `arNormRight_`, `arRegSettings_` (ArStore.js)
- Produces (gas):
  - `arInstalledOpdRegs_(svc) -> string[]`: reg ของ `AR_REGISTERS` ที่ `rule === 'OPD'` และ `svc.props.get(prop)` ไม่ว่าง ตามลำดับใน `AR_REGISTERS`
  - `arOpdRightOwners_(svc, exceptReg) -> Object<string, string>`: map ชื่อสิทธิ (ผ่าน `arNormRight_`) → reg ของทะเบียน OPD ที่ติดตั้งแล้วทุกตัวยกเว้น `exceptReg` โดยไม่นับชื่อที่เท่ากับ `cr_right` ของทะเบียนเจ้าของ (`arNormRight_(arRegSettings_(store).cr_right)`)
  - action `ar.mappings` (cap `ar.import`) ตอบ `{ regs: { [reg]: string[] } }` ซึ่งเป็นชื่อสิทธิใน MAPPING ของทุกทะเบียนใน `arInstalledOpdRegs_` เรียงตามแถว
  - `ar.mapping.save` ของทะเบียน `rule === 'OPD'` ตอบ `CONFLICT` เมื่อมีชื่อสิทธิ (ไม่นับ `cr_right` ของทะเบียนนี้เอง) อยู่ใน `arOpdRightOwners_(svc, reg)` แล้วไม่เขียนอะไรเลย

ข้อความ CONFLICT: `'สิทธินี้อยู่ในทะเบียน OPD อื่นแล้ว: ' + list.join(', ')` โดยแต่ละรายการเป็น `ชื่อสิทธิ (label ของทะเบียนเจ้าของ)` แสดงไม่เกิน 10 รายการ ถ้ามีมากกว่านั้นต่อท้ายด้วย `' และอีก N สิทธิ'`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/gas/ar-settings.test.js`

สร้าง fake ที่ "ติดตั้ง" ทะเบียนด้วย props:
```js
const opdFake = (props = {}) => makeFakeSvc({ props: { PIN_PEPPER: 'pep', AR_OPD_UC_SPREADSHEET_ID: 'u', AR_OPD_OFC_SPREADSHEET_ID: 'o', ...props } });
const opdApi = (f, tok, reg, action, p = {}) => call(f, G, tok, action, { reg, ...p });
const m = (right_name) => ({ right_name, group: 'G', ar_account: '', rev_account: '' });
```
เทสต์:
- `'OPD mapping.save refuses a right another installed OPD register has, names it, and writes nothing'`: `seedAr(f, { mapping: [m('UC ใน จังหวัด')] }, 'OPD_UC')` แล้ว OFC บันทึก `[m('ข้าราชการ'), m('UC  ใน   จังหวัด')]` → `error.code === 'CONFLICT'`, message มี `'UC ใน จังหวัด (ผู้ป่วยนอก UC)'`, `f.sheets['ar:OPD_OFC'].MAPPING.length === 0`
- `'the cr_right of either register is not a clash'`: UC มี MAPPING `m('กองทุนย่อยCENTRAL REIMBURSE')` (ค่าตั้งต้นของ `cr_right`) แล้ว OFC บันทึก `[m('กองทุนย่อยCENTRAL REIMBURSE'), m('ข้าราชการ')]` → ok
- `'a register without its Script Property is skipped'`: fake ที่ props ไม่มี `AR_OPD_UC_SPREADSHEET_ID` (ส่ง `AR_OPD_UC_SPREADSHEET_ID: ''`) UC มี `m('UC ใน จังหวัด')` แล้ว OFC บันทึกชื่อเดียวกัน → ok
- `'IPD is outside the rule both ways'`: UC มี `m('UC ใน จังหวัด')` แล้ว IPD บันทึกชื่อเดียวกัน → ok และ UC บันทึกใหม่ `[m('UC ใน จังหวัด')]` หลัง IPD มีชื่อนั้น → ok
- `'more than ten clashes list ten and a count'`: UC มี 12 สิทธิ `'ส' + i` แล้ว OFC บันทึกทั้ง 12 → message มี `' และอีก 2 สิทธิ'` และมี `(ผู้ป่วยนอก UC)` 10 ครั้ง
- `'ar.mappings: installed OPD registers only, right names only, needs ar.import'`: UC มี `[m('ก'), m('ข')]`, OFC มี `[m('ค')]`, IPD มี MAPPING ด้วย → `data` deepEqual `{ regs: { OPD_UC: ['ก', 'ข'], OPD_OFC: ['ค'] } }` (ไม่มี IPD และไม่มี LGO/SSS/OTH ที่ไม่ได้ติดตั้ง), `loginAs(f, G, 'VIEWER')` เรียกแล้ว `error.code === 'FORBIDDEN'`

`tests/gas/router.test.js` บรรทัดรายการ action (ประมาณบรรทัด 73): เพิ่ม `'ar.mappings'` ในตำแหน่งตามลำดับตัวอักษร (ก่อน `'ar.meta'` และหลัง `'ar.mapping.save'`)

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/gas/ar-settings.test.js tests/gas/router.test.js`
Expected: FAIL (save ยังสำเร็จ, `ar.mappings` ไม่รู้จักคำสั่ง)

- [ ] **Step 3: เขียน `arInstalledOpdRegs_`, `arOpdRightOwners_`, `arMappingsList_(params, ctx, svc)` และเพิ่มการตรวจใน `arMappingSave_`**

ตรวจชนภายใน `svc.lock.withLock` ก่อน `writeAll` ลงทะเบียน `'ar.mappings': { fn: arMappingsList_, cap: 'ar.import' }` ใน `gas/src/Router.js`

- [ ] **Step 4: รันให้ผ่าน แล้วรันทั้งชุด**

Run: `node --test tests/gas/ar-settings.test.js tests/gas/router.test.js` แล้วรัน `npm test`
Expected: ผ่านทั้งหมด

- [ ] **Step 5: Commit**

```bash
git add gas/src/ArSettings.js gas/src/Router.js tests/gas/ar-settings.test.js tests/gas/router.test.js
git commit -m "feat(ar): one OPD register per right, and ar.mappings for the right owners"
```

---

### Task 3: เมนู แถบเลือกทะเบียน และชื่อหน้า

**Files:**
- Modify: `web/js/nav.js` (โมดูล AR และ `menuHashFor`)
- Modify: `web/js/shell.js` (`pageTitle`, `menuHtml`)
- Modify: `web/js/ar/registers.js` (`regTabsHtml`)
- Modify: `web/js/views/ar-cases.js`, `web/js/views/ar-opd-setup.js`, `web/js/views/ar-opd-rep.js`, `web/js/views/ar-receipts.js`, `web/js/views/ar-reports.js`, `web/js/views/ar-settings.js`
- Modify (ถ้าจำเป็น): `web/css/app.css`
- Test: `tests/web/nav.test.js`, `tests/web/ar-registers.test.js`

**Interfaces:**
- Consumes: `AR_REGS`, `OPD_OTHER_REGS` (Task 1)
- Produces:
  - `web/js/nav.js`: `export function menuHashFor(hash) -> string` แทนส่วนต้น `#/ar/OPD_(LGO|SSS|OTH)/` ด้วย `#/ar/OPD_OFC/` และคงส่วนที่เหลือรวม query ไว้ hash อื่นคืนค่าเดิม ถ้าไม่ใช่ string คืน `''`
  - `web/js/ar/registers.js`: `export function regTabsHtml(reg, page)` คืนค่าแบบ html`` (ซ้อนใน html`` ได้เหมือน `pageHead`) หรือ `''` เมื่อ `reg` ไม่อยู่ใน `OPD_OTHER_REGS` หรือ `page` ไม่ใช่หนึ่งใน `cases`, `setup`, `rep`, `receipts`, `reports`, `settings`

ค่าที่ spec กำหนด (ข้อ 6.2):
- คำอธิบายโมดูล AR: `'ทะเบียนลูกหนี้ผู้ป่วยในและผู้ป่วยนอกทุกสิทธิ การตั้งหนี้ REP และการรับเงิน'`
- เพิ่ม 6 รายการต่อท้าย `extra` ของ AR (หลังรายการ OPD UC) และลบ `planned`:
  ```js
  { label: 'ทะเบียน OPD สิทธิอื่น', href: '#/ar/OPD_OFC/cases', cap: 'view.individual', icon: 'list-checks' },
  { label: 'นำเข้าตั้งหนี้ OPD สิทธิอื่น', href: '#/ar/OPD_OFC/setup', cap: 'ar.import', icon: 'upload' },
  { label: 'นำเข้า REP OPD สิทธิอื่น', href: '#/ar/OPD_OFC/rep', cap: 'ar.import', icon: 'file-check' },
  { label: 'รับเงิน OPD สิทธิอื่น', href: '#/ar/OPD_OFC/receipts', cap: 'view.reports', icon: 'receipt' },
  { label: 'รายงาน OPD สิทธิอื่น', href: '#/ar/OPD_OFC/reports', cap: 'view.reports', icon: 'line-chart' },
  { label: 'ตั้งค่าลูกหนี้ OPD สิทธิอื่น', href: '#/ar/OPD_OFC/settings', cap: 'admin', icon: 'settings', tail: true },
  ```
- แถบเลือกทะเบียน: `<nav class="filters ar-reg-tabs" aria-label="เลือกทะเบียน OPD สิทธิอื่น">` มี 4 ลิงก์ `<a class="btn …" href="#/ar/<reg>/<page>">` ตามลำดับ `OPD_OTHER_REGS` ข้อความ `จ่ายตรง`, `อปท./กทม./ขสมก.`, `ประกันสังคม`, `อื่น ๆ` ลิงก์ของทะเบียนปัจจุบันมี class `btn-primary` และ `aria-current="page"`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

`tests/web/nav.test.js`:
- แก้เทสต์ `'AR module: new title, six IPD items then six OPD UC items with caps'` เป็น `'AR module: IPD, OPD UC and OPD other items with caps'`: `ar.desc` เท่ากับคำอธิบายใหม่, `ar.extra.map((x) => [x.href, x.cap])` มี 18 คู่ (12 คู่เดิม ตามด้วย 6 คู่ใหม่ข้างบน) และ `ar.planned === undefined`
- `'menuHashFor folds the OPD other registers onto OPD_OFC'`:
  ```js
  assert.equal(menuHashFor('#/ar/OPD_SSS/cases'), '#/ar/OPD_OFC/cases');
  assert.equal(menuHashFor('#/ar/OPD_LGO/reports?x=1'), '#/ar/OPD_OFC/reports?x=1');
  assert.equal(menuHashFor('#/ar/OPD_OTH/settings'), '#/ar/OPD_OFC/settings');
  for (const h of ['#/ar/OPD_UC/cases', '#/ar/IPD/cases', '#/ar/OPD_OFC/rep', '#/dmis', '#/']) assert.equal(menuHashFor(h), h);
  assert.equal(menuHashFor(undefined), '');
  ```
- `'an OPD other page names and marks its menu item'`: ใช้ caps ของ ADMIN (ดูตัวแปร caps ที่เทสต์อื่นในไฟล์ใช้)
  - `pageTitleFor(menuHashFor('#/ar/OPD_OTH/settings'), navFor(ADMIN_CAPS)).title === 'ตั้งค่าลูกหนี้ OPD สิทธิอื่น'`
  - `menuHtmlFor(navFor(ADMIN_CAPS), menuHashFor('#/ar/OPD_SSS/rep'), '')` มีลิงก์ `href="#/ar/OPD_OFC/rep"` ที่มี `aria-current="page"` (`menuHtmlFor` อยู่ใน `web/js/shell.js` ดูการ import จาก `tests/web/shell-menu.test.js`)

`tests/web/ar-registers.test.js`:
- `'regTabsHtml: four links on the OPD other pages, the current one marked'`: `s = String(regTabsHtml('OPD_SSS', 'rep'))` มี `href="#/ar/OPD_OFC/rep"`, `href="#/ar/OPD_LGO/rep"`, `href="#/ar/OPD_SSS/rep"`, `href="#/ar/OPD_OTH/rep"` ตามลำดับ มี `aria-current="page"` ครั้งเดียวและอยู่บนลิงก์ OPD_SSS และมีข้อความ `อปท./กทม./ขสมก.`
- `'regTabsHtml is empty elsewhere'`: `String(regTabsHtml('OPD_UC', 'rep')) === ''`, `('IPD', 'cases')`, `('OPD_OFC', 'bogus')`, `(undefined, 'cases')` ล้วนเป็น `''`
- `'every AR page shows the register tabs'` (ตรวจซอร์ส ไม่ต้อง mount): อ่านไฟล์ด้วย `fs.readFileSync` แล้วตรวจว่าซอร์สมี `regTabsHtml(reg, '<page>')`:
  `ar-cases.js`→`cases`, `ar-opd-setup.js`→`setup`, `ar-opd-rep.js`→`rep`, `ar-receipts.js`→`receipts`, `ar-reports.js`→`reports`, `ar-settings.js`→`settings`

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/nav.test.js tests/web/ar-registers.test.js`
Expected: FAIL (`menuHashFor`/`regTabsHtml` ไม่มี, AR extra ยังมี 12 รายการ)

- [ ] **Step 3: ลงมือ**
- `nav.js`: แก้โมดูล AR ตามค่าข้างบน และเพิ่ม `menuHashFor`
- `shell.js`: `pageTitle` และ `menuHtml` ส่ง `menuHashFor(globalThis.location?.hash)` แทน hash ดิบ
- `registers.js`: `regTabsHtml` (import `html` จาก `../html.js`)
- ทั้ง 6 view: วาง `${regTabsHtml(reg, '<page>')}` ต่อท้าย `pageHead(...)` ในการ render หลักของหน้า
- ถ้าแถบลิงก์ต้องมีสไตล์เพิ่ม ให้เพิ่ม `.ar-reg-tabs` ใน `app.css` เท่าที่จำเป็น (ลิงก์ใช้ `.btn` อยู่แล้ว)

- [ ] **Step 4: รันให้ผ่าน แล้วรันทั้งชุด**

Run: `node --test tests/web/nav.test.js tests/web/ar-registers.test.js` แล้วรัน `npm test`
Expected: ผ่านทั้งหมด (ถ้า `tests/web/dmis-views1.test.js` หรือเทสต์ search index นับรายการเมนู ให้แก้ตามจำนวนใหม่)

- [ ] **Step 5: Commit**

```bash
git add web/js/nav.js web/js/shell.js web/js/ar/registers.js web/js/views/ar-cases.js web/js/views/ar-opd-setup.js web/js/views/ar-opd-rep.js web/js/views/ar-receipts.js web/js/views/ar-reports.js web/js/views/ar-settings.js web/css/app.css tests/web/nav.test.js tests/web/ar-registers.test.js
git commit -m "feat(ar): one OPD other menu with a register tab bar"
```

---

### Task 4: หน้าตรวจตั้งหนี้บอกสิทธิที่ไม่อยู่ในทะเบียน OPD ใดเลย

**Files:**
- Modify: `web/js/ar/registers.js` (`normRight`, `rightOwners`)
- Modify: `web/js/ar/opd-forms.js` (`skippedRightsHtml`)
- Modify: `web/js/views/ar-opd-setup.js`
- Test: `tests/web/ar-opd-views.test.js`, `tests/web/ar-registers.test.js`

**Interfaces:**
- Consumes: action `ar.mappings` (Task 2) ตอบ `{ regs: { [reg]: string[] } }`, `AR_REGS` (Task 1)
- Produces (`web/js/ar/registers.js`):
  - `export const normRight = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()` (เหมือน `arNormRight_` ฝั่ง gas)
  - `export function rightOwners(data, reg) -> Map<string, string> | null`: จาก `data.regs` สร้าง Map `normRight(ชื่อสิทธิ)` → reg โดยข้าม `reg` และ key ที่ไม่อยู่ใน `AR_REGS` คืน `null` เมื่อ `data` หรือ `data.regs` ไม่ใช่ object
- Produces (`web/js/ar/opd-forms.js`): `skippedRightsHtml(list, owners = null)`
  - `owners === null`: ผลลัพธ์เหมือนเดิมทุกตัวอักษร
  - `owners` เป็น Map: เรียงสิทธิที่ไม่มีเจ้าของขึ้นก่อน (ภายในกลุ่มคงลำดับเดิม) ต่อท้ายแต่ละ `<li>` ด้วย ` · อยู่ในทะเบียน ${AR_REGS[owner].short}` หรือ ` · <strong>ไม่อยู่ในทะเบียน OPD ใดเลย</strong>` ถ้ามีสิทธิที่ไม่มีเจ้าของ k สิทธิ ให้เพิ่มบรรทัด `<div>มี ${k} สิทธิที่ไม่อยู่ในทะเบียน OPD ใดเลย ครั้งบริการของสิทธิเหล่านี้จะไม่ถูกตั้งหนี้ในทะเบียนใด ให้เพิ่มเข้า MAPPING ของทะเบียนที่ถูกต้อง</div>` ใต้หัวข้อ แถวที่ไม่ระบุสิทธิ (`right` ว่าง) นับเป็นไม่มีเจ้าของ

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

`tests/web/ar-registers.test.js` เทสต์ `'rightOwners maps each right to its register, skipping this one'`:
```js
const o = rightOwners({ regs: { OPD_UC: ['ก', 'ข  ค'], OPD_OFC: ['ง'], NOPE: ['จ'] } }, 'OPD_OFC');
assert.deepEqual([...o], [['ก', 'OPD_UC'], ['ข ค', 'OPD_UC']]);
assert.equal(rightOwners(null, 'OPD_OFC'), null);
assert.equal(rightOwners({}, 'OPD_OFC'), null);
```
`tests/web/ar-opd-views.test.js`:
- `'skippedRightsHtml without owners is unchanged'`: `skippedRightsHtml(l, null) === skippedRightsHtml(l)` และไม่มีคำว่า `ไม่อยู่ในทะเบียน OPD ใดเลย`
- `'skippedRightsHtml names the owner or warns that no OPD register has the right'`: list `[{ right: 'สิทธิ ก', n: 9 }, { right: 'สิทธิ  ข', n: 3 }]`, owners `new Map([['สิทธิ ก', 'OPD_OFC']])` → `<li>` แรกมี `สิทธิ  ข` และ `ไม่อยู่ในทะเบียน OPD ใดเลย`, `<li>` ที่สองมี `อยู่ในทะเบียน OPD จ่ายตรง`, ผลมี `มี 1 สิทธิที่ไม่อยู่ในทะเบียน OPD ใดเลย`
- `'the rights no register has come first within the five shown'`: 7 สิทธิ โดย 6 ตัวไม่มีเจ้าของ → 5 `<li>` แรกเป็นสิทธิที่ไม่มีเจ้าของทั้งหมด และมี `และอีก 2 สิทธิ`
- `'the OPD setup page asks ar.mappings and passes the owners'` (ตรวจซอร์ส `web/js/views/ar-opd-setup.js`): มี `'ar.mappings'` และ `skippedRightsHtml(combined.skippedRights, ` (มีอาร์กิวเมนต์ที่สอง)

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/ar-registers.test.js tests/web/ar-opd-views.test.js`
Expected: FAIL

- [ ] **Step 3: ลงมือ**

`ar-opd-setup.js`: ตอน mount เรียก `api('ar.mappings')` ครั้งเดียวพร้อมกับที่โหลด MAPPING ของทะเบียน เก็บ `st.owners = rightOwners(data, reg)` ถ้าเรียกไม่สำเร็จให้ `st.owners = null` แล้วส่ง `st.owners` ให้ `skippedRightsHtml`

- [ ] **Step 4: รันให้ผ่าน แล้วรันทั้งชุด**

Run: `node --test tests/web/ar-registers.test.js tests/web/ar-opd-views.test.js` แล้วรัน `npm test`
Expected: ผ่านทั้งหมด

- [ ] **Step 5: Commit**

```bash
git add web/js/ar/registers.js web/js/ar/opd-forms.js web/js/views/ar-opd-setup.js tests/web/ar-registers.test.js tests/web/ar-opd-views.test.js
git commit -m "feat(ar): the OPD setup check names where a skipped right belongs, or that no register has it"
```

---

### Task 5: ใช้แม่แบบจากทะเบียน OPD อื่น

**Files:**
- Create: `web/js/ar/borrow.js`
- Modify: `web/js/views/ar-opd-setup.js`, `web/js/views/ar-opd-rep.js`, `web/js/views/ar-opd-migrate.js`
- Test: `tests/web/ar-borrow.test.js`

**Interfaces:**
- Consumes: `OPD_REGS`, `AR_REGS` (Task 1), `TEMPLATE_NAME_MAX` (= 60, `web/js/ar/opd-forms.js`), actions `ar.templates.list` (`{ templates: [{ name, payer, spec, … }] }`) และ `ar.templates.save` (`{ reg, name, payer, spec }`, บันทึกทับตามชื่อ)
- Produces (`web/js/ar/borrow.js`):
  - `export async function loadBorrowed(api, reg) -> Promise<Array<template & { from: string }>>`: เรียก `api('ar.templates.list', { reg: r })` ทีละตัวสำหรับทุก `r` ใน `OPD_REGS` ที่ไม่ใช่ `reg` ตัวที่ reject ให้ข้าม ถ้า `reg` ไม่อยู่ใน `OPD_REGS` คืน `[]` โดยไม่เรียก api
  - `export function adoptName(name, ownNames, from, max = TEMPLATE_NAME_MAX) -> string`: ถ้า `name` ไม่อยู่ใน `ownNames` คืน `name` ถ้าอยู่ให้ใช้ `${name} (${AR_REGS[from].short})` และถ้ายังซ้ำอีกให้ต่อ ` 2`, ` 3`, … ผลต้องยาวไม่เกิน `max` (ตัดส่วนชื่อ ไม่ตัดส่วนท้าย)
  - `export async function adoptTemplate(api, reg, t, ownNames) -> Promise<template>`: บันทึกด้วย `api('ar.templates.save', { reg, name: adoptName(t.name, ownNames, t.from), payer: t.payer || '', spec: t.spec })` แล้วคืน template เดิมที่เปลี่ยน `name` เป็นชื่อที่บันทึก และไม่มี `from`
  - `export const borrowLabel = (t) => \`${t.name} (จากทะเบียน ${AR_REGS[t.from].short})\``

กติกาในทั้งสามหน้า (spec ข้อ 6.4):
- ใช้แม่แบบของทะเบียนนี้ก่อนเสมอ แม่แบบยืมถูกใช้เฉพาะเมื่อไฟล์หรือชีตนั้นไม่ตรงแม่แบบใดของทะเบียนนี้เลย
- โหลดแม่แบบยืมครั้งเดียวต่อการเปิดหน้า (`st.borrowed`) และโหลดเมื่อจำเป็นต้องใช้เท่านั้น
- แม่แบบยืม **ไม่ถูกเลือกให้อัตโนมัติ** แม้มีตัวเดียว ต้องแสดงในตัวเลือกเดิมของหน้า (select ต่อไฟล์ในหน้าตั้งหนี้, `templateChoiceHtml` ในหน้า REP, `renderPick` ในหน้าย้ายทะเบียนเดิม) ด้วย `borrowLabel`
- เมื่อผู้ใช้เลือกแม่แบบยืม ให้ `adoptTemplate` (ใช้ชื่อแม่แบบของทะเบียนนี้เป็น `ownNames`) แล้วโหลด `ar.templates.list` ของทะเบียนนี้ใหม่ และใช้แม่แบบที่คัดลอกมาแบบเดียวกับการเลือกแม่แบบของทะเบียนนี้ ถ้าบันทึกไม่สำเร็จให้ `toast` แจ้ง error และไม่ใช้แม่แบบนั้น

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** `tests/web/ar-borrow.test.js`

fake api: `const calls = []; const api = async (a, p) => { calls.push([a, p]); if (p.reg === 'OPD_LGO') throw new Error('x'); return { templates: [{ name: 'T-' + p.reg, payer: '', spec: { type: 'SETUP' } }] }; };`
- `'loadBorrowed asks every other OPD register, skips failures, tags the source'`: `loadBorrowed(api, 'OPD_OFC')` เรียก list ด้วย reg `OPD_UC`, `OPD_LGO`, `OPD_SSS`, `OPD_OTH` ตามลำดับ (ไม่มี `IPD` และ `OPD_OFC`) ผลมี 3 แม่แบบ (`from` = `OPD_UC`, `OPD_SSS`, `OPD_OTH`)
- `'loadBorrowed is empty for IPD'`: ผล `[]` และไม่มีการเรียก api
- `'adoptName keeps a free name, else adds the source, else a number, within the limit'`:
  ```js
  assert.equal(adoptName('ตั้งหนี้ OPD', [], 'OPD_UC'), 'ตั้งหนี้ OPD');
  assert.equal(adoptName('ตั้งหนี้ OPD', ['ตั้งหนี้ OPD'], 'OPD_UC'), 'ตั้งหนี้ OPD (OPD UC)');
  assert.equal(adoptName('ตั้งหนี้ OPD', ['ตั้งหนี้ OPD', 'ตั้งหนี้ OPD (OPD UC)'], 'OPD_UC'), 'ตั้งหนี้ OPD (OPD UC) 2');
  const long = 'ก'.repeat(60);
  const n = adoptName(long, [long], 'OPD_UC');
  assert.ok(n.length <= 60 && n.endsWith(' (OPD UC)'));
  ```
- `'adoptTemplate saves a copy into this register and drops the source tag'`: `adoptTemplate(api2, 'OPD_OFC', { name: 'A', payer: 'จ่ายตรง', spec: { type: 'REP' }, from: 'OPD_UC' }, ['A'])` เรียก `ar.templates.save` ด้วย `{ reg: 'OPD_OFC', name: 'A (OPD UC)', payer: 'จ่ายตรง', spec: { type: 'REP' } }` ผลไม่มี key `from` และ `name === 'A (OPD UC)'`
- `'borrowLabel names the source register'`: `borrowLabel({ name: 'A', from: 'OPD_SSS' }) === 'A (จากทะเบียน OPD ประกันสังคม)'`
- `'the three OPD file pages offer borrowed templates'` (ตรวจซอร์ส): ทั้ง `ar-opd-setup.js`, `ar-opd-rep.js`, `ar-opd-migrate.js` import จาก `'../ar/borrow.js'` และเรียก `loadBorrowed(`, `adoptTemplate(`, `borrowLabel(`

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/ar-borrow.test.js`
Expected: FAIL ("Cannot find module …/borrow.js")

- [ ] **Step 3: เขียน `web/js/ar/borrow.js` แล้วต่อเข้าทั้งสามหน้า** ตามกติกาข้างบน (หน้าตั้งหนี้: ไฟล์ที่ `fileCandidates` ของทะเบียนนี้ว่างให้ใช้ `fileCandidates(model, st.borrowed, TYPES)` และอย่าส่งให้ `autoCandidate` / หน้า REP: เมื่อ `cands` ว่างให้แสดง `templateChoiceHtml` ของแม่แบบยืมแม้มีตัวเดียว / หน้าย้ายทะเบียนเดิม: เมื่อ `m.candidates` ว่างให้ใช้ `matchTypedTemplate(rows, st.borrowed, 'MIGRATE')` แล้วเรียก `renderPick`)

- [ ] **Step 4: รันให้ผ่าน แล้วรันทั้งชุด**

Run: `node --test tests/web/ar-borrow.test.js` แล้วรัน `npm test`
Expected: ผ่านทั้งหมด

- [ ] **Step 5: Commit**

```bash
git add web/js/ar/borrow.js web/js/views/ar-opd-setup.js web/js/views/ar-opd-rep.js web/js/views/ar-opd-migrate.js tests/web/ar-borrow.test.js
git commit -m "feat(ar): an OPD register can take a column template from another OPD register"
```

---

### Task 6: ข้อมูลทดลอง dev server คู่มือ และ README

**Files:**
- Modify: `scripts/dev-data.mjs`, `scripts/dev-server.mjs`
- Modify: `docs/setup/12-AR-ทะเบียนลูกหนี้.md`, `README.md`
- Test: `tests/web/dev-data-ar.test.js`

**Interfaces:**
- Consumes: Task 1–5 ทั้งหมด (`ar.mapping.save` ต้องผ่านกฎ Task 2)
- Produces (`scripts/dev-data.mjs`):
  - `export const AR_OPD_OTHER_DEV_RIGHTS = { OPD_OFC: [...], OPD_LGO: [...], OPD_SSS: [...], OPD_OTH: [...] }` แต่ละรายการเป็น `[right, group, ar_account, rev_account]` 2–3 สิทธิสังเคราะห์ต่อทะเบียน ชื่อไม่ซ้ำกับ `AR_OPD_DEV_RIGHTS` และไม่ซ้ำข้ามทะเบียน
  - `makeArOpdDev({ today, seed, n, rights = AR_OPD_DEV_RIGHTS, cr = true, title = 'ทะเบียนคุมลูกหนี้ผู้ป่วยนอก UC (ข้อมูลทดลอง)' })`: `cr: false` ไม่สร้างแถว CR และ MAPPING ไม่มีชื่อสิทธิ CR เมื่อใช้ค่าตั้งต้น ผลต้องเหมือนเดิมทุกค่า
  - `arOpdDevModel(dev, sheetName = AR_OPD_DEV_REG_SHEET)`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/web/dev-data-ar.test.js`
- `'OPD other dev rights: four registers, no right shared with OPD UC or another register'`: รวมชื่อสิทธิของ `AR_OPD_OTHER_DEV_RIGHTS` ทุกทะเบียนกับชื่อใน MAPPING ของ `makeArOpdDev()` แล้วไม่มีชื่อซ้ำ และ keys เป็น `['OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']`
- `'OPD dev data defaults are unchanged'`: `JSON.stringify(makeArOpdDev({ today: '2026-12-15' }))` เท่ากับ `JSON.stringify(makeArOpdDev({ today: '2026-12-15', rights: undefined }))` และ `cr: false` ทำให้ไม่มีแถวที่สิทธิเป็น `AR_DEV_CR_RIGHT`
- `'OFC dev data: synthetic ids only, no 13-digit number'`: ตามแบบเทสต์ `'OPD dev data: synthetic ids only, no 13-digit number'` ของเดิม โดยใช้ `rights: AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC, cr: false`
- `'OFC dev data: through the real MIGRATE actions the compare differs by 0.00 in every group'`: ทำตามเทสต์ OPD เดิม (ประมาณบรรทัด 142) แต่ใช้ `reg: 'OPD_OFC'`, MAPPING จาก OFC dev data และ props ที่ติดตั้งทั้ง `AR_OPD_UC_SPREADSHEET_ID` และ `AR_OPD_OFC_SPREADSHEET_ID` หลังบันทึก MAPPING ของ OPD UC แล้ว (เพื่อให้กฎ Task 2 ทำงานจริง)

- [ ] **Step 2: รันให้เห็นว่าล้ม**

Run: `node --test tests/web/dev-data-ar.test.js`
Expected: FAIL (`AR_OPD_OTHER_DEV_RIGHTS` ไม่มี)

- [ ] **Step 3: ลงมือ**
- `dev-data.mjs`: ตาม Interfaces
- `dev-server.mjs`: ต่อจากบล็อก OPD UC ให้ (1) ตั้ง Script Property ของทั้ง 4 ทะเบียนใน fake props ถ้า dev server ยังไม่ได้ตั้ง (ดูว่าบล็อก UC ทำอย่างไร) (2) บันทึก MAPPING ของทั้ง 4 ทะเบียนจาก `AR_OPD_OTHER_DEV_RIGHTS` (3) ย้ายทะเบียนเดิมสังเคราะห์ของ `OPD_OFC` (`seed: 31, n: 150, cr: false`) ผ่าน action จริง **โดยไม่บันทึกแม่แบบ MIGRATE ให้ OFC** เพื่อให้หน้าเว็บแสดงการยืมแม่แบบจาก OPD UC ได้ (4) log `AR OPD OFC dev data: ${cases} visits` หรือ `AR OPD OFC dev data failed (${code})`
- คู่มือ 12: เพิ่มหัวข้อ `## ทะเบียน OPD สิทธิอื่น (จ่ายตรง อปท. ประกันสังคม และอื่น ๆ)` ต่อจากหัวข้อ OPD UC ครอบคลุมตาม spec ข้อ 6.6 คือ รัน `setup` ใหม่, MAPPING ต่อทะเบียนและกฎสิทธิไม่ซ้ำ (ข้อความ CONFLICT ที่จะเห็น), แถบเลือกทะเบียน, ใช้แม่แบบจากทะเบียนอื่น, ย้ายทะเบียนเดิมทีละทะเบียน, ลงผลด้วยมือรายตัวและนำเข้าผลที่ลงมือเป็นไฟล์ผ่านแม่แบบ REP (ตัวอย่างคอลัมน์ HN วันที่ เวลา หรือ VN, ยอดชดเชย, งวด), และวิธีอ่านกล่อง "ไม่อยู่ในทะเบียน OPD ใดเลย" แก้บรรทัดแรกของคู่มือเป็น `# 12 ทะเบียนลูกหนี้ค่ารักษาพยาบาลใน IRC: IPD และ OPD ทุกสิทธิ (แทน Google Sheet เดิม)`
- README: บรรทัดคู่มือ 12 เป็น `[12 ทะเบียนลูกหนี้ค่ารักษาพยาบาลใน IRC (IPD และ OPD ทุกสิทธิ)](docs/setup/12-AR-ทะเบียนลูกหนี้.md)`

- [ ] **Step 4: รันให้ผ่าน รันทั้งชุด และลองเปิด dev server**

Run: `node --test tests/web/dev-data-ar.test.js` แล้วรัน `npm test`
Expected: ผ่านทั้งหมด

Run: `PORT=5191 node scripts/dev-server.mjs` (รันเบื้องหลัง แล้วหยุดด้วย PID ของตัวเองหลังตรวจ)
Expected: log มี `AR OPD OFC dev data: ` ตามด้วยจำนวนครั้งบริการ และไม่มีคำว่า `failed`

- [ ] **Step 5: Commit**

```bash
git add scripts/dev-data.mjs scripts/dev-server.mjs "docs/setup/12-AR-ทะเบียนลูกหนี้.md" README.md tests/web/dev-data-ar.test.js
git commit -m "feat(ar): OPD other dev data, setup guide and README"
```
