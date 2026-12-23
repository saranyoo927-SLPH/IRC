# PR #20 Deferred Items Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the items still open from the "Deferred items" list of PR #20 (R3, OPD registers other than UC).

**Architecture:** Each task fixes one or a few small items. It changes the shared OPD template helpers (`web/js/ar/borrow.js`, `web/js/ar/setup-files.js`), the OPD pages that use them, and the template save handler in Apps Script. The one backend change is additive: an old backend ignores the new parameter, so the pages work before and after the owner redeploys Apps Script.

**Tech Stack:**
- Vanilla ES modules in `web/js`, with no build step.
- Google Apps Script in `gas/src`.
- Tests run with `node --test` (`npm test`). The fake DOM is `tests/helpers/fake-dom.js`.

**Spec:**
- `docs/superpowers/specs/2026-12-21-irc-ar-opd-other-design.md` (R3).
- The PR #20 body, section "เรื่องที่ยังเลื่อนไว้ (Deferred items)".

Items of that list already closed elsewhere, and so out of scope:
- the CR question (answered by the owner);
- the hand-mapped duplicate copy (#45);
- the page-level test of `pickTemplate` and `refreshAdopted` (#41, #45);
- the nav current-page check (now `menuHashFor` tests).

## Global Constraints

- Synthetic data only: HN starts with `99`. No 13-digit numbers, and no real names.
- Never read, list or grep `data-private/`, `pp-claim-intelligence-main/` or any legacy folder (`Super-ERP-main (2)`, `SMART-INSTRUMENTS-main`, `SMART-TLM-main`, `IP-Dashboard-main`, `Medical-Receivable-Management-System-main`).
- `package.json` is not changed. No dependencies are added.
- Backend changes are backward compatible: a request without `createOnly` behaves exactly as today.
- User-facing text is Thai, in the style of the existing messages. Exact copy where this plan gives it.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `npm test` passes at the end of every task.

## Review Focus

- The page runs against an old backend (Apps Script not yet redeployed) that ignores `createOnly`. Adopting must still save one copy and never loop.
- A template row that cannot be parsed never appears in `ar.templates.list`, so its name looks free. A create-only save of that name must not loop forever: the conflicting name counts as taken on the next try. Task 1 pins this.
- One OPD register's `ar.templates.list` fails while the others answer. `loadBorrowed` still returns the others' templates, in `OPD_REGS` order. Task 2 pins this.
- ตรวจสอบไฟล์ is clicked twice while `ar.mappings` is still loading. Only one import starts. Task 4 pins this.
- The own template list fails to load, and then the user drops the file again and the list loads. The failure text goes away. Task 3 pins this.

---

### Task 1: Create-only template save, used when a borrowed template is copied

PR #20 item: "ถ้าผู้ใช้สองคนรับแม่แบบเข้าทะเบียนเดียวกันในเวลาเดียวกัน สำเนาของคนหนึ่งอาจทับของอีกคนได้ ... โหมด "สร้างใหม่เท่านั้น" ใน `ar.templates.save`".

**Files:**
- Modify: `gas/src/ArRep.js` (`arTemplatesSave_`)
- Modify: `web/js/ar/borrow.js` (`adoptTemplate`, `adoptFresh`)
- Test: `tests/gas/ar-rep.test.js`, `tests/web/ar-borrow.test.js`

**Interfaces:**
- Produces: `ar.templates.save` accepts `createOnly: true`. Under the lock, if TEMPLATES already has a row whose `name` equals the trimmed name, it throws `apiError_('CONFLICT', 'มีแม่แบบชื่อนี้ในทะเบียนนี้แล้ว')`. This applies to every row, including one whose spec does not parse. Nothing is written, audited or version-bumped.
- Produces: `adoptTemplate(api, reg, t, ownNames)` sends `createOnly: true` and is otherwise unchanged.
- Produces: `adoptFresh(api, reg, t)` keeps its signature and its return value `{ template, templates }`. It makes at most 3 attempts.
  - Each attempt re-reads `ar.templates.list` and saves under `adoptName(t.name, [...listNames, ...conflictedNames], t.from)`.
  - An error with `code === 'CONFLICT'` adds the name tried to `conflictedNames` and goes to the next attempt.
  - Any other error is thrown at once.
  - After 3 conflicts, the last error is thrown.
  - The existing rule stays: a list that cannot be read throws, and nothing is saved.

- [ ] **Step 1: Write the failing backend tests** in `tests/gas/ar-rep.test.js`, next to `'templates: save, list, signature, validation, delete needs admin'`:
  - `'templates.save with createOnly: a free name is saved'`: the row is written, as without the flag.
  - `'templates.save with createOnly: a taken name is CONFLICT and nothing changes'`: the existing row is unchanged. No new AUDIT row and no version bump.
  - `'templates.save with createOnly: a row whose spec does not parse still holds its name'`: write a TEMPLATES row with `spec: '{bad'`. A createOnly save of that name is CONFLICT, and the row is unchanged.
  - `'templates.save without createOnly still replaces a template of that name'`: the current behavior is pinned.
- [ ] **Step 2: Write the failing web tests** in `tests/web/ar-borrow.test.js`:
  - `'adoptTemplate asks for a create-only save'`: the save params include `createOnly: true`.
  - `'adoptFresh tries the next name after a CONFLICT: the name taken meanwhile is not overwritten'`: the first save is rejected with an `ApiError('CONFLICT', …)` (import it from `../../web/js/api.js`). The second save uses another name, and the result's `template.name` is that second name.
  - `'adoptFresh counts a conflicting name as taken even when the list never shows it'`: the list always omits name `X`, and saving `X` is CONFLICT. The second attempt saves `X (OPD จ่ายตรง)` (use the `from` register's `short`, as `adoptName` builds it).
  - `'adoptFresh gives up after 3 conflicts and saves nothing more'`: every save is CONFLICT. It rejects with the CONFLICT error after exactly 3 saves.
  - `'adoptFresh throws a non-CONFLICT save error at once'`: an `INVALID_INPUT` error causes 1 save, then a reject.
- [ ] **Step 3: Run them and see them fail.** Run `node --test tests/gas/ar-rep.test.js tests/web/ar-borrow.test.js`. Expected: the new tests FAIL. Both `createOnly` and the retry are missing.
- [ ] **Step 4: Implement both.** In `arTemplatesSave_`, read the TEMPLATES rows inside `withLock` before `update`/`append`. Use the same `name` comparison that `store.update('TEMPLATES', 'name', name, row)` uses. Update the comment above `adoptTemplate` ("never over an existing one") and above `adoptFresh` to say what now protects the name.
- [ ] **Step 5: Run `npm test`.** Expected: all pass.
- [ ] **Step 6: Commit** the 4 files with the message `feat(ar): a borrowed template is copied with a create-only save, so a name taken meanwhile is never overwritten`.

### Task 2: loadBorrowed asks the other registers at once and offers each template once

PR #20 item: "`loadBorrowed` เรียกทะเบียนอื่นทีละตัว (เปลี่ยนเป็น `Promise.all` ได้) และรายการแม่แบบที่ยืมมาซ้ำกันตามจำนวนทะเบียนต้นทาง (ตัดซ้ำตามคอลัมน์ได้)".

**Files:**
- Modify: `web/js/ar/borrow.js` (`loadBorrowed`; also move the comment "Templates of every other OPD register…" so it sits directly above `loadBorrowed`)
- Test: `tests/web/ar-borrow.test.js`

**Interfaces:**
- Produces: `loadBorrowed(api, reg)` keeps its signature. It returns `[{ ...template, from }]`.
  - It starts every other register's `ar.templates.list` before awaiting any of them.
  - A register that fails is skipped.
  - The order is `OPD_REGS` order, then each register's own order.
  - A template whose `payer` and `JSON.stringify(spec)` equal an earlier one is left out, so the first one in that order is kept.
  - IPD still returns `[]`.

- [ ] **Step 1: Write the failing tests:**
  - `'loadBorrowed asks every other register before any answer comes back'`: the api records calls and resolves only when released. After one microtask flush, 4 calls have been made.
  - `'loadBorrowed offers a template copied into several registers once, from the first register in order'`: OPD_UC and OPD_SSS hold the same spec under different names. Only OPD_UC's copy is returned.
  - `'loadBorrowed keeps two REP templates with the same columns but different payers'`.
  - Keep the existing `'loadBorrowed asks every other OPD register, skips failures, tags the source'` passing.
- [ ] **Step 2: Run** `node --test tests/web/ar-borrow.test.js`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** with `Promise.all` over per-register promises that catch their own failure.
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** with the message `perf(ar): borrowed templates load from the other OPD registers at once, each offered once`.

### Task 3: Say so when the register's own templates fail to load; the REP select waits while a copy is saved

PR #20 items:
- "เมื่อโหลดรายชื่อแม่แบบของทะเบียนตัวเองไม่ได้ ข้อความยังขึ้นว่า "ไม่มีแม่แบบที่ตรง"".
- "หน้า REP ยังไม่ปิดช่องเลือกระหว่างที่กำลังรับแม่แบบ".

**Files:**
- Modify: `web/js/ar/borrow.js` (export the text)
- Modify: `web/js/ar/setup-files.js`
- Modify: `web/js/views/ar-opd-rep.js`
- Modify: `web/js/views/ar-opd-migrate.js`
- Test: `tests/web/ar-setup-files.test.js`, plus a new `tests/web/ar-opd-rep-mount.test.js` and a new `tests/web/ar-opd-migrate-mount.test.js`. If a test file for that page already mounts it, add the tests there instead.

**Interfaces:**
- Produces: `export const OWN_TEMPLATES_FAILED = 'โหลดแม่แบบของทะเบียนนี้ไม่สำเร็จ จึงยังไม่รู้ว่ามีแม่แบบที่ตรงหรือไม่ — เลือกไฟล์อีกครั้ง หรือจับคอลัมน์'` in `web/js/ar/borrow.js`.
- Setup file list (`setup-files.js`):
  - When the own list failed, every file read in that drop gets `ownFailed: true`.
  - In `setupFilesHtml`, a file with `ownFailed` and no candidates shows the badge text `โหลดแม่แบบไม่สำเร็จ` instead of `ยังไม่มีแม่แบบที่ตรง`.
  - After the files are read, the message line says `OWN_TEMPLATES_FAILED` instead of `''`.
  - A later drop whose list loads clears both.
- REP page (`ar-opd-rep.js`), when no candidate fits and the own list failed:
  - `msgEl` says `OWN_TEMPLATES_FAILED` instead of `'ยังไม่มีแม่แบบที่ตรงกับไฟล์นี้ …'`.
  - While a borrowed template is being copied (`st.busy`), the select `#r-tpl` is disabled. It is enabled again if the copy fails. On success the select is removed, as today.
- Migrate page (`ar-opd-migrate.js`): when no candidate fits and the own list failed, `msgEl` says `OWN_TEMPLATES_FAILED`.

- [ ] **Step 1: Write the failing tests:**
  - `'a drop whose own template list fails says so on the line and on each file, and the next drop that loads clears it'` (setup files, with the `mountList` harness; make `ar.templates.list` for OPD_UC throw once).
  - `'the REP page says the own templates failed to load instead of "no template fits"'`.
  - `'the REP page disables the borrowed select while the copy is saved and enables it again when the save fails'`. Hold the save on a promise you release, and check `#r-tpl.disabled` before and after.
  - `'the migrate page says the own templates failed to load instead of "no template fits"'`.
  - Build the page mounts the way `tests/web/ar-opd-views.test.js` does: `installDom({ api })`, then `mount(root, { params: { reg } })`, then `flush()`. Set the file `<input>`'s `files` and fire `change`. Use `xlsxFile` for the workbook.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** with the message `fix(ar): OPD file pages say when the register's own templates failed to load; the REP select waits while a copy is saved`.

### Task 4: The per-register setup page waits for ar.mappings before it checks

PR #20 item: "`ar.mappings` ถูกเรียกตอนเปิดหน้าโดยไม่รอผล ถ้ากดตรวจก่อนผลกลับมา กล่องสิทธิจะยังไม่บอกทะเบียนเจ้าของ".

**Files:**
- Modify: `web/js/views/ar-opd-setup.js`
- Test: `tests/web/ar-opd-views.test.js`. Replace the source-text test `'the OPD setup page asks ar.mappings and passes the owners'` with mount tests.

**Interfaces:**
- Consumes: `rightOwners(data, reg)` from `web/js/ar/registers.js`, and `skippedRightsHtml(skipped, owners)`, as the page uses them today.
- Produces: `check()` uses the `ar.mappings` answer requested when the page opened.
  - If the answer is still pending, the check awaits it first. A failed request still gives `owners = null`, as today.
  - A second click on ตรวจสอบไฟล์ while the first one waits does nothing. Only one `ar.import.begin` is sent.

- [ ] **Step 1: Write the failing tests:**
  - `'the OPD setup page waits for ar.mappings: a right owned by another register is named in the skipped box'`.
    - The file has one visit whose right is owned by OPD_OFC.
    - `ar.mappings` resolves only after ตรวจสอบไฟล์ is clicked.
    - The skipped-rights box names the register's `short` from `AR_REGS.OPD_OFC` (OPD จ่ายตรง).
  - `'two clicks on ตรวจสอบไฟล์ while ar.mappings loads start one import'`. Count `ar.import.begin` calls.
  - `'a failed ar.mappings still lets the check run'`. The box shows without owners, as today.
- [ ] **Step 2: Run them.** Expected: the first two FAIL.
- [ ] **Step 3: Implement.** Keep the promise of the request made at open, and await it in `check()` while it is pending. Mark the page busy (the existing `setBusy`/`busy()`) before awaiting, so the second click returns at `if (busy()) return;`.
- [ ] **Step 4: Run `npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** with the message `fix(ar): the OPD setup page waits for the register owners before a check`.

### Task 5: Loose ends — backend import tests on a non-UC register, one text normalizer, light dev data, comment placement, guide

PR #20 items:
- "ยังไม่มีเทสต์ SETUP/REP บนทะเบียนใหม่ (ปัจจุบันมีแค่เส้นทาง MIGRATE)".
- "คอมเมนต์ของ `crTemplateOf` ไปอยู่เหนือ `refreshAdopted`".
- "`normRight` ซ้ำกับ `normText`".
- "dev server สร้างข้อมูล 400 รายการต่อทะเบียนเพียงเพื่อดึงแถว MAPPING".
- "คู่มือยังไม่มีหัวข้อแยกว่าเจอ CONFLICT แล้วต้องทำอย่างไร (ตอนนี้อธิบายไว้ในหัวข้อ 3)".

**Files:**
- Test: `tests/gas/ar-opd-import.test.js`
- Modify: `web/js/ar/setup-files.js` (comments only)
- Modify: `web/js/ar/registers.js`
- Modify: `scripts/dev-data.mjs` and `scripts/dev-server.mjs`
- Test: `tests/web/dev-data-ar.test.js`
- Modify: `docs/setup/12-AR-ทะเบียนลูกหนี้.md`

**Interfaces:**
- Produces: `normRight(s)` in `registers.js` returns `normText(s)` (imported from `./util.js`). Every caller keeps the name `normRight`.
- Produces: `arOpdDevMapping(rights)` in `scripts/dev-data.mjs` returns the MAPPING sheet rows (header plus one row per right) that `makeArOpdDev({ rights })` puts in `mapping`, without building any register rows. `makeArOpdDev` uses it for its `mapping`. `dev-server.mjs` `mapRows` parses `arOpdDevMapping(rights)` instead of building a 400-visit register.

- [ ] **Step 1: Write the backend tests** in `tests/gas/ar-opd-import.test.js`. Follow that file's existing OPD_UC SETUP and REP tests, run against `OPD_SSS`:
  - `'SETUP on OPD_SSS: cases are created with the register's own accounts and no CR row'`.
  - `'REP on OPD_SSS cuts the cases it matches'`.
  - Install OPD_SSS and save its MAPPING the way the file's helpers do it for OPD_UC.
  - These tests pin current behavior, so they may pass at once. Say so in the report.
- [ ] **Step 2: Write the failing dev-data test** in `tests/web/dev-data-ar.test.js`: `'arOpdDevMapping gives the MAPPING rows makeArOpdDev uses, without visits'`. Assert deep-equality with `makeArOpdDev({ rights }).mapping` for `AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC`.
- [ ] **Step 3: Run them.** Expected: the dev-data test FAILS, because the export is missing.
- [ ] **Step 4: Implement:**
  - `arOpdDevMapping`, and use it in `dev-server.mjs`.
  - `normRight` delegating to `normText`.
  - In `setup-files.js`, move the two comment lines that describe `crTemplateOf` ("The group a CR file's rows compete in …") so they sit directly above `export const crTemplateOf`.
- [ ] **Step 5: Add the guide section.** In `docs/setup/12-AR-ทะเบียนลูกหนี้.md`, under the section "ทะเบียน OPD สิทธิอื่น", add a subsection `#### ถ้าบันทึก MAPPING แล้วขึ้น CONFLICT` right after subsection 3. In Thai, steps in the guide's style, it says:
  1. What the message means. Quote the exact message text that subsection 3 item 2 quotes.
  2. How to find the register that already holds the right. The message names it.
  3. The two ways out:
     - Remove the right from the other register's MAPPING, then save this one again.
     - Leave it where it is, if it belongs there.
  4. The case where the first register saved the whole table. Move the existing sub-bullet of item 1 here, and leave a one-line pointer in its place.
  5. That the CR right of the register is the exception.
- [ ] **Step 6: Run `npm test`.** Expected: all pass. Also run `node scripts/dev-server.mjs` long enough to see its start-up lines, then stop it. Expected: the lines `AR OPD OFC dev data: … visits` and `AR OPD UC dev data` print as before, and there are no errors.
- [ ] **Step 7: Commit** with the message `chore(ar): OPD_SSS import tests, one text normalizer, light dev MAPPING data, guide section for a MAPPING CONFLICT`.
