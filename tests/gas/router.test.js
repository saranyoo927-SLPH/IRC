import { test, beforeEach } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
const { ctx: G } = loadGas();

let svc, execToken, claimToken;
beforeEach(() => {
  ({ svc } = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } }));
  G.createUser_(svc, { username: 'claim1', displayName: 'Claim One', role: 'CLAIM_STAFF', pin: '123456' });
  G.createUser_(svc, { username: 'exec1', displayName: 'Exec One', role: 'EXECUTIVE', pin: '123456' });
  claimToken = G.authLogin_({ username: 'claim1', pin: '123456' }, G.publicCtx_(), svc).token;
  execToken = G.authLogin_({ username: 'exec1', pin: '123456' }, G.publicCtx_(), svc).token;
});

test('meta.config on 2026-12-15', () => {
  const r = G.handle_({ action: 'meta.config' }, svc);
  assert.equal(r.ok, true); assert.equal(r.data.currentFy, 2570);
  assert.equal(r.data.hospital, 'รพ.เสลภูมิ'); assert.equal(r.data.today, '2026-12-15');
  assert.deepEqual(plain(r.data.fyOptions), [2570, 2569]);
  assert.deepEqual(plain(r.meta), { masked: true, cachedAt: null, unmaskUntil: null });
});
test('unknown action / bad request', () => {
  const u = G.handle_({ action: 'nope' }, svc);
  assert.equal(u.error.code, 'INVALID_INPUT'); assert.equal(u.error.message, 'ไม่รู้จักคำสั่ง'); assert.equal('meta' in u, false);
  assert.equal(G.handle_(null, svc).error.code, 'INVALID_INPUT');
  assert.equal(G.handle_({ action: 5 }, svc).error.code, 'INVALID_INPUT');
  assert.equal(G.handle_([], svc).error.code, 'INVALID_INPUT');
  assert.equal(G.handle_({ action: 'toString' }, svc).error.code, 'INVALID_INPUT');
});
test('cap enforcement through handle_', () => {
  assert.equal(G.handle_({ action: 'auth.unmask', reason: 'abc' }, svc).error.code, 'AUTH_REQUIRED');
  assert.equal(G.handle_({ action: 'auth.unmask', token: execToken, reason: 'abc' }, svc).error.code, 'FORBIDDEN');
  const ok = G.handle_({ action: 'auth.unmask', token: claimToken, reason: 'ตรวจเคลม' }, svc);
  assert.equal(ok.ok, true);
  const me = G.handle_({ action: 'auth.me', token: claimToken }, svc);
  assert.equal(me.meta.masked, false); assert.ok(me.meta.unmaskUntil);
});
test('login through handle_ strips action/token from params', () => {
  const r = G.handle_({ action: 'auth.login', username: 'claim1', pin: '123456' }, svc);
  assert.equal(r.ok, true); assert.ok(r.data.token);
});
test('unexpected error → INTERNAL without leaking message or logging it', () => {
  const calls = [];
  const orig = G.console;
  G.console = { error: (...a) => calls.push(a) };
  try {
    const cid = '1103700' + '012345'; // synthetic, built so the file holds no 13-digit run
    const table = { ...G.actionTable_(), 'test.boom': { cap: 'view.summary', fn: () => { throw new Error('นาย ก ' + cid); } } };
    const r = G.handle_({ action: 'test.boom' }, svc, table);
    assert.equal(r.error.code, 'INTERNAL'); assert.equal(r.error.message, 'เกิดข้อผิดพลาดในระบบ');
    assert.ok(!JSON.stringify(r).includes(cid));
    assert.deepEqual(plain(calls), [['INTERNAL', 'test.boom', 'Error']]);
  } finally { G.console = orig; }
});
test('api errors use apiMessage; unlisted apiCode becomes INTERNAL', () => {
  const calls = [];
  const orig = G.console; G.console = { error: (...a) => calls.push(a) };
  try {
    const table = {
      'test.a': { cap: 'view.summary', fn: () => { throw G.apiError_('CONFLICT', 'ซ้ำแล้ว'); } },
      'test.b': { cap: 'view.summary', fn: () => { const e = G.apiError_('INVALID_INPUT'); e.apiCode = 'WEIRD'; e.apiMessage = 'secret'; throw e; } },
    };
    const a = G.handle_({ action: 'test.a' }, svc, table);
    assert.deepEqual(plain(a), { ok: false, error: { code: 'CONFLICT', message: 'ซ้ำแล้ว' } });
    const b = G.handle_({ action: 'test.b' }, svc, table);
    assert.deepEqual(plain(b), { ok: false, error: { code: 'INTERNAL', message: 'เกิดข้อผิดพลาดในระบบ' } });
  } finally { G.console = orig; }
});
test('actionTable_ returns a fresh object each call', () => {
  const a = G.actionTable_(); a.x = 1;
  assert.equal(G.actionTable_().x, undefined);
  assert.deepEqual(Object.keys(plain(a)).filter((k) => k !== 'x').sort(),
    ['admin.ai.clear', 'admin.ai.get', 'admin.ai.save', 'admin.ai.test', 'admin.audit.list', 'admin.users.list', 'admin.users.resetPin', 'admin.users.save', 'ar.cases.adjust', 'ar.cases.get', 'ar.cases.list', 'ar.data', 'ar.import.begin', 'ar.import.cancel', 'ar.import.chunk',
      'ar.import.commit', 'ar.import.preview', 'ar.imports.list', 'ar.mapping.save', 'ar.mappings', 'ar.meta', 'ar.opd.data', 'ar.refs.list', 'ar.refs.receive', 'ar.refs.unreceive', 'ar.refs.void', 'ar.report', 'ar.settings.save', 'ar.templates.delete', 'ar.templates.list', 'ar.templates.save', 'audit.export',
      'auth.changePin', 'auth.login', 'auth.logout', 'auth.me', 'auth.unmask', 'bill.nhso.activate', 'bill.nhso.get', 'bill.nhso.preview', 'bill.nhso.save', 'bill.nhso.source', 'chart.overdue', 'chart.patients', 'chart.summary', 'ct.import.commit', 'ct.import.preview', 'ct.items', 'ct.settings.get', 'ct.settings.save', 'ct.summary', 'ct.sync', 'dmis.assignees', 'dmis.cases.bulkUpdate',
      'dmis.cases.history', 'dmis.cases.list', 'dmis.cases.update', 'dmis.codes', 'dmis.compare', 'dmis.dashboard',
      'dmis.deleteRep', 'dmis.funds', 'dmis.importBegin', 'dmis.importChunk',
      'dmis.importCommit', 'dmis.imports.list', 'dmis.itemNames', 'dmis.items', 'dmis.precheck', 'dmis.reps', 'dmis.search', 'dmis.settings.get', 'dmis.settings.saveCode', 'dmis.settings.saveFund', 'dmis.settings.saveHcode', 'erp.ai', 'erp.billing', 'erp.exec', 'erp.fin', 'erp.fkpi', 'help.ask', 'home.summary', 'inst.aiBatch', 'inst.aiItem', 'inst.analyzeBatch', 'inst.analyzeItems', 'inst.dashboard', 'inst.right', 'inst.search', 'inst.table', 'inst.updatePrices', 'meta.config', 'pp.counted.save', 'pp.dashboard', 'pp.import.begin', 'pp.import.cancel', 'pp.import.chunk', 'pp.import.commit', 'pp.import.preview', 'pp.imports.list', 'pp.ktbMap.save', 'pp.patterns.promote', 'pp.patterns.setActive', 'pp.prices.addOfficial', 'pp.prices.copyFrom', 'pp.prices.save', 'pp.services.get', 'pp.services.list', 'pp.settings.get', 'pp.sync.log', 'pp.sync.run', 'pp.verify.revoke', 'pp.verify.save', 'pp.work.assignees', 'pp.work.bulkUpdate', 'pp.work.get', 'pp.work.list', 'pp.work.update', 'tlm.rows', 'tlm.summary']);
});
test('Main.js doGet/doPost via fake ContentService', () => {
  const out = (x) => ({ body: x, setMimeType() { return this; } });
  G.ContentService = { createTextOutput: out, MimeType: { JSON: 'JSON' } };
  G.makeServices_ = () => svc;
  const g = JSON.parse(G.doGet().body);
  assert.deepEqual(g, { ok: true, data: { service: 'IRC Hub', version: '1.0.0' } });
  assert.equal(JSON.parse(G.doPost({ postData: { contents: '{bad' } }).body).error.code, 'INVALID_INPUT');
  assert.equal(JSON.parse(G.doPost({}).body).error.code, 'INVALID_INPUT');
  assert.equal(JSON.parse(G.doPost({ postData: { contents: '{"action":"meta.config"}' } }).body).data.currentFy, 2570);
  delete G.ContentService; delete G.makeServices_;
});
test('doPost returns INTERNAL envelope when makeServices_ throws', () => {
  const out = (x) => ({ body: x, setMimeType() { return this; } });
  G.ContentService = { createTextOutput: out, MimeType: { JSON: 'JSON' } };
  G.makeServices_ = () => { throw new Error('missing property'); };
  const errs = []; const orig = console.error; console.error = (...a) => errs.push(a);
  try {
    const r = JSON.parse(G.doPost({ postData: { contents: '{"action":"meta.config"}' } }).body);
    assert.equal(r.ok, false); assert.equal(r.error.code, 'INTERNAL');
  } finally { console.error = orig; delete G.ContentService; delete G.makeServices_; }
  assert.deepEqual(errs, [['INTERNAL', 'services', 'Error']]);
});
