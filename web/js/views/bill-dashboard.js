import { html } from '../html.js';
import { api } from '../api.js';
import { fmtBaht, fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { barChart, lineChart, chartRegistry, CHART_COLORS } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { openModal } from '../ui/modal.js';
import { createIcons } from '../icons.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { billHeroTiles, billFundCards, billFundMonthly, billFundStats, billSmtSeries, billDqNote, billFyNote } from '../bill/model.js';

const charts = chartRegistry();
const modalCharts = chartRegistry();
let loadSeq = 0;

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid">${Array.from({ length: 7 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

export const billTilesHtml = (tiles) => html`<div class="kpi-grid">${tiles.map(tlmKpiTileHtml)}</div>`;

export const billFundCardsHtml = (cards) => html`<div class="kpi-grid">${cards.map((c) =>
  html`<button type="button" class="card kpi-tile bill-fund" data-code="${c.code}" title="คลิกเพื่อดูกราฟรายเดือน"><span class="l">${c.code}</span><strong class="v">${c.name}</strong><small class="m muted">${c.remain === null ? '—' : fmtBaht(c.remain)} · ${c.pct === null ? '—' : c.pct.toFixed(2) + '%'}</small></button>`)}</div>`;

export function billFundModalHtml({ code, monthly }) {
  const stats = monthly ? billFundStats(monthly.values) : null;
  if (!monthly || !stats) return html`<p class="muted">ยังไม่มีข้อมูลรายเดือนของกองทุนนี้</p>`;
  const at = (v) => monthly.labels[monthly.values.indexOf(v)];
  return html`<p class="muted">${code} · ยอดรายเดือน (บาท)</p>
    <div class="chart-box"><canvas id="bill-fund-canvas" role="img" aria-label="กราฟแท่งรายเดือน"></canvas></div>
    <div class="kpi-grid">
      <div class="card kpi-tile"><span class="l">ยอดรวม</span><strong class="v">${fmtBaht(stats.total)}</strong><small class="m muted">เฉลี่ย ${fmtBaht(stats.avg)}/เดือน</small></div>
      <div class="card kpi-tile"><span class="l">สูงสุด</span><strong class="v">${fmtBaht(stats.max)}</strong><small class="m muted">${at(stats.max)}</small></div>
      <div class="card kpi-tile"><span class="l">ต่ำสุด</span><strong class="v">${fmtBaht(stats.min)}</strong><small class="m muted">${at(stats.min)}</small></div>
    </div>`;
}

function showFund(d, code) {
  const card = billFundCards(d).find((c) => c.code === code);
  if (!card) return;
  const monthly = billFundMonthly(d, code);
  modalCharts.destroyAll();
  openModal({
    title: card.name,
    bodyHtml: billFundModalHtml({ code, monthly }).toString(),
    onMount: (box) => {
      const canvas = box.querySelector('#bill-fund-canvas');
      if (!canvas || !monthly) return;
      const chart = modalCharts.track(barChart(canvas, { labels: monthly.labels, series: [{ label: card.name, data: monthly.values, color: CHART_COLORS[0] }] }));
      if (!chart) { canvas.parentElement.remove(); return; }
      const avg = billFundStats(monthly.values).avg;
      chart.data.datasets.push({ type: 'line', label: 'เฉลี่ย', data: monthly.values.map(() => avg), borderColor: CHART_COLORS[2], borderDash: [6, 3], borderWidth: 2, pointRadius: 0, fill: false });
      chart.update();
    },
  });
}

function drawBody(body, d, fy, fyReturned) {
  charts.destroyAll();
  const series = billSmtSeries(d);
  const dq = billDqNote(d);
  const fyNote = billFyNote(fy, fyReturned);
  const notes = [fyNote, dq].filter(Boolean);
  body.innerHTML = html`${notes.map((n) => html`<p class="tlm-undated"><span class="badge badge-warn">${n}</span></p>`)}
    ${billTilesHtml(billHeroTiles(d))}
    <div class="card"><h2>กองทุน (ยอด SMT คงเหลือ)</h2><p class="muted">คลิกที่กองทุนเพื่อดูกราฟรายเดือน</p>${billFundCardsHtml(billFundCards(d))}</div>
    <div class="card"><h2>แนวโน้ม SMT รายเดือน</h2>
      <div class="chart-box" id="bill-smt-box"><canvas id="bill-smt" role="img" aria-label="กราฟเส้นยอด SMT รายเดือน"></canvas></div></div>`.toString();
  createIcons(body);
  const chart = charts.track(lineChart(body.querySelector('#bill-smt'), { labels: series.labels, series: [
    { label: 'ยอดรวม', data: series.amount, color: CHART_COLORS[0] },
    { label: 'ชะลอ', data: series.deferred, color: CHART_COLORS[2] },
    { label: 'หักชำระ', data: series.deducted, color: CHART_COLORS[3] },
    { label: 'คงเหลือ', data: series.remain, color: CHART_COLORS[1] }] }));
  if (!chart) body.querySelector('#bill-smt-box').remove();
}

export async function mount(root) {
  charts.destroyAll();
  const fy = getFy() ?? currentFyBE();
  root.innerHTML = html`${pageHead({ eyebrow: 'รายได้-การเงิน', title: 'การเรียกเก็บ สปสช.', desc: `ปีงบ ${fy} · ยอดเรียกเก็บและเงินชดเชยจาก สปสช. แยกตามกองทุน`,
    actions: html`<button class="btn" type="button" id="bill-refresh">รีเฟรช</button><a class="btn" href="#/bill/detail">ตารางรายกองทุน</a><a class="btn" href="#/bill/report">รายงานผู้บริหาร</a>` })}
    <p class="muted" id="bill-asof" aria-live="polite"></p>
    <div id="bill-body">${skeleton()}</div>`.toString();
  const body = root.querySelector('#bill-body');
  const refresh = root.querySelector('#bill-refresh');
  let current = null;
  body.addEventListener('click', (e) => {
    const el = e.target.closest('[data-code]');
    if (el && current) showFund(current, el.getAttribute('data-code'));
  });
  const load = async () => {
    const mine = ++loadSeq;
    refresh.disabled = true;
    try {
      const { data, meta } = await api('erp.billing', { fy }, { withMeta: true });
      if (mine !== loadSeq) return;
      const d = data && data.data;
      const at = (meta && meta.cachedAt) || (d && d.timestamp);
      root.querySelector('#bill-asof').textContent = at ? `ข้อมูลเมื่อ ${fmtDateTimeBE(at)} น.` : '';
      if (!d || !d.smt || !Array.isArray(d.smt.byMonth) || d.smt.byMonth.length === 0) {
        current = null;
        charts.destroyAll();
        body.innerHTML = html`${billFyNote(fy, data && data.fyReturned) ? html`<p class="tlm-undated"><span class="badge badge-warn">${billFyNote(fy, data.fyReturned)}</span></p>` : ''}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`.toString();
        return;
      }
      current = d;
      drawBody(body, d, fy, data.fyReturned);
    } catch (err) {
      if (mine !== loadSeq) return;
      current = null;
      charts.destroyAll();
      body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
    } finally { if (mine === loadSeq) refresh.disabled = false; }
  };
  refresh.addEventListener('click', load);
  await load();
}
