# IRC หน้าตาแบบ SMART-TB — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เปลี่ยนโครงหน้า สี ตัวอักษร และชิ้นส่วนของหน้าเว็บ IRC ให้เป็นรูปแบบเดียวกับ SELAPHUM SMART-TB (ธีมเขียวอมฟ้า V14.5) โดยไม่เปลี่ยนการทำงาน

**Architecture:** เขียน `web/css/app.css` ใหม่ด้วย token และชิ้นส่วนแบบ Smart TB โดย **คงชื่อ class เดิมที่ view ใช้อยู่** (เช่น `.btn-primary`, `.badge-ok`, `.table-wrap`) เพื่อให้ view แตะน้อยที่สุด; `shell.js` เปลี่ยน markup เป็นเมนูซ้ายบนพื้นเขียว + แผงเนื้อหามุมโค้ง; ส่วนที่คำนวณได้ (ไอคอนเมนู ชื่อหน้า สถานะย่อเมนู หัวหน้า) แยกเป็นฟังก์ชัน pure ที่เทสต์ได้ด้วย `node --test`

**Tech Stack:** HTML/CSS/ES modules ไม่มี build step · lucide 0.263.0 · Chart.js 4.4.7 · Google Fonts · `node --test` (Node ≥ 22)

**Spec:** `docs/superpowers/specs/2026-12-16-irc-smarttb-look-design.md` (อ่านคู่กับแผนนี้ — ค่า token และผังหน้าอยู่ในนั้น)

**ต้นแบบ:** `http://localhost/smarttb/public/` (หน้าเดียว CSS อยู่ใน `<style>` ชุดเดียว; กฎที่มีผลจริงคือชั้นท้ายสุด "V14.5") — ดูประกอบได้ ห้ามคัดลอกรูป/โลโก้ base64

## Global Constraints

- ไม่มี build step; ไม่เพิ่ม dependency; CDN ปักรุ่นเดิม (Chart.js 4.4.7, SheetJS 0.20.3, lucide 0.263.0); path แบบ relative ใน `web/`
- ไม่แตะ `gas/`, เส้นทางของหน้า, สิทธิ์, การปิดข้อมูล, ข้อความ UI เดิม (ยกเว้นที่แผนนี้ระบุ)
- ข้อความจากข้อมูลผ่าน `html` (escape) เสมอ; UI ภาษาไทย
- Token ใช้ค่าตามหัวข้อ "Token" ในสเปกทุกตัว ตัวอักษรตรงตัว; ฟอนต์ `IBM Plex Sans Thai` (400,500,600,700) + `Plus Jakarta Sans` (500,600,700,800); `theme-color` = `#14776f`
- ตัวอักษรบนพื้น `--brand` ต้องเป็น `#fff` หรือ `rgba(255,255,255,.92)` ขึ้นไป (≥ 4.5:1)
- จุดตัดจอ: ≤ 980px เมนูเป็นลิ้นชัก; ≤ 760px ซ่อนข้อความรองบนแถบบน; `@media (pointer:coarse)` เป้ากด ≥ 44px; เคารพ `prefers-reduced-motion`
- `npm test` ต้องผ่านทั้งหมดก่อน commit ทุก task; เทสต์เดิมที่ต้องแก้ ห้ามลดสิ่งที่ตรวจ
- ข้อความ commit ลงท้ายด้วย `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`

## Review Focus

1. **แถบบนที่ความกว้าง 981–1280px** มีของครบ (ตำแหน่งหน้า, ปีงบ, ค้นหา, ออนไลน์, PDPA นับถอยหลัง, ชื่อ · บทบาทยาว เช่น "ผู้ตรวจสอบเวชระเบียน", ออก): ต้องไม่ล้นจอแนวนอนและไม่ซ้อนกัน → Task 2 ขั้นตรวจด้วยตา + กฎ ellipsis
2. **route ที่ไม่มีในเมนู** (`#/login`, `#/account`, หน้าไม่พบ, hash ว่าง, hash มี `?query`): ตำแหน่งหน้าต้องไม่แสดง `undefined` → เทสต์ `pageTitleFor` ใน Task 2
3. **`localStorage` ใช้ไม่ได้** (โหมดส่วนตัว/ถูกบล็อก): ปุ่มย่อเมนูยังทำงานในรอบนั้น ไม่ throw → เทสต์ `readCollapsed/writeCollapsed` ใน Task 2
4. **lucide โหลดไม่ได้** (CDN ล่ม): เมนูยังอ่านได้และกดได้ ไม่มีช่องว่างแปลก → Task 2 ขั้นตรวจด้วยตา (บล็อก URL ของ lucide)
5. **class ที่ view ใช้แต่ CSS ใหม่ลืมนิยาม** (หน้าดูพังเงียบ ๆ): → เทสต์ครอบคลุม class ใน Task 1
6. **ป้ายเมนู/ชื่อผู้ใช้ยาว และเมนูค้นหาที่ไม่พบผล**: ตัด `…` ไม่ดันความกว้างเมนู; "ไม่พบเมนู" อ่านได้บนพื้นเขียว → Task 2 ขั้นตรวจด้วยตา

---

### Task 0: Worktree แยก (ห้าม `git switch`/`checkout` ในโฟลเดอร์หลัก)

โฟลเดอร์ `C:/Projects/Intelligence Revenue Center` กำลังถูกใช้ทำแผน DMIS บน branch `irc-plan2-dmis` (มีงานที่ยังไม่ commit) — งานของแผนนี้ทั้งหมดทำใน worktree แยก และทุกคำสั่ง/path ใน Task 1–4 หมายถึงภายใน worktree นั้น

- [ ] **Step 1:** จากโฟลเดอร์หลัก: `git worktree add ../irc-smarttb-look -b irc-smarttb-look main` แล้วใน `../irc-smarttb-look`: `git cherry-pick e950375 0a4c006` และ commit ล่าสุดที่แก้แผนนี้ (ดู `git log --oneline irc-plan2-dmis -- docs/superpowers/plans/2026-12-16-irc-smarttb-look.md`) — ตรวจ: `git log --oneline -4` เห็นเอกสารครบ, `npm test` ผ่าน, และ `git -C "../Intelligence Revenue Center" branch --show-current` ยังเป็น `irc-plan2-dmis`

### Task 1: ธีมและชิ้นส่วน (CSS + index.html)

**Files:**
- Modify: `web/index.html`, `web/css/app.css` (เขียนใหม่ทั้งไฟล์)
- Create: `tests/web/theme.test.js`

**Interfaces:**
- Produces (class ที่ task ถัดไปใช้):
  โครง `.side .side-brand .logo-mark .side-txt .side-search .side-nav .grp .tab(.active/.locked/.soon) .ic .lbl .side-foot .side-collapse .side-scrim .main .topbar .iconbtn .crumb .sep .spacer .top-actions .avatar .wrap`; สถานะบน `body`: `.collapsed`, `.side-open`
  หน้า `.phead .phead-txt .eyebrow .phead-actions`; `.kpi-grid .kpi-tile .ico .v .m` + `[data-st=ok|warn|bad|info|none]`
  คงเดิมทุกตัวที่ view ใช้: `.btn .btn-primary .btn-ghost .card .error-box .badge .badge-ok .badge-warn .badge-error .badge-muted .badge-btn .muted .field .filters .form-narrow .form-error .pager .table-wrap .chip .home-* .status-row .status-item .chart-box .tlm-undated .skeleton .overlay .modal .modal-body .modal-actions .cmdk* .toast .toast-error #toasts`

- [ ] **Step 1: เขียนเทสต์ที่ยังไม่ผ่าน** `tests/web/theme.test.js` (อ่านไฟล์ด้วย `node:fs`)

```js
test('index.html: fonts and theme colour', () => {
  assert.match(indexHtml, /IBM\+Plex\+Sans\+Thai:wght@400;500;600;700/);
  assert.match(indexHtml, /Plus\+Jakarta\+Sans:wght@500;600;700;800/);
  assert.match(indexHtml, /<meta name="theme-color" content="#14776f">/);
  assert.doesNotMatch(indexHtml, /Sarabun/);
});
test('app.css: Smart TB tokens, exact values', () => {
  for (const [k, v] of Object.entries({ '--brand': '#14776f', '--brand-hover': '#0f655e', '--brand-ink': '#0f6b65', '--brand-bg': '#e3f4f2',
    '--sun': '#f7c948', '--bg': '#f3f8f7', '--surface-2': '#f7fbfa', '--line': '#e2ebea', '--ink': '#1d2340', '--ink-2': '#454c6b', '--muted': '#626984',
    '--mint-ink': '#1b7340', '--amber-ink': '#9a5d00', '--coral-ink': '#bf2d4c', '--radius': '20px', '--side-w': '272px', '--side-wc': '78px' }))
    assert.match(css, new RegExp(k.replace(/-/g, '\\-') + '\\s*:\\s*' + v.replace('#', '\\#') + '\\s*[;}]'), k);
});
test('app.css defines every static class used in web/js', () => {
  // เก็บทุก class="…" ใน web/js/**/*.js, ตัดส่วน ${…} ออก, แยกด้วยช่องว่าง, เก็บเฉพาะ /^[a-z][a-z0-9-]*$/
  // บวก 'badge-ok','badge-warn','badge-error','badge-muted' (มาจาก badge-${tone}) แล้ว assert ว่า css มี '.' + name ทุกตัว
  assert.deepEqual(missing, []);
});
test('app.css: responsive and motion rules exist', () => {
  assert.match(css, /@media\s*\(max-width:\s*980px\)/); assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /@media\s*\(pointer:\s*coarse\)/); assert.match(css, /prefers-reduced-motion/); assert.match(css, /@media print/);
});
```

- [ ] **Step 2:** `node --test tests/web/theme.test.js` → FAIL (Sarabun, token ไม่พบ)
- [ ] **Step 3: `web/index.html`** เปลี่ยนลิงก์ฟอนต์เป็น `family=IBM+Plex+Sans+Thai:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap` และ `theme-color` เป็น `#14776f`
- [ ] **Step 4: เขียน `web/css/app.css` ใหม่** ตามสเปกหัวข้อ "Token", "โครงหน้า", "ชิ้นส่วน" ค่าที่สเปกไม่ได้ปัก ให้ใช้ค่าของต้นแบบ:
  - `body{background:var(--brand);font:14.5px/1.6 'IBM Plex Sans Thai',system-ui,sans-serif;color:var(--ink)}`; `--num:'Plus Jakarta Sans','IBM Plex Sans Thai',system-ui,sans-serif` ใช้กับ `.kpi-tile .v`, `td.num`, `.home-metric strong`
  - `.side{position:fixed;inset:0 auto 0 0;width:var(--side-w);padding:18px 0 14px 14px;color:#fff;display:flex;flex-direction:column}`; `.side-nav{flex:1;overflow-y:auto}`
  - `.side .tab` (ใช้ได้ทั้ง `<a>` และ `<span>`): `display:flex;gap:12px;align-items:center;padding:10px 12px;border-radius:13px;width:calc(100% - 14px);color:#fff;font-weight:600;text-decoration:none`; `.ic{width:21px;height:21px;color:var(--sun);flex-shrink:0}`; `.lbl{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`; hover `background:rgba(255,255,255,.12)`; `.soon{opacity:.6;cursor:default}`
  - เมนูที่เลือก (มุมเว้าเชื่อมแผง):
    ```css
    .side .tab.active{background:var(--bg);color:var(--brand-ink);width:100%;border-radius:999px 0 0 999px;position:relative}
    .side .tab.active .ic{color:var(--brand)}
    .side .tab.active::before,.side .tab.active::after{content:"";position:absolute;right:0;top:-22px;width:22px;height:22px;background:radial-gradient(circle at 0 0,transparent 21.5px,var(--bg) 22px)}
    .side .tab.active::after{top:100%;background:radial-gradient(circle at 0 100%,transparent 21.5px,var(--bg) 22px)}
    ```
  - `.main{background:var(--bg);margin:14px 14px 14px var(--side-w);border-radius:32px;min-height:calc(100vh - 28px);min-width:0}`; `.topbar{position:sticky;top:0;z-index:30;background:rgba(243,248,247,.88);backdrop-filter:saturate(1.6) blur(14px);border-bottom:1px solid var(--line);border-radius:32px 32px 0 0}`; `.wrap{max-width:1480px;margin:0 auto;padding:0 28px 60px}` (ใน `.topbar` padding บน/ล่าง 14px, `display:flex;gap:12px;align-items:center`)
  - `body.collapsed`: `.side{width:var(--side-wc)}`, `.main{margin-left:var(--side-wc)}`, ซ่อน `.side-txt,.lbl,.grp,.side-search,.tab .badge` (เฉพาะ `min-width:981px`)
  - ≤ 980px: `body{background:var(--bg)}`; `.side{background:var(--brand);transform:translateX(-102%);padding-right:14px;z-index:45}`; `body.side-open .side{transform:none}`; `.side-scrim` มืด 30% แสดงเมื่อ `side-open`; `.main{margin:0;border-radius:0}`; `.iconbtn{display:grid}`; ซ่อน `.side-collapse`; ปิดมุมเว้าของ `.tab.active` และให้ `border-radius:13px`
  - `.btn` แคปซูล (`border-radius:999px;padding:10px 16px;font-weight:600`), `.btn-primary{background:var(--brand);color:#fff;box-shadow:0 6px 16px rgba(20,119,111,.25)}` hover `--brand-hover`, `.btn` ปกติ = soft (พื้นขาว ขอบ `--line` hover `--brand-bg`/`--brand-ink`), `.btn-ghost` โปร่ง; `a.btn[aria-disabled=true],.btn:disabled{opacity:.55;cursor:not-allowed}`
  - `.badge` แคปซูล มี `::before` จุด 6px สี `currentColor`; ok = mint-bg/mint-ink, warn = amber, error = coral, muted = `#eef0f4`/`#4b5263`; `.badge-btn{cursor:pointer;border:0}`
  - `.table-wrap{overflow:auto;border:1px solid var(--line);border-radius:16px;background:#fff}`; `th{position:sticky;top:0;background:#f3f8f7;color:var(--ink-2);font-size:13px}`; `tbody tr:hover td{background:#eef7f6}`; `th,td{padding:12px 14px;white-space:nowrap}`
  - `.kpi-tile` เป็น grid `52px 1fr` เมื่อมี `.ico` (วงกลมทึบ 52px ตัวอักษรขาว สี `--st-c`); `[data-st]` ตั้ง `--st-c/--st-ink/--st-bg` ตามต้นแบบ (ok=mint, warn=amber, bad=coral, info=`--brand`/`--ink`, none=`#a3abbd`/`--muted`); `.v{font:800 32px/1.1 var(--num);color:var(--st-ink)}`
  - `.phead{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;flex-wrap:wrap;margin:26px 0 20px}`; `.eyebrow` แคปซูล `--brand-bg`/`--brand-ink` 12.5px หนา 700; `.phead h1{font-size:30px;letter-spacing:-.5px;margin:0}`; ≤ 760px `h1` 23px
  - `.filters .field` ป้ายอยู่บนช่อง (โครง markup เดิม) ช่องมุม 12px ขอบ `--line` โฟกัส `box-shadow:0 0 0 4px var(--brand-bg)`
  - `.overlay` ฉากหลัง `rgba(29,35,64,.35)` + blur 4px; `.modal,.cmdk` มุม 24px; `.toast{background:var(--ink);border-radius:14px}`; `.toast-error{background:var(--coral-ink)}`
  - `:focus-visible{outline:3px solid var(--brand-ink);outline-offset:3px}`; `.side :focus-visible{outline-color:#fff}`
  - print: ซ่อน `.side,.topbar,#toasts,.side-scrim`; `body{background:#fff}`; `.main{margin:0;border-radius:0}`
- [ ] **Step 5:** `npm test` → ผ่านทั้งหมด
- [ ] **Step 6: Commit** `git add web/index.html web/css/app.css tests/web/theme.test.js` — `feat(web): Smart TB theme tokens and components`
  (หลัง task นี้โครงหน้ายังเป็น markup เก่า หน้าจะดูไม่ลงตัวจนกว่า Task 2 เสร็จ — ยอมรับได้ ไม่ merge ระหว่างทาง)

### Task 2: โครงหน้า — เมนูซ้าย แถบบน ย่อเมนู ลิ้นชักมือถือ

**Files:**
- Modify: `web/js/nav.js`, `web/js/shell.js`, `web/js/app.js` (เฉพาะถ้าจำเป็นต่อการหุ้ม `.wrap`), `tests/web/nav.test.js`

**Interfaces:**
- Consumes: class จาก Task 1
- Produces:
  - `navFor(caps, legacyUrls?, modules?)` — item ทุกตัวมี `icon: string` เพิ่ม (โมดูล = `m.icon`; หน้าแรก `'home'`; จัดการผู้ใช้ `'users'`; ประวัติการใช้งาน `'history'`)
  - `pageTitleFor(hash: string, groups: {group, items}[]): { group: string, title: string }` ใน `nav.js` — เทียบ `hash.split('?')[0]` กับ `href` ของ item (hash `''`/`'#'`/`'#/'` = `'#/'`); ไม่พบ → ดูตาราง `EXTRA_TITLES = { '#/login': 'เข้าสู่ระบบ', '#/account': 'บัญชีของฉัน' }` (group `''`); ไม่พบอีก → `{ group: '', title: '' }`
  - `readCollapsed(storage): boolean`, `writeCollapsed(storage, on: boolean): void` ใน `nav.js` — คีย์ `irc.sideCollapsed` ค่า `'1'`/ลบคีย์; `storage` เป็น `null`/throw → `false` / ไม่ทำอะไร
  - `getContentEl()` ยังคืน `#content` (ตอนนี้คือ `<div class="wrap">` ใน `<main class="main">`)

- [ ] **Step 1: เทสต์ที่ยังไม่ผ่าน** เพิ่มใน `tests/web/nav.test.js`

```js
test('navFor items carry icons', () => {
  const flat = navFor(['view.summary', 'admin']).flatMap((g) => g.items);
  assert.equal(flat.find((i) => i.href === '#/').icon, 'home');
  assert.equal(flat.find((i) => i.href === '#/tlm').icon, 'stethoscope');
  assert.equal(flat.find((i) => i.href === '#/admin/users').icon, 'users');
  assert.equal(flat.find((i) => i.href === '#/admin/audit').icon, 'history');
  assert.ok(flat.every((i) => typeof i.icon === 'string' && i.icon));
});
test('pageTitleFor', () => {
  const g = navFor(['view.summary', 'view.individual', 'admin']);
  assert.deepEqual(pageTitleFor('#/tlm/patients?month=2026-11', g), { group: 'เรียกเก็บ/ลูกหนี้', title: 'TLM Claim · รายชื่อผู้ป่วย' });
  for (const h of ['', '#', '#/']) assert.deepEqual(pageTitleFor(h, g), { group: 'หน้าหลัก', title: 'หน้าแรก' });
  assert.deepEqual(pageTitleFor('#/login?returnTo=%23%2Ftlm', g), { group: '', title: 'เข้าสู่ระบบ' });
  assert.deepEqual(pageTitleFor('#/account', g), { group: '', title: 'บัญชีของฉัน' });
  assert.deepEqual(pageTitleFor('#/nope', g), { group: '', title: '' });
  assert.deepEqual(pageTitleFor(undefined, g), { group: 'หน้าหลัก', title: 'หน้าแรก' });
});
test('collapsed state survives broken storage', () => {
  const mem = { v: {}, getItem(k) { return this.v[k] ?? null; }, setItem(k, x) { this.v[k] = x; }, removeItem(k) { delete this.v[k]; } };
  assert.equal(readCollapsed(mem), false);
  writeCollapsed(mem, true); assert.equal(mem.v['irc.sideCollapsed'], '1'); assert.equal(readCollapsed(mem), true);
  writeCollapsed(mem, false); assert.equal(readCollapsed(mem), false); assert.equal('irc.sideCollapsed' in mem.v, false);
  const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  assert.equal(readCollapsed(bad), false); assert.doesNotThrow(() => writeCollapsed(bad, true));
  assert.equal(readCollapsed(null), false); assert.doesNotThrow(() => writeCollapsed(null, true));
});
```

- [ ] **Step 2:** `node --test tests/web/nav.test.js` → FAIL (`pageTitleFor` ไม่มี) ; เทสต์เดิมที่ `deepEqual` item ของ `navFor` ให้เพิ่ม `icon` ในค่าที่คาด (ไม่ลบ assertion)
- [ ] **Step 3: `nav.js`** เพิ่ม `icon` ใน item, `pageTitleFor`, `readCollapsed`, `writeCollapsed` ตาม Interfaces
- [ ] **Step 4:** `node --test tests/web/nav.test.js` → PASS
- [ ] **Step 5: `shell.js` — markup ใหม่** (ตรรกะ PDPA/ปีงบ/ออก/Ctrl+K/auth-required เดิมทั้งหมด ไม่แก้)
  - `renderShell(root)` สร้าง:
    `<a class="skip-link" href="#content">ข้ามไปยังเนื้อหาหลัก</a><aside id="side" class="side"><div class="side-brand">…</div><nav id="menu" class="side-nav" aria-label="เมนูหลัก"></nav><div class="side-foot"><button id="side-collapse" class="side-collapse" title="ย่อ/ขยายเมนู (Ctrl+B)">…<span class="side-txt">ย่อเมนู</span></button></div></aside><div id="side-scrim" class="side-scrim"></div><main class="main"><header id="topbar" class="topbar"></header><div id="content" class="wrap" tabindex="-1"></div></main>`
    (เพิ่ม `.skip-link` ใน CSS: ซ่อนเหนือจอ แสดงเมื่อโฟกัส) ; `root` ไม่ใช้ grid เดิมแล้ว (`.app{display:block}`)
  - `side-brand`: `<a href="#/">` มี `<div class="logo-mark">IRC</div>` + `.side-txt` = `<b>Intelligence Revenue Center</b><small>รพ.เสลภูมิ</small>`
  - `menuHtml()`: ช่อง `#menu-search` หุ้มด้วย `.side-search`; กลุ่ม = `<div class="grp">ชื่อกลุ่ม</div>` ตามด้วย item; item = `<a class="tab [active] [locked]" title="${label}" …attrs เดิม…><i class="ic" data-lucide="${icon}"></i><span class="lbl">${label}</span>[กุญแจ/external-link]</a>`; ยังไม่เปิด = `<span class="tab soon" title="${label}">` + ป้าย `.badge.badge-muted` "ยังไม่เปิด"; ไม่พบ = `<div class="nav-empty">ไม่พบเมนู</div>`; selector ใน `bindMenu` เปลี่ยนเป็น `a.tab`
  - `topbarHtml()`: `<button id="menu-toggle" class="iconbtn" aria-label="เปิดเมนูหลัก" aria-expanded="false" aria-controls="side">` → `<div class="crumb"><span class="muted">IRC</span><span class="sep">/</span><b id="crumb-title">${title}</b></div>` (ไม่มี title → ไม่แสดง `.sep` และ `<b>`) → `<div class="spacer"></div>` → `.top-actions` ลำดับเดิม; ผู้ใช้ = `<span class="avatar" aria-hidden="true">${อักษรตัวแรกของ displayName}</span>` + ลิงก์เดิม + ปุ่มออก; ลบ `.brand` ออกจากแถบบน
  - `hashchange` → `renderMenu()` (เดิม) + อัปเดตข้อความใน `.crumb` + ปิดลิ้นชัก (`side-open`) + `document.title = title ? title + ' · IRC' : 'Intelligence Revenue Center · รพ.เสลภูมิ'`
  - ย่อเมนู: เริ่มต้น `document.body.classList.toggle('collapsed', readCollapsed(safeStorage()))`; ปุ่ม `#side-collapse` และ `Ctrl/⌘+B` สลับ class แล้ว `writeCollapsed`; `safeStorage()` = `try { return globalThis.localStorage } catch { return null }`
  - ลิ้นชัก: `#menu-toggle` สลับ `body.side-open` + `aria-expanded`; กด `#side-scrim`, กด `Esc`, หรือเลือกเมนู → ปิด (แทน `rootEl.classList…'menu-open'` เดิมทุกจุด)
- [ ] **Step 6:** `npm test` → ผ่านทั้งหมด
- [ ] **Step 7: ตรวจด้วยตา** `npm run dev` เปิดเทียบกับต้นแบบ แล้วยืนยันทีละข้อ (บันทึกผลในรายงาน):
  - 1440px: พื้นเขียว แผงมุมโค้ง เมนูที่เลือกเชื่อมกับแผง ไอคอนเหลือง; ย่อ/ขยายด้วยปุ่มและ Ctrl+B แล้วรีโหลดยังจำ
  - 1100px ขณะล็อกอินบทบาทชื่อยาวและ PDPA กำลังนับถอยหลัง: ไม่มีแถบเลื่อนแนวนอน ไม่ซ้อนกัน (ถ้าล้น: ชื่อ · บทบาท `max-width` + ellipsis, `kbd` ซ่อนที่ ≤ 1280px)
  - 980px และ 390px: ลิ้นชักเปิด/ปิดด้วยปุ่ม ฉากหลัง Esc และการเลือกเมนู
  - พิมพ์ "zzz" ในค้นหาเมนู: "ไม่พบเมนู" อ่านได้บนพื้นเขียว
  - บล็อก `cdn.jsdelivr.net/npm/lucide*` ใน DevTools แล้วรีโหลด: เมนูอ่านและกดได้
  - `#/login`, `#/account`, `#/nope`: ตำแหน่งหน้าไม่แสดง `undefined`
- [ ] **Step 8: Commit** `git add web/js/nav.js web/js/shell.js web/css/app.css tests/web/nav.test.js` (+ `web/js/app.js` ถ้าแก้) — `feat(web): Smart TB shell — green sidebar, crumb topbar, collapse, mobile drawer`

### Task 3: หัวหน้าและการ์ดตัวเลขในทุก view + สีกราฟ

**Files:**
- Create: `web/js/ui/page.js`, `tests/web/page.test.js`
- Modify: `web/js/views/home.js`, `tlm-dashboard.js`, `tlm-patients.js`, `login.js`, `account.js`, `admin-users.js`, `admin-audit.js`, `web/js/app.js` (หน้าไม่พบ), `web/js/ui/charts.js`, `tests/web/tlm-views.test.js`

**Interfaces:**
- Consumes: class จาก Task 1
- Produces:
  - `pageHead({ eyebrow?: string, title: string, desc?: string, actions?: SafeHtml }): SafeHtml` ใน `ui/page.js` →
    `<div class="phead"><div class="phead-txt">[<div class="eyebrow">…</div>]<h1>…</h1>[<p>…</p>]</div>[<div class="phead-actions">…</div>]</div>` (ส่วนในวงเล็บเหลี่ยมไม่มีเมื่อไม่ส่งค่า; ข้อความ escape)
  - `tlmKpiTiles(s)` — แต่ละ tile มี `icon: string` (ชื่อ lucide) และ `st: 'ok'|'warn'|'bad'|'info'` เพิ่ม; `label/value/sub` เดิมไม่เปลี่ยน
  - `CHART_COLORS: string[]` ใน `ui/charts.js` = `['#14776f', '#34b26a', '#ffb340', '#ff6f8b', '#5bb8d6']`

- [ ] **Step 1: เทสต์ที่ยังไม่ผ่าน** `tests/web/page.test.js`

```js
test('pageHead full', () => {
  const s = pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'TLM Claim', desc: 'ติดตามการเบิก', actions: html`<a class="btn" href="#/x">ไป</a>` }).toString();
  assert.match(s, /<div class="eyebrow">เรียกเก็บ\/ลูกหนี้<\/div>/); assert.match(s, /<h1>TLM Claim<\/h1>/);
  assert.match(s, /<p>ติดตามการเบิก<\/p>/); assert.match(s, /<div class="phead-actions"><a class="btn" href="#\/x">ไป<\/a><\/div>/);
});
test('pageHead minimal and escaping', () => {
  const s = pageHead({ title: '<b>x</b>' }).toString();
  assert.match(s, /<h1>&lt;b&gt;x&lt;\/b&gt;<\/h1>/);
  assert.doesNotMatch(s, /eyebrow|phead-actions|<p>/);
});
```
  และใน `tests/web/tlm-views.test.js`:
```js
test('kpi tiles carry icon and status', () => {
  const tiles = tlmKpiTiles(STATS); // fixture เดิมของไฟล์
  assert.ok(tiles.every((t) => typeof t.icon === 'string' && t.icon && ['ok', 'warn', 'bad', 'info'].includes(t.st)));
});
test('chart palette is the Smart TB set', async () => {
  const { CHART_COLORS } = await import('../../web/js/ui/charts.js');
  assert.deepEqual(CHART_COLORS, ['#14776f', '#34b26a', '#ffb340', '#ff6f8b', '#5bb8d6']);
});
```

- [ ] **Step 2:** `node --test tests/web/page.test.js tests/web/tlm-views.test.js` → FAIL
- [ ] **Step 3: `ui/page.js`** เขียน `pageHead` ด้วย `html` จาก `../html.js`
- [ ] **Step 4: views** แทน `<h1>` ของแต่ละหน้าด้วย `pageHead` (ข้อความ `title` เดิมตรงตัว):

  | หน้า | eyebrow | title | desc | actions |
  |---|---|---|---|---|
  | home | `หน้าหลัก` | `Intelligence Revenue Center` | ย่อหน้าคำอธิบายเดิมใต้ `h1` (ถ้ามี) | — |
  | tlm-dashboard | `เรียกเก็บ/ลูกหนี้` | `TLM Claim` | `ติดตามการเบิกและเงินชดเชยบริการ Telemedicine` | ชิปขอบเขต + ปุ่ม "ตรวจสอบรายชื่อผู้ป่วย →" (ย้ายจาก `.home-tools`) |
  | tlm-patients | `เรียกเก็บ/ลูกหนี้` | `ตรวจสอบรายชื่อผู้ป่วย TLM` | — | ลิงก์ `← แดชบอร์ด` (ย้ายออกจากฟอร์ม) |
  | admin-users | `ผู้ดูแลระบบ` | `จัดการผู้ใช้` | — | ปุ่ม `#u-add` |
  | admin-audit | `ผู้ดูแลระบบ` | `ประวัติการใช้งาน` | — | — |

  หัวหน้าอยู่ **นอก** `.card` (การ์ดเหลือเนื้อหา); `login`, `account`, หน้าไม่พบ: คง `h1` ในการ์ดแคบตามเดิม จัดกึ่งกลางแนวนอน (`.form-narrow{margin:6vh auto 0}`)
  - `tlmKpiTiles`: กำหนด `icon`/`st` ต่อ tile ตามความหมาย — ยอดรวม/จำนวน = `info`; ชดเชยแล้ว = `ok`; รอ/ค้าง = `warn`; ไม่ชดเชย/ปฏิเสธ = `bad`; ไอคอน lucide ที่สื่อความ (เช่น `clipboard-list`, `check`, `clock`, `x`, `banknote`, `users`) ; render: `<div class="card kpi-tile" data-st="${t.st}"><span class="ico"><i data-lucide="${t.icon}"></i></span><span class="muted">${t.label}</span><strong class="v">${t.value}</strong><small class="m muted">${t.sub}</small></div>`; skeleton ของ tile ไม่มี `.ico`
  - หลัง `innerHTML` ที่มี `data-lucide` ใหม่ เรียก `globalThis.lucide?.createIcons()` (ตามแบบที่ home ทำอยู่)
- [ ] **Step 5: `ui/charts.js`** export `CHART_COLORS` และให้ `barChart` ใช้เรียงตามลำดับ series แทนสีเดิม; ฟอนต์กราฟ `'IBM Plex Sans Thai'`, สีเส้นกริด `#e2ebea`, สีตัวอักษร `#454c6b` (เมื่อไม่มี `Chart` ยังคืนค่าแบบเดิม — เทสต์ degrade เดิมต้องผ่าน)
- [ ] **Step 6:** `npm test` → ผ่านทั้งหมด
- [ ] **Step 7: ตรวจด้วยตา** ทุกหน้า (หน้าแรก, TLM แดชบอร์ด, รายชื่อผู้ป่วยทั้งก่อน/หลังล็อกอิน, เข้าสู่ระบบ, บัญชี, จัดการผู้ใช้ + กล่องแก้ไข, ประวัติการใช้งาน, Ctrl+K, กล่องขอเปิดข้อมูล PDPA, toast, หน้าไม่พบ) ที่ 1440 และ 390px เทียบกับต้นแบบ; พิมพ์ตัวอย่าง (Ctrl+P) หน้า TLM แดชบอร์ด: ไม่มีเมนู/แถบบน พื้นขาว
- [ ] **Step 8: Commit** — `feat(web): Smart TB page headers, KPI tiles and chart palette across views`

### Task 4: เอกสาร

**Files:** Modify: `README.md` (เฉพาะถ้ามีส่วนที่พูดถึงหน้าตา/ฟอนต์/สี), `docs/specs/2026-12-15-irc-phase1-design.md` (เพิ่มบรรทัดอ้างถึงสเปกหน้าตาใหม่ในส่วน UI ถ้ามีการระบุสี/ฟอนต์เดิม)

- [ ] **Step 1:** `grep -n "Sarabun\|#059669\|emerald" README.md docs/specs docs/setup` — แก้ทุกจุดที่พบให้ตรงกับธีมใหม่ หรือชี้ไปที่สเปกหน้าตา; ไม่พบ = ไม่มีอะไรต้องแก้
- [ ] **Step 2:** `npm test` ผ่าน แล้ว commit — `docs: point UI notes at the Smart TB look spec`

## หลังจบแผน

Task 9–13 ของแผน DMIS จะแก้ `web/js/nav.js`, `shell.js`, `app.js`, `views/home.js`, `ui/cmdk.js`, `ui/charts.js` และ `app.css` เช่นกัน — คาดว่าจะชนกันตอนรวม branch; ไม่ merge เองโดยไม่ถามเจ้าของ

branch `irc-smarttb-look` พร้อม merge เข้า `main`; จากนั้น rebase/merge `irc-plan2-dmis` ก่อนเริ่ม Task 9 ของแผน DMIS เพื่อให้หน้า DMIS ใช้ `pageHead`, `.kpi-tile[data-st]` และ class ชุดนี้ (Task 9–13 ของแผน DMIS ที่เพิ่มกฎใน `app.css` ต้องใช้ token ของธีมใหม่)
