// Pure view logic for the budget/project page (no DOM). `projects` has the shape of BudgetOut.projects,
// so the browser-only CSV preview can feed the same functions.
import { html } from '../html.js';
import { isNum } from '../fkpi/common.js';
import { fmtNum, fmtPct } from '../format.js';
import { STRAT_COLORS, ST_WAIT } from './common.js';

export const BUDGET_TABS = [{ key: 'ov', label: 'ภาพรวม' }, { key: 'projects', label: 'โครงการ' }, { key: 'monthly', label: 'รายเดือน' }];
export const BUDGET_PAGE_SIZE = 25;
const NONE = 'ไม่ระบุ';
const IN_PLAN = 'ในแผน';

export const budgetTabOf = (query) => {
  const t = query && typeof query === 'object' ? query.tab : undefined;
  return BUDGET_TABS.some((x) => x.key === t) ? t : 'ov';
};

const list = (v) => (Array.isArray(v) ? v.filter((p) => p && typeof p === 'object') : []);
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
// Sum of the numeric values; null when there is none (a missing total is never 0).
const sumOf = (vals) => {
  let s = null;
  for (const v of vals) if (isNum(v)) s = (s ?? 0) + v;
  return s === null ? null : round2(s);
};
const pctOf = (spent, budget) => (isNum(spent) && isNum(budget) && budget > 0 ? round1(spent / budget * 100) : null);
const trunc = (s, n) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n) + '…' : t; };

export const projectPct = (p) => pctOf(p.spent, p.budget);

export function budgetTotals(projects) {
  const ps = list(projects);
  const budget = sumOf(ps.map((p) => p.budget));
  const spent = sumOf(ps.map((p) => p.spent));
  return { count: ps.length, budget, spent, remaining: isNum(budget) && isNum(spent) ? round2(budget - spent) : null, pct: pctOf(spent, budget) };
}

export function budgetGroups(projects, key) {
  const map = new Map();
  const total = list(projects).length;
  for (const p of list(projects)) {
    const label = String(p[key] ?? '').trim() || NONE;
    if (!map.has(label)) map.set(label, []);
    map.get(label).push(p);
  }
  return [...map].map(([label, ps]) => {
    const budget = sumOf(ps.map((p) => p.budget));
    const spent = sumOf(ps.map((p) => p.spent));
    return { label, count: ps.length, budget, spent, pct: pctOf(spent, budget), share: total > 0 ? round1(ps.length / total * 100) : null };
  });
}

const TONES = { 'ดำเนินโครงการ': 'ok', 'เสร็จสิ้น': 'info', 'ปิดโครงการ': 'info', 'รอดำเนินการ': 'warn', 'จัดทำโครงการ': 'warn' };
export const statusTone = (status) => TONES[String(status ?? '').trim()] || 'none';

const distinct = (vals) => [...new Set(vals.map((v) => String(v ?? '').trim()).filter(Boolean))];
export const budgetFilterOptions = (projects) => ({
  statuses: distinct(list(projects).map((p) => p.status)),
  strategies: distinct(list(projects).map((p) => p.strategy)),
});

export function budgetFilter(projects, { q = '', status = '', strategy = '' } = {}) {
  const needle = String(q || '').trim().toLowerCase();
  return list(projects).filter((p) => (!needle || String(p.name || '').toLowerCase().includes(needle) || String(p.responsible || '').toLowerCase().includes(needle))
    && (!status || String(p.status ?? '').trim() === String(status).trim()) && (!strategy || String(p.strategy ?? '').trim() === String(strategy).trim()));
}

const monthOf = (p, i) => (Array.isArray(p.monthly) && isNum(p.monthly[i]) ? p.monthly[i] : null);
const monthSum = (ps, i) => sumOf(ps.map((p) => monthOf(p, i)));

export function budgetMonthSums(projects) {
  const ps = list(projects);
  const inP = ps.filter((p) => p.projectType === IN_PLAN);
  const outP = ps.filter((p) => p.projectType !== IN_PLAN);
  const idx = Array.from({ length: 12 }, (_, i) => i);
  const all = idx.map((i) => monthSum(ps, i));
  let run = null;
  const cumAll = all.map((v) => {
    if (v === null && run === null) return null;
    run = round2((run ?? 0) + (v ?? 0));
    return run;
  });
  return { inPlan: idx.map((i) => monthSum(inP, i)), outPlan: idx.map((i) => monthSum(outP, i)), all, cumAll };
}

export function budgetTimeline(projects) {
  const rows = [];
  const kept = [];
  for (const p of list(projects)) {
    const monthly = Array.from({ length: 12 }, (_, i) => monthOf(p, i));
    if (!monthly.some((v) => v !== null && v > 0)) continue;
    kept.push(p);
    rows.push({ id: p.id, name: p.name, monthly, total: sumOf(monthly) });
  }
  return { rows, totals: { monthly: Array.from({ length: 12 }, (_, i) => monthSum(kept, i)), total: sumOf(rows.map((r) => r.total)) } };
}

export function budgetChartSpecs(projects, months) {
  const ps = list(projects);
  const labels = Array.isArray(months) && months.length === 12 ? months : Array.from({ length: 12 }, (_, i) => 'เดือนที่ ' + (i + 1));
  const groups = new Map();
  for (const p of ps) {
    const label = String(p.strategy ?? '').trim() || NONE;
    if (!groups.has(label)) groups.set(label, { label, no: isNum(p.strategyNo) ? p.strategyNo : null, ps: [] });
    groups.get(label).ps.push(p);
  }
  const gs = [...groups.values()].sort((a, b) => (a.no ?? Infinity) - (b.no ?? Infinity));
  const colorOf = (g) => STRAT_COLORS[(g.no ?? 0) - 1] || ST_WAIT;
  const sums = budgetMonthSums(ps);
  const top = ps.slice().sort((a, b) => (isNum(b.budget) ? b.budget : -Infinity) - (isNum(a.budget) ? a.budget : -Infinity)).slice(0, 15);
  return {
    strat_byStrategy: { type: 'bar', title: 'งบประมาณตามยุทธศาสตร์', labels: gs.map((g) => trunc(g.label, 20)), series: [
      { label: 'งบประมาณ', data: gs.map((g) => sumOf(g.ps.map((p) => p.budget))), colors: gs.map((g) => colorOf(g) + '66') },
      { label: 'เบิกจ่าย', data: gs.map((g) => sumOf(g.ps.map((p) => p.spent))), colors: gs.map(colorOf) },
    ] },
    strat_inOut: { type: 'bar', title: 'งบเบิกจ่ายสะสมรายเดือน (ในแผน/นอกแผน)', labels, series: [
      { label: 'ในแผน', data: sums.inPlan, color: 'rgba(99,102,241,.75)' },
      { label: 'นอกแผน', data: sums.outPlan, color: 'rgba(236,72,153,.75)' },
      { label: 'สะสมรวม', data: sums.cumAll, color: '#f59e0b', line: true },
    ], options: { stacked: true } },
    strat_monthly: { type: 'bar', title: 'การเบิกจ่ายรายเดือน', labels, series: [
      { label: 'เบิกจ่ายรายเดือน', data: sums.all, color: '#6366f1' },
      { label: 'สะสม', data: sums.cumAll, color: '#f59e0b', line: true },
    ] },
    strat_perProject: { type: 'bar', title: 'การเบิกจ่ายแต่ละโครงการ (งบสูงสุด 15 โครงการ)', labels: top.map((p) => trunc(p.name, 25)), series: [
      { label: 'งบประมาณ', data: top.map((p) => (isNum(p.budget) ? p.budget : null)), color: '#3b82f6' },
      { label: 'เบิกจ่าย', data: top.map((p) => (isNum(p.spent) ? p.spent : null)), color: '#f59e0b' },
    ], options: { horizontal: true } },
  };
}

const dash = (v) => (String(v ?? '').trim() === '' ? '—' : v);

// Detail body for the modal. `months` (optional) are the 12 month labels.
export function projectDetailHtml(p, months, { namesHidden = false } = {}) {
  const pr = p && typeof p === 'object' ? p : {};
  const labels = Array.isArray(months) ? months : [];
  const monthly = Array.from({ length: 12 }, (_, i) => monthOf(pr, i));
  const total = sumOf(monthly);
  const row = (k, v) => html`<div class="fkpi-cat-row"><span class="muted">${k}</span><strong>${v}</strong></div>`;
  const hasMonths = monthly.some((v) => v !== null && v > 0);
  return html`${row('ยุทธศาสตร์', dash(pr.strategy))}${row('ผู้รับผิดชอบ', namesHidden ? '—' : dash(pr.responsible))}${row('ประเภทโครงการ', dash(pr.projectType))}${row('ประเภทแผน', dash(pr.planType))}${row('สถานะ', dash(pr.status))}
    ${row('งบที่ขออนุมัติ', fmtNum(pr.approved))}${row('งบประมาณ', fmtNum(pr.budget))}${row('เบิกจ่ายแล้ว', fmtNum(pr.spent))}${row('คงเหลือ', fmtNum(pr.remaining))}${row('อัตราเบิกจ่าย', fmtPct(projectPct(pr)))}
    ${hasMonths ? html`<div class="table-wrap"><table><thead><tr><th>เดือน</th><th class="num">จำนวนเงิน (บาท)</th><th class="num">สัดส่วน</th></tr></thead><tbody>${monthly.map((v, i) => html`<tr><td>${labels[i] ?? 'เดือนที่ ' + (i + 1)}</td><td class="num">${v > 0 ? fmtNum(v) : '—'}</td><td class="num">${v > 0 && total > 0 ? fmtPct(round1(v / total * 100)) : '—'}</td></tr>`)}
      <tr><td><strong>รวม</strong></td><td class="num"><strong>${fmtNum(total)}</strong></td><td class="num">${total > 0 ? '100.0%' : '—'}</td></tr></tbody></table></div>` : html`<p class="muted">ยังไม่มีข้อมูลการเบิกจ่ายรายเดือน</p>`}`;
}
