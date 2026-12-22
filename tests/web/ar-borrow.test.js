import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { loadBorrowed, adoptName, adoptTemplate, adoptFresh, borrowLabel } from '../../web/js/ar/borrow.js';

const mk = () => {
  const calls = [];
  const api = async (a, p) => { calls.push([a, p]); if (p.reg === 'OPD_LGO') throw new Error('x'); return { templates: [{ name: 'T-' + p.reg, payer: '', spec: { type: 'SETUP' } }] }; };
  return { calls, api };
};

test('loadBorrowed asks every other OPD register, skips failures, tags the source', async () => {
  const { calls, api } = mk();
  const out = await loadBorrowed(api, 'OPD_OFC');
  assert.deepEqual(calls.map((c) => c[1].reg), ['OPD_UC', 'OPD_LGO', 'OPD_SSS', 'OPD_OTH']);
  assert.ok(calls.every((c) => c[0] === 'ar.templates.list'));
  assert.deepEqual(out.map((t) => t.from), ['OPD_UC', 'OPD_SSS', 'OPD_OTH']);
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
  assert.deepEqual(calls, [['ar.templates.save', { reg: 'OPD_OFC', name: 'A (OPD UC)', payer: 'จ่ายตรง', spec: { type: 'REP' } }]]);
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
