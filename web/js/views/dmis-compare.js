import { html } from '../html.js';
import { api } from '../api.js';
import { cachedApi } from '../data-cache.js';
import { fmtBaht, fmtPct } from '../format.js';
import { getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { lineChart, CHART_COLORS } from '../ui/charts.js';
import { skeletonRows } from '../auth-ui.js';
import { pageHead } from '../ui/page.js';

// A side with pct null and no claim has no data: show a dash, never a fake 0.
const hasData = (s) => !(s.pct === null && !Number(s.claim));

export function compareRows(data) {
  return ((data && data.byFund) || []).map((f) => {
    const a = hasData(f.fy);
    const b = hasData(f.base);
    const money = (ok, v) => (ok ? fmtBaht(v) : '—');
    return {
      code: f.code, name: f.name,
      fyClaim: money(a, f.fy.claim), fyPay: money(a, f.fy.pay), fyPct: a ? fmtPct(f.fy.pct) : '—',
      baseClaim: money(b, f.base.claim), basePay: money(b, f.base.pay), basePct: b ? fmtPct(f.base.pct) : '—',
      diffPay: a && b ? fmtBaht((Number(f.fy.pay) || 0) - (Number(f.base.pay) || 0)) : '—',
    };
  });
}

let loadSeq = 0;

export async function mount(root) {
  const fy = getFy() ?? currentFyBE();
  let baseFy = fy - 1;
  root.innerHTML = html`${pageHead({ eyebrow: 'Seamless For DMIS', title: 'เปรียบเทียบปีงบ DMIS',
    actions: html`<label class="inline-field">เทียบ ปีงบ ${fy} กับ <select id="dmis-base" aria-label="ปีงบฐาน">${Array.from({ length: 6 }, (_, i) => fy - 1 - i).map((y) =>
      html`<option value="${y}" ${y === baseFy ? 'selected' : ''}>${y}</option>`)}</select></label>` })}
    <div id="dmis-body"></div>`.toString();
  const body = root.querySelector('#dmis-body');
  const sel = root.querySelector('#dmis-base');

  const load = async (call = api) => {
    const seq = ++loadSeq;
    body.innerHTML = skeletonRows(5).toString();
    try {
      const d = await call('dmis.compare', { fy, baseFy });
      if (seq !== loadSeq) return;
      const rows = compareRows(d);
      const empty = d.series.fy.every((v) => v === null) && d.series.base.every((v) => v === null);
      if (empty) { body.innerHTML = html`<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`.toString(); return; }
      body.innerHTML = html`<div class="card"><h2>ชดเชยรายเดือน</h2>
        <div class="chart-box" id="dmis-chart-box"><canvas id="dmis-chart" role="img" aria-label="กราฟเส้นเทียบเงินชดเชยรายเดือน"></canvas></div></div>
        <div class="card"><h2>แยกตามกองทุน</h2><div class="table-wrap"><table>
        <thead><tr><th>กองทุน</th><th>เรียกเก็บ ${d.fy}</th><th>ชดเชย ${d.fy}</th><th>%</th><th>เรียกเก็บ ${d.baseFy}</th><th>ชดเชย ${d.baseFy}</th><th>%</th><th>ผลต่างชดเชย</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr><td>${r.code} ${r.name}</td><td>${r.fyClaim}</td><td>${r.fyPay}</td><td>${r.fyPct}</td>
          <td>${r.baseClaim}</td><td>${r.basePay}</td><td>${r.basePct}</td><td>${r.diffPay}</td></tr>`)}</tbody></table></div></div>`.toString();
      const chart = lineChart(body.querySelector('#dmis-chart'), {
        labels: d.months,
        series: [
          { label: `ปีงบ ${d.fy}`, data: d.series.fy, color: CHART_COLORS[0] },
          { label: `ปีงบ ${d.baseFy}`, data: d.series.base, color: CHART_COLORS[4] },
        ],
      });
      if (!chart) body.querySelector('#dmis-chart-box').remove();
    } catch (err) {
      if (seq !== loadSeq) return;
      body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
    }
  };
  sel.addEventListener('change', () => { baseFy = Number(sel.value); load(); });
  await load(cachedApi); // a year picked on the page is always read live
}
