import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../../web/js/api.js';
import { loadBorrowed, adoptName, adoptTemplate, adoptFresh, borrowLabel, TEMPLATE_NAME_TAKEN } from '../../web/js/ar/borrow.js';

const mk = () => {
  const calls = [];
  const api = async (a, p) => { calls.push([a, p]); if (p.reg === 'OPD_LGO') throw new Error('x'); return { templates: [{ name: 'T-' + p.reg, payer: '', spec: { type: 'SETUP', reg: p.reg } }] }; };
  return { calls, api };
};

test('loadBorrowed asks every other OPD register, skips failures, tags the source', async () => {
  const { calls, api } = mk();
  const out = await loadBorrowed(api, 'OPD_OFC');
  assert.deepEqual(calls.map((c) => c[1].reg), ['OPD_UC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
  assert.ok(calls.every((c) => c[0] === 'ar.templates.list'));
  assert.deepEqual(out.map((t) => t.from), ['OPD_UC', 'OPD_SSS', 'OPD_OTH']);
});

test('loadBorrowed asks every other register before any answer comes back', async () => {
  const calls = [];
  const releases = [];
  const api = (a, p) => new Promise((res) => { calls.push(p.reg); releases.push(() => res({ templates: [] })); });
  const pending = loadBorrowed(api, 'OPD_OFC');
  assert.equal(calls.length, 4, 'all four asked in the same turn, with no answer yet');
  releases.forEach((f) => f());
  assert.deepEqual(await pending, []);
});

test('loadBorrowed skips a register that fails after the others answered and keeps OPD_REGS order', async () => {
  const pending = {};
  const api = (a, p) => new Promise((res, rej) => { pending[p.reg] = { res, rej }; });
  const out = loadBorrowed(api, 'OPD_OFC');
  const one = (name) => ({ templates: [{ name, payer: '', spec: { type: 'SETUP', cols: [name] } }] });
  pending.OPD_OTH.res(one('D'));
  pending.OPD_SSS.res(one('C'));
  pending.OPD_UC.res(one('A'));
  await Promise.resolve();
  pending.OPD_LGO.rej(new Error('down'));
  assert.deepEqual((await out).map((t) => [t.name, t.from]), [['A', 'OPD_UC'], ['C', 'OPD_SSS'], ['D', 'OPD_OTH']]);
});

test('loadBorrowed offers a template copied into several registers once, from the first register in order', async () => {
  const spec = { type: 'SETUP', cols: ['a', 'b'] };
  const api = async (a, p) => ({
    templates: p.reg === 'OPD_UC' ? [{ name: 'A', payer: '', spec }]
      : p.reg === 'OPD_SSS' ? [{ name: 'B', payer: '', spec: { ...spec } }, { name: 'C', payer: '', spec: { type: 'SETUP', cols: ['z'] } }]
        : [],
  });
  const out = await loadBorrowed(api, 'OPD_OFC');
  assert.deepEqual(out.map((t) => [t.name, t.from]), [['A', 'OPD_UC'], ['C', 'OPD_SSS']]);
});

test('loadBorrowed keeps two REP templates with the same columns but different payers', async () => {
  const spec = { type: 'REP', cols: ['a'] };
  const api = async (a, p) => ({ templates: p.reg === 'OPD_UC' ? [{ name: 'A', payer: 'P1', spec }] : p.reg === 'OPD_SSS' ? [{ name: 'B', payer: 'P2', spec }] : [] });
  const out = await loadBorrowed(api, 'OPD_OFC');
  assert.deepEqual(out.map((t) => t.name), ['A', 'B']);
});

test('loadBorrowed is empty for IPD', async () => {
  const { calls, api } = mk();
  assert.deepEqual(await loadBorrowed(api, 'IPD'), []);
  assert.equal(calls.length, 0);
});

test('adoptName keeps a free name, else adds the source, else a number, within the limit', () => {
  assert.equal(adoptName('ตั้งหนี้ OPD', [], 'OPD_UC'), 'ตั้งหนี้ OPD');
  assert.equal(adoptName('ตั้งหนี้ OPD', ['ตั้งหนี้ OPD'], 'OPD_UC'), 'ตั้งหนี้ OPD (OPD UC)');
  assert.equal(adoptName('ตั้งหนี้ OPD', ['ตั้งหนี้ OPD', 'ตั้งหนี้ OPD (OPD UC)'], 'OPD_UC'), 'ตั้งหนี้ OPD (OPD UC) 2');
  const long = 'ก'.repeat(60);
  const n = adoptName(long, [long], 'OPD_UC');
  assert.ok(n.length <= 60 && n.endsWith(' (OPD UC)'));
  const n2 = adoptName(long, [long, n], 'OPD_UC');
  assert.ok(n2.length <= 60 && n2.endsWith(' (OPD UC) 2') && n2 !== n);
});

test('adoptTemplate saves a copy into this register and drops the source tag', async () => {
  const calls = [];
  const api2 = async (a, p) => { calls.push([a, p]); return {}; };
  const r = await adoptTemplate(api2, 'OPD_OFC', { name: 'A', payer: 'จ่ายตรง', spec: { type: 'REP' }, from: 'OPD_UC' }, ['A']);
  assert.deepEqual(calls, [['ar.templates.save', { reg: 'OPD_OFC', name: 'A (OPD UC)', payer: 'จ่ายตรง', spec: { type: 'REP' }, createOnly: true }]]);
  assert.equal('from' in r, false);
  assert.equal(r.name, 'A (OPD UC)');
});

test('borrowLabel names the source register', () => {
  assert.equal(borrowLabel({ name: 'A', from: 'OPD_SSS' }), 'A (จากทะเบียน OPD ประกันสังคม)');
});

test('adoptFresh reads the register list right now: a hidden own name is never overwritten', async () => {
  const calls = [];
  const api = async (a, p) => { calls.push(a); return a === 'ar.templates.list' ? { templates: [{ name: 'A', spec: {} }] } : {}; };
  const r = await adoptFresh(api, 'OPD_OFC', { name: 'A', payer: '', spec: { type: 'REP' }, from: 'OPD_UC' });
  assert.equal(r.template.name, 'A (OPD UC)');
  assert.deepEqual(calls, ['ar.templates.list', 'ar.templates.save', 'ar.templates.list']);
});

test('adoptFresh saves nothing when the register list cannot be read', async () => {
  const calls = [];
  const api = async (a) => { calls.push(a); throw new Error('down'); };
  await assert.rejects(() => adoptFresh(api, 'OPD_OFC', { name: 'A', spec: {}, from: 'OPD_UC' }));
  assert.deepEqual(calls, ['ar.templates.list']);
});

test('adoptFresh names the register when the list answer has no templates array, and saves nothing', async () => {
  const calls = [];
  const api = async (a) => { calls.push(a); return {}; };
  await assert.rejects(() => adoptFresh(api, 'OPD_OFC', { name: 'A', spec: {}, from: 'OPD_UC' }),
    { message: 'โหลดแม่แบบของทะเบียน OPD จ่ายตรง ไม่สำเร็จ' });
  assert.deepEqual(calls, ['ar.templates.list']);
});

test('adoptFresh returns the list with the copy even when the reload fails', async () => {
  let n = 0;
  const api = async (a) => { if (a === 'ar.templates.list' && n++ > 0) throw new Error('x'); return a === 'ar.templates.list' ? { templates: [] } : {}; };
  const r = await adoptFresh(api, 'OPD_OFC', { name: 'A', spec: { type: 'REP' }, from: 'OPD_UC' });
  assert.deepEqual(r.templates.map((t) => t.name), ['A']);
});

test('adoptTemplate asks for a create-only save', async () => {
  const calls = [];
  await adoptTemplate(async (a, p) => { calls.push(p); return {}; }, 'OPD_OFC', { name: 'A', spec: {}, from: 'OPD_UC' }, []);
  assert.equal(calls[0].createOnly, true);
});

const T = { name: 'A', payer: '', spec: { type: 'REP' }, from: 'OPD_UC' };

test('adoptFresh tries the next name after a CONFLICT: the name taken meanwhile is not overwritten', async () => {
  const saved = [];
  const api = async (a, p) => {
    if (a === 'ar.templates.list') return { templates: [] };
    saved.push(p.name);
    if (saved.length === 1) throw new ApiError('CONFLICT', TEMPLATE_NAME_TAKEN);
    return {};
  };
  const r = await adoptFresh(api, 'OPD_OFC', T);
  assert.deepEqual(saved, ['A', 'A (OPD UC)']);
  assert.equal(r.template.name, 'A (OPD UC)');
});

test('adoptFresh counts a conflicting name as taken even when the list never shows it', async () => {
  const saved = [];
  const api = async (a, p) => {
    if (a === 'ar.templates.list') return { templates: [] };
    saved.push(p.name);
    if (p.name === 'A') throw new ApiError('CONFLICT', TEMPLATE_NAME_TAKEN);
    return {};
  };
  const r = await adoptFresh(api, 'OPD_OFC', { ...T, from: 'OPD_UC' });
  assert.deepEqual(saved, ['A', 'A (OPD UC)']);
  assert.equal(r.template.name, 'A (OPD UC)');
});

test('adoptFresh gives up after 3 conflicts and saves nothing more', async () => {
  let saves = 0;
  const api = async (a) => {
    if (a === 'ar.templates.list') return { templates: [] };
    saves++;
    throw new ApiError('CONFLICT', TEMPLATE_NAME_TAKEN);
  };
  await assert.rejects(() => adoptFresh(api, 'OPD_OFC', T), (e) => e.code === 'CONFLICT');
  assert.equal(saves, 3);
});

test('adoptFresh throws a non-CONFLICT save error at once', async () => {
  let saves = 0;
  const api = async (a) => {
    if (a === 'ar.templates.list') return { templates: [] };
    saves++;
    throw new ApiError('INVALID_INPUT', 'ไม่ถูกต้อง');
  };
  await assert.rejects(() => adoptFresh(api, 'OPD_OFC', T), (e) => e.code === 'INVALID_INPUT');
  assert.equal(saves, 1);
});

test('adoptFresh rethrows a CONFLICT that is not the template-name one at once', async () => {
  let saves = 0;
  const busy = new ApiError('CONFLICT', 'ระบบกำลังทำงานอื่นอยู่ กรุณาลองใหม่');
  const api = async (a) => {
    if (a === 'ar.templates.list') return { templates: [] };
    saves++;
    throw busy;
  };
  await assert.rejects(() => adoptFresh(api, 'OPD_OFC', T), (e) => e === busy);
  assert.equal(saves, 1);
});

test('adoptFresh reuses an identical template already in this register and saves nothing', async () => {
  const calls = [];
  const spec = { type: 'REP', cols: ['a'] };
  const api = async (a) => { calls.push(a); return { templates: [{ name: 'เดิม', payer: '', spec: { ...spec } }] }; };
  const r = await adoptFresh(api, 'OPD_OFC', { name: 'A', payer: '', spec, from: 'OPD_UC' });
  assert.deepEqual(calls, ['ar.templates.list']);
  assert.equal(r.template.name, 'เดิม');
  assert.equal('from' in r.template, false);
  assert.deepEqual(r.template.spec, spec);
  assert.deepEqual(r.templates.map((t) => t.name), ['เดิม']);
});

test('adoptFresh reuses the identical copy another user saved meanwhile', async () => {
  const spec = { type: 'REP', cols: ['a'] };
  let saves = 0, lists = 0;
  const api = async (a) => {
    if (a === 'ar.templates.list') return { templates: lists++ === 0 ? [] : [{ name: 'A', payer: '', spec: { ...spec } }] };
    saves++;
    throw new ApiError('CONFLICT', TEMPLATE_NAME_TAKEN);
  };
  const r = await adoptFresh(api, 'OPD_OFC', { name: 'A', payer: '', spec, from: 'OPD_UC' });
  assert.equal(saves, 1);
  assert.equal(r.template.name, 'A');
});

test('adoptFresh still saves under another name when the taken name holds a different spec', async () => {
  const saved = [];
  let lists = 0;
  const api = async (a, p) => {
    if (a === 'ar.templates.list') return { templates: lists++ === 0 ? [] : [{ name: 'A', payer: '', spec: { type: 'REP', cols: ['other'] } }] };
    saved.push(p.name);
    if (p.name === 'A') throw new ApiError('CONFLICT', TEMPLATE_NAME_TAKEN);
    return {};
  };
  const r = await adoptFresh(api, 'OPD_OFC', { name: 'A', payer: '', spec: { type: 'REP', cols: ['a'] }, from: 'OPD_UC' });
  assert.deepEqual(saved, ['A', 'A (OPD UC)']);
  assert.equal(r.template.name, 'A (OPD UC)');
});
