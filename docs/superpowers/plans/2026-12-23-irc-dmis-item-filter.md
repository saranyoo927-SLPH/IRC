# DMIS รายงานรายบุคคล: ตัวกรอง "รายการ" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** หน้า `#/dmis/<fund>/items` กรองตามคอลัมน์ "รายการ" ได้ด้วยการพิมพ์บางส่วนของชื่อ มีชื่อรายการให้เลือกขณะพิมพ์ และการส่งออก Excel ใช้ตัวกรองนี้ด้วย

**Architecture:** Backend `dmis.items` รับ `item` และกรองแบบ "มีคำนี้อยู่" บนชื่อที่ normalize แล้ว
Action ใหม่ `dmis.itemNames` คืนชื่อรายการไม่ซ้ำจาก AGG ของกองทุนที่ผู้เรียกดูได้
หน้าเว็บเพิ่มช่อง `<input list>` กับ `<datalist>` และส่ง `item` ไปกับทุกการค้นหาและการส่งออก

**Tech Stack:** Apps Script V8 (`gas/src`, ทดสอบด้วย `loadGas` ใน Node), ES modules ฝั่งเว็บ (`web/js`), `node --test`

**Spec:** `docs/superpowers/specs/2026-12-23-irc-dmis-item-filter-design.md`

## Global Constraints

- ช่อง "รายการ" ยาวไม่เกิน 100 ตัวอักษร (backend: ไม่ใช่ string หรือยาวเกิน → `INVALID_INPUT`)
- จับคู่: `dmisNormItem_(x).toLowerCase()` ทั้งค่าที่พิมพ์และค่าในแถว ใช้ `indexOf` (ไม่ใช่ regex) ค่าว่างหลัง normalize = ไม่กรอง
- AUDIT ของ `dmis.items` ยังเป็น `{ rep, page, hasQuery }` เท่านั้น `dmis.itemNames` ไม่ลง AUDIT
- `dmis.itemNames` ใช้ cap `view.individual` ชื่อของ DNAP เห็นเฉพาะบัญชีที่ `dmisCanSeeFund_(ctx, 'DNAP')` ขอ `fund: 'DNAP'` โดยไม่มีสิทธิ์ → `FORBIDDEN`
- ชื่อเรียงตามจำนวนแถวมากไปน้อย แล้วตามชื่อ (`<` ธรรมดา) ไม่เกิน `CONFIG.DMIS_ITEM_NAMES_MAX` = 500
- ข้อความบนหน้า: ป้าย "รายการ" อยู่ต่อจาก "สิทธิ" ก่อน "วันรับบริการ ตั้งแต่"
- งานอยู่บน worktree `C:/Projects/irc-dmis-item-filter` (branch `irc-dmis-item-filter`) ห้ามแก้ main checkout ห้ามเปิดไฟล์ข้อมูลผู้ป่วยจริง

## Review Focus

- Cache ของ `dmis.itemNames` ภาพรวม: บัญชีที่ไม่เห็น DNAP เรียกก่อน แล้วบัญชีที่เห็น DNAP เรียกตาม (หรือกลับกัน) ต้องได้ชุดชื่อของตัวเอง ชื่อ DNAP ต้องไม่รั่ว (Task 2 test)
- พิมพ์แต่ช่องว่างในช่อง "รายการ" → ไม่กรอง ได้ทุกแถว ไม่ใช่ได้ 0 แถว (Task 1 test)
- พิมพ์อักขระพิเศษ เช่น `.` `(` → ค้นเป็นตัวอักษรธรรมดา ไม่ error และไม่จับคู่แบบ regex (Task 1 test)
- โหลดชื่อรายการไม่สำเร็จ → หน้ายังใช้ได้ ไม่มี toast และช่องยังส่งค่ากรองได้ (Task 3 test)
- REP ที่ยังนำเข้าไม่เสร็จ (`state !== 'active'`) ต้องไม่เพิ่มชื่อในรายการให้เลือก (Task 2: เพิ่มใน snapshot ของ test "stale importing REP is invisible everywhere")

---

### Task 1: Backend `dmis.items` กรองตาม `item`

**Files:**
- Modify: `gas/src/Dmis.js` (`dmisParseItemsParams_`, `dmisItemMatches_`)
- Test: `tests/gas/dmis-read.test.js`

**Interfaces:**
- Consumes: `dmisNormItem_(s) -> string` (`gas/src/DmisCore.js`)
- Produces: `dmis.items` param `item: string` (≤ 100, ค่าเริ่ม ''); `f.item` ใน parser เก็บค่าที่ normalize + lowercase แล้ว

- [ ] **Step 1: เขียน test ที่ fail** — test ใหม่ `dmis.items: item filter matches part of the name, any case, any spacing` ใน `tests/gas/dmis-read.test.js` ใช้ `setup()` และ `exec = loginAs(f, G, 'EXECUTIVE')`, `claim` จาก setup:

```js
const total = (who, p) => okData(call(f, G, who, 'dmis.items', p)).total;
assert.equal(total(exec, { fund: 'DMTB', item: 'ค่ายา' }), 4);
assert.equal(total(exec, { fund: 'DMTB', item: 'afb' }), 3);
assert.equal(total(exec, { fund: 'DMTB', item: ' เสมหะ  AFB ' }), 3); // A[1] is stored as 'ตรวจเสมหะ  AFB'
const paid = okData(call(f, G, exec, 'dmis.items', { fund: 'DMTB', item: 'ค่ายา', status: 'ชดเชย' }));
assert.deepEqual(paid.rows.map((x) => x.trans_id), [REPS.C.items[0].trans_id]);
assert.equal(total(exec, { fund: 'OVERVIEW', item: 'ยา' }), 4);  // DNAP hidden
assert.equal(total(claim, { fund: 'OVERVIEW', item: 'ยา' }), 5); // + ยาต้านไวรัส
assert.equal(total(exec, { fund: 'DMTB', item: '   ' }), 10);
assert.equal(total(exec, { fund: 'DMTB', item: 'ค่า.ยา' }), 0);
assert.equal(total(exec, { fund: 'DMTB', item: 'ก'.repeat(100) }), 0);
[5, 'ก'.repeat(101)].forEach((v) => assert.equal(call(f, G, exec, 'dmis.items', { item: v }).error.code, 'INVALID_INPUT'));
const audit = f.sheets.core.AUDIT.filter((a) => a.module === 'dmis.items');
assert.ok(audit.every((a) => Object.keys(JSON.parse(a.detail)).sort().join() === 'hasQuery,page,rep'));
```

- [ ] **Step 2: รัน test ให้เห็นว่า fail**

Run: `node --test tests/gas/dmis-read.test.js`
Expected: test ใหม่ FAIL (`4 !== 10` หรือคล้ายกัน เพราะยังไม่กรอง) test อื่นผ่าน

- [ ] **Step 3: Implement ใน `gas/src/Dmis.js`**
  - `dmisParseItemsParams_`: เพิ่ม `item: pick('item', '')`; ตรวจ string/ความยาวร่วมกับ `rep/code/right/q` โดย `q` และ `item` จำกัด 100 ตัวอื่น 40; ท้ายฟังก์ชัน `f.item = dmisNormItem_(f.item).toLowerCase()`
  - `dmisItemMatches_`: ถ้า `f.item` ไม่ว่าง และ `dmisNormItem_(r.item).toLowerCase().indexOf(f.item) === -1` → `false`
  - ไม่แตะ `audit_` ของ `dmisItems_`

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `node --test tests/gas/dmis-read.test.js`
Expected: PASS ทั้งไฟล์

- [ ] **Step 5: Commit**

```bash
git add gas/src/Dmis.js tests/gas/dmis-read.test.js
git commit -m "feat(dmis): dmis.items filters by part of the รายการ name"
```

### Task 2: Backend action `dmis.itemNames`

**Files:**
- Modify: `gas/src/Config.js` (`DMIS_ITEM_NAMES_MAX: 500` ข้าง `DMIS_PAGE_SIZE`)
- Modify: `gas/src/Dmis.js` (ฟังก์ชันใหม่ `dmisItemNames_` ต่อจาก `dmisItems_`; แก้ comment บรรทัด 1 ให้รวม item names)
- Modify: `gas/src/Router.js` (`'dmis.itemNames': { fn: dmisItemNames_, cap: 'view.individual' }` ต่อจาก `'dmis.items'`)
- Test: `tests/gas/dmis-read.test.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: `dmisActiveReps_(svc)`, `dmisItemFunds_(reps, fund, ctx)`, `dmisCanSeeFund_(ctx, fund)`, `dmisGroupAgg_(aggRows, 'item')`, `dmisCached_(svc, ctx, action, keyParams, compute)`, `dmisParseFund_(v)`
- Produces: action `dmis.itemNames` `{ fund?: 'OVERVIEW' | <fund code> }` (ค่าเริ่ม `'OVERVIEW'`) → `{ names: string[] }`

- [ ] **Step 1: เขียน test ที่ fail** — test ใหม่ `dmis.itemNames: names by row count, DNAP gated, cached per DNAP view`:

```js
const { f, claim } = setup();
const exec = loginAs(f, G, 'EXECUTIVE');
const names = (who, p) => okData(call(f, G, who, 'dmis.itemNames', p)).names;
const DMTB = ['ค่ายา', 'ค่าบริการ', 'ตรวจเสมหะ AFB']; // 4, 3, 3 rows (A's two spellings of AFB count as one)
assert.deepEqual(names(exec, { fund: 'OVERVIEW' }), DMTB);
assert.deepEqual(names(claim, { fund: 'OVERVIEW' }), [...DMTB, 'ตรวจ CD4', 'ยาต้านไวรัส']); // not exec's cached list
assert.deepEqual(names(exec, {}), DMTB);                                                    // not claim's cached list
assert.deepEqual(names(exec, { fund: 'DMTB' }), DMTB);
assert.deepEqual(names(claim, { fund: 'DNAP' }), ['ตรวจ CD4', 'ยาต้านไวรัส']);
assert.equal(call(f, G, exec, 'dmis.itemNames', { fund: 'DNAP' }).error.code, 'FORBIDDEN');
assert.equal(call(f, G, exec, 'dmis.itemNames', { fund: 'dmtb' }).error.code, 'INVALID_INPUT');
assert.equal(f.sheets.core.AUDIT.filter((a) => a.module === 'dmis.itemNames').length, 0);
vm.runInContext('CONFIG.DMIS_ITEM_NAMES_MAX = 2', G);
try {
  const g = setup();
  assert.deepEqual(okData(call(g.f, G, g.claim, 'dmis.itemNames', { fund: 'DMTB' })).names, ['ค่ายา', 'ค่าบริการ']);
} finally { vm.runInContext('CONFIG.DMIS_ITEM_NAMES_MAX = 500', G); }
```

  แก้ test เดิมด้วย:
  - `permission table for every individual-level DMIS action`: เพิ่ม `['dmis.itemNames', {}]` ในรายการ action
  - `stale importing REP is invisible everywhere`: เพิ่ม `names: okData(call(f, G, claim, 'dmis.itemNames', { fund: 'OVERVIEW' }))` ใน `snap()`
  - `tests/gas/router.test.js`: เพิ่ม `'dmis.itemNames'` ระหว่าง `'dmis.imports.list'` กับ `'dmis.items'`

- [ ] **Step 2: รัน test ให้เห็นว่า fail**

Run: `node --test tests/gas/dmis-read.test.js tests/gas/router.test.js`
Expected: FAIL ด้วย unknown action / รายการ action ไม่ตรง

- [ ] **Step 3: Implement `dmisItemNames_(params, ctx, svc) -> { names: string[] }` ใน `gas/src/Dmis.js`**
  - `fund = dmisParseFund_(p.fund === undefined ? 'OVERVIEW' : p.fund)`; `reps = dmisActiveReps_(svc)`; `funds = dmisItemFunds_(reps, fund, ctx)` นอก cache (FORBIDDEN ต้องเกิดก่อนอ่าน cache)
  - `dmisCached_(svc, ctx, 'dmis.itemNames', [fund, dmisCanSeeFund_(ctx, 'DNAP') ? 'dnap' : 'nodnap'], compute)`
  - compute: rep_no ของ `reps` ที่ fund อยู่ใน `funds` → แถว AGG (`store.read('AGG')`) ที่ rep_no อยู่ในชุดนั้น → `dmisGroupAgg_(rows, 'item')` → ตัด key ว่าง → เรียง `b.n - a.n` แล้ว key ด้วย `<` → `slice(0, CONFIG.DMIS_ITEM_NAMES_MAX)` → `{ names: keys }`
  - เพิ่ม `DMIS_ITEM_NAMES_MAX: 500` ใน `CONFIG` และ route ใน `Router.js`

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `node --test tests/gas/dmis-read.test.js tests/gas/router.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add gas/src/Config.js gas/src/Dmis.js gas/src/Router.js tests/gas/dmis-read.test.js tests/gas/router.test.js
git commit -m "feat(dmis): dmis.itemNames lists the รายการ names a caller may see"
```

### Task 3: หน้าเว็บช่อง "รายการ" + คู่มือ

**Files:**
- Modify: `web/js/views/dmis-items.js`
- Modify: `web/js/help/topics/dmis.js` (การ์ด "รายชื่อผู้ป่วย")
- Create: `tests/web/dmis-items-mount.test.js`
- Modify: `tests/web/dmis-reports.test.js`

**Interfaces:**
- Consumes: `dmis.items` param `item` (Task 1), `dmis.itemNames` `{ fund }` → `{ names }` (Task 2)
- Produces: `FILTER_KEYS` มี `'item'`; markup `#i-item` (`list="i-item-list"`) และ `<datalist id="i-item-list">`

- [ ] **Step 1: เขียน test ที่ fail**
  - `tests/web/dmis-reports.test.js` test `collectDmisItems: snapshots filter and fetches every page`: เพิ่ม `item: 'ยา'` ใน filter, เปลี่ยนเป็น `filter.item = 'CHANGED'` ระหว่างรอด้วย และ assert `c.params.item === 'ยา'` ทุกหน้า
  - ไฟล์ใหม่ `tests/web/dmis-items-mount.test.js` ใช้ `installDom({ caps: ['view.individual'], api })` จาก `tests/helpers/fake-dom.js` (ตั้ง `globalThis.location` ก่อน import แบบ `import-hub-mount.test.js`) และ `mount(dom.root, { params: { fund: 'DMTB' } })` แล้ว `flush()`; `api` ตอบ `dmis.items` → `{ rows: [], total: 0, page: 1, pageSize: 100 }`, `dmis.codes` → `{ codes: [] }`
    - `item names fill the suggestions; รายการ goes with ค้นหา`: `dmis.itemNames` ตอบ `{ names: ['ค่ายา', 'ตรวจเสมหะ AFB'] }` → มี call `['dmis.itemNames', { fund: 'DMTB' }]`; `#i-item-list option` มี value `['ค่ายา', 'ตรวจเสมหะ AFB']`; ช่อง `#i-item` มี attribute `list="i-item-list"` และ `maxlength="100"`; ตั้ง value `'  ค่ายา '` แล้ว `fire(form, 'submit')`, `flush()` → call `dmis.items` ล่าสุดมี `item: 'ค่ายา'` และ `page: 1`
    - `names that fail to load leave no suggestions and no toast`: `dmis.itemNames` throw → ไม่มี `#i-item-list option`, `dom.toasts()` ว่าง, submit ด้วย `'ยา'` ยังส่ง `item: 'ยา'`
    - `uninstall()` ใน `finally` ทุก test

- [ ] **Step 2: รัน test ให้เห็นว่า fail**

Run: `node --test tests/web/dmis-reports.test.js tests/web/dmis-items-mount.test.js`
Expected: FAIL (`params.item` เป็น undefined, ไม่พบ `#i-item`)

- [ ] **Step 3: Implement ใน `web/js/views/dmis-items.js`**
  - `FILTER_KEYS` เพิ่ม `'item'` (ต่อจาก `'right'`); ค่าคงที่ `ITEM_MAX = 100`
  - `state.f` เริ่ม `item: ''`; ช่อง `<div class="field"><label for="i-item">รายการ</label><input id="i-item" list="i-item-list" maxlength="${ITEM_MAX}" autocomplete="off"><datalist id="i-item-list"></datalist></div>` ต่อจากช่อง "สิทธิ"
  - `inputs.item`; ตอน submit `item: v('item').slice(0, ITEM_MAX)`
  - หลัง `load()` เรียก `api('dmis.itemNames', { fund })` แล้วเติม `<option value="${name}">` ด้วย `html` (escape) ลง `#i-item-list`; `.catch(() => {})` แบบเดียวกับ `dmis.codes`

- [ ] **Step 4: แก้คู่มือ `web/js/help/topics/dmis.js` การ์ด "รายชื่อผู้ป่วย"**
  - steps ข้อแรก: รายชื่อตัวกรองเป็น `"เลข REP" "สถานะ" (ชดเชย หรือ ไม่ชดเชย) "รหัส" "สิทธิ" "รายการ" "วันรับบริการ ตั้งแต่" และ "ถึง"`
  - notes เพิ่ม: `'ช่อง "รายการ" พิมพ์แค่บางส่วนของชื่อรายการก็หาเจอ เช่น พิมพ์ "ยา" จะเจอทั้ง "ค่ายา" และ "ยาต้านไวรัส" ไม่สนตัวพิมพ์เล็กหรือใหญ่ ระหว่างพิมพ์จะมีชื่อรายการของกองทุนที่เปิดอยู่ขึ้นให้เลือก'`

- [ ] **Step 5: รัน test ทั้งหมดให้ผ่าน**

Run: `npm test`
Expected: `fail 0` (มากกว่า 1872 tests เดิม)

- [ ] **Step 6: ตรวจในเบราว์เซอร์** — `npm run dev` ใน worktree (dev hub รัน `gas/src` จริงบนข้อมูลสังเคราะห์) เปิด `http://127.0.0.1:5173/#/dmis/OVERVIEW/items` เข้าสู่ระบบบัญชี dev ที่มี `view.individual` แล้วดูว่าช่อง "รายการ" อยู่ต่อจาก "สิทธิ" มีชื่อขึ้นให้เลือกขณะพิมพ์ กด "ค้นหา" แล้วตารางเหลือเฉพาะรายการนั้น แถบตัวกรองตัดบรรทัดเรียบร้อย ปิด dev server ที่เปิดเองเมื่อเสร็จ

- [ ] **Step 7: Commit**

```bash
git add web/js/views/dmis-items.js web/js/help/topics/dmis.js tests/web/dmis-items-mount.test.js tests/web/dmis-reports.test.js
git commit -m "feat(dmis): รายการ filter with name suggestions on the individual report"
```

## After the plan

- เป็นการแก้ backend: เจ้าของต้อง `clasp push` และ deploy New version **ก่อน merge** (ใส่ไว้ใน PR body)
  เพราะ Pages deploy หน้าเว็บทันทีที่ merge ถ้า backend ยังเก่า มันไม่รู้จัก `item` จึงคืนและส่งออกทุกแถวโดยไม่มี error
  ส่วน backend ใหม่ใช้กับหน้าเว็บเดิมได้ (param ใหม่ไม่บังคับ action ใหม่เป็นของเพิ่ม)
- push / เปิด PR เมื่อผู้ใช้ขอเท่านั้น
