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

// Engine parts in build order. Later tasks append their factories (Rules, Basket, Refs, Alloc, Recon, Exc, Summary).
function ppEngineParts_() {
  return [ppEngUtil_, ppEngRules_, ppEngBasket_, ppEngRefs_];
}

// opts: { fy, nowMs, prices, verifications?, patterns? }. Returns X = { state, opts, ...part functions }.
function ppEngineBuild_(opts) {
  const o = Object.assign({}, opts, { fyStart: ppFyRange_(opts.fy).start });
  const X = { state: ppNewState_(), opts: o };
  ppEngineParts_().forEach(function (part) { Object.assign(X, part(X)); });
  return X;
}
