# นำเข้าข้อมูลตั้งหนี้ OPD ทั้ง 5 ทะเบียนในครั้งเดียว Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** หน้าเดียว `#/ar/OPD/setup` ที่รับไฟล์ตั้งหนี้ HOSxP (และไฟล์ CR) ครั้งเดียว แบ่งแถวเข้า 5 ทะเบียน OPD ตาม MAPPING แล้วนำเข้าทุกทะเบียนด้วยปุ่มเดียว พร้อมเมนู OPD ชุดเดียวและแถบเลือกทะเบียน 5 ปุ่ม

**Architecture:** ไม่แก้ backend ทุกอย่างอยู่ในเบราว์เซอร์: `opd-split.js` แบ่งแถวด้วย `combineOpdSetup` เดิมทีละทะเบียน, `opd-all-run.js` วน `runArImport`/`commitArImport` เดิมทีละทะเบียนและเก็บสถานะต่อทะเบียน, `setup-files.js` คือส่วนเลือกไฟล์และแม่แบบที่แยกออกมาจากหน้าตั้งหนี้แยกทะเบียนเพื่อให้สองหน้าใช้ร่วมกัน และ view ใหม่ `ar-opd-setup-all.js` ประกอบทั้งหมด

**Tech Stack:** ES modules ไม่มี build step (`web/js`), `node --test` (`npm test`), dev server `npm run dev` (`http://127.0.0.1:5173/`, ผู้ใช้ `admin` PIN `123456`)

**Spec:** `docs/superpowers/specs/2026-12-21-irc-ar-opd-setup-all-design.md` (อ่านคู่กับ R2 `2026-12-18-irc-ar-opd-uc-design.md` และ R3 `2026-12-21-irc-ar-opd-other-design.md`)

## Global Constraints

- ทำงานใน worktree `C:/Projects/irc-ar-opd-setup-all` (branch `irc-ar-opd-setup-all`) เท่านั้น ห้ามแก้หรือ checkout ในโฟลเดอร์หลัก `C:/Projects/Intelligence Revenue Center` ห้าม push
- ไม่แก้ `gas/src` เลย
- ข้อมูลผู้ป่วย: fixture และ dev data เป็นข้อมูลสังเคราะห์ (HN ขึ้นต้น `99`) ห้ามมีเลข 13 หลัก ห้ามเปิด อ่าน glob หรือ grep `data-private/` และโฟลเดอร์ระบบเดิม (`Super-ERP-main (2)`, `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `IP-Dashboard-main`, `Medical-Receivable-Management-System-main`) HTML ที่สร้างห้ามแสดง HN, VN หรือชื่อผู้ป่วย
- ลำดับทะเบียนทุกที่: `OPD_UC, OPD_OFC, OPD_LGO, OPD_SSS, OPD_OTH` (`OPD_REGS`)
- ไฟล์แถว CR ใช้กับ `OPD_UC` เท่านั้น
- หน้าตั้งหนี้แยกทะเบียน (`#/ar/<reg>/setup`) ต้องทำงานเหมือนเดิมทุกอย่าง
- ข้อความบนหน้าจอเป็นภาษาไทย ค่าที่ไม่ใช่ข้อความคงที่ต้องผ่าน html`` เพื่อ escape
- `npm test` ต้องผ่านทั้งชุดทุก task (ก่อนเริ่ม: 1308 เทสต์ผ่าน)
- ทุก commit ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- PR #25 (ยังเปิด) แก้ `web/js/nav.js` และ `tests/web/nav.test.js` ด้วย ตอนรวม main ทีหลังต้องแก้ conflict ให้ได้ทั้งสองอย่าง

## Review Focus

1. ไฟล์ที่ไม่มีแถวของสิทธิใดในทะเบียน OPD เลย (เช่น วางไฟล์ IPD ผิด) ต้องไม่เรียก `ar.import.begin` สักครั้ง และหน้าแสดง `NO_ROWS_MSG` (Task 4)
2. ชื่อสิทธิในไฟล์ที่ต่างจาก MAPPING แค่ช่องว่าง (`'UC  ใน   จังหวัด'` กับ `'UC ใน จังหวัด'`) ต้องเข้าทะเบียนเดียวกัน (Task 3)
3. คำตอบ `ar.mappings` ที่มีคีย์ที่ไม่ใช่ทะเบียน OPD (`IPD`, `__proto__`, คีย์มั่ว) หรือค่าที่ไม่ใช่ array ต้องถูกข้าม ไม่กลายเป็นปลายทาง (Task 3)
4. การนำเข้าที่ stage ไว้หายก่อนกดนำเข้า (เกิน 10 นาทีแล้วผู้อื่นเริ่มนำเข้าทะเบียนนั้น `commit` ได้ `INVALID_INPUT` "ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่") ต้องเป็น `commit-failed` ของทะเบียนนั้นเท่านั้น ทะเบียนที่ `done` แล้วคงเดิม และลองซ้ำ stage ใหม่เฉพาะทะเบียนนั้น (Task 4)
5. มีไฟล์ CR แต่ทะเบียน UC ไม่ได้ถูกนำเข้าในรอบนี้ (ยังไม่ติดตั้ง ไม่มีแถว ทะเบียนว่างที่ไม่ได้ติ๊ก หรือ stage ล้ม) ต้องมีคำเตือนว่าไฟล์ CR ไม่ได้ถูกใช้ (Task 6)

---

### Task 1: เมนู OPD ชุดเดียว

**Files:**
- Modify: `web/js/nav.js`
- Test: `tests/web/nav.test.js`

**Interfaces:**
- Produces: รายการเมนู AR ตามตารางด้านล่าง และ `menuHashFor(hash: string): string`

แถว "ลูกหนี้ OPD" (ทุกรายการ `sub: AR_SUB_OPD` ไม่มี `section`):

| label | short | href | cap | icon |
|---|---|---|---|---|
| `ทะเบียน OPD` | `ทะเบียนลูกหนี้` | `#/ar/OPD_UC/cases` | view.individual | list-checks |
| `นำเข้าตั้งหนี้ OPD` | `นำเข้าข้อมูลตั้งหนี้` | `#/ar/OPD/setup` | ar.import | upload |
| `นำเข้า REP OPD` | `นำเข้า REP` | `#/ar/OPD_UC/rep` | ar.import | file-check |
| `รับเงิน OPD` | `รับเงิน` | `#/ar/OPD_UC/receipts` | view.reports | receipt |
| `รายงาน OPD` | `รายงานลูกหนี้` | `#/ar/OPD_UC/reports` | view.reports | line-chart |

แถว "การตั้งค่าลูกหนี้": `ตั้งค่าลูกหนี้ IPD` (เดิม) และ `{ label: 'ตั้งค่าลูกหนี้ OPD', short: 'ผู้ป่วยนอก (OPD)', sub: AR_SUB_SET, href: '#/ar/OPD_UC/settings', cap: 'admin', icon: 'settings' }`

หมายเหตุ: spec ข้อ 6.1 เขียน label ของรายการตั้งหนี้ว่า "นำเข้าตั้งหนี้ OPD ทุกกลุ่ม" แผนนี้ใช้ `นำเข้าตั้งหนี้ OPD` เพราะหน้าตั้งหนี้แยกทะเบียนก็ถูกเทียบเข้ารายการนี้ (ชื่อบนแถบบอกตำแหน่งจะไม่ผิดบนหน้าแยกทะเบียน) และแก้ตาราง spec ให้ตรงใน step สุดท้ายของ task นี้

- [ ] **Step 1: แก้เทสต์ให้ล้ม** ใน `tests/web/nav.test.js`
  - `navFor: AR, CHART and INST each have a group of their own…`: แถว OPD เป็น `['ทะเบียนลูกหนี้', 'นำเข้าข้อมูลตั้งหนี้', 'นำเข้า REP', 'รับเงิน', 'รายงานลูกหนี้']` แถวตั้งค่าเป็น `['ผู้ป่วยใน (IPD)', 'ผู้ป่วยนอก (OPD)']` และ `pageTitleFor('#/ar/OPD_UC/settings', g)` ได้ title `'ตั้งค่าลูกหนี้ OPD'`
  - `menu markup: on an AR page only the AR row holding that page opens`: เพิ่มกรณี `['#/ar/OPD/setup', 'ลูกหนี้ OPD']`, `['#/ar/OPD_SSS/setup', 'ลูกหนี้ OPD']`, `['#/ar/OPD_UC/setup', 'ลูกหนี้ OPD']`
  - `AR module: IPD, OPD UC and OPD other items with caps`: เปลี่ยนชื่อเป็น `AR module: IPD, one OPD block and settings items with caps` รายการ OPD เป็น 5 รายการตามตาราง และตั้งค่าเป็น `#/ar/IPD/settings`, `#/ar/OPD_UC/settings` (ไม่มี `#/ar/OPD_OFC/...` ใดเลย)
  - แทน `menuHashFor folds the OPD other registers onto OPD_OFC` ด้วย:
    ```js
    test('menuHashFor folds every OPD register onto the one OPD block', () => {
      for (const r of ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']) assert.equal(menuHashFor(`#/ar/${r}/setup`), '#/ar/OPD/setup');
      assert.equal(menuHashFor('#/ar/OPD_LGO/setup?x=1'), '#/ar/OPD/setup?x=1');
      assert.equal(menuHashFor('#/ar/OPD_SSS/cases'), '#/ar/OPD_UC/cases');
      assert.equal(menuHashFor('#/ar/OPD_LGO/reports?x=1'), '#/ar/OPD_UC/reports?x=1');
      assert.equal(menuHashFor('#/ar/OPD_OTH/settings'), '#/ar/OPD_UC/settings');
      assert.equal(menuHashFor('#/ar/OPD_OFC/rep'), '#/ar/OPD_UC/rep');
      assert.equal(menuHashFor('#/ar/settings'), '#/ar/IPD/settings');
      for (const h of ['#/ar/OPD_UC/cases', '#/ar/OPD/setup', '#/ar/IPD/setup', '#/ar/OPD_UC/setupx', '#/ar/settingsx', '#/dmis', '#/']) assert.equal(menuHashFor(h), h);
      assert.equal(menuHashFor(undefined), '');
    });
    ```
  - `an OPD other page names and marks its menu item`: title ของ `menuHashFor('#/ar/OPD_OTH/settings')` เป็น `'ตั้งค่าลูกหนี้ OPD'`, หน้า `#/ar/OPD_SSS/rep` ทำเครื่องหมาย `href="#/ar/OPD_UC/rep"`, หน้า `#/ar/OPD_LGO/setup` ทำเครื่องหมาย `href="#/ar/OPD/setup"` และ title ของ `#/ar/OPD/setup` เป็น `'นำเข้าตั้งหนี้ OPD'`
  - แทนสองเทสต์ section ของ AR (`navFor: the AR OPD row holds two register sections…` และ `menu markup: the AR OPD row draws one labelled group per section…`) ด้วย:
    - `AR items have no section` (ทุกรายการ `#/ar…` ไม่มีคีย์ `section`)
    - `menu sections still draw for a module that uses them`: ใช้โมดูลสังเคราะห์ `navFor(ADMIN, {}, [mod])` โดย `mod = { code: 'X', title: 'ทดสอบ', desc: '', icon: 'list-checks', group: 'ภาพรวม', live: true, routes: { dashboard: '#/x' }, sub: { label: 'ทดสอบ', icon: 'list-checks' }, section: { dashboard: 'หัวข้อ ก' }, extra: [{ label: 'ข้อ หนึ่ง', short: 'หนึ่ง', section: 'หัวข้อ ก', href: '#/x/1', cap: 'view.summary', icon: 'list-checks' }, { label: 'ข้อ สอง', short: 'สอง', section: 'หัวข้อ ข', href: '#/x/2', cap: 'view.summary', icon: 'list-checks' }] }` แล้วตรวจ markup ของ `menuHtmlFor(groups, '#/x/2', '')` ด้วย regex เดิมของ `sub-sec` ได้ `[['หัวข้อ ก', 'หัวข้อ ก'], ['หัวข้อ ข', 'หัวข้อ ข']]`, มี `aria-current="page"` 1 ครั้งที่ `href="#/x/2"` และ `menuHtmlFor(groups, '#/', 'ข้อ สอง')` ไม่มี `sub-sec|sub-head`

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/nav.test.js` ต้อง FAIL ที่เทสต์ที่แก้

- [ ] **Step 3: แก้ `web/js/nav.js`** — แทน 10 รายการ OPD และ 3 รายการตั้งค่าด้วยตารางข้างบน ลบ `AR_OPD_UC`, `AR_OPD_OFC` และคอมเมนต์ที่อ้างถึงหัวข้อของ OPD (คงคำอธิบายกลไก `section` ไว้) แทน `menuHashFor` ด้วย:
  ```js
  // Every OPD register shares one menu block: setup pages are matched as the all-registers setup page, other pages as the
  // OPD_UC page; the old #/ar/settings path is the IPD settings page, so it opens the settings row, not the IPD row.
  export const menuHashFor = (hash) => (typeof hash === 'string'
    ? hash.replace(/^#\/ar\/OPD_(?:UC|OFC|LGO|SSS|OTH)\/setup(?=$|\?)/, '#/ar/OPD/setup')
      .replace(/^#\/ar\/OPD_(?:OFC|LGO|SSS|OTH)\//, '#/ar/OPD_UC/')
      .replace(/^#\/ar\/settings(?=$|\?)/, '#/ar/IPD/settings') : '');
  ```

- [ ] **Step 4: รันเทสต์** — `node --test tests/web/nav.test.js` แล้ว `npm test` ต้องผ่านทั้งหมด

- [ ] **Step 5: แก้ spec** — ตารางข้อ 6.1 ของ spec เปลี่ยน label ของรายการตั้งหนี้เป็น `นำเข้าตั้งหนี้ OPD`

- [ ] **Step 6: Commit**
  ```bash
  git add web/js/nav.js tests/web/nav.test.js docs/superpowers/specs/2026-12-21-irc-ar-opd-setup-all-design.md
  git commit -m "feat(nav): one OPD menu block; setup opens the all-registers page"
  ```

### Task 2: แถบเลือกทะเบียน 5 ปุ่มและปุ่ม "ทุกกลุ่ม"

**Files:**
- Modify: `web/js/ar/registers.js`
- Test: `tests/web/ar-registers.test.js`

**Interfaces:**
- Produces: `regTabsHtml(reg: string, page: string): Html|''`
  - `reg` ใน `OPD_REGS` และ `page` ใน `['cases','setup','rep','receipts','reports','settings']` → ลิงก์ 5 ปุ่ม `#/ar/<r>/<page>` ตามลำดับ `OPD_REGS` ข้อความ `UC`, `จ่ายตรง`, `อปท./กทม./ขสมก.`, `ประกันสังคม`, `อื่น ๆ` ถ้า `page === 'setup'` มีปุ่ม `ทุกกลุ่ม` (`#/ar/OPD/setup`) นำหน้า
  - `reg === 'OPD'` และ `page === 'setup'` → แถบเดียวกัน โดย `ทุกกลุ่ม` เป็นปุ่มปัจจุบัน
  - อื่น ๆ → `''`
  - ปุ่มปัจจุบัน `class="btn btn-primary"` + `aria-current="page"` ปุ่มอื่น `class="btn"` และ `<nav class="filters ar-reg-tabs" aria-label="เลือกทะเบียน OPD">`
- ลบ `OPD_OTHER_REGS` (ไม่มีที่ใช้แล้ว)

- [ ] **Step 1: แก้เทสต์ให้ล้ม**
  - `OPD_REGS and OPD_OTHER_REGS` → เหลือเฉพาะ `OPD_REGS` และ assert ว่า `registers.js` ไม่ export `OPD_OTHER_REGS` (`import * as R` แล้ว `assert.equal(R.OPD_OTHER_REGS, undefined)`) และลบออกจาก import บรรทัดบน
  - แทนสองเทสต์ `regTabsHtml` เดิมด้วย:
    ```js
    test('regTabsHtml: five register links on every OPD page, the current one marked', () => {
      const s = String(regTabsHtml('OPD_SSS', 'rep'));
      const at = ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH'].map((r) => s.indexOf(`href="#/ar/${r}/rep"`));
      assert.ok(at.every((n) => n >= 0) && at.every((n, i) => i === 0 || n > at[i - 1]));
      assert.equal(s.split('aria-current="page"').length - 1, 1);
      assert.match(s, /href="#\/ar\/OPD_SSS\/rep" aria-current="page"/);
      assert.ok(!s.includes('#/ar/OPD/setup'));
      assert.match(s, /aria-label="เลือกทะเบียน OPD"/);
      assert.match(String(regTabsHtml('OPD_UC', 'cases')), /href="#\/ar\/OPD_UC\/cases" aria-current="page">UC</);
    });
    test('regTabsHtml: setup pages lead with the all-registers link', () => {
      const one = String(regTabsHtml('OPD_LGO', 'setup'));
      assert.ok(one.indexOf('href="#/ar/OPD/setup"') < one.indexOf('href="#/ar/OPD_UC/setup"'));
      assert.match(one, /href="#\/ar\/OPD\/setup">ทุกกลุ่ม</);
      assert.match(one, /href="#\/ar\/OPD_LGO\/setup" aria-current="page"/);
      const all = String(regTabsHtml('OPD', 'setup'));
      assert.match(all, /href="#\/ar\/OPD\/setup" aria-current="page">ทุกกลุ่ม</);
      assert.equal(all.split('aria-current="page"').length - 1, 1);
      for (const r of ['OPD_UC', 'OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']) assert.ok(all.includes(`href="#/ar/${r}/setup"`), r);
    });
    test('regTabsHtml is empty elsewhere', () => {
      for (const [r, p] of [['IPD', 'cases'], ['OPD', 'cases'], ['OPD_OFC', 'bogus'], [undefined, 'cases'], ['__proto__', 'setup']]) assert.equal(String(regTabsHtml(r, p)), '', `${r} ${p}`);
    });
    ```
  - เทสต์ `every AR page shows the register tabs` คงเดิม

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/ar-registers.test.js` FAIL

- [ ] **Step 3: แก้ `regTabsHtml` และ `TAB_LABELS` (เพิ่ม `OPD_UC: 'UC'`)** ใน `web/js/ar/registers.js` ตาม Interfaces ใช้ `Object.prototype.hasOwnProperty`/`includes` แบบเดิม ไม่ใช้ `reg in obj`

- [ ] **Step 4: รันเทสต์** — ไฟล์นี้ผ่าน แล้ว `npm test` ผ่านทั้งหมด

- [ ] **Step 5: Commit**
  ```bash
  git add web/js/ar/registers.js tests/web/ar-registers.test.js
  git commit -m "feat(ar): register tabs on every OPD page, with an all-registers link on setup"
  ```

### Task 3: แบ่งแถวตามเจ้าของสิทธิ

**Files:**
- Create: `web/js/ar/opd-split.js`
- Test: `tests/web/ar-opd-split.test.js`

**Interfaces:**
- Consumes: `combineOpdSetup({ setupFiles, crFiles }, mappingRows)` จาก `opd-map.js` (แถวมี `key`, `right_name`, `gross`, `cr`; ผลมี `rows, skippedRights: [{ right, n }], stats, winners, crAmbiguousRows, crNotFoundRows`), `OPD_REGS`, `normRight` จาก `registers.js`
- Produces:
  - `rightOwnership(data: { regs }): { regs: string[], owner: Map<string, string>, multi: Map<string, string[]> }`
    - `regs`: ทะเบียนใน `OPD_REGS` ที่ `data.regs[reg]` เป็น array (เรียงตาม `OPD_REGS`) คีย์อื่นและค่าที่ไม่ใช่ array ถูกข้าม
    - `owner`: `normRight(name)` → ทะเบียนเดียวที่มีชื่อนั้น, `multi`: `normRight(name)` → ทะเบียนทั้งหมดที่มีชื่อนั้น (มากกว่าหนึ่ง เรียงตาม `OPD_REGS`)
  - `splitOpdSetup({ setupFiles, crFiles }, data): Split`
    ```
    Split = {
      byReg: { [reg]: rows[] },              // ทุกทะเบียนใน rightOwnership(data).regs ([] เมื่อไม่มีแถว)
      noOwner: [{ right, n }],               // สิทธิที่ไม่มีทะเบียนใดเลย เรียง n มากไปน้อยแล้วชื่อ
      multiOwner: [{ right, regs, n }],      // สิทธิที่อยู่หลายทะเบียน (ไม่นำเข้า)
      multiRightVisits: number,              // คีย์ครั้งบริการที่อยู่ในแถวของมากกว่าหนึ่งทะเบียน
      stats: { dupAcross, dupWithin, zero, negative, dupCrFiles, crDupAcross, crOverGross, crNegative, crAmbiguous, crNotFound },
      winners: [{ name, n }],
      crAmbiguousRows, crNotFoundRows,       // ของรอบ UC
    }
    ```

ขั้นตอนคิด (spec ข้อ 6.4):
1. รอบของแต่ละทะเบียน R ใน `regs`: `combineOpdSetup({ setupFiles, crFiles: R === 'OPD_UC' ? crFiles : [] }, ชื่อที่ owner เป็น R แปลงเป็น [{ right_name }])` → `byReg[R] = out.rows`
2. รอบรวม: `combineOpdSetup({ setupFiles, crFiles: [] }, ทุกชื่อใน owner)` → `skippedRights` แบ่งเป็น `noOwner` (ไม่อยู่ใน `multi`) และ `multiOwner` (อยู่ใน `multi`, `regs` จาก `multi`) ค่า `dupAcross` และ `winners` เอาจากรอบนี้ครั้งเดียว
3. `dupWithin`, `zero`, `negative` รวมจากรอบของทุกทะเบียน ค่า CR ทั้งหมด (`dupCrFiles`, `crDupAcross`, `crOverGross`, `crNegative`, `crAmbiguous`, `crNotFound`, `crAmbiguousRows`, `crNotFoundRows`) เอาจากรอบ `OPD_UC` (ไม่มีรอบ UC → 0 และ `[]`)

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/web/ar-opd-split.test.js` ใช้ตัวสร้างแถวแบบเดียวกับ `tests/web/ar-opd-map.test.js` (`S(hn, time, right, gross)` คีย์ `${hn}|2026-11-05|${time}`) และ `data = { regs: { OPD_UC: ['UC ใน จังหวัด', 'กองทุนย่อยCENTRAL REIMBURSE'], OPD_OFC: ['จ่ายตรง', 'กองทุนย่อยCENTRAL REIMBURSE'], OPD_SSS: ['ประกันสังคม'], OPD_LGO: [], IPD: ['UC ใน จังหวัด'], __proto__x: ['จ่ายตรง'], OPD_OTH: 'x' } }` (OPD_OTH ไม่ใช่ array → ไม่ติดตั้ง) เทสต์:
  - `rightOwnership skips non-OPD keys and non-arrays; a name in two registers is multi` — `regs` = `['OPD_UC','OPD_OFC','OPD_LGO','OPD_SSS']`, `owner.get('จ่ายตรง') === 'OPD_OFC'`, `owner.has('กองทุนย่อยCENTRAL REIMBURSE') === false`, `multi.get('กองทุนย่อยCENTRAL REIMBURSE')` = `['OPD_UC','OPD_OFC']`, IPD ไม่เป็นเจ้าของอะไร
  - `each register gets exactly what combineOpdSetup gives it with its own rights` — `byReg.OPD_OFC` deepEqual `combineOpdSetup({ setupFiles, crFiles: [] }, [{ right_name: 'จ่ายตรง' }]).rows` และ `byReg.OPD_UC` deepEqual ของ UC พร้อม `crFiles`; `byReg.OPD_LGO` = `[]`; ไม่มีคีย์ `OPD_OTH`, `IPD`
  - `a right whose spacing differs from MAPPING still goes to its register` — แถวสิทธิ `'UC  ใน   จังหวัด'` อยู่ใน `byReg.OPD_UC`
  - `rights no register has, and rights several have, are not imported` — แถวสิทธิ `'ชำระเงินเอง'` ×2 และ `'กองทุนย่อยCENTRAL REIMBURSE'` ×1 → `noOwner` = `[{ right: 'ชำระเงินเอง', n: 2 }]`, `multiOwner` = `[{ right: 'กองทุนย่อยCENTRAL REIMBURSE', regs: ['OPD_UC','OPD_OFC'], n: 1 }]` และไม่มีแถวนี้ใน `byReg` ใดเลย
  - `CR goes to OPD_UC only; a visit with two rights is counted once` — ไฟล์เดียวมี `S('990001','0830','UC ใน จังหวัด',1000)` และ `S('990001','0830','จ่ายตรง',300)` ไฟล์ CR มีแถว `{ hn: '990001', ymd: '2026-11-05', hhmm: '0830', amount: 100 }` → แถว UC มี `cr: 100`, แถว OFC มี `cr: 0` (ทุกแถวนอก UC `cr === 0`), `multiRightVisits === 1`, `stats.dupWithin === 0`
  - `file-level counts once, row counts summed, CR counts from the UC run` — สองไฟล์ที่ซ้ำคีย์หนึ่งคีย์ของ OFC → `stats.dupAcross === 1` (ไม่ใช่ 4), `winners` มี 1 รายการ; แถวยอด 0 หนึ่งแถวใน UC และหนึ่งแถวใน SSS → `stats.zero === 2`; แถว CR ของครั้งบริการ OFC (เวลาครบ) → `stats.crNotFound === 1` และ `crNotFoundRows` มีไฟล์นั้น
  - `no OPD_UC: CR counts are zero` — `data` ไม่มี `OPD_UC` แต่มี crFiles → ค่า CR ใน `stats` เป็น 0 และ `crAmbiguousRows`/`crNotFoundRows` เป็น `[]`

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/ar-opd-split.test.js` FAIL (module not found)

- [ ] **Step 3: เขียน `web/js/ar/opd-split.js`** ตาม Interfaces และขั้นตอนคิด ไม่มี DOM ไม่มี api

- [ ] **Step 4: รันเทสต์** — ไฟล์นี้ผ่าน แล้ว `npm test` ผ่านทั้งหมด

- [ ] **Step 5: Commit**
  ```bash
  git add web/js/ar/opd-split.js tests/web/ar-opd-split.test.js
  git commit -m "feat(ar): split one OPD setup file into the registers that own each right"
  ```

### Task 4: stage และนำเข้าทีละทะเบียน

**Files:**
- Create: `web/js/ar/opd-all-run.js`
- Modify: `web/js/ar/import-run.js` (ย้าย `commitPayload` มาที่นี่), `web/js/views/ar-setup.js` (import และ re-export `commitPayload` จาก `../ar/import-run.js` แทนการประกาศเอง)
- Test: `tests/web/ar-opd-all-run.test.js`

**Interfaces:**
- Consumes: `runArImport(api, { reg, kind, fileNames, rows }, { onProgress })` → `{ importId, preview }`, `commitArImport(api, payload)`, `Split` จาก Task 3, `OPD_REGS`
- Produces (`web/js/ar/import-run.js`): `commitPayload(reg, importId, selected: Set<number>, all: boolean)` พฤติกรรมเดิม
- Produces (`web/js/ar/opd-all-run.js`):
  ```
  Entry = { reg, rows, state, empty: boolean, include: boolean, importId: string|null, preview: object|null,
            result: object|null, error: string, selected: Set<number>, all: boolean }
  state ∈ 'not-installed' | 'no-mapping' | 'no-rows' | 'empty' | 'pending' | 'ready' | 'failed' | 'done' | 'commit-failed'
  ```
  - `planEntries(split, data, caseCounts: { [reg]: number|null }): Entry[]` — หนึ่งรายการต่อทะเบียนใน `OPD_REGS` ตามลำดับ `rows = split.byReg[reg] || []`, `empty = !(caseCounts[reg] > 0)` สถานะแรก: ไม่มี `data.regs[reg]` เป็น array → `not-installed`; array ว่าง → `no-mapping`; ไม่มีแถว → `no-rows`; `empty` → `empty`; ที่เหลือ `pending`
  - `stageEntries(api, entries, { fileNames, regs = null, onProgress = () => {} }): Promise<Entry[]>` — ทุกรายการที่ `state === 'pending'` (และอยู่ใน `regs` ถ้าให้มา) ตามลำดับ เรียก `runArImport(api, { reg, kind: 'SETUP', fileNames, rows })` สำเร็จ → `ready` พร้อม `importId`, `preview`, ล้าง `selected`/`all`; ล้ม → `failed` และ `error = e.message || 'ตรวจไฟล์ไม่สำเร็จ'` แล้วไปทะเบียนถัดไป `onProgress({ reg, n, of, sent, total })` (`n` เริ่ม 1 ในรายการที่ stage รอบนี้ `of` = จำนวนรายการนั้น)
  - `commitEntries(api, entries): Promise<Entry[]>` — ทุกรายการ `ready` ตามลำดับ เรียก `commitArImport(api, commitPayload(reg, importId, selected, all))` สำเร็จ → `done` และ `result`; ล้ม → `commit-failed` และ `error = e.message || 'นำเข้าไม่สำเร็จ'` แล้วไปต่อ
  - `cancelEntries(api, entries, regs = null): Promise<Entry[]>` — ทุกรายการ `ready` (ใน `regs` ถ้าให้มา) เรียก `ar.import.cancel { reg, importId }` ไม่สนใจ error แล้ว `importId = preview = null`, `state = empty && !include ? 'empty' : 'pending'`
  - `setInclude(entry, on: boolean): void` — ใช้กับรายการ `empty` เท่านั้น: `include = on`; `on` และ state `empty` → `pending`; ไม่ `on` และ state `pending` → `empty` (state `ready` ให้ผู้เรียก `cancelEntries` ต่อ)
  - `retryRegs(entries): string[]` — รายการ `failed`/`commit-failed` กลับเป็น `pending` ล้าง `importId`, `preview`, `error` คืนชื่อทะเบียนตามลำดับ
  - `missingEntries(entries): Entry[]` — รายการที่ `rows.length > 0` และ `state !== 'done'`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/web/ar-opd-all-run.test.js` ใช้ api ปลอมที่บันทึกการเรียก (`begin` คืน `{ importId: 'I-' + reg }`, `preview` คืน `{ total: n, counts: {} }`, `commit` คืน `{ created: 1 }`) error ที่ api ปลอมโยนให้ใส่ `code` ที่ไม่ retry (`CONFLICT` ตอน `begin`, `INVALID_INPUT` ตอน `commit`) เพราะ `stageEntries` ไม่ส่ง `sleep` เข้า `runArImport` เทสต์:
  - `planEntries gives one entry per OPD register in order, with its first state` — `data.regs` มี UC (มีแถว, cases 10), OFC (มีแถว, cases 0), LGO (array ว่าง), SSS (มี MAPPING ไม่มีแถว), ไม่มี OTH; `caseCounts.OPD_OFC = null` → states `['pending','empty','no-mapping','no-rows','not-installed']` และ OFC `empty === true`
  - `stageEntries stages pending entries in order and leaves the rest alone` — ลำดับ `ar.import.begin` เป็น reg ที่ pending ตามลำดับ, `onProgress` ได้ `n/of` ถูก, รายการ `empty` ไม่ถูกเรียก
  - `a register whose stage fails does not stop the others` — `begin` ของ OPD_OFC โยน `CONFLICT` 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่' → OFC `failed` พร้อมข้อความนั้น, SSS ยัง `ready`
  - `no rows anywhere: no begin call at all` (Review Focus 1) — ทุกรายการ `no-rows` → api ไม่ถูกเรียกเลย
  - `commitEntries commits ready entries with their own ticks and goes on after a failure` (Review Focus 4) — UC `selected = new Set([2, 0])` → payload `applyRows: [0, 2]`; OFC `all = true` → `applyAll: true`; `commit` ของ OFC โยน `INVALID_INPUT` 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่' → OFC `commit-failed`, SSS ยัง `done`; จากนั้น `retryRegs` คืน `['OPD_OFC']`, `stageEntries(..., { regs })` เรียก `begin` เฉพาะ OFC และ UC/SSS ยัง `done`
  - `setInclude and cancelEntries move an empty register in and out` — `empty` → `setInclude(on)` → `pending` → stage → `ready` → `setInclude(off)` + `cancelEntries(api, entries, ['OPD_OFC'])` → เรียก `ar.import.cancel { reg: 'OPD_OFC', importId: 'I-OPD_OFC' }` และกลับเป็น `empty`; cancel ที่โยน error ยังเปลี่ยนสถานะ
  - `missingEntries lists registers with rows that were not imported` — หลัง commit: `empty` ที่ไม่ติ๊กและ `commit-failed` อยู่ในรายการ, `done` และ `no-rows` ไม่อยู่
  - `commitPayload moved and still re-exported by the IPD setup view` — `(await import('../../web/js/views/ar-setup.js')).commitPayload === (await import('../../web/js/ar/import-run.js')).commitPayload` (ตั้ง `globalThis.location` ก่อน import เหมือนเทสต์ view อื่น)

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/ar-opd-all-run.test.js` FAIL

- [ ] **Step 3: ย้าย `commitPayload`** ไป `web/js/ar/import-run.js` และให้ `web/js/views/ar-setup.js` ใช้ `import { commitPayload } from '../ar/import-run.js'` กับ `export { commitPayload }` (เทสต์ `commitPayload` เดิมใน `ar-views1.test.js` ต้องผ่านโดยไม่แก้)

- [ ] **Step 4: เขียน `web/js/ar/opd-all-run.js`** ตาม Interfaces (แก้ Entry ในที่ และคืน array เดิม)

- [ ] **Step 5: รันเทสต์** — ไฟล์นี้ผ่าน แล้ว `npm test` ผ่านทั้งหมด

- [ ] **Step 6: Commit**
  ```bash
  git add web/js/ar/opd-all-run.js web/js/ar/import-run.js web/js/views/ar-setup.js tests/web/ar-opd-all-run.test.js
  git commit -m "feat(ar): stage and commit one setup import per OPD register, each with its own state"
  ```

### Task 5: แยกส่วนเลือกไฟล์และแม่แบบออกจากหน้าตั้งหนี้แยกทะเบียน

ย้ายโค้ด ไม่เปลี่ยนพฤติกรรมของหน้า `#/ar/<reg>/setup`

**Files:**
- Create: `web/js/ar/setup-files.js`
- Modify: `web/js/views/ar-opd-setup.js`
- Test: `tests/web/ar-opd-views.test.js`, `tests/web/ar-borrow.test.js`

**Interfaces:**
- Produces (`web/js/ar/setup-files.js`):
  - ย้ายมาจาก view (export ชื่อเดิม พฤติกรรมเดิม): `setupFilesHtml(files)`, `refreshAdopted(f, templates, types)`, `crTemplateOf(use)`
  - `packSetupFiles(ready: File[]): { setupFiles, crFiles }` — ของเดิมใน `check()`: แต่ละไฟล์เป็น `{ name, lastModified, rows: f.read.rows, template: crTemplateOf(f.use) }` แยกตาม `f.use.type`
  - `mountSetupFiles(box: Element, { api, reg, hint, msgEl, onChange = () => {}, beforeChange = async () => {} }): SetupFiles`
    - เขียนลงใน `box`: ช่องวางไฟล์ (`#s-drop`, `#s-file` ข้อความเดิม และบรรทัด `<p class="muted">${hint}</p>`), `#s-files`, `#s-mapbox`
    - `reg`: ทะเบียนที่อ่าน/บันทึกแม่แบบ SETUP/CR และยืมจากทะเบียน OPD อื่น (`ar.templates.list`, `ar.templates.save`, `loadBorrowed(api, reg)`, `adoptFresh(api, reg, c)`)
    - `msgEl`: บรรทัดข้อความของหน้า (ใช้แสดง "กำลังอ่านไฟล์...")
    - `beforeChange(kind: 'files' | 'template')`: รอก่อนไฟล์หรือแม่แบบของไฟล์เปลี่ยน (แทน `dropPending` เดิมใน `handleFiles`, `applyForm`, `pickTemplate`)
    - `onChange()`: เรียกหลังวาดรายการไฟล์ใหม่ และเมื่อ `busy()` เปลี่ยน
    - `SetupFiles = { files(): File[], ready(): File[], idle(): number, busy(): boolean, lock(on: boolean): void, clear(): void }` — `ready()` คือไฟล์ที่มี `read`, `idle()` จำนวนไฟล์ที่อ่านได้แต่ยังไม่มีแม่แบบ, `busy()` จริงระหว่างอ่านไฟล์หรือบันทึก/คัดลอกแม่แบบ, `lock(true)` ทำให้การวางไฟล์ การเลือกแม่แบบ และฟอร์มจับคอลัมน์ไม่ทำงาน (ใช้ตอนหน้ากำลังตรวจหรือนำเข้า), `clear()` ลืมไฟล์ ปิดฟอร์ม และล้าง `#s-files`
- `web/js/views/ar-opd-setup.js` คง export เดิมไว้ด้วยการ re-export: `export { setupFilesHtml, refreshAdopted, crTemplateOf } from '../ar/setup-files.js'` และ export `previewHtml(pv, selected, { idPrefix = 's-', heading = true } = {})` (id `${idPrefix}all`, `${idPrefix}conf`; `heading: false` ไม่มี `<h2>ตรวจก่อนนำเข้า</h2>`) ซึ่งค่าเริ่มต้นให้ HTML เหมือนเดิมทุกตัวอักษร

ย้ายจาก `mount` ของ view ไป `mountSetupFiles`: สถานะ `files, templates, borrowedP, ownFailed, mapIdx, src`, ฟังก์ชัน `renderFiles, closeMap, useFile, matchFile, offerBorrowed, handleFiles, renderMap, openMap, applyForm, pickTemplate` และ event ของ `#s-files`, `#s-file`, `#s-drop` ส่วนที่คงอยู่ใน view: `check, renderPreview, commit, loadHistory, refresh, resetImport, dropPending` และ `ar.meta`/`ar.mappings` โดย view ส่ง `beforeChange: async (kind) => { await dropPending(); if (kind === 'files') sumEl.innerHTML = ''; }` และ `hint` เป็นข้อความเดิม "ไฟล์ละไม่เกิน 25 MB ระบบอ่านไฟล์ในเบราว์เซอร์ แถวที่สิทธิไม่อยู่ใน MAPPING ของทะเบียนนี้จะไม่ถูกนำเข้า" view ใช้ `files.busy() || pageBusy` แทน `st.busy` เดิมในการปิดปุ่ม และเรียก `files.lock(pageBusy)` ทุกครั้งที่ `pageBusy` เปลี่ยน

- [ ] **Step 1: แก้เทสต์ให้ล้ม**
  - `tests/web/ar-borrow.test.js` `the three OPD file pages offer borrowed templates`: แทน `ar-opd-setup.js` ด้วย `../ar/setup-files.js` (อ่านจาก `web/js/ar/setup-files.js` ตรวจ `from './borrow.js'` และสามฟังก์ชันเดิม)
  - `tests/web/ar-opd-views.test.js` เพิ่ม:
    ```js
    test('the setup file list lives in setup-files.js; the setup page re-exports it and mounts it', async () => {
      const m = await import('../../web/js/ar/setup-files.js');
      assert.equal(setupFilesHtml, m.setupFilesHtml); assert.equal(crTemplateOf, m.crTemplateOf); assert.equal(refreshAdopted, m.refreshAdopted);
      const src = readFileSync(new URL('../../web/js/views/ar-opd-setup.js', import.meta.url), 'utf8');
      assert.ok(src.includes('mountSetupFiles(') && src.includes('packSetupFiles('));
      assert.ok(!src.includes('function handleFiles') && !src.includes('function renderMap'));
    });
    test('previewHtml: default ids and heading as before; a prefix and no heading for the all-registers page', async () => {
      const { previewHtml } = await import('../../web/js/views/ar-opd-setup.js');
      const pv = { total: 1, counts: { new: 1, same: 0, conflict: 1 }, byAccount: [], unmapped: [], conflicts: [{ i: 0, an: '2026-11-05 08:30', name: 'x', old: { setup: 1, cr: 0, right: 'A' }, new: { setup: 2, cr: 0, right: 'A' } }], conflictTotal: 1 };
      const d = previewHtml(pv, new Set());
      assert.match(d, /<h2>ตรวจก่อนนำเข้า<\/h2>/); assert.match(d, /id="s-all"/); assert.match(d, /id="s-conf"/);
      const p = previewHtml(pv, new Set(), { idPrefix: 's-OPD_UC-', heading: false });
      assert.doesNotMatch(p, /<h2>/); assert.match(p, /id="s-OPD_UC-all"/); assert.match(p, /id="s-OPD_UC-conf"/);
    });
    test('packSetupFiles splits ready files by type with the CR group', async () => {
      const { packSetupFiles } = await import('../../web/js/ar/setup-files.js');
      const f = (name, type, tplName) => ({ name, lastModified: 1, use: { type, name: tplName, spec: { a: 1 } }, read: { rows: [name] } });
      const out = packSetupFiles([f('a', 'SETUP', 'T'), f('b', 'CR', 'C'), f('c', 'CR', '')]);
      assert.deepEqual(out.setupFiles.map((x) => x.name), ['a']);
      assert.deepEqual(out.crFiles.map((x) => x.template), ['name:C', 'spec:{"a":1}']);
    });
    ```
  - เทสต์เดิมที่ import `opdConflictTableHtml, setupFilesHtml, crTemplateOf, refreshAdopted` จาก view และเทสต์ source `the OPD setup page asks ar.mappings…` ต้องผ่านโดยไม่แก้

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/ar-opd-views.test.js tests/web/ar-borrow.test.js` FAIL

- [ ] **Step 3: สร้าง `web/js/ar/setup-files.js` และแก้ `web/js/views/ar-opd-setup.js`** ตาม Interfaces (ย้ายโค้ด ไม่เขียนใหม่ เก็บคอมเมนต์เดิมไว้กับโค้ดที่ย้าย)

- [ ] **Step 4: รันเทสต์** — สองไฟล์ผ่าน แล้ว `npm test` ผ่านทั้งหมด

- [ ] **Step 5: ตรวจหน้าเดิมบน dev server** — `npm run dev` เข้า `admin`/`123456` เปิด `#/ar/OPD_UC/setup` แล้วทำครบ: วางไฟล์ตั้งหนี้ (ทำไฟล์สังเคราะห์ด้วยมือได้ หรือรอ Task 7) จับคอลัมน์แล้วบันทึกแม่แบบ เลือกแม่แบบจากทะเบียนอื่นที่ `#/ar/OPD_OFC/setup` (ยืมแม่แบบที่เพิ่งบันทึก) ตรวจสอบไฟล์ เห็นตารางตรวจ กดยกเลิก วางไฟล์ใหม่ระหว่างมีการนำเข้าค้าง (การนำเข้าเดิมต้องถูกยกเลิก) และนำเข้าจริงหนึ่งครั้ง พฤติกรรมต้องเหมือนก่อนแก้ ถ้าไม่ได้ตรวจขั้นนี้ ให้บอกในรายงานของ task

- [ ] **Step 6: Commit**
  ```bash
  git add web/js/ar/setup-files.js web/js/views/ar-opd-setup.js tests/web/ar-opd-views.test.js tests/web/ar-borrow.test.js
  git commit -m "refactor(ar): the OPD setup file list and column mapping move to setup-files.js"
  ```

### Task 6: หน้านำเข้าข้อมูลตั้งหนี้ OPD ทุกกลุ่ม

**Files:**
- Create: `web/js/views/ar-opd-setup-all.js`
- Modify: `web/js/app.js` (route), `web/js/ar/opd-forms.js` (ตัวเลือกของ `skippedRightsHtml` และ `crUnplacedHtml`)
- Test: `tests/web/ar-opd-setup-all.test.js`

**Interfaces:**
- Consumes: Task 2 `regTabsHtml('OPD', 'setup')`, Task 3 `splitOpdSetup` และ `rightOwnership`, Task 4 ทุกฟังก์ชันของ `opd-all-run.js`, Task 5 `mountSetupFiles`, `packSetupFiles`, `previewHtml`, และของเดิม `opdSetupWarnings`, `crUnplacedHtml`, `skippedRightsHtml`, `NO_ROWS_MSG`, `fmtNum`, `fmtBaht`, `fmtDateTimeBE`, `AR_REGS`
- Produces (`web/js/ar/opd-forms.js`, ค่าเริ่มต้นเหมือนเดิมทุกตัวอักษร):
  - `skippedRightsHtml(list, owners = null, { title = 'สิทธิไม่อยู่ในทะเบียนนี้ (ไม่นำเข้า)' } = {})`
  - `crUnplacedHtml(stats, ambiguousRows, notFoundRows, { notFoundWhy = 'ไม่มีในไฟล์ตั้งหนี้ที่เลือก หรือครั้งบริการนั้นเป็นสิทธิที่ไม่อยู่ในทะเบียนนี้' } = {})`
- Produces (`web/js/views/ar-opd-setup-all.js`, export เพื่อเทสต์):
  - `STATE_TEXT = { 'not-installed': 'ยังไม่ได้ติดตั้ง', 'no-mapping': 'ยังไม่มี MAPPING', 'no-rows': 'ไม่มีแถว', empty: 'ยังไม่มีข้อมูล (ยังไม่ได้ย้ายทะเบียนเดิม)', pending: 'รอตรวจ', ready: 'พร้อมนำเข้า', done: 'นำเข้าแล้ว' }` (`failed`, `commit-failed` แสดง `entry.error`)
  - `regSummaryHtml(entries): string` — ตารางหัว `ทะเบียน | ครั้ง | ใหม่ | ซ้ำยอดเท่าเดิม (ข้าม) | ขัดแย้ง | ยอดตั้งหนี้ (รายการใหม่) | สถานะ` หนึ่งแถวต่อ entry ชื่อทะเบียนใช้ `AR_REGS[reg].short` ครั้ง = `preview.total` ถ้ามี preview ไม่งั้น `rows.length` ตัวเลขอื่นเป็น `-` จนมี preview ยอดตั้งหนี้ = ผลรวม `preview.byAccount[].gross` entry ที่ `empty` และมีแถวมี `<label class="ar-check"><input type="checkbox" class="ar-inc" data-reg="${reg}" ${include ? checked : ''}> รวมทะเบียนนี้ด้วย</label>` และ `<div class="imp-warn">หลังนำเข้า จะย้ายทะเบียนเดิมเข้าทะเบียนนี้ไม่ได้อีก</div>`
  - `regDetailsHtml(entries): string` — ทุก entry `ready`: `<details${conflictTotal ? ' open' : ''}><summary>${short}</summary>${previewHtml(preview, selected, { idPrefix: `s-${reg}-`, heading: false })}</details>`
  - `commitLabel(entries): string` — N = จำนวน `ready`; ข้าม = entry ที่มีแถวและไม่ใช่ `ready`/`done` → `นำเข้า N ทะเบียน` หรือ `นำเข้า N ทะเบียน (ข้าม A, B)`
  - `resultHtml(entries): string` — หัว `<h2>สรุปผลการนำเข้า</h2>` ถ้า `missingEntries(entries)` ไม่ว่าง: `<div class="imp-warn" role="alert">นำเข้าไม่ครบ: A, B</div>` ตารางเฉพาะ entry `done`/`commit-failed`: สร้างใหม่ (`created`), แถว CR ใหม่ (`crCreated`), ซ้ำ (ข้าม) (`same`), ขัดแย้ง (`conflicts`), ปรับตามไฟล์ใหม่ (`applied`) หรือข้อความผิดพลาดเต็มแถว และ `พื้นที่เก็บข้อมูลของทะเบียน ‹short› ใกล้เต็ม` เมื่อ `result.capacityWarn`
  - `multiOwnerHtml(list): string` — ว่างเมื่อไม่มี; ไม่งั้น `imp-warn` หัว "สิทธิอยู่หลายทะเบียน (ไม่นำเข้า)" รายการ `‹right› · ‹n› ครั้ง · อยู่ใน ‹short›, ‹short›`
  - `multiRightVisitsHtml(n): string` — ว่างเมื่อ 0; ไม่งั้น `ครั้งบริการ ‹n› ครั้งมีหลายสิทธิในไฟล์ จึงถูกตั้งหนี้มากกว่าหนึ่งทะเบียน`
  - `crUnusedHtml(hasCr: boolean, entries): string` — มี CR และ entry ของ `OPD_UC` ไม่มี หรือ state ไม่ใช่ `ready`/`done` → `imp-warn` "ไม่ได้ใช้ไฟล์ CR เพราะทะเบียน UC ไม่ได้นำเข้าในรอบนี้" ไม่งั้นว่าง
  - `allHistoryHtml(list): string` — `list` เป็น `[{ reg, started_at, username, file_names, row_count, state }]` เรียง `started_at` ใหม่ก่อน แสดง 30 แถวแรก หัว `เมื่อ | ทะเบียน | ผู้นำเข้า | ไฟล์ | แถว | ผล` (ผลใช้ข้อความเดียวกับ `importHistoryHtml`) ไม่มีรายการ → `ยังไม่มีข้อมูล`
  - `mount(root, { params })`

ลำดับของ `mount` (spec ข้อ 6.3–6.6):
1. ไม่ login → `loginBox('#/ar/OPD/setup')`; ไม่มี `ar.import` → `note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้')`
2. หัวหน้า `pageHead({ eyebrow: 'ลูกหนี้ค่ารักษาพยาบาล', title: 'นำเข้าข้อมูลตั้งหนี้ OPD ทุกกลุ่ม' })` + `regTabsHtml('OPD', 'setup')` แล้วการ์ด: กล่องไฟล์, `#s-msg`, `#s-act` (ปุ่ม `#s-check` "ตรวจสอบไฟล์"), `#s-combine`, `#s-prog`, `#s-regs`, `#s-commit` (`#s-go`, `#s-cancel` "ยกเลิก"), `#s-sum`, `#s-retry` และการ์ดประวัติ `#s-hist`
3. `mountSetupFiles(box, { api, reg: 'OPD_UC', msgEl, hint: 'ไฟล์ละไม่เกิน 25 MB ระบบอ่านไฟล์ในเบราว์เซอร์ แล้วแบ่งแถวเข้าทะเบียน OPD ตามสิทธิใน MAPPING ของแต่ละทะเบียน ไฟล์แถว CR ใช้กับทะเบียน UC เท่านั้น', onChange: refresh, beforeChange: async (kind) => { await cancelEntries(api, entries); entries = []; render(); if (kind === 'files') sumEl.innerHTML = ''; } })`
4. โหลด `ar.mappings` → `data` (ล้ม → ข้อความ "โหลด MAPPING ของทะเบียน OPD ไม่สำเร็จ กรุณารีเฟรชหน้า" และปุ่มตรวจปิดตลอด) แล้ว `ar.meta { reg }` ของทุกทะเบียนใน `rightOwnership(data).regs` พร้อมกัน → `caseCounts[reg] = m.counts.cases` (ล้ม → `null`) และโหลดประวัติ: `ar.imports.list { reg }` ทีละทะเบียนที่ติดตั้ง (ล้ม → ข้าม) กรอง `kind === 'SETUP'` ใส่ `reg` แล้ว `allHistoryHtml`
5. ตรวจสอบไฟล์: ถ้า `data`/`caseCounts` ยังโหลดไม่เสร็จ → "กำลังโหลด MAPPING ของทะเบียน OPD กรุณารอสักครู่" `packs = packSetupFiles(files.ready())`, `split = splitOpdSetup(packs, data)` วาด `#s-combine` = `skippedRightsHtml(split.noOwner, new Map(), { title: 'สิทธิไม่อยู่ในทะเบียน OPD ใดเลย (ไม่นำเข้า)' })` + `multiOwnerHtml` + ไฟล์ที่ไม่ได้ใช้ (`files.idle()`, ข้อความเดิม) + `opdSetupWarnings(split.stats, split.winners)` + `multiRightVisitsHtml` + `crUnplacedHtml(split.stats, split.crAmbiguousRows, split.crNotFoundRows, { notFoundWhy: 'ไม่มีในไฟล์ตั้งหนี้ที่เลือก หรือไม่ใช่ครั้งบริการของทะเบียน UC' })` แล้ว `entries = planEntries(split, data, caseCounts)` ถ้าไม่มี entry ที่มีแถว → `NO_ROWS_MSG` และจบ ไม่งั้น `stageEntries` (แถบความคืบหน้า `ทะเบียน ‹short› (n/of) · sent / total แถว`) แล้ว `render()`
6. `render()` วาด `#s-regs` = `regSummaryHtml` + `regDetailsHtml` + `crUnusedHtml(packs.crFiles.length > 0, entries)`; `#s-commit` แสดงเมื่อมี entry `ready` ปุ่ม `#s-go` ข้อความ `commitLabel(entries)`; `#s-retry` แสดงปุ่ม "ตรวจทะเบียนที่ยังไม่สำเร็จอีกครั้ง" เมื่อมี `failed`/`commit-failed`; ปุ่มตรวจซ่อนเมื่อมี entry `ready`
7. event (delegate บน `#s-regs`): `.ar-inc` เปลี่ยน → `setInclude` แล้ว on → `stageEntries(api, entries, { fileNames, regs: [reg] })` / off → `cancelEntries(api, entries, [reg])` แล้ว `render()`; checkbox ขัดแย้งของแต่ละทะเบียน (`#s-${reg}-all`, `.cf-sel` ใน `#s-${reg}-conf`) แก้ `entry.all`/`entry.selected` ของทะเบียนนั้น และอัปเดตข้อความปุ่มนำเข้า ทุก event ไม่ทำงานระหว่างหน้า busy (`files.lock(true)` ด้วย)
8. นำเข้า: `commitEntries` แล้ว `#s-sum` = `resultHtml(entries)` และ `render()` ถ้า `missingEntries` ว่าง → toast "นำเข้าแล้ว", `files.clear()`, ล้าง `entries`, โหลดประวัติใหม่ ไม่งั้นเก็บไฟล์ไว้
9. ลองซ้ำ: `regs = retryRegs(entries)` → `stageEntries(api, entries, { fileNames, regs })` → `render()`
10. ยกเลิก: `cancelEntries(api, entries)` → `render()` → toast "ยกเลิกแล้ว"

`fileNames` = ชื่อไฟล์ทุกไฟล์ใน `files.ready()` (เหมือนหน้าแยกทะเบียน)

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/web/ar-opd-setup-all.test.js` (ตั้ง `globalThis.location = { hash: '#/', hostname: 'example.org' }` ก่อน import) เทสต์:
  - `regSummaryHtml: one row per register with its state; an empty register offers the include box` — 5 entries (ready พร้อม preview `{ total: 3, counts: { new: 2, same: 1, conflict: 0 }, byAccount: [{ gross: 100 }, { gross: 50.5 }] }`, empty+rows, no-mapping, failed error 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่', not-installed) → มี `OPD UC`, `150.50`, `ยังไม่มีข้อมูล (ยังไม่ได้ย้ายทะเบียนเดิม)`, `class="ar-inc" data-reg="OPD_OFC"`, `หลังนำเข้า จะย้ายทะเบียนเดิมเข้าทะเบียนนี้ไม่ได้อีก`, `ยังไม่มี MAPPING`, ข้อความ error และ `ยังไม่ได้ติดตั้ง`
  - `regDetailsHtml uses per-register ids and opens registers with conflicts` — มี `id="s-OPD_UC-all"` และ `<details open>` เมื่อ `conflictTotal > 0`
  - `commitLabel names the registers that will be skipped` — ready 2 รายการ + failed OFC + empty LGO มีแถว + no-rows SSS → `'นำเข้า 2 ทะเบียน (ข้าม OPD จ่ายตรง, OPD อปท.)'`; ไม่มีที่ข้าม → `'นำเข้า 2 ทะเบียน'`
  - `resultHtml warns when some registers were not imported` — done UC `{ created: 5, crCreated: 1, same: 2, conflicts: 0, applied: 0, capacityWarn: true }` + commit-failed OFC → มี `นำเข้าไม่ครบ: OPD จ่ายตรง`, `พื้นที่เก็บข้อมูลของทะเบียน OPD UC ใกล้เต็ม`, ข้อความ error; ทุกรายการ done → ไม่มี `นำเข้าไม่ครบ`
  - `crUnusedHtml when OPD_UC is not imported this round` (Review Focus 5) — มี CR และ UC เป็น `empty`/`failed`/ไม่มี entry → มี `ไม่ได้ใช้ไฟล์ CR`; UC `ready` หรือ `done` → ว่าง; ไม่มี CR → ว่าง
  - `multiOwnerHtml, multiRightVisitsHtml and allHistoryHtml` — ชื่อสิทธิ `<b>` ถูก escape, `ครั้งบริการ 3 ครั้งมีหลายสิทธิ…`, ประวัติเรียงใหม่ก่อนและมีชื่อทะเบียน
  - `skippedRightsHtml and crUnplacedHtml take a title and a reason, defaults unchanged` — ค่าเริ่มต้นเท่ากับผลก่อนแก้ (เทียบกับข้อความเดิมในเทสต์ `ar-opd-views.test.js`) และค่าใหม่ปรากฏเมื่อส่งมา
  - `the all-registers page is routed before ar/:reg/setup and wires the shared pieces` — อ่าน `web/js/app.js`: `indexOf("pattern: 'ar/OPD/setup'") < indexOf("pattern: 'ar/:reg/setup'")` และ route นั้น import `./views/ar-opd-setup-all.js`; อ่าน view: มี `regTabsHtml('OPD', 'setup')`, `mountSetupFiles(`, `reg: 'OPD_UC'`, `splitOpdSetup(`, `planEntries(`, `stageEntries(`, `commitEntries(`, `cancelEntries(`, `'ar.mappings'`, `'ar.meta'`
  - ตรวจ HTML ทุกตัวในไฟล์นี้: ไม่มี `/\d{13}/` และไม่มีค่า HN ของ fixture

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/ar-opd-setup-all.test.js` FAIL

- [ ] **Step 3: แก้ `web/js/ar/opd-forms.js`** เพิ่มตัวเลือกตาม Interfaces แล้วรัน `node --test tests/web/ar-opd-views.test.js` ต้องผ่านโดยไม่แก้

- [ ] **Step 4: เขียน `web/js/views/ar-opd-setup-all.js` และเพิ่ม route** `{ pattern: 'ar/OPD/setup', view: () => import('./views/ar-opd-setup-all.js') }` ไว้บรรทัดก่อน `ar/:reg/setup` ใน `web/js/app.js`

- [ ] **Step 5: รันเทสต์** — ไฟล์นี้ผ่าน แล้ว `npm test` ผ่านทั้งหมด

- [ ] **Step 6: Commit**
  ```bash
  git add web/js/views/ar-opd-setup-all.js web/js/app.js web/js/ar/opd-forms.js tests/web/ar-opd-setup-all.test.js
  git commit -m "feat(ar): one page imports the OPD setup files into all five registers"
  ```

### Task 7: ไฟล์ทดลอง คู่มือ และตรวจบน dev server

**Files:**
- Modify: `scripts/dev-data.mjs` (เพิ่ม `makeArOpdSetupDev`)
- Create: `scripts/make-dev-opd-setup.mjs`
- Modify: `docs/setup/12-AR-ทะเบียนลูกหนี้.md`
- Test: `tests/web/dev-data-ar.test.js`

**Interfaces:**
- Produces: `makeArOpdSetupDev({ today = '2026-12-15', seed = 41 } = {}): { setup: any[][], cr: any[][] }`
  - `setup` หัว `['HN', 'VN', 'ชื่อ-สกุล', 'วันที่รับบริการ', 'เวลา', 'สิทธิ', 'ภาระหนี้']` วันที่เป็นข้อความ `dd/mm/yyyy` พ.ศ. เวลา `HH:MM` HN `99` + 4 หลัก VN 12 หลักแบบ `makeArOpdDev` ประมาณ 60 ครั้งบริการ วนสิทธิหลักของ UC ใน `AR_OPD_DEV_RIGHTS` (ไม่รวมสิทธิ CR) และทุกสิทธิใน `AR_OPD_OTHER_DEV_RIGHTS` อย่างน้อยสิทธิละ 2 ครั้ง, สิทธิ `'สิทธิทดลอง ไม่มีทะเบียน'` 2 ครั้ง และครั้งบริการหนึ่งที่มีสองแถว (HN วัน เวลาเดียวกัน สิทธิ UC และสิทธิจ่ายตรง)
  - `cr` หัว `['HN', 'วันที่', 'เวลา', 'ยอด CR']` 3 แถวตรงกับครั้งบริการ UC และ 1 แถวตรงกับครั้งบริการจ่ายตรง
- `scripts/make-dev-opd-setup.mjs`: import SheetJS จาก `scripts/vendor/xlsx-0.20.3.mjs` (ถ้าไม่มี บอกให้รัน `node scripts/fetch-sheetjs.mjs` แล้วออก) เขียน `scripts/vendor/dev-opd-setup.xlsx` และ `scripts/vendor/dev-opd-cr.xlsx` (โฟลเดอร์นี้และ `*.xlsx` อยู่ใน `.gitignore`)

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/web/dev-data-ar.test.js`:
  ```js
  test('makeArOpdSetupDev: synthetic rows of every OPD register, one right no register has, one visit with two rights', () => {
    const { setup, cr } = makeArOpdSetupDev();
    assert.doesNotMatch(JSON.stringify({ setup, cr }), /\d{13}/);
    const body = setup.slice(1);
    assert.ok(body.every((r) => /^99\d{4}$/.test(String(r[0]))));
    const rights = new Set(body.map((r) => r[5]));
    for (const list of Object.values(AR_OPD_OTHER_DEV_RIGHTS)) for (const [name] of list) assert.ok(rights.has(name), name);
    assert.ok(rights.has('สิทธิทดลอง ไม่มีทะเบียน'));
    const byVisit = new Map();
    for (const r of body) { const k = `${r[0]}|${r[3]}|${r[4]}`; byVisit.set(k, [...(byVisit.get(k) || []), r[5]]); }
    assert.equal([...byVisit.values()].filter((v) => new Set(v).size > 1).length, 1);
    assert.equal(cr.length - 1, 4);
  });
  ```

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/dev-data-ar.test.js` FAIL

- [ ] **Step 3: เขียน `makeArOpdSetupDev` และ `scripts/make-dev-opd-setup.mjs`**

- [ ] **Step 4: รันเทสต์** — ไฟล์นี้ผ่าน แล้ว `npm test` ผ่านทั้งหมด

- [ ] **Step 5: แก้คู่มือ 12** (spec ข้อ 6.8)
  - บรรทัด 11–12 (ภาพรวมเมนู): **ลูกหนี้ OPD** มี 5 รายการชุดเดียว และ **การตั้งค่าลูกหนี้** มี **ผู้ป่วยใน (IPD)** กับ **ผู้ป่วยนอก (OPD)** ตัวอย่างชื่อสั้นเป็น **ลูกหนี้ OPD › นำเข้า REP** (ชื่อเต็ม **นำเข้า REP OPD**)
  - หัวข้อ "ทะเบียน OPD UC" ย่อหน้าเมนู (บรรทัด ~108) และหัวข้อ ง: ชื่อหน้าตามเมนูใหม่ และบอกว่าเลือก **UC** ที่แถบเลือกทะเบียน
  - หัวข้อ "ทะเบียน OPD สิทธิอื่น" ข้อ 2 "เมนูและแถบเลือกทะเบียน": แถบมี 5 ปุ่ม (**UC**, **จ่ายตรง**, **อปท./กทม./ขสมก.**, **ประกันสังคม**, **อื่น ๆ**) ทุกรายการเปิดที่ UC ก่อน และหน้าตั้งหนี้มีปุ่ม **ทุกกลุ่ม**
  - เพิ่มหัวข้อใหม่ `## นำเข้าตั้งหนี้ OPD ทุกกลุ่มในครั้งเดียว` ก่อน `## ถ้าไม่ผ่าน`: เปิด **ลูกหนี้ OPD › นำเข้าข้อมูลตั้งหนี้**, วางไฟล์ HOSxP และไฟล์ CR, แม่แบบเก็บที่ทะเบียน UC (ใช้แม่แบบเดิมของ UC ได้เลย), ไฟล์ CR ใช้กับ UC เท่านั้น, อ่านตารางต่อทะเบียน, ทะเบียนที่ยังว่างและช่อง **รวมทะเบียนนี้ด้วย** (ย้ายทะเบียนเดิมก่อนเสมอ), กล่องสิทธิไม่อยู่ในทะเบียน OPD ใดเลย, สิทธิอยู่หลายทะเบียน, ครั้งบริการที่มีหลายสิทธิ, รายการขัดแย้งแยกต่อทะเบียน, เมื่อขึ้น **นำเข้าไม่ครบ** ให้กด **ตรวจทะเบียนที่ยังไม่สำเร็จอีกครั้ง** (รายการที่เข้าแล้วขึ้นซ้ำยอดเท่าเดิม), และหน้าตั้งหนี้แยกทะเบียนยังใช้ได้จากแถบ

- [ ] **Step 6: ตรวจบน dev server** — `node scripts/fetch-sheetjs.mjs` (ถ้ายังไม่มี), `node scripts/make-dev-opd-setup.mjs`, `npm run dev`, เข้า `admin`/`123456` แล้วตรวจ:
  - เมนู **ลูกหนี้ OPD** มี 5 รายการ **การตั้งค่าลูกหนี้** มี 2 รายการ
  - `#/ar/OPD/setup`: แถบมี **ทุกกลุ่ม** เป็นปุ่มปัจจุบัน วางสองไฟล์ จับคอลัมน์ SETUP และ CR แล้วบันทึกแม่แบบ กดตรวจ: UC และจ่ายตรง **พร้อมนำเข้า**, อปท./ประกันสังคม/อื่น ๆ **ยังไม่มีข้อมูล** พร้อมช่องติ๊ก, มีกล่องสิทธิ **สิทธิทดลอง ไม่มีทะเบียน**, คำเตือนครั้งบริการหลายสิทธิ 1 ครั้ง, แถว CR ที่ไม่ใช่ครั้งบริการของ UC 1 แถว
  - ติ๊ก **รวมทะเบียนนี้ด้วย** ของ อปท. → stage แล้วพร้อม ติ๊กออก → กลับเป็นยังไม่มีข้อมูล
  - กดนำเข้า → ตารางผลมี UC และจ่ายตรง และ **นำเข้าไม่ครบ** ระบุ อปท./ประกันสังคม/อื่น ๆ (ทะเบียนว่างที่ไม่ได้ติ๊ก)
  - กดตรวจไฟล์เดิมอีกครั้ง → UC และจ่ายตรง ขึ้นซ้ำยอดเท่าเดิมทั้งหมด
  - `#/ar/OPD_SSS/setup` ยังทำงานแบบเดิม และเมนูทำเครื่องหมาย **นำเข้าข้อมูลตั้งหนี้**
  - ถ้าตรวจขั้นนี้ไม่ได้ ให้บอกในรายงานว่าข้ามขั้นไหน

- [ ] **Step 7: Commit**
  ```bash
  git add scripts/dev-data.mjs scripts/make-dev-opd-setup.mjs tests/web/dev-data-ar.test.js "docs/setup/12-AR-ทะเบียนลูกหนี้.md"
  git commit -m "docs(ar): guide for the all-registers OPD setup import; synthetic setup and CR files for the dev hub"
  ```
