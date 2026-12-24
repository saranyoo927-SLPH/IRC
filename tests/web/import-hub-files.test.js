import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DESTINATIONS, destinationsOf, loadHubTemplates, classifyWorkbook, newFiles, priorImportText } from '../../web/js/import/hub-files.js';
import { OPD_REGS } from '../../web/js/ar/registers.js';
import { fmtDateTimeBE } from '../../web/js/format.js';

const model = (sheets) => ({ sheetNames: Object.keys(sheets), sheets: Object.fromEntries(Object.entries(sheets).map(([k, v]) => [k, { rows: v }])) });
const meta = { name: 'a.xls', size: 100, lastModified: 1 };

const HOS_HEAD = ['วันที่รับบริการ', 'เวลา', 'Visit No.', 'HN', 'ชื่อ-สกุล', 'สิทธิหลัก', 'รวมค่ารักษา', 'ชำระเงินแล้ว'];
const hosFile = (extra = []) => [[...HOS_HEAD, ...extra], ['05/11/2569', '08:30', 'V1', '990001', 'ผู้ป่วย ก', 'UCS', 100, 0], ['05/11/2569', '09:30', 'V2', '990002', 'ผู้ป่วย ข', 'OFC', 200, 0]];
const SETUP_T = { name: 'ตั้งหนี้ HOSxP', payer: '', spec: { type: 'SETUP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, right: 'สิทธิหลัก', amount: { col: 'รวมค่ารักษา' } } };
const STM_T = { name: 'STM UC OP', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่', time: 'เวลา' }, ref: { col: 'REP' }, comp: ['ยอดชดเชยทั้งสิ้น'] } };
const STM_HEAD = ['HN', 'วันที่', 'เวลา', 'REP', 'ยอดชดเชยทั้งสิ้น'];
const detail = () => [['รายงาน'], [], [], [], [], [], [], [], [], [], [], STM_HEAD, ['990001', '05/11/2569', '08:30', 'R1', 100]];
const stmModel = () => model({ รายงานสรุป: [['สรุป']], ข้อมูลปกติ: detail(), ข้อมูลอุทธรณ์: detail(), 'ผู้พิการ D1': detail() });
const empty = () => ({ setup: [], rep: Object.fromEntries(OPD_REGS.map((r) => [r, []])), failed: [] });
const tpl = (o = {}) => ({ ...empty(), ...o });

test('a HOSxP file, with or without columns past the template\'s, is a setup file of the OPD_UC template, picked by itself', () => {
  for (const extra of [[], ['x1', 'x2', 'x3']]) {
    const f = classifyWorkbook(model({ Sheet1: hosFile(extra) }), tpl({ setup: [SETUP_T] }), meta);
    assert.equal(f.options.length, 1);
    assert.equal(f.pick, 0);
    assert.equal(f.options[0].type, 'SETUP');
    assert.equal(f.options[0].reg, 'OPD_UC');
    assert.equal(f.options[0].read.rows.length, 2);
    assert.equal(f.options[0].id, 'SETUP|OPD_UC|ตั้งหนี้ HOSxP|Sheet1');
    assert.deepEqual([f.name, f.size, f.lastModified], ['a.xls', 100, 1]);
  }
});

test('an STM file is one REP option over its three detail sheets, in workbook order; the summary sheet is skipped', () => {
  const t = tpl(); t.rep.OPD_UC = [STM_T];
  const f = classifyWorkbook(stmModel(), t, meta);
  assert.equal(f.options.length, 1);
  assert.equal(f.options[0].type, 'REP');
  assert.equal(f.options[0].payer, 'UC');
  assert.equal(f.options[0].needsRef, false);
  assert.deepEqual(f.options[0].sheets.map((s) => s.sheet), ['ข้อมูลปกติ', 'ข้อมูลอุทธรณ์', 'ผู้พิการ D1']);
  assert.equal(f.options[0].sheets[0].headerRow, 11);
  assert.equal(f.options[0].sheets[0].read.rows.length, 1);
  assert.equal(f.options[0].sheets[0].read.rowNos[0], 13);
  assert.equal(f.pick, 0);
  assert.equal(f.choiceKey, '');
});

test('a sheet that fits REP templates of two registers is never picked by itself', () => {
  const t = tpl(); t.rep.OPD_UC = [STM_T]; t.rep.OPD_OFC = [STM_T];
  const f = classifyWorkbook(stmModel(), t, meta);
  assert.equal(f.pick, null);
  assert.equal(f.options.length, 2);
  assert.deepEqual(f.options.map((o) => o.reg), ['OPD_UC', 'OPD_OFC']);
  assert.notEqual(f.choiceKey, '');
  const g = classifyWorkbook(stmModel(), t, { ...meta, name: 'b.xls' });
  assert.equal(g.choiceKey, f.choiceKey);
  // another set of templates is another choice: a pick of one never spreads to the other
  const t2 = tpl(); t2.rep.OPD_UC = [STM_T]; t2.rep.OPD_LGO = [STM_T];
  const h = classifyWorkbook(stmModel(), t2, { ...meta, name: 'c.xls' });
  assert.notEqual(h.choiceKey, '');
  assert.notEqual(h.choiceKey, f.choiceKey);
});

test('a file no template fits is unknown', () => {
  const f = classifyWorkbook(model({ S: [['x', 'y'], [1, 2]] }), tpl({ setup: [SETUP_T] }), meta);
  assert.deepEqual(f.options, []);
  assert.equal(f.pick, null);
});

test('destinationsOf: SETUP and CR go to the OPD setup, REP to its register', () => {
  assert.deepEqual(destinationsOf({ type: 'CR', reg: 'OPD_UC' }).map((d) => d.id), ['ar-opd-setup']);
  assert.deepEqual(destinationsOf({ type: 'SETUP', reg: 'OPD_UC' }).map((d) => d.id), ['ar-opd-setup', 'pp-visits']);
  assert.equal(destinationsOf({ type: 'REP', reg: 'OPD_OFC' })[0].label({ type: 'REP', reg: 'OPD_OFC' }), 'REP ทะเบียน OPD จ่ายตรง');
  assert.equal(DESTINATIONS[0].label(), 'ตั้งหนี้ OPD ทุกกลุ่ม');
  assert.ok(DESTINATIONS.filter((d) => d.id.startsWith('ar-')).every((d) => d.cap === 'ar.import'));
});

test('destinationsOf: PP takes the HOSxP file and the OP UC STM only; a destination without its cap is skipped', () => {
  const ids = (o, caps) => destinationsOf(o, caps).map((d) => `${d.id}${d.skip ? ' skip' : ''}`);
  assert.deepEqual(ids({ type: 'SETUP', reg: 'OPD_UC' }, ['ar.import', 'pp.import']), ['ar-opd-setup', 'pp-visits']);
  assert.deepEqual(ids({ type: 'SETUP', reg: 'OPD_UC' }, ['ar.import']), ['ar-opd-setup', 'pp-visits skip']);
  assert.deepEqual(ids({ type: 'REP', reg: 'OPD_UC' }, ['ar.import', 'pp.import']), ['ar-opd-rep', 'pp-statement']);
  assert.deepEqual(ids({ type: 'REP', reg: 'OPD_UC' }, []), ['ar-opd-rep skip', 'pp-statement skip']);
  // another register's STM holds no PP at column AI: no PP destination at all, not even a skipped one
  for (const reg of ['OPD_OFC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']) assert.deepEqual(ids({ type: 'REP', reg }, ['ar.import', 'pp.import']), ['ar-opd-rep'], reg);
  assert.deepEqual(ids({ type: 'CR', reg: 'OPD_UC' }, ['ar.import', 'pp.import']), ['ar-opd-setup']);
  const pp = DESTINATIONS.filter((d) => d.id.startsWith('pp-'));
  assert.deepEqual(pp.map((d) => [d.id, d.cap, d.types, d.label()]), [
    ['pp-visits', 'pp.import', ['SETUP'], 'PP Claim: ทะเบียนบริการ'], ['pp-statement', 'pp.import', ['REP'], 'PP Claim: Statement']]);
});

test('a key-only setup template is offered, never picked by itself (autoCandidate)', () => {
  const keyOnly = { name: 'CR คงที่', payer: '', spec: { type: 'CR', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, amount: { fixed: 50 } } };
  const f = classifyWorkbook(model({ S: hosFile() }), tpl({ setup: [keyOnly] }), meta);
  assert.equal(f.options.length, 1);
  assert.equal(f.options[0].type, 'CR');
  assert.equal(f.options[0].read.rows.length, 2);
  assert.equal(f.pick, null);
});

test('a file that fits a setup and a REP template waits for a pick', () => {
  const rep = { name: 'REP ใน HOS', payer: 'UC', spec: { type: 'REP', key: { hn: 'HN', date: 'วันที่รับบริการ', time: 'เวลา' }, ref: { col: 'Visit No.' }, comp: ['รวมค่ารักษา'] } };
  const t = tpl({ setup: [SETUP_T] }); t.rep.OPD_UC = [rep];
  const f = classifyWorkbook(model({ S: hosFile() }), t, meta);
  assert.equal(f.options.length, 2);
  assert.equal(f.pick, null);
  assert.equal(f.choiceKey, '');
});

test('a fixed-period REP template is read now and marked needsRef', () => {
  const fixed = { ...STM_T, name: 'ราย', spec: { ...STM_T.spec, ref: { fixed: true } } };
  const t = tpl(); t.rep.OPD_UC = [fixed];
  const f = classifyWorkbook(stmModel(), t, meta);
  assert.equal(f.options[0].needsRef, true);
  assert.deepEqual(f.options[0].sheets.map((s) => s.read.errors), [[], [], []]);
  assert.equal(f.options[0].sheets[0].read.rows.length, 1);
});

test('loadHubTemplates asks every OPD register at once and lists the ones that failed', async () => {
  const asked = [];
  const api = async (op, args) => {
    asked.push([op, args.reg]);
    if (args.reg === 'OPD_LGO') throw new Error('x');
    const types = { OPD_UC: [SETUP_T, { name: 'CR', payer: '', spec: { type: 'CR' } }, STM_T] }[args.reg] || [STM_T];
    return { templates: types };
  };
  const r = await loadHubTemplates(api);
  assert.deepEqual(asked.map((a) => a[1]), OPD_REGS);
  assert.ok(asked.every((a) => a[0] === 'ar.templates.list'));
  assert.deepEqual(r.failed, ['OPD_LGO']);
  assert.deepEqual(r.setup.map((t) => t.name), ['ตั้งหนี้ HOSxP', 'CR']);
  assert.deepEqual(r.rep.OPD_UC.map((t) => t.name), ['STM UC OP']);
  assert.deepEqual(r.rep.OPD_LGO, []);
  assert.equal(r.rep.OPD_OFC.length, 1);
});

test('loadHubTemplates asks only the registers installed, in OPD_REGS order; one not installed is never asked and not failed', async () => {
  const asked = [];
  const api = async (op, args) => {
    asked.push(args.reg);
    if (args.reg === 'OPD_LGO') throw new Error('ยังไม่ได้ติดตั้งทะเบียน'); // never asked: it is not installed
    return { templates: args.reg === 'OPD_UC' ? [SETUP_T, STM_T] : [STM_T] };
  };
  const r = await loadHubTemplates(api, ['OPD_OFC', 'OPD_UC']);
  assert.deepEqual(asked, ['OPD_UC', 'OPD_OFC']);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(r.setup.map((t) => t.name), ['ตั้งหนี้ HOSxP']);
  assert.deepEqual(Object.keys(r.rep), OPD_REGS);
  assert.deepEqual(r.rep.OPD_LGO, []);
  assert.equal(r.rep.OPD_OFC.length, 1);
  // an installed register that cannot answer is failed
  asked.length = 0;
  const r2 = await loadHubTemplates(api, ['OPD_UC', 'OPD_LGO']);
  assert.deepEqual(asked, ['OPD_UC', 'OPD_LGO']);
  assert.deepEqual(r2.failed, ['OPD_LGO']);
  // none installed: nothing is asked
  asked.length = 0;
  assert.deepEqual((await loadHubTemplates(api, [])).failed, []);
  assert.deepEqual(asked, []);
});

test('a file read while some register failed to load its templates is never picked by itself', () => {
  const rep = tpl({ failed: ['OPD_OFC'] }); rep.rep.OPD_UC = [STM_T];
  const f = classifyWorkbook(stmModel(), rep, meta);
  assert.equal(f.options.length, 1);
  assert.equal(f.pick, null, 'OPD_OFC might hold a template that fits it too');
  const g = classifyWorkbook(model({ Sheet1: hosFile() }), tpl({ setup: [SETUP_T], failed: ['OPD_LGO'] }), meta);
  assert.equal(g.options.length, 1);
  assert.equal(g.pick, null);
  // with every register loaded, the one way to read it is picked as before
  assert.equal(classifyWorkbook(model({ Sheet1: hosFile() }), tpl({ setup: [SETUP_T] }), meta).pick, 0);
});

test('newFiles drops a file whose name and size are already listed or earlier in the same pick', () => {
  assert.deepEqual(
    newFiles([{ name: 'a.xls', size: 10 }], [{ name: 'a.xls', size: 10 }, { name: 'a.xls', size: 11 }, { name: 'b.xls', size: 1 }, { name: 'b.xls', size: 1 }]),
    { add: [{ name: 'a.xls', size: 11 }, { name: 'b.xls', size: 1 }], dup: ['a.xls', 'b.xls'] });
});

test('priorImportText warns of the newest done import of this destination only', () => {
  const at = '2026-12-01T03:00:00.000Z';
  const setupOpt = { type: 'SETUP', reg: 'OPD_UC' };
  const older = '2026-11-02T03:00:00.000Z', newer = '2026-12-05T03:00:00.000Z';
  const h = [
    { kind: 'SETUP', reg: 'OPD_UC', state: 'done', file_names: 'y.xls', started_at: older },
    { kind: 'SETUP', reg: 'OPD_OFC', state: 'done', file_names: 'x.xls, y.xls', started_at: at },
    { kind: 'SETUP', reg: 'OPD_OFC', state: 'cancelled', file_names: 'y.xls, z.xls', started_at: newer },
  ];
  // the newest done one, the cancelled one left out; spaces around the destination
  assert.equal(priorImportText(setupOpt, h, 'y.xls'), `เคยนำเข้า ตั้งหนี้ OPD แล้วเมื่อ ${fmtDateTimeBE(at)}`);
  assert.equal(priorImportText(setupOpt, h, 'z.xls'), '');
  assert.equal(priorImportText(setupOpt, h, 'q.xls'), '');
  const rep = { type: 'REP', reg: 'OPD_UC' };
  const hr = [{ kind: 'REP', reg: 'OPD_OFC', state: 'done', file_names: 'x.xls', started_at: newer }];
  assert.equal(priorImportText(rep, hr, 'x.xls'), '');
  hr.push({ kind: 'REP', reg: 'OPD_UC', state: 'done', file_names: 'x.xls', started_at: at });
  assert.equal(priorImportText(rep, hr, 'x.xls'), `เคยนำเข้า REP ทะเบียน OPD UC แล้วเมื่อ ${fmtDateTimeBE(at)}`);
});

test('priorImportText finds a file whose own name has ", " in it (the backend joins names with ", ")', () => {
  const at = '2026-12-01T03:00:00.000Z';
  const rep = { type: 'REP', reg: 'OPD_UC' };
  const h = [{ kind: 'REP', reg: 'OPD_UC', state: 'done', file_names: 'a.xls, STM ต.ค., พ.ย..xls, b.xls', started_at: at }];
  assert.equal(priorImportText(rep, h, 'STM ต.ค., พ.ย..xls'), `เคยนำเข้า REP ทะเบียน OPD UC แล้วเมื่อ ${fmtDateTimeBE(at)}`);
  assert.equal(priorImportText(rep, h, 'a.xls'), `เคยนำเข้า REP ทะเบียน OPD UC แล้วเมื่อ ${fmtDateTimeBE(at)}`);
  assert.equal(priorImportText(rep, h, 'STM ต.ค..xls'), '');
});
