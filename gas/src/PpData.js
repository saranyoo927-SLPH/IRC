// IRC-PP-DATA: the HOSxP visits and Statement rows staff import. Each FY keeps two slots per kind
// (VISITS_<fy>_A|B, STMROWS_<fy>_A|B); the pointer data.<fy> in PP SETTINGS names the live one, so a failed
// write leaves the old data whole. Pure of Sheets: all access goes through svc.store('pp:data').

const PP_DATA_KINDS_ = { VISITS: { field: 'visits', count: 'visitsN', columns: PP_VISIT_COLUMNS }, STMROWS: { field: 'stm', count: 'stmN', columns: PP_STMROW_COLUMNS } };

// The pointer of one FY from the SETTINGS map. A missing or unreadable key is an empty FY.
function ppDataOf_(settings, fy) {
  const out = { visits: '', stm: '', visitsN: 0, stmN: 0, months: {}, at: '', import: '' };
  let p = null;
  try { p = JSON.parse(settings['data.' + fy] || 'null'); } catch (e) { p = null; }
  if (!p || typeof p !== 'object') return out;
  const slot = function (v) { return v === 'A' || v === 'B' ? v : ''; };
  out.visits = slot(p.visits);
  out.stm = slot(p.stm);
  out.visitsN = Number(p.visitsN) || 0;
  out.stmN = Number(p.stmN) || 0;
  out.months = p.months && typeof p.months === 'object' ? p.months : {};
  out.at = p.at ? String(p.at) : '';
  out.import = typeof p.import === 'string' ? p.import : '';
  return out;
}

// Fiscal years that hold visits or Statement rows, ascending.
function ppDataFys_(settings) {
  const out = [];
  Object.keys(settings).forEach(function (k) {
    const m = /^data\.(\d+)$/.exec(k);
    if (!m) return;
    const d = ppDataOf_(settings, m[1]);
    if (d.visitsN > 0 || d.stmN > 0) out.push(Number(m[1]));
  });
  return out.sort(function (a, b) { return a - b; });
}

// Months ('yyyy-mm') from the FY's first month to last month or the FY's last, whichever is earlier, that hold no
// imported visit: today's month is not over, so it is never "missing". data = ppDataOf_(...); [] when the FY holds no
// visits at all. today = 'yyyy-mm-dd', the Bangkok date of the run's clock (svc.clock.today()).
function ppDataMissingMonths_(data, fy, today) {
  if (!data.visitsN) return [];
  const out = [];
  let y = Number(fy) - 544, m = 10;
  const last = String(today || '').slice(0, 7);
  for (let i = 0; i < 12; i++) {
    const key = y + '-' + (m < 10 ? '0' : '') + m;
    if (key >= last) break;
    if (!data.months[key]) out.push(key);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}

// Rows of one kind and FY from the slot the pointer names; none yet is []. settings: the SETTINGS map when the
// caller has read it already.
function ppReadData_(svc, kind, fy, settings) {
  const k = PP_DATA_KINDS_[kind];
  if (!k) throw new Error('unknown data kind: ' + kind);
  const slot = ppDataOf_(settings || ppSettings_(svc), fy)[k.field];
  if (!slot) return [];
  return svc.store('pp:data').read(kind + '_' + fy + '_' + slot);
}

// Writes whole kinds of whole FYs: each goes to the slot that is not live, then one SETTINGS write flips every
// pointer, then the old slots are emptied. A failure before the flip leaves the old data live.
// writes = [{ kind, fy, rows }]. Returns [{ kind, fy, slot, rows }] (rows = how many were written).
// importId: the import that wrote it, kept in each written FY's pointer (`import`), so a retry of a commit that failed
// after the flip can tell which FYs already hold its rows.
function ppDataCommitWrites_(svc, writes, username, importId) {
  const store = svc.store('pp:data');
  const settings = ppSettings_(svc);
  const plan = writes.map(function (w) {
    const k = PP_DATA_KINDS_[w.kind];
    if (!k) throw new Error('unknown data kind: ' + w.kind);
    const old = ppDataOf_(settings, w.fy)[k.field];
    const slot = old === 'A' ? 'B' : 'A';
    return { w: w, k: k, old: old, slot: slot, name: w.kind + '_' + w.fy + '_' + slot };
  });
  const need = plan.reduce(function (sum, p) { return sum + p.w.rows.length * p.k.columns.length; }, 0);
  if (store.cellCount() + need > CONFIG.PP_DATA_CELL_LIMIT) {
    throw apiError_('CONFLICT', 'ที่เก็บข้อมูล PP ใกล้เต็ม แจ้งผู้ดูแลระบบ');
  }
  // A slot is rewritten whole, so one made with older columns is made again with the current ones.
  plan.forEach(function (p) {
    store.ensureSheet(p.name, p.k.columns, { exactHeader: true });
    store.writeAll(p.name, p.w.rows);
  });

  const pointers = {};
  plan.forEach(function (p) {
    const fy = p.w.fy;
    if (!pointers[fy]) pointers[fy] = ppDataOf_(settings, fy);
    const d = pointers[fy];
    d[p.k.field] = p.slot;
    d[p.k.count] = p.w.rows.length;
    if (p.w.kind === 'VISITS') {
      const months = {};
      p.w.rows.forEach(function (r) {
        const m = String(r.date || '').slice(0, 7);
        if (m) months[m] = (months[m] || 0) + 1;
      });
      d.months = months;
    }
    d.at = svc.clock.nowIso();
    d.import = importId || '';
  });
  const map = {};
  Object.keys(pointers).forEach(function (fy) { map['data.' + fy] = JSON.stringify(pointers[fy]); });
  ppSetSettings_(svc, map, username);

  plan.forEach(function (p) {
    if (!p.old) return;
    try { store.writeAll(p.w.kind + '_' + p.w.fy + '_' + p.old, []); } catch (e) { /* the pointer already flipped; a stale slot is rewritten next time */ }
  });
  return plan.map(function (p) { return { kind: p.w.kind, fy: p.w.fy, slot: p.slot, rows: p.w.rows.length }; });
}
