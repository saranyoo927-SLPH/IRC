import { html } from '../html.js';
import { cachedApi } from '../data-cache.js';
import { fmtBaht, fmtNum, fmtPct, monthLabelBE } from '../format.js';
import { getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { barChart, CHART_COLORS } from '../ui/charts.js';
import { skeletonRows } from '../auth-ui.js';
import { pageHead } from '../ui/page.js';
import { fitStyle } from '../ui/fit.js';

const FUND_RE = /^(OVERVIEW|[A-Z]{2,8})$/;

// What appeals changed: ชดเชยสุทธิ − ชดเชย (= จ่ายเพิ่ม − เรียกคืน), rounded to satang; '' when nothing changed or unknown.
function appealLine(kpi) {
  if (!Number.isFinite(kpi.netPay) || !Number.isFinite(kpi.pay)) return '';
  const d = Math.round((kpi.netPay - kpi.pay) * 100) / 100;
  return d === 0 ? '' : `อุทธรณ์ ${d > 0 ? '+' : ''}${fmtBaht(d)}`;
}

// hasFyData=false: the fiscal year has no REP, so the FY money tiles show a dash; ค้างแก้ (all years) and ได้คืน stay real.
// icon/st are look only (Smart TB KPI tile): st is ok | warn | bad | info | none.
// ชดเชยสุทธิ = ชดเชย + จ่ายเพิ่ม − เรียกคืน (spec 8.5), the same figure as the Summary report's last column.
export function dashboardTiles(kpi, hasFyData = true) {
  const fy = (v) => (hasFyData ? v : '—');
  const unit = hasFyData ? '' : 'ยังไม่มีข้อมูลปีงบนี้';
  const fySt = (st) => (hasFyData ? st : 'none');
  return [
    { label: 'เรียกเก็บ', value: fy(fmtBaht(kpi.claim)), unit, icon: 'receipt', st: fySt('info') },
    { label: 'ชดเชย', value: fy(fmtBaht(kpi.pay)), unit, icon: 'banknote', st: fySt('ok') },
    { label: 'ไม่ชดเชย', value: fy(fmtBaht(kpi.deny)), unit, icon: 'x-circle', st: fySt('bad') },
    { label: '% ชดเชย', value: fy(fmtPct(kpi.pct)), unit, icon: 'percent', st: fySt('ok') },
    { label: 'ชดเชยสุทธิ', value: fy(fmtBaht(kpi.netPay)), unit: hasFyData ? appealLine(kpi) : unit, icon: 'wallet', st: fySt('ok') },
    { label: 'ค้างแก้', value: fmtBaht(kpi.openAmount), unit: `/ ${fmtNum(kpi.openCount)} รายการ`, icon: 'clock', st: kpi.openCount > 0 ? 'warn' : 'none' },
    { label: 'ได้คืน', value: fmtBaht(kpi.recovered), unit: '', icon: 'rotate-ccw', st: kpi.recovered > 0 ? 'ok' : 'none' },
  ];
}

// Same markup as the TLM KPI tile (tlmKpiTileHtml); the sub line is left out when there is nothing to say.
export function dmisKpiTileHtml(t) {
  return html`<div class="card kpi-tile" data-st="${t.st}"><span class="ico" aria-hidden="true"><i data-lucide="${t.icon}"></i></span><span class="l">${t.label}</span><strong class="v" style="${fitStyle(t.value)}">${t.value}</strong>${t.unit ? html`<small class="m muted">${t.unit}</small>` : ''}</div>`;
}

export const hasFyData = (d) => !!d.kpi && !(!d.kpi.claim && d.kpi.pct === null && (d.monthly || []).every((m) => m.pay === null && m.deny === null));

// Nothing to show at all: no REP in the year AND no open case (open cases ignore the fiscal year).
export const dashboardNoData = (d) => !d.kpi || (!hasFyData(d) && !(d.kpi.openCount > 0));

export function codeResultRows(rows) {
  return (rows || []).map((r) => ({
    code: r.code, flag: r.warn ? '⚠' : '', description: r.description || '',
    cases: fmtNum(r.cases), amount: fmtBaht(r.amount), resubmitted: fmtNum(r.resubmitted),
    paidAfter: fmtNum(r.paidAfter), successPct: fmtPct(r.successPct), warn: !!r.warn,
  }));
}

const groupTable = (title, head, rows) => html`<div class="card"><h2>${title}</h2><div class="table-wrap"><table>
  <thead><tr><th>${head}</th><th>จำนวน</th><th>เรียกเก็บ</th><th>ชดเชย</th><th>ไม่ชดเชย</th></tr></thead>
  <tbody>${rows.map((r) => html`<tr><td class="cell-wrap">${r.key}</td><td>${fmtNum(r.n)}</td><td>${fmtBaht(r.claim)}</td><td>${fmtBaht(r.pay)}</td><td>${fmtBaht(r.deny)}</td></tr>`)}</tbody></table></div></div>`;

export function bodyHtml(d) {
  const codes = codeResultRows(d.codeResults);
  return html`<div class="kpi-grid">${dashboardTiles(d.kpi, hasFyData(d)).map(dmisKpiTileHtml)}</div>
    <div class="card"><h2>รายเดือน (ชดเชย / ไม่ชดเชย)</h2>
      <div class="chart-box" id="dmis-chart-box"><canvas id="dmis-chart" role="img" aria-label="กราฟแท่งซ้อนชดเชยและไม่ชดเชยรายเดือน"></canvas></div></div>
    <div class="card"><h2>รหัสไม่ชดเชยสูงสุด</h2>${(d.topDeny || []).length === 0 ? html`<p class="muted">ยังไม่มีข้อมูล</p>` : html`<div class="table-wrap"><table>
      <thead><tr><th>รหัส</th><th>ความหมาย</th><th>การแก้ไข</th><th>จำนวน</th><th>ยอดไม่ชดเชย</th></tr></thead>
      <tbody>${d.topDeny.map((t) => html`<tr><td><a href="${'#/dmis/guide?code=' + encodeURIComponent(t.code)}">${t.code}</a></td><td class="cell-wrap">${t.description}</td>
        <td>${t.fixable ? html`<span class="badge badge-ok">แก้ได้</span>` : html`<span class="badge badge-muted">แก้ไม่ได้</span>`}</td>
        <td>${fmtNum(t.n)}</td><td>${fmtBaht(t.amount)}</td></tr>`)}</tbody></table></div>`}</div>
    ${groupTable('สิทธิการรักษา', 'สิทธิ', d.byRight || [])}
    ${groupTable('รายการ (20 อันดับ)', 'รายการ', d.byItem || [])}
    <div class="card"><h2>ผลการแก้ตามรหัส</h2>${codes.length === 0 ? html`<p class="muted">ยังไม่มีข้อมูล</p>` : html`<div class="table-wrap"><table>
      <thead><tr><th>รหัส</th><th>ความหมาย</th><th>งาน</th><th>฿</th><th>ส่งใหม่</th><th>ได้ชดเชยหลังส่งใหม่</th><th>% สำเร็จ</th></tr></thead>
      <tbody>${codes.map((r) => html`<tr><td>${r.flag ? html`<span class="badge badge-warn" title="ส่งใหม่ตั้งแต่ 5 งานแต่ไม่สำเร็จเลย">${r.flag}</span> ` : ''}${r.code}</td>
        <td class="cell-wrap">${r.description}</td><td>${r.cases}</td><td>${r.amount}</td><td>${r.resubmitted}</td><td>${r.paidAfter}</td><td>${r.successPct}</td></tr>`)}</tbody></table></div>`}</div>`;
}

let loadSeq = 0;

export async function mount(root, { params = {} } = {}) {
  const fund = params.fund;
  if (!FUND_RE.test(String(fund ?? ''))) {
    root.innerHTML = html`<div class="card"><h1>ไม่พบกองทุนนี้</h1><p><a href="#/dmis">กลับหน้ากองทุน</a></p></div>`.toString();
    return;
  }
  const fy = getFy() ?? currentFyBE();
  const seq = ++loadSeq;
  root.innerHTML = html`${pageHead({ eyebrow: fund === 'OVERVIEW' ? 'Seamless For DMIS' : fund,
    title: `แดชบอร์ด DMIS · ${fund === 'OVERVIEW' ? 'ภาพรวมทุกกองทุน' : fund} · ปีงบ ${fy}`,
    actions: html`<a class="btn" href="#/dmis">← กองทุนทั้งหมด</a>` })}
    <div id="dmis-body">${skeletonRows(6)}</div>`.toString();
  const body = root.querySelector('#dmis-body');
  try {
    const d = await cachedApi('dmis.dashboard', { fy, fund });
    if (seq !== loadSeq) return;
    if (dashboardNoData(d)) { body.innerHTML = html`<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`.toString(); return; }
    body.innerHTML = bodyHtml(d).toString();
    const chart = barChart(body.querySelector('#dmis-chart'), {
      labels: d.monthly.map((m) => monthLabelBE(m.monthKey)),
      series: [
        { label: 'ชดเชย (บาท)', data: d.monthly.map((m) => m.pay), color: CHART_COLORS[1] }, // ok = mint
        { label: 'ไม่ชดเชย (บาท)', data: d.monthly.map((m) => m.deny), color: CHART_COLORS[3] }, // bad = coral
      ],
      stacked: true,
    });
    if (!chart) body.querySelector('#dmis-chart-box').remove();
  } catch (err) {
    if (seq !== loadSeq) return;
    body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
}
