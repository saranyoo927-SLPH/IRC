// PP Claim work queue: the open cases of the live slot joined with CASES, plus the staff's edits.
// The browser knows a case only by case_id. case_key and svc_keys (raw service keys hold HN) never leave the backend.
// Edits touch manual_state, assignee, note, updated_at and updated_by of CASES and nothing else.

const PP_WORK_STATES = ['TODO', 'IN_PROGRESS', 'RESUBMITTED', 'WONT_FIX'];

function ppWorkParseId_(id) {
  if (typeof id !== 'string' || !id || id.length > 32) throw apiError_('INVALID_INPUT');
  return id;
}

// '' or an active user holding pp.cases.edit.
function ppWorkValidAssignee_(svc, v) {
  if (v === '') return '';
  const user = typeof v === 'string' && CONFIG.USERNAME_RE.test(v) ? findUser_(svc, v) : null;
  if (!user || user.active !== 'TRUE' || !can_(user.role, 'pp.cases.edit')) throw apiError_('INVALID_INPUT', 'ผู้รับผิดชอบไม่ถูกต้อง');
  return user.username;
}

// { state?, assignee?, note? } validated; the note is trimmed and has its IDs masked.
function ppWorkParseEdit_(svc, p) {
  const edit = {};
  if (p.state !== undefined) {
    if (PP_WORK_STATES.indexOf(p.state) === -1) throw apiError_('INVALID_INPUT', 'สถานะไม่ถูกต้อง');
    edit.state = p.state;
  }
  if (p.assignee !== undefined) edit.assignee = ppWorkValidAssignee_(svc, p.assignee);
  if (p.note !== undefined) {
    if (typeof p.note !== 'string') throw apiError_('INVALID_INPUT');
    const note = maskIdsInText_(p.note.trim());
    if (note.length > CONFIG.PP_NOTE_MAX) throw apiError_('INVALID_INPUT', 'หมายเหตุต้องไม่เกิน ' + CONFIG.PP_NOTE_MAX + ' ตัวอักษร');
    edit.note = note;
  }
  if (edit.state === undefined && edit.assignee === undefined && edit.note === undefined) {
    throw apiError_('INVALID_INPUT', 'ไม่มีข้อมูลที่จะเปลี่ยน');
  }
  return edit;
}

// One work row for the browser: the EXC row of the live slot (or null for a closed case) with the case's staff fields.
function ppWorkRowOut_(c, e, ctx) {
  const o = {
    id: c.case_id, type: e ? e.type : c.exc_type, level: e ? e.level : '', score: e ? ppNum_(e.score) : 0,
    risk: e ? ppNum_(e.risk) : 0, days: e ? ppNum_(e.days) : 0,
    reason: e ? e.reason : '', recommendation: e ? e.recommendation : '',
    fund: e ? e.fund : c.fund, month: e ? e.month : c.month, service: e ? e.service : c.service_label,
    state: c.manual_state, assignee: c.assignee, note: c.note, open: c.open === 'TRUE', updatedAt: c.updated_at,
  };
  if (e) { o.hn = e.hn; o.cid = e.cid; o.name = e.name; }
  return maskPerson_(o, PP_PERSON_FIELDS, ctx);
}

// pp.work.list {fy, type?, level?, fund?, month?, state?, assignee?, mine?, page} (view.individual)
function ppWorkList_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  const type = ppParseText_(p.type, 100), level = ppParseText_(p.level, 40), fund = ppParseText_(p.fund, 200);
  const month = ppParseMonth_(p.month), assignee = ppParseText_(p.assignee, 64);
  const state = p.state === undefined || p.state === '' ? 'open' : p.state;
  if (state !== 'open' && state !== 'closed' && PP_WORK_STATES.indexOf(state) === -1) throw apiError_('INVALID_INPUT', 'สถานะไม่ถูกต้อง');
  if (p.mine !== undefined && typeof p.mine !== 'boolean') throw apiError_('INVALID_INPUT');
  const page = p.page === undefined ? 1 : p.page;
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) throw apiError_('INVALID_INPUT');
  const size = CONFIG.PP_PAGE_SIZE;

  const cases = svc.store('pp').read('CASES').filter(function (c) { return String(c.fy) === String(fy); });
  let base;
  if (state === 'closed') {
    base = cases.filter(function (c) { return c.open === 'FALSE'; }).map(function (c) { return { c: c, e: null }; });
    base.sort(function (a, b) { return a.c.updated_at < b.c.updated_at ? 1 : a.c.updated_at > b.c.updated_at ? -1 : 0; });
  } else {
    const byId = Object.create(null);
    cases.forEach(function (c) { if (c.open === 'TRUE') byId[c.case_id] = c; });
    base = [];
    ppReadSlot_(svc, fy, 'EXC').forEach(function (e) { if (byId[e.case_id]) base.push({ c: byId[e.case_id], e: e }); });
    base.sort(function (a, b) { return ppNum_(b.e.score) - ppNum_(a.e.score); });
  }

  const facet = { types: {}, funds: {}, months: {}, assignees: {} };
  base.forEach(function (x) {
    const r = x.e || x.c;
    facet.types[x.e ? x.e.type : x.c.exc_type] = true;
    facet.funds[r.fund] = true;
    facet.months[r.month] = true;
    if (x.c.assignee) facet.assignees[x.c.assignee] = true;
  });
  const me = ctx.user ? ctx.user.username : '';
  const rows = base.filter(function (x) {
    const r = x.e || x.c;
    if (type && (x.e ? x.e.type : x.c.exc_type) !== type) return false;
    if (level && (!x.e || x.e.level !== level)) return false;
    if (fund && r.fund !== fund) return false;
    if (month && r.month !== month) return false;
    if (state !== 'open' && state !== 'closed' && x.c.manual_state !== state) return false;
    if (assignee && x.c.assignee !== assignee) return false;
    if (p.mine === true && x.c.assignee !== me) return false;
    return true;
  });
  const start = (page - 1) * size;
  audit_(svc, ctx, 'view.individual', 'pp.work', String(fy), { page: page });
  return Object.assign({
    rows: rows.slice(start, start + size).map(function (x) { return ppWorkRowOut_(x.c, x.e, ctx); }),
    total: rows.length, page: page, pages: Math.max(1, Math.ceil(rows.length / size)),
    facets: {
      types: Object.keys(facet.types).sort(), funds: Object.keys(facet.funds).sort(),
      months: Object.keys(facet.months).sort(), assignees: Object.keys(facet.assignees).sort(),
    },
  }, ppListMeta_(svc, fy));
}

function ppWorkFindCase_(cases, id) {
  for (let i = 0; i < cases.length; i++) if (cases[i].case_id === id) return cases[i];
  throw apiError_('INVALID_INPUT', 'ไม่พบงานนี้');
}

// pp.work.get {fy, id} (view.individual): the case, its services and statements (statement id = random stm_id), its log, and cases sharing a service.
function ppWorkGet_(params, ctx, svc) {
  const p = params || {};
  const fy = ppSetFy_(p.fy);
  const id = ppWorkParseId_(p.id);
  const store = svc.store('pp');
  const all = store.read('CASES');
  const c = ppWorkFindCase_(all, id);
  const exc = ppReadSlot_(svc, fy, 'EXC').filter(function (r) { return r.case_id === id; })[0] || null;

  let services = [], statements = [];
  if (exc) {
    const split = function (s) { return String(s || '').split(',').filter(function (x) { return x; }); };
    const wantSvc = split(exc.svc_ids), wantStm = split(exc.stm_ids);
    const svcById = {}, stmById = {};
    ppReadSlot_(svc, fy, 'SVC').forEach(function (r) { svcById[r.svc_id] = r; });
    ppReadSlot_(svc, fy, 'STM').forEach(function (r) { stmById[r.stm_id] = r; });
    services = wantSvc.filter(function (x) { return svcById[x]; }).map(function (x) { return ppServiceOut_(svcById[x], ctx); });
    statements = wantStm.filter(function (x) { return stmById[x]; }).map(function (x) {
      const s = stmById[x];
      return { id: s.stm_id, rep: s.rep, date: s.date, pp: ppNum_(s.pp), status: s.status };
    });
  }

  const history = store.read('CASE_LOG').filter(function (l) { return l.case_id === id; }).map(function (l) {
    return { ts: l.ts, username: l.username, from_state: l.from_state, to_state: l.to_state, note: l.note, source: l.source };
  });

  let mine = [];
  try { mine = JSON.parse(c.svc_keys || '[]'); } catch (err) { mine = []; }
  const keys = Object.create(null);
  mine.forEach(function (k) { keys[k] = true; });
  const related = all.filter(function (o) {
    if (o.case_id === id || String(o.fy) !== String(c.fy)) return false;
    let theirs = [];
    try { theirs = JSON.parse(o.svc_keys || '[]'); } catch (err) { theirs = []; }
    return theirs.some(function (k) { return keys[k]; });
  }).map(function (o) {
    return { case_id: o.case_id, exc_type: o.exc_type, manual_state: o.manual_state, note: o.note, open: o.open === 'TRUE' };
  });

  audit_(svc, ctx, 'view.individual', 'pp.work', id, { get: true });
  return { case: ppWorkRowOut_(c, exc, ctx), services: services, statements: statements, history: history, related: related };
}

// Applies an edit to a CASES row in place; returns the CASE_LOG row.
function ppWorkApply_(c, edit, username, now) {
  const from = c.manual_state;
  if (edit.state !== undefined) c.manual_state = edit.state;
  if (edit.assignee !== undefined) c.assignee = edit.assignee;
  if (edit.note !== undefined) c.note = edit.note;
  if (c.manual_state === 'WONT_FIX' && String(c.note || '').trim() === '') {
    throw apiError_('INVALID_INPUT', 'สถานะ "ไม่แก้" ต้องระบุหมายเหตุ');
  }
  c.updated_at = now;
  c.updated_by = username;
  return {
    ts: now, case_key: c.case_key, case_id: c.case_id, username: username, from_state: from, to_state: c.manual_state,
    note: edit.note === undefined ? '' : edit.note, source: 'user',
  };
}

// Under the lock: re-reads CASES, applies the edit to the targets, writes only the staff columns, logs and audits.
function ppWorkApplyAll_(svc, ctx, ids, edit) {
  return svc.lock.withLock(function () {
    const store = svc.store('pp');
    const cases = store.read('CASES');
    const byId = Object.create(null);
    cases.forEach(function (c) { if (!(c.case_id in byId)) byId[c.case_id] = c; });
    const now = svc.clock.nowIso();
    const logs = [], patches = Object.create(null);
    // All edits are applied in memory first; a WONT_FIX without a note throws before anything is written.
    ids.forEach(function (id) {
      const c = byId[id];
      if (!c) throw apiError_('INVALID_INPUT', 'ไม่พบงานนี้');
      logs.push(ppWorkApply_(c, edit, ctx.user.username, now));
      patches[id] = { manual_state: c.manual_state, assignee: c.assignee, note: c.note, updated_at: c.updated_at, updated_by: c.updated_by };
    });
    store.patchMany('CASES', 'case_id', patches);
    store.append('CASE_LOG', logs);
    svc.store('core').append('AUDIT', ids.map(function (id) {
      return {
        ts: now, username: ctx.user.username, role: ctx.role, action: 'pp.case.update', module: 'pp', target: id,
        detail: JSON.stringify({ state: edit.state === undefined ? '' : edit.state, assigned: edit.assignee !== undefined }),
      };
    }));
    return ids.length;
  });
}

// pp.work.update {id, state?, assignee?, note?} (pp.cases.edit)
function ppWorkUpdate_(params, ctx, svc) {
  const p = params || {};
  const id = ppWorkParseId_(p.id);
  const edit = ppWorkParseEdit_(svc, p);
  ppWorkApplyAll_(svc, ctx, [id], edit);
  const c = ppWorkFindCase_(svc.store('pp').read('CASES'), id);
  return { id: id, state: c.manual_state, assignee: c.assignee, note: c.note, open: c.open === 'TRUE', updatedAt: c.updated_at };
}

// pp.work.bulkUpdate {ids, state?, assignee?, note?} (pp.cases.edit)
function ppWorkBulkUpdate_(params, ctx, svc) {
  const p = params || {};
  if (!Array.isArray(p.ids) || !p.ids.length || p.ids.length > CONFIG.PP_BULK_MAX) throw apiError_('INVALID_INPUT');
  const seen = Object.create(null), ids = [];
  p.ids.forEach(function (x) {
    const id = ppWorkParseId_(x);
    if (!seen[id]) { seen[id] = true; ids.push(id); }
  });
  const edit = ppWorkParseEdit_(svc, p);
  return { updated: ppWorkApplyAll_(svc, ctx, ids, edit) };
}

// pp.work.assignees (pp.cases.edit)
function ppWorkAssignees_(params, ctx, svc) {
  return svc.store('core').read('USERS')
    .filter(function (u) { return u.active === 'TRUE' && can_(u.role, 'pp.cases.edit'); })
    .map(function (u) { return { username: u.username, displayName: u.display_name }; });
}
