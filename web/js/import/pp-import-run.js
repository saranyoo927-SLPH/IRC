// Import hub, PP Claim (non-DOM): which hub files feed PP, the rows each staged import sends, and the pp.import.* calls
// (spec 2026-12-23 PP 6). Visits and the Statement are two imports, run one after the other; rows go in file-list order.
// Messages name a file, sheet and place only, never a value from a row.
import { ApiError } from '../api.js';
import { chunkRows, withRetry, defaultSleep } from '../dmis/import-run.js';
import { ppVisitsFromModel, ppStatementFromModel, ppMergeVisitFiles } from './pp-extract.js';
import { destinationsOf } from './hub-files.js';
import { syncRowLabel } from '../pp/settings-model.js';
import { fmtNum } from '../format.js';

// The backend's CONFLICT text while a sync or another import holds PP_SYNC_LEASE (PP_IMPORT_BUSY in gas/src/PpImport.js).
export const PP_BUSY_TEXT = 'PP กำลังซิงก์หรือนำเข้าอยู่ ลองใหม่อีกครั้งภายหลัง';
export const PP_KIND_TEXT = { visits: 'ทะเบียนบริการ', statement: 'Statement' };
// pp.import.begin takes at most this many rows (CONFIG.PP_IMPORT_MAX_ROWS); a bigger part is refused here, with the
// backend's words (ppImportTooManyText_ in gas/src/PpImport.js), before anything is sent.
export const PP_IMPORT_MAX_ROWS = 30000;
export const ppTooManyText = (kind) => (kind === 'statement'
  ? `นำเข้า Statement ได้ครั้งละไม่เกิน ${fmtNum(PP_IMPORT_MAX_ROWS)} แถว ให้แบ่งไฟล์ STM เป็นหลายรอบ (ประมาณ 3 เดือนต่อรอบ)`
  : `นำเข้าครั้งบริการได้ครั้งละไม่เกิน ${fmtNum(PP_IMPORT_MAX_ROWS)} แถว ให้แบ่งไฟล์ HOSxP เป็นหลายรอบ`);
// A visits import takes at most this many date ranges, one per HOSxP file (PP_IMPORT_RANGES_MAX); more are refused
// here with the backend's words (ppImportTooManyFilesText_ in gas/src/PpImport.js).
export const PP_IMPORT_RANGES_MAX = 20;
export const PP_TOO_MANY_FILES_TEXT = `ส่งไฟล์ HOSxP เข้า PP ได้ครั้งละไม่เกิน ${PP_IMPORT_RANGES_MAX} ไฟล์ ให้แบ่งนำเข้าเป็นหลายรอบ`;

const msgOf = (e, fallback) => (e instanceof ApiError && e.message) || fallback;

// The PP columns of a workbook, read while the hub still holds its model (the model is not kept). null when they cannot
// be read: the file then goes to no PP destination, and its other destinations work as usual.
export function ppReadModel(model, name) {
  try {
    return { visits: ppVisitsFromModel(model), statement: ppStatementFromModel(model, { name }) };
  } catch {
    return null;
  }
}

// Does PP take this file through destination `d` (of destinationsOf)? A HOSxP file needs every PP column, an STM file a
// sheet with a PP column. A file whose PP columns were not read (no pp.import, or they could not be read) is not taken.
export function ppTakes(pp, d) {
  if (d.id === 'pp-visits') return !!pp?.visits?.ok;
  if (d.id === 'pp-statement') return (pp?.statement?.sheets?.length || 0) > 0;
  return true;
}

// PP visits of a HOSxP file that pp-extract.js could not read (date, HN, time or VN) and does not send. The import
// still replaces the stored visits in the file's date range, so a stored copy of such a visit goes.
export const ppSkippedText = (n) => `ครั้งบริการ PP ที่อ่านไม่ได้ ${fmtNum(n)} ครั้ง ไม่ส่งเข้า PP (ข้อมูลเดิมในช่วงวันที่นี้จะถูกแทนที่)`;

export const PP_READ_FAILED_TEXT = 'อ่านข้อมูล PP ของไฟล์นี้ไม่ได้ จึงไม่ส่งเข้า PP';

// The line under a file's row when a PP destination of its type cannot take it, or takes a HOSxP file with PP visits it
// could not read ('' none). pp is null when ppReadModel failed on the file, undefined when its PP columns were not read
// (no pp.import).
export function ppFileNote(pp, option, caps) {
  if (pp === undefined) return '';
  const dest = destinationsOf(option, caps).filter((d) => d.id.startsWith('pp-') && !d.skip);
  if (pp === null) return dest.length ? PP_READ_FAILED_TEXT : '';
  for (const d of dest) {
    if (ppTakes(pp, d)) {
      if (d.id === 'pp-visits' && pp.visits.skipped > 0) return ppSkippedText(pp.visits.skipped);
      continue;
    }
    if (d.id === 'pp-visits') return `ไม่มีคอลัมน์ ${(pp.visits?.missing || []).join(', ')} จึงไม่ส่งเข้า PP`;
    return 'ไม่พบชีต Statement ที่มีคอลัมน์ PP จึงไม่ส่งเข้า PP';
  }
  return '';
}

// The files PP sends, from the hub files ({ name, option, pp }, file-list order) and the kept HOSxP files (the PP data of
// files step 1 took out of the list, oldest first). A listed HOSxP file replaces a kept one of the same name: keptLeft is
// what stays kept.
export function ppSourcesOf(listed, kept = []) {
  const visits = [], statement = [];
  for (const f of listed || []) {
    for (const d of destinationsOf(f.option, ['pp.import'])) {
      if (!d.id.startsWith('pp-') || !ppTakes(f.pp, d)) continue;
      if (d.id === 'pp-visits') visits.push({ name: f.name, visits: f.pp.visits });
      else statement.push({ name: f.name, statement: f.pp.statement });
    }
  }
  const names = new Set(visits.map((v) => v.name));
  const keptLeft = (kept || []).filter((k) => !names.has(k.name));
  return { visits: [...keptLeft.map((k) => ({ ...k, kept: true })), ...visits], statement, keptLeft };
}

// The visits import: rows merged with ppMergeVisitFiles (a later file wins a repeated visit), one range per file that has
// a readable date, the names of the files, where each row came from (for the backend's "แถวที่ n"), and how many PP
// visits the files held that could not be read (skipped, not sent).
export function ppVisitsPayload(sources) {
  const from = new Map();
  for (const s of sources || []) s.visits.rows.forEach((r, k) => from.set(r, { name: s.name, k: k + 1 }));
  const merged = ppMergeVisitFiles((sources || []).map((s) => ({ name: s.name, rows: s.visits.rows, range: s.visits.range })));
  return {
    kind: 'visits', rows: merged.rows, ranges: merged.ranges.map((r) => ({ from: r.from, to: r.to })),
    fileNames: [...new Set((sources || []).map((s) => s.name))], origins: merged.rows.map((r) => from.get(r)),
    skipped: (sources || []).reduce((n, s) => n + (Number(s.visits.skipped) || 0), 0),
  };
}

// The Statement import: every row of every sheet read, file by file.
export function ppStatementPayload(sources) {
  const rows = [], origins = [];
  for (const s of sources || []) {
    for (const sh of s.statement.sheets) sh.rows.forEach((r, k) => { rows.push(r); origins.push({ name: s.name, sheet: sh.sheet, k: k + 1 }); });
  }
  return { kind: 'statement', rows, fileNames: [...new Set((sources || []).map((s) => s.name))], origins };
}

// The backend names a bad row "แถวที่ n" (its place among the rows sent); the clerk is told its file (and sheet) instead.
export function ppRowErrorText(message, origins) {
  const m = /^แถวที่ (\d+)(.*)$/s.exec(String(message || ''));
  const o = m && (origins || [])[Number(m[1]) - 1];
  if (!o) return message;
  return (o.sheet ? `ไฟล์ ${o.name} ชีต ${o.sheet} แถว Statement ลำดับที่ ${o.k}` : `ไฟล์ ${o.name} ครั้งบริการที่ส่งเข้า PP ลำดับที่ ${o.k}`) + m[2];
}

// begin (not retried: its refusal is for the clerk) -> chunks of CHUNK_SIZE in order (a resent seq is safe) -> preview.
// Over PP_IMPORT_MAX_ROWS rows, or a visits import over PP_IMPORT_RANGES_MAX ranges, it refuses (INVALID_INPUT) and
// calls nothing.
// A visits import of 0 rows sends no chunk: its ranges still clear the stored visits in them. A failure after the begin
// goes out with the importId, so the caller can cancel the stage.
export async function runPpImport(apiFn, { kind, fileNames, rows, ranges }, { onProgress = () => {}, retries = 3, sleep = defaultSleep } = {}) {
  if (rows.length > PP_IMPORT_MAX_ROWS) throw new ApiError('INVALID_INPUT', ppTooManyText(kind));
  if (kind === 'visits' && (ranges || []).length > PP_IMPORT_RANGES_MAX) throw new ApiError('INVALID_INPUT', PP_TOO_MANY_FILES_TEXT);
  const opts = { retries, sleep };
  const params = { kind, fileNames, rowCount: rows.length };
  if (kind === 'visits') params.ranges = ranges;
  const { importId } = await apiFn('pp.import.begin', params);
  try {
    const chunks = chunkRows(rows);
    let sent = 0;
    for (let seq = 0; seq < chunks.length; seq++) {
      await withRetry(() => apiFn('pp.import.chunk', { importId, seq, rows: chunks[seq] }), opts);
      sent += chunks[seq].length;
      onProgress({ sent, total: rows.length });
    }
    const preview = await withRetry(() => apiFn('pp.import.preview', { importId }), opts);
    return { importId, preview };
  } catch (e) {
    if (e && typeof e === 'object' && Object.isExtensible(e)) e.importId = importId;
    throw e;
  }
}

// A commit writes data: never retried here. The same user's retry of a commit that went through answers
// { fys, replay: true }, which is a success.
export const commitPpImport = (apiFn, importId) => apiFn('pp.import.commit', { importId });

// Any refusal is swallowed: an abandoned stage is cleared by the backend's own housekeeping.
export async function cancelPpImport(apiFn, importId) {
  try { await apiFn('pp.import.cancel', { importId }); } catch { /* see above */ }
}

// The FYs a commit changed: every FY of a visits import, and the FYs where a Statement import added rows.
export function ppChangedFys(kind, result) {
  return ((result && result.fys) || []).filter((r) => kind === 'visits' || Number(r.added) > 0).map((r) => Number(r.fy));
}

// pp.sync.run refuses a FY with no stored visits (ppSync_ in gas/src/PpSync.js: INVALID_INPUT, these words + the FY).
// Such a FY often holds a few Statement rows of a neighbouring FY whose HOSxP months are not imported yet: it waits, it
// has not failed, and pressing "ซิงก์ใหม่" could not help.
const PP_SYNC_NO_VISITS = 'ยังไม่มีข้อมูลนำเข้าของปีงบ';
export const PP_SYNC_WAITING_TEXT = 'ยังไม่ซิงก์ เพราะยังไม่มีข้อมูลรับบริการของปีงบนี้';
const PP_SYNC_STM_KEPT = ' (เก็บแถว Statement แล้ว)';

// The FYs where a Statement import of `done` (the committed parts) added rows.
export function ppStatementAddedFys(done) {
  return new Set((done || []).filter((p) => p.kind === 'statement').flatMap((p) => ppChangedFys(p.kind, p.result)));
}

// The words of a sync for "ซิงก์ปีงบ <fy>: <ผล>" (the words of the PP settings page's sync log); ok: it went through;
// waiting: the FY has no visits yet (not a failure), and says its Statement rows are kept when the import added some
// (stmAdded). A manual sync throws when it fails, and CONFLICT when another sync runs.
export function ppSyncOutcome(r, err, { stmAdded = false } = {}) {
  if (err) {
    if (err?.code === 'INVALID_INPUT' && String(err?.message || '').startsWith(PP_SYNC_NO_VISITS)) {
      return { ok: false, waiting: true, text: PP_SYNC_WAITING_TEXT + (stmAdded ? PP_SYNC_STM_KEPT : '') };
    }
    const m = msgOf(err, '');
    return { ok: false, text: syncRowLabel(err?.code === 'CONFLICT' ? { status: 'busy' } : { status: 'failed', warnings: m ? [m] : [] }) };
  }
  return { ok: r?.status === 'ok', text: syncRowLabel({ status: r?.status, warnings: r?.message ? [r.message] : [] }) };
}
