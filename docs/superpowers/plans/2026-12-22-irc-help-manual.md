# เมนูคู่มือการใช้งาน Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มกลุ่มเมนู "คู่มือการใช้งาน" ในแถบซ้าย มีสารบัญ และคู่มือวิธีใช้ 12 หัวข้อที่ครบทุกหน้าในเมนู

**Architecture:** `web/js/help/menu.js` เก็บรายการหัวข้อ (ไม่มีเนื้อหา) ให้ `nav.js` ใช้สร้างเมนูและดัชนีค้นหา
เนื้อหาของแต่ละหัวข้อเป็นข้อมูลล้วนใน `web/js/help/topics/<key>.js` ซึ่งโหลดเมื่อเปิดหัวข้อนั้นเท่านั้น
view เดียว (`web/js/views/help.js`) แสดงสารบัญที่ `#/help` และหัวข้อที่ `#/help/:topic`
ส่วน "บทบาทใดเปิดได้" คำนวณจาก cap ของหน้านั้นในเมนู (`capOf` ใน `nav.js`) กับตารางบทบาท→cap ที่ทำสำเนามาจาก backend

**Tech Stack:** ES modules ที่ไม่มี build step, `node --test` (Node 22 ขึ้นไป), helper `html```/`esc` ใน `web/js/html.js`

**Spec:** `docs/superpowers/specs/2026-12-22-irc-help-manual-design.md`

## Global Constraints

- ทำงานใน worktree `C:/Projects/irc-help-manual` (branch `irc-help-manual`) เท่านั้น ห้าม push และห้ามแตะ `main`
- commit ทีละ path: `git add -- <paths> && git commit -m "<msg>" -- <paths>` และลงท้ายข้อความ commit ด้วย `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- ห้ามเปิด, list, glob หรือ grep โฟลเดอร์ `data-private/` และโฟลเดอร์ระบบเดิม (`IP-Dashboard-main`, `Medical-Receivable-Management-System-main`,
  `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `Super-ERP-main (2)`, `pp-claim-intelligence-main`) เนื้อหาคู่มืออ่านได้จาก `web/`, `gas/src/`, `docs/` เท่านั้น
- ห้ามเพิ่ม dependency และห้ามเพิ่ม build step
- ข้อความทุกส่วนเป็นภาษาไทย ชื่อปุ่ม ชื่อเมนู และชื่อแท็บต้องสะกดตรงกับที่หน้าจอแสดงจริงในโค้ด
- คู่มือห้ามมีชื่อ เลขบัตร HN หรือ AN จริง ห้ามมีตัวเลข 13 หลัก และตัวเลขที่ยาว 6 หลักขึ้นไปต้องขึ้นต้นด้วย `99`
- ห้ามเขียนถึงปุ่มหรือความสามารถที่ไม่มีในโค้ดจริง
- เนื้อหาคู่มือเป็นข้อความล้วน view ต้อง escape ทุกข้อความ และห้ามใช้ `raw()` กับเนื้อหาคู่มือ
- ไอคอนทุกตัวที่ใช้ต้องมีอยู่ใน `web/js/icons.js` (เทสต์ `tests/web/icons.test.js` ตรวจให้)
- ถ้าเทสต์เดิมที่ล็อกรายการเมนูหรือผลค้นหาไว้ล้ม เพราะมีกลุ่มคู่มือเพิ่มเข้ามา ให้แก้ค่าที่คาดไว้ให้มีรายการคู่มือด้วย ห้ามลบ assertion ทิ้ง

## Review Focus

- เปิด `#/help/admin` ตอนยังไม่เข้าสู่ระบบ ควรถูกพาไปหน้าเข้าสู่ระบบพร้อม `returnTo` ส่วนผู้ที่เข้าสู่ระบบแล้วแต่ไม่ใช่ผู้ดูแลระบบ ควรเห็นข้อความล็อก ไม่ใช่หน้าว่าง (Task 2)
- topic ใน URL ที่ไม่มีอยู่ หรือเป็นชื่อแปลก เช่น `xyz`, `constructor`, `__proto__`, `../x` ควรแสดง "ไม่พบหัวข้อนี้" ห้าม import ไฟล์ตาม path ที่ผู้ใช้พิมพ์ และห้ามพัง (Task 2)
- กดเปลี่ยนหัวข้อเร็ว ๆ แล้วหัวข้อที่โหลดช้ากว่าเขียนทับหัวข้อที่เปิดล่าสุด ต้องเห็นหัวข้อล่าสุดเสมอ (Task 2)
- ข้อความในคู่มือที่มี `<`, `&` หรือ `"` ต้องแสดงเป็นตัวอักษร ไม่กลายเป็น HTML (Task 2)
- ค้นหาคำว่า "ลูกหนี้" แล้ว `#/ar` ยังต้องเป็นผลแรก และผลทุกรายการต้องเป็นหน้า AR หรือคู่มือ AR เท่านั้น ส่วนการค้นหาคำว่า "คู่มือ" ต้องเจอทุกหัวข้อ (Task 1)

---

### Task 1: รายการหัวข้อคู่มือ เมนู ดัชนีค้นหา และ `capOf`

**Files:**
- Create: `web/js/help/menu.js`
- Modify: `web/js/nav.js`
- Modify: `tests/web/nav.test.js` (ค่าที่คาดไว้เดิม: กลุ่มสุดท้าย, รายชื่อกลุ่ม, จำนวน sub-head 9 → 10, เทสต์คำสงวน "ลูกหนี้" และชื่อเมนูย่อย AR)
- Test: `tests/web/help-nav.test.js`

**Interfaces:**
- Produces:
  - `HELP_PARENT = { label: 'คู่มือการใช้งาน', icon: 'book-open' }`
  - `HELP_GROUP = 'คู่มือการใช้งาน'`
  - `HELP_HUB = { title: 'สารบัญคู่มือ', href: '#/help', icon: 'book-open' }`
  - `HELP_TOPICS: Array<{ key: string, title: string, desc: string, icon: string, cap: string, href: string }>` เรียงตามตารางด้านล่าง โดย `href = '#/help/' + key`
  - `helpTopic(key: string) -> topic | null` ใช้ `Object.hasOwn` หรือ `find` จึงไม่หลุดไปที่ `constructor` หรือ `__proto__`
  - `ROLE_START: { VIEWER, EXECUTIVE, AUDITOR, CLAIM_STAFF, ADMIN }` แต่ละค่าเป็น `string[]` ของ topic key
  - ใน `nav.js`: `export function capOf(href: string, modules = MODULES) -> string | null`

| key | title (ชื่อสั้นในเมนู) | icon | cap |
|---|---|---|---|
| start | เริ่มต้นใช้งาน | home | view.summary |
| exec | ภาพรวมผู้บริหาร | layout-dashboard | view.summary |
| bill | Claim Center | receipt | view.summary |
| dmis | Seamless For DMIS | file-check | view.summary |
| fin | การเงินการคลัง | wallet | view.summary |
| ar-ipd | ลูกหนี้ IPD | bed | view.summary |
| ar-opd | ลูกหนี้ OPD | stethoscope | view.summary |
| ar-settings | การตั้งค่าลูกหนี้ | settings | view.summary |
| chart | ติดตามชาร์ต IP | clipboard-list | view.summary |
| inst | อุปกรณ์/อวัยวะเทียม | wrench | view.summary |
| strat | KPI ยุทธศาสตร์ | target | view.summary |
| admin | ผู้ดูแลระบบ | users | admin |

`desc` เป็นภาษาไทยบรรทัดเดียว ยาวไม่เกิน 60 ตัวอักษร บอกว่าหัวข้อนั้นครอบคลุมอะไร
`ROLE_START`: VIEWER `['start','exec','bill','fin','strat']`, EXECUTIVE `['start','exec','bill','fin','strat']`,
AUDITOR `['start','dmis','chart','inst']`, CLAIM_STAFF `['start','dmis','ar-ipd','ar-opd','bill','inst']`, ADMIN `['start','admin','ar-settings','dmis']`

- [ ] **Step 1: เขียนเทสต์ที่ล้มใน `tests/web/help-nav.test.js`**

```js
const PUBLIC = ['view.summary'];
const ADMIN = ['view.summary','account','view.reports','view.individual','unmask','view.hn','dmis.cases.edit','dmis.import','inst.price.edit','dmis.dnap.individual','ar.import','ar.edit','admin'];
const items = (g) => g.flatMap((x) => x.items);

test('help group is last and holds the hub then 12 topics under one parent', () => {
  for (const caps of [PUBLIC, ADMIN]) {
    const g = navFor(caps);
    assert.equal(g.at(-1).group, 'คู่มือการใช้งาน');
    assert.deepEqual(g.at(-1).items.map((i) => i.href), ['#/help', ...HELP_TOPICS.map((t) => '#/help/' + t.key)]);
    assert.ok(g.at(-1).items.every((i) => i.parent === 'คู่มือการใช้งาน' && i.parentIcon === 'book-open'));
  }
  assert.equal(NAV_GROUPS.at(-1), 'คู่มือการใช้งาน');
  assert.deepEqual(HELP_TOPICS.map((t) => t.key), ['start','exec','bill','dmis','fin','ar-ipd','ar-opd','ar-settings','chart','inst','strat','admin']);
});
test('help items: full label for crumb and search, short title in the menu', () => {
  const dmis = items(navFor(PUBLIC)).find((i) => i.href === '#/help/dmis');
  assert.equal(dmis.label, 'คู่มือ Seamless For DMIS');
  assert.equal(dmis.short, 'Seamless For DMIS');
  assert.deepEqual(pageTitleFor('#/help/dmis', navFor(PUBLIC)), { group: 'คู่มือการใช้งาน', title: 'คู่มือ Seamless For DMIS' });
  assert.deepEqual(pageTitleFor('#/help', navFor(PUBLIC)), { group: 'คู่มือการใช้งาน', title: 'สารบัญคู่มือ' });
});
test('admin topic is locked for everyone but admins; other topics open to the public', () => {
  const pub = items(navFor(PUBLIC)).filter((i) => i.href.startsWith('#/help'));
  assert.deepEqual(pub.filter((i) => i.locked).map((i) => i.href), ['#/help/admin']);
  assert.ok(items(navFor(ADMIN)).filter((i) => i.href.startsWith('#/help')).every((i) => !i.locked));
});
test('search finds every topic by the word คู่มือ; ลูกหนี้ still lists #/ar first and only AR pages or AR manuals', () => {
  const hits = searchItems(searchIndex(PUBLIC), 'คู่มือ').map((i) => i.href);
  for (const t of HELP_TOPICS) assert.ok(hits.includes(t.href), t.key);
  assert.ok(hits.includes('#/help'));
  const ar = searchItems(searchIndex(PUBLIC), 'ลูกหนี้');
  assert.equal(ar[0].href, '#/ar');
  assert.ok(ar.every((i) => i.href.startsWith('#/ar') || i.href.startsWith('#/help/ar-')));
  assert.equal(searchIndex(PUBLIC).find((i) => i.href === '#/help/admin').locked, true);
});
test('capOf maps menu pages to their capability', () => {
  assert.equal(capOf('#/bill'), 'view.summary');
  assert.equal(capOf('#/bill/report'), 'view.reports');
  assert.equal(capOf('#/tlm/patients'), 'view.individual');
  assert.equal(capOf('#/dmis/OVERVIEW/summary'), 'view.reports');
  assert.equal(capOf('#/dmis/import'), 'dmis.import');
  assert.equal(capOf('#/ar/OPD_UC/settings'), 'admin');
  assert.equal(capOf('#/admin/users'), 'admin');
  assert.equal(capOf('#/account'), 'account');
  assert.equal(capOf('#/'), 'view.summary');
  assert.equal(capOf('#/login'), 'view.summary');
  assert.equal(capOf('#/help/admin'), 'admin');
  assert.equal(capOf('#/ar/IPD/cases?q=1'), 'view.individual');
  assert.equal(capOf('#/nope'), null);
  assert.equal(capOf(undefined), null);
});
test('helpTopic rejects unknown and prototype keys', () => {
  assert.equal(helpTopic('dmis').title, 'Seamless For DMIS');
  for (const k of ['xyz', 'constructor', '__proto__', 'toString', '../x', '', undefined]) assert.equal(helpTopic(k), null, String(k));
});
test('ROLE_START names real topics for every role', () => {
  assert.deepEqual(Object.keys(ROLE_START), ['VIEWER','EXECUTIVE','AUDITOR','CLAIM_STAFF','ADMIN']);
  for (const keys of Object.values(ROLE_START)) for (const k of keys) assert.ok(helpTopic(k), k);
});
```

- [ ] **Step 2: รันแล้วต้องล้ม**

Run: `node --test tests/web/help-nav.test.js`
Expected: FAIL เพราะไม่พบ `web/js/help/menu.js` หรือไม่มี export `capOf`

- [ ] **Step 3: สร้าง `web/js/help/menu.js` แล้วแก้ `nav.js`**

`menu.js` ห้าม import `nav.js` เพื่อไม่ให้เกิด import วน
ใน `nav.js` ให้เติม `'คู่มือการใช้งาน'` ต่อท้าย `NAV_GROUPS` จากนั้นใน `navFor`
ให้ใส่สารบัญตามด้วยหัวข้อ (หลังรายการผู้ดูแลระบบ) ด้วยรูปแบบ
`{ label: 'คู่มือ ' + title, short: title, href, locked: !has(caps, cap), icon, parent: HELP_PARENT.label, parentIcon: HELP_PARENT.icon }`
ส่วนสารบัญใช้ `label` และ `short` เป็น `'สารบัญคู่มือ'` และ `locked: false`
ใน `searchIndex` ให้ต่อท้ายรายการเดียวกันด้วย `keywords: ['คู่มือ', 'วิธีใช้', title]`
ส่วน `capOf` ให้ตัด query ออกก่อน แล้วไล่ตาม `ROUTE_KINDS` และ `extra[].cap` ของแต่ละโมดูล
หน้า admin ให้คืน `'admin'`, `#/account` คืน `'account'`, `#/` กับ `#/login` คืน `'view.summary'`,
`#/help` คืน `'view.summary'` และหัวข้อคืน `cap` ของหัวข้อนั้น

- [ ] **Step 4: รันเทสต์ทั้งชุดแล้วแก้ค่าที่คาดไว้ในเทสต์เดิม**

Run: `npm test`
Expected: `help-nav.test.js` ผ่าน ส่วนเทสต์ใน `tests/web/nav.test.js` ที่ล้มให้แก้ตาม Global Constraints ข้อสุดท้าย
ได้แก่ `g.at(-1).group` ของ admin ที่ตอนนี้ต้องเป็นกลุ่มคู่มือ (ส่วนผู้ดูแลระบบให้ตรวจที่ `g.at(-2)`), รายชื่อกลุ่มที่ต้องต่อท้ายด้วยกลุ่มคู่มือ,
จำนวน sub-head ที่เพิ่มจาก 9 เป็น 10 และเงื่อนไข `every(startsWith('#/ar'))` ที่ต้องรับ `#/help/ar-` ด้วย
รันซ้ำจนผ่านครบ 0 fail

- [ ] **Step 5: Commit**

```bash
git add -- web/js/help/menu.js web/js/nav.js tests/web/help-nav.test.js tests/web/nav.test.js
git commit -m "feat(help): user manual menu group, search entries and capOf" -- web/js/help/menu.js web/js/nav.js tests/web/help-nav.test.js tests/web/nav.test.js
```

---

### Task 2: หน้าคู่มือ (view), ตัวโหลดเนื้อหา, ตารางบทบาท และเส้นทาง

**Files:**
- Create: `web/js/help/access.js`, `web/js/help/content.js`, `web/js/views/help.js`
- Modify: `web/js/app.js` (เพิ่ม 2 route ก่อน route `''`), `web/css/app.css` (เพิ่ม CSS ของหน้าคู่มือเท่าที่จำเป็น)
- Test: `tests/web/help-view.test.js`, `tests/web/help-content.test.js`

**Interfaces:**
- Consumes: `HELP_TOPICS`, `HELP_HUB`, `helpTopic`, `ROLE_START` จาก Task 1, `capOf` จาก `nav.js`, `roleLabel`/`ROLES` จาก `web/js/auth-ui.js`
- Produces:
  - `access.js`: `ROLE_CAPS` ซึ่งเป็นสำเนาของ `ROLE_CAPS` ใน `gas/src/Roles.js` รวม `PUBLIC`
  - `access.js`: `rolesWith(cap) -> string[]` คืน role key ที่มี cap นั้น ไม่รวม PUBLIC และเรียงตาม `ROLES`
  - `access.js`: `whoCanOpen(cap) -> string` ถ้า PUBLIC มี cap นั้นคืน `'ทุกคน ไม่ต้องเข้าสู่ระบบ'` ถ้าไม่มี คืนชื่อบทบาทภาษาไทยคั่นด้วย `', '` และถ้า cap ไม่รู้จักหรือเป็น null คืน `''`
  - `content.js`: `loadTopic(key) -> Promise<Topic | null>` ถ้า `helpTopic(key)` เป็น null ให้คืน null โดยไม่ import อะไร ถ้าไม่ใช่ ให้ `import('./topics/' + key + '.js')` แล้วคืน `.default`
  - รูปแบบ `Topic` (ทุกไฟล์ใน `web/js/help/topics/` export default ตามนี้):
    ```js
    { intro: string,                       // ย่อหน้าใต้ชื่อหัวข้อ
      pages: [{ title: string,             // ชื่อการ์ด เช่น ชื่อหน้าจอตามเมนู
                href: string | null,       // หน้าจริงที่การ์ดนี้อธิบาย, null = การ์ดเรื่องทั่วไป
                what: string,              // หน้านี้ใช้ทำอะไร
                steps: string[],           // อย่างน้อย 1 ข้อ
                notes?: string[] }] }      // ข้อควรระวัง
    ```
  - `views/help.js`: `renderHub(caps) -> SafeHtml`, `renderTopic(meta, topic, caps) -> SafeHtml`, `renderMissing() -> SafeHtml`,
    `renderLocked(meta) -> SafeHtml` และ `mount(root, { params = {} } = {}, deps = {}) -> Promise<void>`
    `deps` รับ `{ load = loadTopic, caps = () => getSession()?.caps ?? ['view.summary'], signedIn = () => !!getSession(), go = (h) => { globalThis.location.hash = h; } }` เพื่อให้เทสต์ส่งของปลอมเข้าไปได้

สิ่งที่แต่ละ render ต้องแสดง:
- `renderHub`: `pageHead({ eyebrow: 'คู่มือการใช้งาน', title: 'สารบัญคู่มือ', desc })`
  ตามด้วยการ์ด "เริ่มอ่านตามบทบาท" ซึ่งเป็นตารางที่มีหนึ่งแถวต่อบทบาทใน `ROLE_START` แสดง `roleLabel` และลิงก์ไปหัวข้อ
  ปิดท้ายด้วย grid ของการ์ดหัวข้อ (ใช้ class `home-grid`) แต่ละใบมีไอคอน ชื่อ desc และลิงก์ ถ้า `caps` ไม่มี cap ของหัวข้อ ให้ติด badge `'เฉพาะผู้ดูแลระบบ'`
- `renderTopic`: `pageHead({ eyebrow: 'คู่มือการใช้งาน', title: meta.title, desc: topic.intro })`
  จากนั้นหนึ่งการ์ดต่อ page แต่ละการ์ดมี `<h2>` เป็น title, `what`, บรรทัด "เปิดได้: …" จาก `whoCanOpen(capOf(href))` (แสดงเฉพาะเมื่อได้ข้อความที่ไม่ว่าง),
  ขั้นตอนเป็น `<ol>`, หัวข้อ "ข้อควรระวัง" กับ `<ul>` เมื่อมี notes และปุ่ม `<a class="btn" href="${href}">เปิดหน้านี้</a>` เมื่อมี href
  ท้ายหน้ามีลิงก์ "← สารบัญคู่มือ" ไป `#/help` และลิงก์ไปหัวข้อก่อนหน้าและหัวข้อถัดไปตามลำดับ `HELP_TOPICS`
- `renderMissing`: การ์ดข้อความ `'ไม่พบหัวข้อนี้'` พร้อมลิงก์ `#/help`
- `renderLocked(meta)`: การ์ด `role="alert"` ข้อความ `'หัวข้อนี้สำหรับ ' + whoCanOpen(meta.cap)`

ลำดับการทำงานของ `mount`:
1. ถ้าไม่มี `params.topic` ให้แสดง `renderHub`
2. ถ้า `helpTopic(params.topic)` เป็น null ให้แสดง `renderMissing`
3. ถ้า caps ไม่มี cap ของหัวข้อ: ถ้ายังไม่เข้าสู่ระบบ ให้ `go('#/login?returnTo=' + encodeURIComponent('#/help/' + key))` ถ้าเข้าสู่ระบบแล้ว ให้แสดง `renderLocked`
4. ถ้าผ่านทุกข้อ ให้แสดง `skeletonRows(5)` แล้ว `await load(key)` ถ้าโหลดพังให้แสดงการ์ด `'โหลดคู่มือไม่สำเร็จ'`
   ถ้ามี mount ครั้งใหม่เริ่มระหว่างรอ ให้ทิ้งผลของครั้งเก่า (ใช้ตัวนับแบบ `loadSeq` เหมือน `dmis-guide.js`)

ทุกขั้นเขียนผลลง `root.innerHTML` เท่านั้น จึงทดสอบด้วย `{ innerHTML: '' }` ได้

- [ ] **Step 1: เขียนเทสต์ที่ล้มใน `tests/web/help-view.test.js`**

```js
const META = helpTopic('dmis');
const T = { intro: 'นำ <b> & "x"', pages: [
  { title: 'นำเข้าไฟล์ REP', href: '#/dmis/import', what: 'ยอด < 0', steps: ['ขั้น 1', 'ขั้น 2'], notes: ['ระวัง'] },
  { title: 'งานประจำ', href: null, what: 'ทั่วไป', steps: ['ทำ'] }] };

test('ROLE_CAPS copy matches the backend', () => {
  const { ev } = loadGas();
  for (const r of ['PUBLIC', ...ROLES]) assert.deepEqual(ROLE_CAPS[r], plain(ev('capsOf_')(r)), r);
});
test('whoCanOpen', () => {
  assert.equal(whoCanOpen('view.summary'), 'ทุกคน ไม่ต้องเข้าสู่ระบบ');
  assert.equal(whoCanOpen('dmis.import'), 'เจ้าหน้าที่ประกัน, ผู้ดูแลระบบ');
  assert.equal(whoCanOpen('admin'), 'ผู้ดูแลระบบ');
  assert.equal(whoCanOpen(null), '');
  assert.equal(whoCanOpen('no.such'), '');
});
test('renderTopic escapes text, shows who can open and the open button only for real pages', () => {
  const s = renderTopic(META, T, ['view.summary']).toString();
  assert.ok(!s.includes('<b>') && s.includes('&lt;b&gt;') && s.includes('ยอด &lt; 0'));
  assert.match(s, /เปิดได้: เจ้าหน้าที่ประกัน, ผู้ดูแลระบบ/);
  assert.equal((s.match(/>เปิดหน้านี้</g) || []).length, 1);
  assert.match(s, /href="#\/dmis\/import"/);
  assert.match(s, /ข้อควรระวัง/);
  assert.match(s, /<ol>.*ขั้น 1.*ขั้น 2.*<\/ol>/s);
  assert.match(s, /href="#\/help"/);
  assert.match(s, /href="#\/help\/bill"/);   // previous topic
  assert.match(s, /href="#\/help\/fin"/);    // next topic
});
test('renderHub lists every topic, the role table, and marks the admin topic for non-admins', () => {
  const s = renderHub(['view.summary']).toString();
  for (const t of HELP_TOPICS) assert.ok(s.includes('href="#/help/' + t.key + '"'), t.key);
  for (const r of Object.keys(ROLE_START)) assert.ok(s.includes(roleLabel(r)), r);
  assert.equal((s.match(/เฉพาะผู้ดูแลระบบ/g) || []).length, 1);
  assert.equal((renderHub(ROLE_CAPS.ADMIN).toString().match(/เฉพาะผู้ดูแลระบบ/g) || []).length, 0);
});
test('mount: hub, missing topic, prototype keys never load', async () => {
  const load = async () => { throw new Error('must not load'); };
  for (const topic of ['xyz', 'constructor', '__proto__', '../x']) {
    const root = { innerHTML: '' };
    await mount(root, { params: { topic } }, { load, caps: () => ['view.summary'], signedIn: () => true });
    assert.match(root.innerHTML, /ไม่พบหัวข้อนี้/, topic);
  }
  const root = { innerHTML: '' };
  await mount(root, { params: {} }, { load });
  assert.match(root.innerHTML, /สารบัญคู่มือ/);
});
test('mount: admin topic sends signed-out users to login and shows a lock to other roles', async () => {
  let went = '';
  const root = { innerHTML: '' };
  await mount(root, { params: { topic: 'admin' } }, { caps: () => ['view.summary'], signedIn: () => false, go: (h) => { went = h; }, load: async () => T });
  assert.equal(went, '#/login?returnTo=' + encodeURIComponent('#/help/admin'));
  const r2 = { innerHTML: '' };
  await mount(r2, { params: { topic: 'admin' } }, { caps: () => ROLE_CAPS.VIEWER, signedIn: () => true, load: async () => T });
  assert.match(r2.innerHTML, /หัวข้อนี้สำหรับ ผู้ดูแลระบบ/);
});
test('mount: a slower earlier load never overwrites a later topic; a failed load shows an error', async () => {
  let release;
  const slow = new Promise((r) => { release = r; });
  const root = { innerHTML: '' };
  const first = mount(root, { params: { topic: 'dmis' } }, { load: () => slow.then(() => ({ intro: 'เก่า', pages: [] })), caps: () => ['view.summary'] });
  await mount(root, { params: { topic: 'bill' } }, { load: async () => ({ intro: 'ใหม่', pages: [] }), caps: () => ['view.summary'] });
  release(); await first;
  assert.match(root.innerHTML, /ใหม่/);
  assert.doesNotMatch(root.innerHTML, /เก่า/);
  const r3 = { innerHTML: '' };
  await mount(r3, { params: { topic: 'bill' } }, { load: async () => { throw new Error('x'); }, caps: () => ['view.summary'] });
  assert.match(r3.innerHTML, /โหลดคู่มือไม่สำเร็จ/);
});
test('loadTopic returns null for unknown keys', async () => {
  assert.equal(await loadTopic('constructor'), null);
  assert.equal(await loadTopic('../views/home'), null);
});
test('app.js routes #/help and #/help/:topic to the help view', () => {
  const src = readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8');
  assert.match(src, /pattern: 'help', view: \(\) => import\('\.\/views\/help\.js'\)/);
  assert.match(src, /pattern: 'help\/:topic', view: \(\) => import\('\.\/views\/help\.js'\)/);
});
```

(ตั้ง `globalThis.location` และ `globalThis.sessionStorage` แบบเดียวกับ `tests/web/nav.test.js` ก่อน import ส่วน `loadGas` และ `plain` มาจาก `tests/helpers/gas.js`)

- [ ] **Step 2: เขียนเทสต์ตรวจเนื้อหาใน `tests/web/help-content.test.js`**

เทสต์นี้ตรวจเฉพาะหัวข้อที่มีไฟล์ใน `web/js/help/topics/` แล้ว (`existsSync`) เพื่อให้ Task 3–7 เพิ่มหัวข้อทีละชุดได้

```js
const ROUTES = [...readFileSync(new URL('../../web/js/app.js', import.meta.url), 'utf8').matchAll(/pattern: '([^']*)'/g)].map((m) => ({ pattern: m[1] }));
const present = HELP_TOPICS.filter((t) => existsSync(new URL('../../web/js/help/topics/' + t.key + '.js', import.meta.url)));

test('every present topic is well formed', async () => {
  for (const t of present) {
    const topic = await loadTopic(t.key);
    assert.ok(typeof topic.intro === 'string' && topic.intro.length > 0, t.key);
    assert.ok(Array.isArray(topic.pages) && topic.pages.length > 0, t.key);
    for (const p of topic.pages) {
      assert.ok(p.title && p.what && Array.isArray(p.steps) && p.steps.length > 0, t.key + ' ' + p.title);
      assert.ok(p.href === null || typeof p.href === 'string', t.key + ' ' + p.title);
      for (const s of [...p.steps, ...(p.notes || [])]) assert.equal(typeof s, 'string');
    }
  }
});
test('every page link in the manual opens a real route', async () => {
  for (const t of present) for (const p of (await loadTopic(t.key)).pages) {
    if (p.href) assert.ok(matchRoute(ROUTES, parseHash(p.href).path), t.key + ' ' + p.href);
  }
});
test('the manual holds no real-looking identifiers', async () => {
  for (const t of present) {
    const text = JSON.stringify(await loadTopic(t.key));
    assert.doesNotMatch(text, /\d{13}/, t.key);
    for (const m of text.matchAll(/\d{6,}/g)) assert.ok(m[0].startsWith('99'), t.key + ' ' + m[0]);
  }
});
test('every page in the menu has a card in the manual', { todo: 'Task 8 turns this on once every topic is written' }, async () => {
  const caps = ROLE_CAPS.ADMIN;
  const hrefs = navFor(caps).flatMap((g) => g.items).filter((i) => !i.soon && !i.external && i.href !== '#/' && !i.href.startsWith('#/help')).map((i) => i.href);
  const covered = new Set();
  for (const t of HELP_TOPICS) for (const p of (await loadTopic(t.key)).pages) if (p.href) covered.add(p.href);
  assert.deepEqual(hrefs.filter((h) => !covered.has(h)), []);
});
```

- [ ] **Step 3: รันแล้วต้องล้ม**

Run: `node --test tests/web/help-view.test.js tests/web/help-content.test.js`
Expected: FAIL เพราะไม่พบ `web/js/help/access.js` และ `web/js/views/help.js`

- [ ] **Step 4: เขียน `access.js`, `content.js` และ `views/help.js` เพิ่ม route ใน `app.js` และเพิ่ม CSS**

route ที่ต้องเพิ่มคือ `{ pattern: 'help', view: () => import('./views/help.js') }` และ `{ pattern: 'help/:topic', view: () => import('./views/help.js') }`
ให้วางไว้ก่อน `{ pattern: '' ... }`
CSS ให้ใช้ class เดิมก่อน (`card`, `phead`, `badge`, `btn`, `home-grid`, `muted`) แล้วเพิ่มเฉพาะระยะห่างของรายการขั้นตอน
และแถวลิงก์ก่อนหน้า/ถัดไป โดยขึ้นต้น class ด้วย `help-`

- [ ] **Step 5: รันเทสต์ทั้งชุด**

Run: `npm test`
Expected: 0 fail และเทสต์ความครบยังเป็น todo

- [ ] **Step 6: Commit**

```bash
P="web/js/help/access.js web/js/help/content.js web/js/views/help.js web/js/app.js web/css/app.css tests/web/help-view.test.js tests/web/help-content.test.js"
git add -- $P && git commit -m "feat(help): manual hub and topic view with role-aware cards" -- $P
```

---

## Tasks 3–7: เนื้อหาคู่มือ

ทุก Task ในช่วงนี้ทำตามขั้นตอนเดียวกัน:
1. อ่านไฟล์ที่ระบุไว้ (อ่านได้เฉพาะ `web/`, `gas/src/`, `docs/`) จดชื่อปุ่ม แท็บ ช่องกรอก ข้อความแจ้งเตือน และสิทธิ์ของแต่ละหน้าตามที่โค้ดแสดงจริง
2. เขียน `web/js/help/topics/<key>.js` ตามรูปแบบ `Topic` ใน Task 2
   - ทุก href ในคอลัมน์ "การ์ดที่ต้องมี" ต้องมีการ์ดของตัวเอง และเรียงตามลำดับในเมนู
   - ชื่อการ์ดใช้ชื่อเมนูที่ผู้ใช้เห็น
   - `what` เขียน 1–2 ประโยค
   - `steps` เขียนเป็นสิ่งที่ผู้ใช้ทำ เช่น "กด…", "เลือก…", "ตรวจ…" ข้อละหนึ่งการกระทำ
   - `notes` ใส่เรื่องที่ทำให้งานผิด เช่น ไฟล์ผิดรูปแบบ งานที่ย้อนกลับไม่ได้ หรือสิทธิ์ไม่พอ
   - ไม่ต้องเขียน "ใครเปิดได้" ลงในเนื้อหา เพราะ view คำนวณให้แล้ว
3. รัน `node --test tests/web/help-content.test.js` ต้องผ่าน 0 fail
4. รัน `npm test` ต้องผ่าน 0 fail
5. Commit เฉพาะไฟล์หัวข้อของ Task นั้น ด้วยข้อความ `docs(help): <keys> manual`

### Task 3: เริ่มต้นใช้งาน และผู้ดูแลระบบ

| key | การ์ดที่ต้องมี (href) | การ์ดทั่วไป (href: null) | อ่านจาก |
|---|---|---|---|
| start | `#/login`, `#/`, `#/account` | แถบด้านบน (ปีงบ, ค้นหา Ctrl+K, สถานะออนไลน์), PDPA และการขอเปิดข้อมูล 15 นาที, เมนูด้านซ้าย (ค้นหาเมนู, พับ/กางเมนูย่อย, ย่อเมนู Ctrl+B, รายการที่มีกุญแจ), บทบาทและสิทธิ์ (5 บทบาท แต่ละบทบาทเห็นอะไร) | `web/js/shell.js`, `web/js/views/login.js`, `web/js/views/account.js`, `web/js/views/home.js`, `web/js/auth-ui.js`, `web/js/session.js`, `gas/src/Roles.js`, `gas/src/Auth.js` |
| admin | `#/admin/users`, `#/admin/audit`, `#/dmis/settings` | หน้าตั้งค่าของระบบอื่น (ชี้ไปหัวข้อ "การตั้งค่าลูกหนี้" และหน้า "ซิงก์ราคาตามประกาศ" ในหัวข้ออุปกรณ์ โดยใช้ชื่อหัวข้อ ไม่ใช่ลิงก์), ผู้ใช้ลืม PIN หรือบัญชีถูกล็อก | `web/js/views/admin-users.js`, `web/js/views/admin-audit.js`, `web/js/views/dmis-settings.js`, `gas/src/Admin.js`, `gas/src/Audit.js`, `gas/src/DmisSettings.js`, `docs/setup/01-ติดตั้งหลังบ้าน.md` (หัวข้อลืม PIN) |

### Task 4: ภาพรวมผู้บริหาร, Claim Center, การเงินการคลัง, KPI ยุทธศาสตร์

| key | การ์ดที่ต้องมี (href) | อ่านจาก |
|---|---|---|
| exec | `#/exec` (รวมปุ่ม AI วิเคราะห์ ถ้ามี) | `web/js/views/exec.js`, `web/js/exec/*` |
| bill | `#/bill`, `#/bill/detail`, `#/bill/report` | `web/js/views/bill-*.js`, `web/js/bill/*` |
| fin | `#/fin`, `#/fin/planfin`, `#/fkpi`, `#/fkpi/risk`, `#/fkpi/unitcost` | `web/js/views/fin-*.js`, `web/js/views/fkpi-*.js`, `web/js/fin/*`, `web/js/fkpi/*` |
| strat | `#/strat`, `#/strat/budget` | `web/js/views/strat-*.js`, `web/js/strat/*` |

### Task 5: Seamless For DMIS (รวมรักษาธาลัสซีเมีย)

| key | การ์ดที่ต้องมี (href) | การ์ดทั่วไป | อ่านจาก |
|---|---|---|---|
| dmis | `#/dmis`, `#/dmis/OVERVIEW/summary`, `#/dmis/OVERVIEW/items`, `#/dmis/cases`, `#/dmis/compare`, `#/dmis/import`, `#/dmis/guide`, `#/tlm`, `#/tlm/patients`, `#/dmis/DTDT/dashboard` | ไม่มี แต่การ์ด `#/dmis` ต้องอธิบายการเปิดแดชบอร์ดรายกองทุนจากการ์ดกองทุน และการ์ด `#/dmis/guide` ต้องบอกว่าตารางรหัสไม่ชดเชยอยู่ในหน้านั้น | `web/js/views/dmis-*.js`, `web/js/views/tlm-*.js`, `web/js/dmis/*`, `gas/src/DmisCases.js` (สถานะงาน) |

### Task 6: ลูกหนี้ IPD, ลูกหนี้ OPD, การตั้งค่าลูกหนี้

| key | การ์ดที่ต้องมี (href) | การ์ดทั่วไป | อ่านจาก |
|---|---|---|---|
| ar-ipd | `#/ar`, `#/ar/IPD/cases`, `#/ar/IPD/setup`, `#/ar/IPD/rep`, `#/ar/IPD/receipts`, `#/ar/IPD/reports` | งานประจำสัปดาห์ (เรียบเรียงจาก `docs/setup/12-AR-ทะเบียนลูกหนี้.md` หัวข้อ 5 ให้เจ้าหน้าที่อ่าน) | `web/js/views/ar-dashboard.js`, `ar-cases.js`, `ar-setup.js`, `ar-rep.js`, `ar-receipts.js`, `ar-reports.js`, `web/js/ar/*`, `docs/setup/12-AR-ทะเบียนลูกหนี้.md` |
| ar-opd | `#/ar/OPD_UC/cases`, `#/ar/OPD/setup`, `#/ar/OPD_UC/rep`, `#/ar/OPD_UC/receipts`, `#/ar/OPD_UC/reports` | ทะเบียน OPD 5 กลุ่มและแถบเลือกทะเบียน, "กำกวม" คืออะไร, ลงผลที่ไม่ใช่ REP | `web/js/views/ar-opd-*.js`, `ar-cases.js`, `ar-rep.js`, `ar-receipts.js`, `ar-reports.js`, `web/js/ar/*`, `docs/setup/12-AR-ทะเบียนลูกหนี้.md` (ส่วน OPD) |
| ar-settings | `#/ar/IPD/settings`, `#/ar/OPD_UC/settings` | การย้ายทะเบียนเดิม (ถ้าหน้า settings มีปุ่มนี้) | `web/js/views/ar-settings.js`, `web/js/views/ar-opd-migrate.js`, `web/js/ar/*`, `gas/src/ArSettings.js` |

### Task 7: ติดตามชาร์ต IP และอุปกรณ์/อวัยวะเทียม

| key | การ์ดที่ต้องมี (href) | อ่านจาก |
|---|---|---|
| chart | `#/chart`, `#/chart/patients`, `#/chart/report` | `web/js/views/chart-*.js`, `gas/src/ChartIp.js` |
| inst | `#/inst`, `#/inst/calc`, `#/inst/table`, `#/inst/verify`, `#/inst/audit`, `#/inst/report`, `#/inst/sync` | `web/js/views/inst-*.js`, `web/js/inst/*` |

---

### Task 8: เปิดเทสต์ความครบ README และตรวจรวม

**Files:**
- Modify: `tests/web/help-content.test.js` (เอา `todo` ออก), `README.md`

- [ ] **Step 1: เอาตัวเลือก `todo` ออกจากเทสต์ `'every page in the menu has a card in the manual'`**

- [ ] **Step 2: รันเทสต์**

Run: `node --test tests/web/help-content.test.js`
Expected: PASS ทุกข้อ ถ้ามี href ที่ยังไม่มีการ์ด ให้เพิ่มการ์ดในหัวข้อที่เป็นเจ้าของตามตารางของ Task 3–7

- [ ] **Step 3: เพิ่มบรรทัดใน README**

ใต้รายการลิงก์ด้านบนของ `README.md` ให้เพิ่ม: `- คู่มือการใช้งานสำหรับผู้ใช้: เมนู "คู่มือการใช้งาน" ในแอป (`#/help`) ส่วนคู่มือใน docs/setup เป็นคู่มือติดตั้งสำหรับผู้ดูแลระบบ`

- [ ] **Step 4: รันเทสต์ทั้งชุดและสแกน diff**

Run: `npm test`
Expected: 0 fail และ 0 todo
Run: `git diff main...HEAD | grep -nE '[0-9]{13}|AIza'`
Expected: ไม่มีผลลัพธ์

- [ ] **Step 5: ตรวจในเบราว์เซอร์ด้วย dev server**

Run: `npm run dev` (ถ้าพอร์ต 5173 ถูกใช้ ให้ตั้ง `PORT=5174`) แล้วเปิดดู:
- แถบซ้ายมีกลุ่ม "คู่มือการใช้งาน" อยู่ล่างสุด
- สารบัญเปิดได้
- ทุกหัวข้อเปิดได้ และปุ่ม "เปิดหน้านี้" ไปหน้าจริง
- ตอนยังไม่เข้าสู่ระบบ หัวข้อผู้ดูแลระบบมีกุญแจ
- เข้าสู่ระบบเป็น `admin` (PIN `123456`) แล้วเปิดหัวข้อผู้ดูแลระบบได้

หยุด dev server ที่เริ่มเองเมื่อตรวจเสร็จ

- [ ] **Step 6: Commit**

```bash
git add -- tests/web/help-content.test.js README.md
git commit -m "test(help): every menu page has a manual card; README points to the in-app manual" -- tests/web/help-content.test.js README.md
```
