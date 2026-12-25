// PP Claim: reads the fields of one HOSxP OPD visit (BH labels, age, sex, Thai ID, disease codes). Pure functions.

// Kinds in the order of the price-code table (spec 8.1), then inject and fit (8.2), then the two child anemia services
// new in 2569 (criteria p.94), which HOSxP gives no label of their own (see PP_CHILD_MONTHS_).
const PP_BH_KINDS_ = [
  { kind: 'anc', label: 'ฝากครรภ์', code: 'PPFS-001', defaultOn: true, group: 'pregnancy' },
  { kind: 'lab1', label: 'Lab 1', code: 'PPFS-002', defaultOn: true, group: 'pregnancy' },
  { kind: 'lab2', label: 'Lab 2', code: 'PPFS-003', defaultOn: true, group: 'pregnancy' },
  { kind: 'us', label: 'อัลตราซาวน์', code: 'PPFS-004', defaultOn: true, group: 'pregnancy' },
  { kind: 'dental-exam', label: 'ตรวจฟัน', code: 'PPFS-005', defaultOn: true, group: 'pregnancy' },
  { kind: 'dental-clean', label: 'ขัดฟัน', code: 'PPFS-005', defaultOn: true, group: 'pregnancy' },
  { kind: 'pp-exam', label: 'ตรวจหลังคลอด', code: 'PPFS-027', defaultOn: true, group: 'delivery' },
  { kind: 'pp-drug', label: 'ยาหลังคลอด', code: 'PPFS-028', defaultOn: true, group: 'delivery' },
  { kind: 'preg-test', label: 'ทดสอบการตั้งครรภ์', code: 'PPFS-029', defaultOn: true },
  { kind: 'pill-comb', label: 'ยาเม็ดคุมฮอร์โมนรวม', code: 'PPFS-030', defaultOn: true },
  { kind: 'pill-prog', label: 'ยาเม็ดคุมฮอร์โมนเดี่ยว', code: 'PPFS-031', defaultOn: true },
  { kind: 'implant', label: 'ฝังยาคุม', code: 'PPFS-034', defaultOn: true },
  { kind: 'implant-remove', label: 'ถอดยาฝัง', code: 'PPFS-035', defaultOn: true },
  { kind: 'abortion', label: 'ยุติการตั้งครรภ์', code: 'PPFS-038', defaultOn: true, group: 'pregnancy' },
  { kind: 'fpg', label: 'FPG', code: 'PPFS-062', defaultOn: true },
  { kind: 'tchdl', label: 'TC/HDL', code: 'PPFS-063', defaultOn: true },
  { kind: 'cbc', label: 'CBC โลหิตจาง', code: 'PPFS-067', defaultOn: true },
  { kind: 'iron', label: 'ยาเม็ดเสริมธาตุเหล็ก', code: 'PPFS-068', defaultOn: true },
  { kind: 'brca', label: 'BRCA', code: 'PPFS-064', defaultOn: false },
  { kind: 'risk90004', label: 'คัดกรองปัจจัยเสี่ยง', code: null, defaultOn: false },
  { kind: 'cervical', label: 'มะเร็งปากมดลูก', code: null, defaultOn: false },
  { kind: 'inject', label: 'ยาฉีดคุมกำเนิด', code: 'PPFS-032', defaultOn: true },
  { kind: 'fit', label: 'FIT', code: 'PPFS-070', defaultOn: true },
  { kind: 'child-hb', label: 'ตรวจ Hb/Hct เด็ก', code: 'PPFS-080', defaultOn: true },
  { kind: 'child-iron', label: 'ยาน้ำเสริมธาตุเหล็กเด็ก', code: 'PPFS-081', defaultOn: true }
];

// Token in the last parenthesis group of a BH label -> kind. A trailing * on the token is a wildcard.
const PP_BH_TOKEN_KIND_ = [
  ['30011', 'anc'], ['30012', 'lab1'], ['30013', 'lab2'], ['30010', 'us'], ['30008', 'dental-exam'], ['30009', 'dental-clean'],
  ['30015', 'pp-exam'], ['30016', 'pp-drug'], ['30014', 'preg-test'], ['FP003_1', 'pill-comb'], ['FP003_2', 'pill-prog'],
  ['FP002', 'implant'], ['AB001*', 'abortion'], ['12003', 'fpg'], ['12004', 'tchdl'], ['13001', 'cbc'], ['14001', 'iron'],
  ['90004', 'risk90004'], ['1B004*', 'cervical'], ['1B005', 'cervical'], ['Z123', 'brca'], ['Z133', 'brca']
];

// HOSxP tags BH labels from diagnosis codes, not from the service given (ANC on every Z34 visit, a dental one too; Lab 1
// on every Z35 visit), so some kinds need evidence on the visit itself (owner 2026-12-24):
// - a kind of PP_BILL_ITEMS_ counts only when the visit's charges (the export's general-charges column) name it, and
//   such a charge without its label is an item of its own. web/js/import/pp-extract.js PP_BILL_PATTERNS sends the
//   charge names these match (a test pins them).
// - a kind of PP_CBC_KINDS_ counts only on a visit with a CBC lab: the first ANC visit's blood tests.
const PP_BILL_ITEMS_ = [{ kind: 'anc', re: /ฝากครรภ์/ }, { kind: 'preg-test', re: /ทดสอบการตั้งครรภ์/ }, { kind: 'iron', re: /ยาเม็ดเสริมธาตุเหล็ก/ }];
const PP_CBC_KINDS_ = ['lab1', 'us'];
const PP_CBC_LAB_RE_ = /\bCBC\b/i;
// A child's 14001 label (HOSxP tags it from dx Z13.0, as for an adult) is not service 18: with a CBC lab it is the
// Hb/Hct screening (child-hb), with an iron drug dispensed the iron syrup (child-iron), with neither no item (owner
// 2026-12-25). Child: an age under PP_CHILD_MONTHS_ months. The import keeps the drugs PP_IRON_DRUG_RE_ matches in
// fp_drugs (web/js/import/pp-extract.js PP_IRON_DRUG_PATTERN; a test pins it).
const PP_CHILD_MONTHS_ = 156;
// 'iron' starts a word (not Spironolactone); 'ferr' is not the chelators Desferrioxamine / Ferriprox.
const PP_IRON_DRUG_RE_ = /ferr(?!iox|iprox)|\biron|fer[- ]?in[- ]?sol|ธาตุเหล็ก/i;

const PP_FP_DRUGS_ = [{ kind: 'inject', re: /\bDMPA\b/i }, { kind: 'pill-comb', re: /\bANNA\b/i }, { kind: 'pill-prog', re: /\bEXLUTON\b/i }];
const PP_FP_CHARGE_RE_ = /ค่าฉีดคุมกำเนิด/;
const PP_PREG_LAB_RE_ = /pregnancy\s*test/i;
const PP_THAI_TRAD_RE_ = /แพทย์แผนไทย/;

// Splits on commas outside parentheses; trims; drops empties.
function ppSplitBh_(text) {
  const out = [];
  let depth = 0;
  let cur = '';
  const s = String(text == null ? '' : text);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(') depth++;
    else if (c === ')' && depth > 0) depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x);
}

function ppBhKind_(label) {
  const s = String(label == null ? '' : label);
  const groups = s.match(/\([^()]*\)/g);
  if (groups) {
    const tokens = groups[groups.length - 1].slice(1, -1).split(',').map((t) => t.trim());
    for (const [pat, kind] of PP_BH_TOKEN_KIND_) {
      const wild = pat.endsWith('*');
      const base = wild ? pat.slice(0, -1) : pat;
      if (tokens.some((t) => (wild ? t.indexOf(base) === 0 : t === base))) return kind;
    }
  }
  if (/BRCA/i.test(s)) return 'brca';
  if (/ถอดยาฝัง/.test(s)) return 'implant-remove';
  return null;
}

// Charge names → { kind: true } of the kinds of PP_BILL_ITEMS_ they name.
function ppBillKinds_(names) {
  const out = {};
  (names || []).forEach(function (n) {
    const s = String(n == null ? '' : n);
    PP_BILL_ITEMS_.forEach(function (b) { if (b.re.test(s)) out[b.kind] = true; });
  });
  return out;
}

// Whether a kind counts only with its charge (PP_BILL_ITEMS_).
function ppBillKind_(kind) {
  return PP_BILL_ITEMS_.some(function (b) { return b.kind === kind; });
}

// Whether a visit's lab names (the labs cell) have a CBC.
function ppHasCbc_(labs) {
  return PP_CBC_LAB_RE_.test(String(labs == null ? '' : labs));
}

function ppKindOf_(kind) {
  return PP_BH_KINDS_.find((k) => k.kind === kind) || null;
}

// The first kind that carries the code ('' when none does).
function ppKindOfCode_(code) {
  const k = PP_BH_KINDS_.find((e) => e.code && (e.code === code || (e.codes && e.codes.indexOf(code) >= 0)));
  return k ? k.kind : '';
}

// Years part of "yy-mm-dd".
function ppAgeYears_(text) {
  const m = /^\s*(\d+)\s*-/.exec(String(text == null ? '' : text));
  return m ? Number(m[1]) : null;
}

// Months of "yy-mm-dd" (years * 12 + months); null when the text does not start that way.
function ppAgeMonths_(text) {
  const m = /^\s*(\d+)\s*-\s*(\d+)/.exec(String(text == null ? '' : text));
  return m ? Number(m[1]) * 12 + Number(m[2]) : null;
}

function ppSexOf_(name) {
  const s = String(name == null ? '' : name).trim();
  if (/^(นางสาว|นาง|น\.ส\.|ด\.ญ\.|เด็กหญิง)/.test(s)) return 'F';
  if (/^(นาย|ด\.ช\.|เด็กชาย)/.test(s)) return 'M';
  return '';
}

function ppCid13_(cid) {
  const s = String(cid == null ? '' : cid).trim();
  return /^\d{13}$/.test(s) ? s : '';
}

// A 13-digit ID starting 0, 6 or 7 belongs to a person without Thai nationality.
function ppNonThaiCid_(cid) {
  const s = ppCid13_(cid);
  return s !== '' && /^[067]/.test(s);
}

// "Z12.1, z39.2" -> ['Z121','Z392'].
function ppCodes_(text) {
  return String(text == null ? '' : text).split(/[,;\s]+/).map((c) => c.replace(/\./g, '').trim().toUpperCase()).filter((c) => c);
}

function ppThaiDate_(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso == null ? '' : iso));
  if (!m) return '';
  const names = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return Number(m[3]) + ' ' + names[Number(m[2]) - 1] + ' ' + (Number(m[1]) + 543);
}

// Fiscal year (Buddhist era) of an ISO date: October starts the next year. 0 when the text is not an ISO date.
function ppFyOfDate_(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso == null ? '' : iso));
  if (!m) return 0;
  return Number(m[1]) + 543 + (Number(m[2]) >= 10 ? 1 : 0);
}
