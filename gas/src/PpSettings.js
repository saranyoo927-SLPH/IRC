// PP Claim settings actions (admin only): price table, rule health, sync log, patterns and stale verifications.
// Names, CIDs and HNs never reach AUDIT or an error message.

function ppSetFy_(v) {
  const n = typeof v === 'string' && /^\d{4}$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 2500 || n > 2700) throw apiError_('INVALID_INPUT', 'ปีงบไม่ถูกต้อง');
  return n;
}

function ppSetPriceRow_(fy, r, username, now) {
  return {
    fy: fy, code: r.code, category: r.category || '', name: r.name, rate: String(r.rate), unit: r.unit || '',
    source: r.source || '', evidence: r.evidence || '', updated_at: now, updated_by: username,
  };
}

function ppSettingsGet_(params, ctx, svc) {
  const fy = ppSetFy_(params && params.fy);
  const settings = ppSettings_(svc);
  const prices = ppPricesOf_(svc, fy);
  const bound = ppBindRules_(prices);
  const pp = svc.store('pp');
  let refSummary = null;
  let unknownLabels = [];
  let ktbUnmapped = [];
  const active = ppActiveOf_(settings, fy);
  if (active) {
    try {
      const agg = svc.store('pp:raw').read('AGG_' + fy + '_' + active.slot);
      const row = agg.filter(function (r) { return r.kind === 'refs'; })[0];
      refSummary = row ? JSON.parse(row.value_json) : null;
      const criteria = ppAggOf_(agg, 'criteria', null);
      unknownLabels = criteria && Array.isArray(criteria.unknown) ? criteria.unknown : [];
      const ktb = ppAggOf_(agg, 'ktb', null);
      ktbUnmapped = ktb && Array.isArray(ktb.unmapped) ? ktb.unmapped : [];
    } catch (e) { refSummary = null; }
  }
  const data = ppDataOf_(settings, fy);
  const have = {};
  prices.forEach(function (p) { have[p.code] = true; });
  const counted = ppCountedOf_(settings, fy);
  const promoted = {};
  pp.read('PATTERNS').forEach(function (r) { if (String(r.fy) === String(fy)) promoted[r.pattern_id] = true; });
  const promotable = ppPatternCandidates_(svc, fy)
    .filter(function (c) { return c.count >= CONFIG.PP_PATTERN_MIN_CASES && !promoted[c.patternId]; })
    .map(function (c) { return { patternId: c.patternId, count: c.count }; });
  const prevHas = ppPricesOf_(svc, fy - 1).length > 0;
  // IMPORTS and KTB_MAP came with the HOSxP import (PR #61): until setup() has made them the page still opens, says so,
  // and lists neither.
  const importsSheet = ppSheetRowsOrNone_(svc, 'IMPORTS');
  const ktbSheet = ppSheetRowsOrNone_(svc, 'KTB_MAP');
  return {
    setupNeeded: importsSheet.missing || ktbSheet.missing,
    fy: fy,
    data: {
      visitsN: data.visitsN, stmN: data.stmN,
      months: Object.keys(data.months).sort().map(function (m) { return { month: m, visits: Number(data.months[m]) || 0 }; }),
      missingMonths: ppDataMissingMonths_(data, fy, svc.clock.today()),
      imports: ppImportsRows_(importsSheet.rows, fy, 10),
    },
    counted: PP_BH_KINDS_.map(function (k) { return { kind: k.kind, label: k.label, code: k.code, on: counted[k.kind], hasPrice: !!have[k.code] }; }),
    unknownLabels: unknownLabels,
    prices: prices.map(function (p) { return Object.assign({}, p, { limit: ppLimitText_(p.code) }); }),
    officialMissing: PP_PPFS_2569_.filter(function (r) { return !have[r.code]; }).map(function (r) { return { code: r.code, name: r.name, rate: r.rate }; }),
    ktbMap: {
      rows: ktbSheet.rows.map(function (r) { return { item: r.item, code: r.ppfs_code, active: r.active !== 'N', inPrices: !!have[r.ppfs_code] }; }),
      unmapped: ktbUnmapped,
    },
    canCopyFrom: !prices.length && prevHas ? fy - 1 : null,
    ruleHealth: bound.disabled,
    basketTotals: bound.basket.map(function (b) { return { id: b.id, label: b.label, total: b.total }; }),
    compositeTotals: bound.composite.map(function (c) { return { id: c.id, label: c.label, total: c.total }; }),
    sync: {
      lastNightlyOn: settings['fy.' + fy + '.nightly_on'] || '',
      last: pp.read('SYNC_LOG').filter(function (r) { return String(r.fy) === String(fy); }).slice(-10).reverse(),
    },
    refSummary: refSummary,
    patterns: pp.read('PATTERNS').filter(function (r) { return String(r.fy) === String(fy); }),
    promotable: promotable,
    // stm_key / alloc_json hold HN and CID: only the id, who/when, the note and the line count leave the backend.
    staleVerifications: pp.read('VERIFY').filter(function (r) { return String(r.fy) === String(fy) && r.status === 'stale'; }).map(function (r) {
      let lines = 0;
      try { const a = JSON.parse(r.alloc_json || '[]'); lines = Array.isArray(a) ? a.length : 0; } catch (e) { lines = 0; }
      return { verifyId: r.verify_id, at: r.at || '', by: r.by || '', note: r.note || '', lines: lines };
    }),
  };
}

function ppPricesSave_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  if (!Array.isArray(p.rows) || p.rows.length > 500) throw apiError_('INVALID_INPUT', 'รายการราคาไม่ถูกต้อง');
  const seen = new Set();
  const username = ctx.user.username;
  const rows = p.rows.map(function (r) {
    if (!r || typeof r !== 'object') throw apiError_('INVALID_INPUT', 'รายการราคาไม่ถูกต้อง');
    const name = typeof r.name === 'string' ? r.name.trim() : '';
    if (!name) throw apiError_('INVALID_INPUT', 'ชื่อรายการราคาต้องไม่ว่าง');
    const rate = typeof r.rate === 'number' ? r.rate : (typeof r.rate === 'string' && r.rate.trim() !== '' ? Number(r.rate) : NaN);
    if (!isFinite(rate) || rate < 0) throw apiError_('INVALID_INPUT', 'อัตราต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป');
    let code = typeof r.code === 'string' ? r.code.trim() : '';
    if (!code) code = 'P-' + svc.crypto.uuid().replace(/-/g, '').toLowerCase().slice(0, 8);
    if (!/^[A-Za-z0-9._-]{1,40}$/.test(code)) throw apiError_('INVALID_INPUT', 'รหัสราคาไม่ถูกต้อง');
    if (seen.has(code)) throw apiError_('INVALID_INPUT', 'รหัสราคาซ้ำ');
    seen.add(code);
    const text = function (v) { return typeof v === 'string' ? v.trim().slice(0, 300) : ''; };
    return { code: code, category: text(r.category), name: name.slice(0, 200), rate: rate, unit: text(r.unit), source: text(r.source), evidence: text(r.evidence) };
  });
  return svc.lock.withLock(function () {
    const store = svc.store('pp');
    const now = svc.clock.nowIso();
    const kept = store.read('PRICES').filter(function (r) { return String(r.fy) !== String(fy); });
    store.writeAll('PRICES', kept.concat(rows.map(function (r) { return ppSetPriceRow_(fy, r, username, now); })));
    audit_(svc, ctx, 'pp.prices.save', 'pp', String(fy), { fy: fy, rows: rows.length });
    return { fy: fy, prices: ppPricesOf_(svc, fy) };
  });
}

function ppPricesCopyFrom_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  const fromFy = ppSetFy_(p.fromFy);
  if (fromFy === fy) throw apiError_('INVALID_INPUT', 'ปีงบต้นทางต้องต่างจากปีงบปลายทาง');
  const username = ctx.user.username;
  return svc.lock.withLock(function () {
    if (ppPricesOf_(svc, fy).length) throw apiError_('CONFLICT', 'ปีงบนี้มีตารางราคาอยู่แล้ว');
    const src = ppPricesOf_(svc, fromFy);
    if (!src.length) throw apiError_('INVALID_INPUT', 'ปีงบต้นทางไม่มีตารางราคา');
    const now = svc.clock.nowIso();
    svc.store('pp').append('PRICES', src.map(function (r) { return ppSetPriceRow_(fy, r, username, now); }));
    audit_(svc, ctx, 'pp.prices.copy', 'pp', String(fy), { fy: fy, fromFy: fromFy, rows: src.length });
    return { fy: fy, prices: ppPricesOf_(svc, fy) };
  });
}

// pp.counted.save {fy, counted:{[kind]: boolean}}: the switches of which BH kinds count toward the registry. Kinds left out
// keep their current value, so the saved map always lists every kind.
function ppCountedSave_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  if (!p.counted || typeof p.counted !== 'object' || Array.isArray(p.counted)) throw apiError_('INVALID_INPUT', 'ค่าที่นับไม่ถูกต้อง');
  const known = {};
  PP_BH_KINDS_.forEach(function (k) { known[k.kind] = true; });
  Object.keys(p.counted).forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(known, k)) throw apiError_('INVALID_INPUT', 'ไม่รู้จักชนิดรายการ');
    if (typeof p.counted[k] !== 'boolean') throw apiError_('INVALID_INPUT', 'ค่าที่นับไม่ถูกต้อง');
  });
  // Read and written under one lock: two saves at once each keep the other's switches.
  const next = svc.lock.withLock(function () {
    const n = ppCountedOf_(ppSettings_(svc), fy);
    Object.keys(p.counted).forEach(function (k) { n[k] = p.counted[k]; });
    ppSetSettings_(svc, { ['fy.' + fy + '.counted']: JSON.stringify(n) }, ctx.user.username);
    return n;
  });
  const kinds = PP_BH_KINDS_.map(function (k) { return k.kind; });
  audit_(svc, ctx, 'pp.counted', 'pp', String(fy), {
    fy: fy,
    on: kinds.filter(function (k) { return next[k]; }),
    off: kinds.filter(function (k) { return !next[k]; }),
  });
  return { fy: fy, counted: next };
}

// pp.prices.addOfficial {fy, codes:[1..20]}: adds official PPFS rows (removed codes too) the FY does not price yet.
function ppPricesAddOfficial_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  if (!Array.isArray(p.codes) || p.codes.length < 1 || p.codes.length > 20) throw apiError_('INVALID_INPUT', 'รายการรหัสไม่ถูกต้อง');
  const seen = new Set();
  p.codes.forEach(function (c) {
    if (typeof c !== 'string' || seen.has(c)) throw apiError_('INVALID_INPUT', 'รายการรหัสไม่ถูกต้อง');
    seen.add(c);
    if (!ppOfficialPriceRow_(c, fy)) throw apiError_('INVALID_INPUT', 'ไม่มีรหัสนี้ในตารางราคาทางการ');
  });
  const username = ctx.user.username;
  return svc.lock.withLock(function () {
    const have = {};
    ppPricesOf_(svc, fy).forEach(function (r) { have[r.code] = true; });
    p.codes.forEach(function (c) { if (have[c]) throw apiError_('INVALID_INPUT', 'มีรหัสนี้ในปีงบนี้แล้ว'); });
    const now = svc.clock.nowIso();
    svc.store('pp').append('PRICES', p.codes.map(function (c) { return ppSetPriceRow_(fy, ppOfficialPriceRow_(c, fy), username, now); }));
    audit_(svc, ctx, 'pp.prices', 'pp', String(fy), { fy: fy, added: p.codes.slice() });
    return { fy: fy, prices: ppPricesOf_(svc, fy) };
  });
}
