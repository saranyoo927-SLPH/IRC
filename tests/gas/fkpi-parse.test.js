import { test } from 'node:test'; import assert from 'node:assert/strict';
import { loadGas, plain } from '../helpers/gas.js';
import { tpsSource, riskSource, ucSource } from '../fixtures/fkpi.js';
const { ctx: G } = loadGas();
const tps = (src) => plain(G.tpsParse_(src));
const risk = (src) => plain(G.riskParse_(src));
const uc = (src, h = '11069', n = 'เสลภูมิ') => plain(G.ucParse_(src, h, n));

test('tpsParse_: indicators, categories and summary from the sheet', () => {
  const o = tps(tpsSource());
  assert.equal(o.state, 'ok'); assert.equal(o.fy, 2570); assert.equal(o.quarter, 1);
  assert.equal(o.period, 'Q1/2570 (ต.ค.–ธ.ค. 69)'); assert.deepEqual(o.warnings, ['ตัวอย่างคำเตือน']);
  assert.equal(o.indicators.length, 18);
  assert.deepEqual(o.indicators.map((i) => i.code), ['1.1.1', '1.1.2', '1.2.1', '1.2.2', '1.2.3', '1.2.4', '1.3.1.1', '1.3.1.2', '1.3.1.3', '1.3.2', '1.3.3.1', '1.3.3.2', '2.1.1', '2.1.2', '2.1.3', '2.2.1', '2.2.2', '2.2.3']);
  assert.deepEqual(o.indicators[0], { code: '1.1.1', name: 'มิติรายได้', unit: '%', criteria: '±5%', result: 'ผ่าน', actual: -1.5, benchmark: 5, score: 1, maxScore: 1, category: 'planfin' });
  const by = (c) => o.indicators.find((i) => i.code === c);
  assert.equal(by('1.1.2').actual, -6.25);
  assert.equal(by('1.3.1.1').actual, 1038); assert.equal(by('1.3.1.1').benchmark, 1010);
  assert.equal(by('1.3.2').benchmark, null);
  const last = o.indicators[17]; assert.equal(last.code, '2.2.3'); assert.equal(last.name, 'ทุนสำรองสุทธิ'); assert.equal(last.category, 'liquidity');
  assert.deepEqual(o.cats, [
    { key: 'planfin', label: '1.1 บริหารแผน Planfin', score: 1, max: 2 },
    { key: 'asset', label: '1.2 บริหารสินทรัพย์', score: 1.5, max: 3 },
    { key: 'cost', label: '1.3 บริหารต้นทุน/จัดการ', score: 1, max: 2 },
    { key: 'accounting', label: '1.3 บัญชี/งบทดลอง', score: 1, max: 1 },
    { key: 'output', label: '1.3 ผลผลิต', score: 2, max: 2 },
    { key: 'profit', label: '2.1 ความสามารถกำไร', score: 2, max: 3 },
    { key: 'liquidity', label: '2.2 สภาพคล่อง', score: 1, max: 2 },
  ]);
  assert.deepEqual(o.summary, { totalScore: 9.5, totalMax: 15, grade: 'C' });
});

test('tpsParse_: no defaults for a missing summary', () => {
  const s = tpsSource(); delete s.summary;
  assert.deepEqual(tps(s).summary, { totalScore: null, totalMax: null, grade: null });
  const e = tpsSource(); e.summary.grade = 'E';
  assert.equal(tps(e).summary.grade, null);
});

test('tpsParse_: nodata, error and caps', () => {
  assert.deepEqual(tps(null), { state: 'nodata', fy: null });
  assert.deepEqual(tps({ error: 'x' }), { state: 'error', message: 'อ่านชีต TPS ไม่สำเร็จ' });
  const m = tpsSource(); m.monthsFilled = 0;
  assert.deepEqual(tps(m), { state: 'nodata', fy: 2570, period: 'Q1/2570 (ต.ค.–ธ.ค. 69)', warnings: ['ตัวอย่างคำเตือน'] });
  m.monthsFilled = '0'; assert.equal(tps(m).state, 'nodata');
  for (const v of [null, '', undefined]) { const k = tpsSource(); k.monthsFilled = v; assert.equal(tps(k).state, 'ok'); }
  const h = tpsSource(); h.indicators = h.indicators.filter((i) => i && ['1.1', '1.3.1', '1.3.3'].includes(i.code));
  assert.equal(tps(h).state, 'nodata');
  const big = tpsSource(); big.indicators = Array.from({ length: 70 }, (_, i) => ({ code: `2.1.${i + 1}`, name: `n${i}`, actual: 1, score: 1, maxScore: 1 }));
  assert.equal(tps(big).indicators.length, 60);
});

test('riskParse_: filled months only, latest scored month, annual whitelist', () => {
  const o = risk(riskSource());
  assert.equal(o.state, 'ok'); assert.equal(o.monthly.length, 3);
  assert.deepEqual(o.monthly[2], { month: 'ธ.ค.69', currentRatio: 1.06, quickRatio: 0.79, cashRatio: 0.26, nwc: 7.53, niDep: 13.49, ebitda: 14.08, netCash: -62.83, riskScore: 3 });
  assert.deepEqual(o.monthly[0], { month: 'ต.ค.69', currentRatio: 1.2, quickRatio: 0.95, cashRatio: 0.46, nwc: 19.28, niDep: 22.66, ebitda: 20.92, netCash: -51.4, riskScore: 3 });
  assert.deepEqual(o.monthly[1], { month: 'พ.ย.69', currentRatio: 1.1, quickRatio: 0.85, cashRatio: 0.3, nwc: -2.5, niDep: 11.13, ebitda: 12.25, netCash: -60.1, riskScore: 4 });
  assert.equal(o.latest.month, 'ธ.ค.69');
  assert.deepEqual(o.annual.map((a) => a.year), [2568, 2569]);
  assert.deepEqual(o.annual[0], { year: 2568, currentRatio: 0.9, quickRatio: 0.6, cashRatio: 0.2, riskScore: 6 });
  const bad = riskSource(); bad.monthly[0].riskScore = 7; bad.monthly[1].riskScore = 2.5;
  const b = risk(bad); assert.equal(b.monthly[0].riskScore, null); assert.equal(b.monthly[1].riskScore, null);
});

test('riskParse_: no annual and no scored month', () => {
  const s = riskSource(); delete s.annual;
  assert.deepEqual(risk(s).annual, []);
  const n = riskSource(); n.monthly.forEach((m) => { if (m && typeof m === 'object') m.riskScore = null; });
  const o = risk(n); assert.equal(o.state, 'ok'); assert.equal(o.latest, null); assert.equal(o.monthly.length, 3);
  assert.deepEqual(risk(null), { state: 'nodata', fy: null });
  assert.deepEqual(risk({ error: 'x' }), { state: 'error', message: 'อ่านชีต Risk Score ไม่สำเร็จ' });
  const e = risk({ fy: 2570, period: 'p', monthly: [] }); assert.equal(e.state, 'nodata'); assert.equal(e.fy, 2570);
});

test('ucParse_: own row by code, blanks stay null', () => {
  const o = uc(ucSource());
  assert.equal(o.state, 'ok'); assert.equal(o.quarter, 1); assert.equal(o.hospitals.length, 4);
  assert.deepEqual(o.own, { code: '11069', name: 'รพ.เสลภูมิ', province: 'ร้อยเอ็ด', opdCost: 1038, opdMean: 1010, ipdCost: 10743, ipdMean: 16120, opdTotal: 59551810.74, opdVisits: 57366, ipdTotal: 42464368.44, adjRW: 3952.77, isOwn: true });
  assert.equal(o.hospitals.find((h) => h.code === '90002').opdCost, 1070);
  assert.equal(o.hospitals.filter((h) => h.isOwn).length, 1);
  for (const h of o.hospitals) for (const k of 'ABCDEFGHIJK') assert.ok(!(k in h));
});

test('ucParse_: name fallback, missing own row, ok false', () => {
  const s = ucSource(); s.data[0].B = ''; s.data[0].C = 'โรงพยาบาลเสลภูมิ';
  assert.equal(uc(s).own.name, 'โรงพยาบาลเสลภูมิ');
  assert.equal(uc(ucSource(), '99999', 'ไม่มี').state, 'nodata');
  assert.equal(uc(ucSource(), '99999', '').state, 'nodata');
  const f = ucSource(); f.ok = false; assert.deepEqual(uc(f), { state: 'nodata', fy: 2570, period: 'Q1/2570', warnings: [] });
  const g = ucSource(); g.data[0].G = ''; assert.equal(uc(g).own.opdMean, null);
  assert.deepEqual(uc(null), { state: 'nodata', fy: null });
  assert.deepEqual(uc({ error: 'x' }), { state: 'error', message: 'อ่านชีต Unit Cost ไม่สำเร็จ' });
});

test('tpsParse_: empty category is null, header row dropped, numeric benchmark, cap after object filter', () => {
  const s = tpsSource(); s.indicators = s.indicators.filter((i) => !(i && typeof i === 'object' && String(i.code || '').startsWith('1.3.3')));
  const o = tps(s);
  assert.deepEqual(o.cats.find((c) => c.key === 'output'), { key: 'output', label: '1.3 ผลผลิต', score: null, max: null });
  assert.deepEqual(o.cats.find((c) => c.key === 'planfin'), { key: 'planfin', label: '1.1 บริหารแผน Planfin', score: 1, max: 2 });
  const h = tpsSource(); h.indicators.find((i) => i && i.code === '1.1').maxScore = 2; h.indicators.find((i) => i && i.code === '1.1').score = 2;
  const ho = tps(h); assert.equal(ho.indicators.length, 18); assert.deepEqual(ho.cats, tps(tpsSource()).cats);
  const b = tpsSource(); Object.assign(b.indicators[1], { benchmark: 12.5, criteria: '≤ 99' });
  assert.equal(tps(b).indicators[0].benchmark, 12.5);
  const big = tpsSource(); big.indicators = [...Array(10).fill('x'), ...Array.from({ length: 60 }, (_, i) => ({ code: `2.1.${i + 1}`, actual: 1, score: 1, maxScore: 1 }))];
  assert.equal(tps(big).indicators.length, 60);
});

test('fkpiNum_: huge values are null, not Infinity', () => {
  assert.equal(G.fkpiNum_(1e308), null); assert.equal(G.fkpiNum_('9'.repeat(400)), null);
  assert.equal(G.fkpiNum_('1,234.567'), 1234.57); assert.equal(G.fkpiNum_(true), null); assert.equal(G.fkpiNum_('-'), null);
});

test('ucParse_: code match wins over name match', () => {
  assert.equal(uc(ucSource(), '11069', '').own.code, '11069');
  assert.equal(uc(ucSource(), '90002', 'เสลภูมิ').own.code, '90002');
});
