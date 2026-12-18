// Receivable register storage helpers: register parsing, version counter, settings, ids and pure value rules.

// A known register key (IPD, OPD_UC), else INVALID_INPUT.
function arParseReg_(v) {
  if (typeof v === 'string' && Object.prototype.hasOwnProperty.call(AR_REGISTERS, v)) return v;
  throw apiError_('INVALID_INPUT', 'ไม่พบทะเบียนนี้');
}

// 'IPD' | 'OPD': the rule a register follows (reg already passed arParseReg_).
function arRule_(reg) {
  return AR_REGISTERS[reg].rule;
}

function arStore_(svc, reg) {
  return svc.store('ar:' + reg);
}

function arVersion_(svc, reg) {
  return svc.props.get('AR_' + reg + '_VER') || '0';
}

// Called once per action that changes register data; summary caches key on this number.
function arBumpVersion_(svc, reg) {
  const next = String((parseInt(arVersion_(svc, reg), 10) || 0) + 1);
  svc.props.set('AR_' + reg + '_VER', next);
  return next;
}

// Register settings: SETTINGS rows laid over AR_SETTING_DEFAULTS; a blank value keeps the default.
function arRegSettings_(store) {
  const out = {};
  Object.keys(AR_SETTING_DEFAULTS).forEach(function (k) { out[k] = AR_SETTING_DEFAULTS[k]; });
  store.read('SETTINGS').forEach(function (r) {
    if (Object.prototype.hasOwnProperty.call(AR_SETTING_DEFAULTS, r.key) && r.value !== '' && r.value !== undefined) out[r.key] = r.value;
  });
  return out;
}

// Random case id: first 12 hex chars of a UUID.
function arNewCaseId_(svc) {
  return String(svc.crypto.uuid()).replace(/-/g, '').toLowerCase().slice(0, 12);
}

// Money to 2 decimals like Excel ROUND: half away from zero on the 15-significant-digit value (8.575 -> 8.58); never -0.
function arRound2_(n) {
  const x = Number(n);
  const r = Math.sign(x) * Math.round(Number((Math.abs(x) * 100).toPrecision(15))) / 100;
  return r === 0 ? 0 : r;
}

// Right name with inner whitespace collapsed and ends trimmed.
function arNormRight_(s) {
  return String(s === null || s === undefined ? '' : s).replace(/\s+/g, ' ').trim();
}

// Columns a template spec refers to, unique, sorted, joined by '|'. Untyped (IPD) spec: an, ref.col, comp, cr. Typed spec:
// type + ':' + every column name it holds (key included); its numbers and flags (amount.factor, ref.fixed …) are not columns.
function arTemplateSignature_(spec) {
  const cols = [];
  if (spec.type) {
    const walk = function (v) {
      if (typeof v === 'string') cols.push(v);
      else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { walk(v[k]); });
    };
    Object.keys(spec).forEach(function (k) { if (k !== 'type') walk(spec[k]); });
    return spec.type + ':' + cols.filter(function (c, i) { return cols.indexOf(c) === i; }).sort().join('|');
  }
  if (spec.an) cols.push(spec.an);
  if (spec.ref && spec.ref.col) cols.push(spec.ref.col);
  (spec.comp || []).forEach(function (c) { cols.push(c); });
  (spec.cr || []).forEach(function (c) { cols.push(c); });
  return cols.filter(function (c, i) { return cols.indexOf(c) === i; }).sort().join('|');
}

// Seed rows for a fresh register spreadsheet (pure: no Google calls).
function arSetupRows_(reg) {
  if (arRule_(reg) === 'OPD') {
    return {
      SETTINGS: [{ key: 'cr_right', value: AR_SETTING_DEFAULTS.cr_right, updated_at: '', updated_by: 'setup' }],
      TEMPLATES: [],
    };
  }
  return {
    SETTINGS: Object.keys(AR_SETTING_DEFAULTS).map(function (k) {
      return { key: k, value: AR_SETTING_DEFAULTS[k], updated_at: '', updated_by: 'setup' };
    }),
    TEMPLATES: AR_TEMPLATE_SEED.map(function (t) {
      return { name: t.name, payer: t.payer, signature: arTemplateSignature_(t.spec), spec: JSON.stringify(t.spec), updated_at: '', updated_by: 'setup' };
    }),
  };
}
