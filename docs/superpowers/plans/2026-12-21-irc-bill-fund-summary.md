# สรุปการชดเชยตามรายกองทุน — แผนลงมือ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** แดชบอร์ด `#/bill` มีหัวข้อเดียว "สรุปการชดเชยตามรายกองทุน" แทนสองหัวข้อการ์ดกองทุนเดิม กองทุนละการ์ด ไม่ซ้ำ มีสีตามกลุ่ม

**Architecture:** ฟังก์ชัน pure ใหม่ `billFundSummary(d)` รวมผลของ `billFundCards(d)` กับ `billTableCards(billTables(d))` ด้วยตารางจับคู่คงที่;
หน้าแดชบอร์ดวาดการ์ดชุดเดียวจากผลนั้น ใช้ CSS custom properties ต่อกลุ่มสี; หน้าต่างกราฟเดิมได้ลิงก์ "เปิดตาราง"

**Tech Stack:** ES modules ในเบราว์เซอร์ ไม่มี build step; `node --test`

**Spec:** `docs/superpowers/specs/2026-12-21-irc-bill-fund-summary-design.md`

## Global Constraints

- ไม่แตะ `gas/`, ไม่เพิ่ม dependency, ข้อความจากข้อมูลผ่าน `html` (escape) เท่านั้น ไม่มี inline handler
- UI ภาษาไทย; หัวข้อ = `สรุปการชดเชยตามรายกองทุน` ตรงตัว
- คู่กองทุน: `OP→opFixed`, `IP→ip`, `LGO→lgo`, `HD→kidney`, `RH→rh`; `TTM` กับ `telemed` ไม่จับคู่
- กลุ่ม: `uc` = รหัส OP/IP/PP และตาราง op/opFixed/ip · `other` = รหัส LGO และตาราง lgo/ofc/other · `nhso` = ที่เหลือทั้งหมด
- ชื่อกลุ่ม: `uc` "กองทุนหลัก UC", `nhso` "บริการเฉพาะ สปสช.", `other` "สิทธิอื่น"; สี `uc`=brand, `nhso`=sky, `other`=amber (ตัวแปรใน `:root`)
- `report.js` ยังเรียก `billFundCards` เหมือนเดิม; `billTableCards` คงไว้ (summary ใช้)
- ข้อมูลทดสอบสังเคราะห์เท่านั้น

## Review Focus

1. ยอด SMT ติดลบ (หักคืนมากกว่าโอน): การ์ดยังอยู่ ยังดูดการ์ดตารางคู่ไป, `pct` = null, อยู่ท้ายสุด — เทสต์ใน Task 1
2. ชื่อ/รหัสกองทุนที่มี `<img onerror>` ทั้งจาก SMT และตาราง: escape ทั้งป้าย ชื่อ `data-code` และ `href` — เทสต์ใน Task 2
3. ไม่มีการ์ดเลย (SMT ไม่มี byFund และไม่มีตาราง): หัวข้อแสดง "ยังไม่มีข้อมูล" ไม่ใช่กริดว่าง — เทสต์ใน Task 2
4. รหัส SMT ที่อยู่ในตารางคู่แต่ไม่มีตารางนั้นในข้อมูล: `tableId` = null และหน้าต่างไม่มีลิงก์ "เปิดตาราง" — เทสต์ใน Task 1 และ 3
5. ผู้ใช้ที่ตั้งลดการเคลื่อนไหว: การ์ดไม่ขยับตอน hover — เทสต์ CSS ใน Task 2

---

### Task 1: `billFundSummary(d)` และแก้กราฟ TTM

**Files:**
- Create: `web/js/bill/summary.js`
- Modify: `web/js/bill/model.js` (ตัดบรรทัด `TTM` ใน `billFundMonthly`)
- Test: create `tests/web/bill-fund-summary.test.js`; modify `tests/web/bill-views.test.js:72`

**Interfaces:**
- Consumes: `billFundCards(d)` → `[{ code, name, remain, pct }]` (`model.js`); `billTables(d)`, `billTableCards(tables)` → `[{ id, group, name, amount, months, pct }]` (`tables.js`)
- Produces:
  - `billFundSummary(d) → Array<{ key: string, label: string, name: string|null, amount: number, source: 'smt'|'table', code: string|null, tableId: string|null, months: number|null, group: 'uc'|'nhso'|'other', pct: number|null }>`
  - `BILL_GROUP_LABEL = { uc: 'กองทุนหลัก UC', nhso: 'บริการเฉพาะ สปสช.', other: 'สิทธิอื่น' }`
  - `billFundTableId(d, code) → string|null` (ตารางคู่ของรหัส SMT ที่มีอยู่จริงใน `billTables(d)`)

กติกา: การ์ด SMT ที่ `remain` เป็นตัวเลขและไม่ใช่ 0 → `{ key: 'smt:'+code, label: code, name: name===code ? null : name, amount: remain, source: 'smt', code, tableId: billFundTableId, months: null }`
และการ์ดตารางคู่ของมันถูกตัดออก; การ์ด SMT ที่ยอดใช้ไม่ได้ → ไม่ทำการ์ด (การ์ดตารางคู่ ถ้ามี ยังอยู่);
การ์ดตาราง → `{ key: 'table:'+id(+':'+name ถ้ามี name), label: group, name, amount, source: 'table', code: null, tableId: id, months }`;
`pct` คิดใหม่บนฐานผลรวมยอดบวกของทุกการ์ด; เรียง `amount` มากไปน้อย (sort แบบ stable)

- [ ] **Step 1: เขียนเทสต์ที่ล้ม** ใน `tests/web/bill-fund-summary.test.js` (หัวไฟล์เหมือน `bill-table-cards.test.js`: `billBody` ผ่าน `billClean_`)

```js
const S = billFundSummary(billBody);
test('one card per fund: SMT wins its pair, other tables stay', () => {
  assert.equal(S.length, 18);
  assert.deepEqual(S.slice(0, 4).map((c) => c.key), ['smt:IP', 'smt:OP', 'table:kidney', 'table:moph']);
  assert.ok(!S.some((c) => c.key === 'table:ip' || c.key === 'table:opFixed'));
  const ip = S.find((c) => c.key === 'smt:IP');
  assert.deepEqual([ip.amount, ip.source, ip.code, ip.tableId, ip.months, ip.name, ip.label], [2000, 'smt', 'IP', 'ip', null, null, 'IP']);
  assert.equal(S.find((c) => c.key === 'smt:OP').name, 'กองทุนผู้ป่วยนอก');
  assert.equal(S.find((c) => c.key === 'smt:OP').tableId, 'opFixed');
  assert.equal(S.find((c) => c.key === 'table:op').months, 3);
  assert.equal(new Set(S.map((c) => c.key)).size, S.length);
});
test('pct shares one base and sums to 100', () => {
  assert.ok(Math.abs(S.reduce((a, c) => a + c.pct, 0) - 100) < 0.01);
  assert.equal(S[0].pct.toFixed(2), (2000 / 3723 * 100).toFixed(2));
});
test('HD absorbs ไตวาย, LGO absorbs LGO, TTM never absorbs Telemedicine', () => {
  const d = clone(billBody);
  d.smt.byFund.push({ code: 'HD', remain: 900 }, { code: 'LGO', remain: 50 }, { code: 'TTM', remain: 500 }, { code: 'RH', remain: 70 });
  const c = billFundSummary(d);
  for (const k of ['table:kidney', 'table:lgo', 'table:rh']) assert.ok(!c.some((x) => x.key === k), k);
  assert.ok(c.some((x) => x.key === 'table:telemed'));
  assert.equal(c.find((x) => x.key === 'smt:TTM').tableId, null);
  assert.equal(c.find((x) => x.key === 'smt:HD').tableId, 'kidney');
});
test('an SMT figure of 0 or absent leaves the table card in place', () => {
  const d = clone(billBody);
  d.smt.byFund.find((f) => f.code === 'IP').remain = 0;
  const c = billFundSummary(d);
  assert.ok(!c.some((x) => x.key === 'smt:IP'));
  assert.equal(c.find((x) => x.key === 'table:ip').amount, 270);
});
test('negative SMT figure keeps its card and pair, no pct, sorted last', () => {
  const d = clone(billBody);
  d.smt.byFund.find((f) => f.code === 'OP').remain = -40;
  const c = billFundSummary(d);
  assert.equal(c.at(-1).key, 'smt:OP');
  assert.equal(c.at(-1).pct, null);
  assert.ok(!c.some((x) => x.key === 'table:opFixed'));
});
test('groups', () => {
  const g = Object.fromEntries(S.map((c) => [c.key, c.group]));
  assert.equal(g['smt:IP'], 'uc'); assert.equal(g['smt:OP'], 'uc'); assert.equal(g['table:op'], 'uc');
  assert.equal(g['table:ofc'], 'other'); assert.equal(g['table:lgo'], 'other'); assert.equal(g['table:other:ประกันสังคม'], 'other');
  assert.equal(g['table:kidney'], 'nhso'); assert.equal(g['table:moph'], 'nhso');
  const d = clone(billBody); d.smt.byFund.push({ code: 'LGO', remain: 5 }, { code: 'CR', remain: 5 }, { code: 'PP', remain: 5 });
  const g2 = Object.fromEntries(billFundSummary(d).map((c) => [c.key, c.group]));
  assert.deepEqual([g2['smt:LGO'], g2['smt:CR'], g2['smt:PP']], ['other', 'nhso', 'uc']);
});
test('billFundTableId: null when the pair table is absent; empty input', () => {
  const d = clone(billBody); delete d.ip;
  assert.equal(billFundTableId(d, 'IP'), null);
  assert.equal(billFundTableId(billBody, 'IP'), 'ip');
  assert.equal(billFundTableId(billBody, 'TTM'), null);
  assert.deepEqual(billFundSummary(null), []);
});
```

แก้ `tests/web/bill-views.test.js:72` เป็น: `assert.equal(M.billFundMonthly(d, 'TTM'), null); // TTM = แพทย์แผนไทย, never the Telemedicine table; fixture has no SMT TTM`
และเพิ่ม: d.smt.byMonth[0].byFund.TTM = 12 → `billFundMonthly(d, 'TTM')` = `{ labels: ['ต.ค. 69','พ.ย. 69'], values: [12, 0], source: 'smt' }`

- [ ] **Step 2: รัน** `node --test tests/web/bill-fund-summary.test.js tests/web/bill-views.test.js` → ล้ม (ไม่มีโมดูล / TTM ยังอ่าน telemed)
- [ ] **Step 3: เขียน `web/js/bill/summary.js`** ตาม Interfaces และลบบรรทัด `else if (code === 'TTM') own = rows(d.telemed, …)` ใน `model.js` (แก้คอมเมนต์ HD/TTM/RH ให้ไม่พูดถึง TTM)
- [ ] **Step 4: รัน** คำสั่งเดิม → ผ่าน
- [ ] **Step 5: Commit** `feat(bill): one fund summary from SMT and fund-table cards; TTM chart reads SMT`

### Task 2: หัวข้อ "สรุปการชดเชยตามรายกองทุน" และสีการ์ด

**Files:**
- Modify: `web/js/views/bill-dashboard.js` (ลบ `billFundCardsHtml`, `billTableSectionHtml`; เพิ่ม `billFundSummaryHtml`; `drawBody` ใช้ตัวใหม่แทนสองหัวข้อ)
- Modify: `web/css/app.css` (บล็อก `.bill-fund` บรรทัด ~321-332)
- Test: `tests/web/bill-fund-summary.test.js`; ลบเทสต์ section จาก `tests/web/bill-table-cards.test.js` (5 เทสต์ที่เรียก `billTableSectionHtml`) และย้ายเทสต์ `billFundCardsHtml` ใน `tests/web/bill-views.test.js` (บรรทัด ~136, ~160) ไปใช้ `billFundSummaryHtml`

**Interfaces:**
- Consumes: `billFundSummary`, `BILL_GROUP_LABEL` (Task 1)
- Produces: `billFundSummaryHtml(cards) → html` — ทั้ง `<div class="card bill-summary">…</div>`

หน้าตา: `<h2>สรุปการชดเชยตามรายกองทุน</h2>`; ไม่มีการ์ด → `<p class="muted">ยังไม่มีข้อมูล</p>` แทนส่วนที่เหลือ;
มีการ์ด → `<p class="muted">คลิกการ์ดเพื่อดูกราฟรายเดือนหรือเปิดตาราง · กองทุนที่มีทั้งยอด SMT และตาราง แสดงยอด SMT คงเหลือ</p>`
+ `<ul class="bill-legend" aria-label="สีของกลุ่มกองทุน">` มี `<li class="g-uc|g-nhso|g-other">` ตามลำดับ uc, nhso, other ข้อความจาก `BILL_GROUP_LABEL`
+ `<div class="kpi-grid bill-funds">` การ์ดละใบ:
- `source==='smt'` → `<button type="button" class="card bill-fund g-<group>" data-code="<code>" title="คลิกเพื่อดูกราฟรายเดือน">`
- `source==='table'` → `<a class="card bill-fund g-<group>" href="#/bill/detail?t=<encodeURIComponent(tableId)>" title="เปิดตาราง <label>">`
- ข้างใน: `.code` (label), `.name` (ถ้ามี), `strong.amt` (`fmtBaht`), `span.src` ("ยอด SMT คงเหลือ" หรือ "ตามตาราง" + " · N เดือน" ถ้า months),
  `.share` (bar + `.pct` เดิม, sr-only " ของยอดรวมทุกกองทุน"), และ `<span class="sr-only">กลุ่ม <label ของกลุ่ม></span>`

CSS: `.g-uc{--fc:var(--brand);--fc-bg:var(--brand-bg);--fc-ink:var(--brand-ink)}` `.g-nhso` (sky) `.g-other` (amber);
`.bill-fund` = แถบสี 4px ด้านบน (`::before`), พื้นไล่จาก `--fc-bg` จาง ๆ ลงเป็นขาว, `.code` ใช้ `--fc-bg/--fc-ink`, `.bar i` ใช้ `--fc`,
hover = เส้นขอบ `--fc` + ยกขึ้น 2px; `.src` 12.5px `--muted`; `.bill-legend` แถวจุดสี; ใน `@media (prefers-reduced-motion:reduce)` ปิด transform ของ `.bill-fund:hover`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
test('section: one heading replaces both old ones; buttons for SMT, links for tables', () => {
  const s = V.billFundSummaryHtml(S).toString();
  assert.match(s, /<h2>สรุปการชดเชยตามรายกองทุน<\/h2>/);
  assert.ok(!/ยอด SMT คงเหลือ\)|ยอดชดเชยตามตารางรายกองทุน/.test(s));
  assert.match(s, /<button type="button" class="card bill-fund g-uc" data-code="IP"/);
  assert.match(s, /<a class="card bill-fund g-nhso" href="#\/bill\/detail\?t=kidney"/);
  assert.equal((s.match(/href="#\/bill\/detail\?t=other"/g) || []).length, 6);
  assert.ok(!s.includes('t=ip"') && !s.includes('t=opFixed"'));
  assert.match(s, /ยอด SMT คงเหลือ/);
  assert.match(s, /ตามตาราง · 3 เดือน/);
  assert.match(s, /<ul class="bill-legend"[^>]*><li class="g-uc">กองทุนหลัก UC<\/li><li class="g-nhso">บริการเฉพาะ สปสช\.<\/li><li class="g-other">สิทธิอื่น<\/li><\/ul>/);
  assert.match(s, /%<span class="sr-only"> ของยอดรวมทุกกองทุน<\/span>/);
  assert.match(s, /<span class="sr-only">กลุ่ม สิทธิอื่น<\/span>/);
  assert.ok(!/onclick|onerror=|javascript:/i.test(s));
  assert.ok(!s.includes('· 0 เดือน'));
});
test('section: no cards says so', () => {
  const s = V.billFundSummaryHtml([]).toString();
  assert.match(s, /สรุปการชดเชยตามรายกองทุน/); assert.match(s, /ยังไม่มีข้อมูล/); assert.ok(!s.includes('bill-funds'));
});
test('section escapes SMT and table text, code and link id', () => {
  const s = V.billFundSummaryHtml([
    { key: 'smt:x', label: XSS, name: XSS, amount: 5, source: 'smt', code: XSS, tableId: null, months: null, group: 'nhso', pct: 50 },
    { key: 'table:x', label: XSS, name: XSS, amount: 5, source: 'table', code: null, tableId: 'x"><b', months: null, group: 'other', pct: 50 },
  ]).toString();
  noRaw(s); assert.match(s, /t=x%22%3E%3Cb"/);
});
test('css: group colours from the theme, reduced motion', () => {
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.g-uc\s*\{[^}]*--fc:\s*var\(--brand\)/);
  assert.match(css, /\.g-nhso\s*\{[^}]*--fc:\s*var\(--sky\)/);
  assert.match(css, /\.g-other\s*\{[^}]*--fc:\s*var\(--amber\)/);
  assert.match(css, /\.bill-fund \.bar i\s*\{[^}]*background:\s*var\(--fc/);
  assert.match(css, /prefers-reduced-motion:reduce\)\s*\{[^@]*\.bill-fund:hover\s*\{[^}]*transform:\s*none/);
});
test('dashboard draws the summary, not the two old sections', () => {
  const src = readFileSync(new URL('../../web/js/views/bill-dashboard.js', import.meta.url), 'utf8');
  assert.match(src, /billFundSummaryHtml\(billFundSummary\(d\)\)/);
  assert.ok(!src.includes('billTableSectionHtml') && !src.includes('billFundCardsHtml'));
});
```

ใน `bill-views.test.js`: เทสต์ escape (บรรทัด ~136) เปลี่ยน `V.billFundCardsHtml(M.billFundCards(d))` → `V.billFundSummaryHtml(billFundSummary(d))` (import จาก `summary.js`);
เทสต์ "fund cards: data-code" (~160) ใช้ `billFundSummaryHtml(billFundSummary(...))` ค่าที่ตรวจเหมือนเดิม (`data-code="OP"`)

- [ ] **Step 2: รัน** `node --test tests/web/bill-fund-summary.test.js tests/web/bill-views.test.js tests/web/bill-table-cards.test.js` → ล้ม
- [ ] **Step 3: เขียน `billFundSummaryHtml`**, แก้ `drawBody` (หัวข้อเดียวแทนสองหัวข้อเดิม ที่ตำแหน่งเดิม), ลบสองฟังก์ชันเก่าและ import ที่ไม่ใช้, แก้ CSS
- [ ] **Step 4: รัน** คำสั่งเดิม และ `node --test` ทั้งหมด → ผ่าน
- [ ] **Step 5: Commit** `feat(bill): สรุปการชดเชยตามรายกองทุน — one section, colour by fund group`

### Task 3: ลิงก์ "เปิดตาราง" ในหน้าต่างกราฟ

**Files:**
- Modify: `web/js/views/bill-dashboard.js` (`showFund`)
- Test: `tests/web/bill-fund-summary.test.js`

**Interfaces:**
- Consumes: `billFundTableId(d, code)` (Task 1)
- Produces: `billModalActionsHtml(tableId: string|null) → html` = `<div class="modal-actions">` + (ถ้ามี tableId) `<a class="btn" data-table href="#/bill/detail?t=<encoded>">เปิดตาราง</a>` + `<button type="button" class="btn btn-ghost" data-close>ปิด</button></div>`

- [ ] **Step 1: เขียนเทสต์ที่ล้ม**

```js
test('modal actions: table link only when the fund has a table', () => {
  const a = V.billModalActionsHtml('ip').toString();
  assert.match(a, /<a class="btn" data-table href="#\/bill\/detail\?t=ip">เปิดตาราง<\/a>/);
  assert.match(a, /data-close>ปิด</);
  assert.ok(!V.billModalActionsHtml(null).toString().includes('data-table'));
  const src = readFileSync(new URL('../../web/js/views/bill-dashboard.js', import.meta.url), 'utf8');
  assert.match(src, /querySelector\('\[data-table\]'\)\?\.addEventListener\('click', close\)/);
});
```

- [ ] **Step 2: รัน** → ล้ม
- [ ] **Step 3:** `showFund` ใช้ `billModalActionsHtml(billFundTableId(d, code))` แทนสตริง modal-actions เดิม; ใน `onMount` ผูก `[data-table]` click → `close` (ให้ลิงก์พาไปหน้าตารางเองและหน้าต่างปิด)
- [ ] **Step 4: รัน** `node --test` ทั้งหมด → ผ่าน
- [ ] **Step 5: Commit** `feat(bill): the fund chart window links to its table`

### ตรวจในเบราว์เซอร์ (หลัง Task 3)

`npm run dev` แล้วเปิด `#/bill`: หัวข้อเดียว, การ์ดไม่ซ้ำ, สีสามกลุ่ม, คลิกการ์ด SMT เปิดกราฟพร้อม "เปิดตาราง", คลิกการ์ดตารางไปแท็บถูก, หน้าจอแคบไม่ล้น
