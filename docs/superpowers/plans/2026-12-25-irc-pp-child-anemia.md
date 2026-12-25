# PP child Hb/Hct and iron syrup — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two counted kinds, so that NHSO's 30-baht and 50-baht child payments match registry items instead of staying unmatched:
- `child-hb`: PPFS-080, Hb/Hct screening, 30 baht
- `child-iron`: PPFS-081, iron syrup, 50 baht

**Architecture:**
- In `ppBuildRegistry_`, a child's 14001 BH label is re-routed: a CBC lab makes `child-hb`, an iron drug makes `child-iron`, and neither makes nothing.
- The new limits use the age in months, with "once per age band" (`perBand`) and "once per FY".
- The import keeps iron-drug entries in `fp_drugs`.

**Tech Stack:** Google Apps Script (gas/src, loaded into a vm by tests/helpers/gas.js), ES-module web (web/js), `node --test`.

**Spec:** docs/superpowers/specs/2026-12-25-irc-pp-child-anemia-design.md

## Global Constraints

- Child = age under 13 whole years, i.e. under 156 months, read from the visit's "yy-mm-dd" age text.
- PPFS-080: months 6–12 or 36–83, once per band per person. PPFS-081: months 2–155, once per FY.
- Both kinds are `defaultOn: true` and come after `fit` in PP_BH_KINDS_.
- Iron-drug pattern: `/ferr(?!iox|iprox)|\biron|fer[- ]?in[- ]?sol|ธาตุเหล็ก/i` (tightened after review). It lives in gas/src/PpVisit.js and is mirrored in web/js/import/pp-extract.js, and a test pins the two together.
- Fixtures are synthetic only: HN 99…, no 13-digit numbers except `cid13()`. Never read data-private/ in tests.
- An edit to web/js/help/topics/*.js needs `npm run kb:manual`, with web/kb/manual.json committed.

## Review Focus

- Age '' or unparseable: no age failure, so the item counts, as with the year limits. Owned by Task 1.
- Boundaries:
  - '00-06-00' and '01-00-00' are in the Hb band; '01-01-00' and '00-05-29' are out.
  - '13-00-00' takes the adult PPFS-068 path.
  - '00-01-29' gets no iron syrup.
  - Owned by Task 1.
- One visit with the label, a CBC and an iron drug gets two items, and a Statement of 80 pays both. Owned by Task 3.
- A second Hb/Hct in the same band is ineligible with "(1 ครั้งต่อช่วงอายุ)"; one Hb/Hct in each band both count. Owned by Task 1.
- An adult's Ferrofolic tablet is now kept in fp_drugs, and that must not change any adult item or FP pack count. Owned by Tasks 1 and 2.

---

### Task 1: Registry — kinds, months, limits

**Files:**
- Modify: `gas/src/PpVisit.js`, `gas/src/PpRegistry.js`
- Test: `tests/gas/pp-visit.test.js`, `tests/gas/pp-registry.test.js`

**Interfaces:**
- Produces:
  - `ppAgeMonths_(text: string) → number|null`, which is `yy*12+mm`
  - `PP_IRON_DRUG_RE_: RegExp`
  - `PP_CHILD_MONTHS_ = 156`
  - kinds `child-hb` (label 'ตรวจ Hb/Hct เด็ก', PPFS-080) and `child-iron` (label 'ยาน้ำเสริมธาตุเหล็กเด็ก', PPFS-081)
  - `PP_LIMITS_['PPFS-080'] = { months: [[6,12],[36,83]], monthsText: 'อายุ 6–12 เดือน หรือ 3–6 ปี', perBand: 1 }`
  - `PP_LIMITS_['PPFS-081'] = { months: [[2,155]], monthsText: 'อายุ 2 เดือน–12 ปี', perFy: 1 }`

- [ ] **Step 1: Write the failing tests.**
  - pp-visit:
    - `ppAgeMonths_('01-02-10') === 14`, `ppAgeMonths_('00-06-00') === 6`, `ppAgeMonths_('') === null`.
    - `PP_IRON_DRUG_RE_` matches 'EUROFER-IRON 60 ML  (ferric hydroxide polymaltose', 'Fer in sol.(elemental iron 15mg/0.6ml) 15 mg/0.6ml' and 'Ferrofolic', but not 'DMPA' or 'Paracetamol syrup'.
    - The last two kinds are `child-hb` and `child-iron`, both defaultOn.
  - pp-registry, with a child `c = (o) => visit({ name: 'ด.ญ. ทดสอบ', cid: cid13('1', 7), bh: [BH.iron], ...o })`:
    - `labs:'CBC.', age:'00-08-00'` gives exactly one PPFS-080 item, counted, rate 30, src 'BH', label BH.iron, and no PPFS-068 item.
    - `fp_drugs: JSON.stringify([{ name: 'Fer in sol.(elemental iron 15mg/0.6ml)', qty: 1 }]), age:'02-00-00'` gives one PPFS-081, counted, rate 50.
    - The label, CBC and iron together give both items. The label alone gives `items` [].
    - Age boundaries for PPFS-080: '00-06-00', '01-00-00', '03-00-00' and '06-11-00' are counted. '00-05-29', '01-01-00', '02-11-00' and '07-00-00' are ineligible with reason 'อายุไม่อยู่ในเกณฑ์ (6–12 เดือน หรือ 3–6 ปี)'.
    - Age boundaries for PPFS-081: '00-01-29' is ineligible ('อายุไม่อยู่ในเกณฑ์ (2 เดือน–12 ปี)'); '12-11-00' is counted.
    - Age '' with label and CBC is counted. Age '13-00-00' with label and CBC makes no PPFS-080; with `pp_bill: JSON.stringify([BILL.iron])` it makes PPFS-068.
    - Bands: Hb at '00-07-00' and again at '00-09-00' (same child) → the second is ineligible with reason `นับไปแล้วเมื่อ … (1 ครั้งต่อช่วงอายุ)` (match /\(1 ครั้งต่อช่วงอายุ\)$/). Hb at '00-07-00' and '03-02-00' → both counted.
    - Iron twice in one FY → the second is ineligible with "(1 ครั้งต่อปีงบ)". Iron in the next FY is counted.
    - An adult woman with the iron label, the Ferrofolic charge and `fp_drugs` holding 'Ferrofolic' and ANNA ×2 gives: PPFS-068 counted, PPFS-030 qty 2, no PPFS-081.
    - `ppLimitText_('PPFS-080') === 'อายุ 6–12 เดือน หรือ 3–6 ปี · 1 ต่อช่วงอายุ'` and `ppLimitText_('PPFS-081') === 'อายุ 2 เดือน–12 ปี · 1 ต่อปีงบ'`. Add both to the existing limit-text test.
- [ ] **Step 2:** `node --test tests/gas/pp-visit.test.js tests/gas/pp-registry.test.js` should FAIL, with `ppAgeMonths_` undefined and missing items.
- [ ] **Step 3: Implement.**
  - PpVisit.js: the kinds, `PP_IRON_DRUG_RE_`, `PP_CHILD_MONTHS_` and `ppAgeMonths_`.
  - PpRegistry.js:
    - `mk` facts gain `months: ppAgeMonths_(v.age)`.
    - In the label loop, right after `kinds[kind] = true`: `kind === 'iron'` with months known and < 156 pushes `child-hb` when CBC, pushes `child-iron` when any `drugs` name matches, then returns.
    - Step 2: the `lim.months` check, after `lim.age`.
    - Step 5: `perBand`, with key `pat|B<band index>|code` (use `'?'` when months is unknown) and reason 'นับไปแล้วเมื่อ <ppThaiDate_(first)> (1 ครั้งต่อช่วงอายุ)'. The `use()` branch is mirrored.
    - `ppLimitText_`: `monthsText` goes where the age text would, and `perBand` adds '1 ต่อช่วงอายุ'.
- [ ] **Step 4:** run the same command again; it should PASS.
- [ ] **Step 5: Commit** `feat(pp): child Hb/Hct and iron syrup kinds from the 14001 label with CBC or iron-drug evidence`.

### Task 2: Import keeps iron drugs

**Files:**
- Modify: `web/js/import/pp-extract.js`
- Test: `tests/web/pp-extract.test.js`

**Interfaces:**
- Consumes: `PP_IRON_DRUG_RE_` from Task 1.
- Produces: `export const PP_IRON_DRUG_PATTERN = 'ferr(?!iox|iprox)|\\biron|fer[- ]?in[- ]?sol|ธาตุเหล็ก'`. `fp_drugs` now also holds the iron entries `{ name, qty }`, in the file's order, with the 30 cap shared.

- [ ] **Step 1: Write the failing tests.**
  - The pinning test asserts `PP_IRON_DRUG_PATTERN === g.ev('PP_IRON_DRUG_RE_.source')` and flags 'i'.
  - A row with drugs `[… | EUROFER-IRON 60 ML | 1 | …]`, `[… | Paracetamol | 10 | …]` and `[… | DMPA | 1 | …]` gives fp_drugs names ['EUROFER-IRON 60 ML', 'DMPA']. Use the bracket layout the existing fp_drugs test uses, and assert the order the file gives.
  - A row whose only PP signal is an iron drug (no BH) is still dropped, because keep is unchanged.
- [ ] **Step 2:** `node --test tests/web/pp-extract.test.js` should FAIL.
- [ ] **Step 3: Implement.** The fpDrugs filter becomes FP patterns OR `IRON_RE`. Update the comment above `PP_FP_DRUG_PATTERNS`, which should say the list carries the FP and iron drugs the backend reads.
- [ ] **Step 4:** run the same command again; it should PASS.
- [ ] **Step 5: Commit** `feat(pp): the import keeps iron-drug entries for the child iron syrup`.

### Task 3: Sync pays the child items

**Files:**
- Test: `tests/gas/pp-sync.test.js`
- Modify, only if the test fails without it: `gas/src/PpEngineRules.js` (alias rules `CHILD_HB_30` and `CHILD_IRON_50`, modelled on `CBC_ANEMIA_65`, with officialName /^ค่าตรวจคัดกรอง$/ and /^บริการให้ยาน้ำเสริมธาตุเหล็ก$/)

**Interfaces:**
- Consumes: the Task 1 kinds, plus `visit`, `stmOf`, `PP_PEOPLE` and `ppFake`.

- [ ] **Step 1: Write the test** `pp sync: child Hb/Hct and iron syrup are paid by their Statement amounts`:
  - Three child visits on distinct dates in FY 2570, using people A, B and C with an age override:
    - Hb only (CBC), age '00-08-00', with STM 30
    - iron only, age '02-00-00', with STM 50
    - both, age '00-10-00', with STM 80
  - Sync FY 2570. SVC rows for PPFS-080/081 are all 'paid', and paid totals 30+50+30+50. `agg(f,'cards',2570).paid` includes 160.
  - No EXC row has service 'ยอดคงเหลือจาก Statement ที่ยังไม่สามารถผูกบริการได้'.
- [ ] **Step 2:** `node --test --test-name-pattern="child Hb" tests/gas/pp-sync.test.js`. If it PASSES, the engine needs no rule. If it FAILS, add the two alias rules, then rerun until it passes.
- [ ] **Step 3: Commit** `test(pp): a sync pays child Hb/Hct and iron syrup` (with the rules, if they were added).

### Task 4: Manual, full suite

**Files:**
- Modify: `web/js/help/topics/pp.js` and `web/kb/manual.json` (generated)

- [ ] **Step 1:** Add one sentence to the evidence note (line 24):
  - A child's 14001 label counts as Hb/Hct when the visit has a CBC (ages 6–12 months or 3–6 years, once per age band).
  - It counts as iron syrup when the visit dispensed an iron drug (2 months–12 years, once a year).
  - Iron syrup needs the HOSxP file re-imported after this update.
- [ ] **Step 2:** Run `npm run kb:manual`, then `npm test`. Everything should pass. The 105k timing test may be slow under load; rerun it alone if it fails.
- [ ] **Step 3:** Scan the diff for 13-digit numbers and 'AIza', then commit `docs(pp): manual — child Hb/Hct and iron syrup`.
