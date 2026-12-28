// Seamless For DMIS — follow-up cases ("งานติดตาม"): recompute from REP items, restate, and the dmis.cases.* actions.
// case_key carries the full PID and never leaves the backend; the browser refers to a case by its random case_id.

const DMIS_CASE_STATES = ['TODO', 'IN_PROGRESS', 'RESUBMITTED', 'PAID', 'WONT_FIX', 'NO_ACTION'];
const DMIS_OPEN_STATES = ['TODO', 'IN_PROGRESS', 'RESUBMITTED'];
const DMIS_BULK_MAX = 5000;
const DMIS_NOTE_MAX = 500;

// Version of the DMIS data; caches key on it. Actions that change data bump it once per request.
function dmisVersion_(svc) {
  return svc.props.get('DMIS_VER') || '0';
}

function dmisBumpVersion_(svc) {
  const next = String((Number(dmisVersion_(svc)) || 0) + 1);
  svc.props.set('DMIS_VER', next);
  return next;
}

// DNAP (HIV) rows, cases and history reach only roles with dmis.dnap.individual.
function dmisCanSeeFund_(ctx, fund) {
  return fund !== 'DNAP' || can_(ctx && ctx.role, 'dmis.dnap.individual');
}

// 'YYYY-MM-DD' -> whole days since 1970-01-01 (UTC, no timezone drift), or null.
function dmisDayNum_(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
}

function dmisDeadline_(serviceDate, days) {
  const start = dmisDayNum_(serviceDate);
  if (start === null || !days) return '';
  return new Date((start + days) * 86400000).toISOString().slice(0, 10);
}

// code -> false for codes marked unfixable; any code missing from DENY_CODES counts as fixable.
function dmisFixableMap_(codeRows) {
  const map = Object.create(null);
  codeRows.forEach(function (r) { map[r.code] = r.fixable !== 'N'; });
  return map;
}

// fund code -> { days: positive integer or 0 (no deadline), assignee }.
function dmisFundMap_(fundRows) {
  const map = Object.create(null);
  fundRows.forEach(function (r) {
    const d = /^\d+$/.test(String(r.deadline_days || '')) ? Number(r.deadline_days) : 0;
    map[r.code] = { days: d, assignee: r.assignee || '' };
  });
  return map;
}

function dmisCaseEnv_(store) {
  return { fixable: dmisFixableMap_(store.read('DENY_CODES')), funds: dmisFundMap_(store.read('FUNDS')) };
}

// Sets state, failed_n and deadline_date of a CASES row from its stored fields (derived_state, resubmit_count,
// deny_rep_dates, manual_*, last_code, service_date) and the current DENY_CODES/FUNDS settings.
function dmisApplyState_(c, env) {
  const derived = {
    derived: c.derived_state,
    resubmit_count: Number(c.resubmit_count) || 0,
    deny_rep_dates: c.deny_rep_dates ? String(c.deny_rep_dates).split(',') : [],
  };
  const st = dmisCaseState_(derived, { manual_state: c.manual_state, manual_state_at: c.manual_state_at }, env.fixable[c.last_code] !== false);
  const fund = env.funds[c.fund];
  c.state = st.state;
  c.failed_n = String(st.failed_n);
  c.deadline_date = dmisDeadline_(c.service_date, fund ? fund.days : 0);
}

function dmisCaseRowChanged_(a, b) {
  return SCHEMA.dmis.CASES.some(function (col) {
    if (col === 'updated_at') return false;
    return String(a[col] == null ? '' : a[col]) !== String(b[col] == null ? '' : b[col]);
  });
}

function dmisLogRow_(ts, c, from, to, username, note, source) {
  return { ts: ts, case_key: c.case_key, case_id: c.case_id, username: username, from_state: from, to_state: to, note: note, source: source };
}

function dmisNewCaseId_(svc) {
  return svc.crypto.uuid().replace(/-/g, '').slice(0, 16);
}

function dmisActiveRepDates_(store) {
  const dates = Object.create(null);
  store.read('REPS').forEach(function (r) { if (r.state === 'active') dates[r.rep_no] = r.rep_date; });
  return dates;
}

// Item rows in REP order (rep_date, rep_no), sheet order within a REP — the order dmisDeriveCase_ walks.
function dmisSortByRep_(rows, repDates) {
  return rows.slice().sort(function (a, b) {
    const da = repDates[a.rep_no] || '';
    const db = repDates[b.rep_no] || '';
    if (da !== db) return da < db ? -1 : 1;
    return a.rep_no < b.rep_no ? -1 : a.rep_no > b.rep_no ? 1 : 0;
  });
}

// Writes edited CASES rows ([{ prev, next }]) by the columns that differ in any of them, updated_at then state last: a
// run that stops midway leaves the old state, so doing it again still sees and logs the change. The whole sheet is
// not rewritten: with tens of thousands of rows that can stop midway.
function dmisPatchCases_(store, pairs) {
  const differs = function (p, col) {
    return String(p.prev[col] == null ? '' : p.prev[col]) !== String(p.next[col] == null ? '' : p.next[col]);
  };
  const last = ['updated_at', 'state'];
  const cols = SCHEMA.dmis.CASES.filter(function (c) { return last.indexOf(c) === -1; }).concat(last)
    .filter(function (c) { return pairs.some(function (p) { return differs(p, c); }); });
  if (!cols.length) return;
  const patches = {};
  pairs.forEach(function (p) {
    const patch = {};
    cols.forEach(function (c) { patch[c] = p.next[c]; });
    patches[p.next.case_key] = patch;
  });
  store.patchMany('CASES', 'case_key', patches);
}

// Rebuilds the cases of the given keys of one fund from ITEMS of active REPs, plus those of `rep` when given (an
// import being committed, not active yet). Callers hold the lock (re-entrant) and bump the DMIS version themselves.
// New cases are appended and changed ones patched; only a removed case (a deleted REP) rewrites CASES. Writes
// CASE_LOG once. Nothing is written when nothing changed.
function dmisRecomputeCases_(svc, fund, keys, source, actor, rep) {
  return svc.lock.withLock(function () {
    const out = { total: 0, opened: 0, paid: 0, changed: 0, removed: 0 };
    const want = Object.create(null);
    (keys || []).forEach(function (k) { want[k] = true; });
    const keyList = Object.keys(want);
    if (!keyList.length) return out;

    const store = svc.store('dmis');
    const repDates = dmisActiveRepDates_(store);
    if (rep) repDates[rep.rep_no] = rep.rep_date;
    const byKey = Object.create(null);
    store.read('ITEMS_' + fund).forEach(function (r) {
      if (want[r.case_key] && r.rep_no in repDates) (byKey[r.case_key] = byKey[r.case_key] || []).push(r);
    });
    const cases = store.read('CASES');
    const at = Object.create(null);
    cases.forEach(function (c, i) { at[c.case_key] = i; });
    const env = dmisCaseEnv_(store);
    const fundInfo = env.funds[fund];
    const now = svc.clock.nowIso();
    const removed = Object.create(null);
    const logs = [];
    const added = [];
    const edited = [];

    keyList.forEach(function (key) {
      const rows = dmisSortByRep_(byKey[key] || [], repDates);
      const d = dmisDeriveCase_(rows, repDates);
      const prev = key in at ? cases[at[key]] : null;
      if (!d) {
        if (!prev) return;
        removed[at[key]] = true;
        out.removed++;
        logs.push(dmisLogRow_(now, prev, prev.state, '', actor, '', source));
        return;
      }
      const first = rows.filter(function (r) { return r.rep_no === d.first_rep; })[0];
      const transIds = [];
      rows.forEach(function (r) { if (r.trans_id && transIds.indexOf(r.trans_id) === -1) transIds.push(r.trans_id); });
      const next = {
        case_key: key, case_id: prev ? prev.case_id : dmisNewCaseId_(svc), fund: fund,
        pid: first.pid, name: first.name, right: first.right, service_date: first.service_date, item: dmisNormItem_(first.item),
        claim_amount: String(d.claim_amount),
        first_rep: d.first_rep, first_rep_date: d.first_rep_date, first_code: d.first_code,
        last_rep: d.last_rep, last_rep_date: d.last_rep_date, last_code: d.last_code,
        resubmit_count: String(d.resubmit_count), derived_state: d.derived,
        deny_rep_dates: d.deny_rep_dates.join(','), trans_ids: transIds.join(','),
        manual_state: prev ? prev.manual_state : '', manual_state_at: prev ? prev.manual_state_at : '',
        manual_by: prev ? prev.manual_by : '',
        assignee: prev ? prev.assignee : (fundInfo ? fundInfo.assignee : ''), note: prev ? prev.note : '',
        recovered_amount: String(d.recovered_amount), paid_rep: d.paid_rep, paid_rep_date: d.paid_rep_date,
        deadline_date: '', state: '', failed_n: '0', updated_at: prev ? prev.updated_at : now,
      };
      dmisApplyState_(next, env);
      if (!prev || dmisCaseRowChanged_(prev, next)) {
        next.updated_at = now;
        if (prev) edited.push({ prev: prev, next: next }); else added.push(next);
      }
      const from = prev ? prev.state : '';
      if (from !== next.state) {
        logs.push(dmisLogRow_(now, next, from, next.state, actor, '', source));
        out.changed++;
      }
      if (prev) cases[at[key]] = next; else cases.push(next);
      out.total++;
      if (DMIS_OPEN_STATES.indexOf(next.state) !== -1) out.opened++;
      if (next.state === 'PAID') out.paid++;
    });

    if (out.removed) {
      store.writeAll('CASES', cases.filter(function (c, i) { return !removed[i]; }));
    } else {
      dmisPatchCases_(store, edited);
      if (added.length) store.append('CASES', added);
    }
    if (logs.length) store.append('CASE_LOG', logs);
    return out;
  });
}

// Re-derives state/failed_n/deadline_date from CASES alone (after a settings change) for rows matching pred.
// Logs state changes; returns how many rows changed. Does not bump the version.
// Writes only the columns it changes: rewriting all of CASES once stopped midway on ~17,000 rows. state goes last, so
// a run that stops before it leaves the old state, and the next run still sees and logs the change.
function dmisRestateCases_(svc, pred, source, actor) {
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const cases = store.read('CASES');
    const env = dmisCaseEnv_(store);
    const now = svc.clock.nowIso();
    const logs = [];
    const patches = {};
    let changed = 0;
    cases.forEach(function (c) {
      if (!pred(c)) return;
      const before = [c.state, c.failed_n, c.deadline_date];
      dmisApplyState_(c, env);
      if (c.state === before[0] && c.failed_n === before[1] && c.deadline_date === before[2]) return;
      changed++;
      patches[c.case_id] = { deadline_date: c.deadline_date, failed_n: c.failed_n, updated_at: now, state: c.state };
      if (c.state !== before[0]) logs.push(dmisLogRow_(now, c, before[0], c.state, actor, '', source));
    });
    if (changed) store.patchMany('CASES', 'case_id', patches);
    if (logs.length) store.append('CASE_LOG', logs);
    return changed;
  });
}

// The only shape a case leaves the backend in: no case_key, PID and name masked unless the session is unmasked.
function dmisMaskCase_(c, ctx, today) {
  const unmasked = !!(ctx && ctx.unmasked);
  const t = dmisDayNum_(today);
  const first = dmisDayNum_(c.first_rep_date);
  const due = dmisDayNum_(c.deadline_date);
  return {
    id: c.case_id,
    fund: c.fund,
    code: c.last_code,
    pid: unmasked ? c.pid : maskId_(c.pid),
    name: unmasked ? c.name : maskName_(c.name),
    service_date: c.service_date,
    item: c.item,
    claim_amount: Number(c.claim_amount) || 0,
    state: c.state,
    failed_n: Number(c.failed_n) || 0,
    resubmit_count: Number(c.resubmit_count) || 0,
    assignee: c.assignee,
    note: c.note,
    recovered_amount: Number(c.recovered_amount) || 0,
    first_rep_date: c.first_rep_date,
    age_days: t === null || first === null ? 0 : t - first,
    deadline_date: c.deadline_date,
    remaining_days: t === null || due === null ? null : due - t,
  };
}

// PID / ID text without separators (spaces, dots, dashes, underscores, slashes) and with Arabic digits.
function dmisIdNorm_(s) {
  return thaiToArabic_(String(s == null ? '' : s)).replace(/[\s.\-‐-―_\/]/g, '').toUpperCase();
}

// Search: trans_id matches exactly; a PID matches whole (after separators) while masked, as a substring when unmasked,
// so masked users cannot rebuild a PID piece by piece.
function dmisCaseMatchesQuery_(c, q, ctx) {
  if (c.trans_ids && String(c.trans_ids).split(',').indexOf(q) !== -1) return true;
  const needle = dmisIdNorm_(q);
  if (!needle) return false;
  const pid = dmisIdNorm_(c.pid);
  return ctx && ctx.unmasked ? pid.indexOf(needle) !== -1 : pid === needle;
}

// The list filter (also bulkUpdate's filter). Throws INVALID_INPUT on a malformed value.
function dmisParseCaseFilter_(p) {
  const src = p || {};
  const pick = function (k, d) { return src[k] === undefined ? d : src[k]; };
  const f = {
    fund: pick('fund', 'OVERVIEW'), code: pick('code', ''), state: pick('state', ''), assignee: pick('assignee', ''),
    failedOnly: pick('failedOnly', false), fy: pick('fy', ''), q: pick('q', ''),
  };
  if (typeof f.fund !== 'string' || (f.fund !== 'OVERVIEW' && !/^[A-Z]{2,8}$/.test(f.fund))) throw apiError_('INVALID_INPUT');
  if (typeof f.code !== 'string' || f.code.length > 20) throw apiError_('INVALID_INPUT');
  if (typeof f.state !== 'string' || (f.state !== '' && DMIS_CASE_STATES.indexOf(f.state) === -1)) throw apiError_('INVALID_INPUT');
  if (typeof f.assignee !== 'string' || f.assignee.length > 32) throw apiError_('INVALID_INPUT');
  if (typeof f.failedOnly !== 'boolean') throw apiError_('INVALID_INPUT');
  f.fy = f.fy === '' || f.fy === 'all' ? null : tlmParseFy_(f.fy);
  if (typeof f.q !== 'string' || f.q.length > 100) throw apiError_('INVALID_INPUT');
  f.q = f.q.trim();
  return f;
}

// Cases of the filter's fund that the caller may see: OVERVIEW drops DNAP without dmis.dnap.individual,
// an explicit DNAP without it is FORBIDDEN.
function dmisScopeCases_(cases, fund, ctx) {
  if (fund === 'OVERVIEW') return cases.filter(function (c) { return dmisCanSeeFund_(ctx, c.fund); });
  if (!dmisCanSeeFund_(ctx, fund)) throw apiError_('FORBIDDEN');
  return cases.filter(function (c) { return c.fund === fund; });
}

function dmisCaseMatches_(c, f, ctx) {
  if (f.code && c.last_code !== f.code) return false;
  if (f.state && c.state !== f.state) return false;
  if (f.assignee && c.assignee !== f.assignee) return false;
  if (f.failedOnly && !(Number(c.failed_n) > 0)) return false;
  if (f.fy !== null && fyOfYmd_(c.first_rep_date) !== f.fy) return false;
  if (f.q && !dmisCaseMatchesQuery_(c, f.q, ctx)) return false;
  return true;
}

// Least remaining time first (no deadline last), then the larger claim; ties keep sheet order.
function dmisCaseOrder_(a, b) {
  const da = a.deadline_date || '';
  const db = b.deadline_date || '';
  if (da !== db) {
    if (!da) return 1;
    if (!db) return -1;
    return da < db ? -1 : 1;
  }
  return (Number(b.claim_amount) || 0) - (Number(a.claim_amount) || 0);
}

function dmisCasesList_(params, ctx, svc) {
  const p = params || {};
  const f = dmisParseCaseFilter_(p);
  const page = p.page === undefined ? 1 : p.page;
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) throw apiError_('INVALID_INPUT');
  const size = CONFIG.DMIS_PAGE_SIZE;

  const scoped = dmisScopeCases_(svc.store('dmis').read('CASES'), f.fund, ctx);
  let openCount = 0;
  let openAmount = 0;
  const codes = Object.create(null);
  scoped.forEach(function (c) {
    if (DMIS_OPEN_STATES.indexOf(c.state) !== -1) { openCount++; openAmount += Number(c.claim_amount) || 0; }
    if (c.last_code) codes[c.last_code] = true;
  });
  const rows = scoped.filter(function (c) { return dmisCaseMatches_(c, f, ctx); }).sort(dmisCaseOrder_);
  const today = svc.clock.today();
  const start = (page - 1) * size;
  const out = rows.slice(start, start + size).map(function (c) { return dmisMaskCase_(c, ctx, today); });
  audit_(svc, ctx, 'view.individual', 'dmis.cases', f.fund, { page: page, hasQuery: f.q !== '' });
  return {
    rows: out, total: rows.length, page: page, pageSize: size,
    openCount: openCount, openAmount: dmisRound2_(openAmount), codes: Object.keys(codes).sort(),
  };
}

function dmisParseCaseId_(id) {
  if (typeof id !== 'string' || !id || id.length > 32) throw apiError_('INVALID_INPUT');
  return id;
}

function dmisFindCase_(cases, id) {
  for (let i = 0; i < cases.length; i++) if (cases[i].case_id === id) return cases[i];
  throw apiError_('INVALID_INPUT', 'ไม่พบงานนี้');
}

// '' or an active user whose role may edit cases (the dmis.assignees list).
function dmisValidAssignee_(svc, v) {
  if (v === '') return '';
  const user = typeof v === 'string' && CONFIG.USERNAME_RE.test(v) ? findUser_(svc, v) : null;
  if (!user || user.active !== 'TRUE' || !can_(user.role, 'dmis.cases.edit')) throw apiError_('INVALID_INPUT', 'ผู้รับผิดชอบไม่ถูกต้อง');
  return user.username;
}

// { state?, assignee?, note? } of update/bulkUpdate, validated; the note is trimmed and has its IDs masked.
function dmisParseCaseEdit_(svc, p) {
  const edit = {};
  if (p.state !== undefined) {
    if (DMIS_MANUAL_STATES.indexOf(p.state) === -1) throw apiError_('INVALID_INPUT', 'สถานะไม่ถูกต้อง');
    edit.state = p.state;
  }
  if (p.assignee !== undefined) edit.assignee = dmisValidAssignee_(svc, p.assignee);
  if (p.note !== undefined) {
    if (typeof p.note !== 'string') throw apiError_('INVALID_INPUT');
    const note = p.note.trim();
    if (note.length > DMIS_NOTE_MAX) throw apiError_('INVALID_INPUT', 'หมายเหตุต้องไม่เกิน ' + DMIS_NOTE_MAX + ' ตัวอักษร');
    edit.note = maskIdsInText_(note);
  }
  if (edit.state === undefined && edit.assignee === undefined && edit.note === undefined) {
    throw apiError_('INVALID_INPUT', 'ไม่มีข้อมูลที่จะเปลี่ยน');
  }
  return edit;
}

// Applies a manual edit to a (non-PAID) CASES row in place and re-derives its state. Returns the CASE_LOG row,
// or null for an assignee-only edit that leaves the state as it was.
function dmisApplyEdit_(c, edit, username, now, env) {
  const from = c.state;
  if (edit.state !== undefined) {
    c.manual_state = edit.state;
    c.manual_state_at = now;
    c.manual_by = username;
  }
  if (edit.assignee !== undefined) c.assignee = edit.assignee;
  if (edit.note !== undefined) c.note = edit.note;
  if (c.manual_state === 'WONT_FIX' && String(c.note || '').trim().length < 3) {
    throw apiError_('INVALID_INPUT', 'สถานะ "ไม่แก้" ต้องระบุเหตุผลอย่างน้อย 3 ตัวอักษร');
  }
  dmisApplyState_(c, env);
  c.updated_at = now;
  if (c.state === from && edit.state === undefined && edit.note === undefined) return null;
  return dmisLogRow_(now, c, from, c.state, username, edit.note === undefined ? '' : edit.note, 'manual');
}

function dmisCasesUpdate_(params, ctx, svc) {
  const p = params || {};
  const id = dmisParseCaseId_(p.id);
  const edit = dmisParseCaseEdit_(svc, p);
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const c = dmisFindCase_(store.read('CASES'), id);
    if (!dmisCanSeeFund_(ctx, c.fund)) throw apiError_('FORBIDDEN');
    if (c.state === 'PAID') throw apiError_('CONFLICT', 'งานนี้ได้ชดเชยแล้ว');
    const now = svc.clock.nowIso();
    const log = dmisApplyEdit_(c, edit, ctx.user.username, now, dmisCaseEnv_(store));
    const patch = {};
    ['manual_state', 'manual_state_at', 'manual_by', 'assignee', 'note', 'state', 'failed_n', 'deadline_date', 'updated_at']
      .forEach(function (k) { patch[k] = c[k]; });
    if (!store.update('CASES', 'case_id', id, patch)) throw apiError_('INTERNAL');
    if (log) store.append('CASE_LOG', [log]);
    audit_(svc, ctx, 'case.update', 'dmis', c.case_id, { state: edit.state === undefined ? '' : edit.state, assigned: edit.assignee !== undefined });
    dmisBumpVersion_(svc);
    return dmisMaskCase_(c, ctx, svc.clock.today());
  });
}

function dmisCasesBulkUpdate_(params, ctx, svc) {
  const p = params || {};
  if ((p.ids === undefined) === (p.filter === undefined)) throw apiError_('INVALID_INPUT', 'ต้องระบุ ids หรือ filter อย่างใดอย่างหนึ่ง');
  let ids = null;
  let filter = null;
  if (p.ids !== undefined) {
    if (!Array.isArray(p.ids) || !p.ids.length || p.ids.length > DMIS_BULK_MAX) throw apiError_('INVALID_INPUT');
    const seen = Object.create(null);
    ids = [];
    p.ids.forEach(function (x) {
      const id = dmisParseCaseId_(x);
      if (!seen[id]) { seen[id] = true; ids.push(id); }
    });
  } else {
    if (!p.filter || typeof p.filter !== 'object' || Array.isArray(p.filter)) throw apiError_('INVALID_INPUT');
    filter = dmisParseCaseFilter_(p.filter);
  }
  const edit = dmisParseCaseEdit_(svc, p);
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const cases = store.read('CASES');
    let targets;
    if (ids) {
      const byId = Object.create(null);
      cases.forEach(function (c) { byId[c.case_id] = c; });
      targets = ids.map(function (id) {
        if (!byId[id]) throw apiError_('INVALID_INPUT', 'ไม่พบงานนี้');
        return byId[id];
      });
      targets.forEach(function (c) { if (!dmisCanSeeFund_(ctx, c.fund)) throw apiError_('FORBIDDEN'); });
    } else {
      targets = dmisScopeCases_(cases, filter.fund, ctx).filter(function (c) { return dmisCaseMatches_(c, filter, ctx); });
    }
    const env = dmisCaseEnv_(store);
    const now = svc.clock.nowIso();
    const logs = [];
    const edited = [];
    let updated = 0;
    let skipped = 0;
    // Every edit is applied in memory first; a WONT_FIX without a reason throws before anything is written.
    targets.forEach(function (c) {
      if (c.state === 'PAID') { skipped++; return; }
      const prev = Object.assign({}, c);
      const log = dmisApplyEdit_(c, edit, ctx.user.username, now, env);
      edited.push({ prev: prev, next: c });
      if (log) logs.push(log);
      updated++;
    });
    dmisPatchCases_(store, edited);
    if (logs.length) store.append('CASE_LOG', logs);
    audit_(svc, ctx, 'case.bulkUpdate', 'dmis', filter ? filter.fund : '-',
      { updated: updated, state: edit.state === undefined ? '' : edit.state, byFilter: !!filter });
    if (updated) dmisBumpVersion_(svc);
    return { updated: updated, skipped: skipped };
  });
}

function dmisCasesHistory_(params, ctx, svc) {
  const id = dmisParseCaseId_(params && params.id);
  const store = svc.store('dmis');
  const c = dmisFindCase_(store.read('CASES'), id);
  if (!dmisCanSeeFund_(ctx, c.fund)) throw apiError_('FORBIDDEN');
  const repDates = dmisActiveRepDates_(store);
  const items = store.read('ITEMS_' + c.fund).filter(function (r) { return r.case_key === c.case_key && r.rep_no in repDates; });
  const reps = [];
  dmisSortByRep_(items, repDates).forEach(function (r) {
    let g = reps.length ? reps[reps.length - 1] : null;
    if (!g || g.rep_no !== r.rep_no) { g = { rep_no: r.rep_no, rep_date: repDates[r.rep_no], rows: [] }; reps.push(g); }
    g.rows.push({
      trans_id: r.trans_id, status: r.status, deny_code: r.deny_code,
      claim: dmisNum_(r.claim), pay: dmisNum_(r.pay), deny: dmisNum_(r.deny), add: dmisNum_(r.add),
    });
  });
  const log = store.read('CASE_LOG').filter(function (l) { return l.case_key === c.case_key; }).map(function (l) {
    return { ts: l.ts, username: l.username, from_state: l.from_state, to_state: l.to_state, note: l.note, source: l.source };
  });
  audit_(svc, ctx, 'view.individual', 'dmis.cases', c.case_id, {});
  return { case: dmisMaskCase_(c, ctx, svc.clock.today()), reps: reps, log: log };
}

function dmisAssignees_(params, ctx, svc) {
  return svc.store('core').read('USERS')
    .filter(function (u) { return u.active === 'TRUE' && can_(u.role, 'dmis.cases.edit'); })
    .map(function (u) { return { username: u.username, displayName: u.display_name }; });
}
