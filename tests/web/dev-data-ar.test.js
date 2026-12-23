import { test } from 'node:test';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { loadGas } from '../helpers/gas.js';
import { makeArIpdDev, arIpdDevModel, makeArOpdDev, arOpdDevModel, arOpdDevSpec, AR_DEV_CR_RIGHT, AR_OPD_DEV_RIGHTS, AR_OPD_OTHER_DEV_RIGHTS, makeArOpdSetupDev, arOpdDevMapping } from '../../scripts/dev-data.mjs';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, call } from '../helpers/dmis.js';
import { applyMigrateTemplate, findHeaderBySpec, specColumnsOf } from '../../web/js/ar/opd-map.js';
import { foldSheetTotals } from '../../web/js/views/ar-opd-migrate.js';
import { compareTotals } from '../../web/js/views/ar-settings.js';
import { parseMapping, parseRegister } from '../../web/js/ar/migrate-parse.js';
import { toYmd } from '../../web/js/ar/util.js';

const { ev } = loadGas();
const DEF = JSON.parse(JSON.stringify(ev('AR_SETTING_DEFAULTS')));
const TODAY = '2026-12-15';
const OPTS = { crRight: DEF.cr_right, prbRight: DEF.prb_right };

const dev = makeArIpdDev({ today: TODAY });
const model = arIpdDevModel(dev);
const mapping = parseMapping(model);
const reg = parseRegister(model, OPTS);

test('model has the legacy sheet names (trailing space) and parses with the real readers', () => {
  assert.deepEqual(model.sheetNames, ['ทะเบียนคุมลูกหนี้ ', 'MAPPING']);
  assert.equal(mapping.error, undefined);
  assert.equal(reg.error, undefined);
  assert.equal(reg.renamed, 0);
});

test('12 rights in 6 groups; CR and PRB rights are the backend defaults and are mapped', () => {
  assert.equal(mapping.rows.length, 12);
  assert.equal(new Set(mapping.rows.map((r) => r.group)).size, 6);
  const names = mapping.rows.map((r) => r.right_name);
  assert.ok(names.includes(DEF.cr_right));
  assert.ok(names.includes(DEF.prb_right));
});

test('300 cases, synthetic ids only, no 13-digit number anywhere', () => {
  const mains = reg.rows.filter((r) => r.kind === 'MAIN');
  assert.equal(mains.length, 300);
  assert.equal(new Set(mains.map((r) => r.an)).size, 300);
  reg.rows.forEach((r) => {
    assert.match(r.an, /^99\d{5}$/);
    assert.ok(r.hn === '' || /^99\d{4}$/.test(r.hn), 'hn shape');
  });
  assert.ok(mains.every((r) => /^99\d{4}$/.test(r.hn)));
  assert.ok(reg.rows.filter((r) => r.kind === 'CR').every((r) => r.hn === ''));
  assert.ok(reg.rows.some((r) => r.kind === 'MAIN' && r.name.length > 0));
  assert.ok(!/\d{13}/.test(JSON.stringify(dev)));
});

test('every kind is present: MAIN, CR, PRB, EXTRA, รอ REP, REP not received, received', () => {
  const kinds = new Set(reg.rows.map((r) => r.kind));
  ['MAIN', 'CR', 'PRB', 'EXTRA'].forEach((k) => assert.ok(kinds.has(k), k));
  assert.ok(reg.rows.some((r) => r.kind === 'MAIN' && r.refs === ''), 'รอ REP');
  assert.ok(reg.rows.some((r) => r.kind === 'MAIN' && r.refs !== '' && r.receipt_no === ''), 'REP not received');
  assert.ok(reg.rows.some((r) => r.kind === 'MAIN' && r.refs !== '' && r.receipt_no !== ''), 'received');
});

test('real-data key shapes: AN  dd/mm/yyyy, AN-n, and a CR split AN  dd/mm/yyyy-n', () => {
  const keys = dev.registerRows.map((r) => String(r[0]));
  assert.ok(keys.some((k) => /^\d+\s+\d{2}\/\d{2}\/\d{4}$/.test(k)), 'CR key');
  assert.ok(keys.some((k) => /^\d+-\d+$/.test(k)), 'split key');
  assert.ok(keys.some((k) => /^\d+\s+\d{2}\/\d{2}\/\d{4}-\d+$/.test(k)), 'CR split key');
  const crSplit = dev.registerRows.find((r) => /^\d+\s+\d{2}\/\d{2}\/\d{4}-\d+$/.test(String(r[0])));
  assert.equal(crSplit[5], DEF.cr_right);
});

test('date shapes: BE serials, BE text, CE serials with a time fraction; all parse', () => {
  const cells = dev.registerRows.slice(3).map((r) => r[4]).filter((v) => v !== '' && v != null);
  assert.ok(cells.some((v) => typeof v === 'number' && v > 240000), 'BE serial');
  assert.ok(cells.some((v) => typeof v === 'string' && /^\d{2}\/\d{2}\/25\d{2}$/.test(v)), 'BE text');
  assert.ok(cells.some((v) => typeof v === 'number' && v < 100000 && !Number.isInteger(v)), 'CE serial with time');
  assert.ok(reg.rows.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.disch_date) && /^\d{4}-\d{2}-\d{2}$/.test(r.admit_date)));
});

test('discharge dates stay within 14 months before the given today, and follow it', () => {
  const lo = toYmd('15/10/2025'.replace('2025', '2568'));
  assert.ok(reg.rows.every((r) => r.disch_date >= lo && r.disch_date <= TODAY), 'range');
  const later = parseRegister(arIpdDevModel(makeArIpdDev({ today: '2027-03-10' })), OPTS);
  assert.ok(later.rows.every((r) => r.disch_date <= '2027-03-10'));
  assert.ok(Math.max(...later.rows.map((r) => Date.parse(r.disch_date))) > Date.parse('2026-12-20'));
});

test('sheet totals follow the legacy formulas: I = G + H, received = net only with a receipt', () => {
  const t = reg.sheetTotals;
  assert.equal(Object.keys(t).length, 6);
  Object.values(t).forEach((g) => {
    assert.ok(g.n > 0);
    assert.ok(Math.abs(g.net - g.received - g.outstanding) < 0.005);
    assert.ok(g.net <= g.due + 0.005);
  });
});

test('deterministic', () => {
  assert.deepEqual(makeArIpdDev({ today: TODAY }), dev);
});

// ---- OPD UC dev data ----
const opd = makeArOpdDev({ today: TODAY });
const opdModel = arOpdDevModel(opd);
const opdMapping = parseMapping(opdModel, { rule: 'OPD' });
const opdRows = opd.registerRows;
const opdHeader = findHeaderBySpec(opdRows, specColumnsOf(arOpdDevSpec));
const opdParsed = applyMigrateTemplate(opdRows, opdHeader, arOpdDevSpec, { crRight: AR_DEV_CR_RIGHT });

test('OPD dev data: deterministic per seed, a different seed differs', () => {
  assert.deepEqual(makeArOpdDev({ today: TODAY }), opd);
  assert.notDeepEqual(makeArOpdDev({ today: TODAY, seed: 22 }), opd);
});

test('OPD dev data: synthetic ids only, no 13-digit number', () => {
  assert.equal(opdMapping.error, undefined);
  assert.ok(opdMapping.rows.some((r) => r.right_name === AR_DEV_CR_RIGHT && r.group === 'CR'));
  assert.ok(opdMapping.rows.every((r) => r.right_name.startsWith('UC') || r.right_name === AR_DEV_CR_RIGHT));
  assert.ok(opdHeader >= 0);
  assert.equal(opdParsed.errors.length, 0);
  assert.ok(opdParsed.rows.length >= 400);
  opdParsed.rows.forEach((r) => {
    assert.match(r.hn, /^99\d{4}$/);
    assert.match(r.vn, /^69\d{10}$/);
  });
  assert.ok(!/\d{13}/.test(JSON.stringify(opd)));
});

test('OPD dev data: a HN twice on one day at different times, CR rows, REP above and below due, receipts, waiting REP', () => {
  const mains = opdParsed.rows.filter((r) => r.kind === 'MAIN');
  const perDay = new Map();
  mains.forEach((r) => perDay.set(`${r.hn}|${r.service_date}`, (perDay.get(`${r.hn}|${r.service_date}`) || 0) + 1));
  assert.ok([...perDay.values()].some((c) => c > 1), 'two visits one day');
  assert.equal(new Set(mains.map((r) => r.key)).size, mains.length);
  const cr = opdParsed.rows.filter((r) => r.kind === 'CR');
  assert.ok(cr.length > 0 && cr.every((r) => r.key.endsWith(':CR') && r.right_name === AR_DEV_CR_RIGHT));
  const due = (r) => r.setup_amount + r.adj_amount;
  assert.ok(mains.some((r) => r.refs && r.comp > due(r)), 'inc');
  assert.ok(mains.some((r) => r.refs && r.comp < due(r)), 'dec');
  assert.ok(mains.some((r) => r.refs === ''), 'no REP');
  assert.ok(mains.some((r) => r.receipt_no !== ''), 'receipt');
  assert.equal(opdParsed.renamed, 0);
});

test('OPD dev data: through the real MIGRATE actions the compare differs by 0.00 in every group', () => {
  const { ctx } = loadGas();
  const fake = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  const token = loginAs(fake, ctx, 'ADMIN');
  const api = (action, p) => call(fake, ctx, token, action, { reg: 'OPD_UC', ...p });
  let r = api('ar.mapping.save', { rows: opdMapping.rows });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = api('ar.import.begin', { kind: 'MIGRATE', fileNames: ['dev.xlsx'], rowCount: opdParsed.rows.length, meta: {} });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const importId = r.data.importId;
  for (let i = 0, seq = 0; i < opdParsed.rows.length; i += 500, seq++) {
    r = api('ar.import.chunk', { importId, seq, rows: opdParsed.rows.slice(i, i + 500) });
    assert.equal(r.ok, true, JSON.stringify(r.error));
  }
  const pv = api('ar.import.preview', { importId });
  assert.equal(pv.ok, true, JSON.stringify(pv.error));
  const fields = ['n', 'due', 'comp', 'net', 'received', 'outstanding'];
  // C1: the trailing 'รวม' line (no HN, a cell in the name column) is not imported but still counts on the sheet side
  // and is listed as dropped, so the page asks for the "import anyway" tick; it holds no amount
  assert.deepEqual([opdParsed.skipped, opdParsed.dropped], [1, { n: 1, setup: 0, rows: [opdRows.length] }]);
  const cmp = compareTotals(foldSheetTotals(opdParsed.sheetTotals, opdMapping.rows), pv.data.byGroup, fields);
  assert.deepEqual(cmp.map((c) => c.group).sort(), ['CR', 'UC', 'UC-ต่างด้าว', 'ยังไม่จับคู่สิทธิ']);
  const total = cmp.find((c) => c.group === 'ยังไม่จับคู่สิทธิ');
  assert.deepEqual([total.sheet, total.irc], [{ n: 1, due: 0, comp: 0, net: 0, received: 0, outstanding: 0 }, { n: 0, due: 0, comp: 0, net: 0, received: 0, outstanding: 0 }]);
  cmp.filter((c) => c !== total).forEach((c) => fields.forEach((f) => assert.equal(c.diff[f], 0, `${c.group} ${f}`)));
  assert.ok(cmp.some((c) => c.sheet.net > 0 && c.sheet.comp > 0));
  r = api('ar.import.commit', { importId });
  assert.equal(r.ok, true, JSON.stringify(r.error));
});

// ---- OPD other (OFC/LGO/SSS/OTH) dev data ----
test('OPD other dev rights: four registers, no right shared with OPD UC or another register', () => {
  assert.deepEqual(Object.keys(AR_OPD_OTHER_DEV_RIGHTS), ['OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
  Object.values(AR_OPD_OTHER_DEV_RIGHTS).forEach((l) => assert.ok(l.length >= 2 && l.length <= 3));
  const names = [...Object.values(AR_OPD_OTHER_DEV_RIGHTS).flat().map((r) => r[0]), ...opd.mapping.slice(1).map((r) => r[0])];
  assert.equal(new Set(names).size, names.length);
});

test('OPD dev data defaults are unchanged', () => {
  // pinned on the code before the rights/cr options existed (Ruling R1); re-pinned when the MAPPING account codes
  // moved from placeholders (1102.11 ...) to MOPH chart codes, with every other byte unchanged
  const d = makeArOpdDev({ today: '2026-12-15' });
  assert.equal(crypto.createHash('sha256').update(JSON.stringify(d)).digest('hex'), '11a93c0d21d9d7d39b1196d16f65965c165758b09c8d0fbb6d247d43176e35bd');
  assert.equal(d.registerRows.length, 498);
  const noCr = makeArOpdDev({ today: TODAY, rights: AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC, cr: false });
  assert.ok(!noCr.registerRows.some((r) => r[5] === AR_DEV_CR_RIGHT));
});

const ofc = makeArOpdDev({ today: TODAY, seed: 31, n: 150, rights: AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC, cr: false, title: 'ทะเบียนคุมลูกหนี้ผู้ป่วยนอก จ่ายตรง (ข้อมูลทดลอง)' });
const ofcModel = arOpdDevModel(ofc);
const ofcMapping = parseMapping(ofcModel, { rule: 'OPD' });
const ofcRows = ofc.registerRows;
const ofcHeader = findHeaderBySpec(ofcRows, specColumnsOf(arOpdDevSpec));
const ofcParsed = applyMigrateTemplate(ofcRows, ofcHeader, arOpdDevSpec, { crRight: AR_DEV_CR_RIGHT });

test('OFC dev data: synthetic ids only, no 13-digit number', () => {
  assert.equal(ofcMapping.error, undefined);
  const own = AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC.map((r) => r[0]);
  assert.deepEqual(ofcMapping.rows.map((r) => r.right_name).sort(), own.slice().sort());
  assert.ok(ofcHeader >= 0);
  assert.equal(ofcParsed.errors.length, 0);
  assert.ok(ofcParsed.rows.length >= 150);
  ofcParsed.rows.forEach((r) => {
    assert.match(r.hn, /^99\d{4}$/);
    assert.match(r.vn, /^69\d{10}$/);
    assert.notEqual(r.kind, 'CR');
  });
  assert.ok(!/\d{13}/.test(JSON.stringify(ofc)));
});

test('OFC dev data: through the real MIGRATE actions the compare differs by 0.00 in every group', () => {
  const { ctx } = loadGas();
  const fake = makeFakeSvc({ props: { PIN_PEPPER: 'pep' } });
  const token = loginAs(fake, ctx, 'ADMIN');
  const as = (reg) => (action, p) => call(fake, ctx, token, action, { reg, ...p });
  let r = as('OPD_UC')('ar.mapping.save', { rows: opdMapping.rows });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  fake.propsMap.set('AR_OPD_UC_SPREADSHEET_ID', 'u');
  fake.propsMap.set('AR_OPD_OFC_SPREADSHEET_ID', 'o');
  const api = as('OPD_OFC');
  r = api('ar.mapping.save', { rows: ofcMapping.rows });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  r = api('ar.import.begin', { kind: 'MIGRATE', fileNames: ['dev.xlsx'], rowCount: ofcParsed.rows.length, meta: {} });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const importId = r.data.importId;
  for (let i = 0, seq = 0; i < ofcParsed.rows.length; i += 500, seq++) {
    r = api('ar.import.chunk', { importId, seq, rows: ofcParsed.rows.slice(i, i + 500) });
    assert.equal(r.ok, true, JSON.stringify(r.error));
  }
  const pv = api('ar.import.preview', { importId });
  assert.equal(pv.ok, true, JSON.stringify(pv.error));
  const fields = ['n', 'due', 'comp', 'net', 'received', 'outstanding'];
  const cmp = compareTotals(foldSheetTotals(ofcParsed.sheetTotals, ofcMapping.rows), pv.data.byGroup, fields);
  const total = cmp.find((c) => c.group === 'ยังไม่จับคู่สิทธิ');
  assert.ok(total);
  cmp.filter((c) => c !== total).forEach((c) => fields.forEach((f) => assert.equal(c.diff[f], 0, `${c.group} ${f}`)));
  assert.ok(cmp.some((c) => c.sheet.net > 0 && c.sheet.comp > 0));
  r = api('ar.import.commit', { importId });
  assert.equal(r.ok, true, JSON.stringify(r.error));
});

test('makeArOpdSetupDev: synthetic rows of every OPD register, one right no register has, one visit with two rights', () => {
  const { setup, cr } = makeArOpdSetupDev();
  assert.doesNotMatch(JSON.stringify({ setup, cr }), /\d{13}/);
  const body = setup.slice(1);
  assert.ok(body.every((r) => /^99\d{4}$/.test(String(r[0]))));
  const rights = new Set(body.map((r) => r[5]));
  for (const list of Object.values(AR_OPD_OTHER_DEV_RIGHTS)) for (const [name] of list) assert.ok(rights.has(name), name);
  assert.ok(rights.has('สิทธิทดลอง ไม่มีทะเบียน'));
  const byVisit = new Map();
  for (const r of body) { const k = `${r[0]}|${r[3]}|${r[4]}`; byVisit.set(k, [...(byVisit.get(k) || []), r[5]]); }
  assert.equal([...byVisit.values()].filter((v) => new Set(v).size > 1).length, 1);
  assert.equal(cr.length - 1, 4);
});

// the OPD UC dev rights less the CR right (CR rows come in their own file)
const UC_DEV_RIGHTS = AR_OPD_DEV_RIGHTS.map((r) => r[0]).filter((name) => name !== AR_DEV_CR_RIGHT);

test('makeArOpdSetupDev: every right has two visits at least, CR rows match visits, and the file is deterministic', () => {
  const { setup, cr } = makeArOpdSetupDev();
  const body = setup.slice(1);
  const perRight = new Map();
  for (const r of body) perRight.set(r[5], new Set([...(perRight.get(r[5]) || []), `${r[0]}|${r[3]}|${r[4]}`]));
  const all = [...UC_DEV_RIGHTS, ...Object.values(AR_OPD_OTHER_DEV_RIGHTS).flatMap((l) => l.map((x) => x[0]))];
  for (const name of all) assert.ok((perRight.get(name)?.size || 0) >= 2, name);
  const rightOf = new Map();
  for (const r of body) rightOf.set(`${r[0]}|${r[3]}|${r[4]}`, [...(rightOf.get(`${r[0]}|${r[3]}|${r[4]}`) || []), r[5]]);
  const direct = AR_OPD_OTHER_DEV_RIGHTS.OPD_OFC.map((x) => x[0]);
  const kinds = cr.slice(1).map((c) => {
    const rs = rightOf.get(`${c[0]}|${c[1]}|${c[2]}`);
    assert.ok(rs, `CR row ${c} matches a visit`);
    return rs.some((x) => UC_DEV_RIGHTS.includes(x)) ? 'uc' : rs.some((x) => direct.includes(x)) ? 'direct' : 'other';
  });
  assert.deepEqual(kinds.slice().sort(), ['direct', 'uc', 'uc', 'uc']);
  assert.deepEqual(makeArOpdSetupDev(), makeArOpdSetupDev());
  assert.notDeepEqual(makeArOpdSetupDev({ seed: 7 }), makeArOpdSetupDev({ seed: 8 }));
});

test('arOpdDevMapping gives the MAPPING header and one copied row per right, without visits', () => {
  const rights = [['สิทธิ ก', 'กลุ่ม ก', '1102050101.401', '4301020104.401'], ['สิทธิ ข', 'กลุ่ม ข', '1102050101.402', '4301020104.402']];
  const rows = arOpdDevMapping(rights);
  assert.deepEqual(rows, [['ชื่อสิทธิ HOSxP', 'ชื่อสิทธิการเงิน', 'ลูกหนี้ OPD', 'รายรับ OPD'], ...rights]);
  rows[1][0] = 'แก้แล้ว';
  assert.equal(rights[0][0], 'สิทธิ ก', 'the rows are copies');
});
