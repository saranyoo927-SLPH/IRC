// PP Claim settings actions (admin only): source file lists, price table, source-file check, rule health.
// Sheet IDs, names, CIDs and HNs never reach AUDIT or an error message.

function ppSetFy_(v) {
  const n = typeof v === 'string' && /^\d{4}$/.test(v) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 2500 || n > 2700) throw apiError_('INVALID_INPUT', 'ปีงบไม่ถูกต้อง');
  return n;
}

// An ID or a URL holding /d/<id>; returns the id.
function ppParseSheetId_(text) {
  const s = typeof text === 'string' ? text.trim() : '';
  const m = /\/d\/([A-Za-z0-9_-]+)/.exec(s);
  const id = m ? m[1] : s;
  if (!/^[A-Za-z0-9_-]{20,}$/.test(id)) throw apiError_('INVALID_INPUT', 'ID ไฟล์ไม่ถูกต้อง');
  return id;
}

function ppSetIdList_(v) {
  if (!Array.isArray(v) || v.length > 50) throw apiError_('INVALID_INPUT', 'รายการไฟล์ไม่ถูกต้อง');
  const out = [];
  v.forEach(function (x) { const id = ppParseSheetId_(x); if (out.indexOf(id) === -1) out.push(id); });
  return out;
}

function ppSetIdsOf_(settings, fy, side) {
  try {
    const a = JSON.parse(settings['fy.' + fy + '.' + side + '_ids'] || '[]');
    return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string'; }) : [];
  } catch (e) { return []; }
}

// An FY is set up for a sync only when both sides list a file: a sync without Statement rows would put every
// service in the queue as unpaid. saveFiles still accepts an empty side, so an admin can save in steps.
function ppFyConfigured_(settings, fy) {
  return ppSetIdsOf_(settings, fy, 'service').length > 0 && ppSetIdsOf_(settings, fy, 'statement').length > 0;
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
  const files = { service: ppSetIdsOf_(settings, fy, 'service'), statement: ppSetIdsOf_(settings, fy, 'statement') };
  const neighborHints = [];
  [fy - 1, fy + 1].forEach(function (nfy) {
    ['service', 'statement'].forEach(function (side) {
      ppSetIdsOf_(settings, nfy, side).forEach(function (id) {
        if (files[side].indexOf(id) === -1) neighborHints.push({ fy: nfy, side: side, id: id });
      });
    });
  });
  const bound = ppBindRules_(prices);
  const pp = svc.store('pp');
  let refSummary = null;
  const active = ppActiveSlot_(svc, fy);
  if (active) {
    try {
      const row = svc.store('pp:raw').read('AGG_' + fy + '_' + active.slot).filter(function (r) { return r.kind === 'refs'; })[0];
      refSummary = row ? JSON.parse(row.value_json) : null;
    } catch (e) { refSummary = null; }
  }
  const promoted = {};
  pp.read('PATTERNS').forEach(function (r) { if (String(r.fy) === String(fy)) promoted[r.pattern_id] = true; });
  const promotable = ppPatternCandidates_(svc, fy)
    .filter(function (c) { return c.count >= CONFIG.PP_PATTERN_MIN_CASES && !promoted[c.patternId]; })
    .map(function (c) { return { patternId: c.patternId, count: c.count }; });
  const prevHas = ppPricesOf_(svc, fy - 1).length > 0;
  return {
    fy: fy,
    files: files,
    neighborHints: neighborHints,
    prices: prices,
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

function ppSettingsSaveFiles_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  const service = ppSetIdList_(p.service);
  const statement = ppSetIdList_(p.statement);
  const username = ctx.user.username;
  return svc.lock.withLock(function () {
    ppSetSettings_(svc, {
      ['fy.' + fy + '.service_ids']: JSON.stringify(service),
      ['fy.' + fy + '.statement_ids']: JSON.stringify(statement),
    }, username);
    let copied = false;
    if (!ppPricesOf_(svc, fy).length) {
      const prev = ppPricesOf_(svc, fy - 1);
      if (prev.length) {
        const now = svc.clock.nowIso();
        svc.store('pp').append('PRICES', prev.map(function (r) { return ppSetPriceRow_(fy, r, username, now); }));
        copied = true;
      }
    }
    audit_(svc, ctx, 'pp.files.save', 'pp', String(fy), { fy: fy, service: service.length, statement: statement.length });
    return { fy: fy, service: service, statement: statement, copiedPrices: copied };
  });
}

function ppSourcesCheck_(params, ctx, svc) {
  const id = ppParseSheetId_(params && params.id);
  const E = ppEngineBuild_({ fy: 2569, nowMs: svc.clock.nowMs(), prices: [] });
  const svcFile = svc.source.tabs(id, 'AZ');
  // One read: the statement parser slices A:AP itself and its skip branches use the tab's rowCount/colCount.
  const tabs = svcFile.tabs.map(function (t) {
    const asSvc = ppParseServiceTabs_(E, { title: svcFile.title, tabs: [t] });
    if (asSvc.tabsRead) return { title: t.title, rows: asSvc.rows.length, kind: 'service' };
    const asStm = ppParseStatementTabs_(E, { title: svcFile.title, tabs: [t] });
    if (asStm.tabsRead) return { title: t.title, rows: asStm.rows.length, kind: 'statement' };
    return { title: t.title, rows: 0, kind: 'skip' };
  });
  return { title: svcFile.title, tabs: tabs };
}

function ppPricesSave_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  if (!Array.isArray(p.rows) || p.rows.length > 500) throw apiError_('INVALID_INPUT', 'รายการราคาไม่ถูกต้อง');
  const seen = {};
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
    if (seen[code]) throw apiError_('INVALID_INPUT', 'รหัสราคาซ้ำ');
    seen[code] = true;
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
