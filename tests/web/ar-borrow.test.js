import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { ApiError } from '../../web/js/api.js';
import { loadBorrowed, adoptName, adoptTemplate, adoptFresh, borrowLabel } from '../../web/js/ar/borrow.js';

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
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.length, 4);
  releases.forEach((f) => f());
  assert.deepEqual(await pending, []);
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

test('the three OPD file pages offer borrowed templates', () => {
  for (const f of ['../ar/setup-files.js', 'ar-opd-rep.js', 'ar-opd-migrate.js']) {
    const src = readFileSync(new URL(`../../web/js/views/${f}`, import.meta.url), 'utf8');
    assert.match(src, f === '../ar/setup-files.js' ? /from '\.\/borrow\.js'/ : /from '\.\.\/ar\/borrow\.js'/, f);
    for (const fn of ['loadBorrowed(', 'adoptFresh(', 'borrowLabel(']) assert.ok(src.includes(fn), `${f} ${fn}`);
  }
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
    if (saved.length === 1) throw new ApiError('CONFLICT', 'มีแล้ว');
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
    if (p.name === 'A') throw new ApiError('CONFLICT', 'มีแล้ว');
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
    throw new ApiError('CONFLICT', 'มีแล้ว');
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
