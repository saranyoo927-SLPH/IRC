import vm from 'node:vm';
import { plain } from './gas.js';
import { REPS } from '../fixtures/dmis/reps.js';

// Shared DMIS test helpers. f = makeFakeSvc() result, G = loadGas().ctx.
const ROLE_USERS = { VIEWER: 'viewer1', EXECUTIVE: 'exec1', AUDITOR: 'audit1', CLAIM_STAFF: 'claim1', ADMIN: 'admin1' };
const PIN = '123456';

const str = (v) => (v === null || v === undefined ? '' : String(v));
const gasConst = (G, expr) => plain(vm.runInContext(expr, G));

// Creates the role's test user (PIN 123456) if missing, logs in through handle_ and returns the token.
export function loginAs(f, G, role) {
  const username = ROLE_USERS[role];
  if (!username) throw new Error('unknown role: ' + role);
  if (!f.svc.props.get('PIN_PEPPER')) f.svc.props.set('PIN_PEPPER', 'pep');
  if (!G.findUser_(f.svc, username)) G.createUser_(f.svc, { username, displayName: username, role, pin: PIN });
  const r = G.handle_({ action: 'auth.login', username, pin: PIN }, f.svc);
  if (!r.ok) throw new Error('login failed: ' + r.error.code);
  return r.data.token;
}

export function call(f, G, token, action, params) {
  return plain(G.handle_({ action, token, ...(params || {}) }, f.svc));
}

// Imports one fixture REP through the real actions: importBegin, importChunk (seq 0.., chunkSize rows each), importCommit.
// Returns the commit response, or the first failing begin/chunk response.
export function importRep(f, G, token, def, { chunkSize = 2 } = {}) {
  const begin = call(f, G, token, 'dmis.importBegin', {
    rep: def.rep, denyCodes: def.denyCodes, fileName: def.rep.rep_no + '.xls', rowCount: def.items.length,
  });
  if (!begin.ok) return begin;
  const importId = begin.data.importId;
  for (let seq = 0; seq * chunkSize < def.items.length; seq++) {
    const rows = def.items.slice(seq * chunkSize, (seq + 1) * chunkSize);
    const r = call(f, G, token, 'dmis.importChunk', { importId, seq, rows });
    if (!r.ok) return r;
  }
  return call(f, G, token, 'dmis.importCommit', { importId });
}

// Writes seed FUNDS/DENY_CODES (once), then each fixture REP as an active REPS row plus its ITEMS_<FUND> rows
// (case_key filled, import_id 't') straight into the fake sheets, bypassing the import actions.
export function seedDmis(f, G, repKeys) {
  const db = f.sheets.dmis;
  const seed = plain(G.dmisSeedRows_());
  if (!db.FUNDS.length) db.FUNDS.push(...seed.FUNDS);
  if (!db.DENY_CODES.length) db.DENY_CODES.push(...seed.DENY_CODES);
  const repCols = gasConst(G, 'SCHEMA.dmis.REPS');
  const itemCols = gasConst(G, 'DMIS_ITEM_COLUMNS');
  (repKeys || []).forEach((key) => {
    const def = REPS[key];
    if (!def) throw new Error('unknown fixture REP: ' + key);
    const fund = def.rep.fund;
    const rep = {
      ...def.rep, file_name: def.rep.rep_no + '.xls', state: 'active', import_id: 't',
      imported_at: f.svc.clock.nowIso(), imported_by: 'seed', chunks_done: '0', rows_received: def.items.length,
    };
    db.REPS.push(Object.fromEntries(repCols.map((c) => [c, str(rep[c])])));
    const sheet = 'ITEMS_' + fund;
    if (!db[sheet]) db[sheet] = [];
    def.items.forEach((it) => {
      const row = { ...it, case_key: G.dmisCaseKey_(fund, it.pid, it.service_date, it.item), import_id: 't' };
      db[sheet].push(Object.fromEntries(itemCols.map((c) => [c, str(row[c])])));
    });
  });
}
