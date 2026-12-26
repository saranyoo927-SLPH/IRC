// Receivable register staged import (spec 6.3, 6.4): begin → chunk → preview → commit, or cancel.
// Rows wait in STAGE, counted nowhere, until one commit writes the register inside a single lock. One import runs per
// register: Script Property AR_IMPORT_<REG> = { importId, username, ms } is the guard, live while
// nowMs − ms < CONFIG.AR_IMPORT_IDLE_SEC * 1000. Chunk seq holds the file's rows from i = seq * CONFIG.AR_CHUNK_MAX on,
// and no row may sit at or past row_count, so a complete import has exactly the rows i = 0 .. row_count − 1.
// Errors name a bad row only as "แถวที่ n" (n = i + 1); AUDIT carries counts and money totals, never AN, HN, names or
// file content.

const AR_IMPORT_BUSY = 'มีผู้อื่นกำลังนำเข้าทะเบียนนี้อยู่';
const AR_IMPORT_GONE = 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่';
const AR_IMPORT_FILES_MAX = 200;
const AR_IMPORT_FILE_NAME_MAX = 120;
const AR_IMPORT_FILE_NAMES_CELL = 500;
const AR_IMPORT_TEMPLATE_MAX = 60;
const AR_IMPORT_LIST_MAX = 50;
const AR_MIGRATE_ONCE = 'ทะเบียนมีข้อมูลแล้ว ย้ายทะเบียนเดิมได้ครั้งเดียว';

// The import kinds. Each kind is { validate, preview, commit }:
//   validate(raw, i, rule) → the row to stage, normalized (strings trimmed, money through arRound2_); throws INVALID_INPUT
//                      '<why> แถวที่ ' + (i + 1), never echoing a value from the row. rule is the register's (arRule_):
//                      an OPD row stages its case key as base; an IPD row stages its R1 shape (base = its AN, see
//                      arImportJob_).
//   preview(job)     → the kind's preview; writes nothing to the register.
//   commit(job, apply) → { result, audit }: writes the register. result goes to IMPORTS.result and the reply;
//                      audit (counts and money totals only) joins the AUDIT detail.
// job = { svc, ctx, reg, rule, store, imp (the IMPORTS row), meta (begin's meta + files), rows (staged; rows[i] is row i,
// each with its base), stageRest (the STAGE rows of other imports, which commit keeps) };
// apply(i) is true when conflict row i is to be applied. A kind missing here is refused.
function arImportKinds_() {
  return {
    SETUP: { validate: arSetupValidate_, preview: arSetupPreview_, commit: arSetupCommit_ },
    MIGRATE: { validate: arMigrateValidate_, preview: arMigratePreview_, commit: arMigrateCommit_ },
    REP: { validate: arRepValidate_, preview: arRepPreview_, commit: arRepCommit_ },
  };
}

// begin's meta per kind: REP { payer ∈ AR_PAYERS, template ≤ 60 chars }; every other kind takes {} or nothing.
function arImportMeta_(kind, meta) {
  if (kind !== 'REP') {
    if (meta === undefined || meta === null) return {};
    if (typeof meta !== 'object' || Array.isArray(meta) || Object.keys(meta).length) throw apiError_('INVALID_INPUT');
    return {};
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw apiError_('INVALID_INPUT');
  if (AR_PAYERS.indexOf(meta.payer) === -1) throw apiError_('INVALID_INPUT', 'ผู้จ่ายไม่ถูกต้อง');
  const template = meta.template === undefined ? '' : meta.template;
  if (typeof template !== 'string' || template.trim().length > AR_IMPORT_TEMPLATE_MAX) throw apiError_('INVALID_INPUT');
  return { payer: meta.payer, template: template.trim() };
}

// 1–200 file names, each cut to its base name and trimmed, 1–120 characters.
function arImportFileNames_(list) {
  const bad = function () { return apiError_('INVALID_INPUT', 'ชื่อไฟล์ไม่ถูกต้อง'); };
  if (!Array.isArray(list) || list.length < 1 || list.length > AR_IMPORT_FILES_MAX) throw bad();
  return list.map(function (v) {
    if (typeof v !== 'string') throw bad();
    const name = v.split(/[\\/]/).pop().trim();
    if (!name || name.length > AR_IMPORT_FILE_NAME_MAX) throw bad();
    return name;
  });
}

function arParseImportId_(v) {
  if (typeof v !== 'string' || !v || v.length > 64) throw apiError_('INVALID_INPUT');
  return v;
}

// The guard { importId, username, ms } of a register, or null.
function arReadGuard_(svc, reg) {
  const raw = svc.props.get('AR_IMPORT_' + reg);
  if (!raw) return null;
  try {
    const g = JSON.parse(raw);
    return g && typeof g.importId === 'string' && typeof g.username === 'string' && typeof g.ms === 'number' ? g : null;
  } catch (e) {
    return null;
  }
}

function arGuardLive_(svc, g) {
  return !!g && svc.clock.nowMs() - g.ms < CONFIG.AR_IMPORT_IDLE_SEC * 1000;
}

function arSetGuard_(svc, reg, importId, username) {
  svc.props.set('AR_IMPORT_' + reg, JSON.stringify({ importId: importId, username: username, ms: svc.clock.nowMs() }));
}

function arClearGuard_(svc, reg, importId) {
  const g = arReadGuard_(svc, reg);
  if (g && g.importId === importId) svc.props.remove('AR_IMPORT_' + reg);
}

// Removes the STAGE rows of the given imports (one writeAll, only when something matched).
function arDropStage_(store, importIds) {
  const kept = [];
  let dropped = 0;
  store.read('STAGE').forEach(function (r) {
    if (importIds.indexOf(r.import_id) === -1) kept.push(r);
    else dropped++;
  });
  if (dropped) store.writeAll('STAGE', kept);
}

// Marks the given imports cancelled and drops their STAGE rows.
function arCancelImports_(store, importIds, now) {
  if (!importIds.length) return;
  const patches = {};
  importIds.forEach(function (id) { patches[id] = { state: 'cancelled', finished_at: now }; });
  store.patchMany('IMPORTS', 'import_id', patches);
  arDropStage_(store, importIds);
}

// The IMPORTS row of an import this user started that is still staging, else INVALID_INPUT (committed, cancelled,
// replaced or someone else's); CONFLICT while another import holds a live guard.
function arOpenImport_(svc, store, reg, importId, ctx) {
  const imp = store.read('IMPORTS').filter(function (r) { return r.import_id === importId; })[0];
  if (!imp || imp.state !== 'staging' || imp.username !== ctx.user.username) throw apiError_('INVALID_INPUT', AR_IMPORT_GONE);
  const g = arReadGuard_(svc, reg);
  if (g && g.importId !== importId && arGuardLive_(svc, g)) throw apiError_('CONFLICT', AR_IMPORT_BUSY);
  return imp;
}

// The parsed data of an import's rows among the STAGE rows, in i order.
function arStagedRows_(stage, importId) {
  return stage
    .filter(function (r) { return r.import_id === importId; })
    .sort(function (a, b) { return Number(a.i) - Number(b.i); })
    .map(function (r) { return JSON.parse(r.data); });
}

// The job of an open import whose rows have all arrived (else INVALID_INPUT). IPD rows are staged in their R1 shape,
// without base: their base is the AN.
function arImportJob_(svc, ctx, reg, importId) {
  const store = arStore_(svc, reg);
  const imp = arOpenImport_(svc, store, reg, importId, ctx);
  const want = Number(imp.row_count) || 0;
  const stage = store.read('STAGE');
  const rows = arStagedRows_(stage, importId);
  if (Number(imp.rows_received) !== want || rows.length !== want) {
    throw apiError_('INVALID_INPUT', 'ข้อมูลยังไม่ครบ ได้ ' + rows.length + ' จาก ' + want + ' แถว');
  }
  rows.forEach(function (r) { if (r.base === undefined) r.base = r.an; });
  return { svc: svc, ctx: ctx, reg: reg, rule: arRule_(reg), store: store, imp: imp, meta: JSON.parse(imp.meta || '{}'), rows: rows,
    stageRest: stage.filter(function (r) { return r.import_id !== importId; }) };
}

// applyRows (at most row_count integers, 0 ≤ i < row_count) and applyAll → apply(i).
function arApplyFn_(applyRows, applyAll, rowCount) {
  if (applyAll !== undefined && typeof applyAll !== 'boolean') throw apiError_('INVALID_INPUT');
  const list = applyRows === undefined ? [] : applyRows;
  if (!Array.isArray(list) || list.length > rowCount) throw apiError_('INVALID_INPUT');
  const chosen = Object.create(null);
  list.forEach(function (i) {
    if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= rowCount) throw apiError_('INVALID_INPUT', 'รายการที่เลือกไม่ถูกต้อง');
    chosen[i] = true;
  });
  return function (i) { return applyAll === true || chosen[i] === true; };
}

function arImportBegin_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const kind = p.kind;
  if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(arImportKinds_(), kind)) {
    throw apiError_('INVALID_INPUT', 'ไม่รู้จักชนิดการนำเข้านี้');
  }
  if (kind === 'MIGRATE') requireCap_(ctx, 'admin');
  const fileNames = arImportFileNames_(p.fileNames);
  const rowCount = p.rowCount;
  const maxRows = kind === 'MIGRATE' ? CONFIG.AR_MIGRATE_MAX_ROWS : CONFIG.AR_MAX_ROWS;
  if (typeof rowCount !== 'number' || !Number.isInteger(rowCount) || rowCount < 1 || rowCount > maxRows) {
    throw apiError_('INVALID_INPUT', 'จำนวนแถวต้องอยู่ระหว่าง 1 ถึง ' + maxRows);
  }
  const meta = arImportMeta_(kind, p.meta);
  const username = ctx.user.username;
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    if (kind === 'MIGRATE' && store.read('CASES').length) throw apiError_('CONFLICT', AR_MIGRATE_ONCE);
    const g = arReadGuard_(svc, reg);
    if (g && g.username !== username && arGuardLive_(svc, g)) throw apiError_('CONFLICT', AR_IMPORT_BUSY);
    if (store.cellCount() >= CONFIG.AR_CELL_LIMIT) throw apiError_('CONFLICT', 'พื้นที่เก็บข้อมูลเต็ม');
    const now = svc.clock.nowIso();
    // No other import is live, so any import still staging (this user's own, or a stale one) is abandoned.
    arCancelImports_(store, store.read('IMPORTS').filter(function (r) { return r.state === 'staging'; })
      .map(function (r) { return r.import_id; }), now);
    const importId = svc.crypto.uuid();
    store.append('IMPORTS', [{
      import_id: importId, kind: kind, username: username, started_at: now, finished_at: '',
      file_names: fileNames.join(', ').slice(0, AR_IMPORT_FILE_NAMES_CELL), row_count: String(rowCount),
      rows_received: '0', chunks_done: '', state: 'staging',
      meta: JSON.stringify(Object.assign({ files: fileNames.length }, meta)), result: '',
    }]);
    arSetGuard_(svc, reg, importId, username);
    return { importId: importId };
  });
}

function arImportChunk_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const importId = arParseImportId_(p.importId);
  const seq = p.seq;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) throw apiError_('INVALID_INPUT', 'ลำดับชุดข้อมูลไม่ถูกต้อง');
  if (!Array.isArray(p.rows) || p.rows.length < 1 || p.rows.length > CONFIG.AR_CHUNK_MAX) {
    throw apiError_('INVALID_INPUT', 'ส่งได้ชุดละ 1 ถึง ' + CONFIG.AR_CHUNK_MAX + ' แถว');
  }
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    const imp = arOpenImport_(svc, store, reg, importId, ctx);
    const done = imp.chunks_done ? String(imp.chunks_done).split(',') : [];
    const received = Number(imp.rows_received) || 0;
    // A resent chunk (the browser retried after a lost reply) is acknowledged without writing anything.
    if (done.indexOf(String(seq)) !== -1) return { received: received, duplicate: true };
    const base = seq * CONFIG.AR_CHUNK_MAX;
    // Rows at or past row_count: more rows than begin announced (this also caps the running total).
    if (base + p.rows.length > Number(imp.row_count)) {
      throw apiError_('INVALID_INPUT', 'จำนวนแถวที่ส่งมาเกินจำนวนที่แจ้งไว้ กรุณานำเข้าใหม่');
    }
    const validate = arImportKinds_()[imp.kind].validate;
    const rule = arRule_(reg);
    const staged = p.rows.map(function (raw, k) {
      const i = base + k;
      return { import_id: importId, seq: String(seq), i: String(i), data: JSON.stringify(validate(raw, i, rule)) };
    });
    store.append('STAGE', staged);
    done.push(String(seq));
    const total = received + staged.length;
    if (!store.update('IMPORTS', 'import_id', importId, { chunks_done: done.join(','), rows_received: String(total) })) {
      throw apiError_('INTERNAL');
    }
    arSetGuard_(svc, reg, importId, ctx.user.username);
    return { received: total, duplicate: false };
  });
}

function arImportPreview_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const importId = arParseImportId_(p.importId);
  return svc.lock.withLock(function () {
    const job = arImportJob_(svc, ctx, reg, importId);
    const out = arImportKinds_()[job.imp.kind].preview(job);
    arSetGuard_(svc, reg, importId, ctx.user.username);
    return out;
  });
}

function arImportCommit_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const importId = arParseImportId_(p.importId);
  return svc.lock.withLock(function () {
    const job = arImportJob_(svc, ctx, reg, importId);
    const apply = arApplyFn_(p.applyRows, p.applyAll, job.rows.length);
    const kind = job.imp.kind;
    const out = arImportKinds_()[kind].commit(job, apply);
    const store = job.store;
    store.writeAll('STAGE', job.stageRest); // not read again: a big register's STAGE takes long to read, and the lock is held
    if (!store.update('IMPORTS', 'import_id', importId, { state: 'done', finished_at: svc.clock.nowIso(), result: JSON.stringify(out.result) })) {
      throw apiError_('INTERNAL');
    }
    audit_(svc, ctx, 'import', 'ar', reg, Object.assign({ kind: kind, rows: job.rows.length, files: job.meta.files }, out.audit));
    arClearGuard_(svc, reg, importId);
    arBumpVersion_(svc, reg);
    return Object.assign({}, out.result, { capacityWarn: store.cellCount() >= CONFIG.AR_CELL_WARN });
  });
}

function arImportCancel_(params, ctx, svc) {
  const p = params || {};
  const reg = arParseReg_(p.reg);
  const importId = arParseImportId_(p.importId);
  return svc.lock.withLock(function () {
    const store = arStore_(svc, reg);
    arOpenImport_(svc, store, reg, importId, ctx);
    arCancelImports_(store, [importId], svc.clock.nowIso());
    arClearGuard_(svc, reg, importId);
    return { cancelled: true };
  });
}

function arImportsList_(params, ctx, svc) {
  const reg = arParseReg_((params || {}).reg);
  const imports = arStore_(svc, reg).read('IMPORTS').reverse().slice(0, AR_IMPORT_LIST_MAX).map(function (r) {
    let result = null;
    try {
      result = r.result ? JSON.parse(r.result) : null;
    } catch (e) {
      result = null;
    }
    return {
      import_id: r.import_id, kind: r.kind, username: r.username, started_at: r.started_at, finished_at: r.finished_at,
      file_names: r.file_names, row_count: Number(r.row_count) || 0, state: r.state, result: result,
    };
  });
  return { imports: imports };
}
