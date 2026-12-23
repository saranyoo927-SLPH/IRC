// Synthetic PP Claim data for scripts/pp-bench.mjs and the engine equivalence test.
// A fixed-seed generator, so every run sees the same rows: HNs start with 99, ID numbers have 9 digits, no names.
// ppBenchData({ patients, services, statements, seed }) -> { services: ServiceRow[] (with _key), statements: StatementRow[] }

// mulberry32: small fixed-seed generator.
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Registry tabs and items as the hospital names them, with the PPFS 2569 rate each one is paid.
const CATALOG = [
  { sheet: 'ฝากครรภ์', detail: '30011 ค่าบริการดูแลการฝากครรภ์', rate: 360 },
  { sheet: 'ฝากครรภ์', detail: '30012 แล็บ1', rate: 600 },
  { sheet: 'ทดสอบการตั้งครรภ์', detail: '30014 ตรวจปัสสาวะทดสอบการตั้งครรภ์', rate: 75 },
  { sheet: 'ยาเม็ดเสริมธาตุเหล็ก', detail: '14001 Ferrofolic', rate: 80 },
  { sheet: 'วางแผนครอบครัว', detail: 'FP003_2 EXLUTON', rate: 80 },
  { sheet: 'วางแผนครอบครัว', detail: 'FP003_1 PILL ANNA', rate: 40 },
  { sheet: 'ตรวจหลังคลอด', detail: '30015 ค่าบริการตรวจหลังคลอด', rate: 150 },
  { sheet: 'Triferdine', type: 'Triferdine / ยาเสริมหลังคลอด', detail: '30016 ค่ายา Triferdine', rate: 135 },
  { sheet: 'HepB', type: 'ไวรัสตับอักเสบบี', detail: 'ค่าบริการตรวจด้วย HBsAg', rate: 50 },
  { sheet: 'ทันตกรรมในเขต', detail: '30008 ตรวจสุขภาพช่องปาก', rate: 0 },
];

const pad = (n, w) => String(n).padStart(w, '0');
const DAY0 = Date.UTC(2025, 9, 1);
const isoDay = (d) => new Date(DAY0 + d * 86400000).toISOString().slice(0, 10);

export function ppBenchData({ patients: nPatients = 3000, services: nServices = 30000, statements: nStatements = 60000, seed = 2569 } = {}) {
  const rand = prng(seed);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const chance = (p) => rand() < p;
  const people = Array.from({ length: nPatients }, (_, i) => ({ hn: '99' + pad(i + 1, 7), cid: '98' + pad(i + 1, 7), name: '' }));

  const svcRow = (row, p, date, item, rep, seq) => {
    const type = item.type || item.sheet, text = `${type} — ${item.detail}`;
    return {
      row, date, time: '', hn: p.hn, cid: p.cid, name: p.name, fund_sub: type, right_main: '', right_sub: '',
      rep_ref: rep, seq, ppfs: text, items: [text], service_type: type, source_sheet: item.sheet,
      claim_expected: null, claim_reference: '', item_detail: item.detail, aux_service_text: '',
    };
  };
  let tran = 0;
  const stmRow = (p, date, rep, pp, seq) => {
    tran++;
    return {
      file: 'statement OP-UC 69', sheet: 'REP', type: 'normal', rep, tran: '7' + pad(tran, 6), hn: p.hn, cid: p.cid, name: p.name,
      date, maininscl: 'UCS', pp_paid: pp, pp_col_index: 34, pp_col_excel: 'AI', pp_source: 'AI', total_paid: pp, source: '', seq,
    };
  };

  // Visits of 1–3 services. Most visits carry a REP; some rows of a visit leave it blank (same-visit backfill).
  // Each visit's Statement: full pay, a later date, part pay, over pay, or none at all.
  const services = [], statements = [];
  let repN = 0;
  while (services.length < nServices) {
    const p = pick(people), day = Math.floor(rand() * 365), date = isoDay(day);
    const size = Math.min(nServices - services.length, 1 + Math.floor(rand() * 3));
    const hasRep = chance(0.75), rep = hasRep ? '69' + pad(++repN, 7) : '', seq = hasRep && chance(0.3) ? '5' + pad(repN, 6) : '';
    const items = Array.from({ length: size }, () => pick(CATALOG));
    items.forEach((item) => services.push(svcRow(services.length + 2, p, date, item, hasRep && chance(0.9) ? rep : '', seq)));
    const total = items.reduce((a, x) => a + x.rate, 0);
    const r = rand();
    const stmRep = rep || '69' + pad(++repN, 7);
    const later = isoDay(Math.min(364, day + Math.floor(rand() * 20)));
    if (total <= 0) statements.push(stmRow(p, date, stmRep, 0, seq));
    else if (r < 0.55) statements.push(stmRow(p, date, stmRep, total, seq));
    else if (r < 0.65) statements.push(stmRow(p, later, stmRep, total, seq));
    else if (r < 0.75) statements.push(stmRow(p, date, stmRep, Math.max(1, total - pick([20, 40, 60])), seq));
    else if (r < 0.80) statements.push(stmRow(p, date, stmRep, total + pick([80, 150, 360]), seq));
  }
  // The rest of the Statement file: rows with no PP (other claims of the same people) and paid rows with no registry row.
  while (statements.length < nStatements) {
    const p = pick(people), date = isoDay(Math.floor(rand() * 365));
    if (chance(0.85)) statements.push(stmRow(p, date, '69' + pad(++repN, 7), 0, ''));
    else statements.push(stmRow(p, date, '69' + pad(++repN, 7), pick(CATALOG.filter((c) => c.rate > 0)).rate, ''));
  }

  // Task 9's service key rule: patient, date, time, claim reference, service, item, tab, plus '#n' for repeats.
  const seen = new Map();
  services.forEach((r) => {
    const base = [r.hn || 'C' + r.cid, r.date, r.time, r.claim_reference, r.service_type, r.item_detail, r.source_sheet].join('|');
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    r._key = n > 1 ? base + '#' + n : base;
  });
  return { services, statements };
}
