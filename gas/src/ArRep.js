// REP/Statement import kind (spec 6.5), the column templates that read those files, and voiding a ref.
// A REP row lands on the MAIN case keyed by its base (IPD the AN; OPD the visit key, R2 6.4): comp on the MAIN, the cr
// part (> 0) on 'base:CR'. AUDIT carries counts and money only; errors name a bad row as "แถวที่ n".

const AR_REP_REF_RE = /[\u0000-\u001f\u007f|]/;
const AR_TEMPLATE_NAME_MAX = 60;
const AR_TEMPLATE_COL_MAX = 80;
const AR_TEMPLATE_COLS_MAX = 10;
const AR_VOID_NOTE = 'ยกเลิกผล';
const AR_VOID_REASON_MAX = 200;

// IPD { an, ref, comp, cr } (staged as is: its base is the AN, arImportJob_). OPD { key, ref, comp, cr } staged as
// { base: key, … }, or { hn, date, ref, comp, cr } staged as { base: '', hn, date, … } (arOpdRepFields_).
// ref 1–64, no '|' or control characters; comp finite; cr finite or null.
function arRepValidate_(raw, i, rule) {
  const src = arRowObject_(raw, i);
  const ref = arRowText_(src.ref, AR_REF_MAX, 'เลขงวดไม่ถูกต้อง', i);
  if (!ref || AR_REP_REF_RE.test(ref)) throw arRowError_('เลขงวดไม่ถูกต้อง', i);
  const cr = src.cr === undefined || src.cr === null ? null : arRowMoney_(src.cr, 'ยอด CR ไม่ถูกต้อง', i);
  if (rule === 'OPD') {
    const r = arOpdRepFields_(src, i);
    r.ref = ref;
    r.comp = arRowMoney_(src.comp, 'ยอดชดเชยไม่ถูกต้อง', i);
    r.cr = cr;
    return r;
  }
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

// The case each REP row lands on → { items: [{ i, base, ref, comp, cr }], notFound: [{ i, base, hn?, date? }],
// ambiguous: [i] }. IPD: every row keeps its AN as base (an AN missing from CASES is notFound after the merge, as in R1).
// OPD: a key row keeps its key when CASES has it; an { hn, date } row takes the one visit of that HN on that date (a CASES
// key matching AR_VISIT_RE that starts 'hn|date|'); several → ambiguous, none → notFound. OPD notFound and ambiguous
// rows are left out of the merge.
function arRepResolve_(rows, byKey, rule) {
  const out = { items: [], notFound: [], ambiguous: [] };
  const opd = rule === 'OPD';
  const byDay = Object.create(null);
  if (opd) {
    Object.keys(byKey).forEach(function (k) {
      if (!AR_VISIT_RE.test(k)) return;
      const day = k.slice(0, k.lastIndexOf('|') + 1);
      (byDay[day] || (byDay[day] = [])).push(k);
    });
  }
  rows.forEach(function (r, i) {
    const it = { i: i, base: r.base, ref: r.ref, comp: r.comp, cr: r.cr };
    if (opd && !r.base) {
      const visits = byDay[r.hn + '|' + r.date + '|'] || [];
      if (visits.length > 1) { out.ambiguous.push(i); return; }
      if (!visits.length) { out.notFound.push({ i: i, base: '', hn: r.hn, date: r.date }); return; }
      it.base = visits[0];
    } else if (opd && !byKey[r.base]) {
      out.notFound.push({ i: i, base: r.base });
      return;
    }
    out.items.push(it);
  });
  return out;
}

// Resolved rows with the same (base, ref) folded into the first: comp summed, cr summed with null as 0 (null only when
// all null).
function arRepMerge_(items) {
  const out = [];
  const at = Object.create(null);
  let merged = 0;
  items.forEach(function (r) {
    const k = r.base + '\u0001' + r.ref;
    if (at[k] === undefined) {
      at[k] = out.length;
      out.push({ i: r.i, base: r.base, ref: r.ref, comp: r.comp, cr: r.cr });
      return;
    }
    const m = out[at[k]];
    merged++;
    m.comp = arRound2_(m.comp + r.comp);
    if (r.cr !== null) m.cr = arRound2_((m.cr === null ? 0 : m.cr) + r.cr);
  });
  return { items: out, merged: merged };
}

// What the import would do: each row is resolved to its base (arRepResolve_; OPD rows may be ambiguous or notFound
// here), each merged (base, ref) is notFound (no MAIN), dup (MAIN already has the ref) or matched, and a matched cr > 0
// goes to base:CR unless that row is missing (crMissing) or already has the ref (crDup).
function arRepPlan_(job) {
  const byKey = Object.create(null);
  job.store.read('CASES').forEach(function (c) { byKey[c.case_key] = c; });
  const active = arActiveResultKeys_(job.store.read('RESULTS'));
  const found = arRepResolve_(job.rows, byKey, job.rule);
  const m = arRepMerge_(found.items);
  const plan = { merged: m.merged, matched: [], notFound: [], dup: [], crMissing: [], crDup: [], ambiguous: found.ambiguous };
  m.items.forEach(function (it) {
    if (!byKey[it.base]) { plan.notFound.push(it); return; }
    if (active[it.base + '\u0001' + it.ref]) { plan.dup.push(it); return; }
    const entry = { it: it, cr: 0 };
    plan.matched.push(entry);
    if (it.cr !== null && it.cr > 0) {
      if (!byKey[it.base + ':CR']) plan.crMissing.push(it);
      else if (active[it.base + ':CR\u0001' + it.ref]) plan.crDup.push(it);
      else entry.cr = it.cr;
    }
  });
  plan.notFound = plan.notFound.concat(found.notFound);
  return plan;
}

function arSumBy_(list, f) {
  return arRound2_(list.reduce(function (s, x) { return s + f(x); }, 0));
}

// received: refs of the file that already have a receipt, and the matched rows under them; those cases count as paid
// at once when every ref they hold is received (counts only). notFound names each case by arPreviewId_. OPD only:
// ambiguous { n, rows: the first 100 row numbers (1-based) }.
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
  const out = {
    kind: 'REP', total: job.rows.length, merged: plan.merged,
    refs: Object.keys(refs).sort().map(function (k) { return { ref: k, rows: refs[k].rows, comp: arRound2_(refs[k].comp) }; }),
    matched: { n: plan.matched.length, comp: arSumBy_(plan.matched, function (e) { return e.it.comp; }), cr: arSumBy_(plan.matched, function (e) { return e.cr; }) },
    notFound: plan.notFound.slice(0, AR_CONFLICTS_MAX).map(function (it) { return { i: it.i, an: arPreviewId_(job.rule, it.base, fullId, it.hn, it.date) }; }),
    notFoundTotal: plan.notFound.length,
    dup: { n: plan.dup.length, comp: arSumBy_(plan.dup, function (it) { return it.comp; }) },
    crMissing: { n: plan.crMissing.length, amount: arSumBy_(plan.crMissing, function (it) { return it.cr; }) },
    crDup: { n: plan.crDup.length, amount: arSumBy_(plan.crDup, function (it) { return it.cr; }) },
    received: {
      refs: Object.keys(refs).filter(isReceived).length,
      cases: plan.matched.filter(function (e) { return isReceived(e.it.ref); }).length,
    },
  };
  if (job.rule === 'OPD') {
    out.ambiguous = { n: plan.ambiguous.length, rows: plan.ambiguous.slice(0, AR_AMBIGUOUS_MAX).map(function (i) { return i + 1; }) };
  }
  return out;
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

// Appends RESULTS for the matched rows (MAIN comp; CR part on base:CR), then refreshes the REFS of every ref that hit a
// case (matched or dup) and recomputes every existing case among them (and its base:CR) with one patchMany, logging one
// 'result' row per case whose comp or refs changed. Ambiguous rows (OPD) touch nothing; the OPD result counts them.
// Idempotent: a retry after a commit that stopped part way (RESULTS written, REFS or CASES not) sees its rows as dup,
// adds nothing and repairs REFS and CASES from RESULTS.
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
    put(e.it.base, e.it.ref, e.it.comp);
    if (e.cr > 0) put(e.it.base + ':CR', e.it.ref, e.cr);
  });
  const before = Object.create(null);
  store.read('CASES').forEach(function (c) { before[c.case_key] = c; });
  plan.dup.concat(plan.matched.map(function (e) { return e.it; })).forEach(function (it) {
    touch(it.base, it.ref);
    if (before[it.base + ':CR']) touch(it.base + ':CR', it.ref);
  });
  const res = { results: add.length, cases: 0, notFound: plan.notFound.length, dup: plan.dup.length, crMissing: plan.crMissing.length };
  if (job.rule === 'OPD') res.ambiguous = plan.ambiguous.length;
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

// A REP spec's ref: { col } | { fixed: true } | { fileName: true }.
function arTemplateRef_(r) {
  const bad = function () { return apiError_('INVALID_INPUT', 'แม่แบบไม่ถูกต้อง'); };
  if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).length !== 1) throw bad();
  if (r.col !== undefined) return { col: arTemplateText_(r.col) };
  if (r.fixed === true) return { fixed: true };
  if (r.fileName === true) return { fileName: true };
  throw bad();
}

// The canonical spec, else INVALID_INPUT. IPD: { an, ref, comp, cr } and nothing else (a typed spec is refused).
// OPD: a typed spec (arOpdTemplateSpec_).
function arTemplateSpec_(spec, rule) {
  if (rule === 'OPD') return arOpdTemplateSpec_(spec);
  const bad = function () { return apiError_('INVALID_INPUT', 'แม่แบบไม่ถูกต้อง'); };
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw bad();
  Object.keys(spec).forEach(function (k) { if (['an', 'ref', 'comp', 'cr'].indexOf(k) === -1) throw bad(); });
  const ref = arTemplateRef_(spec.ref);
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

// Saves (by name, unique within the register) a template. REP and untyped (IPD) templates belong to a payer in
// AR_PAYERS; SETUP, CR and MIGRATE templates (OPD) store payer ''. createOnly: true never replaces: a taken name is CONFLICT.
function arTemplatesSave_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const rule = arRule_(reg);
  if (typeof p.name !== 'string' || !p.name.trim() || p.name.trim().length > AR_TEMPLATE_NAME_MAX) throw apiError_('INVALID_INPUT', 'ชื่อแม่แบบไม่ถูกต้อง');
  const name = p.name.trim();
  const noPayer = rule === 'OPD' && !!p.spec && typeof p.spec === 'object' && ['SETUP', 'CR', 'MIGRATE'].indexOf(p.spec.type) !== -1;
  if (!noPayer && AR_PAYERS.indexOf(p.payer) === -1) throw apiError_('INVALID_INPUT', 'ผู้จ่ายไม่ถูกต้อง');
  const spec = arTemplateSpec_(p.spec, rule);
  const payer = noPayer ? '' : p.payer;
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    // createOnly: any row of that name holds it, even one whose spec no longer parses (the list hides those).
    if (p.createOnly === true && store.read('TEMPLATES').some(function (t) { return t.name === name; })) throw apiError_('CONFLICT', 'มีแม่แบบชื่อนี้ในทะเบียนนี้แล้ว');
    const row = {
      name: name, payer: payer, signature: arTemplateSignature_(spec), spec: JSON.stringify(spec),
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
