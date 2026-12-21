# หน้าแรก: การ์ดแยกหมวด Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** หน้าแรกแสดงการ์ดเป็น 5 หมวดที่มีหัวข้อ โดยหมวด อุปกรณ์และอวัยวะเทียม อยู่ล่างสุด

**Architecture:** `buildHomeModel` ใน `web/js/views/home.js` จัดการ์ดที่ผ่านตัวกรองแล้วลงหมวดตาม `HOME_SECTIONS`
`renderHome` วาดแต่ละหมวดเป็น `<section>` ที่มีหัวข้อและ grid ของตัวเอง ไม่แตะ `nav.js` และเมนูซ้าย

**Tech Stack:** vanilla ES modules, tagged-template `html`, `node --test`

**Spec:** `docs/superpowers/specs/2026-12-21-irc-home-card-groups-design.md`

## Global Constraints

- หมวดและลำดับ (ชื่อหมวดตามนี้ทุกตัวอักษร):
  1. `ภาพรวมและยุทธศาสตร์`: EXEC, STRAT
  2. `การเรียกเก็บและเงินชดเชย`: BILL, DMIS, TLM
  3. `การเงินการคลัง`: FIN, FKPI
  4. `ลูกหนี้และชาร์ตผู้ป่วยใน`: AR, CHART
  5. `อุปกรณ์และอวัยวะเทียม`: INST
- โมดูลที่ไม่อยู่ในหมวดไหนไปอยู่หมวด `อื่น ๆ` ท้ายสุด ห้ามหายไป
- ห้ามแก้ `web/js/nav.js` และห้ามพึ่งลำดับใน `MODULES` (PR #27 เปลี่ยนลำดับนั้นอยู่)
- `counts` ของปุ่มกรองนับเหมือนเดิม
- ทุกคำสั่งรันใน worktree `C:/Projects/irc-home-card-groups`

## Review Focus

1. ค้นหาแล้วเจอการ์ดหลายหมวด: แต่ละหมวดที่มีการ์ดตรงต้องแสดงพร้อมหัวข้อ เฉพาะการ์ดที่ตรง (Task 1: `home sections drop empty groups after filter and query`)
2. ค้นหาหรือกรองแล้วไม่เหลือการ์ด: ขึ้น "ไม่พบระบบที่ค้นหา" ไม่มีหัวข้อหมวดค้างอยู่ (Task 2: `render: filtered home shows only sections with cards`)
3. มีโมดูลใหม่ที่ยังไม่ได้ใส่หมวด: การ์ดอยู่หมวด `อื่น ๆ` ท้ายสุด (Task 1: `unlisted modules go to อื่น ๆ at the end`)
4. ชุดโมดูลที่ไม่มีบาง code ในหมวด (เช่น เทสต์ที่ส่งโมดูลเอง): ข้ามไป ไม่ error (Task 1: เทสต์เดียวกับข้อ 3 ใช้ชุดโมดูล 1 ตัว)
5. ตอนกำลังโหลด skeleton ยังเป็น grid หลายคอลัมน์: ครอบด้วย `.home-grid` (Task 2 step 3, ตรวจด้วยตาบน dev server)

---

### Task 1: จัดการ์ดลงหมวดใน `buildHomeModel`

**Files:**
- Modify: `web/js/views/home.js`
- Test: `tests/web/home.test.js`

**Interfaces:**
- Produces: `export const HOME_SECTIONS: { key: string, title: string, codes: string[] }[]`
  โดย key คือ `overview`, `claim`, `finance`, `ar`, `inst`
- Produces: `buildHomeModel(...)` (signature เดิม) คืน `{ counts, cards, sections }`
  - `sections: { key, title, cards }[]` เฉพาะหมวดที่มีการ์ด เรียงตาม `HOME_SECTIONS` และการ์ดในหมวดเรียงตาม `codes`
  - การ์ดที่ไม่อยู่ในหมวดไหนเข้าหมวด `{ key: 'other', title: 'อื่น ๆ' }` ท้ายสุด โดยเรียงตามลำดับใน `modules`
  - `cards` = `sections.flatMap((s) => s.cards)`

- [ ] **Step 1: Write the failing tests** (เพิ่มใน `tests/web/home.test.js` และ import `HOME_SECTIONS`)

```js
const secs = (m) => m.sections.map((s) => [s.title, s.cards.map((c) => c.code)]);

test('home sections: groups in order, INST last', () => {
  const m = build(summary, {}, [], {}, MODULES);
  assert.deepEqual(secs(m), [
    ['ภาพรวมและยุทธศาสตร์', ['EXEC', 'STRAT']],
    ['การเรียกเก็บและเงินชดเชย', ['BILL', 'DMIS', 'TLM']],
    ['การเงินการคลัง', ['FIN', 'FKPI']],
    ['ลูกหนี้และชาร์ตผู้ป่วยใน', ['AR', 'CHART']],
    ['อุปกรณ์และอวัยวะเทียม', ['INST']],
  ]);
  assert.deepEqual(codes(m), ['EXEC', 'STRAT', 'BILL', 'DMIS', 'TLM', 'FIN', 'FKPI', 'AR', 'CHART', 'INST']);
});

test('every module sits in exactly one home section', () => {
  const listed = HOME_SECTIONS.flatMap((s) => s.codes);
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual([...listed].sort(), MODULES.map((m) => m.code).sort());
});

test('unlisted modules go to อื่น ๆ at the end', () => {
  const m = build();
  assert.deepEqual(secs(m).at(-1), ['อื่น ๆ', ['ZZZ']]);
  assert.equal(m.counts.all, 11);
  const only = buildHomeModel([ZZZ], null, {}, [], {});
  assert.deepEqual(secs(only), [['อื่น ๆ', ['ZZZ']]]);
});

test('home sections drop empty groups after filter and query', () => {
  assert.deepEqual(secs(build(summary, {}, [], { filter: 'has' })), [['การเรียกเก็บและเงินชดเชย', ['TLM']]]);
  assert.deepEqual(secs(build(summary, {}, [], { q: 'ลูกหนี้' })), [['ลูกหนี้และชาร์ตผู้ป่วยใน', ['AR']]]);
  assert.deepEqual(build(summary, {}, [], { q: 'tlm', filter: 'none' }).sections, []);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/web/home.test.js`
Expected: 4 เทสต์ใหม่ FAIL (`HOME_SECTIONS` เป็น undefined หรือ `m.sections` เป็น undefined) เทสต์เดิมยัง PASS

- [ ] **Step 3: Add `HOME_SECTIONS` and the sections step in `buildHomeModel`**

ใส่ `HOME_SECTIONS` ไว้เหนือ `buildHomeModel` พร้อมคอมเมนต์ว่าเป็นลำดับของหน้าแรกเท่านั้น ส่วนเมนูซ้ายใช้ `NAV_GROUPS`
ทำการจัดหมวดหลังกรองเสร็จ (หลัง filter `has` / `none`)

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/web/home.test.js`
Expected: PASS ทั้งไฟล์

- [ ] **Step 5: Commit**

```bash
git add web/js/views/home.js tests/web/home.test.js
git commit -m "feat(home): group home cards into sections (model)"
```

### Task 2: วาดหมวดบนหน้าแรก

**Files:**
- Modify: `web/js/views/home.js` (`cardHtml`, `renderHome`, `mount`)
- Modify: `web/css/app.css` (ส่วน `/* ---------- หน้าแรก ---------- */`)
- Test: `tests/web/home.test.js`

**Interfaces:**
- Consumes: `buildHomeModel(...).sections` จาก Task 1
- Produces: `renderHome(model, { loggedIn })` วาดหมวดละ 1 อัน:
  `<section class="home-sec" aria-labelledby="home-sec-{key}"><h2 class="sec-head" id="home-sec-{key}">{title}</h2><div class="home-grid">…การ์ด…</div></section>`
  ชื่อการ์ดเปลี่ยนเป็น `<h3 class="home-card-title">` ถ้าไม่มีหมวดเลย ยังคืน `<p class="muted">ไม่พบระบบที่ค้นหา</p>`

- [ ] **Step 1: Write the failing tests**

แก้เทสต์เดิม `card title shows the whole module name…` บรรทัด `<h2 class="home-card-title">` เป็น `<h3 class="home-card-title">` แล้วเพิ่ม:

```js
test('render: one heading and grid per section, in order', () => {
  const out = renderHome(build(summary, {}, [], {}, MODULES)).toString();
  const titles = ['ภาพรวมและยุทธศาสตร์', 'การเรียกเก็บและเงินชดเชย', 'การเงินการคลัง', 'ลูกหนี้และชาร์ตผู้ป่วยใน', 'อุปกรณ์และอวัยวะเทียม'];
  assert.equal(out.match(/<h2 class="sec-head"/g).length, 5);
  assert.equal(out.match(/class="home-grid"/g).length, 5);
  const at = titles.map((t) => out.indexOf(`>${t}</h2>`));
  assert.ok(at.every((i, n) => i > 0 && (n === 0 || i > at[n - 1])), String(at));
  assert.ok(out.includes('<section class="home-sec" aria-labelledby="home-sec-inst"><h2 class="sec-head" id="home-sec-inst">'));
  assert.ok(!out.includes('<h2 class="home-card-title">'));
});

test('render: filtered home shows only sections with cards', () => {
  const has = renderHome(build(summary, {}, [], { filter: 'has' })).toString();
  assert.ok(has.includes('การเรียกเก็บและเงินชดเชย'));
  assert.ok(!has.includes('ภาพรวมและยุทธศาสตร์'));
  const none = renderHome(build(summary, {}, [], { q: 'tlm', filter: 'none' })).toString();
  assert.ok(none.includes('ไม่พบระบบที่ค้นหา'));
  assert.ok(!none.includes('sec-head'));
});

test('CSS: home sections stack with a gap', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.home-sections\s*\{[^}]*flex-direction:\s*column[^}]*gap:/);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/web/home.test.js`
Expected: 3 เทสต์ใหม่และเทสต์ชื่อการ์ดที่แก้แล้ว FAIL

- [ ] **Step 3: Implement**

- `cardHtml`: เปลี่ยน `h2` ของชื่อการ์ดเป็น `h3`
- `renderHome`: วาดจาก `model.sections` ตาม markup ใน Interfaces
- `mount`: ตัวครอบ `#home-grid` เปลี่ยน class เป็น `home-sections` (id เดิม) และครอบ skeleton ด้วย `<div class="home-grid">`
- `app.css`: เพิ่ม `.home-sections { display:flex; flex-direction:column; gap:28px; }` ใต้ `.home-grid` เดิม

- [ ] **Step 4: Run the whole suite**

Run: `npm test`
Expected: PASS ทั้งหมด (จำนวนเทสต์เพิ่มจาก main 7 ตัว)

- [ ] **Step 5: Check in the browser**

Run: `npm run dev` แล้วเปิดหน้าแรก
Expected: 5 หมวดตามลำดับ หมวด อุปกรณ์และอวัยวะเทียม อยู่ล่างสุด ตอนโหลด skeleton เรียงหลายคอลัมน์
ค้นหา `ลูกหนี้` แล้วเหลือหมวดเดียว กด "มีข้อมูล" แล้วไม่มีหัวข้อหมวดว่างค้าง

- [ ] **Step 6: Commit**

```bash
git add web/js/views/home.js web/css/app.css tests/web/home.test.js
git commit -m "feat(home): render home cards under section headings"
```
