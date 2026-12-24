// PP staged imports (spec 6): begin → chunk → preview → commit, or cancel. The browser parses the HOSxP visit export
// and the STM Statement files and sends rows in chunks; each row is checked and converted here and waits in STAGE
// (IRC-PP-DATA, no lock) until one commit writes it into the A/B data slots under the PP_SYNC_LEASE script property,
// which keeps an import and a sync from writing at once.
// - IMPORTS (IRC-PP) holds one row per import: state staging | committed | cancelled. Only the user who began an
//   import may chunk, preview, commit or cancel it.
// - Errors name a bad row as "แถวที่ n" (n = its 1-based place in the file) and a column; never a value from the row.
//   IMPORTS, AUDIT and results carry file names, FYs, counts and money totals, never HN, ID numbers or names.
// - Replacement (spec 6.4). Visits: the later row wins when visit_key repeats inside one import; per FY the new data =
//   the stored rows whose date is in none of the import's ranges ∪ the rows imported for that FY (a range with no
//   imported row of an FY still removes the stored rows in that range). Statement rows: only stm_keys not yet stored
//   are added; a row without a date has no FY and is not stored.

const PP_IMPORT_GONE = 'ไม่พบการนำเข้านี้ กรุณานำเข้าใหม่';
const PP_IMPORT_OTHER = 'การนำเข้านี้เป็นของผู้ใช้อื่น';
const PP_IMPORT_BUSY = 'PP กำลังซิงก์หรือนำเข้าอยู่ ลองใหม่อีกครั้งภายหลัง';
const PP_IMPORT_OVER = 'จำนวนแถวที่ส่งมาเกินจำนวนที่แจ้งไว้ กรุณานำเข้าใหม่';
const PP_IMPORT_RANGES_MAX = 20;
const PP_IMPORT_RANGE_DAYS_MAX = 366;
const PP_IMPORT_LIST_MAX = 30;
const PP_IMPORT_LIST_DEFAULT = 10;
const PP_IMPORT_FILE_NAMES_CELL = 500;
const PP_IMPORT_TEXT_MAX = 2000;
const PP_IMPORT_BH_MAX = 4000;
const PP_IMPORT_LABS_MAX = 8000;
const PP_IMPORT_FP_MAX = 30;
// Text cells of a Statement row are cut to these lengths (a name may be long, the others are codes): one long cell must
// not push a STAGE row past the 50,000 characters a sheet cell holds.
const PP_IMPORT_STM_TEXT_MAX = 100;
const PP_IMPORT_STM_NAME_MAX = 200;
// The visits preview lists at most this many unknown BH labels (the most frequent) and counts the rest.
const PP_IMPORT_UNKNOWN_MAX = 50;

// Thai column names of the HOSxP export (spec 2.3) for the error text.
const PP_VISIT_COLUMN_NAMES = {
  vn: 'Visit No.', hn: 'HN', cid: 'เลขบัตร ปปช.', name: 'ชื่อ-สกุล', age: 'อายุ (ป-ด-ว)', date: 'วันที่รับบริการ', time: 'เวลา',
  right_main: 'สิทธิหลัก', rep: 'สถานะ | REP No.', seq: 'NHSO SEQ No.', clinic: 'ห้องตรวจ | แผนก', lmp: 'LMP', gravida: 'ครรภ์ที่',
  bh: 'PP Fee shedule', pdx: 'PDx', sdx: 'SDx', op: 'Op', labs: 'รายการตรวจ Lab', fp_drugs: 'รายการยา / เวชภัณฑ์',
  fp_charge: 'รายการค่าใช้จ่ายทั่วไป / อุปกรณ์ และอวัยวะเทียมในการบำบัดโรค',
  pp_bill: 'รายการค่าใช้จ่ายทั่วไป / อุปกรณ์ และอวัยวะเทียมในการบำบัดโรค',
};

function ppImportBadRow_(i, col) {
  return apiError_('INVALID_INPUT', 'แถวที่ ' + i + ': ' + col + ' ไม่ถูกต้อง');
}

// The refusal of a file over CONFIG.PP_IMPORT_MAX_ROWS rows: it says how to split it (web/js/import/pp-import-run.js
// ppTooManyText says the same words before it calls pp.import.begin).
function ppImportTooManyText_(kind) {
  const max = String(CONFIG.PP_IMPORT_MAX_ROWS).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return kind === 'statement'
    ? 'นำเข้า Statement ได้ครั้งละไม่เกิน ' + max + ' แถว ให้แบ่งไฟล์ STM เป็นหลายรอบ (ประมาณ 3 เดือนต่อรอบ)'
    : 'นำเข้าครั้งบริการได้ครั้งละไม่เกิน ' + max + ' แถว ให้แบ่งไฟล์ HOSxP เป็นหลายรอบ';
}

// The refusal of a visits import with more than PP_IMPORT_RANGES_MAX date ranges (one per HOSxP file); the import hub
// (PP_TOO_MANY_FILES_TEXT in web/js/import/pp-import-run.js) says the same before it calls pp.import.begin.
function ppImportTooManyFilesText_() {
  return 'ส่งไฟล์ HOSxP เข้า PP ได้ครั้งละไม่เกิน ' + PP_IMPORT_RANGES_MAX + ' ไฟล์ ให้แบ่งนำเข้าเป็นหลายรอบ';
}

// A real calendar date written yyyy-mm-dd.
function ppImportIsoOk_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

// Text cell: null → '', a string or a number → trimmed text cut at max, anything else is a bad cell.
function ppImportText_(v, max, i, key) {
  if (v === null || v === undefined) return '';
  if (typeof v !== 'string' && typeof v !== 'number') throw ppImportBadRow_(i, PP_VISIT_COLUMN_NAMES[key]);
  return String(v).trim().slice(0, max);
}

// One visit row as the browser sends it → the row PP_VISIT_COLUMNS describes (import_id is the caller's). i = the row's
// number in the file, for the error text.
function ppVisitIn_(raw, i) {
  const bad = function (key) { return ppImportBadRow_(i, PP_VISIT_COLUMN_NAMES[key]); };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw apiError_('INVALID_INPUT', 'แถวที่ ' + i + ': ข้อมูลแถว ไม่ถูกต้อง');
  const t = function (key, max) { return ppImportText_(raw[key], max || PP_IMPORT_TEXT_MAX, i, key); };
  const vn = t('vn', 1000);
  if (vn.length < 1 || vn.length > 30) throw bad('vn');
  const hn = t('hn', 1000);
  if (!/^[0-9A-Za-z-]{1,20}$/.test(hn)) throw bad('hn');
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  if (!ppImportIsoOk_(date)) throw bad('date');
  const time = typeof raw.time === 'string' ? raw.time.trim() : '';
  if (!/^([01]\d|2[0-3])[0-5]\d$/.test(time)) throw bad('time');
  const lmp = raw.lmp === null || raw.lmp === undefined ? '' : (typeof raw.lmp === 'string' ? raw.lmp.trim() : null);
  if (lmp === null || (lmp !== '' && !ppImportIsoOk_(lmp))) throw bad('lmp');
  let drugs = raw.fp_drugs === null || raw.fp_drugs === undefined ? [] : raw.fp_drugs;
  if (!Array.isArray(drugs) || drugs.length > PP_IMPORT_FP_MAX) throw bad('fp_drugs');
  drugs = drugs.map(function (d) {
    const qty = d && typeof d.qty === 'string' && d.qty.trim() !== '' ? Number(d.qty) : (d ? d.qty : NaN);
    if (!d || typeof d.name !== 'string' || d.name.length > 200 || typeof qty !== 'number' || !isFinite(qty) || qty < 0) throw bad('fp_drugs');
    return { name: d.name, qty: qty };
  });
  const charge = raw.fp_charge;
  if (charge !== undefined && charge !== null && typeof charge !== 'boolean') throw bad('fp_charge');
  // The PP charge names of the visit (PP_BILL_ITEMS_), a list; none sent = the file has no charges column, stored as ''
  // so its BH labels stand on their own (ppRegBill_).
  const bill = raw.pp_bill === undefined || raw.pp_bill === null ? null : raw.pp_bill;
  if (bill !== null && (!Array.isArray(bill) || bill.length > PP_IMPORT_FP_MAX
    || bill.some(function (b) { return typeof b !== 'string' || b.length > 200; }))) throw bad('pp_bill');
  return {
    visit_key: hn + '|' + date + '|' + time, fy: ppFyOfDate_(date), vn: vn, hn: hn, cid: t('cid'), name: t('name'), age: t('age'),
    date: date, time: time, right_main: t('right_main'), rep: t('rep'), seq: t('seq'), clinic: t('clinic'), lmp: lmp,
    gravida: t('gravida'), bh: t('bh', PP_IMPORT_BH_MAX), pdx: t('pdx'), sdx: t('sdx'), op: t('op'), labs: t('labs', PP_IMPORT_LABS_MAX),
    fp_drugs: JSON.stringify(drugs), fp_charge: charge === true ? 'Y' : '', pp_bill: bill === null ? '' : JSON.stringify(bill), import_id: '',
  };
}

// One Statement row of raw cell values → the row PP_STMROW_COLUMNS describes, converted with the engine's own
// normalisers (E = ppEngineBuild_(...)). A row with neither HN nor ID number is null. Text cells are cut to
// PP_IMPORT_STM_TEXT_MAX (the name to PP_IMPORT_STM_NAME_MAX) before the natural key is made from them.
function ppStmIn_(E, raw, i) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw apiError_('INVALID_INPUT', 'แถวที่ ' + i + ': ข้อมูลแถว ไม่ถูกต้อง');
  const hn = E.normHN(raw.hn), cid = E.normCID(raw.pid);
  if (!hn && !cid) return null;
  const date = E.thaiDateToISO(raw.date);
  const cut = function (s, max) { return s.slice(0, max || PP_IMPORT_STM_TEXT_MAX); };
  // A REP cell may list several numbers: a long list keeps whole numbers only.
  const reps = E.normREP(raw.rep);
  const at = reps.lastIndexOf(',', PP_IMPORT_STM_TEXT_MAX);
  const rep = reps.length <= PP_IMPORT_STM_TEXT_MAX ? reps : (at > 0 ? reps.slice(0, at) : cut(reps));
  const row = {
    stm_key: '', fy: date ? ppFyOfDate_(date) : '', rep: rep, tran: cut(E.normText(raw.tran).replace(/\.0$/, '')), hn: cut(hn), cid: cut(cid),
    name: cut(E.normText(raw.name), PP_IMPORT_STM_NAME_MAX), date: date, maininscl: cut(E.normText(raw.maininscl)), pp_paid: E.num(raw.pp), total_paid: E.num(raw.total),
    source: cut(E.normText(raw.source)), seq: cut(E.normText(raw.seq).replace(/\.0$/, '')), pp_col: cut(E.normText(raw.ppCol)),
    file: E.normText(raw.file).slice(0, 200), sheet: E.normText(raw.sheet).slice(0, 200), import_id: '',
  };
  row.stm_key = E.statementNaturalKey(row);
  return row;
}

function ppImportParseId_(v) {
  if (typeof v !== 'string' || !v || v.length > 64) throw apiError_('INVALID_INPUT');
  return v;
}

// The IMPORTS row of an import this user began that is still staging; INVALID_INPUT when it is gone or finished,
// FORBIDDEN (with its own text) when it is another user's.
function ppImportOpen_(svc, ctx, importId) {
  const imp = svc.store('pp').read('IMPORTS').filter(function (r) { return r.import_id === importId; })[0];
  if (!imp || imp.state !== 'staging') throw apiError_('INVALID_INPUT', PP_IMPORT_GONE);
  if (imp.by !== ctx.user.username) throw apiError_('FORBIDDEN', PP_IMPORT_OTHER);
  return imp;
}

// Staged rows in file order (null for a Statement row without HN and ID number). A row place staged twice (a chunk whose
// append went through but whose counters were not saved, then sent again) counts once: the later copy wins.
function ppImportStaged_(svc, importId) {
  const byPlace = new Map();
  svc.store('pp:data').read('STAGE').forEach(function (r) {
    if (r.import_id === importId) byPlace.set(Number(r.i), r);
  });
  return Array.from(byPlace.keys()).sort(function (a, b) { return a - b; })
    .map(function (i) { return JSON.parse(byPlace.get(i).data); });
}

// Rows staged so far. rows_added counts them while the import stages (a commit then writes the rows it added there);
// an import begun before that ('' there) is counted from STAGE.
function ppImportStagedCount_(svc, imp) {
  if (imp.rows_added !== '' && imp.rows_added !== undefined && imp.rows_added !== null) return Number(imp.rows_added) || 0;
  const places = {};
  svc.store('pp:data').read('STAGE').forEach(function (r) { if (r.import_id === imp.import_id) places[r.i] = true; });
  return Object.keys(places).length;
}

// Empties STAGE once no import stages any more. While another one stages, the rows of a finished import stay: every
// reader picks rows by a staging import's id, and rewriting a big STAGE would hold the script lock for that long.
// STAGE has no lock of its own, so the check and the clear run under the script lock, like every chunk append.
function ppImportDropStage_(svc) {
  svc.lock.withLock(function () {
    const live = svc.store('pp').read('IMPORTS').some(function (r) { return r.state === 'staging'; });
    if (!live) svc.store('pp:data').writeAll('STAGE', []);
  });
}

function ppImportRanges_(imp) {
  try {
    const v = JSON.parse(imp.ranges || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

function ppImportBegin_(params, ctx, svc) {
  const p = params || {};
  const kind = p.kind;
  if (kind !== 'visits' && kind !== 'statement') throw apiError_('INVALID_INPUT', 'ไม่รู้จักชนิดการนำเข้านี้');
  const fileNames = arImportFileNames_(p.fileNames);
  let ranges = [];
  if (kind === 'visits') {
    if (!Array.isArray(p.ranges) || p.ranges.length < 1) throw apiError_('INVALID_INPUT', 'ช่วงวันที่ไม่ถูกต้อง');
    if (p.ranges.length > PP_IMPORT_RANGES_MAX) throw apiError_('INVALID_INPUT', ppImportTooManyFilesText_());
    ranges = p.ranges.map(function (r) {
      if (!r || !ppImportIsoOk_(r.from) || !ppImportIsoOk_(r.to) || r.from > r.to) throw apiError_('INVALID_INPUT', 'ช่วงวันที่ไม่ถูกต้อง');
      if ((Date.parse(r.to) - Date.parse(r.from)) / 86400000 > PP_IMPORT_RANGE_DAYS_MAX) throw apiError_('INVALID_INPUT', 'ช่วงวันที่ของไฟล์ยาวเกิน 366 วัน');
      return { from: r.from, to: r.to };
    });
  } else if (p.ranges !== undefined && p.ranges !== null) {
    throw apiError_('INVALID_INPUT', 'ช่วงวันที่ไม่ถูกต้อง');
  }
  const rowCount = p.rowCount;
  // A visits file whose rows hold no PP visit still has a date range: it removes the stored visits in that range.
  const minRows = kind === 'visits' ? 0 : 1;
  if (typeof rowCount !== 'number' || !Number.isInteger(rowCount) || rowCount < minRows) {
    throw apiError_('INVALID_INPUT', 'จำนวนแถวต้องอยู่ระหว่าง ' + minRows + ' ถึง ' + CONFIG.PP_IMPORT_MAX_ROWS);
  }
  if (rowCount > CONFIG.PP_IMPORT_MAX_ROWS) throw apiError_('INVALID_INPUT', ppImportTooManyText_(kind));
  return svc.lock.withLock(function () {
  const store = svc.store('pp');
  const now = svc.clock.nowIso();
  const nowMs = svc.clock.nowMs();
  // Housekeeping: a staging import older than PP_STAGE_MAX_AGE_MS is abandoned, and STAGE is emptied when no live
  // import is left (while one stages, rows of finished imports stay: see ppImportDropStage_).
  const live = [], stale = [];
  store.read('IMPORTS').forEach(function (r) {
    if (r.state !== 'staging') return;
    const at = Date.parse(r.began_at);
    if (isNaN(at) || nowMs - at > CONFIG.PP_STAGE_MAX_AGE_MS) stale.push(r.import_id); else live.push(r.import_id);
  });
  if (stale.length) {
    const patches = {};
    stale.forEach(function (id) { patches[id] = { state: 'cancelled' }; });
    store.patchMany('IMPORTS', 'import_id', patches);
  }
  if (!live.length) svc.store('pp:data').writeAll('STAGE', []);
  const importId = ppSyncNewId_(svc);
  store.append('IMPORTS', [{
    import_id: importId, kind: kind, state: 'staging', fys: '', file_names: fileNames.join(', ').slice(0, PP_IMPORT_FILE_NAMES_CELL),
    ranges: JSON.stringify(ranges), date_from: ranges.length ? ranges.map(function (r) { return r.from; }).sort()[0] : '',
    date_to: ranges.length ? ranges.map(function (r) { return r.to; }).sort().reverse()[0] : '', rows_in: String(rowCount),
    rows_added: '0', rows_replaced: '', rows_dup: '', pp_sum: '', chunks: '0', by: ctx.user.username, began_at: now, committed_at: '',
  }]);
  return { importId: importId };
  });
}

function ppImportChunk_(params, ctx, svc) {
  const p = params || {};
  const importId = ppImportParseId_(p.importId);
  const seq = p.seq;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) throw apiError_('INVALID_INPUT', 'ลำดับชุดข้อมูลไม่ถูกต้อง');
  if (!Array.isArray(p.rows) || p.rows.length < 1 || p.rows.length > CONFIG.PP_IMPORT_CHUNK_MAX) {
    throw apiError_('INVALID_INPUT', 'ส่งได้ชุดละ 1 ถึง ' + CONFIG.PP_IMPORT_CHUNK_MAX + ' แถว');
  }
  // The rows are checked and converted before the lock is taken (an import's kind and ranges never change); the lock
  // covers only the append and the counters.
  const imp = ppImportOpen_(svc, ctx, importId);
  const chunks = Number(imp.chunks) || 0;
  if (seq < chunks) return { received: chunks };
  if (seq > chunks) throw apiError_('INVALID_INPUT', 'ชุดข้อมูลขาดช่วง เริ่มนำเข้าใหม่');
  // Rows already staged: a chunk may be shorter than PP_IMPORT_CHUNK_MAX, so the next row's place is the staged count.
  const base = ppImportStagedCount_(svc, imp);
  if (base + p.rows.length > Number(imp.rows_in)) throw apiError_('INVALID_INPUT', PP_IMPORT_OVER);
  const ranges = ppImportRanges_(imp);
  const E = imp.kind === 'statement' ? ppEngineBuild_({ fy: 2569, nowMs: svc.clock.nowMs(), prices: [] }) : null;
  const staged = p.rows.map(function (raw, k) {
    const i = base + k + 1;
    const row = imp.kind === 'statement' ? ppStmIn_(E, raw, i) : ppVisitIn_(raw, i);
    // A date outside every range of the file means a mis-read date, which a commit would turn into a wrong delete.
    if (row && imp.kind === 'visits' && !ranges.some(function (r) { return row.date >= r.from && row.date <= r.to; })) {
      throw ppImportBadRow_(i, PP_VISIT_COLUMN_NAMES.date);
    }
    return { import_id: importId, i: String(base + k), data: JSON.stringify(row) };
  });
  return svc.lock.withLock(function () {
    const now = Number(ppImportOpen_(svc, ctx, importId).chunks) || 0;
    if (seq < now) return { received: now }; // a resend of this chunk went through meanwhile
    svc.store('pp:data').append('STAGE', staged);
    const counters = { chunks: String(chunks + 1), rows_added: String(base + p.rows.length) };
    if (!svc.store('pp').update('IMPORTS', 'import_id', importId, counters)) throw apiError_('INTERNAL');
    return { received: chunks + 1 };
  });
}

// Visit rows of the import with the later one winning a repeated visit_key.
function ppImportVisitsDedup_(staged) {
  const byKey = new Map();
  staged.forEach(function (r) { byKey.set(r.visit_key, r); });
  return Array.from(byKey.values());
}

// What a visits commit does, FY by FY: [{ fy, rows (imported), from, to, old, removed, kept }] ascending by FY, and the
// ranges used (the import's own).
function ppImportVisitPlan_(svc, imp, staged) {
  const imported = ppImportVisitsDedup_(staged);
  const ranges = ppImportRanges_(imp);
  const inRange = function (d) { return ranges.some(function (r) { return d >= r.from && d <= r.to; }); };
  const byFy = new Map();
  const slot = function (fy) {
    if (!byFy.has(fy)) byFy.set(fy, { fy: fy, rows: [], from: '', to: '' });
    return byFy.get(fy);
  };
  imported.forEach(function (r) {
    const s = slot(Number(r.fy));
    s.rows.push(r);
  });
  // A FY with stored visits that a range reaches is part of the import even when the file brought none of its own.
  const settings = ppSettings_(svc);
  ppDataFys_(settings).forEach(function (fy) {
    if (byFy.has(fy)) return;
    const reaches = ranges.some(function (r) { return ppFyOfDate_(r.to) >= fy && ppFyOfDate_(r.from) <= fy; });
    if (reaches) slot(fy);
  });
  const out = [];
  Array.from(byFy.keys()).sort(function (a, b) { return a - b; }).forEach(function (fy) {
    const s = byFy.get(fy);
    // The span this import replaces in the FY: its ranges that reach the FY, clipped to the FY's own bounds.
    const fyStart = ((fy - 543) - 1) + '-10-01', fyEnd = (fy - 543) + '-09-30';
    ranges.forEach(function (r) {
      if (r.to < fyStart || r.from > fyEnd) return;
      const f = r.from < fyStart ? fyStart : r.from, t = r.to > fyEnd ? fyEnd : r.to;
      if (!s.from || f < s.from) s.from = f;
      if (!s.to || t > s.to) s.to = t;
    });
    const old = ppReadData_(svc, 'VISITS', fy);
    const newKeys = {};
    s.rows.forEach(function (r) { newKeys[r.visit_key] = true; });
    s.removed = old.filter(function (r) { return inRange(r.date); });
    s.kept = old.filter(function (r) { return !inRange(r.date); });
    s.keep = s.kept.filter(function (r) { return !newKeys[r.visit_key]; });
    out.push(s);
  });
  return out;
}

// Statement rows by FY: new (stm_key not stored yet and not earlier in the file), dup, pp of the new ones; plus the
// rows without a date and the rows without HN and ID number.
function ppImportStmPlan_(svc, staged) {
  const byFy = new Map();
  const undated = { rows: 0, pp: 0 };
  let skipped = 0;
  const seen = new Map();
  staged.forEach(function (r) {
    if (!r) { skipped++; return; }
    if (r.fy === '' || r.fy === undefined) { undated.rows++; undated.pp += Number(r.pp_paid) || 0; return; }
    const fy = Number(r.fy);
    if (!byFy.has(fy)) {
      byFy.set(fy, { fy: fy, news: [], dupRows: 0, ppNew: 0, old: ppReadData_(svc, 'STMROWS', fy) });
      const keys = {};
      byFy.get(fy).old.forEach(function (o) { keys[o.stm_key] = true; });
      seen.set(fy, keys);
    }
    const s = byFy.get(fy), keys = seen.get(fy);
    if (keys[r.stm_key]) { s.dupRows++; return; }
    keys[r.stm_key] = true;
    s.news.push(r);
    s.ppNew += Number(r.pp_paid) || 0;
  });
  undated.pp = Math.round(undated.pp * 100) / 100;
  const fys = Array.from(byFy.keys()).sort(function (a, b) { return a - b; }).map(function (fy) {
    const s = byFy.get(fy);
    s.ppNew = Math.round(s.ppNew * 100) / 100;
    return s;
  });
  return { fys: fys, undated: undated, skipped: skipped };
}

// The import with every row arrived, else INVALID_INPUT.
function ppImportJob_(svc, ctx, importId) {
  const imp = ppImportOpen_(svc, ctx, importId);
  const want = Number(imp.rows_in) || 0;
  const staged = ppImportStaged_(svc, importId);
  if (staged.length > want) throw apiError_('INVALID_INPUT', PP_IMPORT_OVER);
  if (staged.length < want) throw apiError_('INVALID_INPUT', 'ข้อมูลยังไม่ครบ ได้ ' + staged.length + ' จาก ' + want + ' แถว');
  return { imp: imp, staged: staged };
}

function ppImportPreview_(params, ctx, svc) {
  const job = ppImportJob_(svc, ctx, ppImportParseId_((params || {}).importId));
  if (job.imp.kind === 'statement') {
    const plan = ppImportStmPlan_(svc, job.staged);
    return {
      kind: 'statement', rows: job.staged.length,
      byFy: plan.fys.map(function (s) { return { fy: s.fy, newRows: s.news.length, dupRows: s.dupRows, ppNew: s.ppNew }; }),
      undated: plan.undated, skipped: plan.skipped,
    };
  }
  const plan = ppImportVisitPlan_(svc, job.imp, job.staged);
  const kinds = {}, unknown = {};
  ppImportVisitsDedup_(job.staged).forEach(function (r) {
    ppSplitBh_(r.bh).forEach(function (label) {
      const k = ppBhKind_(label);
      if (k) kinds[k] = (kinds[k] || 0) + 1; else unknown[label] = (unknown[label] || 0) + 1;
    });
  });
  const labels = Object.keys(unknown).map(function (label) { return { label: label, count: unknown[label] }; })
    .sort(function (a, b) { return b.count - a.count || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0); });
  return {
    kind: 'visits', rows: ppImportVisitsDedup_(job.staged).length,
    byFy: plan.filter(function (s) { return s.rows.length || s.removed.length; }).map(function (s) {
      return { fy: s.fy, rows: s.rows.length, from: s.from, to: s.to, oldInRange: s.removed.length, oldKept: s.kept.length };
    }),
    kinds: Object.keys(kinds).map(function (k) { return { kind: k, label: (ppKindOf_(k) || {}).label || k, count: kinds[k] }; }),
    unknown: labels.slice(0, PP_IMPORT_UNKNOWN_MAX), unknownMore: Math.max(0, labels.length - PP_IMPORT_UNKNOWN_MAX),
  };
}

// The stored result of a commit that already went through, for this user's retry; null while the import is staging.
function ppImportReplay_(svc, ctx, importId) {
  const imp = svc.store('pp').read('IMPORTS').filter(function (r) { return r.import_id === importId; })[0];
  if (!imp || imp.state !== 'committed') return null;
  if (imp.by !== ctx.user.username) throw apiError_('FORBIDDEN', PP_IMPORT_OTHER);
  let fys = [];
  try { fys = JSON.parse(imp.result || '[]'); } catch (e) { fys = []; }
  return { fys: fys, replay: true };
}

function ppImportCommit_(params, ctx, svc) {
  const importId = ppImportParseId_((params || {}).importId);
  const done = ppImportReplay_(svc, ctx, importId);
  if (done) return done;
  ppImportJob_(svc, ctx, importId); // ownership and completeness, before the lease is asked for
  if (!ppSyncTakeLease_(svc, 0, importId)) throw apiError_('CONFLICT', PP_IMPORT_BUSY);
  try {
    // The import is read again under the lease: a second commit of the same import must not write twice.
    const again = ppImportReplay_(svc, ctx, importId);
    if (again) return again;
    const job = ppImportJob_(svc, ctx, importId);
    const imp = job.imp;
    const writes = [];
    let fys, from = imp.date_from, to = imp.date_to;
    if (imp.kind === 'statement') {
      const plan = ppImportStmPlan_(svc, job.staged);
      fys = plan.fys.map(function (s) {
        if (s.news.length) {
          const added = s.news.map(function (r) { return Object.assign({}, r, { import_id: importId }); });
          writes.push({ kind: 'STMROWS', fy: s.fy, rows: s.old.concat(added) });
        }
        return { fy: s.fy, rows: s.news.length + s.dupRows, added: s.news.length, replaced: 0, dup: s.dupRows, pp: s.ppNew };
      });
      const dates = job.staged.filter(function (r) { return r && r.date; }).map(function (r) { return r.date; }).sort();
      from = dates.length ? dates[0] : '';
      to = dates.length ? dates[dates.length - 1] : '';
    } else {
      const plan = ppImportVisitPlan_(svc, imp, job.staged);
      fys = plan.filter(function (s) { return s.rows.length || s.removed.length; }).map(function (s) {
        const added = s.rows.map(function (r) { return Object.assign({}, r, { import_id: importId }); });
        writes.push({ kind: 'VISITS', fy: s.fy, rows: s.keep.concat(added) });
        return { fy: s.fy, rows: s.rows.length, added: s.rows.length, replaced: s.removed.length, dup: 0, pp: 0 };
      });
    }
    // A commit that failed after its data flipped (the IMPORTS update below threw, or the flip stopped part way) is
    // finished here: a FY whose pointer already names this import keeps the counts saved before that flip, since
    // planning again against the new data would count the import's own rows as replaced or repeated.
    let saved = [];
    try { saved = JSON.parse(imp.result || '[]'); } catch (e) { saved = []; }
    const settings = ppSettings_(svc);
    const flipped = function (fy) { return ppDataOf_(settings, fy).import === importId; };
    fys = fys.map(function (r) {
      if (!flipped(r.fy)) return r;
      const before = (Array.isArray(saved) ? saved : []).filter(function (s) { return s && Number(s.fy) === r.fy; })[0];
      return before || r;
    });
    const todo = writes.filter(function (w) { return !flipped(w.fy); });
    // Saved before the flip, while the import still stages: what a retry needs for the FYs that flip now.
    if (!svc.store('pp').update('IMPORTS', 'import_id', importId, { result: JSON.stringify(fys) })) throw apiError_('INTERNAL');
    if (todo.length) ppDataCommitWrites_(svc, todo, ctx.user.username, importId);
    const sum = function (k) { return fys.reduce(function (a, r) { return a + r[k]; }, 0); };
    const pp = Math.round(sum('pp') * 100) / 100;
    const rowsIn = fys.reduce(function (a, r) { return a + r.rows; }, 0);
    if (!svc.store('pp').update('IMPORTS', 'import_id', importId, {
      state: 'committed', fys: fys.map(function (r) { return r.fy; }).join(','), date_from: from, date_to: to, rows_in: String(rowsIn),
      rows_added: String(sum('added')), rows_replaced: String(sum('replaced')), rows_dup: String(sum('dup')), pp_sum: String(pp),
      committed_at: svc.clock.nowIso(), result: JSON.stringify(fys),
    })) throw apiError_('INTERNAL');
    ppImportDropStage_(svc);
    audit_(svc, ctx, 'pp.import', 'pp', importId, {
      importId: importId, kind: imp.kind, fys: fys.map(function (r) { return r.fy; }), added: sum('added'), replaced: sum('replaced'), pp: pp,
    });
    return { fys: fys };
  } finally {
    ppSyncReleaseLease_(svc, importId);
  }
}

// Under the script lock, which a commit takes its lease under: a commit that holds the lease for this import goes on,
// and the cancel is refused (CONFLICT) instead of marking a committed import cancelled.
function ppImportCancel_(params, ctx, svc) {
  const importId = ppImportParseId_((params || {}).importId);
  svc.lock.withLock(function () {
    ppImportOpen_(svc, ctx, importId);
    const lease = ppSyncLease_(svc);
    if (lease && lease.runId === importId && Number(lease.exp) > svc.clock.nowMs()) throw apiError_('CONFLICT', PP_IMPORT_BUSY);
    if (!svc.store('pp').update('IMPORTS', 'import_id', importId, { state: 'cancelled' })) throw apiError_('INTERNAL');
  });
  ppImportDropStage_(svc);
  return { cancelled: true };
}

// Committed imports of IMPORTS rows, newest first, of one FY (null: all), at most `limit`:
// [{ importId, kind, fys, fileNames, from, to, added, replaced, pp, by, at }].
function ppImportsRows_(all, fy, limit) {
  return all.filter(function (r) { return r.state === 'committed'; }).reverse().map(function (r) {
    return {
      importId: r.import_id, kind: r.kind, fys: r.fys ? r.fys.split(',').map(Number) : [], fileNames: r.file_names ? r.file_names.split(', ') : [],
      from: r.date_from, to: r.date_to, added: Number(r.rows_added) || 0, replaced: Number(r.rows_replaced) || 0, pp: Number(r.pp_sum) || 0,
      by: r.by, at: r.committed_at,
    };
  }).filter(function (r) { return fy === null || r.fys.indexOf(fy) !== -1; }).slice(0, limit);
}

// pp.imports.list {fy?, limit?}: { rows } as ppImportsRows_ gives them; none before setup() has made IMPORTS.
function ppImportsList_(params, ctx, svc) {
  const p = params || {};
  let fy = null;
  if (p.fy !== undefined && p.fy !== null) {
    if (typeof p.fy !== 'number' || !Number.isInteger(p.fy)) throw apiError_('INVALID_INPUT');
    fy = p.fy;
  }
  let limit = PP_IMPORT_LIST_DEFAULT;
  if (p.limit !== undefined && p.limit !== null) {
    if (typeof p.limit !== 'number' || !Number.isInteger(p.limit) || p.limit < 1 || p.limit > PP_IMPORT_LIST_MAX) throw apiError_('INVALID_INPUT');
    limit = p.limit;
  }
  return { rows: ppImportsRows_(ppSheetRowsOrNone_(svc, 'IMPORTS').rows, fy, limit) };
}
