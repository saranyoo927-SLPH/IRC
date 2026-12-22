// Pure logic of the PP Claim settings page (tested in tests/web/pp-settings.test.js).

// Mirrors ppParseSheetId_ (gas/src/PpSettings.js): a /d/<id> URL or a bare id of 20+ [A-Za-z0-9_-]; null instead of throwing.
export function parseSheetId(text) {
  const s = typeof text === 'string' ? text.trim() : '';
  const m = /\/d\/([A-Za-z0-9_-]+)/.exec(s);
  const id = m ? m[1] : s;
  return /^[A-Za-z0-9_-]{20,}$/.test(id) ? id : null;
}

// rows: [{ code, name, rate, ... }] -> { ok, errors: [{ index, field, message }] }. Rows without a code are new: their
// duplicates are not flagged (the backend gives each its own code).
export function priceRowsValid(rows) {
  const errors = [];
  const list = Array.isArray(rows) ? rows : [];
  const seen = new Map();
  list.forEach((r, index) => {
    const row = r || {};
    if (typeof row.name !== 'string' || !row.name.trim()) errors.push({ index, field: 'name', message: 'ชื่อรายการต้องไม่ว่าง' });
    const raw = row.rate;
    const rate = typeof raw === 'number' ? raw : (typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN);
    if (!Number.isFinite(rate) || rate < 0) errors.push({ index, field: 'rate', message: 'อัตราต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป' });
    const code = typeof row.code === 'string' ? row.code.trim() : '';
    if (code) {
      if (seen.has(code)) errors.push({ index, field: 'code', message: 'รหัสราคาซ้ำ' });
      else seen.set(code, index);
    }
  });
  return { ok: errors.length === 0, errors };
}

// SYNC_LOG stores warnings as a JSON array; the failure message is its first item.
export function syncWarnings(row) {
  const w = row && row.warnings;
  if (Array.isArray(w)) return w.map(String);
  if (typeof w !== 'string' || !w) return [];
  try { const a = JSON.parse(w); return Array.isArray(a) ? a.map(String) : [String(a)]; } catch (e) { return [w]; }
}

export function syncRowLabel(row) {
  const st = row && row.status;
  if (st === 'ok') return 'สำเร็จ';
  if (st === 'failed') {
    const msg = syncWarnings(row)[0];
    return msg ? 'ล้ม — ' + msg : 'ล้ม';
  }
  if (st === 'timeout') return 'เกินเวลา';
  if (st === 'busy') return 'ข้าม — มีการซิงก์อื่นทำงานอยู่';
  return String((row && row.status) || '');
}

// tabs_skipped is a JSON array of tab titles.
export function syncSkippedTabs(row) {
  const t = row && row.tabs_skipped;
  if (Array.isArray(t)) return t.map(String);
  if (typeof t !== 'string' || !t) return [];
  try { const a = JSON.parse(t); return Array.isArray(a) ? a.map(String) : []; } catch (e) { return []; }
}

// Mirrors ppFyConfigured_ (gas/src/PpSettings.js): a sync needs a saved file on both sides.
export const filesReady = (files) => !!files && (files.service || []).length > 0 && (files.statement || []).length > 0;
export const FILES_NOT_READY_TEXT = 'ยังซิงก์ไม่ได้ ต้องบันทึกทั้งไฟล์ทะเบียนบริการและไฟล์ Statement ของปีงบนี้';

export const RULE_KIND_LABEL = { alias: 'ชื่อเรียกแทน', basket: 'ตะกร้า', aux: 'บริการเสริม', composite: 'แพ็กเกจรวม' };
export const ruleKindLabel = (k) => RULE_KIND_LABEL[k] || String(k || '');

// The totals rule health shows from this year's prices: the baskets, then the packages (spec 6.4.3).
export function ruleTotals(data) {
  const d = data || {};
  const rows = (list, kind) => (Array.isArray(list) ? list : []).map((r) => ({ kind, label: r.label || r.id, total: r.total }));
  return [...rows(d.basketTotals, 'basket'), ...rows(d.compositeTotals, 'composite')];
}

export const REF_SOURCE_LABEL = [['raw', 'ทะเบียน'], ['sameDay', 'บริการวันเดียวกัน'], ['backfill', 'Statement'], ['none', 'ไม่มี']];

// Merges a fresh pp.settings.get response into the page state without losing unsaved edits.
// keepPrices / keepFiles: keep the typed price rows (and their errors) / file lists; otherwise the server copy replaces them.
// Returns a new state object; the caller assigns it (Object.assign) so the page keeps one identity per mount.
export function mergeSettings(state, data, { keepPrices = false, keepFiles = false } = {}) {
  const d = data || {};
  return {
    ...state,
    data: d,
    files: keepFiles ? state.files : { service: [...(d.files?.service || [])], statement: [...(d.files?.statement || [])] },
    prices: keepPrices ? state.prices : (d.prices || []).map((p) => ({ ...p })),
    priceErrors: keepPrices ? state.priceErrors : [],
    dirtyPrices: keepPrices ? !!state.dirtyPrices : false,
    dirtyFiles: keepFiles ? !!state.dirtyFiles : false,
  };
}

// Request token: begin() hands out a token; only the newest token is current, so a late response is dropped.
export function createGuard() {
  let n = 0;
  return { begin: () => ++n, isCurrent: (t) => t === n };
}
