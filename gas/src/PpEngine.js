// PP Claim engine core: fresh state per run, fiscal-year helpers, and the factory chain.
// Engine parts live in PpEngine*.js; each is a factory ppEngXxx_(X) that returns its functions.

// Legacy `state` literal at the start of the engine, minus the UI-only fields (login flags, label).
function ppNewState_() {
  return {
    services: [], stm: [], prices: [], recon: [], unmatchedSTM: [], ambiguousSTM: [], residualSTM: [],
    claimAnalyses: [], priceSuggestions: [], serviceMode: '', autoAllocated: 0, auxMaterialized: 0,
    validatedBasketMaterialized: 0, validatedBasketAnalyses: 0, claimRefAudit: null,
    serviceNormalization: null, serviceDedup: null, stmDedup: null,
    humanAllocationLedger: {}, humanAuditTrail: [], humanValidatedBaskets: [], humanDecisionIssues: []
  };
}

// Fiscal year (Buddhist era) N runs (N-544)-10-01 .. (N-543)-09-30.
function ppFyRange_(fy) {
  return { start: (fy - 544) + '-10-01', end: (fy - 543) + '-09-30' };
}

function ppInFy_(ymd, fy) {
  const r = ppFyRange_(fy);
  return r.start <= ymd && ymd <= r.end;
}

// Engine parts in build order. Later tasks append their factories.
function ppEngineParts_() {
  return [ppEngUtil_, ppEngRules_, ppEngBasket_, ppEngRefs_, ppEngAlloc_, ppEngRecon_, ppEngExc_, ppEngSummary_];
}

// opts: { fy, nowMs, prices, verifications?, patterns? }. Returns X = { state, opts, ...part functions }.
function ppEngineBuild_(opts) {
  const o = Object.assign({}, opts, { fyStart: ppFyRange_(opts.fy).start });
  const X = { state: ppNewState_(), opts: o };
  ppEngineParts_().forEach(function (part) { Object.assign(X, part(X)); });
  return X;
}

// One engine run. input = { fy, nowMs, services, statements, prices, verifications, patterns }.
// Returns { E, recon, statements, exceptions (each with .anchor), ruleHealth, refSummary, warnings }.
// warnings hold counts only, never values from a row.
function ppRunEngine_(input) {
  const X = ppEngineBuild_({ fy: input.fy, nowMs: input.nowMs, prices: input.prices || [] });
  const state = X.state, warnings = [];
  const services = input.services || [], statements = input.statements || [];

  // 1. Verifications become the legacy ledger: { [humanStatementId]: decision }, allocations keyed by humanServiceKey.
  //    A service's humanServiceKey is 'SVC-' + stableHash53(its _key), so the key is made from svcKey alone: it also
  //    names rows the engine derives (split halves 'K>FP002'), which exist only after recomputeAll.
  const stmByKey = new Map(), namedServiceKeys = [];
  if ((input.verifications || []).length) {
    statements.forEach(function (x) { const k = X.statementNaturalKey(x); if (!stmByKey.has(k)) stmByKey.set(k, x); });
  }
  let noStatement = 0;
  (input.verifications || []).forEach(function (v) {
    const x = stmByKey.get(v.stmKey);
    if (!x) { noStatement++; return; }
    const id = X.humanStatementId(x);
    const allocations = (v.alloc || []).map(function (a) {
      const serviceKey = 'SVC-' + X.stableHash53(a.svcKey);
      namedServiceKeys.push(serviceKey);
      return { serviceKey: serviceKey, amount: X.num(a.amount) };
    });
    state.humanAllocationLedger[id] = {
      id: id, statementId: id, status: 'verified', ppPaid: X.num(x.pp_paid),
      allocations: allocations, excludedServiceKeys: [], note: v.note || ''
    };
  });
  if (noStatement) warnings.push('การยืนยัน ' + noStatement + ' รายการไม่พบแถว Statement');

  // 2. Promoted patterns become human-validated baskets. A component's amount is its rule's rate × qty in this
  //    fiscal year, so a pattern applies only while this year's prices still add up to its total.
  state.humanValidatedBaskets = (input.patterns || []).map(function (p) {
    return {
      id: 'HUMAN_BASKET_' + p.patternId, patternId: p.patternId, total: X.num(p.total),
      components: (p.components || []).map(function (c) {
        const rule = X.aliasRuleById(c.rule), qty = Math.max(1, Math.round(X.num(c.qty) || 1));
        return { rule: c.rule, qty: qty, amount: rule ? Math.round(X.num(rule.rate) * qty * 100) / 100 : 0, label: (rule && rule.canonicalService) || c.rule };
      }),
      requireAllActual: true, active: true
    };
  });

  // 3. Reconcile, then build the jobs.
  state.services = services;
  state.stm = statements;
  state.prices = input.prices || [];
  X.recomputeAll();
  // IRC: a sync labels registry rows with their PRICES category and name; the rows the engine makes itself still carry
  // the legacy Sheets-era labels, so with labelByPrice they take those of their PRICES row, before the jobs are built.
  if (input.labelByPrice) ppLabelByPrice_(X);
  // Services a verification names, counted against every row the run ended with (derived rows included).
  if (namedServiceKeys.length) {
    const known = new Set(state.services.map(function (s) { return X.humanServiceKey(s); }));
    const noService = namedServiceKeys.filter(function (k) { return !known.has(k); }).length;
    if (noService) warnings.push('การยืนยันอ้างถึงบริการที่ไม่พบ ' + noService + ' รายการ');
  }
  if (state.humanDecisionIssues.length) warnings.push('การยืนยัน ' + state.humanDecisionIssues.length + ' รายการใช้ไม่ได้ ระบบจับคู่ตามกฎแทน');
  const exceptions = X.buildExceptionItems();
  exceptions.forEach(function (item) { item.anchor = ppExceptionAnchor_(X, item); });

  return {
    E: X, recon: state.recon, statements: state.stm, exceptions: exceptions, ruleHealth: X.RULE_HEALTH,
    refSummary: ppRefSummary_(X, state.recon), warnings: warnings
  };
}

// What a job is tied to across syncs (spec 7.2).
// - rep-confirmed and ambiguous: legacy raises one job per statementNaturalKey, so they anchor to it.
// - statement-unmatched and residual: legacy merges these by 'stm-'/'res-' + rep, tran, hn, cid and date (PP and
//   SEQ left out), so they anchor to that group: ppStatementGroupKey_ of its rows. Which row of the group survives
//   the merge depends on row order; the group does not.
// - Every other job anchors to its service key.
// svcKeys are the services the job names. A service's _id is its _key (serviceId returns _key when set).
function ppExceptionAnchor_(E, item) {
  const src = item.source || {};
  let stm = null, svcKeys = [];
  if (String(src._id || '').indexOf('REP-GROUP|') === 0) {
    stm = src._repGroupStatement;
    svcKeys = (src._repGroupServiceIds || []).slice();
  } else if (item.type === 'ambiguous' && src._ambiguityStatement) {
    stm = src._ambiguityStatement;
    svcKeys = (src._ambiguityCandidateIds || []).slice();
  } else if (item.type === 'statement-unmatched' || item.type === 'residual') {
    // The residual job is the Statement row spread over the service it partly paid (if any).
    const key = ppStatementGroupKeys_(E).get(item.serviceId) || ppStatementGroupKey_(E, src);
    return { kind: 'STM', key: key, svcKeys: item.type === 'residual' && src._key ? [src._key] : [] };
  }
  if (stm) return { kind: 'STM', key: E.statementNaturalKey(stm), svcKeys: svcKeys };
  const key = src._key || src._id || '';
  return { kind: 'SVC', key: key, svcKeys: key ? [key] : [] };
}

// The fields legacy groups statement-unmatched and residual jobs by, normalised the way statementNaturalKey is:
// REP, tran, patient (ID number, else HN) and date.
function ppStatementGroupKey_(E, x) {
  const cid = E.normCID(x.cid || ''), hn = E.normHN(x.hn || '');
  return [E.normREP(x.rep || ''), E.normText(x.tran || '').replace(/\.0$/, ''), cid ? 'CID:' + cid : (hn ? 'HN:' + hn : ''), x.date || ''].join('|');
}

// Legacy job id ('stm-…' / 'res-…', built as buildExceptionItems builds it) → anchor key, for the rows that raise jobs.
// Normalising can put two legacy jobs on one key (a residual and an unmatched row of one tran, or the same values
// written two ways); those jobs get the key plus '#' + their legacy id, so no two of these jobs share an anchor.
// Built once per run and kept while the two lists are the same arrays of the same length.
function ppStatementGroupKeys_(E) {
  const st = E.state, cached = E._ppStatementGroupKeys, u = st.unmatchedSTM || [], r = st.residualSTM || [];
  if (cached && cached.unmatched === u && cached.residual === r && cached.n === u.length + r.length) return cached.byId;
  const keyOf = new Map(), idsOf = new Map();
  const add = function (prefix, x) {
    const id = prefix + [x.rep, x.tran, x.hn, x.cid, x.date].join('-');
    if (keyOf.has(id)) return;
    const key = ppStatementGroupKey_(E, x);
    keyOf.set(id, key);
    idsOf.set(key, (idsOf.get(key) || 0) + 1);
  };
  u.forEach(function (x) { if (!E.isPriorFiscalYearDate(x.date)) add('stm-', x); });
  r.forEach(function (x) { add('res-', x); });
  const byId = new Map();
  keyOf.forEach(function (key, id) { byId.set(id, idsOf.get(key) > 1 ? key + '#' + id : key); });
  E._ppStatementGroupKeys = { unmatched: u, residual: r, n: u.length + r.length, byId: byId };
  return byId;
}

// Rows the engine makes itself: logical rows of a validated basket, composite virtual components, family-planning split
// halves and the other derived kinds ppRefSummary_ skips. Registry rows never carry these flags.
function ppEngineMadeRow_(s) {
  return !!(s && (s._derivedFromValidatedBasket || s._derivedFromCompositeClaim || s._derivedFromDirectServiceEvidence
    || s._derivedFromAuxEvidence || s._derivedFromStatementComponent));
}

// The PRICES row of an engine-made row: the alias rule the row's own text binds to (a price code a split half inherits
// from its registry row is set aside), then the priced row of that rule's code. By code, not by name: some rules'
// official-name patterns do not match the price names (30013 vs 'แล็บ2'). null when nothing binds.
function ppEngineMadePrice_(X, s) {
  const bound = X.deterministicOfficialPriceForService(Object.assign({}, s, { price_code: '' }));
  const rule = bound && bound._deterministicRule ? X.aliasRuleById(bound._deterministicRule) : null;
  if (!rule || !rule.priceCode) return null;
  return (X.state.prices || []).filter(function (p) {
    return p.code === rule.priceCode && X.num(p.rate) > 0 && !!p.category && !!p.name;
  })[0] || null;
}

// labelByPrice (ppRunEngine_): each engine-made row of the run (recon and services) takes the category and name of its
// PRICES row, as a registry row has them (ppItemToService_). A row nothing binds keeps its labels.
function ppLabelByPrice_(X) {
  const relabel = function (s) {
    if (!ppEngineMadeRow_(s)) return;
    const p = ppEngineMadePrice_(X, s);
    if (!p) return;
    s.fund_sub = p.category;
    s.source_sheet = p.category;
    s.service_type = p.name;
  };
  (X.state.recon || []).forEach(relabel);
  (X.state.services || []).forEach(relabel);
}

// Registry services by where their REP/SEQ came from, in the order enrichAllClaimReferences prefers:
// raw (the registry row has REP or SEQ), sameDay (claim_ref_source names a same-visit registry sibling),
// backfill (REP or SEQ taken from a unique Statement match), none. Rows the engine derives itself are skipped.
function ppRefSummary_(E, rows) {
  const out = { raw: 0, sameDay: 0, backfill: 0, none: 0 };
  (rows || []).forEach(function (s) {
    if (s._derivedFromCompositeClaim || s._derivedFromAuxEvidence || s._derivedFromStatementComponent || s._derivedFromValidatedBasket) return;
    if (E.serviceRegistryREP(s) || E.serviceRegistrySEQ(s)) out.raw++;
    else if (String(s.claim_ref_source || '').indexOf('ทะเบียนบริการวันเดียวกัน') === 0) out.sameDay++;
    else if (s.claim_rep_ref || s.claim_seq) out.backfill++;
    else out.none++;
  });
  return out;
}
