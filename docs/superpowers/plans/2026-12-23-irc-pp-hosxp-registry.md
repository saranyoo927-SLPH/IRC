# PP Claim: ทะเบียนจาก HOSxP + หลักฐาน KTB Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PP Claim เลิกอ่าน Google Sheets ทั้งหมด เก็บครั้งบริการ HOSxP (คอลัมน์ BH ยา และรหัสโรค) กับแถว STM ที่นำเข้าผ่านศูนย์นำเข้า สร้างทะเบียนบริการตามเกณฑ์ สปสช. 2569 ทุกครั้งที่ซิงก์ และใช้รายการ DKTP ใน Seamless For DMIS เป็นหลักฐานการจ่ายของรหัสที่เบิกทาง KTB

**Architecture:** หลังบ้านเพิ่มสเปรดชีต `IRC-PP-DATA` (ช่อง A/B ต่อปีงบ ตัวชี้ใน `SETTINGS`), action `pp.import.*` แบบพักแถว (STAGE) แล้ว commit ใต้สัญญาเช่า `PP_SYNC_LEASE`, ขั้นสร้างทะเบียนบริสุทธิ์ (`PpVisit.js`, `PpRegistry.js`) และขั้น KTB (`PpKtb.js`) ก่อนเครื่องคิดเดิม เครื่องคิดระบุตัวบริการด้วยรหัสราคาและรู้จักรายการไม่ผ่านเกณฑ์ หน้าเว็บ PP ทั้ง 4 หน้าเปลี่ยนตาม และศูนย์นำเข้าได้ปลายทาง `pp-visits` / `pp-statement`

**Tech Stack:** Apps Script แบบไฟล์ JS ใช้ scope เดียวกัน (`gas/src`), ES modules ไม่มี build step (`web/js`), `node --test` (`npm test`), `tests/helpers/gas.js` (`loadGas`, `plain`), `tests/helpers/fakes.js` (`makeFakeSvc`), `tests/helpers/dmis.js` (`loginAs`, `call`), `tests/helpers/pp.js` (`PP_PII`, `assertNoPpPii`), `tests/helpers/fake-dom.js`, SheetJS ใน `scripts/vendor/xlsx-0.20.3.mjs`

**Spec:** `docs/superpowers/specs/2026-12-23-irc-pp-hosxp-registry-design.md` (c2cd834) อ่านคู่กับเอกสาร KTB `docs/superpowers/specs/2026-12-23-irc-pp-ktb-evidence-design.md` (เนื้อหา a4adccd รวมเข้า main แล้วใน PR #50 merge e826013) Task 0 นำเอกสาร KTB เข้ามาใน branch นี้ เอกสาร PP ข้อ 9.1 เป็นตัวตัดสินเมื่อสองเอกสารต่างกัน

## Global Constraints

- ทำงานใน worktree `C:/Projects/irc-pp-hosxp` (branch `irc-pp-hosxp`) เท่านั้น ห้ามแก้หรือ checkout ในโฟลเดอร์หลัก `C:/Projects/Intelligence Revenue Center` ห้าม push เปิด PR หรือ merge
- **ห้ามเปิด อ่าน list glob หรือ grep** `C:/Projects/Intelligence Revenue Center/data-private/`, `pp-claim-intelligence-main/` และโฟลเดอร์ legacy อื่น (เช่น `SMART-INSTRUMENTS-main`) ยกเว้น Task 15 ซึ่ง session หลักทำเอง
- ข้อมูลทดสอบเป็นของสังเคราะห์: HN ขึ้นต้น `99` ห้ามมีตัวเลข 13 หลักติดกันในไฟล์ที่ commit เลขบัตร 13 หลักที่ test ต้องใช้ สร้างตอนรันด้วย `cid13()` (Task 2) ก่อน commit ทุกครั้งรัน `git diff --cached | grep -nE '[0-9]{13}|AIza'` ต้องไม่พบอะไร
- ชื่อ เลขบัตร HN และ ID สเปรดชีต ห้ามอยู่ใน error, AUDIT, CASE_LOG, SYNC_LOG, `IMPORTS` และคำเตือน ข้อความผิดพลาดของการนำเข้าบอกได้แค่ชื่อไฟล์ ชีต เลขแถว ชื่อคอลัมน์ จำนวน และยอดเงิน ทุก action ใหม่มี test `assertNoPpPii` กับผลลัพธ์และกับ `f.sheets.core.AUDIT`
- ไฟล์ `gas/src/PpEngine*.js` ต้องผ่าน `tests/gas/pp-engine-scope.test.js` (ไม่มี `Date.now`, `Math.random`, API ของเบราว์เซอร์ และเรียกได้แค่ชื่อที่ประกาศเอง รับจาก `X` หรือพารามิเตอร์) โค้ดใหม่ที่ไม่ใช่เครื่องคิดอยู่ในไฟล์ `Pp*.js` อื่น
- ทุกการเขียนรอ script lock ได้ไม่เกิน 10 วินาที store `'pp:data'` ไม่มี lock การเขียนข้อมูลที่นำเข้าเกิดใน `pp.import.commit` ซึ่งถือ `PP_SYNC_LEASE` ตัวชี้ช่องเปลี่ยนในการเรียก `ppSetSettings_` ครั้งเดียว
- งบเวลาซิงก์ `CONFIG.PP_SYNC_BUDGET_MS` = 240000 เพดานเซลล์ `IRC-PP` คือ `PP_CELL_LIMIT` เดิม เพดาน `IRC-PP-DATA` คือ `PP_DATA_CELL_LIMIT` = 10000000
- ห้ามแก้ `gas/src/Bill.js` และ `web/js/bill/*` ตัวเลขของโมดูลอื่นต้องไม่เปลี่ยน
- ข้อความบนหน้าจอและเหตุผลเป็นภาษาไทยตามที่เขียนในแผนนี้ตรงตัว (ขีดช่วงอายุเป็น en dash `–`)
- `npm test` ต้องผ่านทั้งชุดเมื่อจบแต่ละ task (ก่อนเริ่ม: 1741 เทสต์ผ่าน)
- commit ทีละ path (`git add -- <paths>` แล้ว `git commit -m "..." -- <paths>` ถ้ามีไฟล์ staged อื่น) ทุก commit ลงท้ายด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## ข้อที่แผนตัดสินเอง (เอกสารปล่อยให้ผู้สร้าง ข้อ 15)

1. ชีตข้อมูลชื่อ `VISITS_<fy>_<A|B>` และ `STMROWS_<fy>_<A|B>` พร้อมตัวชี้ `data.<fy>` ใน `SETTINGS` แทน `VISITS_<fy>` ชีตเดียว เพื่อให้ "นำเข้าล้มแล้วข้อมูลเดิมครบ" (ข้อ 6.5 ข้อ 2) ด้วยการสลับตัวชี้ครั้งเดียว แบบเดียวกับช่องผล
2. เบราว์เซอร์หาหัวคอลัมน์ STM และส่งค่าเซลล์ดิบ หลังบ้านแปลงค่า (วันที่ HN เลขบัตร ยอด) ด้วยตัวช่วยเดิมของเครื่องคิด (`ppStmIn_`) ตรรกะแปลงค่าจึงอยู่ที่เดียว
3. แถว Statement ที่ไม่มีวันเข้ารักษาไม่ถูกเก็บ (ไม่รู้ปีงบ) หน้าตรวจแสดงจำนวนและยอด PP ของแถวเหล่านั้น
4. ไม่ทราบอายุถือว่าผ่าน เหมือนไม่ทราบเพศ
5. สวิตช์ "นับ/ไม่นับ" ครอบคลุมยาฉีดคุมกำเนิด (PPFS-032) และ FIT (PPFS-070) ด้วย
6. งาน `ktb-missing` คะแนนตั้งต้น 85 (เท่างาน `unpaid`) งาน `pp-candidate` 50 ลำดับชนิดงาน `ktb-missing` 70, `pp-candidate` 40
7. งานรายการให้ตรวจผูกกับครั้งบริการด้วย `anchor_kind` = `VIS` และ `case_key` = `ppSyncCaseKey_('VIS', visit_key)` (ตามแบบ case_key ที่ hash แล้วของ PP)
8. ถ้าอ่าน DMIS ไม่ได้ รายการรหัส KTB ที่ไม่มีกลุ่มเป็น `ktb-waiting` พร้อมเหตุผล "ยังอ่านข้อมูล KTB จาก DMIS ไม่ได้" ไม่มีงาน
9. แถว `SVC_*` เพิ่มคอลัมน์ `reason` และ `route` (`stm` | `ktb` | `none`) `SYNC_LOG.tabs_read` เก็บจำนวนปีงบที่อ่าน
10. ครั้งบริการต้องมีคอลัมน์ `เวลา` ด้วย (คีย์ครั้งบริการคือ HN | วันที่ | HHMM แบบ `AR_VISIT_RE`)
11. ครั้งบริการของเลขบัตรขึ้นต้น 0/6/7 ไม่เป็นรายการให้ตรวจ (ข้อ 8.8)

## Review Focus

1. **ไฟล์ HOSxP ที่ไม่มีครั้งบริการ PP เลยแต่ช่วงวันที่ทับข้อมูลที่เก็บไว้** การนำเข้าจะลบครั้งบริการเดิมในช่วงนั้น ผู้ใช้ต้องเห็นจำนวนที่จะหายในหน้าตรวจก่อนยืนยัน test อยู่ใน Task 5
2. **นำเข้าเดือนเดิมซ้ำแล้วซิงก์** คีย์บริการต้องเหมือนเดิม การยืนยันยอดยัง active และงานไม่ปิดเอง test อยู่ใน Task 8
3. **วันเข้ารักษาใน STM เป็นเลข serial ของ Excel ข้อความ พ.ศ. หรือว่าง** สองแบบแรกได้วันที่ ISO ถูกต้อง แถวว่างไม่ถูกเก็บและนับในหน้าตรวจ test อยู่ใน Task 5
4. **ติดตั้ง DMIS แล้วแต่ยังไม่เคยนำเข้า REP DKTP (ไม่มีชีต `ITEMS_DKTP`)** การซิงก์ต้องไม่ล้ม และเตือน "ยังไม่มี REP DKTP ใน Seamless For DMIS" test อยู่ใน Task 7
5. **กด commit ระหว่างซิงก์ทุกคืนถือสัญญาเช่า** ต้องได้ CONFLICT ข้อความไทย แถวที่พักไว้ยังอยู่ กด commit ซ้ำได้เมื่อซิงก์จบ test อยู่ใน Task 5

## ไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `gas/src/PpSeed.js` (แก้) | ตารางราคาทางการ 81 แถว (แก้คำผิด/หน่วย), รายการรหัสที่เอาออก, seed 30 แถว, ปรับ `PRICES` เดิม |
| `gas/src/PpVisit.js` (ใหม่) | ตีความครั้งบริการ: แยกป้าย BH, ชนิดรายการ, อายุ, เพศ, คนไทย, ยาคุม, รหัสโรค |
| `gas/src/PpRegistry.js` (ใหม่) | ขั้นสร้างทะเบียน: รายการต่อครั้งบริการ, ข้อจำกัด, การตั้งครรภ์/การคลอด, รายการให้ตรวจ |
| `gas/src/PpData.js` (ใหม่) | ที่เก็บ `IRC-PP-DATA`: ตัวชี้ A/B, อ่าน, เขียนแบบสลับช่อง, เพดานเซลล์ |
| `gas/src/PpImport.js` (ใหม่) | action `pp.import.*`, `pp.imports.list`, ตรวจและแปลงแถว |
| `gas/src/PpKtb.js` (ใหม่) | `KTB_MAP`, อ่าน DKTP จาก DMIS, ผลของกลุ่ม, สถานะรายการรหัส KTB, ตัวเลข "ผ่าน KTB" |
| `gas/src/PpEngineRules.js`, `PpEngineBasket.js`, `PpEngineRecon.js`, `PpEngineExceptions.js`, `PpEngineSummary.js` (แก้) | กฎใหม่ 4 ตัว ลบกฎฟลูออไรด์ ระบุตัวด้วย `price_code` รายการไม่ผ่านเกณฑ์ ชนิดงานใหม่ |
| `gas/src/PpSync.js`, `PpRead.js`, `PpSettings.js`, `PpStore.js`, `PpSource.js` (แก้/ลบ) | ซิงก์จากที่เก็บ ลบเส้นทาง Sheets payload ใหม่ |
| `gas/src/Config.js`, `Setup.js`, `Services.js`, `Router.js`, `Roles.js` (แก้) | schema, CONFIG, setup, store `'pp:data'`, action, cap `pp.import` |
| `web/js/import/pp-extract.js` (ใหม่) | อ่านคอลัมน์ PP จาก model ของไฟล์ (บริสุทธิ์) |
| `web/js/import/pp-import-run.js`, `hub-pp-step.js` (ใหม่) | ขั้น PP บนศูนย์นำเข้า (Task 14) |
| `web/js/views/pp-*.js`, `web/js/pp/*.js`, `web/js/help/topics/pp.js` (แก้) | หน้า PP ทั้ง 4 หน้าและคู่มือ |
| `scripts/dev-data.mjs`, `scripts/dev-server.mjs` (แก้) | ข้อมูลจำลอง PP แบบใหม่ |
| `tests/helpers/pp-data.js` (ใหม่) | ป้าย BH ตรงตัว, `cid13`, `visit()`, `stmRow()`, `ktbRow()`, `seedPpData()` |

---

### Task 0: นำเอกสาร KTB เข้ามาใน branch

**Files:**
- Create: `docs/superpowers/specs/2026-12-23-irc-pp-ktb-evidence-design.md` (คัดจาก `irc-pp-ktb` a4adccd)

- [ ] **Step 1: คัดไฟล์**

Run: `git -C C:/Projects/irc-pp-hosxp checkout a4adccd -- docs/superpowers/specs/2026-12-23-irc-pp-ktb-evidence-design.md`
Expected: ไฟล์ 254 บรรทัด `git status` เห็นไฟล์ staged ไฟล์เดียว

- [ ] **Step 2: Commit**

```bash
git commit -m "docs(pp): bring the approved KTB evidence design into this branch" -- docs/superpowers/specs/2026-12-23-irc-pp-ktb-evidence-design.md
```

---

### Task 1: ตารางราคาและกฎที่ผูกกับรหัสที่เอาออก

**Files:**
- Modify: `gas/src/PpSeed.js`, `gas/src/Setup.js`, `gas/src/PpEngineRules.js`
- Test: `tests/gas/pp-seed.test.js` (ใหม่), `tests/gas/pp-rules.test.js`, `tests/gas/pp-settings.test.js`, `tests/gas/pp-store.test.js`, `tests/gas/setup.test.js`, fixture ใน `tests/fixtures/pp/`

**Interfaces:**
- Produces:
  - `PP_PRICE_REMOVED_CODES_: string[]` 51 รหัส: PPFS-006…026, 041…047, 049…061, 064, 065, 066, 069, 071, 072, 075, 077, 078, 079
  - `PP_PPFS_2569_` ยังมี 81 แถว (ข้อความแก้แล้ว) และ `PP_PPFS_2569_OLD_TEXT_: {[code]: {[field]: oldText}}` เก็บข้อความ seed เดิมของช่องที่แก้
  - `ppSeedPriceRows_(fy) → rows` 30 แถว (ไม่มีรหัสที่เอาออก)
  - `ppMigratePriceRows_(rows) → { rows, removed: number, fixed: number }` บริสุทธิ์ ทำซ้ำได้ผลเท่าเดิม
  - `ppOfficialPriceRow_(code, fy) → row | null` แถวทางการหนึ่งแถวในรูปแบบเดียวกับ `ppSeedPriceRows_` (Task 10 ใช้)

- [ ] **Step 1: เขียน test ที่ล้ม** ใน `tests/gas/pp-seed.test.js`

```js
test('official table keeps 81 rows with the text fixes', () => {
  const t = plain(ev('PP_PPFS_2569_')), by = Object.fromEntries(t.map((r) => [r.code, r]));
  assert.equal(t.length, 81);
  assert.equal(by['PPFS-027'].unit, 'ไม่เกิน 3 ครั้งต่อการคลอด');
  assert.equal(by['PPFS-028'].unit, 'ไม่เกิน 2 ครั้งต่อการคลอด');
  assert.equal(by['PPFS-034'].unit, 'ต่อครั้ง');
  assert.equal(by['PPFS-062'].unit, 'ต่อครั้ง ปีละ 1 ครั้ง');
  assert.equal(by['PPFS-067'].unit, 'คนละ 1 ครั้ง');
  assert.match(by['PPFS-040'].name, /Lab Lens/); assert.doesNotMatch(by['PPFS-040'].name, /Leกs/);
  assert.equal(by['PPFS-065'].category.includes('BRCA1/BRCA2'), true);
  assert.equal(by['PPFS-066'].category.includes('BRCA1/BRCA2'), true);
  assert.doesNotMatch(by['PPFS-074'].name + by['PPFS-074'].unit, /wรือ/);
});
test('seed has the 30 kept codes only', () => {
  const rows = plain(G.ppSeedPriceRows_(2569)), removed = new Set(plain(ev('PP_PRICE_REMOVED_CODES_')));
  assert.equal(removed.size, 51); assert.equal(rows.length, 30);
  assert.ok(rows.every((r) => !removed.has(r.code)));
});
test('migration deletes removed codes, fixes untouched seed text only, and is idempotent', () => {
  const old = /* 81 rows as the old seed wrote them: PP_PPFS_2569_ with PP_PPFS_2569_OLD_TEXT_ applied, fy 2569 */;
  old.find((r) => r.code === 'PPFS-028').unit = 'แก้โดยผู้ดูแล';
  const a = plain(G.ppMigratePriceRows_(old));
  assert.equal(a.removed, 51);
  assert.equal(a.rows.find((r) => r.code === 'PPFS-028').unit, 'แก้โดยผู้ดูแล');
  assert.equal(a.rows.find((r) => r.code === 'PPFS-027').unit, 'ไม่เกิน 3 ครั้งต่อการคลอด');
  const b = plain(G.ppMigratePriceRows_(a.rows));
  assert.deepEqual([b.removed, b.fixed], [0, 0]); assert.deepEqual(b.rows, a.rows);
});
test('setup migrates PRICES of every FY and logs counts', /* run setup twice on a fake with old 2569+2570 rows: second run changes nothing */);
```

ใน `tests/gas/pp-rules.test.js` แก้ตัวเลขที่ตรึงไว้: alias 18, basket 16, composite 6 และเพิ่ม `assert.deepEqual(plain(G.ppBindRules_(G.ppSeedPriceRows_(2569))).disabled, [])` ลบ test ที่ผูก `FLUORIDE_100` กับ PPFS-069

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-seed.test.js tests/gas/pp-rules.test.js`
Expected: FAIL (`PP_PRICE_REMOVED_CODES_ is not defined` และตัวเลขกฎไม่ตรง)

- [ ] **Step 3: เขียนโค้ด**
  - `PpSeed.js`: แก้ข้อความใน `PP_PPFS_2569_` ตามเอกสารข้อ 10 เพิ่ม `PP_PPFS_2569_OLD_TEXT_` (ข้อความเดิมก่อนแก้ของทุกช่องที่แก้) `PP_PRICE_REMOVED_CODES_` `ppOfficialPriceRow_` `ppMigratePriceRows_` (ลบรหัสที่เอาออก แก้ช่องเฉพาะเมื่อค่าปัจจุบัน `===` ข้อความเดิม) และให้ `ppSeedPriceRows_` กรองรหัสที่เอาออก
  - `Setup.js`: หลัง `seedIfEmpty_(pp.ss, 'PRICES', ...)` อ่าน `PRICES` ถ้า `removed + fixed > 0` เขียนกลับทั้งชีตแล้ว `log('PP PRICES: removed ' + removed + ', fixed ' + fixed)`
  - `PpEngineRules.js`: ลบ alias `FLUORIDE_100`, composite `ANC_FLUORIDE_1535`, basket `BASKET_DENTAL_FLUORIDE_CLEANING_600`, `BASKET_FLUORIDE_ANC_CARE_460`, `BASKET_ANC_FLUORIDE_1535`
  - ตัวเลข 81 แถวที่ตรึงใน `pp-settings.test.js:106,122`, `pp-store.test.js:32`, `setup.test.js:144,151`, `pp-rules.test.js:85,97` เปลี่ยนเป็น 30 เมื่อ test นั้นนับแถว seed
  - scenario ใน `tests/fixtures/pp/` ที่ใช้ฟลูออไรด์ (`grep -n "ฟลูออไรด์\|FLUORIDE\|PPFS-069" tests/fixtures/pp -r`) ลบ scenario นั้นพร้อมไฟล์ expected ของมัน เพราะบริการนั้นออกจาก PP แล้ว ระบุ id ที่ลบใน commit message

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `npm test`
Expected: PASS ทั้งชุด

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpSeed.js gas/src/Setup.js gas/src/PpEngineRules.js tests/gas tests/fixtures/pp
git commit -m "feat(pp): e-Claim-only price table, PRICES migration, drop fluoride rules"
```

---

### Task 2: ตีความครั้งบริการ (`PpVisit.js`) และตัวช่วยทดสอบ

**Files:**
- Create: `gas/src/PpVisit.js`, `tests/helpers/pp-data.js`
- Test: `tests/gas/pp-visit.test.js`

**Interfaces:**
- Produces (`gas/src/PpVisit.js`, ไม่ใช่ไฟล์เครื่องคิด):
  - `ppSplitBh_(text: string) → string[]` แยกด้วยจุลภาคที่อยู่นอกวงเล็บ ตัดช่องว่างหัวท้าย ทิ้งค่าว่าง
  - `PP_BH_KINDS_: {kind, label, code: string|null, codes?: string[], name?: RegExp, defaultOn: boolean, group?: 'pregnancy'|'delivery'}[]` เรียงตามตารางข้อ 8.1 แล้วต่อด้วย `inject` (PPFS-032, "ยาฉีดคุมกำเนิด") และ `fit` (PPFS-070, "FIT") ค่า `kind`: `anc, lab1, lab2, us, dental-exam, dental-clean, pp-exam, pp-drug, preg-test, pill-comb, pill-prog, implant, implant-remove, abortion, fpg, tchdl, cbc, iron, brca, risk90004, cervical, inject, fit` (`brca` → PPFS-064 ปิด, `risk90004` และ `cervical` code `null` ปิด)
  - `ppBhKind_(label: string) → kind | null` ดูโทเค็นในวงเล็บ**กลุ่มสุดท้าย**ของป้าย: `30011`→anc, `30012`→lab1, `30013`→lab2, `30010`→us, `30008`→dental-exam, `30009`→dental-clean, `30015`→pp-exam, `30016`→pp-drug, `30014`→preg-test, `FP003_1`→pill-comb, `FP003_2`→pill-prog, `FP002` (ตรงตัว)→implant, `AB001*`→abortion, `12003`→fpg, `12004`→tchdl, `13001`→cbc, `14001`→iron, `90004`→risk90004, `1B004*`/`1B005`→cervical, `Z123`/`Z133` หรือคำ `BRCA` ในป้าย→brca, คำ `ถอดยาฝัง`→implant-remove
  - `ppKindOf_(kind) → entry`, `ppKindOfCode_(code) → kind | ''` (รหัสแรกที่ตรงใน `PP_BH_KINDS_`; รหัสที่ไม่มีชนิดคืน `''`)
  - `ppAgeYears_(text) → number | null` ส่วนปีของ "ป-ด-ว" (`'45-03-12'`→45, `''`→null)
  - `ppSexOf_(name) → 'M' | 'F' | ''` คำนำหน้า `นาย`, `ด.ช.`, `เด็กชาย` → M; `นาง`, `น.ส.`, `นางสาว`, `ด.ญ.`, `เด็กหญิง` → F
  - `ppNonThaiCid_(cid) → boolean` true เมื่อเป็นตัวเลข 13 หลักที่ขึ้นต้น 0, 6 หรือ 7
  - `ppCid13_(cid) → string` เลข 13 หลักถ้าค่าดิบเป็นตัวเลข 13 หลักพอดี ไม่เช่นนั้น `''`
  - `PP_FP_DRUGS_ = [{kind:'inject', re:/\bDMPA\b/i}, {kind:'pill-comb', re:/\bANNA\b/i}, {kind:'pill-prog', re:/\bEXLUTON\b/i}]`, `PP_FP_CHARGE_RE_ = /ค่าฉีดคุมกำเนิด/`, `PP_PREG_LAB_RE_ = /pregnancy\s*test/i`, `PP_THAI_TRAD_RE_ = /แพทย์แผนไทย/` (Task 13 ตรวจว่าเบราว์เซอร์ใช้ pattern เดียวกัน)
  - `ppCodes_(text) → string[]` รหัสโรค/หัตถการเป็นตัวพิมพ์ใหญ่ไม่มีจุด (`'Z12.1, Z39.2'`→`['Z121','Z392']`, `'27.24'`→`['2724']`)
  - `ppThaiDate_(iso) → string` (`'2026-11-03'`→`'3 พ.ย. 2569'`)
- Produces (`tests/helpers/pp-data.js`):
  - `BH`: ป้าย BH ตรงตัวทั้ง 21 แบบจากเอกสารข้อ 2.3 คีย์ `anc, lab1, lab2, us, dentalExam, dentalClean, ppExam, ppDrug, pregTest, pillComb, pillProg, implant, implantRemove, abortion, fpg, tchdl, cbc, iron, brca, risk90004, cervical`
  - `cid13(prefix: string, n: number) → string` = `prefix + String(n).padStart(12, '0')` (13 หลักตอนรัน)
  - `visit(o) → VisitRow` ค่าตั้งต้น: `hn:'990000301'`, `cid:'99003011'`, `name: PP_PII` ชื่อแรก, `age:'30-00-00'`, `date:'2026-10-05'`, `time:'0900'`, `vn` นับเพิ่มเอง, `right_main:'UCS'`, `bh: (o.bh||[]).join(',')`, ช่องอื่น `''`, `fp_drugs:'[]'`; คำนวณ `visit_key = hn|date|time` และ `fy`
  - ต่อใน Task 4/5/7: `stmRow(o)`, `ktbRow(o)`, `seedPpData(f, G, {visits, stm})`

- [ ] **Step 1: เขียน test ที่ล้ม** (`tests/gas/pp-visit.test.js`)

```js
test('every real BH label gets its kind', () => {
  const want = { anc:'anc', lab1:'lab1', lab2:'lab2', us:'us', dentalExam:'dental-exam', dentalClean:'dental-clean', ppExam:'pp-exam',
    ppDrug:'pp-drug', pregTest:'preg-test', pillComb:'pill-comb', pillProg:'pill-prog', implant:'implant', implantRemove:'implant-remove',
    abortion:'abortion', fpg:'fpg', tchdl:'tchdl', cbc:'cbc', iron:'iron', brca:'brca', risk90004:'risk90004', cervical:'cervical' };
  for (const [k, kind] of Object.entries(want)) assert.equal(G.ppBhKind_(BH[k]), kind, k);
  assert.equal(G.ppBhKind_('PPFS-99_อะไรก็ไม่รู้ (77777)'), null);
});
test('split keeps commas inside parentheses', () => {
  assert.deepEqual(plain(G.ppSplitBh_(BH.anc + ', ' + BH.fpg + ',')), [BH.anc, BH.fpg]);
  assert.deepEqual(plain(G.ppSplitBh_(BH.abortion)), [BH.abortion]); // double space before "(AB001-3"
});
test('FP002 label is the implant, not an IUD', () => assert.equal(G.ppKindOf_('implant').code, 'PPFS-034'));
test('default on/off', () => {
  const off = plain(ev('PP_BH_KINDS_')).filter((k) => !k.defaultOn).map((k) => k.kind).sort();
  assert.deepEqual(off, ['brca', 'cervical', 'risk90004']);
});
test('age, sex, Thai ID, codes, Thai date', () => {
  assert.equal(G.ppAgeYears_('45-03-12'), 45); assert.equal(G.ppAgeYears_(''), null);
  assert.equal(G.ppSexOf_('นางสาว ทดสอบ'), 'F'); assert.equal(G.ppSexOf_('ด.ช.ทดสอบ'), 'M'); assert.equal(G.ppSexOf_('Mr. Test'), '');
  for (const p of ['0', '6', '7']) assert.equal(G.ppNonThaiCid_(cid13(p, 990001)), true, p);
  for (const p of ['1', '3', '8']) assert.equal(G.ppNonThaiCid_(cid13(p, 990001)), false, p);
  assert.equal(G.ppNonThaiCid_('99003011'), false); assert.equal(G.ppCid13_('99003011'), '');
  assert.deepEqual(plain(G.ppCodes_('Z12.1, z39.2')), ['Z121', 'Z392']);
  assert.equal(G.ppThaiDate_('2026-11-03'), '3 พ.ย. 2569');
});
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-visit.test.js`
Expected: FAIL (`G.ppBhKind_ is not a function`)

- [ ] **Step 3: เขียน `gas/src/PpVisit.js` และ `tests/helpers/pp-data.js` ตาม Interfaces**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `node --test tests/gas/pp-visit.test.js && npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpVisit.js tests/helpers/pp-data.js tests/gas/pp-visit.test.js
git commit -m "feat(pp): read HOSxP visit fields (BH kinds, age, sex, Thai ID, codes)"
```

---

### Task 3: ขั้นสร้างทะเบียนและเกณฑ์ (`PpRegistry.js`)

**Files:**
- Create: `gas/src/PpRegistry.js`
- Test: `tests/gas/pp-registry.test.js`

**Interfaces:**
- Consumes: Task 2 ทั้งหมด
- Produces:
  - `PP_LIMITS_: {[code]: {sex?:'F', age?:[min,max], perVisit?, perPregnancy?, perDelivery?, perFy?, everyDays?, everyText?, lifetime?, packsPerVisit?, packsPerFy?, pair?}}` ตามตารางข้อ 8.4 ตรงตัว:
    001 `{sex:'F', perVisit:1}` · 002/003/004/038 `{sex:'F', perPregnancy:1}` · 005 `{sex:'F', perPregnancy:1, pair:['dental-exam','dental-clean']}` · 027 `{sex:'F', perDelivery:3}` · 028 `{sex:'F', perDelivery:2}` · 029 `{sex:'F', perFy:4}` · 030/031 `{sex:'F', packsPerVisit:3, packsPerFy:13}` (สองรหัสนับรวมกัน) · 032 `{sex:'F', perFy:5}` · 034/035 `{sex:'F'}` · 062 `{age:[35,59], perFy:1}` · 063 `{age:[45,70], everyDays:1825, everyText:'ทุก 5 ปี'}` · 067 `{sex:'F', age:[13,24], lifetime:1}` · 068 `{sex:'F', age:[13,45], perFy:1}` · 070 `{age:[50,70], everyDays:730, everyText:'ทุก 2 ปี'}`
  - `ppLimitText_(code) → string` ข้อความอ่านอย่างเดียวของหน้าตั้งค่า ต่อส่วนด้วย `' · '`: `หญิง`, `อายุ 35–59 ปี`, `1 ต่อครั้งบริการ`, `1 ต่อการตั้งครรภ์`, `ไม่เกิน 3 ต่อการคลอด`, `1 ต่อปีงบ` / `ไม่เกิน 4 ต่อปีงบ`, `ไม่เกิน 3 แผงต่อครั้ง รวมสองชนิดไม่เกิน 13 แผงต่อปีงบ`, `1 ทุก 5 ปี`, `1 ต่อคน`, `ต้องมีทั้งตรวจฟันและขัดฟัน`; 034/035 = `หญิง · ต่อครั้ง`; รหัสที่ไม่มีข้อจำกัด = `''`
  - `ppPregnancyGroups_(items) → Map<item, string>` และ `ppDeliveryGroups_(items) → Map<item, string>` ตามข้อ 8.5 (ค่าครรภ์ที่/LMP ของกลุ่มคือค่าแรกที่ไม่ว่างในกลุ่ม)
  - `ppBuildRegistry_({ visits, ktbGroups = [], pricesByFy, countedByFy }) → { items, candidates, unknownLabels }`
    - `RegItem = { key, visit_key, src:'BH'|'DRUG'|'DX'|'KTB', kind, code, label, fy, date, time, vn, hn, cid, name, right, rep, seq, qty, qtyIn, rate, category, priceName, status:'counted'|'ineligible'|'excluded', reason, ktb: KtbGroup|null }`
    - `KtbGroup = { cid, date, code, result:'paid'|'denied'|'sso', amount, rep, denyCode, denyText, name, right }` (Task 7 สร้าง)
    - `Candidate = { visit_key, fy, date, time, hn, cid, name, right, reasons: string[] }`
    - `unknownLabels = [{ label, count }]` เรียงจำนวนมากไปน้อย
    - `key` = `[hn || 'C' + cid, date, time, vn, code].join('|')` ต่อท้าย `'#' + n` เมื่อซ้ำ (n เริ่ม 2) รายการจาก KTB อย่างเดียวใช้ `['C' + cid, date, '', 'KTB', code]`
- ลำดับการตัดสินต่อรายการ (เหตุผลแรกที่ไม่ผ่านชนะ): `excluded` "ชนิดนี้ตั้งค่าไม่นับ" → `excluded` "ไม่มีราคาในปีงบนี้" → "ไม่ใช่คนไทย" → "เพศไม่อยู่ในเกณฑ์" → `อายุไม่อยู่ในเกณฑ์ (35–59 ปี)` (ช่วงของรหัสนั้น) → ข้อจำกัด เหตุผลของข้อจำกัด: `เกิน 1 ครั้งต่อครั้งบริการ`, `เกิน 1 ครั้งต่อการตั้งครรภ์`, `เกิน 3 ครั้งต่อการคลอด` / `เกิน 2 ครั้งต่อการคลอด`, `เกิน 4 ครั้งต่อปีงบ` / `เกิน 5 ครั้งต่อปีงบ`, เมื่อเพดานคือ 1: `นับไปแล้วเมื่อ <ppThaiDate_> (1 ครั้งต่อปีงบ)`, `นับไปแล้วเมื่อ <d> (ทุก 5 ปี)`, `นับไปแล้วเมื่อ <d> (ทุก 2 ปี)`, `นับไปแล้วเมื่อ <d> (คนละ 1 ครั้ง)`, `เกิน 13 แผงต่อปีงบ`, `ยังไม่ครบตรวจฟันและขัดฟัน` แผงที่ถูกตัดบางส่วนยัง `counted` พร้อมเหตุผล `นับ 2 จาก 5 แผง`
- กติกาที่ test ต้องตรึง: เรียงทุกรายการของทุกปีงบตาม (date, time, src BH<DRUG<DX<KTB) ก่อนนับ; ผู้ป่วยคือ `ppCid13_(cid)` หรือ `'HN:' + hn`; เฉพาะรายการ `counted` และรายการ KTB ใช้โควตา; รายการ KTB ไม่ตรวจคนไทย/เพศ/อายุ/ข้อจำกัด; กลุ่ม KTB ที่ `normCID`+วันที่+รหัสตรงกับรายการ BH ที่ `ppCid13_` ไม่ว่าง ติดกับรายการ BH แรกตามลำดับ (`item.ktb`) ไม่สร้างรายการใหม่ (ทั้งสองฝั่งเทียบด้วย `ppCid13_` ซึ่งได้ค่าเท่า `normCID` สำหรับเลข 13 หลัก ไฟล์นี้ไม่ใช่เครื่องคิดจึงเรียก `normCID` ไม่ได้); กลุ่ม KTB ของชนิดที่ปิดหรือรหัสที่ไม่มีราคาในปีงบของกลุ่มถูกทิ้ง; รายการ src `KTB` ใช้ชื่อและสิทธิของกลุ่ม
- รายการจากยาและรหัสโรค (ข้อ 8.2): DMPA ใน `fp_drugs` หรือ `fp_charge === 'Y'` → `inject` 1 รายการต่อครั้งบริการ; ANNA/EXLUTON → `pill-comb`/`pill-prog` `qtyIn` = ผลรวม qty (ป้าย BH ชนิดเดียวกันรวมเป็นรายการเดียว src `BH`; ป้ายไม่มีแถวยา qty 1); `Z121` ใน pdx/sdx → `fit` src `DX`
- ทันตกรรมคู่: ในกลุ่มการตั้งครรภ์เดียวกัน คู่แรกของ dental-exam + dental-clean เป็นรายการ PPFS-005 เดียวที่ `key`/วันที่ของรายการหลัง รายการก่อนไม่อยู่ใน `items` คู่ถัดไป "เกิน 1 ครั้งต่อการตั้งครรภ์" รายการที่ไม่มีคู่ "ยังไม่ครบตรวจฟันและขัดฟัน"
- รายการให้ตรวจ (ข้อ 8.8) ต่อครั้งบริการของคนไทย: `Z392` และไม่มีชนิด pp-exam/pp-drug และ `clinic` ไม่เข้า `PP_THAI_TRAD_RE_` → `'Z39.2 ไม่มีป้ายตรวจหลังคลอด'`; lab เข้า `PP_PREG_LAB_RE_` และไม่มี preg-test → `'มี lab Pregnancy Test ไม่มีป้าย 30014'`; Op มี `2724`/`2411` → `'ตัดชิ้นเนื้อช่องปาก (PPFS-048) ไม่สร้างอัตโนมัติ'`

- [ ] **Step 1: เขียน test ที่ล้ม** (`tests/gas/pp-registry.test.js`) ใช้ `visit()`/`BH` และราคา `{2569: seed, 2570: seed fy 2570}` ทุก test ตรวจ `status`/`reason`/`qty` ของรายการ:

```js
const build = (visits, more = {}) => plain(G.ppBuildRegistry_({ visits, pricesByFy: PRICES, countedByFy: {}, ...more }));
test('BH labels map to price codes; unknown label counted, not an item', ...);         // anc→PPFS-001 … iron→PPFS-068
test('BRCA, 90004 and cervical are excluded by default; BRCA counts when switched on and PPFS-064 is priced', ...);
test('no price row in the FY → excluded "ไม่มีราคาในปีงบนี้"', ...);
test('Lab 1 twice in one pregnancy: second "เกิน 1 ครั้งต่อการตั้งครรภ์"; new gravida or LMP >14 days or >300 days starts a new pregnancy', ...);
test('postpartum exam 4th within 180 days "เกิน 3 ครั้งต่อการคลอด"; drug 3rd "เกิน 2 ครั้งต่อการคลอด"', ...);
test('pregnancy test 5th in a FY "เกิน 4 ครั้งต่อปีงบ"; the count restarts on 1 Oct', ...);
test('FPG age 34 and 60 out "อายุไม่อยู่ในเกณฑ์ (35–59 ปี)", 35 and 59 in; second FPG in FY "นับไปแล้วเมื่อ 5 ต.ค. 2569 (1 ครั้งต่อปีงบ)"', ...);
test('TC/HDL again after 1,825 days counts, within 1,825 days "(ทุก 5 ปี)"; FIT within 730 days "(ทุก 2 ปี)"; CBC once per person', ...);
test('woman-only codes on a male prefix "เพศไม่อยู่ในเกณฑ์"; unknown prefix passes; unknown age passes', ...);
test('Thai ID prefixes 0/6/7 "ไม่ใช่คนไทย", 8 counts', ...);
test('dental pair on two days counts once on the later date; one side only "ยังไม่ครบตรวจฟันและขัดฟัน"', ...);
test('DMPA without BH → PPFS-032; ANNA with FP003_1 label is one item with qty from drug rows; label without drug row qty 1', ...);
test('pills: 5 packs in one visit → qty 3 "นับ 3 จาก 5 แผง"; 14th pack in FY "เกิน 13 แผงต่อปีงบ"', ...);
test('FIT from Z12.1 in SDx without BH', ...);
test('ineligible items use no quota: an age-out FPG does not block a later in-age FPG', ...);
test('same item gives the same result when the visits of FY N+1 are also given', ...);  // build(v69) vs build(v69+v70): items of FY 2569 deep-equal
test('candidates: Z39.2 (not Thai-traditional clinic), Pregnancy Test lab without 30014, Op 27.24', ...);
test('KTB: group merges with the BH item of same CID+date+code; KTB-only group is an item that uses quota', ...);  // BH FPG after a paid KTB FPG in same FY → "นับไปแล้วเมื่อ …"
test('KTB: group in the previous FY makes TC/HDL this FY over "(ทุก 5 ปี)"; FPG switched off drops its KTB groups', ...);
test('105,000 visits build in under 10 s', ...);  // generated in the test; print ms
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-registry.test.js`
Expected: FAIL (`G.ppBuildRegistry_ is not a function`)

- [ ] **Step 3: เขียน `gas/src/PpRegistry.js` ตาม Interfaces** ใช้ index ต่อผู้ป่วย (Map) ไม่วนซ้อนทุกรายการ ราคาต่อรายการคือแถว `PRICES` ของ `fy` ของรายการที่ `code` ตรง (`rate`, `category`, `name` → `priceName`)

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `node --test tests/gas/pp-registry.test.js && npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpRegistry.js tests/gas/pp-registry.test.js
git commit -m "feat(pp): build the PP registry from stored visits with the 2569 criteria"
```

---

### Task 4: ที่เก็บ `IRC-PP-DATA` (`PpData.js`)

**Files:**
- Create: `gas/src/PpData.js`
- Modify: `gas/src/Config.js`, `gas/src/Setup.js`, `gas/src/Services.js`, `tests/helpers/fakes.js`, `tests/helpers/pp-data.js`
- Test: `tests/gas/pp-data.test.js`, `tests/gas/setup.test.js`, `tests/gas/services.test.js`

**Interfaces:**
- Produces:
  - `Config.js`: `PP_VISIT_COLUMNS = ['visit_key','fy','vn','hn','cid','name','age','date','time','right_main','rep','seq','clinic','lmp','gravida','bh','pdx','sdx','op','labs','fp_drugs','fp_charge','import_id']`, `PP_STMROW_COLUMNS = ['stm_key','fy','rep','tran','hn','cid','name','date','maininscl','pp_paid','total_paid','source','seq','pp_col','file','sheet','import_id']`, `SCHEMA.ppdata = { STAGE: ['import_id','i','data'] }`, `SCHEMA.pp.IMPORTS = ['import_id','kind','state','fys','file_names','ranges','date_from','date_to','rows_in','rows_added','rows_replaced','rows_dup','pp_sum','chunks','by','began_at','committed_at']`, CONFIG `PP_DATA_CELL_LIMIT: 10000000`, `PP_IMPORT_MAX_ROWS: 30000`, `PP_IMPORT_CHUNK_MAX: 500`, `PP_STAGE_MAX_AGE_MS: 86400000`, `PP_WINDOW_DAYS: 120`, `PP_KTB_WAIT_DAYS: 180`, `PP_KTB_STALE_DAYS: 31`
  - `svc.store('pp:data')` = `makeSheetStore_(PP_DATA_SPREADSHEET_ID, {fit:true})` ไม่มี lock; ไม่มี property → `apiError_('INTERNAL', 'ยังไม่ได้ติดตั้งส่วนข้อมูล PP กรุณารัน setup อีกครั้ง')`; `setup()` เรียก `provisionSpreadsheet_(props, 'PP_DATA_SPREADSHEET_ID', 'IRC-PP-DATA', SCHEMA.ppdata, log)`; fake: `sheets['pp:data']`
  - `ppFyOfDate_(iso) → number` (`'2026-09-30'`→2569, `'2026-10-01'`→2570, ไม่ใช่ ISO → 0)
  - `ppDataOf_(settings, fy) → { visits:'A'|'B'|'', stm:'A'|'B'|'', visitsN, stmN, months:{[yyyy-mm]: n}, at }` จากคีย์ `data.<fy>` (JSON)
  - `ppDataFys_(settings) → number[]` ปีงบที่ `visitsN > 0` หรือ `stmN > 0` เรียงน้อยไปมาก
  - `ppReadData_(svc, kind:'VISITS'|'STMROWS', fy) → rows` (ช่องที่ตัวชี้บอก ไม่มี → `[]`)
  - `ppDataCommitWrites_(svc, writes:[{kind, fy, rows}], username) → [{kind, fy, slot, rows}]`: (1) ช่องเป้าหมายคือช่องที่ไม่ active (A ก่อน) (2) `store.cellCount() + Σ rows×columns > PP_DATA_CELL_LIMIT` → `apiError_('CONFLICT', 'ที่เก็บข้อมูล PP ใกล้เต็ม แจ้งผู้ดูแลระบบ')` ก่อนเขียนอะไร (3) `ensureSheet` + `writeAll` ทุกช่องเป้าหมาย (4) `ppSetSettings_` ครั้งเดียวกับทุก `data.<fy>` (ช่องใหม่ จำนวน `months` นับครั้งบริการต่อเดือน `at`) (5) ล้างช่องเก่าด้วย `writeAll(old, [])` แบบไม่ให้ล้มทั้งงาน
- `tests/helpers/pp-data.js` เพิ่ม `stmRow(o)` (ค่าตั้งต้น rep `'690000000001'`, hn `'990000301'`, cid `'99003011'`, date `'2026-10-05'`, pp_paid `'360'`, คำนวณ `stm_key` ด้วย `G.ppEngineBuild_({fy:2569, nowMs:0, prices:[]}).statementNaturalKey`) และ `seedPpData(f, G, {visits = [], stm = []})` แยกตาม `fy` แล้วเรียก `G.ppDataCommitWrites_`

- [ ] **Step 1: เขียน test ที่ล้ม** (`tests/gas/pp-data.test.js`)

```js
test('FY of a date', () => { assert.equal(G.ppFyOfDate_('2026-09-30'), 2569); assert.equal(G.ppFyOfDate_('2026-10-01'), 2570); });
test('first write goes to A, second to B, pointer flips once, old slot emptied', () => {
  const f = fake(); G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2569, rows: [visit({})] }], 'claim1');
  assert.equal(G.ppDataOf_(G.ppSettings_(f.svc), 2569).visits, 'A');
  G.ppDataCommitWrites_(f.svc, [{ kind: 'VISITS', fy: 2569, rows: [visit({}), visit({ time: '1000' })] }], 'claim1');
  const d = plain(G.ppDataOf_(G.ppSettings_(f.svc), 2569));
  assert.deepEqual([d.visits, d.visitsN, d.months['2026-10']], ['B', 2, 2]);
  assert.equal(f.sheets['pp:data'].VISITS_2569_A.length, 0);
});
test('cell limit refuses before any write', () => {   // cellCountOverride near PP_DATA_CELL_LIMIT
  assert.throws(() => G.ppDataCommitWrites_(f.svc, writes, 'claim1'), /ที่เก็บข้อมูล PP ใกล้เต็ม แจ้งผู้ดูแลระบบ/);
  assert.equal(setting(f, 'data.2569'), undefined);
});
test('a failed slot write leaves the old pointer and rows', ...);  // hookStore write failure on VISITS_2569_B
test('ppDataFys_ lists FYs that hold visits or statement rows', ...);
test('store pp:data needs PP_DATA_SPREADSHEET_ID', ...);           // services.test.js style
test('setup creates IRC-PP-DATA', ...);                            // setup.test.js
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-data.test.js`
Expected: FAIL (`G.ppFyOfDate_ is not a function`)

- [ ] **Step 3: เขียนโค้ดตาม Interfaces** (`fakes.js` ต้องรองรับ `'pp:data'` แบบไม่มี lock และสร้างชีตตาม `SCHEMA.ppdata` กับชีตที่ `ensureSheet` สร้าง และ `cellCountOverride` ใช้กับ store นี้ด้วย)

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `node --test tests/gas/pp-data.test.js && npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpData.js gas/src/Config.js gas/src/Setup.js gas/src/Services.js tests/helpers/fakes.js tests/helpers/pp-data.js tests/gas
git commit -m "feat(pp): IRC-PP-DATA store with A/B slots per FY"
```

---

### Task 5: action นำเข้า `pp.import.*` (`PpImport.js`)

**Files:**
- Create: `gas/src/PpImport.js`
- Modify: `gas/src/Router.js`, `gas/src/Roles.js`
- Test: `tests/gas/pp-import.test.js`, `tests/gas/roles.test.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: Task 2 (`ppSplitBh_`, `ppBhKind_`), Task 4 (`ppDataCommitWrites_`, `ppReadData_`, `ppFyOfDate_`), `ppSyncTakeLease_`/`ppSyncReleaseLease_`, `ppSyncNewId_`, `arImportFileNames_`
- Produces:
  - Roles: cap `pp.import` ใน CLAIM_STAFF และ ADMIN; Router: `pp.import.begin`, `pp.import.chunk`, `pp.import.preview`, `pp.import.commit`, `pp.import.cancel`, `pp.imports.list` cap `pp.import`
  - `ppVisitIn_(raw, i) → VisitRow` ตรวจ: `vn` 1–30 ตัว, `hn` `/^[0-9A-Za-z-]{1,20}$/`, `date` ISO ที่มีจริง, `time` `/^([01]\d|2[0-3])[0-5]\d$/`, `lmp` ISO หรือ `''`, ข้อความอื่นตัดที่ 2000 ตัว (`bh` 4000, `labs` 8000), `fp_drugs` array ไม่เกิน 30 รายการ `{name ≤200, qty ≥0}` เก็บเป็น JSON, `fp_charge` true → `'Y'`; ผิด → `apiError_('INVALID_INPUT', 'แถวที่ ' + i + ': ' + column + ' ไม่ถูกต้อง')` (ชื่อคอลัมน์ไทยตามเอกสารข้อ 2.3)
  - `ppStmIn_(E, raw, i) → StmRow | null` แปลงแบบเดียวกับ `ppParseStatementTabs_` เดิม: `E.normREP`, tran ตัด `.0`, `E.normHN`, `E.normCID`, `E.thaiDateToISO(date)`, `E.num(pp)`, `E.num(total)`, seq ตัด `.0`; ไม่มี HN และเลขบัตร → `null`; `stm_key = E.statementNaturalKey(row)`; `fy = ppFyOfDate_(date)` (ว่าง → `''`)
  - `ppImportBegin_ {kind:'visits'|'statement', fileNames, rowCount (1..PP_IMPORT_MAX_ROWS), ranges?: [{from,to}] (visits: 1–20 ช่วง ISO from ≤ to)} → { importId }` เขียนแถว `IMPORTS` state `staging` และล้าง STAGE ของการนำเข้าที่ไม่ใช่ `staging` หรือเก่ากว่า `PP_STAGE_MAX_AGE_MS`
  - `ppImportChunk_ {importId, seq, rows ≤ PP_IMPORT_CHUNK_MAX} → { received }` เฉพาะผู้เริ่ม (`'การนำเข้านี้เป็นของผู้ใช้อื่น'`); `seq === chunks` เขียน STAGE; `seq < chunks` ไม่เขียนซ้ำ คืน `{received: chunks}`; `seq > chunks` → `'ชุดข้อมูลขาดช่วง เริ่มนำเข้าใหม่'`
  - `ppImportPreview_ {importId}` → visits: `{ kind, rows, byFy:[{fy, rows, from, to, oldInRange, oldKept}], kinds:[{kind, label, count}], unknown:[{label, count}] }`; statement: `{ kind, rows, byFy:[{fy, newRows, dupRows, ppNew}], undated:{rows, pp}, skipped }`
  - `ppImportCommit_ {importId} → { fys:[{fy, rows, added, replaced, dup, pp}] }` ถือสัญญาเช่าด้วย `ppSyncTakeLease_(svc, 0, importId)` ไม่ได้ → `apiError_('CONFLICT', 'PP กำลังซิงก์หรือนำเข้าอยู่ ลองใหม่อีกครั้งภายหลัง')`; คืนสัญญาใน `finally`; สำเร็จแล้ว `IMPORTS` → `committed` พร้อมจำนวน ลบ STAGE และ AUDIT `'pp.import'` `{importId, kind, fys, added, replaced, pp}`
  - `ppImportCancel_ {importId} → { cancelled: true }`; `ppImportsList_ {fy?, limit ≤ 30 (ค่าตั้งต้น 10)} → { rows:[{importId, kind, fys, fileNames, from, to, added, replaced, pp, by, at}] }` เฉพาะ `committed` ใหม่สุดก่อน
- กติกาแทนที่ (ข้อ 6.4): ครั้งบริการ: ภายในการนำเข้าเดียว แถวหลัง (ลำดับ `i`) ชนะเมื่อ `visit_key` ซ้ำ; ต่อปีงบ ข้อมูลใหม่ = แถวเดิมที่วันที่ไม่อยู่ในช่วงใด ∪ แถวที่นำเข้าของปีงบนั้น; ช่วงที่ไม่มีแถวของปีงบนั้นก็ยังลบแถวเดิมในช่วง Statement: เพิ่มเฉพาะ `stm_key` ที่ยังไม่มี

- [ ] **Step 1: เขียน test ที่ล้ม** (`tests/gas/pp-import.test.js`) ใช้ `loginAs`/`call` ของ CLAIM_STAFF:

```js
test('visits: begin → chunk → preview → commit stores rows and reports counts', ...);
test('replacement uses the file range: a stored visit inside the range but not in the file disappears; outside stays', ...);
test('a file with no PP visits but a range over stored data shows oldInRange in preview and removes them on commit', ...);  // Review Focus 1
test('two files in one import: the later row wins for the same HN+date+time', ...);
test('a file across 30 Sep / 1 Oct lands in two FYs', ...);
test('statement: Excel serial and B.E. text dates read; empty date not stored, counted in preview.undated', ...);  // Review Focus 3
test('statement: re-importing the same rows adds nothing (dupRows = rows)', ...);
test('statement rows with PP 0 are stored (REP evidence for the engine)', ...);
test('commit while the sync lease is held → CONFLICT; stage kept; commit again after release succeeds', ...);  // Review Focus 5
test('cell limit refuses commit and keeps the old data', ...);
test('chunk retry with an old seq writes nothing; a gap is refused', ...);
test('another user cannot chunk or commit', ...);
test('bad row cites row number and column name only', ...);   // message matches /^แถวที่ \d+: .+ ไม่ถูกต้อง$/ and has no HN
test('VIEWER and AUDITOR get FORBIDDEN; CLAIM_STAFF and ADMIN may import', ...);
test('no PII in results, IMPORTS, AUDIT', () => { assertNoPpPii([res, f.sheets.pp.IMPORTS, f.sheets.core.AUDIT]); });
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-import.test.js`
Expected: FAIL (`unknown action pp.import.begin` หรือ FORBIDDEN)

- [ ] **Step 3: เขียน `gas/src/PpImport.js` และแก้ Router/Roles ตาม Interfaces** (STAGE `data` = JSON ของแถวที่แปลงแล้ว)

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `node --test tests/gas/pp-import.test.js && npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpImport.js gas/src/Router.js gas/src/Roles.js tests/gas
git commit -m "feat(pp): pp.import.* staged imports into IRC-PP-DATA"
```

---

### Task 6: เครื่องคิดระบุตัวด้วยรหัสราคา รายการไม่ผ่านเกณฑ์ และชนิดงานใหม่

**Files:**
- Modify: `gas/src/PpEngineRules.js`, `gas/src/PpEngineBasket.js`, `gas/src/PpEngineRecon.js`, `gas/src/PpEngineExceptions.js`, `gas/src/PpEngineSummary.js`, `gas/src/PpSync.js` (เฉพาะ `PP_SYNC_TYPE_RANK`)
- Test: `tests/gas/pp-engine-code.test.js` (ใหม่), `tests/gas/pp-rules.test.js`

**Interfaces:**
- Produces:
  - alias ใหม่ใน `PP_ALIAS_RULE_DEFS_`: `DENTAL_ANC_500` (PPFS-005), `FPG_40` (PPFS-062), `TC_HDL_160` (PPFS-063), `CBC_ANEMIA_65` (PPFS-067) รูปเดียวกับ alias เดิม `officialName` ตรงกับ `name` ของรหัสนั้นใน `PP_PPFS_2569_` → alias 22
  - service ที่มี `price_code`: `deterministicOfficialPriceForService(s)` ใช้แถว `PRICES` ที่ `code === s.price_code` และ `rate > 0` (ไม่ดู `source`) กับ alias แรกที่ `priceCode` ตรง คืน `{...price, _matchScore:200, _deterministicRule: rule ? rule.id : '', _canonicalFund: price.category, _canonicalService: price.name}`; ไม่มีแถวราคา → `null`; `bestOfficialPriceForService` คืนผลนี้เมื่อมี `price_code`; ยอดที่ควรได้ = `rate × (s.qty || 1)` ไม่ใช้ `repeatableQty`/`maxQty` ของกฎ
  - service ที่ `ineligible === true`: จัดสรรเงิน Statement เหมือนบริการอื่น แล้วแถว recon ได้ `expected = 0`, `matchStatus = paid > 0 ? 'paid-ineligible' : 'ineligible'`, `ineligible_reason` คงไว้; `buildExceptionItems` ข้ามแถวนี้
  - `ppSummarize_`: `cards.matchRate` ไม่นับแถว `ineligible` ทั้งเศษและส่วน แถวของ `services` มี `ineligible` (จำนวนแถวที่ `ineligible`)
  - `EXCEPTION_META['ktb-missing'] = {label:'ยังไม่พบใน KTB', short:'ยังไม่พบ KTB', base:85, action:'ตรวจว่าส่งเบิกผ่าน Krungthai Digital Health แล้วหรือยัง และนำเข้า REP DKTP ล่าสุดที่ Seamless For DMIS', ...}`, `EXCEPTION_META['pp-candidate'] = {label:'อาจตกหล่นจาก PP Fee schedule', short:'อาจตกหล่น', base:50, action:'ตรวจเวชระเบียนว่าเป็นบริการ PP หรือไม่ ถ้าใช่ ให้แก้ PP Fee schedule ใน HOSxP แล้วนำเข้าไฟล์เดือนนั้นใหม่', ...}` (`css`/`desc` ตามแบบเดิม); `typeRank` และ `PP_SYNC_TYPE_RANK` เพิ่ม `'ktb-missing': 70`, `'pp-candidate': 40`

- [ ] **Step 1: เขียน test ที่ล้ม** (`tests/gas/pp-engine-code.test.js`) เรียก `G.ppRunEngine_` ตรงด้วย service ที่มี `price_code` (HN 99…):

```js
test('price_code picks the price row and rule, not the text', ...);   // service text 'อะไรก็ได้', price_code PPFS-062 → expected 40, rule FPG_40
test('price_code missing from PRICES → no price', ...);
test('pills qty 3 at PPFS-030 → expected 120', ...);
test('ineligible service without Statement: status ineligible, expected 0, no job', ...);
test('ineligible service paid by Statement at its price: status paid-ineligible, paid set, no statement-unmatched', ...);
test('postpartum basket 285 still pays PPFS-027 + PPFS-028 on one date', ...);
test('matchRate ignores ineligible rows; services rows count ineligible', ...);
test('new exception types are known and ranked the same in sync and engine', ...);
```

และใน `pp-rules.test.js` alias 22

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-engine-code.test.js tests/gas/pp-rules.test.js`
Expected: FAIL

- [ ] **Step 3: แก้ไฟล์เครื่องคิดตาม Interfaces** (ทุกชื่อใหม่ในไฟล์ `PpEngine*.js` มาจาก `X`/`state` เท่านั้น)

- [ ] **Step 4: รัน test ให้ผ่าน รวม parity และ scope**

Run: `npm test`
Expected: PASS (`pp-engine-parity`, `pp-engine-scope`, `pp-fixtures` ยังผ่าน)

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpEngine*.js gas/src/PpSync.js tests/gas
git commit -m "feat(pp): engine binds services by price code, handles ineligible items, knows ktb-missing and pp-candidate"
```

---

### Task 7: KTB: ตารางจับคู่และการอ่าน DKTP (`PpKtb.js`)

**Files:**
- Create: `gas/src/PpKtb.js`
- Modify: `gas/src/Config.js` (`SCHEMA.pp.KTB_MAP`), `gas/src/Setup.js`, `gas/src/Router.js`, `tests/helpers/pp-data.js` (`ktbRow`)
- Test: `tests/gas/pp-ktb.test.js`

**Interfaces:**
- Consumes: `dmisNormItem_`, `dmisNum_`, `dmisActiveRepDates_`, `DENY_CODES` ของ DMIS, Task 3 (`KtbGroup`, `RegItem`)
- Produces:
  - `SCHEMA.pp.KTB_MAP = ['item','ppfs_code','active','updated_at','updated_by']`; `setup()` → `seedIfEmpty_(pp.ss, 'KTB_MAP', ppKtbSeedRows_(), log, SCHEMA.pp)`
  - `PP_KTB_MAP_SEED_`: สองแถว `item` ตรงตัวตามเอกสาร KTB ข้อ 5.1 → `PPFS-062` และ `PPFS-063`; `ppKtbSeedRows_()` (`active:'Y'`, `updated_by:'setup'`)
  - `ppKtbMapOf_(rows) → Map<normItem, code>` เฉพาะ `active !== 'N'`
  - `ppKtbGroupResult_(rows, repDates) → { result:'paid'|'denied'|'sso', amount, rep, denyCode }` กติกาเดียวกับ `dmisDeriveCase_`: เดิน REP ตาม `repDates` แล้ว `rep_no`; REP แรกที่มีแถว `status === 'ชดเชย'` หรือ `add > 0` → `paid`, `amount` = Σ(pay + add) ของแถวใน REP นั้น; ไม่มี → `deny_code` ของ REP ล่าสุด: `KT099` → `sso` ไม่เช่นนั้น `denied`
  - `ppKtbRead_(svc, nowMs) → { groups: KtbGroup[], unmapped:[{item, rows, amount}], latestRepDate, stale, skipped:''|'not-installed'|'unreadable', warning }`: ไม่มี property `DMIS_SPREADSHEET_ID` → `skipped:'not-installed'`; อ่าน `REPS` ที่ `state === 'active'` และ `fund === 'DKTP'`; ไม่มี REP → ไม่อ่าน `ITEMS_DKTP`, `groups:[]`; จัดกลุ่ม `ppCid13_(pid)|service_date|code` (แถวที่ pid ไม่ใช่ 13 หลักไม่เข้ากลุ่ม); ชื่อและสิทธิจากแถว KTB; `denyText` จาก `DENY_CODES.description`; ข้อผิดพลาดตอนอ่าน → `skipped:'unreadable'`; `stale` = ไม่มี REP หรือ REP ล่าสุดเก่ากว่า `PP_KTB_STALE_DAYS` วัน คำเตือน (ตรงตัว): ไม่มี REP `'ยังไม่มี REP DKTP ใน Seamless For DMIS'`; เก่า `'REP DKTP ล่าสุดใน Seamless For DMIS เก่ากว่า 1 เดือน ควรนำเข้า REP ใหม่ก่อนเชื่อผล ยังไม่พบใน KTB'`; อ่านไม่ได้ `'อ่านข้อมูล KTB จาก Seamless For DMIS ไม่ได้ รอบนี้จึงไม่สร้างงาน ยังไม่พบใน KTB'`
  - `ppKtbCodesFor_(mapRows, prices) → Set<code>` = รหัสของคู่ที่ active ∩ รหัสใน `prices`
  - `PP_KTB_STATUS_TEXT_ = { 'ktb-paid':'จ่ายแล้วทาง KTB', 'ktb-denied':'KTB ไม่ชดเชย · ติดตามที่ DMIS', 'ktb-sso':'ประกันสังคมจ่าย (KT099)', 'ktb-waiting':'รอผล KTB', 'ktb-missing':'ยังไม่พบใน KTB' }` (Task 12 ตรวจว่า `STATUS_LABEL` ตรงกัน)
  - `ppKtbResolve_(items, { nowMs, skipped }) → { rows:[{item, status, reason, paid}], jobs:[{item, risk, anchorDate}] }` บริสุทธิ์ ตามเอกสาร KTB ข้อ 5.4 และเอกสาร PP ข้อ 9.1: มี `item.ktb` → `ktb-paid` (`paid` = amount, `reason` = เหตุผลของเกณฑ์ถ้า `ineligible`) / `ktb-denied` (`reason` = `'KTB ไม่ชดเชย · ' + denyCode + ' ' + denyText`) / `ktb-sso`; ไม่มีกลุ่ม: `ineligible` → `ineligible` (เหตุผลเดิม); `ppCid13_` ว่าง → `ineligible` `'ไม่มีเลขบัตร จับคู่ KTB ไม่ได้'`; `skipped` → `ktb-waiting` `'ยังอ่านข้อมูล KTB จาก DMIS ไม่ได้'`; ไม่เกิน `PP_KTB_WAIT_DAYS` วันนับจากวันรับบริการ → `ktb-waiting`; เกิน → `ktb-missing` และงาน `{risk: rate × qty, anchorDate: date + 180 วัน}`
  - `ppKtbAgg_(rows, fy, registryMonths:Set<yyyy-mm>, read) → { paid:{count, amount}, denied:{count}, sso:{count}, waiting:{count, amount}, missing:{count, amount}, hosxpMissed, noRegistryMonth, latestRepDate, stale, skipped, warning, unmapped }` นับเฉพาะรายการในปีงบ `fy`; `hosxpMissed` = รายการ src `KTB` ในเดือนที่ `registryMonths` มี, `noRegistryMonth` = ที่เหลือ
  - action `pp.ktbMap.save {rows:[{item, code, active}]}` cap `admin`: `item` 1–500 ตัว ทำให้เป็นรูปเดียวกันด้วย `dmisNormItem_` ห้ามซ้ำ, `code` `/^PPFS-\d{3}$/`, เขียนทั้งชีต AUDIT `'pp.ktbMap'` `{rows}`; คืน `{rows}`
- `tests/helpers/pp-data.js` เพิ่ม `ktbRow(o)` แถว `ITEMS_DKTP` (`DMIS_ITEM_COLUMNS`) ค่าตั้งต้น `rep_no:'DKTP690000000001'`, `pid: cid13('1', 990301)`, `service_date:'2026-10-05'`, `item` = ข้อความ FPG ของ seed, `pay:'40'`, `add:'0'`, `status:'ชดเชย'`, `deny_code:''` และ `dmisRep(o)` แถว `REPS` (`fund:'DKTP'`, `state:'active'`, `rep_date`)

- [ ] **Step 1: เขียน test ที่ล้ม** (`tests/gas/pp-ktb.test.js`)

```js
test('seed has the two exact REP texts → PPFS-062 / PPFS-063', ...);
test('group result: paid in a later REP after a denial → paid with that REP amount; latest KT099 → sso; other code → denied', ...);
test('item text with doubled spaces matches the map', ...);
test('only active DKTP REPs count; importing REP is ignored', ...);
test('DMIS not installed → skipped not-installed, no groups', ...);
test('DMIS installed but no DKTP REP and no ITEMS_DKTP sheet → no throw, warning "ยังไม่มี REP DKTP ใน Seamless For DMIS"', ...);  // Review Focus 4
test('latest REP 32 days old → stale warning; 31 days → not stale', ...);
test('unmapped items reported with rows and amount, no PID or name', ...);
test('resolve: paid / denied with DENY_CODES text / sso / waiting at 180 days / missing at 181 days with risk = rate × qty', ...);
test('resolve: ineligible without group stays ineligible; ineligible but paid → ktb-paid with the criteria reason; no 13-digit CID → reason', ...);
test('resolve: skipped DMIS → waiting with reason, no jobs', ...);
test('agg counts the FY only and splits KTB-only items by registry months', ...);
test('pp.ktbMap.save validates, dedupes after whitespace collapse, admin only, no PII', ...);
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-ktb.test.js`
Expected: FAIL

- [ ] **Step 3: เขียน `gas/src/PpKtb.js` และแก้ Config/Setup/Router ตาม Interfaces**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `node --test tests/gas/pp-ktb.test.js && npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpKtb.js gas/src/Config.js gas/src/Setup.js gas/src/Router.js tests/helpers/pp-data.js tests/gas/pp-ktb.test.js
git commit -m "feat(pp): KTB_MAP and DKTP evidence read from Seamless For DMIS"
```

---

### Task 8: ซิงก์จากที่เก็บ และเอาเส้นทาง Sheets ออก

**Files:**
- Modify: `gas/src/PpSync.js`, `gas/src/PpRead.js`, `gas/src/PpSettings.js`, `gas/src/PpStore.js`, `gas/src/Config.js` (`PP_RESULT_COLUMNS.SVC`), `gas/src/Services.js`, `gas/src/Router.js`, `tests/helpers/fakes.js`, `tests/helpers/pp.js`, `scripts/dev-data.mjs`, `scripts/dev-server.mjs`
- Delete: `gas/src/PpSource.js`, `tests/gas/pp-source.test.js`
- Create: `tests/fixtures/pp/visits.js`
- Test: `tests/gas/pp-sync.test.js` (เขียน `setup()` ใหม่), `tests/gas/pp-read.test.js`, `tests/gas/pp-settings.test.js`, `tests/gas/pp-store.test.js`, `tests/web/dev-data-pp.test.js`

**Interfaces:**
- Consumes: Task 3 (`ppBuildRegistry_`), Task 4 (`ppDataOf_`, `ppDataFys_`, `ppReadData_`), Task 6
- Produces:
  - `ppCountedOf_(settings, fy) → {[kind]: boolean}` คีย์ `fy.<fy>.counted` (JSON) ไม่มี → ค่าของปีงบก่อนหน้าที่ใกล้ที่สุดที่มี (ไม่ต่ำกว่า `FIRST_FY`) → ค่าตั้งต้น `defaultOn`
  - `ppItemToService_(E, item) → service` = `{ row:0, date, time, hn: E.normHN(hn), cid: E.normCID(cid), name, fund_sub: category, right_main: right, right_sub:'', rep_ref: E.normREP(rep), seq, ppfs: priceName, items:[priceName], service_type: priceName, source_sheet: category, claim_expected:null, claim_reference: vn, item_detail: label, aux_service_text:'', price_code: code, qty, ineligible: status === 'ineligible', ineligible_reason: reason, _key: key }`
  - `ppStmRowToEngine_(row) → statement` รูปเดียวกับที่ `ppParseStatementTabs_` เคยคืน (`type:'normal'`, `pp_paid`/`total_paid` เป็นตัวเลข, `pp_col_excel`/`pp_source` = `pp_col`, `pp_col_index` = 34 เมื่อ `pp_col === 'AI'`)
  - `ppSyncInputs_(svc, run, E) → { services, statements, extraSvc:[{item, status, reason, paid, route}], extraJobs:[], criteria, registryMonths }` (Task 9 เติม KTB)
  - `PP_RESULT_COLUMNS.SVC` ต่อท้าย `reason`, `route`
  - `PP_SVC_STATUSES = ['paid','partial','rep-confirmed','evidence-only','ambiguous','unpaid','ineligible','paid-ineligible','ktb-paid','ktb-denied','ktb-sso','ktb-waiting','ktb-missing']` ใน `PpRead.js`
  - `ppReasonGroup_(reason) → string` เปลี่ยน `นับไปแล้วเมื่อ <วันที่> (` เป็น `นับไปแล้ว (`
- ลำดับใน `ppSyncRun_`:
  1. `data = ppDataOf_(settings, fy)` ถ้า `!data.visitsN` → `apiError_('INVALID_INPUT', 'ยังไม่มีข้อมูลนำเข้าของปีงบ ' + fy)` ปีงบไม่มีราคา → ข้อความเดิม
  2. อ่าน `VISITS` ทุกปีงบใน `ppDataFys_` และ `STMROWS` ของ fy−1, fy, fy+1 ราคาและ `ppCountedOf_` ของทุกปีงบที่อ่าน
  3. `ppBuildRegistry_` แล้วเลือกรายการที่วันที่อยู่ใน [ต้นปีงบ − `PP_WINDOW_DAYS`, ปลายปีงบ + `PP_WINDOW_DAYS`]: `excluded` → `extraSvc` (status `ineligible`, route `none`) เฉพาะที่อยู่ในปีงบ; ที่เหลือ → `ppItemToService_`
  4. รายการให้ตรวจที่อยู่ในปีงบ → งาน `pp-candidate` รูปเดียวกับที่ `addException` สร้าง (`{type, serviceId, fund, service, hn, cid, name, date, rep, seq, expected:0, paid:0, financialRisk:0, reviewAmount:0, reason: reasons.join(' · '), recommendation, priority, score, days, source}`) คะแนนจาก `E.exceptionPriority('pp-candidate', 0, 0, date)` และ `anchor = {kind:'VIS', key: visit_key, svcKeys:[]}`
  5. เครื่องคิด → ตัดปีงบ → fold งาน (รวมงานจากข้อ 4) → `ppSummarize_` แล้ว: แถว `services` บวก `ineligible` ของแถว `excluded` (คีย์ `priceName` หรือ `label` ของชนิด สร้างแถวใหม่ `{service, rate:0, count:0, expected:0, paid:0, topStatus:'ineligible', price:null, ineligible:n}` ถ้ายังไม่มี) และ AGG ใหม่ `criteria` = `{ total, byReason:[{reason: ppReasonGroup_(r), count}], unknown: unknownLabels }` นับรายการในปีงบที่ `ineligible`/`excluded`
  6. แถว SVC ของ `extraSvc` ต่อท้ายแถวจากเครื่องคิด (`expected` 0, `paid` ตามแถว, `reason`, `route`) แถวจากเครื่องคิดได้ `reason = ineligible_reason || ''`, `route = 'stm'`
  7. ส่วนที่เหลือ (ช่องผล งาน การยืนยัน ตัวชี้ SYNC_LOG) เหมือนเดิม `tabs_read` = จำนวนปีงบที่อ่าน `tabs_skipped` = `'[]'`
- ซิงก์ทุกคืน: ปีงบที่เลือกได้คือ `ppDataFys_(settings)` ที่ `visitsN > 0` (แทน regex `service_ids`)
- `pp.sync.run` cap `pp.import`; ลบ action `pp.settings.saveFiles`, `pp.sources.check`
- ลบ: `PpSource.js` ทั้งไฟล์ (`ppParseServiceTabs_`, `ppAssignServiceKeys_`, `ppParseStatementTabs_` ฯลฯ ตรรกะฟิลด์ STM อยู่ใน `ppStmIn_` แล้ว), `ppSyncReadFile_`, `ppSourceOpen_`, `ppReadSourceTabs_`, `ppReadSourceMeta_`, `ppSetIdsOf_`, `ppSetIdList_`, `ppParseSheetId_`, `ppFyConfigured_`, `ppSettingsSaveFiles_`, `ppSourcesCheck_`, `svc.source` (Services.js และ fakes) และ `toTabs`/`PP_SVC_TAB_HEAD` ใน `tests/helpers/pp.js` เมื่อไม่มีผู้ใช้แล้ว
- `pp.settings.get` เลิกคืน `files`, `neighborHints` (payload ใหม่ทั้งหมดอยู่ Task 10)
- `pp.dashboard`: ไม่มีช่อง active และ `!visitsN` → `{fy, empty:'no-data'}`; มี `visitsN` แต่ยังไม่ซิงก์ → `'not-synced'`; มีช่อง active แต่ `!visitsN` → ผลเดิมพร้อม `staleSource:true`; เพิ่ม `criteria` (AGG) และ `missingMonths` (เดือนตั้งแต่ต้นปีงบถึงเดือนปัจจุบันหรือปลายปีงบที่ `data.months` ไม่มี เมื่อ `visitsN > 0`); `ppMonthDashboard_` ใช้เฉพาะแถว `route === 'stm'` ที่ไม่ใช่ `ineligible` กับยอดที่ควรได้และอัตราจับคู่
- `pp.services.list`: ตัวกรอง `status` รับค่าใน `PP_SVC_STATUSES` แถวมี `reason`, `route`; `pp.services.get` มี `reason`
- ข้อมูลจำลอง: `scripts/dev-data.mjs` `ppDevRows()` คืน `{visits69, stm69, visits70, stm70}` สร้างจาก `BH`-style labels (HN 99…) `seedPpDev(f, G, dev)` ใส่ราคา 2569 คัดลอก 2570 เขียนข้อมูลด้วย `ppDataCommitWrites_` แล้วซิงก์ทั้งสองปีงบ; `dev-server.mjs` เลิกส่ง `sources`

- [ ] **Step 1: เขียน test ที่ล้ม**
  - `tests/fixtures/pp/visits.js` ส่งออก `PP_VISITS` และ `PP_STMROWS` (สร้างด้วย `visit()`/`stmRow()`) ที่ให้ได้ `paid`, `unpaid`, `partial`, `statement-unmatched`, `ambiguous`, `residual`, รายการ `ineligible` (FPG อายุ 70), `excluded` (BRCA), และรายการให้ตรวจ (Z39.2)
  - `tests/gas/pp-sync.test.js`: `setup()` ใหม่ = `makeFakeSvc` + ราคา seed + `seedPpData(f, G, {visits: PP_VISITS, stm: PP_STMROWS})` แทน `toTabs`/`configure`; test lifecycle เดิม (A/B, lease, เพดานเซลล์, CASES/VERIFY, nightly, ไม่มี PII) ยังอยู่ โดยปรับ fixture ที่ใช้; เพิ่ม:

```js
test('FY without imported visits: manual sync refused with "ยังไม่มีข้อมูลนำเข้าของปีงบ 2569"; nightly skips it', ...);
test('old slot keeps showing with staleSource when the FY has no imported visits', ...);
test('re-import the same month, sync again: same svc_key set, verification still active, case still open', ...);  // Review Focus 2
test('TC/HDL counted in FY 2569 makes the FY 2570 TC/HDL ineligible "(ทุก 5 ปี)" in the FY 2570 sync', ...);
test('excluded items are SVC rows with status ineligible, route none, reason, and not in cards.expected', ...);
test('ineligible items reach the engine: STM money at their price is allocated, status paid-ineligible', ...);
test('pp-candidate job: score from base 50, risk 0, anchor VIS; the case survives a re-sync', ...);
test('criteria AGG groups "นับไปแล้วเมื่อ …" reasons and lists unknown labels', ...);
test('Sheets path is gone', () => { assert.equal(typeof G.ppParseServiceTabs_, 'undefined'); assert.equal(f.svc.source, undefined); });
test('pp.sync.run: CLAIM_STAFF allowed, AUDITOR forbidden', ...);
test('one FY sync with 5 stored FYs (~105,000 synthetic visits) finishes in under 30 s in Node', ...);  // print ms; GAS budget is 240 s
```

  - `pp-read.test.js`: `empty:'no-data'`, `missingMonths`, `criteria`, ตัวกรองสถานะใหม่, แถวมี `reason`
  - `dev-data-pp.test.js`: ข้อมูลจำลองเป็นของสังเคราะห์ และการซิงก์ได้ชนิดงาน `unpaid`, `partial`, `statement-unmatched`, `ambiguous`, `residual`, `pp-candidate`; ชนิดที่สร้างจากครั้งบริการไม่ได้ (เช่น `price-mismatch` เพราะไม่มียอดตั้งเบิกในไฟล์) อยู่ในรายการยกเว้นใน test พร้อมเหตุผลบรรทัดเดียว ห้ามยกเว้นสี่ชนิดแรก

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-sync.test.js tests/gas/pp-read.test.js tests/web/dev-data-pp.test.js`
Expected: FAIL

- [ ] **Step 3: เขียนโค้ดตาม Interfaces และลบเส้นทาง Sheets**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `npm test` แล้ว `grep -rn "svc.source\|ppParseServiceTabs_\|service_ids\|saveFiles\|sources.check" gas/src scripts tests/gas`
Expected: PASS และ grep ไม่พบอะไร

- [ ] **Step 5: Commit**

```bash
git add -A -- gas/src scripts tests
git commit -m "feat(pp): sync from IRC-PP-DATA through the registry builder; remove the Sheets source"
```

---

### Task 9: KTB ในรอบซิงก์

**Files:**
- Modify: `gas/src/PpSync.js`, `gas/src/PpRead.js`, `scripts/dev-data.mjs`
- Test: `tests/gas/pp-sync-ktb.test.js` (ใหม่), `tests/gas/pp-read.test.js`, `tests/web/dev-data-pp.test.js`

**Interfaces:**
- Consumes: Task 7 (`ppKtbRead_`, `ppKtbCodesFor_`, `ppKtbResolve_`, `ppKtbAgg_`), Task 8 (`ppSyncInputs_`)
- Produces (ใน `ppSyncInputs_` ตามลำดับเอกสาร PP ข้อ 9.1):
  1. `read = ppKtbRead_(svc, run nowMs)` ครั้งเดียวต่อรอบ ส่ง `read.groups` เข้า `ppBuildRegistry_`
  2. รายการในช่วงเวลาที่ `code` อยู่ใน `ppKtbCodesFor_(KTB_MAP, PRICES ของปีงบของรายการ)` และไม่ `excluded` เป็นรายการทาง KTB: ไม่เข้าเครื่องคิด → `ppKtbResolve_` → `extraSvc` (route `ktb`) เฉพาะที่อยู่ในปีงบ; งาน → `extraJobs` ชนิด `ktb-missing` (`financialRisk` = risk, `date` = วันรับบริการ, คะแนนจาก `E.exceptionPriority('ktb-missing', risk, 0, anchorDate)`, `reason` = `'ยังไม่พบใน KTB เกิน 180 วัน'`, `anchor = {kind:'SVC', key: item.key, svcKeys:[item.key]}`)
  3. รายการ src `KTB` เข้าทะเบียนเฉพาะที่อยู่ในปีงบที่ซิงก์
  4. AGG ใหม่ `ktb` = `ppKtbAgg_(rows, fy, registryMonths, read)` (`registryMonths` = เดือนที่มีรายการ src BH/DRUG/DX ในปีงบ); `read.warning` ไม่ว่าง → `run.warnings`
  5. แถว SVC ของรายการทาง KTB มี `rep` = เลข REP ของกลุ่ม (ไม่มีกลุ่ม → `rep` ของครั้งบริการ)
  6. สรุปรายเดือน รายกองทุน และรายบริการแสดงสถานะ KTB เป็นของตัวเอง: แถว `months`, `funds`, `services` ได้ช่อง `ktb` (จำนวนรายการทาง KTB ในแถวนั้น) แถว `services` ของรหัส KTB ที่ไม่มีในผลเครื่องคิดสร้างใหม่ `{service: priceName, rate:0, count, expected:0, paid:0, topStatus: สถานะ ktb-* ที่พบมากที่สุด, price: rate, ineligible:0, ktb: count}` ยอด `expected`/`paid` ของแถวเดิมไม่เปลี่ยน
  7. งาน `statement-unmatched` ที่ผู้ป่วยและวันที่ตรงกับรายการทาง KTB: ต่อท้ายเหตุผลด้วย `' · รายการเดียวกันเบิกทาง KTB: ' + priceName + ' (' + ป้ายสถานะ + ')'` (ป้ายสถานะคือ `PP_KTB_STATUS_TEXT_[status]` ของ Task 7)
- `cards.paid` ยังเป็นยอด Statement อย่างเดียว รายการทาง KTB ไม่อยู่ใน `cards.expected` และ `matchRate`; `cards.atRisk` และการ์ดหน้าแรกรวม `ktb-missing` (ผ่านงานที่ fold)
- `pp.dashboard` เพิ่ม `ktb` (AGG) และ `warnings` (คำเตือน KTB ของรอบล่าสุด); `ppMonthDashboard_` สร้าง `ktb` ของเดือนจากแถว `route === 'ktb'`
- ข้อมูลจำลอง: ใส่ REP DKTP ที่ active 1 ใบและแถว `ITEMS_DKTP` (เลขบัตรจาก `cid13`) ให้ได้ `ktb-paid`, `ktb-denied`, `ktb-sso`, `ktb-waiting`, `ktb-missing`; `dev-data-pp.test.js` เพิ่ม `ktb-missing` ในชนิดงานที่ต้องได้

- [ ] **Step 1: เขียน test ที่ล้ม** (`tests/gas/pp-sync-ktb.test.js`) ตั้ง DMIS ด้วย `dmisRep()`/`ktbRow()` และ property `DMIS_SPREADSHEET_ID`:

```js
test('BH FPG paid by KTB: SVC status ktb-paid, not in cards.expected, matchRate or cards.paid; AGG ktb.paid counts it', ...);
test('eligible FPG with no KTB group: day 180 → ktb-waiting, no job, no risk; day 181 → ktb-missing job, risk 40, in atRisk and the home card', ...);
test('ktb-missing days open start on day 181, not on the service date', ...);
test('age-out FPG with no group: ineligible, no ktb-missing; age-out FPG paid by KTB: ktb-paid with "อายุไม่อยู่ในเกณฑ์ (35–59 ปี)"', ...);
test('KTB-only group in the FY becomes an SVC row; a group outside the FY is not added; hosxpMissed vs noRegistryMonth', ...);
test('a paid KTB FPG earlier in the FY makes the later BH FPG "นับไปแล้วเมื่อ …", not ktb-missing', ...);
test('FPG switched off: its KTB groups are not added and FPG is not a KTB item', ...);
test('a map pair to a code missing from the FY prices has no effect', ...);
test('Statement money that only fits a KTB-code item becomes statement-unmatched; its reason names the KTB item and status', ...);
test('KTB rows carry the group REP; months, funds and services rows count ktb; an FPG-only service row shows a ktb-* topStatus', ...);
test('DMIS not installed or unreadable: warning in SYNC_LOG, items ktb-waiting, no ktb-missing', ...);
test('latest DKTP REP older than 31 days: warning in SYNC_LOG and pp.dashboard.warnings; jobs still made', ...);
test('no CID or name from KTB rows in results, SYNC_LOG or AUDIT', ...);  // assertNoPpPii plus the cid13 values used
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-sync-ktb.test.js`
Expected: FAIL

- [ ] **Step 3: เขียนโค้ดตาม Interfaces**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpSync.js gas/src/PpRead.js scripts/dev-data.mjs tests/gas tests/web/dev-data-pp.test.js
git commit -m "feat(pp): KTB evidence in the sync: ktb-* statuses, ktb-missing after 180 days, the ผ่าน KTB group"
```

---

### Task 10: หลังบ้านของหน้าตั้งค่า

**Files:**
- Modify: `gas/src/PpSettings.js`, `gas/src/Router.js`
- Test: `tests/gas/pp-settings.test.js`

**Interfaces:**
- Consumes: `ppCountedOf_`, `ppLimitText_`, `ppOfficialPriceRow_`, `ppImportsList_`, `ppKtbMapOf_`, AGG `criteria`/`ktb` ของช่อง active
- Produces:
  - `pp.settings.get {fy}` คืน `fy`, `data:{visitsN, stmN, months:[{month, visits}], missingMonths, imports}` (`imports` = `ppImportsList_` 10 แถวของปีงบ), `counted:[{kind, label, code, on, hasPrice}]` (ลำดับ `PP_BH_KINDS_`), `unknownLabels`, `prices` (แต่ละแถวมี `limit: ppLimitText_(code)`), `officialMissing:[{code, name, rate}]` (แถวของ `PP_PPFS_2569_` ที่ปีงบนี้ยังไม่มี รวมรหัสที่เอาออก), `ktbMap:{rows:[{item, code, active, inPrices}], unmapped}`, และช่องเดิม `canCopyFrom, ruleHealth, basketTotals, compositeTotals, sync, refSummary, patterns, promotable, staleVerifications`
  - `pp.counted.save {fy, counted:{[kind]: boolean}}` cap `admin`: ทุกคีย์ต้องเป็นชนิดที่รู้จัก (`'ไม่รู้จักชนิดรายการ'`) เขียน `fy.<fy>.counted` เป็นแผนที่ครบทุกชนิด AUDIT `'pp.counted'` `{fy, on:[kind], off:[kind]}` คืน `{fy, counted}`
  - `pp.prices.addOfficial {fy, codes:[1..20]}` cap `admin`: รหัสต้องอยู่ใน `PP_PPFS_2569_` และยังไม่มีในปีงบ (`'มีรหัสนี้ในปีงบนี้แล้ว'`) เพิ่มแถว `ppOfficialPriceRow_(code, fy)` พร้อม `updated_at`/`updated_by` AUDIT `'pp.prices'` `{fy, added}` คืน `{fy, prices}`

- [ ] **Step 1: เขียน test ที่ล้ม**

```js
test('settings.get: data months, missing months, last imports, counted switches, limits, officialMissing, ktbMap', ...);
test('counted: new FY inherits the previous FY; save writes all kinds and audits on/off; unknown kind refused', ...);
test('switching BRCA on without PPFS-064 shows hasPrice false; addOfficial PPFS-064 adds the row; a second add is refused', ...);
test('ktbMap.inPrices is false for a pair whose code the FY does not price', ...);
test('admin only; no PII in payloads or AUDIT', ...);
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/gas/pp-settings.test.js`
Expected: FAIL

- [ ] **Step 3: เขียนโค้ดตาม Interfaces**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- gas/src/PpSettings.js gas/src/Router.js tests/gas/pp-settings.test.js
git commit -m "feat(pp): settings payload for imported data, counted kinds, limits, official rows and the KTB map"
```

---

### Task 11: หน้าตั้งค่า PP Claim

**Files:**
- Modify: `web/js/views/pp-settings.js`, `web/js/pp/settings-model.js`
- Test: `tests/web/pp-settings.test.js`

**Interfaces:**
- Consumes: payload ของ Task 10, action `pp.counted.save`, `pp.prices.addOfficial`, `pp.ktbMap.save`
- Produces (`settings-model.js`): ลบ `parseSheetId`, `filesReady`, `FILES_NOT_READY_TEXT`; เพิ่ม `noDataText(fy) → 'ยังไม่มีข้อมูลนำเข้าของปีงบ ' + fy`, `countedPayload(rows) → {[kind]: boolean}`, `ktbNormItem(s)` (ตัดหัวท้ายและยุบช่องว่าง แบบ `dmisNormItem_`), `ktbMapValid(rows) → '' | 'กรอกชื่อรายการ KTB' | 'รหัส PPFS ต้องเป็นแบบ PPFS-001' | 'ชื่อรายการ KTB ซ้ำ'`
- การ์ดตามลำดับ: `1. ข้อมูลที่นำเข้า` · `2. รายการที่นับ` · `3. ตารางราคา PPFS` · `4. จับคู่รายการ KTB` · `5. สุขภาพของกฎ` · `6. ซิงก์` · `7. สรุปเลขอ้างอิง REP/SEQ` · `8. การยืนยันและตะกร้า`
  - ข้อมูลที่นำเข้า: ตาราง เดือน | ครั้งบริการ (เดือนใน `missingMonths` แสดง `ยังไม่มีข้อมูลนำเข้า` แบบเตือน), `แถว Statement <n> แถว`, ตารางการนำเข้า 10 ครั้งล่าสุด (เวลา ผู้นำเข้า ไฟล์ ชนิด เพิ่ม แทนที่ ยอด PP) และลิงก์ `#/import` "ไปศูนย์นำเข้าไฟล์"
  - รายการที่นับ: ช่องเลือกต่อชนิด `<label> (<code>)` ชนิดที่ไม่มีราคาแสดง `ไม่มีราคาในปีงบนี้` ปุ่ม `data-act="save-counted"` "บันทึกรายการที่นับ" และบรรทัด `ป้าย BH ที่ไม่รู้จัก <n> แบบ` พร้อมรายการป้ายและจำนวน
  - ตารางราคา: คอลัมน์ `ข้อจำกัด` (อ่านอย่างเดียว) ตัวเลือก `officialMissing` และปุ่ม `data-act="add-official"` "เพิ่มแถวจากตารางทางการ"
  - จับคู่รายการ KTB: แถวที่จับคู่แล้ว (แก้รหัสและเปิด/ปิดได้) แถว `!inPrices` แสดง `รหัสนี้ไม่อยู่ในตารางราคา PP ปีงบ <fy>` ตารางรายการที่ยังไม่จับคู่ (รายการ แถว ยอดเงิน ปุ่ม "เพิ่มคู่") ปุ่ม `data-act="save-ktb"` "บันทึกการจับคู่"
  - ซิงก์: `data.visitsN === 0` ปุ่มซิงก์ปิดและแสดง `noDataText(fy)`

- [ ] **Step 1: เขียน test ที่ล้ม** แก้ `SERVER` stub ให้เป็น payload ใหม่ และ:

```js
test('view uses exactly the PP actions it needs', ...);  // contains pp.settings.get, pp.counted.save, pp.prices.save, pp.prices.copyFrom,
                                                         // pp.prices.addOfficial, pp.ktbMap.save, pp.sync.run, pp.patterns.*, pp.verify.revoke; not saveFiles/sources.check
test('ktbNormItem matches dmisNormItem_ on doubled and edge spaces', ...);  // loadGas compare
test('ktbMapValid messages', ...);
test('save-counted posts the toggled map', ...);
test('add-official posts the chosen code', ...);
test('save-ktb with a duplicate item shows "ชื่อรายการ KTB ซ้ำ" and posts nothing', ...);
test('no imported data: sync button disabled with "ยังไม่มีข้อมูลนำเข้าของปีงบ 2570"', ...);
test('missing months are flagged in the imported-data card', ...);
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/web/pp-settings.test.js`
Expected: FAIL

- [ ] **Step 3: เขียนโค้ดตาม Interfaces**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- web/js/views/pp-settings.js web/js/pp/settings-model.js tests/web/pp-settings.test.js
git commit -m "feat(pp): settings page for imported data, counted kinds, official rows and the KTB map"
```

---

### Task 12: แดชบอร์ด ตรวจรายคน ศูนย์งาน และคู่มือ

**Files:**
- Modify: `web/js/pp/model.js`, `web/js/pp/view-util.js`, `web/js/views/pp-dashboard.js`, `web/js/pp/audit-model.js`, `web/js/views/pp-audit.js`, `web/js/pp/work-model.js`, `web/js/help/topics/pp.js`
- Test: `tests/web/pp-dashboard.test.js`, `tests/web/pp-audit.test.js`, `tests/web/pp-work.test.js`, `tests/web/pp-view-util.test.js`, `tests/web/help-content.test.js`

**Interfaces:**
- Consumes: `pp.dashboard` (`criteria`, `ktb`, `staleSource`, `missingMonths`, `warnings`, `services[].ineligible`), `pp.services.list` (`reason`, `route`), `PP_SVC_STATUSES`, `EXCEPTION_META`
- Produces:
  - `model.js`: empty `'no-data'` → `ยังไม่มีข้อมูลนำเข้าของปีงบ <fy>` แทน `'not-configured'`; `settingsHref` เปลี่ยนเป็น `emptyHref(empty, caps)` → `'#/import'` เมื่อ `'no-data'` และมี `pp.import`; `emptyStateHtml` ใช้ปุ่ม "ไปศูนย์นำเข้าไฟล์"; `dashboardModel` ส่งต่อ `criteria`, `ktb`, `staleSource`, `missingMonths`, `warnings`
  - แดชบอร์ด (`bodyHtml`): แถบ `ยังไม่มีข้อมูลนำเข้าของปีงบ <fy> ผลที่เห็นเป็นของรอบก่อนย้าย` เมื่อ `staleSource`; แถบ `เดือนที่ยังไม่มีข้อมูลนำเข้า: <เดือน, …>`; แถบคำเตือนจาก `warnings`; บรรทัด `ไม่นับตามเกณฑ์ <n> รายการ` พร้อมเหตุผลและจำนวน; กลุ่ม "ผ่าน KTB": `ได้รับ (นับใน DMIS)` (บาท), `KTB ไม่ชดเชย`, `ประกันสังคมจ่าย`, `รอผล KTB ภายใน 180 วัน` (รายการ บาท และ `ไม่นับเป็นความเสี่ยง`), `ยังไม่พบใน KTB เกิน 180 วัน` (รายการ บาท), `KTB จ่ายแต่ HOSxP ไม่ได้ติด PP: <n> รายการ`, `จาก KTB ในเดือนที่ยังไม่มีทะเบียน: <n> รายการ` (ซ่อนทั้งกลุ่มเมื่อทุกค่าเป็นศูนย์และไม่มีคำเตือน); ตารางรายบริการมีคอลัมน์ `ไม่นับ`; ตารางรายเดือน รายกองทุน และรายบริการมีคอลัมน์ `ผ่าน KTB` (ช่อง `ktb`)
  - `STATUS_LABEL` เพิ่ม `ineligible: 'ไม่ผ่านเกณฑ์'`, `'paid-ineligible': 'ได้เงินแม้เกินเกณฑ์'`, `'ktb-paid': 'จ่ายแล้วทาง KTB'`, `'ktb-denied': 'KTB ไม่ชดเชย · ติดตามที่ DMIS'`, `'ktb-sso': 'ประกันสังคมจ่าย (KT099)'`, `'ktb-waiting': 'รอผล KTB'`, `'ktb-missing': 'ยังไม่พบใน KTB'`; หน้าตรวจแสดงคอลัมน์เหตุผล และแถว `ktb-denied` มีลิงก์ `#/dmis/cases` "ติดตามที่ DMIS"
  - `TYPE_LABEL` เพิ่ม `'ktb-missing'`, `'pp-candidate'` ตาม `EXCEPTION_META`
  - คู่มือ `topics/pp.js`: บทนำบอกว่าข้อมูลมาจากศูนย์นำเข้าไฟล์ (ไม่ใช้ Google Sheets) การ์ดตั้งค่าเขียนใหม่ตามการ์ด 1–4 ของ Task 11 และหมายเหตุ: เกณฑ์ที่ตรวจ (อายุ เพศ คนไทย ข้อจำกัด) เกณฑ์ที่ตรวจไม่ได้ (เอกสารข้อ 8.7) และสถานะ KTB

- [ ] **Step 1: เขียน test ที่ล้ม**

```js
test('STATUS_LABEL keys equal PP_SVC_STATUSES; ktb-* labels equal PP_KTB_STATUS_TEXT_', ...);  // replaces the PP_MATCHED_STATUSES + ambiguous + unpaid check
test('TYPE_LABEL equals EXCEPTION_META labels incl. ktb-missing and pp-candidate', ...);
test('no-data empty state links #/import for pp.import users only', ...);
test('dashboard shows the stale-source banner, missing months, criteria line, the ผ่าน KTB group and the ไม่นับ column', ...);
test('ผ่าน KTB group hidden when all zero and no warning', ...);
test('audit row shows reason; ktb-denied links #/dmis/cases', ...);
test('help: PP topic says the data comes from the import hub and mentions no Google Sheets', ...);
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/web/pp-dashboard.test.js tests/web/pp-audit.test.js tests/web/pp-work.test.js tests/web/pp-view-util.test.js tests/web/help-content.test.js`
Expected: FAIL

- [ ] **Step 3: เขียนโค้ดตาม Interfaces**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- web/js/pp web/js/views/pp-dashboard.js web/js/views/pp-audit.js web/js/help/topics/pp.js tests/web
git commit -m "feat(pp): dashboard, audit, work and manual for criteria and KTB statuses"
```

---

### Task 13: อ่านคอลัมน์ PP จากไฟล์ในเบราว์เซอร์ (`pp-extract.js`)

**Files:**
- Create: `web/js/import/pp-extract.js`
- Test: `tests/web/pp-extract.test.js`

**Interfaces:**
- Consumes: `normText`, `toYmd`, `findHeaderRow` (`web/js/ar/util.js`), `parseTime`, `visitKey` (`web/js/ar/opd-map.js`); model รูป `{ sheetNames, sheets: {[name]: { rows: any[][] }} }` จาก `readWorkbookModel`
- Produces (บริสุทธิ์ ไม่มี DOM ไม่มีเครือข่าย):
  - `PP_VISIT_HEADERS = { rep:'สถานะ | REP No.', seq:'NHSO SEQ No.', date:'วันที่รับบริการ', time:'เวลา', vn:'Visit No.', hn:'HN', name:'ชื่อ-สกุล', age:'อายุ (ป-ด-ว)', cid:'เลขบัตร ปปช.', clinic:'ห้องตรวจ | แผนก', lmp:'LMP', gravida:'ครรภ์ที่', pdx:'PDx', sdx:'SDx', op:'Op', right:'สิทธิหลัก', bh:'PP Fee shedule', labs:'รายการตรวจ Lab', drugs:'รายการยา / เวชภัณฑ์', charges:'รายการค่าใช้จ่ายทั่วไป / อุปกรณ์ และอวัยวะเทียมในการบำบัดโรค' }` เทียบหัวด้วย `normText`; จำเป็น: `vn, hn, date, time, bh`
  - `PP_FP_DRUG_PATTERNS = ['\\bDMPA\\b', '\\bANNA\\b', '\\bEXLUTON\\b']`, `PP_PREG_LAB_PATTERN = 'pregnancy\\s*test'` (ต้องเท่ากับ `.source` ของ `PP_FP_DRUGS_` และ `PP_PREG_LAB_RE_` ใน gas)
  - `ppBracketEntries(text) → string[][]` แต่ละ `[ … ]` แยกด้วย `|` ตัดช่องว่าง
  - `ppVisitsFromModel(model) → { ok:true, sheet, rows, range:{from,to}, total, skipped } | { ok:false, missing: string[] }` ชีตแรกที่พบแถวหัว (ใน 15 แถวแรก); `range` จากวันที่ของ**ทุกแถว**; เก็บเฉพาะแถวที่เข้าตัวกรองข้อ 6.2 (BH มีค่า, ยาเข้า `PP_FP_DRUG_PATTERNS`, BT มี `ค่าฉีดคุมกำเนิด`, PDx/SDx มี Z12.1 หรือ Z39.2, lab เข้า `PP_PREG_LAB_PATTERN`, Op มี 27.24 หรือ 24.11); แถวคือ `{vn, hn, cid, name, age, date, time, right_main, rep, seq, clinic, lmp, gravida, bh, pdx, sdx, op, labs, fp_drugs:[{name, qty}], fp_charge}` (`rep` = ข้อความหลัง `|` ตัวสุดท้าย, `date`/`lmp` ด้วย `toYmd`, `time` ด้วย `parseTime`, `labs` = ชื่อ lab ช่องที่ 3 ของ BQ ไม่ซ้ำ ต่อด้วย `' | '`, `fp_drugs` = แถว BR ที่ชื่อยา (ช่องที่ 4) เข้า pattern พร้อมจำนวน (ช่องที่ 5)); แถววันที่/HN/เวลาอ่านไม่ได้นับใน `skipped`
  - `ppMergeVisitFiles(files:[{name, rows, range}]) → { rows, ranges }` แถวของไฟล์หลังชนะเมื่อ `visitKey(hn, date, time)` ซ้ำ
  - `ppStatementFromModel(model, { name }) → { sheets:[{ sheet, rows }], skipped: string[] }` ต่อชีต: แถวหัวใน 12 แถวแรกที่มี `REP`, `HN`, `PID`; ตำแหน่งคอลัมน์ด้วย pattern และค่าตั้งต้นเดียวกับ `ppParseStatementTabs_` เดิม (rep `/^REP$/i`→0, tran `/TRAN_ID/i`→2, hn `/^HN$/i`→3, pid `/^PID$/i`/`/ประชาชน/`→5, name `/ชื่อ.*สกุล/`→6, date `/วันเข้ารักษา/`→7, maininscl `/MAININSCL/i`→9, total `/ยอดชดเชยทั้งสิ้น|ยอดชดเชย$/`→37, source `/แหล่งข้อมูล/`→ไม่มี, seq `/^SEQ(?:\s*NO)?$/i`/`/NHSO SEQ/i`→38); PP ที่ลำดับ 34 (`ppCol:'AI'`) ถ้าแถวกว้าง ≥ 35 คอลัมน์ ไม่เช่นนั้นหัว `PP` ตัวสุดท้ายในแถวหัวหรือแถวถัดไป (`ppCol` = ชื่อคอลัมน์ + `'(PP)'`) ไม่พบ → ข้ามชีต; แถวคือค่าเซลล์ดิบ `{rep, tran, hn, pid, name, date, maininscl, pp, total, source, seq, file, sheet, ppCol}` (ตัวเลขคงเป็นตัวเลข) ข้ามแถวที่ไม่มี HN และ PID

- [ ] **Step 1: เขียน test ที่ล้ม** (model สังเคราะห์สร้างใน test: แถว 1 ชื่อรายงาน แถว 2 หัว 73 คอลัมน์ วางหัว PP ที่ตำแหน่งตามเอกสารข้อ 2.3)

```js
test('73-column HOSxP sheet: PP visits read by header name; range from all rows', ...);
test('55-column sheet without PP Fee shedule → ok false, missing ["PP Fee shedule"]', ...);
test('keep filter: BH, DMPA drug, ค่าฉีดคุมกำเนิด, Z12.1 in SDx, Z39.2, Pregnancy Test lab, Op 27.24 kept; plain visit dropped', ...);
test('REP after the bar, B.E. yyyymmdd date, time HHMM, unique lab names, FP drug rows with qty', ...);
test('later file wins for the same HN+date+time; ranges per file', ...);
test('statement detail sheet: header row 12, PP at AI; a 30-column sheet uses the PP header; a summary sheet skipped', ...);
test('statement raw values kept (serial date stays a number)', ...);
test('patterns mirror the backend', ...);  // loadGas: PP_FP_DRUGS_.map(d => d.re.source), PP_PREG_LAB_RE_.source
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/web/pp-extract.test.js`
Expected: FAIL

- [ ] **Step 3: เขียน `web/js/import/pp-extract.js` ตาม Interfaces**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- web/js/import/pp-extract.js tests/web/pp-extract.test.js
git commit -m "feat(pp): read PP columns from HOSxP and STM workbooks in the browser"
```

---

### Task 14: ปลายทาง PP บนศูนย์นำเข้า

> **⚠️ ตรวจกับโค้ดจริงของศูนย์นำเข้าก่อนเริ่ม** งานนี้เขียนตามแผนศูนย์นำเข้า phase 1 (`docs/superpowers/plans/2026-12-23-irc-import-hub.md` Task 3–8) ซึ่งยังสร้างไม่เสร็จตอนเขียนแผนนี้ เริ่มได้เมื่อ phase 1 รวมเข้า main แล้วเท่านั้น: rebase branch นี้บน main ใหม่ อ่าน `web/js/import/*` และ `web/js/views/import-hub.js` จริง แล้วยึด**พฤติกรรม**ในข้อนี้ ชื่อไฟล์ ฟังก์ชัน id และจุดต่อให้ตามโค้ดจริง ถ้าต่างจากที่เขียนไว้ บันทึกความต่างใน ledger

**Files:**
- Modify: `web/js/import/hub-files.js`, `web/js/import/hub-filelist.js`, `web/js/views/import-hub.js`, `web/js/nav.js`, คู่มือของหน้าศูนย์นำเข้า
- Create: `web/js/import/pp-import-run.js`, `web/js/import/hub-pp-step.js`
- Test: `tests/web/import-hub-pp.test.js`, test ของ hub ที่ได้รับผล

**Interfaces:**
- Consumes: Task 13, action `pp.import.*` (Task 5), `pp.sync.run` (cap `pp.import`), `chunkRows`/`CHUNK_SIZE`/`RETRYABLE` ของ `web/js/dmis/import-run.js`
- Produces:
  - `DESTINATIONS` เพิ่ม `{ id:'pp-visits', cap:'pp.import', types:['SETUP'], label: () => 'PP Claim: ทะเบียนบริการ' }` และ `{ id:'pp-statement', cap:'pp.import', types:['REP'], label: () => 'PP Claim: Statement' }`; `destinationsOf(option, caps = [])` ใส่ `skip: !caps.includes(d.cap)` ช่อง "ส่งเข้า" แสดง `<label> · ข้าม (ไม่มีสิทธิ์)`
  - ตอนอ่านไฟล์ (ก่อนทิ้ง model) เมื่อผู้ใช้มี `pp.import`: `f.pp = { visits: ppVisitsFromModel(model), statement: ppStatementFromModel(model, { name }) }`; ไฟล์ชนิด SETUP ที่ `visits.ok === false` แสดง `ไม่มีคอลัมน์ <ชื่อ, …> จึงไม่ส่งเข้า PP` ปลายทางอื่นของไฟล์ทำงานตามปกติ
  - `runPpImport(api, { kind, fileNames, rows, ranges }, { onProgress, retries = 3, sleep }) → { importId, preview }` (`pp.import.begin` ไม่ลองซ้ำ → `pp.import.chunk` ทีละ 500 แถว ลองซ้ำเมื่อ error อยู่ใน `RETRYABLE` → `pp.import.preview`; error มี `importId`), `commitPpImport(api, importId)`, `cancelPpImport(api, importId)` (กลืน error)
  - `mountPpStep(box, { api, msgEl, getFiles, pageBusy, onChange }) → { working(), reset(), refresh() }` ขั้น "PP Claim" แยกจากขั้นตั้งหนี้และ REP ไม่รอขั้นอื่น: ปุ่ม "ตรวจ PP" (รวมไฟล์ HOSxP ด้วย `ppMergeVisitFiles` แล้ว `runPpImport` ของ visits และ statement) แสดงสรุป: ต่อปีงบ ครั้งบริการที่จะเก็บ ช่วงวันที่ที่แทนที่ ครั้งบริการเดิมในช่วง (เตือนเมื่อมากกว่าที่จะเก็บ) จำนวน BH ต่อชนิด ป้ายที่ไม่รู้จัก แถว Statement ใหม่/ซ้ำ ยอด PP แถวใหม่ และ `แถว Statement ไม่มีวันที่ <n> แถว ยอด PP <x> บาท ไม่ถูกเก็บ`; ปุ่ม "นำเข้า PP" commit ทีละชนิด แล้วซิงก์ปีงบที่เปลี่ยนทีละปีงบ (น้อยไปมาก) แสดง `ซิงก์ปีงบ <fy>: <ผล>`; CONFLICT → `PP กำลังซิงก์หรือนำเข้าอยู่ ลองใหม่อีกครั้งภายหลัง`; ซิงก์ล้มแสดงปุ่ม "ซิงก์ใหม่" ข้อมูลที่นำเข้ายังอยู่; "ยกเลิก" เรียก `cancelPpImport`
  - เมนู: แถว "ศูนย์นำเข้าไฟล์" เห็นได้เมื่อมี `ar.import` หรือ `pp.import` และย้ายกลุ่มตามหมายเหตุของแผนศูนย์นำเข้า Task 8; คู่มือของหน้าศูนย์นำเข้าบอกว่าไฟล์เข้า PP ด้วย

- [ ] **Step 1: เขียน test ที่ล้ม** (`tests/web/import-hub-pp.test.js`, fake DOM)

```js
test('user without pp.import sees "PP Claim: ทะเบียนบริการ · ข้าม (ไม่มีสิทธิ์)" and no PP step', ...);
test('55-column HOSxP file: "ไม่มีคอลัมน์ PP Fee shedule จึงไม่ส่งเข้า PP"; the AR setup destination still listed', ...);
test('ตรวจ PP: begin → chunks of 500 → preview, summary per FY and the undated line', ...);
test('นำเข้า PP: commit visits then statement, then pp.sync.run per changed FY ascending', ...);
test('commit CONFLICT shows the busy text and keeps the check result for retry', ...);
test('a failing PP step leaves the AR steps working', ...);
```

- [ ] **Step 2: รัน test ให้ล้ม**

Run: `node --test tests/web/import-hub-pp.test.js`
Expected: FAIL

- [ ] **Step 3: เขียนโค้ดตาม Interfaces และโค้ดจริงของ hub**

- [ ] **Step 4: รัน test ให้ผ่าน**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add -- web/js/import web/js/views/import-hub.js web/js/nav.js web/js/help tests/web
git commit -m "feat(import): PP Claim destinations on the import hub"
```

---

### Task 15: ทดลองกับข้อมูลจริงในเครื่อง (session หลักเท่านั้น ไม่ใช่ test ใน repo)

> ห้าม subagent ทำงานนี้ ห้ามเขียนข้อมูลผู้ป่วยลงดิสก์ (รวม scratchpad) พิมพ์เฉพาะตัวเลขรวม ไม่ใช้ระบบจริง ไม่ commit อะไรจากงานนี้

- [ ] **Step 1: HOSxP ผ่าน Node** สคริปต์ใน scratchpad อ่าน `data-private/.../ข้อมูลรับบริการผู้ป่วยนอก sep-nov69.xls` ด้วย SheetJS → `workbookToModel` → `ppVisitsFromModel` พิมพ์: จำนวนครั้งบริการทั้งไฟล์ ช่วงวันที่ ครั้งบริการที่เก็บ ครั้งบริการที่มี BH และจำนวนป้ายต่อชนิด
Expected: BH 5,104 ครั้งบริการ 5,934 ป้าย จำนวนต่อป้ายตรงตารางเอกสารข้อ 2.3 (ไฟล์ 94 MB เกินเพดานไฟล์ของหน้า จึงทดลองไฟล์นี้ผ่าน Node)

- [ ] **Step 2: ขั้นสร้างทะเบียน** `loadGas` → `ppVisitIn_` ทุกแถว → `ppBuildRegistry_` กับราคา seed 2569/2570 พิมพ์จำนวนตามสถานะและ `ppReasonGroup_` และรายการให้ตรวจตามเหตุผล
Expected: รายการให้ตรวจ Z39.2 6, Pregnancy Test 46, Op 1; FPG อายุนอก 35–59 ประมาณ 307 (เอกสาร KTB ข้อ 9)

- [ ] **Step 3: STM 4 ไฟล์ บน dev server** `npm run dev` วางไฟล์ STM ทั้ง 4 ไฟล์ที่ `#/import` ตรวจ PP แล้วนำเข้า ซิงก์ปีงบ 2570
Expected: แถว PP > 0 ของ UCS 567 แถว สิทธิอื่น 33 แถว 7,725 บาท (นับจาก `STMROWS_2570_*` ของ fake store พิมพ์ตัวเลขรวม) หน้า PP ทั้ง 4 หน้าเปิดได้ไม่มี error ใน console

- [ ] **Step 4: บันทึกผล** ตัวเลขรวมลง ledger ของแผน ถ้าไม่ตรง หาสาเหตุด้วย superpowers:systematic-debugging ก่อนแก้

---

## หลังรวมงาน (เจ้าของทำ)

1. `clasp push` (ตามขั้นใน memory: pull ของจริงมาเทียบก่อน แล้ว `--force`) และ Deploy New version
2. รัน `setup()`: สร้าง `IRC-PP-DATA` ปรับ `PRICES` (บันทึกจำนวนที่ลบและแก้) และใส่ `KTB_MAP`
3. นำเข้าไฟล์ HOSxP ต.ค. 68–ก.ย. 69 ทีละเดือน และ STM ของปีงบ 2569 ที่ศูนย์นำเข้า (เอกสารข้อ 12)
