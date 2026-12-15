# IRC แผน 1: แกนระบบ + ย้าย TLM Claim — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** สร้างแกนของ Intelligence Revenue Center (หลังบ้าน Apps Script "IRC Hub" ที่มีล็อกอิน บทบาท การปิดข้อมูล ประวัติการใช้งาน + หน้าเว็บ static ที่มีโครงหน้าจอและหน้าการ์ด) แล้วย้าย TLM Claim เข้ามา พร้อมชุดเครื่องมือปิดลิงก์ TLM เดิม

**Architecture:** หน้าเว็บ ES modules ไม่มี build step วางบน GitHub Pages คุยกับ IRC Hub ผ่าน `POST text/plain` JSON ชุดเดียว ตรรกะหลังบ้านเขียนเป็นไฟล์ .js ที่ใช้ global scope ร่วมกัน (แบบ Apps Script) และเรียกบริการของ Google ผ่านวัตถุ `svc` ที่ฉีดเข้าไป เทสต์จึงโหลดโค้ดเดียวกันใน Node `vm` พร้อม `svc` ปลอมได้ ข้อมูล TLM ดึงจาก endpoint เดิมผ่าน proxy ฝั่งหลังบ้าน แล้วปิดชื่อ/เลขบัตรก่อนส่งออก

**Tech Stack:** Google Apps Script V8 + clasp, Google Sheets, Node ≥ 22 (`node --test`, `node:vm`), vanilla ES modules, Chart.js 4.4.7, SheetJS 0.20.3, lucide 0.263.0, GitHub Actions + GitHub Pages

**Spec:** `docs/specs/2026-12-15-irc-phase1-design.md`

**แผนนี้เป็นแผนที่ 1 จาก 3:** แผน 2 = Seamless DMIS, แผน 3 = ย้าย CHART/AR/INST/Super-ERP และปิดลิงก์เดิมที่เหลือ แผนนี้ทำตามลำดับการสร้างข้อ 1–2 ในหัวข้อ 12 ของ spec

## Global Constraints

- หน้าเว็บไม่มี build step: ES modules + `<script>` จาก CDN ล็อกเวอร์ชัน: `https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js`, `https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js`, `https://cdn.jsdelivr.net/npm/lucide@0.263.0/dist/umd/lucide.min.js`, ฟอนต์ Sarabun จาก Google Fonts
- ห้ามใช้ Tailwind CDN, Babel ในเบราว์เซอร์, React UMD
- ธีม emerald `#059669`, ฟอนต์ Sarabun, ข้อความหน้าจอภาษาไทย, แสดงวันที่เป็น พ.ศ., ปีงบ = 1 ต.ค.–30 ก.ย. (ธ.ค. 2569 = ปีงบ 2570)
- คำขอ: `POST` body `text/plain;charset=utf-8` = JSON `{ "action": "<โมดูล>.<คำสั่ง>", "token": "...", ...params }`
- คำตอบ: `{ "ok": true, "data": ..., "meta": { "masked": bool, "cachedAt": iso|null, "unmaskUntil": iso|null } }` หรือ `{ "ok": false, "error": { "code", "message" } }`; รหัส: `AUTH_REQUIRED`, `FORBIDDEN`, `LOCKED`, `INVALID_INPUT`, `CONFLICT`, `UPSTREAM_FAILED`, `INTERNAL` (`masked`/`cachedAt` ตาม spec หัวข้อ 9; `unmaskUntil` เพิ่มเพื่อให้แถบบนนับถอยหลังได้)
- ทุก path ใน `web/` เป็น relative (ไม่ขึ้นต้นด้วย `/`) เพราะ GitHub Pages เสิร์ฟใต้ `/<ชื่อ repo>/`
- PIN: ตัวเลข 6–12 หลัก (`/^\d{6,12}$/`), เก็บ `sha256Hex(salt + ':' + pepper + ':' + pin)`, pepper ใน Script Property `PIN_PEPPER`; ผิด 5 ครั้งล็อก 15 นาที; session อายุ 6 ชั่วโมงแบบต่ออายุ (21600 วินาที); สิทธิ์เปิดข้อมูล 15 นาที (900 วินาที)
- รูปแบบปิดข้อมูล: ชื่อ `นาย ยอด*** แสน***`, เลขบัตร `123******0123` (ตาม IP Dashboard เดิม)
- ห้ามมีชื่อหรือเลขบัตรเต็มใน AUDIT, log, ข้อความ error; ห้าม commit ไฟล์ `.xlsx`, โฟลเดอร์ `data-private/` และโฟลเดอร์ระบบเดิมทั้ง 5
- หน้าเว็บเรียกได้เฉพาะ `HUB_URL` และ CDN ข้างบน; ห้ามแสดงเลขสมมติ/เลข 0 ระหว่างโหลด และเมื่อไม่มีข้อมูลต้องแสดง "ยังไม่มีข้อมูล"
- ห้ามแก้ไฟล์ในโฟลเดอร์ระบบเดิมทั้ง 5
- ทุกการตรวจสิทธิ์ทำที่หลังบ้าน (ตาราง `ACTIONS` + `requireCap_`) การซ่อนปุ่มในหน้าเว็บเป็นแค่ความสะดวก

## Review Focus

1. **session หายกลางคัน** (CacheService ลบก่อนครบ 6 ชม. หรือหมดอายุ): ผู้ใช้ต้องถูกพาไปหน้าเข้าสู่ระบบและกลับมาหน้าเดิมหลังล็อกอิน ไม่ใช่เห็น error ดิบ → เทสต์ใน Task 11 (`api` ส่ง `auth-required` พร้อม `returnTo`) + ตรวจมือใน Task 13
2. **endpoint TLM เดิมตอบเป็น HTML / `{"error":"forbidden"}` / ไม่ใช่ JSON** (สิทธิ์ถูกเปลี่ยนหรือรหัสลับไม่ตรงหลังปิดลิงก์): หลังบ้านต้องตอบ `UPSTREAM_FAILED` ภาษาไทย และหน้าแรกต้องแสดง "โหลดไม่สำเร็จ" เฉพาะการ์ด TLM → เทสต์ใน Task 7 และ Task 9
3. **คำค้นที่เป็นเลขบัตร/ชื่อเต็ม** ต้องไม่ถูกบันทึกลง AUDIT และคำตอบแบบปิดข้อมูลต้องไม่มีเลขบัตร/ชื่อจริงอยู่ที่ใดใน JSON → เทสต์ใน Task 8
4. **ข้อความจากชีตที่มี HTML/script** (ชื่อ หมายเหตุ รายการ) ต้องแสดงเป็นตัวอักษร → เทสต์ใน Task 11 (`html`) และ Task 15 (แถวผู้ป่วย)
5. **ข้อมูลต้นทางใหญ่เกิน 100 KB** ต้อง cache เป็นหลายชิ้น และถ้าชิ้นใดหายต้องดึงใหม่ ไม่ใช่ได้ JSON เสีย → เทสต์ใน Task 7

---

## โครงไฟล์

```
.gitignore  package.json  README.md
.github/workflows/pages.yml
docs/setup/01-ติดตั้งหลังบ้าน.md  02-เผยแพร่หน้าเว็บ.md  03-ปิดลิงก์-TLM-เดิม.md
gas/.clasp.json.example
gas/src/appsscript.json
gas/src/Config.js     ค่าคงที่, SCHEMA, UPSTREAMS
gas/src/Util.js       วันที่/ปีงบ/ตัวเลข
gas/src/Errors.js     apiError_
gas/src/Roles.js      ตารางสิทธิ์
gas/src/Mask.js       ปิดข้อมูล
gas/src/Audit.js      audit_, audit.export
gas/src/Auth.js       login/session/unmask
gas/src/Admin.js      จัดการผู้ใช้, ดูประวัติ
gas/src/Upstream.js   proxy + cache แบ่งชิ้น
gas/src/Tlm.js        โมดูล TLM
gas/src/Home.js       home.summary
gas/src/Router.js     actionTable_, handle_, metaConfig_
gas/src/Main.js       doPost/doGet (บาง)
gas/src/Services.js   makeServices_ (Google จริง)
gas/src/Store.js      makeSheetStore_ (Sheets จริง)
gas/src/Setup.js      setup(), makeUpstreamKey(), clearUpstreamCache()
scripts/dev-server.mjs  scripts/dev-data.mjs
tests/helpers/gas.js  tests/helpers/fakes.js  tests/fixtures/tlm-upstream.js
tests/repo-hygiene.test.js  tests/gas/*.test.js  tests/web/*.test.js
web/index.html  web/css/app.css
web/js/config.js bus.js html.js format.js session.js api.js router.js nav.js shell.js app.js
web/js/ui/cmdk.js modal.js toast.js charts.js export.js
web/js/views/home.js login.js account.js admin-users.js admin-audit.js tlm-dashboard.js tlm-patients.js
```

**กติกาของโค้ด `gas/src/`:** ระดับบนสุดของไฟล์มีได้แค่การประกาศ `function` และ `const` ที่เป็นค่าคงที่ตรง ๆ ห้ามอ้างถึงฟังก์ชันหรือค่าของไฟล์อื่นตอนโหลด (ใช้ได้เฉพาะตอนเรียก) เพราะ Apps Script โหลดไฟล์ตามลำดับ ทุกฟังก์ชันที่ไม่ใช่จุดเข้า (`doGet`, `doPost`, `setup`, `makeUpstreamKey`, `clearUpstreamCache`) ลงท้ายด้วย `_` ไฟล์ที่เรียก `SpreadsheetApp`/`CacheService`/`UrlFetchApp`/`Utilities`/`PropertiesService`/`ContentService` ได้มีแค่ `Services.js`, `Store.js`, `Main.js`, `Setup.js`

**วัตถุ `svc` (สัญญาระหว่างตรรกะกับ Google):**

```js
svc = {
  store(db: 'core'): {
    read(sheet: string): Object[],                       // แถวเป็น object ตามหัวคอลัมน์แถว 1, ทุกค่าเป็น string
    append(sheet: string, rows: Object[]): void,         // แปลงทุกค่าเป็น String ก่อนเขียน (ของจริงและของปลอมเหมือนกัน)
    update(sheet: string, keyCol: string, key: string, patch: Object): boolean,
  },
  cache: { get(key): string|null, put(key, value: string, ttlSec: number): void, remove(key): void,
           getAll(keys: string[]): Object, putAll(map: Object, ttlSec: number): void, removeAll(keys: string[]): void },
  props: { get(key): string|null, set(key, value: string): void, remove(key): void },
  http:  { fetchText(url: string): { status: number, text: string } },
  clock: { nowIso(): string /* '2026-12-15T10:00:00+07:00' */, nowMs(): number, today(): string /* 'YYYY-MM-DD' เวลาไทย */ },
  crypto:{ sha256Hex(s: string): string, uuid(): string },
}
```

**`ctx` (ผู้เรียกของแต่ละคำขอ):** `{ user: {username, displayName, role}|null, role: 'PUBLIC'|ROLE, caps: string[], token: string|null, unmasked: boolean, unmaskUntil: string|null, cachedAt: string|null }` — handler ที่ตอบจาก cache ตั้ง `ctx.cachedAt` แล้ว Router ใส่ลง `meta.cachedAt`

**ไม่อยู่ในแผนนี้ (ไปแผน 2–3):** สเปรดชีต IRC-DMIS และค่าตั้งต้นกองทุน/รหัสใน `setup()`, `admin.settings.*` (ค่าแรกที่ต้องใช้คือรหัสหน่วยบริการของ DMIS), การค้น Ctrl+K ในข้อมูล DMIS, ตัวเลขบนการ์ดของโมดูลที่ยังไม่ย้าย (แผนนี้แสดงเป็นป้าย "ระบบเดิม" ตาม spec หัวข้อ 12), Gemini

---

### Task 1: โครง repo, ตัวโหลดเทสต์ และ Util

**Files:**
- Create: `.gitignore`, `package.json`, `README.md`, `gas/src/Config.js`, `gas/src/Util.js`, `tests/helpers/gas.js`, `tests/repo-hygiene.test.js`, `tests/gas/util.test.js`

**Interfaces:**
- Produces: `loadGas(): { ctx, ev(expr: string): any }` (tests/helpers/gas.js — รันทุก `gas/src/*.js` เรียงตามชื่อใน `vm.createContext({ console })` เดียวกัน; ฟังก์ชันอ่านจาก `ctx.name_`, ค่าคงที่ผ่าน `ev('CONFIG')`)
- Produces (Util.js): `fyOfYmd_(ymd: string): number`, `fyOptions_(currentFy: number): number[]`, `parseDateLoose_(v: any): {y,m,d,ymd,monthKey}|null`, `toNumeric_(v: any): number|null`, `normalizeLongNumber_(v: any): string`, `pickFirst_(obj: Object, keys: string[]): any` (คืน `''` ถ้าไม่พบ)
- Produces (Config.js): `const CONFIG = { HOSPITAL_NAME: 'รพ.เสลภูมิ', TIMEZONE: 'Asia/Bangkok' }` (Task ถัดไปเพิ่ม key)

- [ ] **Step 1: ตั้ง repo**

`.gitignore`:
```
data-private/
IP-Dashboard-main/
Medical-Receivable-Management-System-main/
SMART-INSTRUMENTS-main/
SMART-TLM-main/
Super-ERP-main (2)/
node_modules/
gas/.clasp.json
*.xlsx
```
`package.json`: `{ "name": "intelligence-revenue-center", "private": true, "type": "module", "engines": { "node": ">=22" }, "scripts": { "test": "node --test", "dev": "node scripts/dev-server.mjs" } }` — ไม่มี dependencies
`README.md`: 5–10 บรรทัด ภาษาไทย: ระบบนี้คืออะไร, ลิงก์ไป spec และ `docs/setup/`
Run: `git init -b main`

- [ ] **Step 2: เขียนเทสต์ที่ล้มเหลว** `tests/gas/util.test.js` และ `tests/repo-hygiene.test.js`

```js
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
const { ctx: G } = loadGas();

test('fyOfYmd_ boundary', () => {
  assert.equal(G.fyOfYmd_('2026-09-30'), 2569);
  assert.equal(G.fyOfYmd_('2026-10-01'), 2570);
  assert.equal(G.fyOfYmd_('2026-12-15'), 2570);
});
test('fyOptions_', () => assert.deepEqual(G.fyOptions_(2570), [2570, 2569, 2568, 2567, 2566]));
test('parseDateLoose_ formats', () => {
  assert.equal(G.parseDateLoose_('31/10/2026').ymd, '2026-10-31');
  assert.equal(G.parseDateLoose_('31/10/2569').ymd, '2026-10-31');        // พ.ศ. > 2500 ลบ 543
  assert.equal(G.parseDateLoose_('2026-10-31T00:00:00.000Z').ymd, '2026-10-31');
  assert.equal(G.parseDateLoose_('2026/10/31').monthKey, '2026-10');
  assert.equal(G.parseDateLoose_(45940).ymd, '2025-10-10');              // Excel serial
  assert.equal(G.parseDateLoose_('32/01/2026'), null);
  assert.equal(G.parseDateLoose_(''), null);
  assert.equal(G.parseDateLoose_('abc'), null);
});
test('toNumeric_', () => {
  assert.equal(G.toNumeric_('1,234.50'), 1234.5);
  assert.equal(G.toNumeric_('#N/A'), null);
  assert.equal(G.toNumeric_(''), null);
  assert.equal(G.toNumeric_(0), 0);
});
test('normalizeLongNumber_ scientific', () => {
  assert.equal(G.normalizeLongNumber_('1.10012345678E+12'), '1100123456780');
  assert.equal(G.normalizeLongNumber_('1103700000011'), '1103700000011');
});
```
`tests/repo-hygiene.test.js`: ถ้ามี `.git` ให้รัน `git ls-files` (ผ่าน `node:child_process`) แล้ว assert ว่าไม่มีไฟล์ลงท้าย `.xlsx` และไม่มี path ขึ้นต้น `data-private/` หรือชื่อโฟลเดอร์ระบบเดิมทั้ง 5

- [ ] **Step 3: รันเทสต์ ต้องล้มเหลว**

Run: `npm test`
Expected: FAIL (`loadGas` ยังไม่มี / ฟังก์ชันไม่ถูกนิยาม)

- [ ] **Step 4: เขียน `tests/helpers/gas.js`, `gas/src/Config.js`, `gas/src/Util.js`**

`parseDateLoose_` port จาก `parseServiceDate` ของ TLM เดิม (`SMART-TLM-main/SMART-TLM-main/index.html` บรรทัด 277–326): Excel serial 20000–100000 ใช้ `Date.UTC(1899,11,30) + serial*86400000`, ตัดส่วน `T…`, แทน `.` และ `-` ด้วย `/`, รองรับ `yyyy/mm/dd` และ `dd/mm/yyyy`, ปี > 2500 ลบ 543, ตรวจเดือน 1–12 วัน 1–31 คืน `{y, m, d, ymd:'YYYY-MM-DD', monthKey:'YYYY-MM'}` (ค.ศ.) `normalizeLongNumber_` port จาก `normalizeLongNumberString` (บรรทัด 221–239) `toNumeric_` port จาก `toNumeric` (บรรทัด 212–218) `pickFirst_` port จาก `pickFirstNonEmpty` `fyOfYmd_`: ปี ค.ศ. + 543, ถ้าเดือน ≥ 10 บวก 1 — ไม่ใช้ `Date` เพื่อตัดปัญหาเขตเวลา

- [ ] **Step 5: รันเทสต์ ต้องผ่าน**

Run: `npm test`
Expected: PASS ทั้งหมด

- [ ] **Step 6: Commit**

```bash
git add .gitignore package.json README.md gas tests docs/specs docs/superpowers
git commit -m "chore: scaffold IRC repo, gas test loader, date/FY utils"
```

---

### Task 2: Errors และตารางสิทธิ์

**Files:**
- Create: `gas/src/Errors.js`, `gas/src/Roles.js`, `tests/gas/roles.test.js`

**Interfaces:**
- Produces (Errors.js): `const ERROR_MESSAGES` (code → ข้อความไทยตั้งต้น), `apiError_(code: string, message?: string): Error` (มี `.apiCode`, `.apiMessage`), `isApiError_(e): boolean`
  - ข้อความตั้งต้น: `AUTH_REQUIRED` 'กรุณาเข้าสู่ระบบ', `FORBIDDEN` 'ไม่มีสิทธิ์ใช้งานส่วนนี้', `LOCKED` 'บัญชีถูกล็อกชั่วคราว กรุณาลองใหม่ภายหลัง', `INVALID_INPUT` 'ข้อมูลที่ส่งมาไม่ถูกต้อง', `CONFLICT` 'มีงานอื่นกำลังทำอยู่ หรือข้อมูลซ้ำ', `UPSTREAM_FAILED` 'ดึงข้อมูลจากระบบต้นทางไม่สำเร็จ', `INTERNAL` 'เกิดข้อผิดพลาดในระบบ'
- Produces (Roles.js): `const ROLES = ['VIEWER','EXECUTIVE','AUDITOR','CLAIM_STAFF','ADMIN']`, `capsOf_(role: string): string[]`, `can_(role, cap): boolean`, `requireCap_(ctx, cap): void` (ไม่มีสิทธิ์: ถ้า `ctx.role === 'PUBLIC'` โยน `AUTH_REQUIRED` ไม่อย่างนั้นโยน `FORBIDDEN`)

ตารางสิทธิ์ (ตาม spec หัวข้อ 6 + `account` สำหรับคำสั่งของบัญชีตัวเอง + `view.hn` ตาม 7.4):

| cap | PUBLIC | VIEWER | EXECUTIVE | AUDITOR | CLAIM_STAFF | ADMIN |
|---|---|---|---|---|---|---|
| view.summary | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| account, view.reports | | ✓ | ✓ | ✓ | ✓ | ✓ |
| view.individual | | | ✓ | ✓ | ✓ | ✓ |
| unmask, view.hn, dmis.cases.edit | | | | ✓ | ✓ | ✓ |
| dmis.import, inst.price.edit, dmis.dnap.individual | | | | | ✓ | ✓ |
| admin | | | | | | ✓ |

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** — table-driven ครอบทุกช่องของตารางข้างบน (ทั้ง ✓ และว่าง) และ:

```js
test('requireCap_ public → AUTH_REQUIRED, viewer → FORBIDDEN', () => {
  assert.throws(() => G.requireCap_({ role: 'PUBLIC', caps: G.capsOf_('PUBLIC') }, 'view.reports'), e => e.apiCode === 'AUTH_REQUIRED');
  assert.throws(() => G.requireCap_({ role: 'VIEWER', caps: G.capsOf_('VIEWER') }, 'view.individual'), e => e.apiCode === 'FORBIDDEN');
});
test('apiError_ default message', () => assert.equal(G.apiError_('FORBIDDEN').apiMessage, 'ไม่มีสิทธิ์ใช้งานส่วนนี้'));
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/roles.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `Errors.js`, `Roles.js`**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `node --test tests/gas/roles.test.js` Expected: PASS
- [ ] **Step 5: Commit** — `git add gas/src/Errors.js gas/src/Roles.js tests/gas/roles.test.js && git commit -m "feat(hub): api errors and role capability matrix"`

---

### Task 3: การปิดข้อมูล

**Files:**
- Create: `gas/src/Mask.js`, `tests/gas/mask.test.js`

**Interfaces:**
- Consumes: `can_` (Task 2)
- Produces: `thaiClusters_(s): string[]`, `maskName_(v): string`, `maskCid_(v): string`, `maskHn_(v): string`, `maskId_(v): string`, `maskPerson_(rec: Object, fields: {name?, cid?, hn?, id?}, ctx): Object` (คืนสำเนา; `ctx.unmasked` → ไม่ปิด; `hn` ไม่ปิดเมื่อ `can_(ctx.role,'view.hn')`; ชื่อ/เลขบัตร/id ปิดเสมอเมื่อไม่ได้ขอเปิด)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('maskName_', () => {
  assert.equal(G.maskName_('นาย ยอดชาย แสนดี'), 'นาย ยอด*** แสน***');
  assert.equal(G.maskName_('นางสาว สมหญิง ใจดี'), 'นางสาว สมห*** ใจ***');
  assert.equal(G.maskName_('นาย  ยอดชาย   แสนดี'), 'นาย ยอด*** แสน***');
  assert.equal(G.maskName_('นาย ชื่อ ทดสอบ'), 'นาย ชื่*** ทดส***');           // สระ/วรรณยุกต์ติดตัวอักษร
  assert.equal(G.maskName_('นาย ยอด*** แสน***'), 'นาย ยอด*** แสน***');
  assert.equal(G.maskName_('#N/A'), '-'); assert.equal(G.maskName_(''), '-');
});
test('maskCid_/maskHn_/maskId_', () => {
  assert.equal(G.maskCid_('1103700012345'), '110******2345');
  assert.equal(G.maskCid_('1-1037-00012-34-5'), '110******2345');
  assert.equal(G.maskCid_('123'), '***'); assert.equal(G.maskCid_(''), '-');
  assert.equal(G.maskHn_('0012345'), '00***45'); assert.equal(G.maskHn_('1234'), '****');
  assert.equal(G.maskId_('ANTIHIV-11069-5601-2010765'), 'ANT' + '*'.repeat(20) + '765');
  assert.equal(G.maskId_('1103700012345'), '110******2345');
});
test('maskPerson_ by role and unmask', () => {
  const rec = { name: 'นาย ยอดชาย แสนดี', cid: '1103700012345', hn: '0012345' };
  const ex = G.maskPerson_(rec, { name: 'name', cid: 'cid', hn: 'hn' }, { role: 'EXECUTIVE', unmasked: false });
  assert.deepEqual(ex, { name: 'นาย ยอด*** แสน***', cid: '110******2345', hn: '00***45' });
  const au = G.maskPerson_(rec, { name: 'name', cid: 'cid', hn: 'hn' }, { role: 'AUDITOR', unmasked: false });
  assert.equal(au.hn, '0012345'); assert.equal(au.cid, '110******2345');
  assert.deepEqual(G.maskPerson_(rec, { name: 'name', cid: 'cid', hn: 'hn' }, { role: 'CLAIM_STAFF', unmasked: true }), rec);
  assert.equal(rec.cid, '1103700012345');                                   // ไม่แก้ต้นฉบับ
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/mask.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `Mask.js`** — `thaiClusters_`/`maskName_`/`maskCid_` port ตรงจาก IP Dashboard (`IP-Dashboard-main/IP-Dashboard-main/index.html` บรรทัด 246–277 รวม `TITLES`, `maskWord`) `maskHn_`: ว่าง/`#N/A` → `'-'`, ยาว ≤ 4 → ดาวทั้งหมด, นอกนั้น 2 ตัวแรก + ดาว + 2 ตัวท้าย `maskId_`: 13 หลักล้วน → `maskCid_`, ยาว ≤ 6 → ดาวทั้งหมด, นอกนั้น 3 ตัวแรก + ดาว (ยาวเท่าเดิม) + 3 ตัวท้าย
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `node --test tests/gas/mask.test.js` Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(hub): server-side masking helpers"` (add เฉพาะสองไฟล์)

---

### Task 4: ล็อกอิน, session, ขอเปิดข้อมูล และประวัติการใช้งาน

**Files:**
- Create: `gas/src/Audit.js`, `gas/src/Auth.js`, `tests/helpers/fakes.js`, `tests/gas/auth.test.js`
- Modify: `gas/src/Config.js` (เพิ่ม `SCHEMA`, ค่า TTL และ PIN)

**Interfaces:**
- Consumes: `apiError_`, `capsOf_`, `ROLES` (Task 2)
- Produces (Config.js):
  - `SCHEMA = { core: { USERS: ['username','display_name','role','pin_hash','salt','active','failed_count','locked_until','created_at'], AUDIT: ['ts','username','role','action','module','target','detail'], SETTINGS: ['key','value','updated_at','updated_by'] } }`
  - `CONFIG.SESSION_TTL_SEC = 21600`, `CONFIG.UNMASK_TTL_SEC = 900`, `CONFIG.LOCK_AFTER_FAILS = 5`, `CONFIG.LOCK_MINUTES = 15`, `CONFIG.PIN_RE = /^\d{6,12}$/`, `CONFIG.USERNAME_RE = /^[a-z0-9._-]{3,32}$/`
- Produces (Audit.js): `audit_(svc, ctx, action: string, module: string, target: string, detail?: Object): void` — append ลง `AUDIT` (`ts = svc.clock.nowIso()`, `username = ctx.user ? username : '-'`, `role = ctx.role`, `detail = JSON.stringify(detail || {})`)
- Produces (Auth.js):
  - `publicCtx_(): ctx`
  - `hashPin_(svc, salt, pin): string` (ไม่มี `PIN_PEPPER` → `apiError_('INTERNAL')`)
  - `createUser_(svc, {username, displayName, role, pin}): void` (ตรวจ `USERNAME_RE`, `ROLES`, `PIN_RE`; ซ้ำ → `CONFLICT`; `active='TRUE'`, `failed_count='0'`)
  - `resolveSession_(svc, token): ctx` (ไม่มี/ไม่พบ → `publicCtx_()`; พบ → ต่ออายุ cache `sess:<token>` อีก 21600 วินาที; อ่าน `unmask:<token>`)
  - `revokeUserSessions_(svc, username): void` (ลบทุก token ใน `sessidx:<username>` ซึ่งเป็น JSON array ของ token)
  - คำสั่ง (รูปแบบ `fn(params, ctx, svc)`): `authLogin_({username, pin}) → {token, user, caps}`, `authLogout_() → {}`, `authMe_() → {user, caps, unmaskUntil}`, `authChangePin_({oldPin, newPin}) → {}`, `authUnmask_({reason}) → {unmaskUntil}`
- Produces (tests/helpers/fakes.js): `makeFakeSvc({ now = '2026-12-15T10:00:00+07:00', props = {}, fetch } = {}) → { svc, sheets, cacheMap, propsMap, setNow(iso), fetchCalls: string[] }` — store ในหน่วยความจำ (`sheets.core.USERS` เป็น array ของ object, ค่าเป็น string), cache (ครบทุกเมธอดของ `svc.cache`) ที่หมดอายุตาม `setNow`, `sha256Hex` ด้วย `node:crypto`, `uuid` ด้วย `crypto.randomUUID()`, `http.fetchText` เรียก `fetch(url)` ที่ส่งเข้ามาและบันทึกลง `fetchCalls`; `now: 'real'` = ใช้เวลาจริงของเครื่อง (สำหรับ dev server)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** (สร้าง svc ด้วย `props: { PIN_PEPPER: 'pep' }` และผู้ใช้ด้วย `createUser_`)

```js
test('login ok: token, caps, audit without pin', () => {
  const r = G.authLogin_({ username: 'claim1', pin: '123456' }, G.publicCtx_(), svc);
  assert.ok(r.token.length >= 32); assert.equal(r.user.role, 'CLAIM_STAFF');
  assert.ok(r.caps.includes('unmask'));
  assert.equal(G.resolveSession_(svc, r.token).user.username, 'claim1');
  const a = sheets.core.AUDIT.at(-1); assert.equal(a.action, 'login.ok'); assert.ok(!a.detail.includes('123456'));
});
test('stored hash never contains pin; salts differ', () => { /* pin_hash ≠ pin, ไม่มี '123456', salt ของสองผู้ใช้ต่างกัน */ });
test('wrong pin, unknown user, inactive user → same INVALID_INPUT message', () => {
  // ทั้งสามกรณี e.apiCode === 'INVALID_INPUT' และ e.apiMessage === 'ชื่อผู้ใช้หรือ PIN ไม่ถูกต้อง'
});
test('5 failures lock 15 minutes, then reset', () => {
  // ผิด 4 ครั้ง → INVALID_INPUT; ครั้งที่ 5 → LOCKED; PIN ถูกตอนล็อก → LOCKED
  // setNow('2026-12-15T10:16:00+07:00') → PIN ถูก → สำเร็จ และ failed_count === '0'
  // AUDIT มีแถว 'login.fail' 5 แถว และ detail ไม่มี PIN
});
test('session slides and expires', () => {
  // login 10:00 → setNow '2026-12-15T15:59:00+07:00' → resolveSession_ ได้ผู้ใช้ (ต่ออายุถึง 21:59)
  // → setNow '2026-12-15T21:58:00+07:00' ยังได้ (ต่ออายุถึง 03:58) → setNow '2026-12-16T03:59:00+07:00' → PUBLIC
});
test('logout removes session; changePin', () => {
  // logout → resolveSession_ เป็น PUBLIC
  // changePin oldPin ผิด → INVALID_INPUT; newPin '12345' → INVALID_INPUT; สำเร็จแล้ว login ด้วย PIN ใหม่ได้ และ AUDIT 'pin.change'
});
test('unmask 15 minutes with reason', () => {
  // reason '' → INVALID_INPUT ('กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร')
  // reason 'ตรวจสอบเคลม' → unmaskUntil === '2026-12-15T10:15:00+07:00'; resolveSession_ → unmasked true
  // setNow 10:16 → unmasked false; AUDIT action 'unmask' detail มี reason
});
test('revokeUserSessions_ kills all tokens of a user', () => { /* login สองครั้ง → revoke → ทั้งสอง token เป็น PUBLIC */ });
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/auth.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `fakes.js`, `Audit.js`, `Auth.js`, เพิ่ม Config** — token = `svc.crypto.uuid() + svc.crypto.uuid()` ตัด `-`; cache `sess:<token>` = JSON `{username, displayName, role}`; เวลาล็อก/หมดอายุเก็บเป็น ISO และเทียบด้วย `Date.parse`; `authUnmask_` ไม่ตรวจ cap เอง (Router ตรวจ — Task 5)
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `node --test tests/gas/auth.test.js` Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(hub): pin login, sliding sessions, unmask grant, audit log"`

---

### Task 5: Router, จุดเข้า web app และ `meta.config`

**Files:**
- Create: `gas/src/Router.js`, `gas/src/Main.js`, `tests/gas/router.test.js`

**Interfaces:**
- Consumes: Task 2–4
- Produces:
  - `actionTable_(): { [action]: { fn, cap } }` — ฟังก์ชัน (ไม่ใช่ const) เพื่อให้อ้างฟังก์ชันข้ามไฟล์ตอนเรียก; Task นี้ลงทะเบียน: `meta.config` (view.summary), `auth.login` (view.summary), `auth.me` (view.summary), `auth.logout` (account), `auth.changePin` (account), `auth.unmask` (unmask)
  - `handle_(req: Object, svc, table = actionTable_()): Response`
  - `metaConfig_() → { hospital: 'รพ.เสลภูมิ', today, currentFy, fyOptions }`
  - Main.js: `doPost(e)` → `JSON.parse(e.postData.contents)` → `handle_(…, makeServices_())` → `ContentService` JSON; body parse ไม่ได้ → `INVALID_INPUT`; `doGet()` → `{ ok: true, data: { service: 'IRC Hub', version: CONFIG.VERSION } }` (เพิ่ม `CONFIG.VERSION = '1.0.0'`)

ลำดับใน `handle_`: ตรวจ `req` เป็น object และ `action` เป็น string → หา action (ไม่พบ → `INVALID_INPUT` 'ไม่รู้จักคำสั่ง') → `ctx = resolveSession_(svc, req.token)` → `requireCap_(ctx, def.cap)` → `data = def.fn(params, ctx, svc)` โดย `params` = req ที่ตัด `action` และ `token` → `{ ok:true, data, meta:{ masked: !ctx.unmasked, cachedAt: ctx.cachedAt || null, unmaskUntil: ctx.unmaskUntil } }` error ที่ไม่ใช่ `apiError_` → `console.error('INTERNAL', action, e && e.name)` แล้วตอบ `INTERNAL` ด้วยข้อความตั้งต้นเท่านั้น (ห้ามใช้ `e.message`)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('meta.config on 2026-12-15', () => {
  const r = G.handle_({ action: 'meta.config' }, svc);
  assert.equal(r.ok, true); assert.equal(r.data.currentFy, 2570);
  assert.deepEqual(r.data.fyOptions, [2570, 2569, 2568, 2567, 2566]); assert.equal(r.meta.masked, true);
});
test('unknown action / bad request', () => {
  assert.equal(G.handle_({ action: 'nope' }, svc).error.code, 'INVALID_INPUT');
  assert.equal(G.handle_(null, svc).error.code, 'INVALID_INPUT');
});
test('cap enforcement through handle_', () => {
  assert.equal(G.handle_({ action: 'auth.unmask', reason: 'abc' }, svc).error.code, 'AUTH_REQUIRED');
  assert.equal(G.handle_({ action: 'auth.unmask', token: execToken, reason: 'abc' }, svc).error.code, 'FORBIDDEN');
  const ok = G.handle_({ action: 'auth.unmask', token: claimToken, reason: 'ตรวจเคลม' }, svc);
  assert.equal(ok.ok, true);
  assert.equal(G.handle_({ action: 'auth.me', token: claimToken }, svc).meta.masked, false);
});
test('unexpected error → INTERNAL without leaking message', () => {
  const table = { ...G.actionTable_(), 'test.boom': { cap: 'view.summary', fn: () => { throw new Error('นาย ก 1103700012345'); } } };
  const r = G.handle_({ action: 'test.boom' }, svc, table);
  assert.equal(r.error.code, 'INTERNAL'); assert.ok(!JSON.stringify(r).includes('1103700012345'));
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/router.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `Router.js`, `Main.js`** (Main.js ไม่มีเทสต์หน่วย — บางที่สุด)
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS ทั้งหมด
- [ ] **Step 5: Commit** — `git commit -m "feat(hub): request router with capability checks and safe errors"`

---

### Task 6: จัดการผู้ใช้, ดูประวัติ และบันทึกการส่งออก

**Files:**
- Create: `gas/src/Admin.js`, `tests/gas/admin.test.js`
- Modify: `gas/src/Audit.js` (เพิ่ม `auditExport_`), `gas/src/Router.js` (ลงทะเบียนคำสั่ง)

**Interfaces:**
- Consumes: `createUser_`, `hashPin_`, `revokeUserSessions_`, `audit_`
- Produces (ทุกตัว cap `admin` ยกเว้น `audit.export`):
  - `admin.users.list` → `adminUsersList_() → { users: [{ username, displayName, role, active: bool, locked: bool }] }` (ห้ามมี `pin_hash`, `salt`)
  - `admin.users.save` → `adminUsersSave_({ username, displayName, role, active, pin? }) → {}` (ผู้ใช้ใหม่ต้องมี `pin`; ผู้ใช้เดิมเปลี่ยน role/active/displayName ได้ และถ้าเปลี่ยน role หรือปิดบัญชีให้ `revokeUserSessions_`; ห้ามลดสิทธิ์หรือปิดบัญชีตัวเอง → `INVALID_INPUT` 'ไม่สามารถลดสิทธิ์หรือปิดบัญชีของตัวเองได้'; AUDIT `user.save` โดย detail = `{ role, active }`)
  - `admin.users.resetPin` → `adminUsersResetPin_({ username, newPin }) → {}` (ล้าง `failed_count`/`locked_until`; AUDIT `user.resetPin`)
  - `admin.audit.list` → `adminAuditList_({ from?, to?, username?, action?, page = 1 }) → { rows, total, page, pageSize: 50 }` (ใหม่สุดก่อน; `from`/`to` เป็น `YYYY-MM-DD` เทียบกับ 10 ตัวแรกของ `ts`)
  - `audit.export` (cap `view.individual`) → `auditExport_({ module, rowCount, masked }) → {}` (AUDIT action `export` ถ้า `masked === false` ใช้ action `export.unmasked`)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** — list ไม่มี key `pin_hash`/`salt`; EXECUTIVE เรียก `admin.users.list` ผ่าน `handle_` → `FORBIDDEN`; สร้างผู้ใช้ใหม่แล้ว `auth.login` ได้; ADMIN เปลี่ยน role ตัวเองเป็น VIEWER → `INVALID_INPUT`; เปลี่ยน role ผู้อื่น → token เดิมของผู้นั้นกลายเป็น PUBLIC; `admin.audit.list` กรอง `username` + ช่วงวัน คืนใหม่สุดก่อน และ `pageSize === 50`; `audit.export` masked:false → แถว `export.unmasked`
- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/admin.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `Admin.js`, `auditExport_`, ลงทะเบียนใน `actionTable_`**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(hub): admin user management, audit viewer, export logging"`

---

### Task 7: Proxy ไปยัง endpoint เดิม + cache แบ่งชิ้น

**Files:**
- Create: `gas/src/Upstream.js`, `tests/gas/upstream.test.js`
- Modify: `gas/src/Config.js`

**Interfaces:**
- Produces (Config.js): `UPSTREAMS = { TLM: { url: 'https://script.google.com/macros/s/AKfycbxhNa_7IHWSZbk53HLB2cuv4fcet9NI-x8iGg0cFziSdln8V0nRVbTwsp_Oa8yDi70k/exec' } }`, `CONFIG.UPSTREAM_TTL_SEC = 300`, `CONFIG.CACHE_CHUNK_CHARS = 30000` (CacheService จำกัด 100 KB ต่อค่า และอักษรไทยใช้ 3 ไบต์ใน UTF-8 จึงต้องไม่เกิน ~33,000 ตัวอักษรต่อชิ้น)
- Produces (Upstream.js):
  - `upstreamUrl_(svc, key): string` — Script Property `UPSTREAM_URL_<KEY>` แทน URL ตั้งต้นได้; ถ้ามี `UPSTREAM_KEY_<KEY>` ต่อท้าย `k=<ค่า>` (ใช้ `?` หรือ `&` ให้ถูก)
  - `cachePutJson_(svc, key, obj, ttlSec): void`, `cacheGetJson_(svc, key): Object|null` — `<key>:n` = จำนวนชิ้น, `<key>:<i>` = ชิ้นละ ≤ 30000 ตัวอักษร, อ่าน/เขียนด้วย `getAll`/`putAll`; ชิ้นใดหายหรือ parse ไม่ได้ → `null`
  - `fetchUpstream_(svc, key): { body: Object, fetchedAt: string }` — cache key `up:<KEY>` เก็บทั้งก้อน `{body, fetchedAt}`; ไม่มีใน cache → `svc.http.fetchText(url)`, `fetchedAt = svc.clock.nowIso()`; `status !== 200`, ข้อความขึ้นต้น `<`, parse ไม่ได้, หรือได้ object ที่มี `error` แต่ไม่มี `data` → `apiError_('UPSTREAM_FAILED')` (กรณี HTML และ `error` ใช้ข้อความ 'ระบบต้นทางปฏิเสธการเข้าถึง'); ข้อความ error ห้ามมี URL หรือรหัสลับ
  - `clearUpstreamCache_(svc, key): void`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('caches within TTL, refetches after', () => { /* เรียกสองครั้ง fetchCalls.length === 1; setNow +301s → 2 */ });
test('HTML / 500 / not-json / {"error":"forbidden"} → UPSTREAM_FAILED', () => { /* สี่กรณี */ });
test('large Thai payload split into chunks; missing chunk → refetch', () => {
  // payload มีข้อความไทย JSON ยาว ~100000 ตัวอักษร → Number(cacheMap 'up:TLM:n') >= 4 และทุกชิ้นยาว ≤ 30000
  // ลบ 'up:TLM:1' → เรียกอีกครั้ง fetchCalls.length === 2 และ body deepEqual กับ payload เดิม
});
test('fetchedAt kept from first fetch', () => { /* เรียกตอน 10:00 แล้ว setNow 10:03 → fetchedAt ยังเป็น '2026-12-15T10:00:00+07:00' */ });
test('secret key and url override', () => {
  // props UPSTREAM_KEY_TLM='s3cr3t' → fetchCalls[0] endsWith '/exec?k=s3cr3t'
  // props UPSTREAM_URL_TLM='https://x/exec?a=1' → 'https://x/exec?a=1&k=s3cr3t'
});
test('error text leaks neither url nor key', () => { /* JSON.stringify(handle_ response ของ action ที่เรียก fetchUpstream_) ไม่มี 's3cr3t' และ 'AKfycb' */ });
```
(เทสต์สุดท้ายลงทะเบียน action ทดสอบผ่านพารามิเตอร์ `table` ของ `handle_`)

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/upstream.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `Upstream.js`, เพิ่ม Config**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(hub): cached proxy to legacy endpoints"`

---

### Task 8: โมดูล TLM ฝั่งหลังบ้าน

**Files:**
- Create: `gas/src/Tlm.js`, `tests/fixtures/tlm-upstream.js`, `tests/gas/tlm.test.js`
- Modify: `gas/src/Router.js`

**Interfaces:**
- Consumes: `fetchUpstream_`, `parseDateLoose_`, `toNumeric_`, `normalizeLongNumber_`, `pickFirst_`, `fyOfYmd_`, `maskPerson_`, `audit_`
- Produces:
  - `TlmRow = { id, cid, name, hn, ymd|null, monthKey|null, fy|null, claim: number|null, paid: number|null, paidState: 'PAID'|'PENDING'|'ERROR_C'|'UNKNOWN', status, remark, item, group }`
  - `normalizeTlmRows_(upstream: {data, statement}): TlmRow[]` — port จาก TLM เดิมบรรทัด 241–427, คงลำดับแถวตามชีตต้นทาง: key สำรองของแต่ละฟิลด์ (`resolveCID` ฯลฯ), ตัดแถวว่างและแถวหัวตาราง (`isHeaderLikeDataRow`), HN และรายการใช้ค่าในแถวเองก่อน ถ้าว่างจึงหาจาก statement ด้วย `cid|monthKey|day` แล้วค่อยด้วย `cid` (`resolveHN`/`resolveServiceItem`), กฎคอลัมน์ F: `#N/A`/`N/A`/`#NA` → PENDING, 0 → ERROR_C, > 0 → PAID, ว่าง/อื่น → UNKNOWN; `group` ว่าง → `'ไม่ระบุ'`
  - `tlmFilterFy_(rows, fy: number|'all'): TlmRow[]` — `'all'` คืนทุกแถว (รวมแถวที่ไม่มีวันที่ เหมือนหน้าเดิม); ปีงบตัวเลขตัดแถวที่ไม่มีวันที่
  - `TlmStats = { totalRecords, totalClaim, totalPaid, successCount, pendingCount, pendingAmount, errorCCount, errorCAmount, uniquePatientCount, claimCountRate, claimAmountRate, errorCRate, averagePaidPerVisit, averagePaidPerPatient, groupCounts: [{group, count}], monthly: [{monthKey, claim, paid, serviceCount, uniquePatientCount, claimRate}] }` — port จาก `dashboardStats` และ `chartData` (บรรทัด 441–553); อัตราทุกตัวเป็นร้อยละ 0–100 และเป็น 0 เมื่อตัวหารเป็น 0; `pendingAmount` = ผลรวม claim ของแถว PENDING (ใหม่ สำหรับการ์ด); `groupCounts` เรียงจำนวนมากไปน้อย (stable); `monthly` เรียงเดือนน้อยไปมาก ข้ามแถวที่ไม่มีวันที่
  - `tlmStats_(rows): TlmStats`
  - `tlm.summary` และ `tlm.rows` ตั้ง `ctx.cachedAt = fetchedAt` จาก `fetchUpstream_`
  - คำสั่ง `tlm.summary` (view.summary) → `tlmSummary_({ fy }) → { fy, stats, monthOptions: string[] /* monthKey ของแถวในปีงบนั้น ใหม่ก่อน */ }`
  - คำสั่ง `tlm.rows` (view.individual) → `tlmRows_({ fy, month = 'all', q = '', page = 1 }) → { rows: MaskedTlmRow[], total, page, pageSize: 100 }` — ค้นด้วย `q` (ตัวพิมพ์เล็ก, `includes`) บน cid/hn/name **ก่อน**ปิดข้อมูล; แถวออกผ่าน `maskPerson_(row, {name:'name', cid:'cid', hn:'hn'}, ctx)` และตัด `fy`/`group` ออก; AUDIT `view.individual` module `tlm` detail `{ fy, month, page, hasQuery: q !== '' }` (ห้ามใส่ q)
  - `tlmHomeCard_(svc, fy): Card` — `Card = { state: 'ok'|'nodata'|'error', badge?: {label, value, unit}, metrics?: [{label, value, unit}], message? }`; ok → `badge: {label:'ได้ชดเชย', value: claimAmountRate, unit:'%'}`, `metrics: [{label:'ติด C', value: errorCCount, unit:'รายการ'}, {label:'รอรับชดเชย', value: pendingAmount, unit:'บาท'}]`; ไม่มีแถว → `{state:'nodata'}`
  - ตรวจพารามิเตอร์: `fy` ต้องเป็นจำนวนเต็ม 2500–2700 หรือ `'all'`; `month` เป็น `'all'` หรือ `/^\d{4}-\d{2}$/`; `page` จำนวนเต็ม ≥ 1 — ไม่ผ่าน → `INVALID_INPUT`

**Fixture** `tests/fixtures/tlm-upstream.js` (export default ข้อมูลสังเคราะห์ทั้งหมด):

| id | cid | name | date | claim | paid | groupL |
|---|---|---|---|---|---|---|
| 1 | 1103700000011 | นาย ทดสอบ หนึ่ง | 05/10/2026 | 500 | 500 | A |
| 2 | 1103700000011 | นาย ทดสอบ หนึ่ง | 20/10/2026 | 300 | #N/A | A |
| 3 | 1103700000029 | นาง ทดสอบ สอง | 02/11/2026 | 400 | 0 | B (remark `C438`) |
| 4 | 1.10370000003E+12 | นางสาว ทดสอบ สาม | 2026-11-15 | 200 | 150 | B |
| 5 | 1103700000048 | นาย ทดสอบ สี่ | 15/09/2026 | 1000 | 1000 | A |
| 6 | 1103700000056 | นาย ทดสอบ ห้า | 01/12/2026 | 100 | (ว่าง) | (ว่าง) |
| แถวหัวตาราง | `{id:'id', cid:'CID', name:'ชื่อ - นามสกุล', date:'date', claim:'ขอเบิก', paid:'ชดเชย', status:'สถานะ', remark:'หมายเหตุ', item:'รายการ'}` | | | | | |
| แถวว่าง | `{}` | | | | | |

แถว data ทุกแถวไม่มี `hn`, `item`, `status` (ให้ทดสอบการเติมจาก statement และการแสดงสถานะจาก `paidState`)
statement: `{cid:'1103700000011', hn:'000111', date:'05/10/2026', item:'Telemed visit'}`, `{cid:'1103700000029', hn:'000222', date:'02/11/2026'}`, `{cid:'1103700000056', hn:'000555', date:'30/11/2026'}`
เพิ่มแถวที่ 7 สำหรับ Review Focus 4: `{id:7, cid:'1103700000064', name:'นาย <b>x</b> ทดสอบ', date:'03/12/2026', claim:50, paid:50, remark:'<img src=x onerror=alert(1)>', groupL:'A'}` — **ตัวเลขข้างล่างคิดรวมแถว 7 แล้ว**

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
test('normalize: drops blank/header rows, resolves hn/item, scientific cid, paidState', () => {
  const rows = G.normalizeTlmRows_(fx);
  assert.equal(rows.length, 7);
  assert.equal(rows[3].cid, '1103700000030');
  assert.deepEqual(rows.map(r => r.paidState), ['PAID','PENDING','ERROR_C','PAID','PAID','UNKNOWN','PAID']);
  assert.equal(rows[0].hn, '000111'); assert.equal(rows[0].item, 'Telemed visit');
  assert.equal(rows[1].hn, '000111');                       // ไม่มีวันตรง → ใช้ตาม cid
  assert.equal(rows[5].hn, '000555'); assert.equal(rows[5].group, 'ไม่ระบุ');
  assert.equal(rows[4].fy, 2569); assert.equal(rows[0].fy, 2570);
});
test('stats fy 2570', () => {
  const s = G.tlmStats_(G.tlmFilterFy_(G.normalizeTlmRows_(fx), 2570));
  assert.equal(s.totalRecords, 6); assert.equal(s.totalClaim, 1550); assert.equal(s.totalPaid, 700);
  assert.equal(s.successCount, 3); assert.equal(s.pendingCount, 1); assert.equal(s.pendingAmount, 300);
  assert.equal(s.errorCCount, 1); assert.equal(s.errorCAmount, 400); assert.equal(s.uniquePatientCount, 5);
  assert.equal(s.claimCountRate, 50); assert.ok(Math.abs(s.claimAmountRate - 45.16129) < 1e-4);
  assert.ok(Math.abs(s.errorCRate - 16.66667) < 1e-4); assert.ok(Math.abs(s.averagePaidPerVisit - 116.66667) < 1e-4);
  assert.equal(s.averagePaidPerPatient, 140);
  assert.deepEqual(s.groupCounts, [{ group: 'A', count: 3 }, { group: 'B', count: 2 }, { group: 'ไม่ระบุ', count: 1 }]);
  assert.deepEqual(s.monthly.map(m => [m.monthKey, m.claim, m.paid, m.serviceCount, m.uniquePatientCount]),
    [['2026-10', 800, 500, 2, 1], ['2026-11', 600, 150, 2, 2], ['2026-12', 150, 50, 2, 2]]);
});
test('tlm.summary public ok; fy all; bad fy; cachedAt', () => {
  // PUBLIC fy 2570 → ok, monthOptions ['2026-12','2026-11','2026-10'], meta.cachedAt === '2026-12-15T10:00:00+07:00'
  // fy 'all' → totalRecords 7, monthOptions ['2026-12','2026-11','2026-10','2026-09']; fy 'abc' → INVALID_INPUT
});
test('tlm.rows permissions and masking', () => {
  // PUBLIC → AUTH_REQUIRED; VIEWER → FORBIDDEN
  // EXECUTIVE fy 2570 → total 6, rows[0].cid === '110******0011', rows[0].name === 'นาย ทดส*** หนึ่***', rows[0].hn === '00**11'
  // AUDITOR → rows[0].hn === '000111' แต่ cid ยังปิด
  // CLAIM_STAFF หลัง auth.unmask → rows[0].cid === '1103700000011'
});
test('tlm.rows search, month filter, paging, audit without query', () => {
  // q '1103700000029' → total 1; month '2026-11' → total 2; page 2 → rows [] total 6; month 'x' → INVALID_INPUT
  // แถว AUDIT ล่าสุด action 'view.individual' detail.hasQuery === true และ detail ไม่มี '1103700000029'
});
test('masked response contains no raw identifiers', () => {
  // JSON ของ tlm.rows (EXECUTIVE, fy all) ไม่มี cid ดิบใด ๆ ใน fixture และไม่มี 'ทดสอบ หนึ่ง'
});
test('home card', () => {
  // fy 2570 → { state:'ok', badge.value ≈ 45.16129, metrics [ติด C 1 รายการ, รอรับชดเชย 300 บาท] }
  // fy 2566 → { state: 'nodata' }
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/tlm.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `Tlm.js` และลงทะเบียน `tlm.summary`, `tlm.rows`**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(hub): TLM module via proxy with masking and stats"`

---

### Task 9: `home.summary`

**Files:**
- Create: `gas/src/Home.js`, `tests/gas/home.test.js`
- Modify: `gas/src/Router.js`

**Interfaces:**
- Consumes: `tlmHomeCard_`, `cachePutJson_`, `cacheGetJson_`
- Produces: `homeProviders_(): { [code]: (svc, fy) => Card }` (แผนนี้มีแค่ `TLM`; แผน 2–3 เพิ่ม), คำสั่ง `home.summary` (view.summary) → `homeSummary_({ fy }) → { fy, cards: { [code]: Card } }` — แต่ละ provider อยู่ใน try/catch: `apiError_` → `{state:'error', message: e.apiMessage}`, อื่น ๆ → `{state:'error', message: ERROR_MESSAGES.INTERNAL}`; cache `home:<fy>` 600 วินาที **เฉพาะเมื่อไม่มีการ์ดใด error**

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** — ok → `cards.TLM.state === 'ok'`; ต้นทางตอบ HTML → คำตอบ `ok === true` และ `cards.TLM.state === 'error'` ข้อความ 'ระบบต้นทางปฏิเสธการเข้าถึง'; เรียกซ้ำภายใน 600 วินาทีไม่ fetch เพิ่ม; ผล error ไม่ถูก cache (เรียกซ้ำแล้ว fetch เพิ่ม)
- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/home.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `Home.js` และลงทะเบียน**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(hub): home summary with per-card failure isolation"`

---

### Task 10: Adapter ของ Google, `setup()` และคู่มือติดตั้งหลังบ้าน

**Files:**
- Create: `gas/src/Services.js`, `gas/src/Store.js`, `gas/src/Setup.js`, `gas/src/appsscript.json`, `gas/.clasp.json.example`, `docs/setup/01-ติดตั้งหลังบ้าน.md`, `tests/gas/setup.test.js`

**Interfaces:**
- Consumes: `svc` contract, `SCHEMA`, `createUser_`
- Produces:
  - `makeServices_(): svc` — `store('core')` จาก Script Property `CORE_SPREADSHEET_ID`; `cache` = `CacheService.getScriptCache()`; `props` = Script Properties; `http.fetchText` = `UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true })`; `clock` ใช้ `Utilities.formatDate(…, 'Asia/Bangkok', …)`; `sha256Hex` = `Utilities.computeDigest(SHA_256, s, UTF_8)` → hex
  - `makeSheetStore_(spreadsheetId)` — `read` ใช้ `getDataRange().getDisplayValues()` (ทุกค่าเป็น string); `append` เขียนเป็นก้อนด้วย `setValues`; `update` หาแถวตาม `keyCol` แล้วเขียนเฉพาะคอลัมน์ใน patch
  - `ensureAdmin_(svc, username, pin): 'created'|'exists'` (สร้าง ADMIN เมื่อ USERS ยังไม่มี ADMIN สักคน)
  - `setup()` (ผู้ใช้รันจาก editor; แผน 2 จะเพิ่มการสร้าง IRC-DMIS ในฟังก์ชันเดียวกัน จึงต้องเรียกซ้ำได้โดยไม่ทำของเดิมเสีย): ถ้าไม่มี `CORE_SPREADSHEET_ID` → `SpreadsheetApp.create('IRC-Core')` แล้วเก็บ ID; สร้างทุกชีตใน `SCHEMA.core` ที่ยังไม่มี (หัวแถว 1, ตรึงแถว 1, ตั้ง number format ทั้งชีตเป็น `'@'` เพื่อไม่ให้ Sheets แปลง ISO/รหัสเป็นวันที่/ตัวเลข), ลบ `Sheet1`; ถ้าไม่มี `PIN_PEPPER` สร้างจาก uuid สองตัว; อ่าน `ADMIN_USERNAME`/`ADMIN_PIN` (ไม่มี → throw ข้อความไทยบอกให้ตั้ง) → `ensureAdmin_` → ลบ `ADMIN_PIN`; `Logger.log` สรุปผล — เรียกซ้ำได้
  - `appsscript.json`: `{ "timeZone": "Asia/Bangkok", "runtimeVersion": "V8", "exceptionLogging": "STACKDRIVER", "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" } }`
  - `.clasp.json.example`: `{ "scriptId": "<SCRIPT_ID>", "rootDir": "src" }`
  - `tests/helpers/gas.js` ต้องโหลดเฉพาะ `*.js` (ข้าม `appsscript.json`)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** — `ensureAdmin_` ครั้งแรก `'created'` (role ADMIN, login ได้), ครั้งที่สอง `'exists'`; PIN `'12345'` → `INVALID_INPUT`
- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/setup.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `Services.js`, `Store.js`, `Setup.js`, manifest, clasp example**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS (และตรวจว่า loader ยังโหลดได้แม้ไฟล์เหล่านี้อ้าง Google globals — อ้างเฉพาะในตัวฟังก์ชัน)
- [ ] **Step 5: เขียนคู่มือ `docs/setup/01-ติดตั้งหลังบ้าน.md`** (ภาษาไทย ทีละขั้น): ติดตั้ง Node 22 → `npx @google/clasp login` → `npx @google/clasp create --type standalone --title "IRC Hub" --rootDir src` ในโฟลเดอร์ `gas/` (หรือคัดลอก `.clasp.json.example`) → `npx @google/clasp push` → ใน editor ตั้ง Script Properties `ADMIN_USERNAME`, `ADMIN_PIN` → รัน `setup` และอนุญาตสิทธิ์ → Deploy เป็น Web app (Execute as: Me, Who has access: Anyone) → คัดลอก URL `/exec` → ทดสอบ: เปิด URL ในเบราว์เซอร์ต้องเห็น `{"ok":true,"data":{"service":"IRC Hub",…}}` และ `curl -L -H "Content-Type: text/plain" -d "{\"action\":\"meta.config\"}" <URL>` ต้องได้ `"currentFy":2570`; วิธีอัปเดตโค้ด (push + Manage deployments → New version)
- [ ] **Step 6: Commit** — `git commit -m "feat(hub): google adapters, setup routine, install guide"`

> ขั้น deploy จริงเป็นของผู้ใช้ (ต้องใช้บัญชี Google ของผู้ใช้) ผู้ทำแผนตรวจได้แค่เทสต์หน่วย ให้รายงานผู้ใช้ว่ารอทำขั้นนี้

---

### Task 11: รากฐานหน้าเว็บ (html, format, session, api)

**Files:**
- Create: `web/js/config.js`, `web/js/bus.js`, `web/js/html.js`, `web/js/format.js`, `web/js/session.js`, `web/js/api.js`, `tests/web/foundation.test.js`

**Interfaces:**
- Produces:
  - `config.js`: `export const HUB_URL` (= `'/hub'` เมื่อ `location.hostname` เป็น `localhost`/`127.0.0.1`, ไม่อย่างนั้น `'https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec'` ให้ผู้ใช้แก้), `export const LEGACY_URLS = { EXEC:'', BILL:'', FIN:'', FKPI:'', STRAT:'', AR:'', CHART:'', INST:'' }` (ผู้ใช้เติม URL หน้าเว็บเดิม) — ต้อง import ใน Node ได้ (`globalThis.location?.hostname`)
  - `bus.js`: `export const bus = new EventTarget()`; เหตุการณ์ `'online'` (detail `{online}`), `'auth-required'` (detail `{returnTo}`), `'unmask-changed'`
  - `html.js`: `esc(v): string`, `html(strings, ...vals): SafeHtml` (escape ทุกค่า ยกเว้น `SafeHtml` และ array ของ `SafeHtml`), `raw(s): SafeHtml`, `SafeHtml#toString()`
  - `format.js`: `fmtNum(n)`, `fmtBaht(n)`, `fmtPct(n)`, `fmtDateBE(ymd)`, `monthLabelBE(monthKey)` — ค่า `null`/`undefined`/NaN → `'—'`
  - `session.js` (ใช้ `globalThis.sessionStorage`): `getSession(): {token, user, caps}|null`, `setSession(s)`, `clearSession()`, `hasCap(cap): boolean` (ไม่มี session → ใช้ caps ของ PUBLIC = `['view.summary']`), `getFy(): number|null`, `setFy(fy)`, `setUnmaskUntil(iso|null)`, `unmaskRemainingSec(nowMs = Date.now()): number`; key: `irc.session`, `irc.fy`, `irc.unmask`
  - `api.js`: `export class ApiError extends Error { code }`, `export async function api(action, params = {}): Promise<any>`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** (ตั้ง `globalThis.sessionStorage` และ `globalThis.fetch` ปลอมก่อน import)

```js
test('html escapes values, keeps SafeHtml', () => {
  assert.equal(String(html`<b>${'<script>x</script>'}</b>`), '<b>&lt;script&gt;x&lt;/script&gt;</b>');
  assert.equal(String(html`<ul>${['a', '<i>'].map(x => html`<li>${x}</li>`)}</ul>`), '<ul><li>a</li><li>&lt;i&gt;</li></ul>');
  assert.equal(String(html`${null}${undefined}`), '');
  assert.equal(esc(`"'&`), '&quot;&#39;&amp;');
});
test('format', () => {
  assert.equal(fmtNum(1234567), '1,234,567'); assert.equal(fmtBaht(1500), '฿1,500'); assert.equal(fmtBaht(43.5), '฿43.50');
  assert.equal(fmtPct(43.3333), '43.3%'); assert.equal(fmtDateBE('2026-10-31'), '31/10/2569');
  assert.equal(monthLabelBE('2026-10'), 'ต.ค. 2569'); assert.equal(fmtBaht(null), '—');
});
test('api posts text/plain with token, returns data, tracks unmask', async () => {
  // fetch ปลอมตรวจ: method POST, headers Content-Type 'text/plain;charset=utf-8', JSON.parse(body) มี action และ token
  // ตอบ { ok:true, data:{x:1}, meta:{masked:false, unmaskUntil:'2026-12-15T10:15:00+07:00'} } → คืน {x:1} และ session จำ unmaskUntil
});
test('api AUTH_REQUIRED clears session and emits auth-required with returnTo', async () => {
  // globalThis.location = { hash:'#/tlm/patients', hostname:'x' }; ตอบ ok:false AUTH_REQUIRED
  // → reject ApiError code 'AUTH_REQUIRED'; getSession() === null; bus ได้ 'auth-required' detail.returnTo '#/tlm/patients'
});
test('api network failure → NETWORK and online=false; success → online=true', async () => {
  // fetch reject → ApiError code 'NETWORK' message 'ติดต่อเซิร์ฟเวอร์ไม่ได้'
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/web/foundation.test.js` Expected: FAIL
- [ ] **Step 3: เขียนโมดูลทั้งหก** — `fmtNum`/`fmtBaht` ใช้ `Intl.NumberFormat('th-TH')` (จำนวนเต็มไม่มีทศนิยม, ไม่ใช่จำนวนเต็มแสดง 2 ตำแหน่ง); `fmtPct` 1 ตำแหน่ง; ชื่อเดือนย่อ `['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.']`
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: Commit** — `git commit -m "feat(web): html escaping, Thai formatting, session and api client"`

---

### Task 12: dev server, router, เมนู และโครงหน้าจอ

**Files:**
- Create: `scripts/dev-server.mjs`, `scripts/dev-data.mjs`, `web/index.html`, `web/css/app.css`, `web/js/router.js`, `web/js/nav.js`, `web/js/shell.js`, `web/js/app.js`, `web/js/ui/cmdk.js`, `web/js/ui/modal.js`, `web/js/ui/toast.js`, `tests/web/nav.test.js`

**Interfaces:**
- Consumes: Task 11; ฝั่ง dev: `loadGas`, `makeFakeSvc`
- Produces:
  - `router.js`: `parseHash(hash): { path: string[], query: Object }`, `matchRoute(routes: [{pattern: string, view}], path: string[]): {route, params}|null` (pattern เช่น `'tlm/patients'`; ว่าง = หน้าแรก), `startRouter(onChange)`
  - `nav.js`: `MODULES` = การ์ด 10 ใบตามลำดับ `['EXEC','BILL','FIN','FKPI','STRAT','DMIS','AR','CHART','TLM','INST']` แต่ละใบ `{ code, title, desc, icon, group, live: boolean, routes: { dashboard?, summary?, individual? } }` — ชื่อตาม spec หัวข้อ 7.2; แผนนี้ `live` เฉพาะ `TLM` (`dashboard: '#/tlm'`, `individual: '#/tlm/patients'`); `NAV_GROUPS` = หน้าหลัก, ภาพรวม, รายได้-การเงิน, เรียกเก็บ/ลูกหนี้, Seamless DMIS, ยุทธศาสตร์, ตัวชี้วัดการเงิน, ผู้ดูแลระบบ; `navFor(caps): [{ group, items: [{ label, href, locked: boolean }] }]` (กลุ่มผู้ดูแลระบบซ่อนทั้งกลุ่มเมื่อไม่มี `admin`; รายการที่ต้องใช้ cap ที่ไม่มี → `locked: true`); `searchIndex(caps): [{label, href, keywords}]`
  - `cmdk.js`: `searchItems(items, q): items[]` (ไม่สนตัวพิมพ์ ตรง label หรือ keywords) + `openPalette()` (Ctrl+K / ⌘K)
  - `shell.js`: `renderShell(root)`, `refreshShell()` — แถบบนตาม spec 7.1 (ปีงบจาก `meta.config` จำใน `setFy`, ค้นหา Ctrl+K, ป้าย ออนไลน์ ฟัง `bus 'online'`, ป้าย `PDPA Masked` / `เปิดข้อมูล mm:ss` นับถอยหลังจาก `unmaskRemainingSec` และคลิกเปิดหน้าต่างขอเปิดข้อมูล (`auth.unmask` พร้อมเหตุผล) เมื่อมี `unmask`, ปุ่มเข้าสู่ระบบ/ชื่อ-บทบาท-ออก); เมนูซ้ายจาก `navFor` มีช่อง "ค้นหาเมนู" ด้านบนที่กรองรายการด้วย `searchItems`; จอแคบกว่า 1024px เมนูพับได้; ฟัง `bus 'auth-required'` → ไป `#/login?returnTo=…` พร้อม toast 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง'
  - `app.js`: จุดเริ่ม — โหลด `meta.config` + `auth.me` (ถ้ามี token), วาด shell, เริ่ม router; view แต่ละตัวมีรูปแบบ `export async function mount(root, { params, query })` และแสดงโครง skeleton ระหว่างรอ (ห้ามเลข 0)
  - `index.html`: โหลด Sarabun, CSS, Chart.js/SheetJS/lucide จาก URL ใน Global Constraints, และ `<script type="module" src="js/app.js">`
  - `app.css`: ตัวแปรสี (`--brand:#059669`), layout แถบบน/เมนูซ้าย, การ์ด, ตาราง, skeleton, ป้าย, `@media print` (ซ่อนแถบบน/เมนู)
  - `dev-data.mjs`: `makeTlmUpstream({ seed = 1, n = 320 }) → { data, statement }` ข้อมูลสังเคราะห์ (ชื่อ/เลขบัตรปลอม, วันที่ ต.ค. 2025–ธ.ค. 2026, paid ผสม `#N/A`/0/บวก/ว่าง) — PRNG มี seed ได้ผลเดิมทุกครั้ง
  - `dev-server.mjs`: `http://127.0.0.1:5173` เสิร์ฟ `web/` (MIME: html, js `text/javascript`, css, svg, png, json) และ `POST /hub` → `handle_` ของโค้ด `gas/src` ด้วย `makeFakeSvc({ now: 'real', props: { PIN_PEPPER: 'dev' } })` ที่ใส่ผู้ใช้ `admin`/`exec`/`audit`/`claim`/`viewer` PIN `123456` (บทบาทตามชื่อ) และให้ `http.fetchText` ของ URL TLM คืนข้อมูลจาก `makeTlmUpstream()`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** `tests/web/nav.test.js`

```js
test('parseHash', () => assert.deepEqual(parseHash('#/tlm/patients?month=2026-11'), { path: ['tlm', 'patients'], query: { month: '2026-11' } }));
test('modules', () => assert.deepEqual(MODULES.map(m => m.code), ['EXEC','BILL','FIN','FKPI','STRAT','DMIS','AR','CHART','TLM','INST']));
test('navFor public hides admin group, locks individual pages', () => { /* ไม่มีกลุ่ม 'ผู้ดูแลระบบ'; รายการ '#/tlm/patients' locked true */ });
test('navFor admin shows admin items', () => { /* มี '#/admin/users' และ '#/admin/audit' locked false */ });
test('cmdk search Thai/English', () => {
  // searchItems(searchIndex(PUBLIC caps), 'tlm') มี '#/tlm'; 'ลูกหนี้' พบการ์ด AR
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/web/nav.test.js` Expected: FAIL
- [ ] **Step 3: เขียนไฟล์ทั้งหมดของ Task นี้**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: ตรวจ dev server**

Run: `npm run dev` แล้วในอีก terminal: `curl -s -X POST http://127.0.0.1:5173/hub -H "Content-Type: text/plain" -d "{\"action\":\"meta.config\"}"`
Expected: JSON `"ok":true` และ `"currentFy":2570`
เปิด `http://127.0.0.1:5173/` ในเบราว์เซอร์: เห็นแถบบน (ปีงบ 2570, ค้นหา, ● ออนไลน์, PDPA Masked, เข้าสู่ระบบ), เมนูซ้ายไม่มีกลุ่มผู้ดูแลระบบ, กด Ctrl+K แล้วพิมพ์ `tlm` เจอเมนู TLM

- [ ] **Step 6: Commit** — `git commit -m "feat(web): shell, navigation, command palette, local dev hub"`

---

### Task 13: หน้าเข้าสู่ระบบ บัญชี และผู้ดูแลระบบ

**Files:**
- Create: `web/js/views/login.js`, `web/js/views/account.js`, `web/js/views/admin-users.js`, `web/js/views/admin-audit.js`, `tests/web/views-auth.test.js`
- Modify: `web/js/app.js` (ลงทะเบียน route `login`, `account`, `admin/users`, `admin/audit`)

**Interfaces:**
- Consumes: `api`, `session`, `html`, `bus`
- Produces:
  - `validatePinInput(pin): string|null` (ไม่ผ่าน → `'PIN ต้องเป็นตัวเลข 6–12 หลัก'`)
  - `login.js` `mount`: ฟอร์มชื่อผู้ใช้ + PIN → `auth.login` → `setSession` → ไป `query.returnTo` หรือ `#/`; แสดงข้อความ error ภาษาไทยจากหลังบ้าน (`LOCKED` แสดง 'บัญชีถูกล็อกชั่วคราว กรุณาลองใหม่ภายหลัง')
  - `account.js`: เปลี่ยน PIN (`auth.changePin`)
  - `renderUsersTable(users): SafeHtml` + ฟอร์มเพิ่ม/แก้ (role เลือกจาก 5 บทบาท, active, PIN เมื่อสร้างใหม่), ปุ่มรีเซ็ต PIN
  - `auditQueryFromForm(formData): {from?, to?, username?, action?, page}` + ตาราง `admin.audit.list` แบ่งหน้า

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** — `validatePinInput('12345')` → ข้อความ, `('123456')` → `null`, `('12a456')` → ข้อความ; `renderUsersTable([{ displayName:'<script>', … }])` ไม่มี `<script>` ดิบ; `auditQueryFromForm` ตัดค่าว่างทิ้งและ `page` เป็นตัวเลข
- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/web/views-auth.test.js` Expected: FAIL
- [ ] **Step 3: เขียน views และลงทะเบียน route**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: ตรวจมือบน dev server** (`npm run dev`): login `admin`/`123456` → เมนูผู้ดูแลระบบโผล่ → เพิ่มผู้ใช้ใหม่แล้ว login ได้; login ผิด 5 ครั้งด้วย `viewer` → ข้อความล็อก; เปิด `#/admin/audit` เห็นแถว `login.fail`; login `exec` แล้วหยุดและเริ่ม dev server ใหม่ (session ใน cache หายเหมือน CacheService ลบทิ้ง แต่เบราว์เซอร์ยังถือ token เดิม) แล้วกดเมนูที่ต้องล็อกอิน → ไปหน้าเข้าสู่ระบบพร้อมข้อความเซสชันหมดอายุ และหลังล็อกอินกลับมาหน้าเดิม (Review Focus 1)
- [ ] **Step 6: Commit** — `git commit -m "feat(web): login, account and admin views"`

---

### Task 14: หน้าแรก (การ์ดรวมระบบ)

**Files:**
- Create: `web/js/views/home.js`, `tests/web/home.test.js`
- Modify: `web/js/app.js`

**Interfaces:**
- Consumes: `MODULES`, `LEGACY_URLS`, `api('home.summary', {fy})`
- Produces:
  - `CardModel = { code, title, desc, icon, state: 'ok'|'nodata'|'error'|'legacy'|'soon', badge?, metrics?, message?, actions: [{ label, href, locked, external }] }`
  - `buildHomeModel(modules, summary, legacyUrls, caps, { filter = 'all', q = '' }): { counts: { all, has, none }, cards: CardModel[] }` — โมดูล `live` ใช้ state จาก `summary.cards[code]` (ไม่มี → `'error'`); ไม่ live และมี legacy URL → `'legacy'` พร้อมปุ่ม `ระบบเดิม ↗` (external); ไม่ live ไม่มี URL → `'soon'`; `q` กรองบน code/title/desc แบบไม่สนตัวพิมพ์ก่อนนับ; `counts.has` = state ok, `counts.none` = state nodata; `filter` `'has'`/`'none'` เลือกตาม state นั้น; ปุ่ม: `แดชบอร์ด →` (routes.dashboard), `สรุป` (routes.summary ถ้ามี), `รายบุคคล` (routes.individual, `locked` เมื่อไม่มี `view.individual`)
  - `renderHome(model): SafeHtml` — state `nodata` แสดง 'ยังไม่มีข้อมูล', `error` แสดง 'โหลดไม่สำเร็จ', `soon` แสดง 'เร็ว ๆ นี้', ป้ายหลักใช้ `fmtPct`, ตัวเลขใช้หน่วย (`บาท` → `fmtBaht`, อื่น ๆ `fmtNum` + หน่วย)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว**

```js
const summary = { fy: 2570, cards: { TLM: { state: 'ok', badge: { label: 'ได้ชดเชย', value: 45.16, unit: '%' },
  metrics: [{ label: 'ติด C', value: 1, unit: 'รายการ' }, { label: 'รอรับชดเชย', value: 300, unit: 'บาท' }] } } };
test('counts and legacy/soon states', () => {
  const m = buildHomeModel(MODULES, summary, { AR: 'https://old/ar' }, ['view.summary'], {});
  assert.deepEqual(m.counts, { all: 10, has: 1, none: 0 });
  assert.equal(m.cards.find(c => c.code === 'AR').state, 'legacy');
  assert.equal(m.cards.find(c => c.code === 'DMIS').state, 'soon');
});
test('filter and query', () => { /* filter 'has' → ['TLM']; q 'tlm' → ['TLM']; q 'ลูกหนี้' → ['AR'] */ });
test('individual button locked for public', () => { /* TLM actions รายบุคคล locked true; caps มี view.individual → false */ });
test('render texts and escaping', () => {
  // card error → มี 'โหลดไม่สำเร็จ'; metric label '<b>' ถูก escape; มี '฿300' และ '45.2%'
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/web/home.test.js` Expected: FAIL
- [ ] **Step 3: เขียน `home.js`** (ช่องค้นหา + ปุ่มกรอง ทั้งหมด/มีข้อมูล/ยังไม่มีข้อมูล พร้อมตัวเลข; เปลี่ยนปีงบแล้วโหลดใหม่)
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: ตรวจมือบน dev server** — หน้าแรกมี 10 การ์ด, การ์ด TLM มีตัวเลข, การ์ด DMIS "เร็ว ๆ นี้"; แก้ `dev-server` ชั่วคราวให้ TLM ตอบ HTML → การ์ด TLM "โหลดไม่สำเร็จ" ส่วนการ์ดอื่นปกติ (Review Focus 2) แล้วคืนค่า
- [ ] **Step 6: Commit** — `git commit -m "feat(web): home card launcher"`

---

### Task 15: หน้า TLM (แดชบอร์ด + ตรวจสอบข้อมูลผู้ป่วย)

**Files:**
- Create: `web/js/views/tlm-dashboard.js`, `web/js/views/tlm-patients.js`, `web/js/ui/charts.js`, `web/js/ui/export.js`, `tests/web/tlm-views.test.js`
- Modify: `web/js/app.js`

**Interfaces:**
- Consumes: `tlm.summary`, `tlm.rows`, `audit.export`, `TlmStats` (Task 8)
- Produces:
  - `tlmKpiTiles(stats): [{ label, value, sub }]` — 8 ใบตามลำดับและข้อความของ TLM เดิม: 'อัตราชดเชยตามรายการ' (`fmtPct(claimCountRate)`, sub `จ่ายแล้ว ${n} จาก ${total} รายการ`), 'อัตราชดเชยตามจำนวนเงิน' (sub `ได้รับ ${fmtBaht(totalPaid)}`), 'รอรับชดเชย' (`${pendingCount} รายการ`, sub 'คอลัมน์ F = #N/A'), 'มูลค่ารายการติด C' (`fmtBaht(errorCAmount)`, sub `${errorCCount} รายการที่ต้องแก้ไข`), 'อัตราติด C' (sub 'จำนวนรายการ F = 0 ÷ รายการทั้งหมด'), 'ผู้ป่วยไม่ซ้ำ' (sub 'นับจาก CID / HN / ชื่อผู้ป่วย'), 'ชดเชยเฉลี่ยต่อครั้ง' (sub 'ยอดชดเชย ÷ จำนวนครั้งบริการ'), 'ชดเชยเฉลี่ยต่อผู้ป่วย' (sub 'ยอดชดเชย ÷ ผู้ป่วยไม่ซ้ำ')
  - `tlmStatusBreakdown(stats)`: 'ได้รับการชดเชยแล้ว' / 'รอรับชดเชย' / 'ติด C ต้องแก้ไขข้อมูล'
  - `tlmMonthlyRows(stats)` สำหรับตาราง เดือน/ครั้งบริการ/ผู้ป่วยไม่ซ้ำ/ขอเบิก/ชดเชย/อัตราชดเชย (เดือนแสดง `monthLabelBE`) และกราฟแท่ง 'ขอเบิก (บาท)' `#cbd5e1` กับ 'ชดเชย (บาท)' `#10b981`
  - `tlmGroupRows(stats)`: `[{ group, count, pct }]` (pct ทศนิยม 1 ตำแหน่งของ totalRecords)
  - `paidCell(row): string` — PENDING → `'#N/A'`, ค่า null → `'-'`, นอกนั้น `fmtBaht(paid)`
  - `statusLabel(row): string` — `row.status` ถ้ามี ไม่อย่างนั้นตาม `paidState`: ERROR_C 'ติด C', PENDING 'รอรับชดเชย', PAID 'ได้รับชดเชยแล้ว', UNKNOWN 'ไม่ระบุ' (ตาม TLM เดิมบรรทัด 1208)
  - `renderPatientRows(rows): SafeHtml` — คอลัมน์ ID, CID, HN, ชื่อ - นามสกุล, วันที่รับบริการ (`fmtDateBE`), ขอเบิก, ชดเชย (`paidCell`), สถานะ (`statusLabel`), หมายเหตุ, รายการ; ค่าว่างแสดง `-`
  - `charts.js`: `barChart(canvas, { labels, series: [{ label, data, color }] }): Chart` (ทำลายกราฟเดิมบน canvas ก่อนวาดใหม่)
  - `export.js`: `exportXlsx(filename, headers: string[], rows: any[][]): void` (SheetJS global `XLSX`)
  - หน้าแดชบอร์ดมีตัวเลือกในโมดูล "ทุกปีงบ" (ส่ง `fy:'all'`) นอกเหนือจากปีงบของแถบบน
  - หน้าผู้ป่วย: เลือกเดือนจาก `monthOptions`, ช่องค้นหา 'ค้นหา CID / HN / ชื่อ', แบ่งหน้า 100 แถว, ปุ่ม 'ส่งออก Excel' ดึงทุกหน้าของตัวกรองปัจจุบัน → `exportXlsx` → `audit.export({ module:'tlm', rowCount, masked })`; ถ้าไม่มี `view.individual` แสดงข้อความให้เข้าสู่ระบบ

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** (ใช้ stats ที่ได้จาก fixture ของ Task 8 fy 2570 — คัดลอกค่าเป็น object คงที่ในเทสต์)

```js
test('kpi tiles', () => {
  const t = tlmKpiTiles(stats);
  assert.equal(t.length, 8); assert.equal(t[0].value, '50.0%'); assert.equal(t[0].sub, 'จ่ายแล้ว 3 จาก 6 รายการ');
  assert.equal(t[3].value, '฿400'); assert.equal(t[3].sub, '1 รายการที่ต้องแก้ไข');
});
test('monthly and group rows', () => { /* tlmMonthlyRows[0].month === 'ต.ค. 2569'; tlmGroupRows[0] → { group:'A', count:3, pct:'50.0' } */ });
test('paidCell and statusLabel', () => {
  // paidCell: PENDING → '#N/A'; paid null UNKNOWN → '-'; 150 → '฿150'
  // statusLabel: {status:'', paidState:'ERROR_C'} → 'ติด C'; {status:'อนุมัติ', paidState:'PAID'} → 'อนุมัติ'
});
test('patient rows escape sheet text', () => {
  const s = String(renderPatientRows([{ id: 7, cid: '110******0064', hn: '00**64', name: 'นาย <b>x</b> ทดสอบ', ymd: '2026-12-03',
    claim: 50, paid: 50, paidState: 'PAID', status: '', remark: '<img src=x onerror=alert(1)>', item: '' }]));
  assert.ok(!s.includes('<img')); assert.ok(!s.includes('<b>x</b>')); assert.ok(s.includes('03/12/2569'));
});
```

- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/web/tlm-views.test.js` Expected: FAIL
- [ ] **Step 3: เขียน views, charts, export และลงทะเบียน route `tlm`, `tlm/patients`**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: ตรวจมือบน dev server** — PUBLIC เห็นแดชบอร์ด TLM แต่หน้าผู้ป่วยให้เข้าสู่ระบบ; `exec` เห็นชื่อ/เลขบัตรแบบปิด HN แบบปิด; `audit` เห็น HN เต็ม; `claim` กดป้าย PDPA → ใส่เหตุผล → ป้ายนับถอยหลังและเห็นเลขบัตรเต็ม; ค้นด้วยเลขบัตรเต็มเจอ; ส่งออก Excel ได้ไฟล์ และ `#/admin/audit` มีแถว `export`/`export.unmasked`
- [ ] **Step 6: Commit** — `git commit -m "feat(web): TLM dashboard and patient explorer"`

---

### Task 16: เผยแพร่ด้วย GitHub Pages

**Files:**
- Create: `.github/workflows/pages.yml`, `docs/setup/02-เผยแพร่หน้าเว็บ.md`
- Modify: `README.md`

**Interfaces:**
- Produces: workflow ที่ push เข้า `main` แล้ว (1) job `test`: `actions/checkout@v4`, `actions/setup-node@v4` (node 22), `npm test` (2) job `deploy` (needs test): `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3` path `web`, `actions/deploy-pages@v4` พร้อม `permissions: { pages: write, id-token: write, contents: read }` และ `environment: github-pages`

- [ ] **Step 1: เขียน workflow และคู่มือ** — คู่มือ: สร้าง repo สาธารณะบน GitHub → `git remote add origin …` → `git push -u origin main` → Settings → Pages → Source: GitHub Actions → แก้ `HUB_URL` ใน `web/js/config.js` เป็น URL `/exec` จาก Task 10 และเติม `LEGACY_URLS` ด้วยลิงก์หน้าเว็บเดิม → push → เปิด URL ของ Pages: login ด้วย ADMIN จาก `setup()` ได้, หน้าแรกการ์ด TLM มีตัวเลข; ย้ำว่าห้ามวางไฟล์ REP หรือ `data-private` ใน repo
- [ ] **Step 2: ตรวจในเครื่อง** — Run: `npm test` Expected: PASS ทั้งหมด (รวม repo-hygiene) และ `git ls-files | grep -i -E "\.xlsx$|^data-private/"` Expected: ไม่มีผลลัพธ์
- [ ] **Step 3: Commit** — `git commit -m "ci: test and deploy web to GitHub Pages"`

> push และเปิด Pages เป็นขั้นของผู้ใช้

---

### Task 17: ชุดเครื่องมือปิดลิงก์ TLM เดิม

**Files:**
- Modify: `gas/src/Setup.js`, `gas/src/Upstream.js`
- Create: `docs/setup/03-ปิดลิงก์-TLM-เดิม.md`, `tests/gas/upstream-key.test.js`

**Interfaces:**
- Consumes: `clearUpstreamCache_` (Task 7)
- Produces: `newUpstreamKey_(svc, key): string` (สุ่มจาก uuid สองตัว ตัด `-` ยาว 64 ตัว, เก็บใน `UPSTREAM_KEY_<KEY>`, ล้าง cache ของ key นั้น); จุดเข้า `makeUpstreamKey(key)` (เรียก `newUpstreamKey_` แล้ว `Logger.log` รหัสครั้งเดียวให้ผู้ใช้คัดลอก) และ `clearUpstreamCache(key)`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** — `newUpstreamKey_(svc,'TLM')` คืนค่ายาว 64 ไม่มี `-`, `props UPSTREAM_KEY_TLM` เท่ากับค่าที่คืน, cache `up:TLM:n` ถูกลบ, และการ fetch ครั้งถัดไปมี `?k=<ค่านั้น>`
- [ ] **Step 2: รันเทสต์ ต้องล้มเหลว** — Run: `node --test tests/gas/upstream-key.test.js` Expected: FAIL
- [ ] **Step 3: เขียนโค้ด**
- [ ] **Step 4: รันเทสต์ ต้องผ่าน** — Run: `npm test` Expected: PASS
- [ ] **Step 5: เขียนคู่มือ `03-ปิดลิงก์-TLM-เดิม.md`** ตามลำดับ:
  1. **ตรวจรับก่อน:** เปิดแดชบอร์ด TLM ใหม่ เลือก "ทุกปีงบ" (หน้าเดิมนับทุกแถวโดยไม่กรองปีงบ จึงต้องเทียบแบบนี้) เทียบกับหน้า TLM เดิม 5 ค่าต้องตรงกัน: จำนวนรายการทั้งหมด, อัตราชดเชยตามรายการ, อัตราชดเชยตามจำนวนเงิน, รอรับชดเชย, มูลค่ารายการติด C ถ้าไม่ตรง ห้ามทำขั้นต่อไป ให้หาสาเหตุก่อน
  2. ใน IRC Hub editor รัน `makeUpstreamKey('TLM')` คัดลอกรหัสจาก Execution log
  3. ใน Apps Script ของ TLM เดิม: Project Settings → Script Properties เพิ่ม `HUB_KEY` = รหัสนั้น แล้ววางโค้ดนี้เป็นบรรทัดแรกของ `doGet(e)` (ถ้าฟังก์ชันเขียนว่า `doGet()` ให้เพิ่ม `e`):
     ```js
     var IRC_KEY = PropertiesService.getScriptProperties().getProperty('HUB_KEY');
     if (!IRC_KEY || !e || !e.parameter || e.parameter.k !== IRC_KEY) {
       return ContentService.createTextOutput(JSON.stringify({ error: 'forbidden' }))
         .setMimeType(ContentService.MimeType.JSON);
     }
     ```
  4. Deploy → Manage deployments → แก้ deployment เดิม → New version (URL เดิมคงอยู่)
  5. ตรวจ: เปิด URL `/exec` ของ TLM เดิมในเบราว์เซอร์ต้องได้ `{"error":"forbidden"}`; หน้า TLM เดิมขึ้นข้อผิดพลาด; หน้า TLM ใหม่ยังมีข้อมูล (ถ้ายังเห็นผลเก่า รัน `clearUpstreamCache('TLM')`)
  6. ตรวจการแชร์ของสเปรดชีต TLM เดิม (ปุ่ม Share): ถ้าเป็น "ทุกคนที่มีลิงก์" ให้เปลี่ยนเป็น "จำกัด" เพราะถ้ายังเปิดอยู่ ใครที่มีลิงก์ชีตก็ยังเห็นข้อมูลเต็มแม้ปิด endpoint แล้ว
  7. ย้อนกลับได้: ลบบรรทัดที่วางแล้ว deploy version ใหม่
- [ ] **Step 6: Commit** — `git commit -m "feat(hub): legacy endpoint lock kit for TLM"`

> ขั้นที่ 2–6 ของคู่มือเป็นของผู้ใช้ และทำหลังผู้ใช้ตรวจรับหน้า TLM ใหม่แล้วเท่านั้น
