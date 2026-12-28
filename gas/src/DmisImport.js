// Seamless For DMIS — REP import (precheck, begin, chunk, commit), REP deletion and import history.
// One import runs at a time hospital-wide: the DMIS_IMPORT_ACTIVE script property is the guard, and every write
// below runs inside one svc.lock.withLock. A REP stays 'importing' (counted nowhere) until its commit succeeds.
// Errors name a bad row only as "แถวที่ n"; AUDIT carries the REP number, fund and row count, never patient data.

const DMIS_GUARD_PROP = 'DMIS_IMPORT_ACTIVE';
const DMIS_GUARD_BUSY = 'มีการนำเข้าไฟล์อยู่ กรุณารอสักครู่แล้วลองใหม่';
const DMIS_PRECHECK_MAX = 100;
const DMIS_DENY_CODES_MAX = 500;
const DMIS_DENY_CODE_RE = /^[A-Z0-9]{1,12}$/;
const DMIS_DENY_DESC_MAX = 300;
const DMIS_FILE_NAME_MAX = 200;
const DMIS_SEQ_MAX = 999;
const DMIS_IMPORTS_LIST_MAX = 200;

// The hospital code REP files must carry: SETTINGS dmis.hcode of IRC-Core, else CONFIG.DMIS_HCODE.
function dmisHcode_(svc) {
  let v = '';
  svc.store('core').read('SETTINGS').forEach(function (r) {
    if (r.key === 'dmis.hcode') v = String(r.value == null ? '' : r.value).trim();
  });
  return v || CONFIG.DMIS_HCODE;
}

// The guard { importId, username, at } or null.
function dmisReadGuard_(svc) {
  const raw = svc.props.get(DMIS_GUARD_PROP);
  if (!raw) return null;
  try {
    const g = JSON.parse(raw);
    return g && typeof g.importId === 'string' && typeof g.username === 'string' && typeof g.at === 'string' ? g : null;
  } catch (e) {
    return null;
  }
}

// A guard holds while its last activity is at most CONFIG.DMIS_IMPORT_IDLE_SEC old; after that it is stale.
function dmisGuardLive_(svc, g) {
  const at = g ? Date.parse(g.at) : NaN;
  return Number.isFinite(at) && svc.clock.nowMs() - at <= CONFIG.DMIS_IMPORT_IDLE_SEC * 1000;
}

function dmisSetGuard_(svc, importId, username) {
  svc.props.set(DMIS_GUARD_PROP, JSON.stringify({ importId: importId, username: username, at: svc.clock.nowIso() }));
}

// Chunk and commit: CONFLICT while another import holds a live guard (the one running import may not be joined).
function dmisRequireGuardFor_(svc, importId) {
  const g = dmisReadGuard_(svc);
  if (g && g.importId !== importId && dmisGuardLive_(svc, g)) throw apiError_('CONFLICT', DMIS_GUARD_BUSY);
}

function dmisClearGuard_(svc, importId) {
  const g = dmisReadGuard_(svc);
  if (g && g.importId === importId) svc.props.remove(DMIS_GUARD_PROP);
}

function dmisStringRow_(o) {
  const out = {};
  Object.keys(o).forEach(function (k) { out[k] = o[k] == null ? '' : String(o[k]); });
  return out;
}

// Removes every row of repNo from a sheet (one writeAll, only when something matched). Returns the removed rows.
function dmisDropRepRows_(store, sheet, repNo) {
  const kept = [];
  const dropped = [];
  store.read(sheet).forEach(function (r) { (r.rep_no === repNo ? dropped : kept).push(r); });
  if (dropped.length) store.writeAll(sheet, kept);
  return dropped;
}

function dmisParseImportId_(v) {
  if (typeof v !== 'string' || !v || v.length > 64) throw apiError_('INVALID_INPUT');
  return v;
}

// The REPS row of an import that is still open, else INVALID_INPUT.
function dmisFindImporting_(store, importId) {
  const reps = store.read('REPS');
  for (let i = 0; i < reps.length; i++) {
    if (reps[i].import_id === importId && reps[i].state === 'importing') return reps[i];
  }
  throw apiError_('INVALID_INPUT', 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่');
}

// Base name of the uploaded file, trimmed to DMIS_FILE_NAME_MAX characters.
function dmisFileName_(v) {
  if (typeof v !== 'string') throw apiError_('INVALID_INPUT');
  return v.split(/[\\/]/).pop().trim().slice(0, DMIS_FILE_NAME_MAX);
}

// [{ code, description }] of the file's DENY CODE table, validated; a code repeated in the file counts once.
function dmisParseDenyCodes_(list) {
  const bad = function () { return apiError_('INVALID_INPUT', 'รหัสไม่ชดเชยในไฟล์ไม่ถูกต้อง'); };
  if (!Array.isArray(list) || list.length > DMIS_DENY_CODES_MAX) throw bad();
  const seen = Object.create(null);
  const out = [];
  list.forEach(function (d) {
    if (!d || typeof d !== 'object') throw bad();
    const desc = d.description == null ? '' : d.description;
    if (typeof d.code !== 'string' || !DMIS_DENY_CODE_RE.test(d.code) || typeof desc !== 'string') throw bad();
    const text = desc.trim();
    if (text.length > DMIS_DENY_DESC_MAX) throw bad();
    if (seen[d.code]) return;
    seen[d.code] = true;
    out.push({ code: d.code, description: text });
  });
  return out;
}

// A fund code first seen in a file gets a FUNDS row the ADMIN can rename later.
function dmisEnsureFund_(store, fund) {
  if (store.read('FUNDS').some(function (f) { return f.code === fund; })) return;
  store.append('FUNDS', [{ code: fund, name_th: fund, description: '', icon: 'folder', deadline_days: '', assignee: '', sort: '999', active: 'Y' }]);
}

// DENY_CODES is unique by code across funds (dmisFixableMap_ keys it by code alone): a code with no row is added,
// fixable 'N' when it is in DMIS_UNFIXABLE_DEFAULT; an existing row only gets an empty description filled.
function dmisMergeDenyCodes_(store, codes, rep) {
  if (!codes.length) return;
  const rows = store.read('DENY_CODES');
  const at = Object.create(null);
  rows.forEach(function (r, i) { at[r.code] = i; });
  const added = [];
  let filled = false;
  codes.forEach(function (c) {
    if (c.code in at) {
      const r = rows[at[c.code]];
      if (!String(r.description == null ? '' : r.description).trim() && c.description) {
        r.description = c.description;
        filled = true;
      }
      return;
    }
    added.push({
      code: c.code, fund: rep.fund, description: c.description,
      fixable: DMIS_UNFIXABLE_DEFAULT.indexOf(c.code) === -1 ? 'Y' : 'N', first_seen_rep: rep.rep_no, updated_by: 'import',
    });
  });
  if (filled) store.writeAll('DENY_CODES', rows.concat(added));
  else if (added.length) store.append('DENY_CODES', added);
}

function dmisPrecheck_(params, ctx, svc) {
  const list = params && params.repNos;
  if (!Array.isArray(list) || list.length < 1 || list.length > DMIS_PRECHECK_MAX) throw apiError_('INVALID_INPUT');
  list.forEach(function (x) {
    if (typeof x !== 'string' || !dmisParseRepNo_(x)) throw apiError_('INVALID_INPUT', 'เลข REP ไม่ถูกต้อง');
  });
  const state = Object.create(null);
  svc.store('dmis').read('REPS').forEach(function (r) {
    if (state[r.rep_no] !== 'active') state[r.rep_no] = r.state;
  });
  const results = {};
  list.forEach(function (x) {
    results[x] = state[x] === 'active' ? 'duplicate' : state[x] === 'importing' ? 'stale' : 'new';
  });
  return { results: results, hcode: dmisHcode_(svc) };
}

function dmisImportBegin_(params, ctx, svc) {
  const p = params || {};
  if (!p.rep || typeof p.rep !== 'object' || Array.isArray(p.rep)) throw apiError_('INVALID_INPUT');
  const rep = dmisRepFromParams_(p.rep, dmisHcode_(svc));
  if (p.rowCount !== rep.row_count) throw apiError_('INVALID_INPUT', 'จำนวนแถวไม่ตรงกับข้อมูล REP');
  rep.file_name = dmisFileName_(p.fileName);
  const codes = dmisParseDenyCodes_(p.denyCodes);
  const username = ctx.user.username;
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const old = store.read('REPS').filter(function (r) { return r.rep_no === rep.rep_no; });
    if (old.some(function (r) { return r.state === 'active'; })) throw apiError_('CONFLICT', 'REP ' + rep.rep_no + ' นำเข้าแล้ว');
    const g = dmisReadGuard_(svc);
    if (g && g.username !== username && dmisGuardLive_(svc, g)) throw apiError_('CONFLICT', DMIS_GUARD_BUSY);

    const sheet = 'ITEMS_' + rep.fund;
    store.ensureSheet(sheet, DMIS_ITEM_COLUMNS);
    if (old.length) {
      // A stale 'importing' REP: drop everything it left behind before starting again.
      dmisDropRepRows_(store, sheet, rep.rep_no);
      dmisDropRepRows_(store, 'AGG', rep.rep_no);
      dmisDropRepRows_(store, 'REPS', rep.rep_no);
    }
    dmisEnsureFund_(store, rep.fund);
    dmisMergeDenyCodes_(store, codes, rep);

    const importId = svc.crypto.uuid();
    const now = svc.clock.nowIso();
    const row = {};
    SCHEMA.dmis.REPS.forEach(function (c) { row[c] = rep[c] == null ? '' : String(rep[c]); });
    row.state = 'importing';
    row.import_id = importId;
    row.imported_at = now;
    row.imported_by = username;
    row.chunks_done = '';
    row.rows_received = '0';
    store.append('REPS', [row]);
    store.append('IMPORTS', [{
      import_id: importId, username: username, started_at: now, finished_at: '', files: rep.file_name, result: '',
      rep_no: rep.rep_no, fund: rep.fund, row_count: String(rep.row_count),
    }]);
    dmisSetGuard_(svc, importId, username);
    return { importId: importId };
  });
}

function dmisImportChunk_(params, ctx, svc) {
  const p = params || {};
  const importId = dmisParseImportId_(p.importId);
  const seq = p.seq;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0 || seq > DMIS_SEQ_MAX) {
    throw apiError_('INVALID_INPUT', 'ลำดับชุดข้อมูลไม่ถูกต้อง');
  }
  if (!Array.isArray(p.rows) || p.rows.length < 1 || p.rows.length > CONFIG.DMIS_CHUNK_MAX) {
    throw apiError_('INVALID_INPUT', 'ส่งได้ชุดละ 1 ถึง ' + CONFIG.DMIS_CHUNK_MAX + ' แถว');
  }
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const rep = dmisFindImporting_(store, importId);
    dmisRequireGuardFor_(svc, importId);
    const done = rep.chunks_done ? String(rep.chunks_done).split(',') : [];
    const received = Number(rep.rows_received) || 0;
    // A resent chunk (the browser retried after a lost reply) is acknowledged without writing anything.
    if (done.indexOf(String(seq)) !== -1) return { received: received, duplicate: true };
    const total = received + p.rows.length;
    if (total > Number(rep.row_count)) throw apiError_('INVALID_INPUT', 'จำนวนแถวที่ส่งมาเกินจำนวนใน REP กรุณานำเข้าใหม่');
    const rows = p.rows.map(function (raw, i) {
      const r = dmisNormalizeItemRow_(raw, rep.rep_no, seq * CONFIG.DMIS_CHUNK_MAX + i);
      r.case_key = dmisCaseKey_(rep.fund, r.pid, r.service_date, r.item);
      r.import_id = importId;
      return r;
    });
    store.append('ITEMS_' + rep.fund, rows);
    done.push(String(seq));
    if (!store.update('REPS', 'import_id', importId, { chunks_done: done.join(','), rows_received: String(total) })) {
      throw apiError_('INTERNAL');
    }
    dmisSetGuard_(svc, importId, ctx.user.username);
    return { received: total, duplicate: false };
  });
}

function dmisImportCommit_(params, ctx, svc) {
  const importId = dmisParseImportId_(params && params.importId);
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const rep = dmisFindImporting_(store, importId);
    dmisRequireGuardFor_(svc, importId);
    const want = Number(rep.row_count) || 0;
    const got = Number(rep.rows_received) || 0;
    const items = store.read('ITEMS_' + rep.fund).filter(function (r) { return r.import_id === importId; });
    if (got !== want || items.length !== want) {
      // Left 'importing' with its guard: the next begin of this REP starts it over.
      throw apiError_('INVALID_INPUT', 'ข้อมูลไม่ครบ ได้ ' + (got !== want ? got : items.length) + ' จาก ' + want + ' แถว กรุณานำเข้าใหม่');
    }
    dmisDropRepRows_(store, 'AGG', rep.rep_no);
    store.append('AGG', dmisBuildAgg_(rep, items).map(dmisStringRow_));
    const now = svc.clock.nowIso();
    // Active only after its cases are written: a commit that stops before that can be sent again, or the file imported
    // again. An active REP would be refused as already imported, with its cases incomplete.
    const cases = dmisRecomputeCases_(svc, rep.fund, items.map(function (r) { return r.case_key; }), 'import', ctx.user.username, rep);
    if (!store.update('REPS', 'import_id', importId, { state: 'active', imported_at: now })) throw apiError_('INTERNAL');
    store.update('IMPORTS', 'import_id', importId, { finished_at: now, result: 'ok' });
    audit_(svc, ctx, 'import', 'dmis', rep.rep_no, { fund: rep.fund, rows: want });
    dmisClearGuard_(svc, importId);
    dmisBumpVersion_(svc);
    return {
      repNo: rep.rep_no, fund: rep.fund, rowCount: want,
      cases: { total: cases.total, opened: cases.opened, paid: cases.paid, changed: cases.changed },
      capacityWarn: store.cellCount() >= CONFIG.DMIS_CELL_WARN,
    };
  });
}

function dmisDeleteRep_(params, ctx, svc) {
  const repNo = params && params.repNo;
  if (typeof repNo !== 'string' || !dmisParseRepNo_(repNo)) throw apiError_('INVALID_INPUT', 'เลข REP ไม่ถูกต้อง');
  return svc.lock.withLock(function () {
    const store = svc.store('dmis');
    const reps = store.read('REPS').filter(function (r) { return r.rep_no === repNo; });
    if (!reps.length) throw apiError_('INVALID_INPUT', 'ไม่พบ REP นี้');
    const g = dmisReadGuard_(svc);
    if (g && dmisGuardLive_(svc, g) && reps.some(function (r) { return r.state === 'importing' && r.import_id === g.importId; })) {
      throw apiError_('CONFLICT', 'REP นี้กำลังนำเข้าอยู่ กรุณารอสักครู่แล้วลองใหม่');
    }
    const fund = reps[0].fund;
    const removed = dmisDropRepRows_(store, 'ITEMS_' + fund, repNo);
    dmisDropRepRows_(store, 'AGG', repNo);
    dmisDropRepRows_(store, 'REPS', repNo);
    const cases = dmisRecomputeCases_(svc, fund, removed.map(function (r) { return r.case_key; }), 'delete', ctx.user.username);
    audit_(svc, ctx, 'delete', 'dmis', repNo, { fund: fund, rows: removed.length });
    reps.forEach(function (r) { dmisClearGuard_(svc, r.import_id); });
    dmisBumpVersion_(svc);
    return { repNo: repNo, removedRows: removed.length, cases: cases };
  });
}

// imports: the finished imports whose REP is still in the system (a deleted REP and a failed attempt are left out).
// stale: the REPs without a commit; live while their import still holds the guard.
function dmisImportsList_(params, ctx, svc) {
  const store = svc.store('dmis');
  const reps = store.read('REPS');
  const active = Object.create(null);
  reps.forEach(function (r) { if (r.state === 'active') active[r.import_id] = true; });
  const g = dmisReadGuard_(svc);
  const liveId = dmisGuardLive_(svc, g) ? g.importId : '';
  const imports = store.read('IMPORTS').filter(function (r) { return active[r.import_id]; }).reverse().slice(0, DMIS_IMPORTS_LIST_MAX).map(function (r) {
    return {
      import_id: r.import_id, username: r.username, rep_no: r.rep_no, fund: r.fund, files: r.files,
      started_at: r.started_at, finished_at: r.finished_at, result: 'ok', row_count: Number(r.row_count) || 0,
    };
  });
  const stale = reps.filter(function (r) { return r.state === 'importing'; }).map(function (r) {
    return { rep_no: r.rep_no, fund: r.fund, imported_at: r.imported_at, imported_by: r.imported_by, live: r.import_id === liveId };
  });
  return { imports: imports, stale: stale };
}
