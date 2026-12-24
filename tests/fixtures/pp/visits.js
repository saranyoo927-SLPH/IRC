// Stored PP data for the sync tests: HOSxP visits and STM Statement rows as IRC-PP-DATA keeps them (PP_VISIT_COLUMNS /
// PP_STMROW_COLUMNS). 100% synthetic: HNs 99…, ID numbers ≤ 9 digits in the visits (Statement rows hold them the way
// ppStmIn_ stores them, padded at run time), names from PP_PII.
// Through the registry and the engine, FY 2569 gives one service row of each status the old scenarios had (paid,
// unpaid, partial, ambiguous) plus a residual, a statement-unmatched job, an ineligible item (FPG at age 70), an
// excluded item (BRCA, switched off by default) and a candidate for staff review (Z39.2 without a postpartum label).
// Two visits sit outside FY 2569 (FY 2568 and FY 2570), inside the 120-day window the sync reads.
import { PP_PII } from '../../helpers/pp.js';
import { BH, visit, stmRow } from '../../helpers/pp-data.js';

const [HN_A, HN_B, HN_C, CID_A, CID_B, NAME_A, NAME_B, NAME_C] = PP_PII;
export const PP_PEOPLE = {
  A: { hn: HN_A, cid: CID_A, name: NAME_A },
  B: { hn: HN_B, cid: CID_B, name: NAME_B },
  C: { hn: HN_C, cid: '', name: NAME_C }, // no ID number: matched by HN only
};
const { A, B, C } = PP_PEOPLE;

// One visit at 09:00 unless o.time says otherwise.
const v = (p, date, bh, o = {}) => visit({ ...p, date, time: '0900', bh, ...o });
// One Statement row with HN and ID number normalised the way ppStmIn_ stores them (9 and 13 digits).
const digits = (s) => String(s || '').replace(/\D/g, '');
export const stmOf = (p, date, rep, tran, pp, o = {}) => stmRow({
  hn: digits(p.hn).padStart(9, '0'), cid: digits(p.cid) ? digits(p.cid).padStart(13, '0') : '', name: p.name, date, rep, tran,
  maininscl: 'UCS', pp_paid: String(pp), total_paid: String(pp), pp_col: 'AI', file: 'stm-69.xlsx', sheet: 'REP', ...o,
});

// Visits by what they are for.
export const PP_VISIT = {
  paid: v(A, '2025-11-03', [BH.anc], { rep: '690000001', seq: '5001' }), // ANC 360, paid exactly by its REP
  unpaid: v(A, '2025-12-01', [BH.iron], { rep: '690000002' }), // iron 80, no Statement row
  partial: v(A, '2026-01-12', [BH.anc], { rep: '690000004' }), // ANC 360, paid 300
  ambiguous: v(B, '2026-02-10', [BH.ppExam, BH.pillProg]), // postpartum 150 + one pack 80; the Statement pays 390
  ineligible: v(B, '2026-03-05', [BH.fpg], { age: '70-00-00' }), // FPG outside 35–59
  excluded: v(A, '2026-04-01', [BH.brca]), // BRCA is not counted by default
  candidate: v(B, '2026-05-20', [], { pdx: 'Z39.2' }), // Z39.2 with no postpartum label: staff review
  residual: v(C, '2026-07-08', [BH.iron], { rep: '690000014' }), // iron 80, the Statement pays 100
  fy68: v(A, '2025-09-20', [BH.anc], { rep: '690000102' }), // FY 2568, never paid
  fy70: v(A, '2026-10-05', [BH.anc], { rep: '690000101' }), // FY 2570, paid in FY 2570
};
export const PP_STM = {
  paid: stmOf(A, '2025-11-03', '690000001', '710001', 360, { seq: '5001' }),
  partial: stmOf(A, '2026-01-12', '690000004', '710004', 300),
  ambiguous: stmOf(B, '2026-02-10', '690000010', '710010', 390),
  unmatched: stmOf(C, '2026-06-15', '690000013', '710013', 360), // no visit of C that day
  residual: stmOf(C, '2026-07-08', '690000014', '710014', 100),
  zero: stmOf(C, '2025-12-02', '690000003', '710003', 0), // PP(AI) 0 and nothing names it: left out of the slot
  fy70: stmOf(A, '2026-10-05', '690000101', '710101', 360),
};

export const PP_VISITS = Object.values(PP_VISIT);
export const PP_STMROWS = Object.values(PP_STM);
