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
import { billTables, billTableCards } from '../bill/tables.js';

const charts = chartRegistry();
const modalCharts = chartRegistry();
let loadSeq = 0;

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid bill-kpi">${Array.from({ length: 7 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

export const billTilesHtml = (tiles) => html`<div class="kpi-grid bill-kpi">${tiles.map(tlmKpiTileHtml)}</div>`;

// Card order = reading order: code, fund name, the remaining amount (the figure that matters, largest),
// then its share of all funds as a bar + %. The amount sits at the bottom so a row's amounts line up.
const shareW = (pct) => (pct > 0 ? Math.max(1, Math.min(100, pct)).toFixed(2) : '0');
export const billFundCardsHtml = (cards) => html`<div class="kpi-grid bill-funds">${cards.map((c) =>
  html`<button type="button" class="card bill-fund" data-code="${c.code}" title="คลิกเพื่อดูกราฟรายเดือน">
    <span class="code">${c.code}</span>${c.name === c.code ? '' : html`<span class="name">${c.name}</span>`}
    <strong class="amt">${c.remain === null ? '—' : fmtBaht(c.remain)}</strong>
    <span class="share"><span class="bar" aria-hidden="true"><i style="width:${shareW(c.pct)}%"></i></span><span class="pct">${c.pct === null ? '—' : c.pct.toFixed(2) + '%'}<span class="sr-only"> ของยอดคงเหลือทั้งหมด</span></span></span>
  </button>`)}</div>`;

// Fund cards from the fund-table totals (billTableCards). Same look as the SMT cards, but each card is a link to its
// tab on the fund-table page, so it has no data-code and never opens the SMT chart window. No cards: no section.
export function billTableSectionHtml(cards) {
  if (!cards.length) return '';
  return html`<div class="card"><h2>ยอดชดเชยตามตารางรายกองทุน</h2><p class="muted">คลิกการ์ดเพื่อเปิดตารางของกองทุนนั้น</p>
    <div class="kpi-grid bill-funds">${cards.map((c) =>
    html`<a class="card bill-fund" href="#/bill/detail?t=${encodeURIComponent(c.id)}" title="เปิดตาราง ${c.group}">
      <span class="code">${c.group}</span>${c.name === null ? '' : html`<span class="name">${c.name}</span>`}
      <strong class="amt">${fmtBaht(c.amount)}</strong>
      <span class="share"><span class="bar" aria-hidden="true"><i style="width:${shareW(c.pct)}%"></i></span><span class="pct">${c.pct === null ? '—' : c.pct.toFixed(2) + '%'}${c.months === null ? '' : ` · ${c.months} เดือน`}<span class="sr-only"> ของยอดรวมทุกกองทุนในตาราง</span></span></span>
    </a>`)}</div></div>`;
}

export function billFundModalHtml({ code, monthly }) {
  const stats = monthly ? billFundStats(monthly.values) : null;
  if (!monthly || !stats) return html`<p class="muted">ยังไม่มีข้อมูลรายเดือนของกองทุนนี้</p>`;
  const at = (v) => monthly.labels[monthly.values.indexOf(v)];
  return html`<p class="muted">${code} · ${monthly.source === 'smt' ? 'ยอดโอน SMT รายเดือน (บาท)' : 'ยอดรายเดือน (บาท)'}</p>
    <div class="chart-box"><canvas id="bill-fund-canvas" role="img" aria-label="กราฟแท่งรายเดือน"></canvas></div>
    <div class="kpi-grid bill-kpi">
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
    focus: 'title',
    bodyHtml: billFundModalHtml({ code, monthly }).toString() + '<div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>ปิด</button></div>',
    onMount: (box, close) => {
      box.querySelector('[data-close]').addEventListener('click', close);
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

const noteHtml = (notes) => html`${notes.filter(Boolean).map((n) => html`<p class="tlm-undated"><span class="badge badge-warn">${n}</span></p>`)}`;

function drawBody(body, d, fyNote) {
  charts.destroyAll();
  const series = billSmtSeries(d);
  const cards = billFundCards(d);
  body.innerHTML = html`${noteHtml([fyNote, billDqNote(d)])}
    ${billTilesHtml(billHeroTiles(d))}
    <div class="card"><h2>กองทุน (ยอด SMT คงเหลือ)</h2>${cards.length
      ? html`<p class="muted">คลิกที่กองทุนเพื่อดูกราฟรายเดือน</p>${billFundCardsHtml(cards)}`
      : html`<p class="muted">ยังไม่มีข้อมูล</p>`}</div>
    ${billTableSectionHtml(billTableCards(billTables(d)))}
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
  modalCharts.destroyAll();
  const fy = getFy() ?? currentFyBE();
  root.innerHTML = html`${pageHead({ eyebrow: 'รายได้-การเงิน', title: 'รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์', desc: `ปีงบ ${fy} · ยอดเรียกเก็บและเงินชดเชยจาก สปสช. แยกตามกองทุน`,
    })}
    <p class="muted" id="bill-asof" aria-live="polite"></p>
    <div id="bill-body">${skeleton()}</div>`.toString();
  const body = root.querySelector('#bill-body');
  let current = null;
  body.addEventListener('click', (e) => {
    const el = e.target.closest('[data-code]');
    if (el && current) showFund(current, el.getAttribute('data-code'));
  });
  const load = async () => {
    const mine = ++loadSeq;
    try {
      const { data, meta } = await api('erp.billing', { fy }, { withMeta: true });
      if (mine !== loadSeq) return;
      const d = data && data.data;
      const fyNote = billFyNote(fy, data && data.fyReturned);
      root.querySelector('#bill-asof').textContent = [d && d.timestamp ? `ข้อมูล ณ ${fmtDateTimeBE(d.timestamp)} น.` : '', meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : ''].filter(Boolean).join(' · ');
      if (!d || !d.smt || !Array.isArray(d.smt.byMonth) || d.smt.byMonth.length === 0) {
        current = null;
        charts.destroyAll();
        body.innerHTML = html`${noteHtml([fyNote])}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`.toString();
        return;
      }
      current = d;
      drawBody(body, d, fyNote);
    } catch (err) {
      if (mine !== loadSeq) return;
      current = null;
      charts.destroyAll();
      body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
    }
  };
  await load();
}
