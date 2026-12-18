import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/exec', hostname: 'example.org' };

const M = await import('../../web/js/exec/model.js');
const P = await import('../../web/js/exec/parts.js');
const F = await import('../../web/js/fin/parts.js');

const XSS = '<img src=x onerror=alert(1)>';
const FY = 2570;

const cats = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((k, i) => ({ key: 'c' + i, label: 'หมวด ' + k, score: i, max: 2 }));
const exec = () => ({
  fy: FY,
  smt: { state: 'ok', fy: FY, totalNet: 130000000, totalAmount: 140000000, months: [{ month: 'ต.ค.69', net: 60000000 }, { month: 'พ.ย.69', net: 70000000 }], funds: [{ name: 'กองทุน ก', net: 90000000 }, { name: 'กองทุน ข', net: 40000000 }] },
  planfin: { state: 'ok', fy: FY, period: 'p', monthCount: 3, lastMonthLabel: 'ธ.ค.69', revenue: { actual: 12.5, planMonth: 12, pct: 4 }, expense: { actual: 10, planMonth: 10.5, pct: -3.53 }, netIncome: 5.8, ebitda: 7.1, niMargin: 3.4, assessment: 'ดี' },
  fin: { state: 'ok', fy: FY, period: 'p', monthCount: 3, firstMonthLabel: 'ต.ค.69', lastMonthLabel: 'ธ.ค.69', overview: { incTotal: 100, expTotal: 103.56, incPlanAccum: 98, expPlanAccum: 99, incPctYear: 26.2, expPctYear: 27.4, balTotal: -3.56, cashTotal: 40, obligation: 12 } },
  tps: { state: 'ok', fy: FY, period: 'p', quarter: 2, summary: { grade: 'C', totalScore: 9.5, totalMax: 14 }, cats },
  risk: { state: 'ok', fy: FY, period: 'p', latest: { month: 'ธ.ค.69', riskScore: 3, currentRatio: 1.6, quickRatio: 1.1, cashRatio: 0.26, nwc: 4.5, netCash: -1.2 } },
  uc: { state: 'ok', fy: FY, period: 'ไตรมาส 2', quarter: 2, own: { opdCost: 1038, opdMean: 1010, ipdCost: 10743, ipdMean: 16120 } },
  kpi: { state: 'ok', fy: FY, counts: { total: 7, pass: 3, fail: 2, wait: 1, notarget: 1 }, strategies: [1, 2, 3, 4, 5].map((no) => ({ no, total: no === 5 ? 0 : 2, pass: no === 1 ? 2 : 1 })) },
  budget: { state: 'ok', fy: FY, budget: 2000000, spent: 500000, count: 3, top: [{ name: 'โครงการทดสอบ ก', budget: 1000000, spent: 850000 }] },
});
const set = (patch) => ({ ...exec(), ...patch });

test('secOf / secNote / usableCount', () => {
  const d = exec();
  assert.equal(M.secOf(d, 'smt'), d.smt);
  assert.deepEqual(M.secOf(d, 'nope'), { state: 'nodata', fy: null });
  assert.deepEqual(M.secOf(set({ smt: { state: 'weird' } }), 'smt'), { state: 'nodata', fy: null });
  assert.equal(M.secNote({ fy: 2569 }, FY), 'ข้อมูลที่ได้เป็นของปีงบ 2569');
  assert.equal(M.secNote({ fy: null }, FY), '');
  assert.equal(M.usableCount(d, FY), 8);
  assert.equal(M.usableCount(set({ smt: { state: 'error', message: 'x' }, tps: { ...d.tps, fy: 2569 }, kpi: { state: 'nodata', fy: FY } }), FY), 5);
});

test('execTiles', () => {
  const t = M.execTiles(exec(), FY);
  assert.equal(t.length, 3);
  assert.equal(t[0].value, '130.00'); assert.equal(t[0].sub, 'ต.ค.69–พ.ย.69'); assert.equal(t[0].st, 'info'); assert.equal(t[0].icon, 'banknote');
  assert.equal(t[1].value, '3 / 7'); assert.equal(t[1].sub, 'ไม่ผ่าน 2 · รอข้อมูล 1 · ยังไม่กำหนดเป้า 1');
  assert.equal(t[2].value, '25.0%'); assert.equal(t[2].sub, 'เบิก 500,000 / 2,000,000 บาท');
  const k0 = set({ kpi: { ...exec().kpi, counts: { total: 7, pass: 3, fail: 2, wait: 2, notarget: 0 } } });
  assert.equal(M.execTiles(k0, FY)[1].sub, 'ไม่ผ่าน 2 · รอข้อมูล 2');
  const b0 = M.execTiles(set({ budget: { ...exec().budget, budget: 0 } }), FY)[2];
  assert.equal(b0.value, '—'); assert.equal(b0.sub, 'ยังไม่มีข้อมูล');
  assert.equal(M.execTiles(set({ budget: { ...exec().budget, budget: null } }), FY)[2].value, '—');
  const e = M.execTiles(set({ smt: { state: 'error', message: 'โหลดไม่สำเร็จ' } }), FY)[0];
  assert.equal(e.value, '—'); assert.equal(e.sub, 'โหลดไม่สำเร็จ'); assert.equal(e.st, 'bad');
  const nd = M.execTiles(set({ kpi: { state: 'nodata', fy: FY } }), FY)[1];
  assert.equal(nd.st, 'none'); assert.equal(nd.sub, 'ยังไม่มีข้อมูล');
  const mm = M.execTiles(set({ smt: { ...exec().smt, fy: 2569 } }), FY)[0];
  assert.ok(mm.sub.endsWith('ข้อมูลที่ได้เป็นของปีงบ 2569'));
});

test('planfinCard', () => {
  const c = M.planfinCard(exec().planfin, FY);
  assert.equal(c.key, 'planfin'); assert.equal(c.icon, 'line-chart'); assert.equal(c.sub, '3 เดือน (ถึง ธ.ค.69)');
  assert.deepEqual(c.badge, { text: 'ดี', tone: 'none' });
  assert.equal(c.rows[0].label, 'รายได้สะสม'); assert.equal(c.rows[0].value, '12.50'); assert.equal(c.rows[0].plan, 'vs แผน 12.00');
  assert.deepEqual(c.rows[0].diff, { text: '▲ +4%', tone: 'ok' });
  assert.ok(!JSON.stringify(c.rows[0]).includes('ประหยัด'));
  assert.deepEqual(c.rows[1].diff, { text: '▼ ประหยัด 3.53%', tone: 'ok' });
  const over = M.planfinCard({ ...exec().planfin, expense: { actual: 11, planMonth: 10, pct: 2 } }, FY);
  assert.deepEqual(over.rows[1].diff, { text: '▲ เกิน +2%', tone: 'bad' });
  const neg = M.planfinCard({ ...exec().planfin, revenue: { actual: 9, planMonth: 10, pct: -10 } }, FY);
  assert.deepEqual(neg.rows[0].diff, { text: '▼ -10%', tone: 'bad' });
  const nopct = M.planfinCard({ ...exec().planfin, revenue: { actual: 9, planMonth: 10, pct: null }, assessment: '' }, FY);
  assert.equal(nopct.rows[0].diff, undefined); assert.equal(nopct.badge, null);
  assert.deepEqual(c.foot[0], { label: 'กำไรสุทธิ (NI)', value: '+5.80', tone: 'ok' });
  assert.equal(c.foot[1].value, '7.10'); assert.equal(c.foot[2].value, '3.4%');
  assert.equal(M.planfinCard({ state: 'error', message: 'ล้ม' }, FY).state, 'error');
  assert.equal(M.planfinCard({ state: 'error', message: 'ล้ม' }, FY).message, 'ล้ม');
  assert.equal(M.planfinCard({ state: 'nodata', fy: 2569 }, FY).note, 'ข้อมูลที่ได้เป็นของปีงบ 2569');
});

test('financeCard', () => {
  const c = M.financeCard(exec().fin, FY);
  assert.equal(c.icon, 'wallet'); assert.equal(c.sub, '3 เดือน (ต.ค.69–ธ.ค.69)');
  assert.deepEqual(c.badge, { text: 'ขาดดุล', tone: 'bad' });
  assert.deepEqual(c.foot[0], { label: 'ดุลสะสม', value: '-3.56', tone: 'bad' });
  assert.equal(c.foot[1].label, 'เงินคงเหลือ (ธ.ค.69)'); assert.equal(c.foot[1].value, '40.00'); assert.equal(c.foot[2].value, '12.00');
  assert.deepEqual(c.rows[0].diff, { text: '26.2% ของปี', tone: 'none' });
  assert.equal(c.rows[0].plan, 'vs แผน 98.00'); assert.equal(c.rows[1].label, 'รายจ่ายรวม');
  const ok = M.financeCard({ ...exec().fin, overview: { ...exec().fin.overview, balTotal: 5.8 } }, FY);
  assert.deepEqual(ok.badge, { text: 'เกินดุล', tone: 'ok' }); assert.equal(ok.foot[0].value, '+5.80');
  const nul = M.financeCard({ ...exec().fin, overview: { ...exec().fin.overview, balTotal: null } }, FY);
  assert.equal(nul.badge, null); assert.equal(nul.foot[0].value, '—'); assert.equal(nul.foot[0].tone, 'none');
});

test('riskCard', () => {
  const c = M.riskCard(exec().risk, FY);
  assert.deepEqual(c.badge, { text: 'ระดับ 3 พอใช้', tone: 'warn' });
  assert.equal(c.sub, 'ธ.ค.69');
  assert.deepEqual(c.rows[0].diff, { text: 'ผ่านเกณฑ์', tone: 'ok' }); assert.equal(c.rows[0].plan, 'เกณฑ์ 1.5');
  assert.deepEqual(c.rows[2].diff, { text: 'ต่ำกว่าเกณฑ์', tone: 'warn' });
  assert.equal(c.rows[3].value, '4.50 ลบ.'); assert.equal(c.rows[3].diff.tone, 'ok');
  assert.deepEqual(c.foot[0], { label: 'เงินบำรุงสุทธิ', value: '-1.20 ลบ.', tone: 'bad' });
  assert.equal(c.unit, ''); assert.equal(c.rows[1].plan, 'เกณฑ์ 1.0');
  const nl = M.riskCard({ ...exec().risk, latest: null }, FY);
  assert.equal(nl.state, 'nodata'); assert.deepEqual(nl.rows, []);
});

test('ucCards', () => {
  const [opd, ipd] = M.ucCards(exec().uc, FY);
  assert.equal(opd.title, 'OPD Unit Cost'); assert.equal(ipd.title, 'IPD Unit Cost');
  assert.deepEqual(opd.badge, { text: 'เกิน Mean+1SD', tone: 'warn' });
  assert.deepEqual(ipd.badge, { text: 'ผ่านเกณฑ์', tone: 'ok' });
  assert.equal(opd.sub, 'ไตรมาส 2 · เทียบ Mean+1SD จังหวัด');
  assert.equal(opd.rows[0].value, '1,038.00'); assert.equal(opd.unit, 'บาท');
  assert.equal(opd.rows[2].value, '+28.00'); assert.equal(opd.rows[2].diff.text, '+2.8%');
  assert.equal(ipd.rows[2].value, '-5,377.00');
  const nm = M.ucCards({ ...exec().uc, own: { ...exec().uc.own, opdMean: null } }, FY)[0];
  assert.equal(nm.badge, null); assert.equal(nm.rows[2].value, '—');
  const own0 = M.ucCards({ ...exec().uc, own: null }, FY);
  assert.deepEqual(own0.map((c) => c.state), ['nodata', 'nodata']);
  assert.deepEqual(M.ucCards({ state: 'error', message: 'ล้ม' }, FY).map((c) => c.message), ['ล้ม', 'ล้ม']);
});

test('tpsCard', () => {
  const c = M.tpsCard(exec().tps, FY);
  assert.deepEqual(c.badge, { text: 'C พอใช้', tone: 'warn' });
  assert.equal(c.bars.length, 7); assert.equal(c.sub, 'ไตรมาส 2');
  assert.equal(c.rows[0].value, '9.5 / 14');
  assert.equal(c.bars[1].text, '1 / 2');
  assert.equal(M.tpsCard({ ...exec().tps, quarter: null }, FY).sub, 'p');
  assert.equal(M.tpsCard({ ...exec().tps, summary: { grade: 'B', totalScore: 1, totalMax: 2 } }, FY).badge.tone, 'none');
});

test('execChartSpecs', () => {
  const s = M.execChartSpecs(exec());
  assert.equal(s.ex_smt.type, 'bar'); assert.deepEqual(s.ex_smt.labels, ['ต.ค.69', 'พ.ย.69']); assert.deepEqual(s.ex_smt.series[0].data, [60000000, 70000000]);
  assert.equal(F.specHasData(s.ex_smt), true); assert.equal(F.specHasData(s.ex_fund), true);
  assert.deepEqual(s.ex_fund.labels, ['กองทุน ก', 'กองทุน ข']); assert.deepEqual(s.ex_fund.colors, ['#10b981', '#3b82f6']);
  const nd = M.execChartSpecs(set({ smt: { state: 'nodata', fy: FY } }));
  assert.equal(F.specHasData(nd.ex_smt), false); assert.equal(F.specHasData(nd.ex_fund), false);
  assert.equal(F.specHasData(M.execChartSpecs(set({ smt: { state: 'error', message: 'x' } })).ex_smt), false);
  const none = M.execChartSpecs(set({ smt: { ...exec().smt, months: [], funds: [] } }));
  assert.equal(F.specHasData(none.ex_smt), false); assert.equal(F.specHasData(none.ex_fund), false);
  const many = M.execChartSpecs(set({ smt: { ...exec().smt, funds: Array.from({ length: 13 }, (_, i) => ({ name: 'f' + i, net: 1 })) } }));
  assert.equal(many.ex_fund.colors[12], many.ex_fund.colors[0]); assert.equal(many.ex_fund.colors.length, 13);
});

test('strategyRows / topProjectRows', () => {
  const r = M.strategyRows(exec().kpi);
  assert.equal(r.length, 5); assert.equal(r[0].name, 'PP&P Excellence'); assert.equal(r[0].pct, 100); assert.equal(r[1].pct, 50);
  assert.equal(r[4].total, 0); assert.equal(r[4].pct, null);
  assert.deepEqual(M.strategyRows({ state: 'nodata' }), []);
  const t = M.topProjectRows(exec().budget);
  assert.equal(t[0].rank, 1); assert.equal(t[0].spentText, '850,000 บาท'); assert.equal(t[0].pctText, '85.0%'); assert.equal(t[0].color, '#10b981'); assert.equal(t[0].barPct, 85);
  const big = M.topProjectRows({ state: 'ok', top: [{ name: 'x', budget: 1000000, spent: 1250000 }, { name: 'y', budget: null, spent: 5 }, { name: 'z', budget: 100, spent: 50 }, { name: 'w', budget: 100, spent: 10 }, { name: 'v', budget: 100, spent: 0 }] });
  assert.equal(big[0].spentText, '1.25 ลบ.'); assert.equal(big[0].barPct, 100);
  assert.equal(big[1].pctText, '—'); assert.equal(big[1].barPct, 0); assert.equal(big[1].color, '#cbd5e1');
  assert.equal(big[2].color, '#6366f1'); assert.equal(big[3].color, '#f59e0b'); assert.equal(big[4].color, '#cbd5e1');
  assert.deepEqual(M.topProjectRows({ state: 'error', message: 'x' }), []);
});

test('parts escape sheet text and handle empty/error', () => {
  const d = exec();
  d.planfin.assessment = XSS; d.fin.firstMonthLabel = XSS; d.tps.cats[0].label = XSS;
  const cards = [M.planfinCard(d.planfin, FY), M.financeCard(d.fin, FY), M.tpsCard(d.tps, FY), M.riskCard(d.risk, FY), ...M.ucCards(d.uc, FY)];
  const out = cards.map((c) => P.execCardHtml(c).toString()).join('');
  assert.ok(out.includes('&lt;img')); assert.ok(!out.includes('<img'));
  const bad = { ...d.budget, top: [{ name: XSS, budget: 10, spent: 5 }] };
  const top = P.topListHtml(M.topProjectRows(bad), bad).toString();
  assert.ok(top.includes('&lt;img') && !top.includes('<img'));
  const sm = M.execChartSpecs({ smt: { state: 'ok', fy: FY, totalNet: 1, months: [{ month: XSS, net: 1 }], funds: [{ name: XSS, net: 1 }] } });
  assert.equal(sm.ex_fund.labels[0], XSS);
  const okSec = { state: 'ok', top: [] };
  assert.ok(P.topListHtml([], okSec).toString().includes('ยังไม่มีข้อมูล'));
  assert.ok(P.strategyListHtml([], { state: 'nodata' }).toString().includes('ยังไม่มีข้อมูล'));
  assert.ok(P.topListHtml([], { state: 'error', message: 'ล้ม' }).toString().includes('ล้ม'));
  const strat = P.strategyListHtml(M.strategyRows(d.kpi), d.kpi).toString();
  assert.ok(strat.includes('PP&amp;P Excellence') && strat.includes('—'));
  const tone = P.execCardHtml(M.financeCard(d.fin, FY)).toString();
  assert.ok(tone.includes('badge-error') && tone.includes('data-st="bad"') && tone.includes('badge-muted'));
  const e = P.execCardHtml(M.planfinCard({ state: 'error', message: 'ล้ม' }, FY)).toString();
  assert.ok(e.includes('ล้ม') && e.includes('data-state="error"'));
  assert.ok(P.execCardHtml(M.planfinCard({ state: 'nodata' }, FY)).toString().includes('ยังไม่มีข้อมูล'));
});

test('missing spent never prints 0', () => {
  const r = M.topProjectRows({ state: 'ok', top: [{ name: 'x', budget: 100, spent: null }] })[0];
  assert.equal(r.spentText, '—'); assert.equal(r.pctText, '—'); assert.equal(r.barPct, 0);
});

test('no leading separator or empty sub', () => {
  const t = M.execTiles(set({ smt: { ...exec().smt, fy: 2569, months: [] } }), FY)[0];
  assert.equal(t.sub, 'ข้อมูลที่ได้เป็นของปีงบ 2569');
  const u = M.ucCards({ ...exec().uc, period: '', quarter: null }, FY)[0];
  assert.equal(u.sub, 'เทียบ Mean+1SD จังหวัด');
  const h = P.execCardHtml({ ...M.tpsCard({ ...exec().tps, quarter: null, period: '' }, FY) }).toString();
  assert.ok(!h.includes('<p class="muted"></p>'));
});

test('every icon is known', async () => {
  const { hasIcon } = await import('../../web/js/icons.js');
  const d = exec();
  const items = [...M.execTiles(d, FY), M.planfinCard(d.planfin, FY), M.financeCard(d.fin, FY), M.tpsCard(d.tps, FY), M.riskCard(d.risk, FY), ...M.ucCards(d.uc, FY)];
  for (const i of items) assert.ok(hasIcon(i.icon), i.icon);
});

test('list titles are the brief titles', async () => {
  const { strategyListHtml, topListHtml } = await import('../../web/js/exec/parts.js');
  assert.ok(strategyListHtml([], { state: 'nodata' }).toString().includes('สถานะ KPI 5 ยุทธศาสตร์'));
  assert.ok(topListHtml([], { state: 'nodata' }).toString().includes('โครงการใช้งบสูงสุด (10 อันดับ)'));
});


test('ranked lists use exec-rank-row, and app.css stacks it on phones', async () => {
  const { readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const { join, dirname } = await import('node:path');
  const { strategyListHtml, topListHtml } = await import('../../web/js/exec/parts.js');
  const one = { state: 'ok', fy: FY };
  const strat = strategyListHtml([{ no: 1, name: 'ยุทธศาสตร์', pct: 50, pass: 1, total: 2, color: '#000' }], one, FY).toString();
  const top = topListHtml([{ rank: 1, name: 'โครงการ', spentText: '1', pctText: '50%', barPct: 50, color: '#000' }], one, FY).toString();
  assert.ok(strat.includes('exec-rank-row') && top.includes('exec-rank-row'));
  const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'css', 'app.css'), 'utf8');
  assert.ok(css.includes('.exec-rank-row'));
});

test('SMT charts and lists: error text, fy note, escaping', () => {
  const sp = M.execChartSpecs(exec());
  const err = P.execChartsHtml(sp, { state: 'error', message: 'ล้มเหลว <b>' }, FY).join('');
  assert.ok(err.includes('ล้มเหลว &lt;b&gt;') && !err.includes('ยังไม่มีข้อมูล') && !err.includes('<canvas'));
  const old = P.execChartsHtml(sp, { ...exec().smt, fy: FY - 1 }, FY).join('');
  assert.ok(old.includes('ข้อมูลที่ได้เป็นของปีงบ ' + (FY - 1)) && old.includes('<canvas'));
  const same = P.execChartsHtml(sp, exec().smt, FY).join('');
  assert.ok(!same.includes('ข้อมูลที่ได้เป็นของปีงบ') && same.includes('<canvas'));
  const nd = P.execChartsHtml(M.execChartSpecs(set({ smt: { state: 'nodata', fy: FY } })), { state: 'nodata', fy: FY }, FY).join('');
  assert.ok(nd.includes('ยังไม่มีข้อมูล'));
  const k = { ...exec().kpi, fy: FY - 1 }, b = { ...exec().budget, fy: FY - 1 };
  assert.ok(P.strategyListHtml(M.strategyRows(k), k, FY).toString().includes('ข้อมูลที่ได้เป็นของปีงบ ' + (FY - 1)));
  assert.ok(P.topListHtml(M.topProjectRows(b), b, FY).toString().includes('ข้อมูลที่ได้เป็นของปีงบ ' + (FY - 1)));
  assert.ok(!P.topListHtml(M.topProjectRows(exec().budget), exec().budget, FY).toString().includes('ข้อมูลที่ได้เป็นของปีงบ'));
});
