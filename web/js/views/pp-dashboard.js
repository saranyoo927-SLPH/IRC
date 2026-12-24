import { html } from '../html.js';
import { api } from '../api.js';
import { fmtBaht, fmtNum, fmtPct, monthLabelBE } from '../format.js';
import { getFy, hasCap } from '../session.js';
import { currentFyBE } from './home.js';
import { barChart, CHART_COLORS } from '../ui/charts.js';
import { skeletonRows } from '../auth-ui.js';
import { pageHead } from '../ui/page.js';
import { fitStyle } from '../ui/fit.js';
import { mountIris } from '../iris/controller.js';
import { ppIrisReport } from '../iris/pages/pp.js';
import { dashboardModel, PP_SYNC_FAILED_TEXT, alertCell, priceText, statusText } from '../pp/model.js';

const CARD_ICON = { expected: 'wallet', paid: 'banknote', atRisk: 'alert-triangle', matchRate: 'percent', critical: 'siren' };
const CARD_ST = { expected: 'info', paid: 'ok', atRisk: 'bad', matchRate: 'ok', critical: 'warn' };

const tile = (c) => html`<div class="card kpi-tile" data-st="${CARD_ST[c.key] || 'none'}"><span class="ico" aria-hidden="true"><i data-lucide="${CARD_ICON[c.key] || 'activity'}"></i></span><span class="l">${c.label}</span><strong class="v" style="${fitStyle(c.value)}">${c.value}</strong>${c.unit ? html`<small class="m muted">${c.unit}</small>` : ''}</div>`;

const table = (title, head, rows) => html`<div class="card"><h2>${title}</h2>${rows.length === 0 ? html`<p class="muted">ยังไม่มีข้อมูล</p>` : html`<div class="table-wrap"><table>${head}<tbody>${rows}</tbody></table></div>`}</div>`;

const alertHtml = (alert) => {
  const a = alertCell(alert);
  return a.badge ? html`<span class="badge ${a.badge}">${a.text}</span>${a.reasons ? html`<div class="muted">${a.reasons}</div>` : ''}` : a.text;
};

export function bodyHtml(m) {
  const funds = m.funds.map((f) => html`<tr><td>${f.fund}</td><td>${fmtNum(f.count)}</td><td>${fmtNum(f.people)}</td><td>${fmtBaht(f.expected)}</td><td>${fmtBaht(f.paid)}</td><td>${fmtBaht(f.outstanding)}</td><td>${fmtPct(f.recovery)}</td><td>${alertHtml(f.alert)}</td></tr>`);
  const services = m.services.map((s) => html`<tr><td>${s.service}</td><td>${priceText(s.price)}</td><td>${fmtNum(s.count)}</td><td>${fmtPct(s.rate)}</td><td>${fmtBaht(s.expected)}</td><td>${fmtBaht(s.paid)}</td><td>${statusText(s.topStatus)}</td></tr>`);
  return html`<div class="kpi-grid">${m.cards.map(tile)}</div>
    <div class="card"><h2>รายเดือน (มูลค่าตามสิทธิ / PP(AI) ที่ได้รับ)</h2>
      <div class="chart-box" id="pp-chart-box"><canvas id="pp-chart" role="img" aria-label="กราฟแท่งมูลค่าตามสิทธิและ PP(AI) ที่ได้รับรายเดือน"></canvas></div></div>
    ${table('รายกองทุน', html`<thead><tr><th>กองทุน</th><th>รายการ</th><th>จำนวนคน</th><th>มูลค่าตามสิทธิ</th><th>PP(AI) ที่ได้รับ</th><th>ค้างรับ</th><th>% ได้รับ</th><th>Executive Alert</th></tr></thead>`, funds)}
    ${table('PP(AI) รายบริการ', html`<thead><tr><th>บริการ</th><th>ราคา PPFS</th><th>รายการ</th><th>อัตราจับคู่</th><th>มูลค่าตามสิทธิ</th><th>PP(AI) ที่ได้รับ</th><th>สถานะเด่น</th></tr></thead>`, services)}`;
}

const monthName = (k) => { const l = monthLabelBE(k); return l === '—' ? String(k) : l; };

let loadSeq = 0;

// st is the mount's state: its IRIS handle and the model on screen (null while loading, empty or failed)
async function load(root, fy, month, st) {
  const seq = ++loadSeq;
  st.model = null;
  st.iris?.scopeChanged();
  const body = root.querySelector('#pp-body');
  body.innerHTML = skeletonRows(6).toString();
  try {
    const d = await api('pp.dashboard', month ? { fy, month } : { fy });
    if (seq !== loadSeq) return;
    const m = dashboardModel(d, fy, hasCap('admin') ? ['admin'] : []);
    root.querySelector('#pp-asof').textContent = m.asOf;
    if (m.empty) {
      st.iris?.scopeChanged();
      body.innerHTML = html`<div class="card"><p class="muted">${m.emptyText}</p>${m.settingsHref ? html`<p><a class="btn" href="${m.settingsHref}">ตั้งค่า PP Claim</a></p>` : ''}</div>`.toString();
      return;
    }
    body.innerHTML = html`${m.syncFailed ? html`<div class="card error-box" role="alert"><p>${PP_SYNC_FAILED_TEXT}</p></div>` : ''}${bodyHtml(m)}`.toString();
    const shown = month ? m.months.filter((x) => x.month === month) : m.months;
    const chart = barChart(body.querySelector('#pp-chart'), {
      labels: shown.map((x) => monthName(x.month)),
      series: [
        { label: 'มูลค่าตามสิทธิ (บาท)', data: shown.map((x) => x.expected), color: CHART_COLORS[0] },
        { label: 'PP(AI) ที่ได้รับ (บาท)', data: shown.map((x) => x.paid), color: CHART_COLORS[1] },
      ],
    });
    if (!chart) body.querySelector('#pp-chart-box')?.remove();
    st.model = m;
    const sel = root.querySelector('#pp-month');
    if (sel.options.length <= 1) {
      sel.innerHTML = html`<option value="">ทั้งปีงบ</option>${m.months.map((x) => html`<option value="${x.month}">${monthName(x.month)}</option>`)}`.toString();
      sel.value = month || '';
    }
    st.iris?.scopeChanged();
  } catch (err) {
    if (seq !== loadSeq) return;
    st.iris?.scopeChanged();
    body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
}

// The app remounts the page on fy-changed, so the year is read fresh here.
export async function mount(root) {
  const fy = getFy() ?? currentFyBE();
  root.innerHTML = html`${pageHead({ eyebrow: 'PP Claim', title: `แดชบอร์ด PP Claim · ปีงบ ${fy}`,
    desc: 'ตรวจเงินชดเชยบริการส่งเสริมสุขภาพและป้องกันโรค (PP Fee Schedule) จาก Statement รายบริการ',
    actions: html`<label class="muted">เดือน <select id="pp-month"><option value="">ทั้งปีงบ</option></select></label>` })}
    <p class="muted" id="pp-asof"></p>
    <div id="pp-body"></div>`.toString();
  const st = { model: null, iris: null };
  const monthNow = () => root.querySelector('#pp-month').value;
  st.iris = mountIris(root, {
    page: 'pp', href: '#/pp', params: () => (st.model ? (monthNow() ? { fy, month: monthNow() } : { fy }) : null),
    scopeLabel: () => (monthNow() ? `ปีงบ ${fy} · เดือน ${monthLabelBE(monthNow())}` : `ปีงบ ${fy}`),
    asOfText: () => (st.model ? st.model.asOf : ''), filterNote: () => '',
    report: () => (st.model ? ppIrisReport(st.model, monthNow()) : null),
  });
  root.querySelector('#pp-month').addEventListener('change', (e) => { st.model = null; st.iris.scopeChanged(); load(root, fy, e.target.value, st); });
  await load(root, fy, '', st);
}
