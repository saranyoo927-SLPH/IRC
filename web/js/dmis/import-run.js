// Pure logic of the REP import page: chunking, retrying upload and the pre-import check table.
// No DOM, so it runs in Node tests. Messages never carry patient data (only file names, REP numbers, row counts).

export const CHUNK_SIZE = 500;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const RETRYABLE = ['NETWORK', 'INTERNAL', 'CONFLICT', 'UPSTREAM_FAILED'];

export function chunkRows(rows, size = CHUNK_SIZE) {
  const out = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

export const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs one request with up to `retries` retries (waits 1, 2, 4 s) while the error code is retryable.
// onFail(e, attempt) sees every failure; the last error is thrown. The AR and PP import runners use it too.
export async function withRetry(fn, { retries, sleep, onFail }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      onFail?.(e, attempt);
      if (!RETRYABLE.includes(e?.code) || attempt >= retries) throw e;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

// begin -> every chunk in order (seq 0..n-1, one at a time) -> commit. Resending a seq is safe on the backend.
export async function runImport(apiFn, parsed, { fileName, onProgress = () => {}, retries = 3, sleep = defaultSleep } = {}) {
  const { rep, items, denyCodes } = parsed;
  const opts = { retries, sleep };
  const { importId } = await withRetry(
    () => apiFn('dmis.importBegin', { rep, denyCodes, fileName, rowCount: items.length }), opts);
  let sent = 0;
  const chunks = chunkRows(items);
  for (let seq = 0; seq < chunks.length; seq++) {
    await withRetry(() => apiFn('dmis.importChunk', { importId, seq, rows: chunks[seq] }), opts);
    sent += chunks[seq].length;
    onProgress({ sent, total: items.length });
  }
  // importCommit is not idempotent: when an earlier attempt failed retryably its reply may have been lost
  // after the commit succeeded, so a later failure is checked against precheck before it is reported.
  let retryableSeen = false;
  try {
    return await withRetry(() => apiFn('dmis.importCommit', { importId }), {
      ...opts, onFail: (e) => { if (RETRYABLE.includes(e?.code)) retryableSeen = true; },
    });
  } catch (e) {
    if (!retryableSeen) throw e;
    let status;
    try {
      status = (await apiFn('dmis.precheck', { repNos: [rep.rep_no] })).results?.[rep.rep_no];
    } catch {
      throw e;
    }
    if (status !== 'duplicate') throw e;
    return { repNo: rep.rep_no, fund: rep.fund, rowCount: items.length, cases: null, capacityWarn: false, recovered: true };
  }
}

// files: [{ name, size, result }]; precheck: { [repNo]: 'new'|'duplicate'|'stale' }.
export function checkRows(files, precheck) {
  const seen = new Set();
  return files.map((f) => {
    const base = { name: f.name, fund: '', repNo: '', repDate: '', rows: 0, claim: 0, pay: 0, deny: 0, warnings: [], needsConfirm: false };
    const bad = (message) => ({ ...base, verdict: 'ผิดรูปแบบ', importable: false, message });
    if (f.size > MAX_FILE_BYTES) return bad('ไฟล์ใหญ่เกิน 25 MB');
    const r = f.result;
    if (!r || !r.ok) return bad((r && r.error) || 'อ่านไฟล์ไม่ได้');
    const row = {
      ...base, fund: r.rep.fund, repNo: r.rep.rep_no, repDate: r.rep.rep_date, rows: r.items.length,
      // Summary's totals, as on the cards and the dashboard: the rows can hold money in จ่ายเพิ่ม / เรียกคืน instead of ชดเชย
      claim: r.rep.normal_claim, pay: r.rep.normal_pay, deny: r.rep.normal_deny, warnings: r.warnings || [],
      // only a sum mismatch blocks until the user confirms; other warnings are shown but do not block
      needsConfirm: !!r.checks && (r.checks.sumPayOk === false || r.checks.sumDenyOk === false),
    };
    if (seen.has(row.repNo)) return { ...row, verdict: 'ซ้ำ', importable: false, message: 'ไฟล์นี้เป็น REP เดียวกับไฟล์ก่อนหน้า' };
    seen.add(row.repNo);
    const st = precheck[row.repNo];
    if (st === 'duplicate') return { ...row, verdict: 'ซ้ำ', importable: false, message: 'REP นี้นำเข้าแล้ว' };
    if (st === 'stale') return { ...row, verdict: 'ค้างจากการนำเข้าที่ล้มเหลว', importable: true, message: 'จะล้างข้อมูลที่ค้างอยู่ก่อนนำเข้าใหม่' };
    if (st === 'new') return { ...row, verdict: 'ใหม่', importable: true, message: '' };
    return bad('ตรวจสอบสถานะ REP ไม่ได้');
  });
}

// entries: [{ name, size, result }] where result came from parseRep(model, { hcode: null }) (null when not parsed).
// Learns the configured hcode from one dmis.precheck, rejects files whose hcode differs, then runs checkRows.
// Returns { entries, rows, error } (error = precheck failure message, files are then not importable).
export async function checkFiles(apiFn, entries) {
  const repNos = [...new Set(entries.filter((e) => e.size <= MAX_FILE_BYTES && e.result?.ok).map((e) => e.result.rep.rep_no))];
  let pre = { results: {}, hcode: null };
  let error = '';
  let out = entries;
  if (repNos.length) {
    try {
      pre = await apiFn('dmis.precheck', { repNos });
    } catch (e) {
      error = (e && e.message) || 'ตรวจสถานะ REP ไม่สำเร็จ';
      out = entries.map((en) => (en.result?.ok ? { ...en, result: { ok: false, error: 'ตรวจสถานะ REP ไม่สำเร็จ' } } : en));
    }
    if (!error && pre.hcode) {
      out = entries.map((en) => (en.result?.ok && en.result.rep.hcode !== pre.hcode
        ? { ...en, result: { ok: false, error: `รหัสหน่วยบริการในไฟล์ (${en.result.rep.hcode}) ไม่ใช่ ${pre.hcode}` } } : en));
    }
  }
  return { entries: out, rows: checkRows(out, pre.results || {}), error };
}
