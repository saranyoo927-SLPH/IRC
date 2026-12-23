// Sends parsed AR rows through the staged import: begin -> chunks -> preview, then commit on request.
import { chunkRows, RETRYABLE } from '../dmis/import-run.js';

// The most rows one AR import takes (the backend's limit); past it the message tells the user to split by month.
export const AR_MAX_ROWS = 30000;
export const SPLIT_MONTH_HINT = 'แบ่งไฟล์เป็นรายเดือนแล้วนำเข้าทีละเดือน';
export const withRowCapHint = (message, rowCount) => (rowCount > AR_MAX_ROWS ? `${message} — ${SPLIT_MONTH_HINT}` : message);

const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Up to `retries` retries (waits 1, 2, 4 s) while the error code is retryable.
async function withRetry(fn, { retries, sleep }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (!RETRYABLE.includes(e?.code) || attempt >= retries) throw e;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

// begin is not retried (a CONFLICT there means someone else is importing and the user should see it);
// resending a chunk seq or asking for the preview again is safe on the backend.
export async function runArImport(apiFn, { reg, kind, fileNames, rows, meta }, { onProgress = () => {}, retries = 3, sleep = defaultSleep } = {}) {
  const opts = { retries, sleep };
  const began = await apiFn('ar.import.begin', { reg, kind, fileNames, rowCount: rows.length, meta });
  const importId = typeof began === 'string' ? began : began.importId;
  // a failure after begin leaves a stage on the backend: the same error goes out with the importId so the caller can cancel it
  try {
    const chunks = chunkRows(rows);
    let sent = 0;
    for (let seq = 0; seq < chunks.length; seq++) {
      await withRetry(() => apiFn('ar.import.chunk', { reg, importId, seq, rows: chunks[seq] }), opts);
      sent += chunks[seq].length;
      onProgress({ sent, total: rows.length });
    }
    const preview = await withRetry(() => apiFn('ar.import.preview', { reg, importId }), opts);
    return { importId, preview };
  } catch (e) {
    if (e && typeof e === 'object' && Object.isExtensible(e)) e.importId = importId;
    throw e;
  }
}

// commit changes data and is not retried here: the caller decides after a failure.
export function commitArImport(apiFn, { reg, importId, applyRows, applyAll }) {
  return apiFn('ar.import.commit', { reg, importId, applyRows, applyAll });
}

// Params of ar.import.commit: the ticked conflict rows, or every conflict.
export function commitPayload(reg, importId, selected, all) {
  return all ? { reg, importId, applyAll: true } : { reg, importId, applyRows: [...selected].sort((a, b) => a - b) };
}
