import { html } from '../html.js';
import { cachedApi } from '../data-cache.js';
import { fmtBaht, fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { barChart, lineChart, chartRegistry, CHART_COLORS } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { openModal } from '../ui/modal.js';
import { createIcons } from '../icons.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { billHeroTiles, billFundCards, billFundMonthly, billFundStats, billSmtSeries, billDqNote, billFyNote } from '../bill/model.js';
import { mountIris } from '../iris/controller.js';
import { billIrisReport } from '../iris/pages/bill.js';
import { billFundSummary, billFundTable, billFundIcon, BILL_GROUP_LABEL } from '../bill/summary.js';

const charts = chartRegistry();
const modalCharts = chartRegistry();
let loadSeq = 0;

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid bill-kpi">${Array.from({ length: 7 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

export const billTilesHtml = (tiles) => html`<div class="kpi-grid bill-kpi">${tiles.map(tlmKpiTileHtml)}</div>`;

// "สรุปการชดเชยตามรายกองทุน": one card per fund (billFundSummary). Reading order: code with the fund's icon after it
// (billFundIcon, decorative), fund name, the amount (largest), where the figure comes from, then its share of all cards
// as a bar + %. The amount sits low so a row's amounts line up.
// An SMT card is a button that opens the monthly chart (data-code); a table card links to its tab on the fund-table page.
// Colour follows the fund group (.g-*); the group is also read out, so colour never carries it alone.
const shareW = (pct) => (pct > 0 ? Math.max(1, Math.min(100, pct)).toFixed(2) : '0');
const GROUPS = ['uc', 'nhso', 'other'];

function fundCardBody(c) {
  const src = c.source === 'smt' ? 'ยอด SMT คงเหลือ' : `ตามตาราง${c.months === null ? '' : ` · ${c.months} เดือน`}`;
  return html`<span class="head"><span class="code">${c.label}</span><i data-lucide="${billFundIcon(c)}" class="fund-ic"></i></span>${c.name === null ? '' : html`<span class="name">${c.name}</span>`}
      <strong class="amt">${fmtBaht(c.amount)}</strong>
      <span class="src">${src}</span>
      <span class="share"><span class="bar" aria-hidden="true"><i style="width:${shareW(c.pct)}%"></i></span><span class="pct">${c.pct === null ? '—' : c.pct.toFixed(2) + '%'}<span class="sr-only"> ของยอดรวมทุกกองทุน</span></span></span>
      <span class="sr-only">กลุ่ม ${BILL_GROUP_LABEL[c.group]}</span>`;
}

export function billFundSummaryHtml(cards) {
  const head = html`<h2>สรุปการชดเชยตามรายกองทุน</h2>`;
  if (!cards.length) return html`<div class="card">${head}<p class="muted">ยังไม่มีข้อมูล</p></div>`;
  return html`<div class="card">${head}
    <p class="muted">คลิกการ์ดเพื่อดูกราฟรายเดือนหรือเปิดตาราง · กองทุนที่มีทั้งยอด SMT และตาราง แสดงยอด SMT คงเหลือ · % คือสัดส่วนต่อยอดรวมของทุกการ์ดในหัวข้อนี้ จึงต่างจาก % ในไทล์ด้านบน</p>
    <ul class="bill-legend" aria-label="สีของกลุ่มกองทุน">${GROUPS.map((g) => html`<li class="g-${g}">${BILL_GROUP_LABEL[g]}</li>`)}</ul>
    <div class="kpi-grid bill-funds">${cards.map((c) => (c.source === 'smt'
    ? html`<button type="button" class="card bill-fund g-${c.group}" data-code="${c.code}" title="คลิกเพื่อดูกราฟรายเดือน">${fundCardBody(c)}</button>`
    : html`<a class="card bill-fund g-${c.group}" href="#/bill/detail?t=${encodeURIComponent(c.tableId)}" title="เปิดตาราง ${c.label}">${fundCardBody(c)}</a>`))}</div></div>`;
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

// The chart window's buttons: "เปิดตาราง <title>" (only when the fund has a table on the fund-table page; named, because
// the table can differ from the chart's own source) and "ปิด". table: { id, title } from billFundTable, or null.
export const billModalActionsHtml = (table) => html`<div class="modal-actions">${table
  ? html`<a class="btn" data-table href="#/bill/detail?t=${encodeURIComponent(table.id)}">เปิดตาราง ${table.title}</a>`
  : ''}<button type="button" class="btn btn-ghost" data-close>ปิด</button></div>`;

// "เปิดตาราง" changes the route, so a plain click closes the window with it. Ctrl/Cmd/Shift-click opens a new tab or
// window instead: the chart stays open here.
export const billTableLinkClick = (close) => (e) => { if (!(e.ctrlKey || e.metaKey || e.shiftKey)) close(); };

function showFund(d, code) {
  const card = billFundCards(d).find((c) => c.code === code);
  if (!card) return;
  const monthly = billFundMonthly(d, code);
  modalCharts.destroyAll();
  openModal({
    title: card.name,
    focus: 'title',
    bodyHtml: billFundModalHtml({ code, monthly }).toString() + billModalActionsHtml(billFundTable(d, code)).toString(),
    onMount: (box, close) => {
      box.querySelector('[data-close]').addEventListener('click', close);
      box.querySelector('[data-table]')?.addEventListener('click', billTableLinkClick(close));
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
  body.innerHTML = html`${noteHtml([fyNote, billDqNote(d)])}
    ${billTilesHtml(billHeroTiles(d))}
    ${billFundSummaryHtml(billFundSummary(d))}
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
  let otherFy = ''; // billFyNote: the data belongs to another fiscal year, so IRIS stays off and the page note says why
  const iris = mountIris(root, {
    page: 'bill', href: '#/bill', params: () => (current && !otherFy ? { fy } : null), scopeLabel: () => 'ปีงบ ' + fy,
    asOfText: () => root.querySelector('#bill-asof')?.textContent || '', filterNote: () => '', report: () => billIrisReport(current),
  });
  body.addEventListener('click', (e) => {
    const el = e.target.closest('[data-code]');
    if (el && current) showFund(current, el.getAttribute('data-code'));
  });
  const load = async () => {
    const mine = ++loadSeq;
    try {
      const { data, meta } = await cachedApi('erp.billing', { fy }, { withMeta: true });
      if (mine !== loadSeq) return;
      const d = data && data.data;
      const fyNote = billFyNote(fy, data && data.fyReturned);
      otherFy = fyNote;
      root.querySelector('#bill-asof').textContent = [d && d.timestamp ? `ข้อมูล ณ ${fmtDateTimeBE(d.timestamp)} น.` : '', meta && meta.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(meta.cachedAt)} น.` : ''].filter(Boolean).join(' · ');
      if (!d || !d.smt || !Array.isArray(d.smt.byMonth) || d.smt.byMonth.length === 0) {
        current = null;
        iris.scopeChanged();
        charts.destroyAll();
        body.innerHTML = html`${noteHtml([fyNote])}<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`.toString();
        return;
      }
      current = d;
      iris.scopeChanged();
      drawBody(body, d, fyNote);
    } catch (err) {
      if (mine !== loadSeq) return;
      current = null;
      iris.scopeChanged();
      charts.destroyAll();
      body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
    }
  };
  await load();
}
