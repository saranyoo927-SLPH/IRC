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

// Engine parts in build order. Later tasks append their factories (Summary).
function ppEngineParts_() {
  return [ppEngUtil_, ppEngRules_, ppEngBasket_, ppEngRefs_, ppEngAlloc_, ppEngRecon_, ppEngExc_];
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
  const svcByKey = new Map(), stmByKey = new Map();
  services.forEach(function (s) { if (s && s._key && !svcByKey.has(s._key)) svcByKey.set(s._key, s); });
  if ((input.verifications || []).length) {
    statements.forEach(function (x) { const k = X.statementNaturalKey(x); if (!stmByKey.has(k)) stmByKey.set(k, x); });
  }
  let noStatement = 0, noService = 0;
  (input.verifications || []).forEach(function (v) {
    const x = stmByKey.get(v.stmKey);
    if (!x) { noStatement++; return; }
    const id = X.humanStatementId(x);
    const allocations = (v.alloc || []).map(function (a) {
      const s = svcByKey.get(a.svcKey);
      if (!s) noService++;
      return { serviceKey: s ? X.humanServiceKey(s) : 'SVC-' + X.stableHash53(a.svcKey), amount: X.num(a.amount) };
    });
    state.humanAllocationLedger[id] = {
      id: id, statementId: id, status: 'verified', ppPaid: X.num(x.pp_paid),
      allocations: allocations, excludedServiceKeys: [], note: v.note || ''
    };
  });
  if (noStatement) warnings.push('การยืนยัน ' + noStatement + ' รายการไม่พบแถว Statement');
  if (noService) warnings.push('การยืนยันอ้างถึงบริการที่ไม่พบ ' + noService + ' รายการ');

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
  if (state.humanDecisionIssues.length) warnings.push('การยืนยัน ' + state.humanDecisionIssues.length + ' รายการใช้ไม่ได้ ระบบจับคู่ตามกฎแทน');
  const exceptions = X.buildExceptionItems();
  exceptions.forEach(function (item) { item.anchor = ppExceptionAnchor_(X, item); });

  return {
    E: X, recon: state.recon, statements: state.stm, exceptions: exceptions, ruleHealth: X.RULE_HEALTH,
    refSummary: ppRefSummary_(X, state.recon), warnings: warnings
  };
}

// What a job is tied to across syncs (spec 7.2).
// Jobs the legacy engine raises once per Statement row (rep-confirmed groups, ambiguous groups, statement-unmatched,
// residual) anchor to that row's statementNaturalKey; every other job anchors to its service key.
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
  } else if (item.type === 'statement-unmatched') {
    stm = src;
  } else if (item.type === 'residual') {
    // The residual job is the Statement row spread over the service it partly paid (if any).
    stm = src;
    svcKeys = src._key ? [src._key] : [];
  }
  if (stm) return { kind: 'STM', key: E.statementNaturalKey(stm), svcKeys: svcKeys };
  const key = src._key || src._id || '';
  return { kind: 'SVC', key: key, svcKeys: key ? [key] : [] };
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
