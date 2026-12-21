// Readers for the legacy register workbook: MAPPING sheet and the "ทะเบียนคุมลูกหนี้" sheet (one-time migration).
import { normText, toYmd, toNum, round2, findHeaderRow } from './util.js';

const REG_SHEET = 'ทะเบียนคุมลูกหนี้';
const DUE_HEAD = 'ภาระหนี้ รอชำระ';
const CR_KEY = /^(\S+)\s+\d{1,2}\/\d{1,2}\/\d{4}$/;
const CR_SPLIT_KEY = /^(\S+)\s+\d{1,2}\/\d{1,2}\/\d{4}-(\d+)$/;
const SPLIT_KEY = /^(\S+)-(\d+)$/;
const WAIT_REP = /รอ\s*REP/;
// 0-based columns: A key, B HN, C name, D admit, E disch, F right, G gross, H adj, I due, J ref, K comp, N net, P date, Q receipt, R received, T outstanding, Y group
const C = { key: 0, hn: 1, name: 2, admit: 3, disch: 4, right: 5, g: 6, h: 7, i: 8, j: 9, k: 10, n: 13, p: 15, q: 16, r: 17, t: 19, y: 24 };

function findSheet(model, wanted) {
  const name = model.sheetNames.find((n) => normText(n).toLowerCase() === wanted.toLowerCase());
  return name === undefined ? null : model.sheets[name];
}

// The right-name heading of the MAPPING sheet: IPD 'ชื่อสิทธิ HOSxP'; the OPD workbook heads it 'ชื่อสิทธิ' (either is read,
// 'ชื่อสิทธิ HOSxP' first).
const RIGHT_HEADS = { IPD: ['ชื่อสิทธิ HOSxP'], OPD: ['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิ'] };

export function parseMapping(model, { rule = 'IPD' } = {}) {
  const sheet = findSheet(model, 'MAPPING');
  if (!sheet) return { error: 'ไม่พบแผ่น MAPPING ในไฟล์' };
  const rows = sheet.rows || [];
  let heads = [], hr = -1;
  for (const right of RIGHT_HEADS[rule] || RIGHT_HEADS.IPD) {
    heads = [right, 'ชื่อสิทธิการเงิน', `ลูกหนี้ ${rule}`, `รายรับ ${rule}`];
    hr = findHeaderRow(rows, heads);
    if (hr >= 0) break;
  }
  if (hr < 0) return { error: 'แผ่น MAPPING ไม่มีหัวคอลัมน์ที่ต้องใช้' };
  const idx = heads.map((h) => (rows[hr] || []).map(normText).indexOf(h));
  const out = [];
  const seen = new Map();
  let duplicates = 0, conflicts = 0;
  for (let r = hr + 1; r < rows.length; r++) {
    const [right_name, group, ar_account, rev_account] = idx.map((c) => normText((rows[r] || [])[c]));
    if (!right_name) continue;
    // the legacy VLOOKUP(F, MAPPING!A:B, 2, FALSE) takes the first match, so the first row of a right name wins
    const kept = seen.get(right_name);
    if (kept) {
      duplicates++;
      if (kept.group !== group || kept.ar_account !== ar_account || kept.rev_account !== rev_account) conflicts++;
      continue;
    }
    const row = { right_name, group, ar_account, rev_account };
    seen.set(right_name, row);
    out.push(row);
  }
  return { rows: out, duplicates, conflicts };
}

export function parseRegister(model, { crRight = '', prbRight = '' } = {}) {
  const sheet = findSheet(model, REG_SHEET);
  if (!sheet) return { error: `ไม่พบแผ่น "${REG_SHEET}" ในไฟล์` };
  const rows = sheet.rows || [];
  let hr = -1;
  for (let r = 0; r < Math.min(rows.length, 15); r++) if (normText((rows[r] || [])[C.i]) === DUE_HEAD) { hr = r; break; }
  if (hr < 0) return { error: `ไม่พบแถวหัวที่มี "${DUE_HEAD}" ในคอลัมน์ I` };
  const prb = normText(prbRight);
  const crr = normText(crRight);
  const used = new Set();
  let renamed = 0;
  const nextKey = (an) => { for (let n = 1; ; n++) if (!used.has(`${an}:${n}`)) return `${an}:${n}`; };
  const sheetTotals = {};
  const parsed = [];
  for (let r = hr + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const raw = normText(row[C.key]);
    if (!raw) continue;
    const right = normText(row[C.right]);
    let an = raw, kind = 'MAIN', key = raw, m;
    if ((m = raw.match(CR_SPLIT_KEY))) {
      // 'AN  dd/mm/yyyy-n': a split of a CR row; kind follows F (CR right first, then PRB right, else EXTRA)
      an = m[1];
      if (crr && right === crr) { kind = 'CR'; key = `${an}:CR`; }
      else if (prb && right === prb) { kind = 'PRB'; key = `${an}:PRB`; }
      else { kind = 'EXTRA'; key = `${an}:${Number(m[2])}`; }
    } else if ((m = raw.match(CR_KEY))) { an = m[1]; kind = 'CR'; key = `${an}:CR`; }
    else if ((m = raw.match(SPLIT_KEY))) {
      an = m[1];
      if (prb && right === prb) { kind = 'PRB'; key = `${an}:PRB`; } else { kind = 'EXTRA'; key = `${an}:${Number(m[2])}`; }
    }
    if (used.has(key)) { key = nextKey(an); renamed++; }
    used.add(key);
    const ref = normText(row[C.j]);
    const refs = ref && !WAIT_REP.test(ref) ? ref : '';
    parsed.push({
      key, an, hn: normText(row[C.hn]), name: normText(row[C.name]), admit_date: toYmd(row[C.admit]), disch_date: toYmd(row[C.disch]),
      right_name: right, origin_right: right, kind,
      setup_amount: toNum(row[C.g]) || 0, gross_amount: '', adj_amount: toNum(row[C.h]) || 0,
      comp: refs ? toNum(row[C.k]) || 0 : 0, refs, received_date: toYmd(row[C.p]), receipt_no: normText(row[C.q]),
    });
    const g = normText(row[C.y]);
    const t = sheetTotals[g] || (sheetTotals[g] = { n: 0, due: 0, comp: 0, net: 0, received: 0, outstanding: 0 });
    t.n++;
    t.due += toNum(row[C.i]) || 0; t.comp += toNum(row[C.k]) || 0; t.net += toNum(row[C.n]) || 0;
    t.received += toNum(row[C.r]) || 0; t.outstanding += toNum(row[C.t]) || 0;
  }
  for (const t of Object.values(sheetTotals)) for (const k of ['due', 'comp', 'net', 'received', 'outstanding']) t[k] = round2(t[k]);

  // Fold per AN. Ruling R7: a PRB row folds into its MAIN like a split (MAIN.setup += G, MAIN.adj -= G), so the
  // MAIN's due is unchanged. MAIN.gross = own G + CR G + PRB G; EXTRA never enters it. Other kinds keep own G/H.
  const mains = new Map();
  for (const p of parsed) if (p.kind === 'MAIN' && p.key === p.an) mains.set(p.an, p);
  const own = new Map(parsed.map((p) => [p, { g: p.setup_amount }]));
  for (const p of parsed) {
    const main = mains.get(p.an);
    if (!main || p === main) continue;
    p.origin_right = main.right_name;
  }
  for (const main of mains.values()) {
    let gross = own.get(main).g, prbSum = 0;
    for (const p of parsed) {
      if (p.an !== main.an || p === main) continue;
      if (p.kind === 'CR') gross += own.get(p).g;
      else if (p.kind === 'PRB') { gross += own.get(p).g; prbSum += own.get(p).g; }
    }
    main.setup_amount = round2(own.get(main).g + prbSum);
    main.adj_amount = round2(main.adj_amount - prbSum);
    main.gross_amount = round2(gross);
  }
  for (const p of parsed) if (p.kind === 'MAIN' && p.gross_amount === '') p.gross_amount = p.setup_amount;
  return { rows: parsed, sheetTotals, renamed };
}
