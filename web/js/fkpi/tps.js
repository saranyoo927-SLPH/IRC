// Pure logic for the TPS page. Input is the whitelisted TpsOut from erp.fkpi.
import { AMBER, SLATE, BENCH, ST_COLOR, fmtVal } from './common.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const list = (v) => (Array.isArray(v) ? v : []);
const round2 = (x) => Math.round(x * 100) / 100;

export const TPS_TABS = [
  { key: 'ov', label: 'ภาพรวม TPS' },
  { key: 'p1', label: '1.1 Planfin' },
  { key: 'p2', label: '1.2 สินทรัพย์' },
  { key: 'p3', label: '1.3 ต้นทุน/บัญชี/ผลผลิต' },
  { key: 'r1', label: '2.1 กำไร' },
  { key: 'r2', label: '2.2 สภาพคล่อง' },
];

const TAB_CATS = { p1: ['planfin'], p2: ['asset'], p3: ['cost', 'accounting', 'output'], r1: ['profit'], r2: ['liquidity'] };

export const tpsTabOf = (query) => {
  const t = query && typeof query.tab === 'string' ? query.tab : '';
  return TPS_TABS.some((x) => x.key === t) ? t : 'ov';
};

export const TPS_GRADE_ROWS = [['> 12', 'A', 'ดีมาก'], ['> 10.5 – 12', 'B', 'ดี'], ['> 9 – 10.5', 'C', 'พอใช้'], ['> 7.5 – 9', 'D', 'ต้องปรับปรุง'], ['< 7.5', 'F', 'ไม่ผ่าน']];
const GRADE_ST = { A: 'ok', B: 'info', C: 'warn', D: 'bad', F: 'bad' };

export function tpsGradeInfo(grade) {
  const row = TPS_GRADE_ROWS.find((r) => r[1] === grade);
  return row ? { grade: row[1], label: row[2], st: GRADE_ST[row[1]] } : null;
}

export function tpsIndSt(ind) {
  if (!(isNum(ind.maxScore) && ind.maxScore > 0)) return 'info';
  if (isNum(ind.score) && ind.score >= ind.maxScore) return 'ok';
  return isNum(ind.score) && ind.score > 0 ? 'warn' : 'bad';
}

const barRow = (key, label, score, max, stOf) => {
  const has = isNum(max) && max > 0;
  const pct = has && isNum(score) ? Math.round(score / max * 100) : 0;
  const st = !has ? 'none' : stOf ? stOf(pct) : pct >= 100 ? 'ok' : pct > 0 ? 'warn' : 'bad';
  return { key, label, score: isNum(score) ? score : null, max: isNum(max) ? max : null, pct, st };
};

export function tpsCatRows(t) {
  const sm = (t && t.summary) || {};
  const rows = list(t && t.cats).map((c) => barRow(c.key, c.label, c.score, c.max));
  const g = tpsGradeInfo(sm.grade);
  rows.push(barRow('total', 'รวมทั้งหมด', sm.totalScore, sm.totalMax, () => (g ? g.st : 'none')));
  if (!g) rows[rows.length - 1].st = 'none';
  return rows;
}

const inTab = (t, tab) => {
  const cats = TAB_CATS[tab] || [];
  return list(t && t.indicators).filter((i) => cats.includes(i.category));
};
const scored = (i) => isNum(i.maxScore) && i.maxScore > 0;
const valueOf = (i) => fmtVal(i.actual) + (i.unit ? ' ' + i.unit : '');

export function tpsTiles(t, tab) {
  return inTab(t, tab).map((i) => ({
    icon: 'gauge',
    st: tpsIndSt(i),
    label: i.code + ' ' + i.name,
    value: valueOf(i),
    sub: [i.criteria ? 'เกณฑ์ ' + i.criteria : '', i.result || '', scored(i) ? 'คะแนน ' + fmtVal(i.score) + '/' + fmtVal(i.maxScore) : 'ไม่คิดคะแนน'].filter(Boolean).join(' · '),
  }));
}

export function tpsAlert(t, tab) {
  const mine = inTab(t, tab).filter(scored);
  if (mine.length === 0) return null;
  const s = fmtVal(round2(mine.reduce((a, i) => a + (isNum(i.score) ? i.score : 0), 0)));
  const m = fmtVal(round2(mine.reduce((a, i) => a + i.maxScore, 0)));
  const bad = mine.find((i) => tpsIndSt(i) !== 'ok');
  if (!bad) return { tone: 'good', strong: 'ผ่านเต็ม ' + s + '/' + m + ' คะแนน', text: mine.map((i) => i.name).join(' และ ') + ' อยู่ในเกณฑ์' };
  return { tone: 'bad', strong: 'ไม่ผ่านเกณฑ์ (' + s + '/' + m + ' คะแนน)', text: bad.name + ' พบค่า ' + valueOf(bad) + ' (เกณฑ์: ' + (bad.criteria || 'เกณฑ์ที่กำหนด') + ')' };
}

export function tpsChartSpecs(t, tab) {
  if (tab === 'ov') {
    const cats = list(t && t.cats);
    return {
      tps_score: {
        type: 'bar', title: 'คะแนนได้เทียบคะแนนเต็ม', labels: cats.map((c) => c.label),
        series: [{ label: 'คะแนนได้', data: cats.map((c) => (isNum(c.score) && isNum(c.max) ? c.score : null)), color: AMBER },
          { label: 'คะแนนเต็ม', data: cats.map((c) => (isNum(c.score) && isNum(c.max) ? c.max : null)), color: SLATE }],
      },
    };
  }
  const withValue = inTab(t, tab).filter((i) => isNum(i.actual));
  const units = [...new Set(withValue.map((i) => i.unit || ''))];
  const specs = {};
  units.forEach((u, idx) => {
    const mine = withValue.filter((i) => (i.unit || '') === u);
    const series = [{ label: 'ผลการดำเนินงาน', data: mine.map((i) => i.actual), colors: mine.map((i) => ST_COLOR[tpsIndSt(i)]) }];
    const bench = mine.map((i) => (isNum(i.benchmark) ? i.benchmark : null));
    if (bench.some((b) => b !== null)) series.push({ label: 'เกณฑ์/ค่ากลาง', data: bench, color: BENCH });
    specs['tps_' + tab + '_' + idx] = {
      type: 'bar', title: 'ค่าจริงเทียบเกณฑ์' + (u ? ' (' + u + ')' : ''), labels: mine.map((i) => i.code + ' ' + i.name), series,
      options: u === '%' ? { yUnit: '%' } : {},
    };
  });
  return specs;
}
