// Pure model for the EXEC overview page (#/exec). Input is ExecOut from erp.exec; nothing here touches the DOM.
// Money units: SMT and project budget are baht, PlanFin / FIN / Risk are million baht (ลบ.).
import { billFyNote } from '../bill/model.js';
import { STRAT_NAMES, STRAT_COLORS } from '../strat/common.js';
import { RISK_LABELS, RISK_BENCH, riskSt } from '../fkpi/risk.js';
import { tpsGradeInfo, tpsCatRows } from '../fkpi/tps.js';
import { fmtVal, isNum } from '../fkpi/common.js';
import { fmtNum, fmtNum2 } from '../format.js';

export const EXEC_KEYS = ['smt', 'planfin', 'fin', 'tps', 'risk', 'uc', 'kpi', 'budget'];
export const EXEC_FUND_COLORS = ['#10b981', '#3b82f6', '#8b5cf6', '#f43f5e', '#f59e0b', '#06b6d4', '#f97316', '#ec4899', '#14b8a6', '#84cc16', '#ef4444', '#94a3b8'];

const STATES = ['ok', 'nodata', 'error'];
const NODATA = 'ยังไม่มีข้อมูล';
const DASH = '—';

export function secOf(d, key) {
  const s = d && typeof d === 'object' ? d[key] : null;
  return s && typeof s === 'object' && STATES.includes(s.state) ? s : { state: 'nodata', fy: null };
}

export const secNote = (sec, fy) => billFyNote(fy, sec && sec.fy);

export const usableCount = (d, fy) => EXEC_KEYS.filter((k) => {
  const s = secOf(d, k);
  return s.state === 'ok' && secNote(s, fy) === '';
}).length;

const money = (v) => (isNum(v) ? fmtNum2(v) : DASH);
const signMoney = (v) => (isNum(v) ? (v > 0 ? '+' : '') + fmtNum2(v) : DASH);
const signTone = (v) => (!isNum(v) || v === 0 ? 'none' : v > 0 ? 'ok' : 'bad');
const pctText = (v) => (isNum(v) ? String(v) : DASH);
const msgOf = (sec) => (typeof sec.message === 'string' ? sec.message : '');

// ---- tiles ----

const emptyTile = (icon, label, st, sub) => ({ icon, label, value: DASH, sub, st });

function tile(d, fy, key, icon, label, build) {
  const sec = secOf(d, key);
  if (sec.state === 'error') return emptyTile(icon, label, 'bad', msgOf(sec));
  const note = secNote(sec, fy);
  const withNote = (t) => (note ? { ...t, sub: [t.sub, note].filter(Boolean).join(' · ') } : t);
  if (sec.state === 'nodata') return withNote(emptyTile(icon, label, 'none', NODATA));
  return withNote(build(sec));
}

export function execTiles(d, fy) {
  return [
    tile(d, fy, 'smt', 'banknote', 'SMT รวมทุกกองทุน (ลบ.)', (s) => {
      const months = Array.isArray(s.months) ? s.months : [];
      const sub = months.length ? months[0].month + '–' + months[months.length - 1].month : '';
      return isNum(s.totalNet) ? { icon: 'banknote', label: 'SMT รวมทุกกองทุน (ลบ.)', value: fmtNum2(s.totalNet / 1e6), sub, st: 'info' }
        : emptyTile('banknote', 'SMT รวมทุกกองทุน (ลบ.)', 'none', NODATA);
    }),
    tile(d, fy, 'kpi', 'target', 'KPI ผ่านเกณฑ์', (s) => {
      const c = s.counts || {};
      const sub = 'ไม่ผ่าน ' + (c.fail || 0) + ' · รอข้อมูล ' + (c.wait || 0) + (c.notarget > 0 ? ' · ยังไม่กำหนดเป้า ' + c.notarget : '');
      return { icon: 'target', label: 'KPI ผ่านเกณฑ์', value: (c.pass || 0) + ' / ' + (c.total || 0), sub, st: 'info' };
    }),
    tile(d, fy, 'budget', 'percent', 'เบิกจ่ายงบประมาณ (%)', (s) => {
      if (!isNum(s.budget) || s.budget <= 0 || !isNum(s.spent)) return emptyTile('percent', 'เบิกจ่ายงบประมาณ (%)', 'none', NODATA);
      return { icon: 'percent', label: 'เบิกจ่ายงบประมาณ (%)', value: (s.spent / s.budget * 100).toFixed(1) + '%', sub: 'เบิก ' + fmtNum(s.spent) + ' / ' + fmtNum(s.budget) + ' บาท', st: 'info' };
    }),
  ];
}

// ---- cards ----

function baseCard(sec, fy, key, icon, title, unit) {
  const card = { key, icon, title, unit, sub: '', note: secNote(sec, fy), state: sec.state, badge: null, rows: [], foot: [] };
  if (sec.state === 'error') card.message = msgOf(sec);
  return card;
}

const diffOf = (text, tone) => ({ text, tone });

function card(d, fy, key, icon, title, unit, build) {
  const sec = secOf(d, key);
  const c = baseCard(sec, fy, key, icon, title, unit);
  return sec.state === 'ok' ? build(c, sec) : c;
}

const nodataCard = (c) => ({ ...c, state: 'nodata', sub: '', badge: null, rows: [], foot: [] });

export function planfinCard(sec, fy) {
  return card({ planfin: sec }, fy, 'planfin', 'line-chart', 'PlanFin', 'ลบ.', (c, s) => {
    const line = (label, v, kind) => {
      const o = (v && typeof v === 'object') ? v : {};
      const pct = o.pct;
      let diff;
      if (isNum(pct)) {
        if (kind === 'rev') diff = pct >= 0 ? diffOf('▲ +' + pct + '%', 'ok') : diffOf('▼ ' + pct + '%', 'bad');
        else diff = pct <= 0 ? diffOf('▼ ประหยัด ' + Math.abs(pct) + '%', 'ok') : diffOf('▲ เกิน +' + pct + '%', 'bad');
      }
      const row = { label, value: money(o.actual) };
      if (isNum(o.planMonth)) row.plan = 'vs แผน ' + fmtNum2(o.planMonth);
      if (diff) row.diff = diff;
      return row;
    };
    return {
      ...c,
      sub: s.monthCount + ' เดือน (ถึง ' + s.lastMonthLabel + ')',
      badge: s.assessment ? { text: s.assessment, tone: 'none' } : null,
      rows: [line('รายได้สะสม', s.revenue, 'rev'), line('ค่าใช้จ่ายสะสม', s.expense, 'exp')],
      foot: [
        { label: 'กำไรสุทธิ (NI)', value: signMoney(s.netIncome), tone: signTone(s.netIncome) },
        { label: 'EBITDA', value: money(s.ebitda), tone: 'none' },
        { label: 'NI Margin', value: isNum(s.niMargin) ? s.niMargin + '%' : DASH, tone: 'none' },
      ],
    };
  });
}

export function financeCard(sec, fy) {
  return card({ fin: sec }, fy, 'fin', 'wallet', 'แผนเงินบำรุง', 'ลบ.', (c, s) => {
    const o = s.overview || {};
    const line = (label, total, plan, pct) => {
      const row = { label, value: money(total) };
      if (isNum(plan)) row.plan = 'vs แผน ' + fmtNum2(plan);
      if (isNum(pct)) row.diff = diffOf(pct.toFixed(1) + '% ของปี', 'none');
      return row;
    };
    return {
      ...c,
      sub: s.monthCount + ' เดือน (' + s.firstMonthLabel + '–' + s.lastMonthLabel + ')',
      badge: !isNum(o.balTotal) ? null : o.balTotal >= 0 ? { text: 'เกินดุล', tone: 'ok' } : { text: 'ขาดดุล', tone: 'bad' },
      rows: [line('รายรับรวม', o.incTotal, o.incPlanAccum, o.incPctYear), line('รายจ่ายรวม', o.expTotal, o.expPlanAccum, o.expPctYear)],
      foot: [
        { label: 'ดุลสะสม', value: signMoney(o.balTotal), tone: signTone(o.balTotal) },
        { label: 'เงินคงเหลือ (' + s.lastMonthLabel + ')', value: money(o.cashTotal), tone: 'none' },
        { label: 'ภาระผูกพัน', value: money(o.obligation), tone: 'none' },
      ],
    };
  });
}

export function tpsCard(sec, fy) {
  return card({ tps: sec }, fy, 'tps', 'gauge', 'TPS', '', (c, s) => {
    const sm = s.summary || {};
    const g = tpsGradeInfo(sm.grade);
    const total = isNum(sm.totalScore) && isNum(sm.totalMax) ? fmtVal(sm.totalScore) + ' / ' + fmtVal(sm.totalMax) : '— / —';
    const bars = tpsCatRows(s).filter((r) => r.key !== 'total').map((r) => ({
      label: r.label, pct: r.pct, st: r.st, text: r.st === 'none' || !r.max ? '— / —' : fmtVal(r.score) + ' / ' + fmtVal(r.max),
    }));
    return {
      ...c,
      sub: s.quarter ? 'ไตรมาส ' + s.quarter : (s.period || ''),
      badge: g ? { text: g.grade + ' ' + g.label, tone: g.st === 'info' ? 'none' : g.st } : null,
      rows: [{ label: 'คะแนนรวม', value: total }],
      bars,
    };
  });
}

export function riskCard(sec, fy) {
  return card({ risk: sec }, fy, 'risk', 'shield-check', 'Risk Score', '', (c, s) => {
    const l = s.latest;
    if (!l || typeof l !== 'object') return nodataCard(c);
    const lvl = isNum(l.riskScore) && RISK_LABELS[l.riskScore] ? l.riskScore : null;
    const ratio = (label, k) => {
      const v = l[k];
      const row = { label, value: money(v) };
      if (isNum(v)) {
        row.plan = 'เกณฑ์ ' + Number(RISK_BENCH[k]).toFixed(1);
        row.diff = v >= RISK_BENCH[k] ? diffOf('ผ่านเกณฑ์', 'ok') : diffOf('ต่ำกว่าเกณฑ์', 'warn');
      }
      return row;
    };
    const nwc = { label: 'NWC', value: isNum(l.nwc) ? fmtNum2(l.nwc) + ' ลบ.' : DASH };
    if (isNum(l.nwc) && l.nwc !== 0) nwc.diff = l.nwc > 0 ? diffOf('เป็นบวก', 'ok') : diffOf('ติดลบ', 'bad');
    return {
      ...c,
      sub: l.month || '',
      badge: lvl ? { text: 'ระดับ ' + lvl + ' ' + RISK_LABELS[lvl], tone: riskSt(lvl) } : null,
      rows: [ratio('Current Ratio', 'currentRatio'), ratio('Quick Ratio', 'quickRatio'), ratio('Cash Ratio', 'cashRatio'), nwc],
      foot: [{ label: 'เงินบำรุงสุทธิ', value: isNum(l.netCash) ? signMoney(l.netCash) + ' ลบ.' : DASH, tone: signTone(l.netCash) }],
    };
  });
}

export function ucCards(sec, fy) {
  const s = secOf({ uc: sec }, 'uc');
  const one = (key, title, costKey, meanKey) => {
    const c = baseCard(s, fy, key, 'calculator', title, 'บาท');
    if (s.state !== 'ok') return c;
    if (!s.own || typeof s.own !== 'object') return nodataCard(c);
    const cost = s.own[costKey];
    const mean = s.own[meanKey];
    const hasMean = isNum(mean) && mean > 0;
    const hasBoth = hasMean && isNum(cost);
    const diff = hasBoth ? cost - mean : null;
    const diffRow = { label: 'ผลต่าง', value: hasBoth ? signMoney(diff) : DASH };
    if (hasBoth) diffRow.diff = diffOf((diff > 0 ? '+' : '') + (diff / mean * 100).toFixed(1) + '%', diff > 0 ? 'warn' : 'ok');
    return {
      ...c,
      sub: [s.period || (s.quarter ? 'ไตรมาส ' + s.quarter : ''), 'เทียบ Mean+1SD จังหวัด'].filter(Boolean).join(' · '),
      badge: hasBoth ? (cost <= mean ? { text: 'ผ่านเกณฑ์', tone: 'ok' } : { text: 'เกิน Mean+1SD', tone: 'warn' }) : null,
      rows: [{ label: 'Unit Cost', value: money(cost) }, { label: 'Mean+1SD จังหวัด', value: hasMean ? fmtNum2(mean) : DASH }, diffRow],
    };
  };
  return [one('ucOpd', 'OPD Unit Cost', 'opdCost', 'opdMean'), one('ucIpd', 'IPD Unit Cost', 'ipdCost', 'ipdMean')];
}

// ---- charts ----

export function execChartSpecs(d) {
  const s = secOf(d, 'smt');
  const ok = s.state === 'ok';
  const months = ok && Array.isArray(s.months) ? s.months : [];
  const funds = ok && Array.isArray(s.funds) ? s.funds : [];
  return {
    ex_smt: {
      type: 'bar', title: 'รายรับ SMT รายเดือน (เงินโอนสุทธิ)', labels: months.map((m) => m.month),
      series: [{ label: 'รายรับรวม (บาท)', data: months.map((m) => m.net) }], options: {},
    },
    ex_fund: {
      type: 'doughnut', title: 'สัดส่วนกองทุน (เงินโอน SMT)', labels: funds.map((f) => f.name), values: funds.map((f) => f.net),
      colors: funds.map((_, i) => EXEC_FUND_COLORS[i % EXEC_FUND_COLORS.length]),
    },
  };
}

// ---- lists ----

export function strategyRows(sec) {
  if (!sec || sec.state !== 'ok' || !Array.isArray(sec.strategies)) return [];
  return sec.strategies.map((s, i) => {
    const no = isNum(s.no) ? s.no : i + 1;
    const total = isNum(s.total) ? s.total : 0;
    const pass = isNum(s.pass) ? s.pass : 0;
    return { no, name: STRAT_NAMES[no - 1] || '', color: STRAT_COLORS[no - 1] || STRAT_COLORS[0], total, pass, pct: total > 0 ? Math.round(pass / total * 100) : null };
  });
}

const barColor = (pct) => (pct === null ? '#cbd5e1' : pct > 80 ? '#10b981' : pct > 40 ? '#6366f1' : pct > 0 ? '#f59e0b' : '#cbd5e1');

export function topProjectRows(sec) {
  if (!sec || sec.state !== 'ok' || !Array.isArray(sec.top)) return [];
  return sec.top.map((p, i) => {
    const hasSpent = isNum(p.spent);
    const spent = hasSpent ? p.spent : null;
    const pct = hasSpent && isNum(p.budget) && p.budget > 0 ? spent / p.budget * 100 : null;
    return {
      rank: i + 1, name: p.name,
      spentText: !hasSpent ? DASH : spent >= 1e6 ? (spent / 1e6).toFixed(2) + ' ลบ.' : fmtNum(spent) + ' บาท',
      pctText: pct === null ? DASH : pct.toFixed(1) + '%',
      barPct: pct === null ? 0 : Math.min(pct, 100),
      color: barColor(pct),
    };
  });
}
