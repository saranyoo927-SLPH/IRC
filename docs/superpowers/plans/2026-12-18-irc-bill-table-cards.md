# การ์ดยอดชดเชยตามตารางรายกองทุน — แผนลงมือ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** แดชบอร์ด Claim Center (`#/bill`) มีหัวข้อ "ยอดชดเชยตามตารางรายกองทุน" การ์ดละกองทุน ตัวเลขจากแถวรวมของตารางรายกองทุน คลิกแล้วเปิดแท็บนั้น

**Architecture:** ฟังก์ชัน pure `billTableCards(tables)` ใน `web/js/bill/tables.js` อ่านผลของ `billTables(d)` ที่หน้าตารางใช้อยู่แล้ว
หน้าแดชบอร์ดเรียก `billTables` + `billTableCards` แล้ววาดการ์ดเป็นลิงก์ ใช้หน้าตา `.bill-fund` เดิมของการ์ด SMT

**Tech Stack:** ES modules ไม่มี build step, `node --test`, CSS ใน `web/css/app.css`

**Spec:** `docs/superpowers/specs/2026-12-18-irc-bill-table-cards-design.md`

## Global Constraints

- ไม่แก้ `gas/`, การ์ด SMT เดิม, ไทล์ 7 ใบ, กราฟ SMT, หน้าตารางรายกองทุน
- ไม่เพิ่ม dependency; ข้อความ UI ภาษาไทย; ทุกข้อความผ่าน `html` (escape)
- ข้อมูลทดสอบสังเคราะห์เท่านั้น (`tests/fixtures/bill.js`) ห้ามแตะ `data-private/`
- เทสต์ใหม่อยู่ในไฟล์ใหม่ `tests/web/bill-table-cards.test.js` (อีก session กำลังแก้ `tests/web/bill-views.test.js`)
- `npm test` ต้องผ่านทั้งหมด (ฐาน 696 ข้อ)

## Review Focus

1. ข้อมูลจริงที่มีแถวเดือนล่วงหน้าเป็น 0 → นับเดือนเฉพาะเดือนที่มียอด (Task 1 `months count only non-zero months`)
2. คอลัมน์เงินของ OP บางคอลัมน์ไม่มีเลยในแถวรวม (`null`) → คิดเป็น 0 ไม่ทำให้ทั้งการ์ดหาย; ทุกคอลัมน์ `null` → ไม่มีการ์ด (Task 1 `OP sums money columns, null-safe`)
3. ปีที่มีแต่ SMT/ตารางเทียบรหัส → ไม่มีการ์ดและไม่มีหัวข้อ (Task 1 `no cards without fund tables`, Task 2 `section hidden when empty`)
4. ตาราง id ใหม่ที่ยังไม่รู้จักในอนาคต → ไม่ทำการ์ด ไม่พัง (Task 1 `unknown and non-fund tables are skipped`)
5. ยอดสุทธิติดลบ (OP เหมาจ่าย) → แสดงยอดติดลบ, % เป็น "—", % ของการ์ดอื่นยังรวมได้ 100 (Task 1 `negative amount has no pct`)

---

### Task 1: `billTableCards` — ยอดของแต่ละกองทุนจากแถวรวมของตาราง

**Files:**
- Modify: `web/js/bill/tables.js`
- Test: `tests/web/bill-table-cards.test.js` (ใหม่; ส่วนหัวไฟล์ใช้แบบเดียวกับ `tests/web/bill-tables.test.js` บรรทัด 1–16: โหลด fixture ผ่าน `G.billClean_` และ `plain`)

**Interfaces:**
- Consumes: `billTables(d)` → `[{ id, title, columns: [{ key, label, num, kind }], rows, total }]` (มีอยู่แล้ว); `isNum` จาก `./model.js`
- Produces: `export function billTableCards(tables) -> Array<{ id: string, group: string, name: string|null, amount: number, months: number|null, pct: number|null }>`
  - `id` = id ของตาราง (ใช้ทำลิงก์ `?t=`); การ์ดย่อยของกองทุนอื่นทุกใบมี `id: 'other'`
  - `group` = `title` ของตาราง; `name` = `label` ของคอลัมน์ย่อย (เฉพาะ `other`) ไม่งั้น `null`

**กติกา (จาก spec):**
- ยอดต่อ id: `op` → ผลรวมคอลัมน์ `kind === 'baht'` ทุกคอลัมน์ของ `total` (ค่า `null` นับ 0); `opFixed` → `total.amount`;
  `ip` → `total.compAfterCut` ถ้าเป็นตัวเลข > 0 ไม่งั้น `total.compBeforeCut`; `anc` → `totalAll`; `ofc`/`lgo`/`hcDrug` → `total`;
  `telemed`/`kidney`/`rh`/`ktp`/`moph` → `comp`; `other` → การ์ดละคอลัมน์ `baht` ที่ไม่ใช่ `total`; id อื่นทั้งหมด → ไม่ทำการ์ด
- ไม่ทำการ์ดเมื่อยอดไม่ใช่ตัวเลขหรือเป็น 0
- `months` = จำนวน `row.month` ที่ต่างกัน (ไม่นับ `''` และ `'—'`) ในแถวที่ยอดของการ์ดนั้น (คิดแบบเดียวกับยอด แต่ต่อแถว) ไม่เป็น 0; ตารางที่คอลัมน์แรกไม่ใช่ `month` → `null`
- `pct` = `amount / (ผลรวม amount ที่ > 0) * 100` เมื่อ `amount > 0` และฐาน > 0, ไม่งั้น `null`
- เรียง `amount` มากไปน้อย (sort แบบ stable: ยอดเท่ากันคงลำดับตาราง)

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** ใน `tests/web/bill-table-cards.test.js` (`cards = billTableCards(billTables(billBody))`, `by = (id, name = null) => cards.find((c) => c.id === id && c.name === name)`):

```js
test('one card per fund table, amounts equal the table total rows', () => {
  assert.equal(cards.length, 18);
  assert.deepEqual(cards.slice(0, 6).map((c) => c.id), ['opFixed', 'kidney', 'ip', 'moph', 'op', 'ktp']);
  const amt = Object.fromEntries(cards.filter((c) => c.id !== 'other').map((c) => [c.id, c.amount]));
  assert.deepEqual(amt, { opFixed: 400, kidney: 300, ip: 270, moph: 200, op: 135, ktp: 100, hcDrug: 90, rh: 70, telemed: 50, anc: 45, ofc: 6, lgo: 6 });
  assert.equal(by('ip').group, 'IP รายเดือน');
  assert.equal(by('ip').name, null);
});
test('other funds split into one card per column, summing to the รวม column', () => {
  const other = cards.filter((c) => c.id === 'other');
  assert.deepEqual(other.map((c) => [c.name, c.amount]), [['รฟท.', 6], ['ครูเอกชน', 5], ['ขสมก.', 4], ['กทม.', 3], ['พรบ.', 2], ['ประกันสังคม', 1]]);
  assert.ok(other.every((c) => c.group === 'กองทุนอื่น'));
  assert.equal(other.reduce((a, c) => a + c.amount, 0), billTables(billBody).find((t) => t.id === 'other').total.total);
});
test('pct sums to 100 and months count only non-zero months', () => {
  assert.ok(Math.abs(cards.reduce((a, c) => a + c.pct, 0) - 100) < 0.01);
  assert.equal(by('op').months, 3);
  assert.equal(by('kidney').months, null); // items table, no month column
  assert.equal(by('ktp').months, null);
  const d = clone(billBody);
  d.otherFunds.months.push({ month: 'พ.ย. 69', sso: 0, prb: 5, bkk: 0, bmta: 0, teacher: 0, srt: 0, total: 5 });
  const c2 = billTableCards(billTables(d));
  assert.equal(c2.find((c) => c.name === 'ประกันสังคม').months, 1);
  assert.equal(c2.find((c) => c.name === 'พรบ.').months, 2);
});
test('zero or absent funds get no card; IP falls back to compBeforeCut', () => {
  const d = clone(billBody);
  d.telemed = { summary: { totalCount: 0, totalComp: 0 }, months: [{ month: 'ต.ค. 69', count: 0, comp: 0 }] };
  d.otherFunds.months[0].bmta = 0; d.otherFunds.summary.totalBmta = 0;
  d.ip.months.forEach((m) => { m.compAfterCut = 0; }); d.ip.summary.totalCompAfter = 0;
  const c = billTableCards(billTables(d));
  assert.ok(!c.some((x) => x.id === 'telemed'));
  assert.ok(!c.some((x) => x.name === 'ขสมก.'));
  assert.equal(c.find((x) => x.id === 'ip').amount, 300);
  assert.equal(c.find((x) => x.id === 'ip').months, 3);
});
test('OP sums money columns, null-safe', () => {
  const op = { id: 'op', title: 'OP รายเดือน', columns: [{ key: 'month', kind: 'text' }, { key: 'totalCases', kind: 'int' }, { key: 'a', kind: 'baht' }, { key: 'b', kind: 'baht' }],
    rows: [{ month: 'ต.ค. 69', totalCases: 9, a: 10, b: null }], total: { month: 'รวม', totalCases: 9, a: 10, b: null } };
  assert.equal(billTableCards([op])[0].amount, 10);
  assert.deepEqual(billTableCards([{ ...op, total: { month: 'รวม', a: null, b: null } }]), []);
});
test('negative amount has no pct', () => {
  const d = clone(billBody);
  d.opFixed.net = -50;
  const c = billTableCards(billTables(d));
  assert.equal(c.find((x) => x.id === 'opFixed').amount, -50);
  assert.equal(c.find((x) => x.id === 'opFixed').pct, null);
  assert.ok(Math.abs(c.reduce((a, x) => a + (x.pct ?? 0), 0) - 100) < 0.01);
  assert.equal(c.at(-1).id, 'opFixed');
});
test('unknown and non-fund tables are skipped; no cards without fund tables', () => {
  assert.ok(!cards.some((c) => ['ipSum', 'smt', 'pivotMap'].includes(c.id)));
  assert.deepEqual(billTableCards([{ id: 'future', title: 'x', columns: [{ key: 'comp', kind: 'baht' }], rows: [{ comp: 5 }], total: { comp: 5 } }]), []);
  assert.deepEqual(billTableCards(billTables({ smt: clone(billBody.smt), pivotMap: clone(billBody.pivotMap) })), []);
  assert.deepEqual(billTableCards(null), []);
});
```

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/bill-table-cards.test.js` → FAIL (`billTableCards` is not a function / not exported)
- [ ] **Step 3: เขียน `billTableCards(tables)` ใน `web/js/bill/tables.js`** ต่อท้ายไฟล์ ตามกติกาด้านบน (ตารางกติกา id → วิธีหายอดเป็น object เดียว; ใช้ฟังก์ชันหายอดตัวเดียวกันกับทั้ง `total` และแต่ละแถว เพื่อนับเดือน)
- [ ] **Step 4: รันให้ผ่าน** — `node --test tests/web/bill-table-cards.test.js` → PASS ทั้ง 7 ข้อ
- [ ] **Step 5: Commit**

```bash
git add -- web/js/bill/tables.js tests/web/bill-table-cards.test.js
git commit -m "feat(bill): fund cards built from the fund table totals" -- web/js/bill/tables.js tests/web/bill-table-cards.test.js
```

---

### Task 2: หัวข้อการ์ดบนแดชบอร์ด

**Files:**
- Modify: `web/js/views/bill-dashboard.js`, `web/css/app.css`
- Test: `tests/web/bill-table-cards.test.js`

**Interfaces:**
- Consumes: `billTables` (`../bill/tables.js`), `billTableCards` (Task 1), `fmtBaht`, `html`
- Produces: `export function billTableSectionHtml(cards) -> html | ''` ใน `bill-dashboard.js`

**หน้าตา (จาก spec):** `<div class="card"><h2>ยอดชดเชยตามตารางรายกองทุน</h2><p class="muted">คลิกการ์ดเพื่อเปิดตารางของกองทุนนั้น</p><div class="kpi-grid bill-funds">…</div></div>`
การ์ดละใบ: `<a class="card bill-fund" href="#/bill/detail?t=${encodeURIComponent(id)}" title="เปิดตาราง ${group}">` ภายใน
`.code` = `group`, `.name` = `name` (เฉพาะเมื่อไม่ใช่ `null`), `.amt` = `fmtBaht(amount)`, `.share` = แถบ (กว้างตาม `shareW(pct)` ที่มีอยู่แล้ว) + `.pct`
ข้อความ `.pct` = `"12.34%"` หรือ `"—"` ตามด้วย `" · N เดือน"` เมื่อ `months !== null` และ `<span class="sr-only"> ของยอดรวมทุกกองทุนในตาราง</span>`; ไม่มี `data-code`

- [ ] **Step 1: เขียนเทสต์ที่ล้มเหลว** ต่อในไฟล์เดิม (`V = await import('../../web/js/views/bill-dashboard.js')`):

```js
test('section: links open the fund tab, figures shown', () => {
  const s = V.billTableSectionHtml(cards).toString();
  assert.match(s, /ยอดชดเชยตามตารางรายกองทุน/);
  assert.match(s, /href="#\/bill\/detail\?t=ip"/);
  assert.equal(s.match(/href="#\/bill\/detail\?t=other"/g).length, 6);
  assert.match(s, /ประกันสังคม/);
  assert.match(s, /฿400/);
  assert.match(s, /· 3 เดือน/);
  assert.ok(!s.includes('data-code'));
  assert.ok(!s.includes('onclick'));
});
test('section hidden when empty', () => { assert.equal(V.billTableSectionHtml([]).toString(), ''); });
test('section escapes text and the link id', () => {
  const s = V.billTableSectionHtml([{ id: 'x"><b', group: XSS, name: XSS, amount: 5, months: null, pct: 100 }]).toString();
  noRaw(s);
  assert.match(s, /t=x%22%3E%3Cb"/);
  assert.ok(!s.includes('เดือน')); // months null → no "· N เดือน"
});
```
(`XSS`, `noRaw` เหมือน `tests/web/bill-views.test.js` บรรทัด 20–21)

- [ ] **Step 2: รันให้เห็นว่าล้ม** — `node --test tests/web/bill-table-cards.test.js` → 3 ข้อใหม่ FAIL (`billTableSectionHtml` is not a function)
- [ ] **Step 3: เขียน `billTableSectionHtml(cards)`** และใน `drawBody` ใส่ `${billTableSectionHtml(billTableCards(billTables(d)))}` ต่อจากการ์ด "กองทุน (ยอด SMT คงเหลือ)" ก่อนการ์ด "แนวโน้ม SMT รายเดือน"
- [ ] **Step 4: CSS** ใน `web/css/app.css` ต่อจากกฎ `.bill-fund .pct`: `a.bill-fund { text-decoration:none; }`
- [ ] **Step 5: รันเทสต์ทั้งหมด** — `npm test` → ผ่านทั้งหมด (696 + 10 ข้อใหม่), fail 0
- [ ] **Step 6: ดูในเบราว์เซอร์** — `$env:PORT=5180; npm run dev` แล้วเปิด `http://127.0.0.1:5180/#/bill` (ผู้ใช้ `exec` PIN `123456`):
  หัวข้อใหม่อยู่ใต้การ์ด SMT; การ์ดเรียงมากไปน้อย; คลิกการ์ด "ประกันสังคม" แล้วไปแท็บ "กองทุนอื่น"; การ์ด SMT เดิมยังเปิดหน้าต่างกราฟ;
  หน้าจอกว้าง 390px การ์ดเรียงลงล่างไม่ล้นจอ
- [ ] **Step 7: Commit**

```bash
git add -- web/js/views/bill-dashboard.js web/css/app.css tests/web/bill-table-cards.test.js
git commit -m "feat(bill): dashboard shows a card per fund from the fund tables" -- web/js/views/bill-dashboard.js web/css/app.css tests/web/bill-table-cards.test.js
```
