// PP Claim engine scenarios: 100% synthetic rows (HN 99…, ID numbers ≤ 9 digits, names from PP_PII).
// Each scenario holds only the rows its legacy path needs. Every service date is in fiscal year 2569.
// expected/<id>.json is what the legacy engine produced for it (scripts/pp-legacy/golden.mjs).
// expect.path pins the legacy path: every allocation of that service must carry this method (the claim's
// allocationStatus), followed by '/' and the basket or package rule id when one drove it.
import { PP_PII } from '../../helpers/pp.js';

const [HN_A, HN_B, HN_C, CID_A, CID_B, NAME_A, NAME_B, NAME_C] = PP_PII;
const A = { hn: HN_A, cid: CID_A, name: NAME_A };
const B = { hn: HN_B, cid: CID_B, name: NAME_B };
const C = { hn: HN_C, cid: '', name: NAME_C }; // no ID number: matched by HN only

// One registry row as loadServiceRegistryFromGoogle (6337–6365) builds it. `type` is serviceNameFromSheet(sheet).
function svc(fx, p, { row, date, sheet, type = sheet, detail = '', rep = '', seq = '', amount = null }) {
  const item = detail ? `${type} — ${detail}` : type;
  return {
    _fx: fx, row, date, time: '', hn: p.hn, cid: p.cid, name: p.name, fund_sub: type, right_main: '', right_sub: '',
    rep_ref: rep, seq, ppfs: item, items: [item], service_type: type, source_sheet: sheet,
    claim_expected: amount, claim_reference: '', item_detail: detail, aux_service_text: '',
  };
}

// One Statement row as loadStatementFromGoogle (6389–6446) builds it.
function stm(fx, p, { date, rep, tran, pp, seq = '', sheet = 'REP' }) {
  return {
    _fx: fx, file: 'statement OP-UC 69', sheet, type: 'normal', rep, tran, hn: p.hn, cid: p.cid, name: p.name, date,
    maininscl: 'UCS', pp_paid: pp, pp_col_index: 34, pp_col_excel: 'AI', pp_source: 'AI', total_paid: pp, source: '', seq,
  };
}

// Registry rows by service, as the hospital's tabs name them.
const anc = (fx, p, o) => svc(fx, p, { sheet: 'ฝากครรภ์', detail: '30011 ค่าบริการดูแลการฝากครรภ์', ...o });
const ferro = (fx, p, o) => svc(fx, p, { sheet: 'ยาเม็ดเสริมธาตุเหล็ก', detail: '14001 Ferrofolic', ...o });
const singlePill = (fx, p, o) => svc(fx, p, { sheet: 'วางแผนครอบครัว', detail: 'FP003_2 EXLUTON', ...o });
const pnc = (fx, p, o) => svc(fx, p, { sheet: 'ตรวจหลังคลอด', detail: '30015 ค่าบริการตรวจหลังคลอด', ...o });

// ambiguous and human-verified share these rows: PNC 150 + one pack of pills 80 on the same visit,
// and a Statement of 390 that no rule explains (it is PNC 150 + three packs 240).
const AMBIGUOUS_SERVICES = [
  pnc('am-pnc', B, { row: 41, date: '2026-02-10' }),
  singlePill('am-pill', B, { row: 42, date: '2026-02-10' }),
];
const AMBIGUOUS_STM = [stm('am-stm', B, { date: '2026-02-10', rep: '690000010', tran: '710010', pp: 390 })];

export const PP_SCENARIOS = [
  {
    id: 'paid-single',
    note: 'ANC care with REP; the Statement row of that REP pays exactly the PPFS69 rate (REP-first, one service).',
    services: [anc('ps-anc', A, { row: 2, date: '2025-11-03', rep: '690000001', seq: '5001' })],
    stm: [stm('ps-stm', A, { date: '2025-11-03', rep: '690000001', tran: '710001', pp: 360, seq: '5001' })],
    expect: { status: { 'ps-anc': 'paid' }, path: { 'ps-anc': 'rep-exact' } },
  },
  {
    id: 'unpaid',
    note: 'Ferrofolic with no Statement row at all; an oral exam (30008, non-financial) whose REP shows only a 0-baht row.',
    services: [
      ferro('up-ferro', A, { row: 3, date: '2025-12-01', rep: '690000002' }),
      svc('up-oral', C, { row: 4, date: '2025-12-02', sheet: 'ทันตกรรมในเขต', detail: '30008 ตรวจสุขภาพช่องปาก', rep: '690000003' }),
    ],
    stm: [stm('up-stm0', C, { date: '2025-12-02', rep: '690000003', tran: '710003', pp: 0 })],
    expect: { status: { 'up-ferro': 'unpaid', 'up-oral': 'evidence-only' }, exceptionTypes: { 'up-ferro': 'unpaid' } },
  },
  {
    id: 'partial',
    note: 'ANC care with REP; the Statement pays 300 of the 360 rate (one preferred service, no residual).',
    services: [anc('pa-anc', A, { row: 5, date: '2026-01-12', rep: '690000004' })],
    stm: [stm('pa-stm', A, { date: '2026-01-12', rep: '690000004', tran: '710004', pp: 300 })],
    expect: { status: { 'pa-anc': 'partial' }, path: { 'pa-anc': 'partial-explained' }, exceptionTypes: { 'pa-anc': 'partial' } },
  },
  {
    id: 'basket-implant-2500',
    note: 'One registry row records an implant and an Off Norplan: split into 2,150 + 350, then the 2,500 validated basket.',
    services: [svc('bi-fp', B, {
      row: 6, date: '2025-10-20', sheet: 'วางแผนครอบครัว', detail: 'FP002 NOR plant (Implanon), Off Norplan', rep: '690000005', amount: 2500,
    })],
    stm: [stm('bi-stm', B, { date: '2025-10-20', rep: '690000005', tran: '710005', pp: 2500 })],
    expect: {
      status: { 'bi-fp>FP002': 'paid', 'bi-fp>FP002_2': 'paid' },
      path: { 'bi-fp>FP002': 'validated-basket/BASKET_FP_IMPLANT_REMOVE_2500', 'bi-fp>FP002_2': 'validated-basket/BASKET_FP_IMPLANT_REMOVE_2500' },
    },
  },
  {
    id: 'basket-crossdate-375',
    note: 'Single-hormone pills on one day and Triferdine 15 days later, no REP in the registry; one Statement of 375 = 80×3 + 135.',
    services: [
      singlePill('bc-pill', B, { row: 7, date: '2026-01-05' }),
      svc('bc-trif', B, { row: 8, date: '2026-01-20', sheet: 'Triferdine', type: 'Triferdine / ยาเสริมหลังคลอด', detail: '30016 ค่ายา Triferdine' }),
    ],
    stm: [stm('bc-stm', B, { date: '2026-01-20', rep: '690000006', tran: '710006', pp: 375 })],
    expect: {
      status: { 'bc-pill': 'paid', 'bc-trif': 'paid' },
      path: { 'bc-pill': 'validated-cross-date-basket/BASKET_FP_SINGLE3_TRIFERDINE_375', 'bc-trif': 'validated-cross-date-basket/BASKET_FP_SINGLE3_TRIFERDINE_375' },
    },
  },
  {
    id: 'composite-anc-1435',
    note: 'ANC core visit (30014 + 30012 + 30010 + 30011). The ultrasound tab names the service only in its title, so the rules read that row as ANC care, the validated basket finds no ultrasound and the 1,435 composite package splits the Statement.',
    services: [
      svc('ca-preg', C, { row: 9, date: '2026-03-03', sheet: 'ทดสอบการตั้งครรภ์', detail: '30014 ตรวจปัสสาวะทดสอบการตั้งครรภ์', rep: '690000007' }),
      svc('ca-lab1', C, { row: 10, date: '2026-03-03', sheet: 'ฝากครรภ์', detail: '30012 แล็บ1', rep: '690000007' }),
      svc('ca-us', C, { row: 11, date: '2026-03-03', sheet: 'อัลตราซาวน์ฝากครรภ์', type: 'ฝากครรภ์', detail: 'U/S', rep: '690000007' }),
      anc('ca-anc', C, { row: 12, date: '2026-03-03', rep: '690000007' }),
    ],
    stm: [stm('ca-stm', C, { date: '2026-03-03', rep: '690000007', tran: '710007', pp: 1435 })],
    expect: {
      status: { 'ca-preg': 'paid', 'ca-lab1': 'paid', 'ca-us': 'paid', 'ca-anc': 'paid' },
      path: { 'ca-preg': 'bundle-split/ANC_CORE_1435', 'ca-lab1': 'bundle-split/ANC_CORE_1435', 'ca-us': 'bundle-split/ANC_CORE_1435', 'ca-anc': 'bundle-split/ANC_CORE_1435' },
    },
  },
  {
    id: 'repeatable-pills',
    note: 'Combined pill (40 a pack) with REP; the Statement pays 120 = 3 packs (repeatable-quantity basket).',
    services: [svc('rp-coc', C, { row: 13, date: '2026-04-07', sheet: 'วางแผนครอบครัว', detail: 'FP003_1 PILL ANNA', rep: '690000008' })],
    stm: [stm('rp-stm', C, { date: '2026-04-07', rep: '690000008', tran: '710008', pp: 120 })],
    expect: { status: { 'rp-coc': 'paid' }, path: { 'rp-coc': 'validated-basket/REPEATABLE_QTY' } },
  },
  {
    id: 'rep-first',
    note: 'REP …09 holds ANC 360 + Ferrofolic 80 and its Statement row, dated two weeks later, pays 440: allocated by REP. REP …11 holds the same pair but pays 400: no subset is picked by amount, both stay rep-confirmed.',
    services: [
      anc('rf-anc', A, { row: 14, date: '2026-03-02', rep: '690000009' }),
      ferro('rf-ferro', A, { row: 15, date: '2026-03-02', rep: '690000009' }),
      anc('rf-anc2', B, { row: 16, date: '2026-05-11', rep: '690000011' }),
      ferro('rf-ferro2', B, { row: 17, date: '2026-05-11', rep: '690000011' }),
    ],
    stm: [
      stm('rf-stm', A, { date: '2026-03-16', rep: '690000009', tran: '710009', pp: 440 }),
      stm('rf-stm2', B, { date: '2026-05-11', rep: '690000011', tran: '710011', pp: 400 }),
    ],
    expect: {
      status: { 'rf-anc': 'paid', 'rf-ferro': 'paid', 'rf-anc2': 'rep-confirmed', 'rf-ferro2': 'rep-confirmed' },
      path: { 'rf-anc': 'rep-aggregate', 'rf-ferro': 'rep-aggregate' },
      exceptionTypes: { 'rf-stm2': 'rep-confirmed' },
    },
  },
  {
    id: 'claimref-backfill',
    note: 'Ferrofolic has no REP/SEQ; ANC care on the same visit has both, so Ferrofolic borrows them (registry sibling before Statement) and the later Statement row of that REP pays both.',
    services: [
      anc('cb-anc', B, { row: 18, date: '2026-04-20', rep: '690000012', seq: '5012' }),
      ferro('cb-ferro', B, { row: 19, date: '2026-04-20' }),
    ],
    stm: [stm('cb-stm', B, { date: '2026-05-04', rep: '690000012', tran: '710012', pp: 440, seq: '5012' })],
    expect: { status: { 'cb-anc': 'paid', 'cb-ferro': 'paid' }, path: { 'cb-anc': 'rep-aggregate', 'cb-ferro': 'rep-aggregate' } },
  },
  {
    id: 'ambiguous',
    note: 'PNC 150 + one pack of pills 80 on the visit, Statement 390: no rule explains it and the services are too small to be its REP evidence.',
    services: AMBIGUOUS_SERVICES,
    stm: AMBIGUOUS_STM,
    expect: { status: { 'am-pnc': 'ambiguous', 'am-pill': 'ambiguous' }, exceptionTypes: { 'am-stm': 'ambiguous' } },
  },
  {
    id: 'statement-unmatched',
    note: 'A paid Statement row for a patient with no registry row.',
    services: [],
    stm: [stm('su-stm', C, { date: '2026-06-15', rep: '690000013', tran: '710013', pp: 360 })],
    expect: { exceptionTypes: { 'su-stm': 'statement-unmatched' } },
  },
  {
    id: 'residual',
    note: 'Ferrofolic 80 with REP; the Statement of that REP pays 100: 80 is explained, 20 is residual.',
    services: [ferro('rs-ferro', C, { row: 20, date: '2026-07-08', rep: '690000014' })],
    stm: [stm('rs-stm', C, { date: '2026-07-08', rep: '690000014', tran: '710014', pp: 100 })],
    expect: { status: { 'rs-ferro': 'paid' }, path: { 'rs-ferro': 'partial-explained' }, exceptionTypes: { 'rs-stm': 'residual' } },
  },
  {
    id: 'human-verified',
    note: 'The ambiguous rows plus a verified decision: PNC 150 + pills 240 (3 packs) = 390. Keys are the legacy humanStatementId / humanServiceKey of these rows.',
    services: AMBIGUOUS_SERVICES,
    stm: AMBIGUOUS_STM,
    // Shape read at 5072–5267: { [humanStatementId(am-stm)]: decision }, allocations keyed by humanServiceKey(am-pnc / am-pill).
    ledger: {
      'STM-dkab4umwg2': {
        id: 'HVA-1', statementId: 'STM-dkab4umwg2', status: 'verified', ppPaid: 390,
        allocations: [{ serviceKey: 'SVC-ypme7gggdi', amount: 150 }, { serviceKey: 'SVC-uob1j8i3cd', amount: 240 }],
        excludedServiceKeys: [], note: 'ตรวจเวชระเบียนแล้ว: จ่ายยาเม็ดคุมกำเนิด 3 แผง', verifiedBy: 'reviewer', verifiedAt: '2026-12-10T09:00:00+07:00',
      },
    },
    expect: { status: { 'am-pnc': 'paid', 'am-pill': 'paid' }, path: { 'am-pnc': 'human-verified', 'am-pill': 'human-verified' } },
  },
  {
    id: 'duplicates',
    note: 'The same ANC visit copied into two registry rows and the same Statement row read twice: one service, paid once.',
    services: [
      anc('du-anc', A, { row: 21, date: '2026-08-03', rep: '690000015' }),
      anc('du-anc-copy', A, { row: 22, date: '2026-08-03', rep: '690000015' }),
    ],
    stm: [
      stm('du-stm', A, { date: '2026-08-03', rep: '690000015', tran: '710015', pp: 360 }),
      stm('du-stm-copy', A, { date: '2026-08-03', rep: '690000015', tran: '710015', pp: 360, sheet: 'REP (2)' }),
    ],
    expect: { status: { 'du-anc': 'paid' }, path: { 'du-anc': 'rep-exact' } },
  },
  {
    id: 'price-mismatch',
    note: 'HBsAg screening charged 70 in the registry; PPFS69 pays 50 and the Statement pays 50: paid, but the price needs review.',
    services: [svc('pm-hbs', A, { row: 23, date: '2026-09-14', sheet: 'HepB', type: 'ไวรัสตับอักเสบบี', detail: 'ค่าบริการตรวจด้วย HBsAg', rep: '690000016', amount: 70 })],
    stm: [stm('pm-stm', A, { date: '2026-09-14', rep: '690000016', tran: '710016', pp: 50 })],
    expect: { status: { 'pm-hbs': 'paid' }, path: { 'pm-hbs': 'rep-exact' }, exceptionTypes: { 'pm-hbs': 'price-mismatch' } },
  },
];
