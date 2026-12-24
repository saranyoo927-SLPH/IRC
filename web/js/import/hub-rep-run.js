// Import hub, step 2 (non-DOM): stage, commit, cancel and retry the REP import of each register and payer.
// The backend keeps one pending import per register (a begin cancels the register's earlier one), so a register's
// second payer waits until the first is committed.
import { ApiError } from '../api.js';
import { runArImport, commitArImport, withRowCapHint } from '../ar/import-run.js';

// Only an API error (a backend answer or a network failure) has words fit for the clerk; anything else is a fixed line.
export const msgOf = (e, fallback) => (e instanceof ApiError && e.message) || fallback;

export const REP_STATE_TEXT = { pending: 'รอตรวจ', waiting: 'รอนำเข้าผู้จ่ายก่อนหน้า', ready: 'พร้อมนำเข้า', done: 'นำเข้าแล้ว' };

// A stage or a commit that failed: not imported without a retry.
export const failedState = (e) => e.state === 'failed' || e.state === 'commit-failed';
const held = (e) => e.state === 'ready' || (failedState(e) && e.importId);

// groups (ordered by register) -> entries: the first group of each register is pending, the rest of it waits.
export function planRepEntries(groups) {
  const first = new Set();
  return (groups || []).map((g) => {
    const state = first.has(g.reg) ? 'waiting' : 'pending';
    first.add(g.reg);
    return { ...g, state, importId: null, preview: null, result: null, error: '', sent: null };
  });
}

export async function stageRepEntries(api, entries, { ids = null, onProgress = () => {} } = {}) {
  const todo = entries.filter((e) => e.state === 'pending' && (!ids || ids.includes(e.id)));
  let n = 0;
  for (const e of todo) {
    n++;
    try {
      const out = await runArImport(api, { reg: e.reg, kind: 'REP', fileNames: e.fileNames, rows: e.rows, meta: { payer: e.payer, template: e.template } },
        { onProgress: (p) => { try { onProgress({ id: e.id, n, of: todo.length, sent: p.sent, total: p.total }); } catch { /* progress display only */ } } });
      Object.assign(e, { state: 'ready', importId: out.importId, preview: out.preview, sent: { rows: e.rows, refs: e.refs }, error: '' });
    } catch (err) {
      Object.assign(e, { state: 'failed', error: withRowCapHint(msgOf(err, 'ตรวจไฟล์ไม่สำเร็จ'), e.rows.length), importId: err?.importId ?? null });
    }
  }
  return entries;
}

// Commits every ready entry in order. A committed entry frees its register: the next waiting entry of that register
// becomes pending. Returns the entries that just became pending.
export async function commitRepEntries(api, entries, { onProgress = () => {} } = {}) {
  const todo = entries.filter((e) => e.state === 'ready');
  const next = [];
  let n = 0;
  for (const e of todo) {
    n++;
    try { onProgress({ id: e.id, n, of: todo.length }); } catch { /* progress display only */ }
    try {
      e.result = await commitArImport(api, { reg: e.reg, importId: e.importId });
      e.state = 'done';
      const w = entries.find((x) => x.reg === e.reg && x.state === 'waiting');
      if (w) { w.state = 'pending'; next.push(w); }
    } catch (err) {
      Object.assign(e, { state: 'commit-failed', error: msgOf(err, 'นำเข้าไม่สำเร็จ') });
    }
  }
  return next;
}

// Cancels the stage each held entry (of `ids`, or all) keeps on the backend; any refusal is swallowed (the backend
// clears stale stages itself). A ready entry goes back to pending; a failed one keeps its state and error.
// Done and waiting entries are never touched.
export async function cancelRepEntries(api, entries, ids = null) {
  for (const e of entries.filter((x) => held(x) && (!ids || ids.includes(x.id)))) {
    try { await api('ar.import.cancel', { reg: e.reg, importId: e.importId }); } catch { /* see above */ }
    e.importId = null;
    if (e.state !== 'ready') continue;
    Object.assign(e, { preview: null, sent: null, state: 'pending' });
  }
  return entries;
}

// ids of the failed or commit-failed entries that still hold a stage on the backend.
export const heldRepIds = (entries) => entries.filter((e) => failedState(e) && e.importId).map((e) => e.id);

export function retryRepIds(entries) {
  const out = [];
  for (const e of entries) {
    if (!failedState(e)) continue;
    Object.assign(e, { state: 'pending', importId: null, preview: null, sent: null, error: '' });
    out.push(e.id);
  }
  return out;
}
