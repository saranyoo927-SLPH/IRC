import { html } from '../html.js';
import { cachedApi } from '../data-cache.js';
import { fmtNum, fmtBaht, fmtPct, monthLabelBE } from '../format.js';
import { getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { barChart, CHART_COLORS } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { fitStyle } from '../ui/fit.js';

export function tlmKpiTiles(s) {
  return [
    { icon: 'check-circle', st: 'ok', label: 'อัตราชดเชยตามรายการ', value: fmtPct(s.claimCountRate), sub: `จ่ายแล้ว ${fmtNum(s.successCount)} จาก ${fmtNum(s.totalRecords)} รายการ` },
    { icon: 'banknote', st: 'ok', label: 'อัตราชดเชยตามจำนวนเงิน', value: fmtPct(s.claimAmountRate), sub: `ได้รับ ${fmtBaht(s.totalPaid)}` },
    { icon: 'clock', st: 'warn', label: 'รอรับชดเชย', value: `${fmtNum(s.pendingCount)} รายการ`, sub: 'คอลัมน์ F = #N/A' },
    { icon: 'alert-triangle', st: 'bad', label: 'มูลค่ารายการติด C', value: fmtBaht(s.errorCAmount), sub: `${fmtNum(s.errorCCount)} รายการที่ต้องแก้ไข` },
    { icon: 'percent', st: 'bad', label: 'อัตราติด C', value: fmtPct(s.errorCRate), sub: 'จำนวนรายการ F = 0 ÷ รายการทั้งหมด' },
    { icon: 'users', st: 'info', label: 'ผู้ป่วยไม่ซ้ำ', value: `${fmtNum(s.uniquePatientCount)} ราย`, sub: 'นับจาก CID / HN / ชื่อผู้ป่วย' },
    { icon: 'receipt', st: 'info', label: 'ชดเชยเฉลี่ยต่อครั้ง', value: fmtBaht(s.averagePaidPerVisit), sub: 'ยอดชดเชย ÷ จำนวนครั้งบริการ' },
    { icon: 'user', st: 'info', label: 'ชดเชยเฉลี่ยต่อผู้ป่วย', value: fmtBaht(s.averagePaidPerPatient), sub: 'ยอดชดเชย ÷ ผู้ป่วยไม่ซ้ำ' },
  ];
}

// Rows with no parseable date are left out of every FY view; say how many, in both scopes.
export function tlmUndatedNote(undatedCount) {
  const n = Number(undatedCount) || 0;
  return n > 0 ? `ไม่มีวันที่ ${fmtNum(n)} รายการ (ไม่นับในรายปีงบ)` : '';
}

export function tlmStatusBreakdown(s) {
  return [
    { label: 'ได้รับการชดเชยแล้ว', count: s.successCount, amount: s.totalPaid, tone: 'ok' },
    { label: 'รอรับชดเชย', count: s.pendingCount, amount: s.pendingAmount, tone: 'warn' },
    { label: 'ติด C ต้องแก้ไขข้อมูล', count: s.errorCCount, amount: s.errorCAmount, tone: 'error' },
  ];
}

export function tlmMonthlyRows(s) {
  return (s.monthly || []).map((m) => ({
    month: monthLabelBE(m.monthKey),
    service: fmtNum(m.serviceCount),
    patients: fmtNum(m.uniquePatientCount),
    claim: fmtBaht(m.claim),
    paid: fmtBaht(m.paid),
    rate: fmtPct(m.claimRate),
  }));
}

// pct is a 1-decimal string of totalRecords; with no records it is '0.0' (not a dash) since 0 of 0 is a real zero share.
export function tlmGroupRows(s) {
  const total = Number(s.totalRecords) || 0;
  return (s.groupCounts || []).map((g) => ({
    group: g.group,
    count: g.count,
    pct: (total > 0 ? (g.count / total) * 100 : 0).toFixed(1),
  }));
}

export function tlmKpiTileHtml(t) {
  return html`<div class="card kpi-tile" data-st="${t.st}"><span class="ico" aria-hidden="true"><i data-lucide="${t.icon}"></i></span><span class="l">${t.label}</span><strong class="v" style="${fitStyle(t.value)}">${t.value}</strong><small class="m muted">${t.sub}</small></div>`;
}

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid">${Array.from({ length: 8 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

function bodyHtml(s) {
  const monthly = tlmMonthlyRows(s);
  return html`<div class="kpi-grid">${tlmKpiTiles(s).map(tlmKpiTileHtml)}</div>
    <div class="card"><h2>สถานะการชดเชย</h2><div class="status-row">${tlmStatusBreakdown(s).map((b) =>
      html`<div class="status-item"><span class="badge badge-${b.tone}">${b.label}</span><strong>${fmtNum(b.count)} รายการ</strong><span class="muted">${fmtBaht(b.amount)}</span></div>`)}</div></div>
    <div class="card"><h2>รายเดือน</h2>
      <div class="chart-box" id="tlm-chart-box"><canvas id="tlm-chart" role="img" aria-label="กราฟแท่งขอเบิกและชดเชยรายเดือน"></canvas></div>
      <div class="table-wrap"><table><thead><tr><th>เดือน</th><th>ครั้งบริการ</th><th>ผู้ป่วยไม่ซ้ำ</th><th>ขอเบิก</th><th>ชดเชย</th><th>อัตราชดเชย</th></tr></thead>
      <tbody>${monthly.map((m) => html`<tr><td>${m.month}</td><td>${m.service}</td><td>${m.patients}</td><td>${m.claim}</td><td>${m.paid}</td><td>${m.rate}</td></tr>`)}</tbody></table></div></div>
    <div class="card"><h2>กลุ่มผู้ป่วย</h2>
      <div class="table-wrap"><table><thead><tr><th>กลุ่ม</th><th>จำนวน</th><th>สัดส่วน (%)</th></tr></thead>
      <tbody>${tlmGroupRows(s).map((g) => html`<tr><td>${g.group}</td><td>${fmtNum(g.count)}</td><td>${g.pct}</td></tr>`)}</tbody></table></div></div>`;
}

export async function mount(root, { query = {} } = {}) {
  const all = query.scope === 'all';
  const fyBE = getFy() ?? currentFyBE();
  root.innerHTML = html`${pageHead({ eyebrow: 'Seamless For DMIS', title: 'รักษาธาลัสซีเมีย', desc: 'ติดตามการเบิกและเงินชดเชยการรักษาผู้ป่วยธาลัสซีเมีย', actions: html`<div class="home-chips" role="group" aria-label="ขอบเขตข้อมูล">
        <a class="btn chip" href="#/tlm" aria-pressed="${all ? 'false' : 'true'}">ปีงบ ${fyBE}</a>
        <a class="btn chip" href="#/tlm?scope=all" aria-pressed="${all ? 'true' : 'false'}">ทุกปีงบ</a>
      </div>` })}
    <div id="tlm-body">${skeleton()}</div>`.toString();
  const body = root.querySelector('#tlm-body');
  try {
    const d = await cachedApi('tlm.summary', { fy: all ? 'all' : fyBE });
    const s = d.stats;
    const note = tlmUndatedNote(d.undatedCount);
    const noteHtml = note ? html`<p class="tlm-undated"><span class="badge badge-warn">${note}</span></p>` : '';
    if (!s || s.totalRecords === 0) {
      body.innerHTML = html`${noteHtml}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`.toString();
      return;
    }
    body.innerHTML = html`${noteHtml}${bodyHtml(s)}`.toString();
    const canvas = body.querySelector('#tlm-chart');
    const chart = barChart(canvas, {
      labels: s.monthly.map((m) => monthLabelBE(m.monthKey)),
      series: [
        { label: 'ขอเบิก (บาท)', data: s.monthly.map((m) => m.claim), color: CHART_COLORS[4] },
        { label: 'ชดเชย (บาท)', data: s.monthly.map((m) => m.paid), color: CHART_COLORS[0] },
      ],
    });
    if (!chart) body.querySelector('#tlm-chart-box').remove();
  } catch (err) {
    body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${err.message || ''}</p></div>`.toString();
  }
}
