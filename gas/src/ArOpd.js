// OPD registers (rule 'OPD', R2 spec 6.2–6.7). The browser keys a visit as HN|YYYY-MM-DD|HHMM (AR_VISIT_RE) in place of
// an AN; every staged row carries the key its case lands on as `base`, so the SETUP, REP and MIGRATE plans key on r.base
// under both rules. Also the typed column templates (spec.type REP, SETUP, CR, MIGRATE) an OPD register keeps.
// Errors name a bad row only as "แถวที่ n": no HN, VN or key in any message.

const AR_OPD_KEY_MAX = 40;
const AR_TEMPLATE_TYPES = ['REP', 'SETUP', 'CR', 'MIGRATE'];
const AR_CR_FACTOR_MAX = 100000;
const AR_AMBIGUOUS_MAX = 100;
// Column-name fields of the SETUP, CR and MIGRATE specs, in stored order; a trailing '?' marks one that may be left out.
const AR_TEMPLATE_FIELDS = {
  SETUP: ['vn?', 'name?', 'right'],
  CR: [],
  MIGRATE: ['vn?', 'name?', 'right', 'setup', 'adj?', 'ref?', 'comp?', 'received?', 'receipt?', 'due?', 'net?', 'paidAmt?', 'outstanding?'],
};

// ---- rows ----

// The visit fields of an OPD SETUP or MIGRATE row: { an: VN (≤ 20, may be blank), hn, name, admit_date, disch_date }, both
// dates the service date. base must be a visit key (AR_VISIT_RE) of the row's own HN and service date.
function arOpdVisitFields_(src, base, i) {
  if (!AR_VISIT_RE.test(base)) throw arRowError_('คีย์ไม่ถูกต้อง', i);
  const hn = arRowText_(src.hn, 20, 'HN ไม่ถูกต้อง', i);
  const date = arRowDate_(src.service_date, 'วันที่รับบริการไม่ถูกต้อง', i);
  const part = base.split('|');
  if (part[0] !== hn || part[1] !== date) throw arRowError_('คีย์ไม่ตรงกับ HN หรือวันที่', i);
  return {
    an: arRowText_(src.vn, 20, 'VN ไม่ถูกต้อง', i), hn: hn, name: arRowText_(src.name, 120, 'ชื่อยาวเกินไป', i),
    admit_date: date, disch_date: date,
  };
}

// SETUP { key (a visit key, no ':' part), vn, hn, name, service_date, … } → { base: key, an: VN, hn, name, admit_date,
// disch_date }; arSetupValidate_ adds the money fields.
function arOpdSetupFields_(src, i) {
  const key = arRowText_(src.key, AR_OPD_KEY_MAX, 'คีย์ไม่ถูกต้อง', i);
  return Object.assign({ base: key }, arOpdVisitFields_(src, key, i));
}

// MIGRATE { key (≤ 40; its base a visit key of the row's HN and service date; tail CR or 1–4 digits, never PRB), kind
// (no PRB in OPD), vn, hn, name, service_date, … } → { key, base, an: VN, hn, name, admit_date, disch_date }.
function arOpdMigrateFields_(src, i) {
  const key = arRowText_(src.key, AR_OPD_KEY_MAX, 'คีย์ไม่ถูกต้อง', i);
  const base = arBaseOf_(key);
  const need = arMigrateKeyKind_(key, base);
  if (need === null || need === 'PRB') throw arRowError_('คีย์ไม่ถูกต้อง', i);
  if (AR_KINDS.indexOf(src.kind) === -1 || src.kind === 'PRB') throw arRowError_('ชนิดรายการไม่ถูกต้อง', i);
  if (need !== '' && need !== src.kind) throw arRowError_('คีย์ไม่ตรงกับชนิดรายการ', i);
  return Object.assign({ key: key, base: base }, arOpdVisitFields_(src, base, i));
}

// REP { key } (a visit key) → { base: key }; without a key, { hn, date } of a file with no times → { base: '', hn, date },
// the base found at preview and commit (arRepResolve_).
function arOpdRepFields_(src, i) {
  if (src.key !== undefined && src.key !== null) {
    const key = arRowText_(src.key, AR_OPD_KEY_MAX, 'คีย์ไม่ถูกต้อง', i);
    if (!AR_VISIT_RE.test(key)) throw arRowError_('คีย์ไม่ถูกต้อง', i);
    return { base: key };
  }
  const hn = arRowText_(src.hn, 20, 'HN ไม่ถูกต้อง', i);
  if (!AR_AN_RE.test(hn)) throw arRowError_('HN ไม่ถูกต้อง', i);
  const date = arRowDate_(src.date, 'วันที่รับบริการไม่ถูกต้อง', i);
  if (!date) throw arRowError_('วันที่รับบริการไม่ถูกต้อง', i);
  return { base: '', hn: hn, date: date };
}

// How a preview list names a case. IPD: its AN. OPD: 'HN YYYY-MM-DD HH:MM' from the visit key, or 'HN YYYY-MM-DD' for a
// REP row of a file without times (base '', hn and date given). The HN or AN shows in full only with view.hn.
function arPreviewId_(rule, base, fullId, hn, date) {
  if (rule !== 'OPD') return fullId ? base : maskHn_(base);
  let who = hn;
  let day = date;
  let time = '';
  if (base) {
    const part = base.split('|');
    who = part[0];
    day = part[1];
    time = ' ' + part[2].slice(0, 2) + ':' + part[2].slice(2);
  }
  return (fullId ? who : maskHn_(who)) + ' ' + day + time;
}

// ---- typed templates ----

function arTemplateBad_() {
  return apiError_('INVALID_INPUT', 'แม่แบบไม่ถูกต้อง');
}

function arTemplateObject_(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw arTemplateBad_();
  return v;
}

// key { hn, date, time? } | { hn, vn } | { col }: the columns a typed template keys its rows by.
function arTemplateKey_(v) {
  const has = Object.keys(arTemplateObject_(v)).sort().join(',');
  if (['date,hn', 'date,hn,time', 'hn,vn', 'col'].indexOf(has) === -1) throw arTemplateBad_();
  const out = {};
  ['hn', 'date', 'time', 'vn', 'col'].forEach(function (k) {
    if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = arTemplateText_(v[k]);
  });
  return out;
}

// SETUP amount: { col } (the debt column) | { cost, discount?, paid? } (debt = cost − discount − paid).
function arSetupAmountSpec_(v) {
  const keys = Object.keys(arTemplateObject_(v));
  if (keys.length === 1 && keys[0] === 'col') return { col: arTemplateText_(v.col) };
  if (keys.indexOf('cost') === -1 || keys.some(function (k) { return ['cost', 'discount', 'paid'].indexOf(k) === -1; })) throw arTemplateBad_();
  const out = { cost: arTemplateText_(v.cost) };
  if (keys.indexOf('discount') !== -1) out.discount = arTemplateText_(v.discount);
  if (keys.indexOf('paid') !== -1) out.paid = arTemplateText_(v.paid);
  return out;
}

// CR amount: { col, factor } (column × factor, 0 < factor ≤ 100000) | { fixed } (a positive amount per row, 2 decimals).
function arCrAmountSpec_(v) {
  const has = Object.keys(arTemplateObject_(v)).sort().join(',');
  const num = function (x) { return typeof x === 'number' && isFinite(x); };
  if (has === 'col,factor' && num(v.factor) && v.factor > 0 && v.factor <= AR_CR_FACTOR_MAX) {
    return { col: arTemplateText_(v.col), factor: v.factor };
  }
  if (has === 'fixed' && num(v.fixed) && arRound2_(v.fixed) > 0) return { fixed: arRound2_(v.fixed) };
  throw arTemplateBad_();
}

// The canonical typed spec an OPD register keeps, else INVALID_INPUT 'แม่แบบไม่ถูกต้อง' (an untyped spec included):
//   REP     { type, key, ref, comp, cr }            ref, comp and cr as in the IPD spec
//   SETUP   { type, key, vn?, name?, right, amount }
//   CR      { type, key, amount }
//   MIGRATE { type, key, vn?, name?, right, setup, adj?, ref?, comp?, received?, receipt?, due?, net?, paidAmt?, outstanding? }
// Every column name passes arTemplateText_; a field not listed for the type is refused.
function arOpdTemplateSpec_(spec) {
  if (AR_TEMPLATE_TYPES.indexOf(arTemplateObject_(spec).type) === -1) throw arTemplateBad_();
  const type = spec.type;
  const out = { type: type, key: arTemplateKey_(spec.key) };
  let allowed = ['type', 'key'];
  if (type === 'REP') {
    allowed = allowed.concat(['ref', 'comp', 'cr']);
    out.ref = arTemplateRef_(spec.ref);
    out.comp = arTemplateCols_(spec.comp, 1);
    out.cr = arTemplateCols_(spec.cr === undefined ? [] : spec.cr, 0);
  } else {
    AR_TEMPLATE_FIELDS[type].forEach(function (f) {
      const k = f.replace('?', '');
      allowed.push(k);
      if (k !== f && !Object.prototype.hasOwnProperty.call(spec, k)) return;
      out[k] = arTemplateText_(spec[k]);
    });
    if (type !== 'MIGRATE') {
      allowed.push('amount');
      out.amount = type === 'SETUP' ? arSetupAmountSpec_(spec.amount) : arCrAmountSpec_(spec.amount);
    }
  }
  Object.keys(spec).forEach(function (k) { if (allowed.indexOf(k) === -1) throw arTemplateBad_(); });
  return out;
}
