// Per-register state of the all-in-one OPD setup import: stage, commit, cancel and retry one register at a time.
import { OPD_REGS } from './registers.js';
import { runArImport, commitArImport, commitPayload } from './import-run.js';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const msgOf = (e, fallback) => (e && e.message) || fallback;

// Entry state: not-installed | no-mapping | no-rows | empty | pending | ready | failed | done | commit-failed
// caseCounts: { [reg]: counts.cases | null (its ar.meta failed) }. A register with no count read is empty by the rule
// (spec 6.5); countUnknown lets the page say why.
export function planEntries(split, data, caseCounts) {
  const regs = data && data.regs && typeof data.regs === 'object' ? data.regs : {};
  const byReg = (split && split.byReg) || {};
  const counts = caseCounts || {};
  return OPD_REGS.map((reg) => {
    const rows = (has(byReg, reg) && byReg[reg]) || [];
    const empty = !(counts[reg] > 0);
    const maps = has(regs, reg) ? regs[reg] : null;
    let state = 'pending';
    if (!Array.isArray(maps)) state = 'not-installed';
    else if (!maps.length) state = 'no-mapping';
    else if (!rows.length) state = 'no-rows';
    else if (empty) state = 'empty';
    return {
      reg, rows, state, empty, countUnknown: counts[reg] === null, include: false, importId: null, preview: null, result: null, error: '',
      selected: new Set(), all: false,
    };
  });
}

export async function stageEntries(api, entries, { fileNames, regs = null, onProgress = () => {} } = {}) {
  const todo = entries.filter((e) => e.state === 'pending' && (!regs || regs.includes(e.reg)));
  let n = 0;
  for (const e of todo) {
    n++;
    try {
      const out = await runArImport(api, { reg: e.reg, kind: 'SETUP', fileNames, rows: e.rows },
        { onProgress: (p) => onProgress({ reg: e.reg, n, of: todo.length, sent: p.sent, total: p.total }) });
      Object.assign(e, { state: 'ready', importId: out.importId, preview: out.preview, selected: new Set(), all: false, error: '' });
    } catch (err) {
      Object.assign(e, { state: 'failed', error: msgOf(err, 'ตรวจไฟล์ไม่สำเร็จ'), importId: err?.importId ?? null });
    }
  }
  return entries;
}

// onProgress({ reg, n, of }) runs before each register's commit (of: the registers being committed); it only shows
// progress, so a callback that throws changes nothing that is committed.
export async function commitEntries(api, entries, { onProgress = () => {} } = {}) {
  const todo = entries.filter((x) => x.state === 'ready');
  let n = 0;
  for (const e of todo) {
    n++;
    try { onProgress({ reg: e.reg, n, of: todo.length }); } catch { /* progress display only */ }
    try {
      e.result = await commitArImport(api, commitPayload(e.reg, e.importId, e.selected, e.all));
      e.state = 'done';
    } catch (err) {
      Object.assign(e, { state: 'commit-failed', error: msgOf(err, 'นำเข้าไม่สำเร็จ') });
    }
  }
  return entries;
}

// The case counts of the page after a commit ({ [reg]: counts.cases | null }), as a new object: a register that this
// commit created cases in is no longer empty, so the next check plans it as pending. Only `created > 0` counts: a
// register marked non-empty on anything weaker would be imported without its tick (spec 6.5).
export function countsAfterCommit(caseCounts, entries) {
  const out = { ...(caseCounts || {}) };
  for (const e of entries || []) {
    const created = Number(e && e.state === 'done' && e.result ? e.result.created : 0);
    if (created > 0) out[e.reg] = Math.max(Number(out[e.reg]) || 0, created);
  }
  return out;
}

export async function cancelEntries(api, entries, regs = null) {
  // a failed entry holds an importId only when its begin worked: that stage (and no one else's) is dropped too
  for (const e of entries.filter((x) => (x.state === 'ready' || (x.state === 'failed' && x.importId)) && (!regs || regs.includes(x.reg)))) {
    try { await api('ar.import.cancel', { reg: e.reg, importId: e.importId }); } catch { /* the backend clears stale stages itself */ }
    e.importId = null;
    if (e.state === 'failed') continue;
    e.preview = null;
    e.state = e.empty && !e.include ? 'empty' : 'pending';
  }
  return entries;
}

// For registers with no cases yet: ticking one lets it be imported. Unticking drops the importId, so the caller cancels
// the entry's stage (ready, or failed after its begin) first.
export function setInclude(entry, on) {
  entry.include = on;
  if (on && entry.state === 'empty') entry.state = 'pending';
  else if (!on && entry.empty && ['pending', 'failed', 'commit-failed'].includes(entry.state)) {
    Object.assign(entry, { state: 'empty', error: '', importId: null, preview: null });
  }
}

export function retryRegs(entries) {
  const out = [];
  for (const e of entries) {
    if (e.state !== 'failed' && e.state !== 'commit-failed') continue;
    if (e.empty && !e.include) continue;
    Object.assign(e, { state: 'pending', importId: null, preview: null, error: '' });
    out.push(e.reg);
  }
  return out;
}

export const missingEntries = (entries) => entries.filter((e) => e.rows.length > 0 && e.state !== 'done');

// Whether this round already imported a register (its result is worth keeping on screen after a cancel).
export const anyImported = (entries) => entries.some((e) => e.state === 'done');
