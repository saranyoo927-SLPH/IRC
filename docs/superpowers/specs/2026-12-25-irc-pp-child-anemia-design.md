# PP: child Hb/Hct screening (PPFS-080) and child iron syrup (PPFS-081) — short design

Approved by the owner on 2026-12-25 ("ตกลงได้เลย").

## Why

NHSO pays two services that are new in 2569. IRIS has no item kind for either, so their Statement money stays unmatched ("ยอดคงเหลือจาก Statement ที่ยังไม่สามารถผูกบริการได้"):
- service 27, Hb/Hct screening in children: 30 baht
- service 28, iron supplement for children: 50 baht

Criteria 2569 (p.94):
- Hb/Hct: ages 6–12 months and 3–6 years, once per age band, e-Claim.
- Iron: ages 2 months–5 years and 6–12 years, 50 baht a year, e-Claim.

The PRICES rows PPFS-080 (30) and PPFS-081 (50) already exist for FY 2569 and 2570.

## Evidence in the data (Oct–Nov 2569 export + OPUCS STMs, aggregates only)

- HOSxP has no label of its own for these services. A child with dx Z13.0 gets the same BH label as an adult: "PPFS-11_บริการเม็ดเสริมธาตุเหล็ก (14001,Z130)". That label always comes with Z130.
- STM 30 was paid on child visits with that label plus a CBC lab: 7 of them, plus one paid 80 that also had iron. All 8 were aged 6–11 months.
- STM 50 was paid on child visits with that label plus an iron drug (EUROFER-IRON / Fer in sol): 2 of them, plus the 80.
- A CBC without the label (sick visits, 17 in band) and an iron drug without the label (13) were never paid 50. Two of the iron-only visits were paid 30.

## Approaches

- **A (chosen): label + evidence.** The 14001 label on a child counts:
  - as Hb/Hct when the visit has a CBC lab;
  - as iron syrup when the visit dispensed an iron drug.

  This matches every paid case except the two iron-only 30s, and creates no items from sick-visit CBCs.
- B: a CBC or an iron drug alone. This adds about 30 items per two months that NHSO never paid. It is the same phantom-item problem that #69 fixed.

## Design

Child = age under 13 whole years. The age comes from the visit's "yy-mm-dd" text.

1. **14001 label, age 13 or over:** unchanged. Service 18 iron, PPFS-068, needs the Ferrofolic charge (#69).
2. **14001 label, child:**
   - It never makes a PPFS-068 item.
   - With a CBC lab (`ppHasCbc_`), it makes kind `child-hb` (PPFS-080).
   - With an iron drug on the visit, it makes kind `child-iron` (PPFS-081).
   - With neither, it makes no item.
   - The label still names its kind for the staff-review checks.
3. **Limits** (new, in months):
   - `child-hb`: age 6–12 months or 36–83 months (3 years 0 months to 6 years 11 months). Once per band per person. Outside the bands: ineligible, "อายุไม่อยู่ในเกณฑ์".
   - `child-iron`: age 2–155 months (2 months to 12 years 11 months), once per FY.
   - A visit with no usable age is not failed, as for the year-based limits.
4. **Iron drugs:**
   - The import keeps iron-drug entries in the visit's `fp_drugs` list, next to the FP drugs: names matching /ferr(?!iox|iprox)|\biron|fer[- ]?in[- ]?sol|ธาตุเหล็ก/i (tightened after review: not Spironolactone, Desferrioxamine or Ferriprox), still capped at 30 entries. The column keeps its name; the backend reads it.
   - The pattern lives in PpVisit.js and is mirrored in pp-extract.js, and a test pins the two together.
   - Visits imported before this change have no iron entries, so iron syrup appears only after a HOSxP re-import. Hb/Hct appears at the next sync, because labs are already stored.
5. **Kinds:** both are `defaultOn: true` and come last in PP_BH_KINDS_, so the settings page lists them and can switch them off. The settings limit text says the age in months or years.
6. **Engine:** the registry item carries PPFS-080/081 and its PRICES name and category, like FIT. An alias rule is added only if a sync test shows that an STM 30/50 does not match without one.
7. **Manual:** the PP topic says how the two services are counted and that a re-import is needed for iron syrup. Then `npm run kb:manual`.

## Non-goals

- No new HOSxP label mapping and no BH preview change. The hub's "จำนวน BH ต่อชนิด" still counts 14001 as iron.
- No rename of the PRICES name "ค่าตรวจคัดกรอง". The owner can edit it on the PP price page.
- No zone-13 rules.

## Left to the builder

The exact month arithmetic, the test fixtures (synthetic HN 99…), and where the age-band text goes in `ppLimitText_`.
