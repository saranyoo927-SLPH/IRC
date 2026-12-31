# "อัปเดตจาก สปสช." Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin pulls Claim Center figures from the two NHSO sites in the browser, checks them, and the hub stores and (when switched) serves them.

**Architecture:** The browser fetches from an endpoint allowlist and reduces replies to SMT rows and monthly figures. The hub re-validates, stores versions in IRC-BILL, and `billLoad_` merges the active versions over the sheet reply when the year's source is `nhso`.

**Tech Stack:** Apps Script V8 (`gas/src`), plain ES modules (`web/js`), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-31-irc-bill-nhso-pull-design.md`

## Global Constraints

- Cap `admin` for every `bill.nhso.*` action. FY 2569 always uses the sheet.
- Default source per FY is `sheet`; saving never changes the source.
- Never call an endpoint with person-level data; never send `nolog`. At most 3 requests at once, 30 s each, 1 retry.
- Hospital 11069. AUDIT holds counts and totals only. Test data is made up.
- Sheet-only figures that are 0 or absent become `null` ("—") in `nhso` mode; `sheet` mode output is unchanged.
- No push, clasp push or deploy in this plan.

## Review Focus

1. A write that stops halfway: the previous version must still be the one served (Task 2).
2. The sheet source is down in `nhso` mode: NHSO sections still show (Task 3).
3. HTTP 200 with an `error` body, or a BOM: the part fails or parses, never half a part (Task 4).
4. An admin leaves the page or changes year mid-pull: nothing is saved and the old pull does not draw over the new page (Task 5).
5. Stored rows edited or deleted by hand in the spreadsheet: a row-count mismatch is an error, not a smaller total (Task 2).

## Tasks

### Task 1: Validation and SMT totals
**Files:** Create `gas/src/BillNhso.js`; Test `tests/gas/bill-nhso.test.js`
**Produces:** `billNhsoSmt_(raw, fy, codeMap) -> { rows, pairs, unmapped, sums }`, `billNhsoSmtBuild_(rows, names) -> { smt, pivot, opFixed, rh }` (shapes of `billClean_`), `billNhsoFigs_(raw) -> figs`, `billNhsoSections_(figs, fy) -> { op, ip, anc, telemed, hcDrug, ofc, lgo, other, kidney, ktpClaim, mophClaim }`

- [ ] Failing tests: sums that differ from the site's, another hospital, a date outside the FY, an unknown key, a missing month, OFC `op + ip != total` each give INVALID_INPUT; an unknown fund pair is listed in `unmapped`; held/released, by-fund and by-month totals; identical rows both counted.
- [ ] Implement, run `node --test tests/gas/bill-nhso.test.js`, commit.

### Task 2: Store and actions
**Files:** Create `gas/src/BillNhsoStore.js`; Modify `Config.js` (SCHEMA.bill, limits), `Services.js`, `Setup.js`, `Router.js`, `tests/helpers/fakes.js`; Test `tests/gas/bill-nhso-store.test.js`, `tests/gas/setup.test.js`
**Produces:** actions `bill.nhso.get|preview|save|activate|source`; `billNhsoActive_(svc, fy) -> { source, smt, mis, at, version }`
- IMPORTS states: `WRITING` -> `ACTIVE`; the one before becomes `KEPT`. Rows first, states last in one `patchMany`, then prune to 3 per FY and part.

- [ ] Failing tests: roles; preview writes nothing; save needs `ack` when there are warnings; append failure leaves the old version active; row-count mismatch throws; activate and source; prune keeps 3; audit has no rows.
- [ ] Implement, run, commit.

### Task 3: Merge into `billLoad_`
**Files:** Modify `Bill.js`, `Home.js`, `WarmCache.js`, `Ai.js`; Test `tests/gas/bill-nhso-merge.test.js`
**Produces:** `data.nhso = { smtAt, misAt, sheetOk }` (absent in `sheet` mode); `billNhsoMerge_(sheet, active, fy)`

- [ ] Failing tests: `sheet` mode deep-equals today's reply; UCEP 0 -> null; base rate from the sheet; sheet down -> NHSO sections still there; home cache follows the version.
- [ ] Implement, run, commit.

### Task 4: Browser pull
**Files:** Create `web/js/bill/nhso-fetch.js`; Test `tests/web/bill-nhso-fetch.test.js`
**Produces:** `pullSmt(fy, { fetch, today }) -> smt`, `pullMis(fy, { fetch, onProgress }) -> mis`, `ALLOWED`

- [ ] Failing tests: URL and body per endpoint; allowlist refuses any other endpoint; `error` body, BOM, timeout, retry; at most 3 at once; walk-in, OFC split and other funds sums; only listed fields leave.
- [ ] Implement, run, commit.

### Task 5: Page and labels
**Files:** Create `web/js/views/bill-nhso.js`; Modify `app.js`, `nav.js`, `data-cache.js`, `bill/tables.js`, `bill/model.js`, `bill/report.js`, `views/bill-dashboard.js`, `views/bill-detail.js`, `help/topics/bill.js`, `docs/setup/07-BILL.md`; Test `tests/web/bill-nhso-view.test.js`, `tests/web/bill-tables.test.js`

- [ ] Failing tests: pull -> preview -> pick a code -> tick the warning -> save; source switch asks first; FY 2569 has no button; notes and ANC label in `nhso` mode; stale (> 7 days) badge.
- [ ] Implement, `npm run kb:manual`, full `node --test`, commit.

### Task 6: Real pull check
- [ ] Run both pulls against the live sites once, feed the result through the hub code in Node, and compare with the sheet figures in the spec. Then a whole-branch review.
