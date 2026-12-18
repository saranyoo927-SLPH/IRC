// REP/Statement import kind (spec 6.5), the column templates that read those files, and voiding a ref.
// A REP row is { an, ref, comp, cr }: comp lands on the MAIN case (case_key = an), the cr part (> 0) on 'AN:CR'.
// AUDIT carries counts and money only; errors name a bad row as "แถวที่ n".

const AR_REP_REF_RE = /[\u0000-\u001f\u007f|]/;
const AR_TEMPLATE_NAME_MAX = 60;
const AR_TEMPLATE_COL_MAX = 80;
const AR_TEMPLATE_COLS_MAX = 10;
const AR_VOID_NOTE = 'ยกเลิกผล';
const AR_VOID_REASON_MAX = 200;

// { an, ref (1–64, no '|' or control characters), comp (finite), cr (finite or null) }.
function arRepValidate_(raw, i) {
  const src = arRowObject_(raw, i);
  const ref = arRowText_(src.ref, AR_REF_MAX, 'เลขงวดไม่ถูกต้อง', i);
  if (!ref || AR_REP_REF_RE.test(ref)) throw arRowError_('เลขงวดไม่ถูกต้อง', i);
  const cr = src.cr === undefined || src.cr === null ? null : arRowMoney_(src.cr, 'ยอด CR ไม่ถูกต้อง', i);
  return { an: arRowAn_(src.an, i), ref: ref, comp: arRowMoney_(src.comp, 'ยอดชดเชยไม่ถูกต้อง', i), cr: cr };
}

// { [ref]: { receipt_no, received_date } } from REFS.
function arRefMap_(store) {
  const map = Object.create(null);
  store.read('REFS').forEach(function (r) { map[r.ref] = { receipt_no: r.receipt_no, received_date: r.received_date }; });
  return map;
}

// Non-void RESULTS keyed 'case_key\u0001ref'.
function arActiveResultKeys_(results) {
  const set = Object.create(null);
  results.forEach(function (r) { if (r.void !== 'Y') set[r.case_key + '\u0001' + r.ref] = true; });
  return set;
}

// Rows with the same (an, ref) folded into the first: comp summed, cr summed with null as 0 (null only when all null).
function arRepMerge_(rows) {
  const out = [];
  const at = Object.create(null);
  let merged = 0;
  rows.forEach(function (r, i) {
    const k = r.an + '\u0001' + r.ref;
    if (at[k] === undefined) {
      at[k] = out.length;
      out.push({ i: i, an: r.an, ref: r.ref, comp: r.comp, cr: r.cr });
      return;
    }
    const m = out[at[k]];
    merged++;
    m.comp = arRound2_(m.comp + r.comp);
    if (r.cr !== null) m.cr = arRound2_((m.cr === null ? 0 : m.cr) + r.cr);
  });
  return { items: out, merged: merged };
}

// What the import would do: each merged (an, ref) is notFound (no MAIN), dup (MAIN already has the ref) or matched,
// and a matched cr > 0 goes to AN:CR unless that row is missing (crMissing) or already has the ref (crDup).
function arRepPlan_(job) {
  const m = arRepMerge_(job.rows);
  const byKey = Object.create(null);
  job.store.read('CASES').forEach(function (c) { byKey[c.case_key] = c; });
  const active = arActiveResultKeys_(job.store.read('RESULTS'));
  const plan = { merged: m.merged, matched: [], notFound: [], dup: [], crMissing: [], crDup: [] };
  m.items.forEach(function (it) {
    if (!byKey[it.an]) { plan.notFound.push(it); return; }
    if (active[it.an + '\u0001' + it.ref]) { plan.dup.push(it); return; }
    const entry = { it: it, cr: 0 };
    plan.matched.push(entry);
    if (it.cr !== null && it.cr > 0) {
      if (!byKey[it.an + ':CR']) plan.crMissing.push(it);
      else if (active[it.an + ':CR\u0001' + it.ref]) plan.crDup.push(it);
      else entry.cr = it.cr;
    }
  });
  return plan;
}

function arSumBy_(list, f) {
  return arRound2_(list.reduce(function (s, x) { return s + f(x); }, 0));
}

// received: refs of the file that already have a receipt, and the matched rows under them; those cases count as paid
// at once when every ref they hold is received (counts only).
function arRepPreview_(job) {
  const plan = arRepPlan_(job);
  const fullId = can_(job.ctx.role, 'view.hn');
  const refMap = arRefMap_(job.store);
  const isReceived = function (ref) { return !!(refMap[ref] && refMap[ref].receipt_no); };
  const refs = Object.create(null);
  job.rows.forEach(function (r) {
    const x = refs[r.ref] || (refs[r.ref] = { ref: r.ref, rows: 0, comp: 0 });
    x.rows++;
    x.comp += r.comp;
  });
  return {
    kind: 'REP', total: job.rows.length, merged: plan.merged,
    refs: Object.keys(refs).sort().map(function (k) { return { ref: k, rows: refs[k].rows, comp: arRound2_(refs[k].comp) }; }),
    matched: { n: plan.matched.length, comp: arSumBy_(plan.matched, function (e) { return e.it.comp; }), cr: arSumBy_(plan.matched, function (e) { return e.cr; }) },
    notFound: plan.notFound.slice(0, AR_CONFLICTS_MAX).map(function (it) { return { i: it.i, an: fullId ? it.an : maskHn_(it.an) }; }),
    notFoundTotal: plan.notFound.length,
    dup: { n: plan.dup.length, comp: arSumBy_(plan.dup, function (it) { return it.comp; }) },
    crMissing: { n: plan.crMissing.length, amount: arSumBy_(plan.crMissing, function (it) { return it.cr; }) },
    crDup: { n: plan.crDup.length, amount: arSumBy_(plan.crDup, function (it) { return it.cr; }) },
    received: {
      refs: Object.keys(refs).filter(isReceived).length,
      cases: plan.matched.filter(function (e) { return isReceived(e.it.ref); }).length,
    },
  };
}

// Patches { [case_key]: { comp, refs, received_date, receipt_no, updated_at } } of the given cases, from all their
// non-void RESULTS: comp = sum, refs = distinct refs in RESULTS row order, receipt from arReceiptOf_.
function arRecomputeFromResults_(store, caseKeys, refMap, now) {
  const want = Object.create(null);
  caseKeys.forEach(function (k) { want[k] = { comp: 0, refs: [] }; });
  store.read('RESULTS').forEach(function (r) {
    const w = want[r.case_key];
    if (!w || r.void === 'Y') return;
    w.comp += Number(r.comp) || 0;
    if (w.refs.indexOf(r.ref) === -1) w.refs.push(r.ref);
  });
  const patches = {};
  Object.keys(want).forEach(function (k) {
    const rc = arReceiptOf_(want[k].refs, refMap);
    patches[k] = {
      comp: String(arRound2_(want[k].comp)), refs: want[k].refs.join('|'),
      received_date: rc.received_date, receipt_no: rc.receipt_no, updated_at: now,
    };
  });
  return patches;
}

// Recounts the named refs from non-void RESULTS (n_cases = distinct case_keys, total_comp) and upserts their REFS rows
// in one writeAll. payer overwrites the stored one only when non-empty; a new row has no receipt.
function arRefreshRefs_(store, refNames, payer, now, username) {
  const stat = Object.create(null);
  refNames.forEach(function (n) { stat[n] = { keys: Object.create(null), n: 0, comp: 0 }; });
  store.read('RESULTS').forEach(function (r) {
    const s = stat[r.ref];
    if (!s || r.void === 'Y') return;
    if (!s.keys[r.case_key]) { s.keys[r.case_key] = true; s.n++; }
    s.comp += Number(r.comp) || 0;
  });
  const rows = store.read('REFS');
  const seen = Object.create(null);
  rows.forEach(function (r) {
    const s = stat[r.ref];
    if (!s || seen[r.ref]) return;
    seen[r.ref] = true;
    r.n_cases = String(s.n);
    r.total_comp = String(arRound2_(s.comp));
    if (payer) r.payer = payer;
    if (s.n > 0 && r.note === AR_VOID_NOTE) r.note = '';
    r.updated_at = now;
    r.updated_by = username;
  });
  refNames.forEach(function (n) {
    if (seen[n]) return;
    seen[n] = true;
    const row = {};
    SCHEMA.ar.REFS.forEach(function (c) { row[c] = ''; });
    row.ref = n;
    row.payer = payer || '';
    row.n_cases = String(stat[n].n);
    row.total_comp = String(arRound2_(stat[n].comp));
    row.updated_at = now;
    row.updated_by = username;
    rows.push(row);
  });
  store.writeAll('REFS', rows);
}

function arLogRow_(now, username, key, action, before, after, ref, reason) {
  return {
    ts: now, username: username, case_key: key, action: action, field: 'comp', before: String(before), after: String(after),
    amount: '', right: '', ref: ref, reason: reason,
  };
}

// Appends RESULTS for the matched rows (MAIN comp; CR part on AN:CR), then refreshes the REFS of every ref that hit a
// case (matched or dup) and recomputes every existing case among them (and its AN:CR) with one patchMany, logging one
// 'result' row per case whose comp or refs changed. Idempotent: a retry after a commit that stopped part way (RESULTS
// written, REFS or CASES not) sees its rows as dup, adds nothing and repairs REFS and CASES from RESULTS.
function arRepCommit_(job) {
  const store = job.store;
  const plan = arRepPlan_(job);
  const now = job.svc.clock.nowIso();
  const username = job.ctx.user.username;
  const importId = job.imp.import_id;
  const payer = job.meta.payer;
  const add = [];
  const refNames = [];
  const refsOf = Object.create(null);
  const touch = function (key, ref) {
    if (refNames.indexOf(ref) === -1) refNames.push(ref);
    const list = refsOf[key] || (refsOf[key] = []);
    if (list.indexOf(ref) === -1) list.push(ref);
  };
  const put = function (key, ref, comp) {
    add.push({ case_key: key, ref: ref, payer: payer, comp: String(comp), import_id: importId, created_at: now, void: '' });
    touch(key, ref);
  };
  plan.matched.forEach(function (e) {
    put(e.it.an, e.it.ref, e.it.comp);
    if (e.cr > 0) put(e.it.an + ':CR', e.it.ref, e.cr);
  });
  const before = Object.create(null);
  store.read('CASES').forEach(function (c) { before[c.case_key] = c; });
  plan.dup.concat(plan.matched.map(function (e) { return e.it; })).forEach(function (it) {
    touch(it.an, it.ref);
    if (before[it.an + ':CR']) touch(it.an + ':CR', it.ref);
  });
  const res = { results: add.length, cases: 0, notFound: plan.notFound.length, dup: plan.dup.length, crMissing: plan.crMissing.length };
  if (add.length) store.append('RESULTS', add);
  if (refNames.length) arRefreshRefs_(store, refNames, payer, now, username);
  const all = arRecomputeFromResults_(store, Object.keys(refsOf).filter(function (k) { return before[k]; }), arRefMap_(store), now);
  const patches = {};
  Object.keys(all).forEach(function (k) {
    const b = before[k];
    const p = all[k];
    if (String(b.comp) !== p.comp || b.refs !== p.refs || b.received_date !== p.received_date || b.receipt_no !== p.receipt_no) patches[k] = p;
  });
  if (Object.keys(patches).length) store.patchMany('CASES', 'case_key', patches);
  const log = [];
  Object.keys(patches).forEach(function (k) {
    const b = before[k];
    const p = patches[k];
    if (String(b.comp) !== p.comp || b.refs !== p.refs) {
      log.push(arLogRow_(now, username, k, 'result', b.comp, p.comp, refsOf[k].join('|'), ''));
    }
  });
  if (log.length) store.append('LOG', log);
  res.cases = Object.keys(patches).length;
  return { result: res, audit: { results: add.length, comp: arSumBy_(add, function (r) { return Number(r.comp); }) } };
}

// ---- templates ----

function arTemplateText_(v) {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > AR_TEMPLATE_COL_MAX) throw apiError_('INVALID_INPUT', 'แม่แบบไม่ถูกต้อง');
  return v.trim();
}

function arTemplateCols_(v, min) {
  if (!Array.isArray(v) || v.length < min || v.length > AR_TEMPLATE_COLS_MAX) throw apiError_('INVALID_INPUT', 'แม่แบบไม่ถูกต้อง');
  return v.map(arTemplateText_);
}

// The canonical spec { an, ref, comp, cr }, else INVALID_INPUT.
function arTemplateSpec_(spec) {
  const bad = function () { return apiError_('INVALID_INPUT', 'แม่แบบไม่ถูกต้อง'); };
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw bad();
  Object.keys(spec).forEach(function (k) { if (['an', 'ref', 'comp', 'cr'].indexOf(k) === -1) throw bad(); });
  const r = spec.ref;
  if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).length !== 1) throw bad();
  let ref;
  if (r.col !== undefined) ref = { col: arTemplateText_(r.col) };
  else if (r.fixed === true) ref = { fixed: true };
  else if (r.fileName === true) ref = { fileName: true };
  else throw bad();
  return { an: arTemplateText_(spec.an), ref: ref, comp: arTemplateCols_(spec.comp, 1), cr: arTemplateCols_(spec.cr === undefined ? [] : spec.cr, 0) };
}

function arTemplatesList_(params, ctx, svc) {
  const reg = arParseReg_((params || {}).reg);
  const templates = [];
  arStore_(svc, reg).read('TEMPLATES').forEach(function (t) {
    let spec = null;
    try { spec = JSON.parse(t.spec); } catch (e) { spec = null; }
    if (spec) templates.push({ name: t.name, payer: t.payer, spec: spec, updated_at: t.updated_at, updated_by: t.updated_by });
  });
  return { templates: templates };
}

function arTemplatesSave_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.trim().length > AR_TEMPLATE_NAME_MAX) throw apiError_('INVALID_INPUT', 'ชื่อแม่แบบไม่ถูกต้อง');
  const name = p.name.trim();
  if (AR_PAYERS.indexOf(p.payer) === -1) throw apiError_('INVALID_INPUT', 'ผู้จ่ายไม่ถูกต้อง');
  const spec = arTemplateSpec_(p.spec);
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    const row = {
      name: name, payer: p.payer, signature: arTemplateSignature_(spec), spec: JSON.stringify(spec),
      updated_at: svc.clock.nowIso(), updated_by: ctx.user.username,
    };
    if (!store.update('TEMPLATES', 'name', name, row)) store.append('TEMPLATES', [row]);
    audit_(svc, ctx, 'template.save', 'ar', name, {});
    arBumpVersion_(svc, reg);
    return { name: name, signature: row.signature };
  });
}

function arTemplatesDelete_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  if (typeof p.name !== 'string' || !p.name.trim()) throw apiError_('INVALID_INPUT', 'ชื่อแม่แบบไม่ถูกต้อง');
  const name = p.name.trim();
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    const rows = store.read('TEMPLATES');
    const kept = rows.filter(function (t) { return t.name !== name; });
    if (kept.length === rows.length) throw apiError_('INVALID_INPUT', 'ไม่พบแม่แบบนี้');
    store.writeAll('TEMPLATES', kept);
    audit_(svc, ctx, 'template.delete', 'ar', name, {});
    arBumpVersion_(svc, reg);
    return { deleted: true };
  });
}

// ---- void a ref ----

// Marks the ref's results void, recomputes the affected cases and zeroes its REFS row (note 'ยกเลิกผล').
function arRefsVoid_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  if (typeof p.ref !== 'string' || !p.ref || p.ref.length > AR_REF_MAX) throw apiError_('INVALID_INPUT', 'เลขงวดไม่ถูกต้อง');
  if (typeof p.reason !== 'string' || !p.reason.trim() || p.reason.trim().length > AR_VOID_REASON_MAX) {
    throw apiError_('INVALID_INPUT', 'กรุณาระบุเหตุผล (ไม่เกิน ' + AR_VOID_REASON_MAX + ' ตัวอักษร)');
  }
  const reason = p.reason.trim();
  const ref = p.ref;
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    const refRow = store.read('REFS').filter(function (r) { return r.ref === ref; })[0];
    if (!refRow) throw apiError_('INVALID_INPUT', 'ไม่พบงวดนี้');
    if (refRow.receipt_no) throw apiError_('CONFLICT', 'ยกเลิกการลงรับเงินของงวดนี้ก่อน');
    const now = svc.clock.nowIso();
    const username = ctx.user.username;
    const keys = [];
    const results = store.read('RESULTS');
    results.forEach(function (r) {
      if (r.ref !== ref || r.void === 'Y') return;
      r.void = 'Y';
      if (keys.indexOf(r.case_key) === -1) keys.push(r.case_key);
    });
    const before = Object.create(null);
    store.read('CASES').forEach(function (c) { before[c.case_key] = c; });
    if (keys.length) {
      store.writeAll('RESULTS', results);
      const patches = arRecomputeFromResults_(store, keys, arRefMap_(store), now);
      store.patchMany('CASES', 'case_key', patches);
      store.append('LOG', keys.filter(function (k) { return before[k]; }).map(function (k) {
        return arLogRow_(now, username, k, 'void', before[k].comp, patches[k].comp, ref, reason);
      }));
    }
    arRefreshRefs_(store, [ref], '', now, username);
    store.update('REFS', 'ref', ref, { note: AR_VOID_NOTE });
    audit_(svc, ctx, 'void', 'ar', ref, { cases: keys.length });
    arBumpVersion_(svc, reg);
    return { cases: keys.length };
  });
}
