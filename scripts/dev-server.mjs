// Local dev hub: serves web/ and runs the real gas/src code against in-memory fakes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGas } from '../tests/helpers/gas.js';
import { makeFakeSvc } from '../tests/helpers/fakes.js';
import { makeDmisReps, makeLegacyFetch, makeKbFetch, makeGeminiFake, makePpDevSources, seedPpDev, makeArIpdDev, makeCtDev, arIpdDevModel, makeArOpdDev, arOpdDevMapping, arOpdDevModel, arOpdDevSpec, AR_DEV_CR_RIGHT, AR_OPD_OTHER_DEV_RIGHTS, CHART_DEV_USER, CHART_DEV_PIN, BILL_DEV_GEMINI_KEY } from './dev-data.mjs';
import { importRep, loginAs, call } from '../tests/helpers/dmis.js';
import { parseMapping, parseRegister } from '../web/js/ar/migrate-parse.js';
import { chunkRows } from '../web/js/dmis/import-run.js';
import { applyMigrateTemplate, findHeaderBySpec, specColumnsOf } from '../web/js/ar/opd-map.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT) || 5173;
const MAX_BODY = 1024 * 1024;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

const { ctx, ev } = loadGas();
const KB_URL = 'http://dev.local/kb/';
const urlOf = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);
const ppDev = makePpDevSources();
const fake = makeFakeSvc({
  now: 'real',
  gas: ctx,
  sources: ppDev.sources,
  // Dev-only IP Dashboard service user (matches the fake login below); never a real secret.
  props: { PIN_PEPPER: 'dev', CHART_SVC_USER: CHART_DEV_USER, CHART_SVC_PIN: CHART_DEV_PIN, GEMINI_API_KEY: BILL_DEV_GEMINI_KEY, HELPBOT_KB_URL: KB_URL, HELPBOT_ROLES: 'VIEWER,EXECUTIVE,AUDITOR,CLAIM_STAFF,ADMIN' },
  fetch: makeKbFetch(KB_URL, makeLegacyFetch({ tlmUrl: urlOf('TLM'), chartUrl: urlOf('CHART'), arUrl: urlOf('AR'), instUrl: urlOf('INST'), billUrl: urlOf('BILL'), d70Url: urlOf('D70'), kpiUrl: urlOf('KPI') })),
  ai: makeGeminiFake(),
});
const { svc } = fake;
const USERS = [['admin', 'ADMIN'], ['exec', 'EXECUTIVE'], ['audit', 'AUDITOR'], ['claim', 'CLAIM_STAFF'], ['viewer', 'VIEWER']];
for (const [username, role] of USERS) {
  ctx.createUser_(svc, { username, role, pin: '123456', displayName: username });
}

// DMIS: fake `setup` (seed FUNDS / DENY_CODES), then import the synthetic REPs as admin, newest first (out of order).
{
  const seed = JSON.parse(JSON.stringify(ctx.dmisSeedRows_()));
  fake.sheets.dmis.FUNDS.push(...seed.FUNDS);
  fake.sheets.dmis.DENY_CODES.push(...seed.DENY_CODES);
  const login = ctx.handle_({ action: 'auth.login', username: 'admin', pin: '123456' }, svc);
  let reps = 0;
  let rows = 0;
  for (const def of makeDmisReps().reverse()) {
    const out = importRep(fake, ctx, login.data.token, def, { chunkSize: 500 });
    if (out.ok) { reps += 1; rows += def.items.length; } else console.log(`DMIS seed: ${def.rep.rep_no} failed (${out.error.code})`);
  }
  console.log(`DMIS dev data: ${reps} REPs, ${rows} rows imported`);
}

// AR: as admin, save the synthetic MAPPING and migrate the synthetic legacy register through the real import actions.
{
  const token = loginAs(fake, ctx, 'ADMIN');
  const defaults = JSON.parse(JSON.stringify(ev('AR_SETTING_DEFAULTS')));
  const model = arIpdDevModel(makeArIpdDev({ today: new Date().toISOString().slice(0, 10) }));
  const mapping = parseMapping(model);
  const reg = parseRegister(model, { crRight: defaults.cr_right, prbRight: defaults.prb_right });
  const api = (action, p) => call(fake, ctx, token, action, { reg: 'IPD', ...p });
  let r = api('ar.mapping.save', { rows: mapping.rows });
  if (r.ok) r = api('ar.import.begin', { kind: 'MIGRATE', fileNames: ['dev-register.xlsx'], rowCount: reg.rows.length, meta: {} });
  const importId = r.ok && r.data.importId;
  chunkRows(reg.rows).forEach((rows, seq) => { if (r.ok) r = api('ar.import.chunk', { importId, seq, rows }); });
  if (r.ok) r = api('ar.import.preview', { importId });
  if (r.ok) r = api('ar.import.commit', { importId });
  if (r.ok) console.log(`AR dev data: ${reg.rows.filter((x) => x.kind === 'MAIN').length} cases (${r.data.cases} rows incl. CR/PRB/EXTRA splits)`);
  else console.log(`AR dev data failed (${r.error.code})`);
}

// AR OPD UC: the same through the real actions: OPD MAPPING, a MIGRATE column template, then the synthetic OPD register.
{
  const token = loginAs(fake, ctx, 'ADMIN');
  const model = arOpdDevModel(makeArOpdDev({ today: new Date().toISOString().slice(0, 10) }));
  const mapping = parseMapping(model, { rule: 'OPD' });
  const rows = model.sheets[model.sheetNames[0]].rows;
  const parsed = applyMigrateTemplate(rows, findHeaderBySpec(rows, specColumnsOf(arOpdDevSpec)), arOpdDevSpec, { crRight: AR_DEV_CR_RIGHT });
  const api = (action, p) => call(fake, ctx, token, action, { reg: 'OPD_UC', ...p });
  let r = api('ar.mapping.save', { rows: mapping.rows });
  if (r.ok) r = api('ar.templates.save', { name: 'ทะเบียนเดิม OPD UC (ทดลอง)', payer: '', spec: arOpdDevSpec });
  if (r.ok) r = api('ar.import.begin', { kind: 'MIGRATE', fileNames: ['dev-opd-register.xlsx'], rowCount: parsed.rows.length, meta: {} });
  const importId = r.ok && r.data.importId;
  chunkRows(parsed.rows).forEach((chunk, seq) => { if (r.ok) r = api('ar.import.chunk', { importId, seq, rows: chunk }); });
  if (r.ok) r = api('ar.import.preview', { importId });
  if (r.ok) r = api('ar.import.commit', { importId });
  if (r.ok) console.log(`AR OPD UC dev data: ${r.data.cases} visits`);
  else console.log(`AR OPD UC dev data failed (${r.error.code})`);
}

// AR OPD other: mark OPD UC and the four other OPD registers installed (the one-right-one-register rule only checks installed
// registers), save each one's MAPPING, then migrate OFC's synthetic register. No MIGRATE template is saved for OFC, so the
// pages offer the one borrowed from OPD UC.
{
  const token = loginAs(fake, ctx, 'ADMIN');
  const mapRows = (rights) => parseMapping({ sheetNames: ['MAPPING'], sheets: { MAPPING: { rows: arOpdDevMapping(rights), merges: [] } } }, { rule: 'OPD' }).rows;
  for (const prop of ['AR_OPD_UC_SPREADSHEET_ID', 'AR_OPD_OFC_SPREADSHEET_ID', 'AR_OPD_LGO_SPREADSHEET_ID', 'AR_OPD_SSS_SPREADSHEET_ID', 'AR_OPD_OTH_SPREADSHEET_ID']) {
    if (!fake.propsMap.get(prop)) fake.propsMap.set(prop, 'dev');
  }
  let r = { ok: true };
  for (const [reg, rights] of Object.entries(AR_OPD_OTHER_DEV_RIGHTS)) {
    if (r.ok) r = call(fake, ctx, token, 'ar.mapping.save', { reg, rows: mapRows(rights) });
  }
  const api = (action, p) => call(fake, ctx, token, action, { reg: 'OPD_OFC', ...p });
  const dev = makeArOpdDev({ today: new Date().toISOString().slice(0, 10), seed: 31, n: 150, rights: AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC, cr: false, title: 'ทะเบียนคุมลูกหนี้ผู้ป่วยนอก จ่ายตรง (ข้อมูลทดลอง)' });
  const rows = dev.registerRows;
  const parsed = applyMigrateTemplate(rows, findHeaderBySpec(rows, specColumnsOf(arOpdDevSpec)), arOpdDevSpec, { crRight: AR_DEV_CR_RIGHT });
  if (r.ok) r = api('ar.import.begin', { kind: 'MIGRATE', fileNames: ['dev-opd-ofc-register.xlsx'], rowCount: parsed.rows.length, meta: {} });
  const importId = r.ok && r.data.importId;
  chunkRows(parsed.rows).forEach((chunk, seq) => { if (r.ok) r = api('ar.import.chunk', { importId, seq, rows: chunk }); });
  if (r.ok) r = api('ar.import.preview', { importId });
  if (r.ok) r = api('ar.import.commit', { importId });
  if (r.ok) console.log(`AR OPD OFC dev data: ${r.data.cases} visits`);
  else console.log(`AR OPD OFC dev data failed (${r.error.code})`);
}

// CT Scan: mark the CT spreadsheet installed, then import synthetic CT rows through the real action (it syncs with the registers above).
{
  const token = loginAs(fake, ctx, 'ADMIN');
  if (!fake.propsMap.get('CT_SPREADSHEET_ID')) fake.propsMap.set('CT_SPREADSHEET_ID', 'dev');
  const today = new Date().toISOString().slice(0, 10);
  const ipdAns = makeArIpdDev({ today }).registerRows.slice(3).map((r) => String(r[0]).trim()).filter((k) => /^99\d+$/.test(k));
  const dev = makeCtDev({ ipdAns, today });
  const r = call(fake, ctx, token, 'ct.import.commit', { fileName: dev.fileName, sheet: 'dev', rows: dev.rows });
  if (r.ok) console.log(`CT dev data: ${dev.rows.length} rows, sync ${r.data.sync && r.data.sync.ok ? 'ok' : 'failed'}`);
  else console.log(`CT dev data failed (${r.error.code})`);
}

// PP Claim: prices (2569 seed, 2570 copied), both years' files through pp.settings.saveFiles, then one sync per year.
{
  try {
    const out = seedPpDev(fake, ctx, ppDev);
    for (const [fy, r] of Object.entries(out)) console.log(`PP dev data FY ${fy}: ${r.status}, ${r.svcRows} service rows, ${r.stmRows} statement rows`);
  } catch (e) { console.log(String(e.message || e)); }
}

function resolveStatic(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (p.includes('\0')) return null;
  if (p === '/' || p === '') p = '/index.html';
  const full = path.resolve(ROOT, '.' + p.replace(/\\/g, '/'));
  const rel = path.relative(ROOT, full);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return full;
}

class TooLarge extends Error {}

// Rejects with TooLarge without destroying the socket, so the 413 can still be written.
function readBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > MAX_BODY) { reject(new TooLarge()); return; }
    const chunks = [];
    let size = 0;
    let over = false;
    req.on('data', (c) => {
      if (over) return;
      size += c.length;
      if (size > MAX_BODY) { over = true; chunks.length = 0; reject(new TooLarge()); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const send = (status, type, body, extra = {}) => {
    // no-store: the browser must never mix a cached stylesheet or module with freshly edited files.
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
    res.end(body);
    console.log(`${req.method} ${req.url.split('?')[0]} ${status}`);
  };
  try {
    if (req.method === 'POST' && req.url.split('?')[0] === '/hub') {
      let text;
      try { text = await readBody(req); } catch (e) {
        if (!(e instanceof TooLarge)) return send(400, 'text/plain; charset=utf-8', 'bad request');
        req.resume(); // drain the rest of the upload; the socket closes after the response
        return send(413, 'text/plain; charset=utf-8', 'too large', { Connection: 'close' });
      }
      let body = null;
      try { body = JSON.parse(text); } catch { body = null; }
      const out = JSON.stringify(ctx.handle_(body, svc));
      return send(200, 'application/json; charset=utf-8', out);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain; charset=utf-8', 'method not allowed');
    const file = resolveStatic(req.url);
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, 'text/plain; charset=utf-8', 'not found');
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    return send(200, type, fs.readFileSync(file));
  } catch {
    return send(500, 'text/plain; charset=utf-8', 'internal error');
  }
});

server.listen(PORT, HOST, () => console.log(`IRC dev hub: http://${HOST}:${PORT}/`));
