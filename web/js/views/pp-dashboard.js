import { html, raw } from '../html.js';
import { api } from '../api.js';
import { cachedApi } from '../data-cache.js';
import { fmtBaht, fmtNum, fmtPct, monthLabelBE } from '../format.js';
import { getFy } from '../session.js';
import { currentFyBE } from './home.js';
import { barChart, CHART_COLORS } from '../ui/charts.js';
import { skeletonRows } from '../auth-ui.js';
import { pageHead } from '../ui/page.js';
import { fitStyle } from '../ui/fit.js';
import { mountIris } from '../iris/controller.js';
import { ppIrisReport } from '../iris/pages/pp.js';
import {
  dashboardModel, PP_SYNC_FAILED_TEXT, alertCell, priceText, statusText, ktbShown, monthName, shownMonths, paidIneligibleText,
} from '../pp/model.js';
import { emptyStateHtml, emptyCaps, bindFyHints } from '../pp/view-util.js';

const CARD_ICON = { expected: 'wallet', paid: 'banknote', atRisk: 'alert-triangle', matchRate: 'percent', critical: 'siren' };
const CARD_ST = { expected: 'info', paid: 'ok', atRisk: 'bad', matchRate: 'ok', critical: 'warn' };

const tile = (c) => html`<div class="card kpi-tile" data-st="${CARD_ST[c.key] || 'none'}"><span class="ico" aria-hidden="true"><i data-lucide="${CARD_ICON[c.key] || 'activity'}"></i></span><span class="l">${c.label}</span><strong class="v" style="${fitStyle(c.value)}">${c.value}</strong>${c.unit ? html`<small class="m muted">${c.unit}</small>` : ''}</div>`;

const table = (title, head, rows) => html`<div class="card"><h2>${title}</h2>${rows.length === 0 ? html`<p class="muted">ยังไม่มีข้อมูล</p>` : html`<div class="table-wrap"><table>${head}<tbody>${rows}</tbody></table></div>`}</div>`;

const alertHtml = (alert) => {
  const a = alertCell(alert);
  return a.badge ? html`<span class="badge ${a.badge}">${a.text}</span>${a.reasons ? html`<div class="muted">${a.reasons}</div>` : ''}` : a.text;
};

// the scope a month choice names: 'เดือน พ.ย. 2569', or the rows with no readable month as they are (ไม่ทราบเดือน)
const monthScope = (k) => (monthLabelBE(k) === '—' ? monthName(k) : 'เดือน ' + monthName(k));

// a warning, not a failure: amber (warn-box); a failed sync keeps the red error-box. link: { href, text } after the text
const banner = (text, link = null) => html`<div class="card warn-box" role="status"><p>${text}</p>${link ? html`<p><a href="${link.href}">${link.text}</a></p>` : ''}</div>`;

// "PP(AI) ที่ได้รับ" of a month or a service, with the money paid for items outside the criteria under it
const paidHtml = (o) => {
  const note = paidIneligibleText(o);
  return html`${fmtBaht(o.paid)}${note ? html`<div class="muted">${note}</div>` : ''}`;
};

// Banners above the cards: a result kept from before the move to imported data, an FY without Statement rows (with the
// import hub link for a user who can import), months with no imported visits, and the run's warnings (the KTB warning
// among them). caps: the signed-in user's, as emptyCaps gives them.
function bannersHtml(m, caps = []) {
  const hub = caps.includes('pp.import') ? { href: '#/import', text: 'ไปศูนย์นำเข้าไฟล์' } : null;
  return html`${m.staleText ? banner(m.staleText) : ''}
    ${m.noStatementText ? banner(m.noStatementText, hub) : ''}
    ${m.missingMonths.length ? banner(`เดือนที่ยังไม่มีข้อมูลนำเข้า: ${m.missingMonths.map(monthName).join(', ')}`) : ''}
    ${m.warnings.map((w) => banner(w))}`;
}

// The items left out by the criteria, by reason. The backend counts them for the whole FY, also in a month view.
function criteriaHtml(c, month) {
  if (!(c.total > 0)) return '';
  return html`<div class="card"><p><strong>ไม่นับตามเกณฑ์ ${fmtNum(c.total)} รายการ${month ? ' (ทั้งปีงบ)' : ''}</strong></p>
    ${c.byReason.length ? html`<ul>${c.byReason.map((r) => html`<li>${r.reason} · ${fmtNum(r.count)} รายการ</li>`)}</ul>` : ''}</div>`;
}

// The "ผ่าน KTB" group: items claimed through Krungthai, whose money is counted in DMIS and not in PP(AI). Hidden when
// all zero and no KTB warning; a warning already shown as a banner is not repeated here.
function ktbHtml(k, warnings) {
  if (!ktbShown(k)) return '';
  const g = (o) => o || {};
  const row = (label, count, amount, note = '') => html`<tr><td>${label}${note ? html` <span class="muted">${note}</span>` : ''}</td><td>${fmtNum(count || 0)}</td><td>${amount === null ? '—' : fmtBaht(amount || 0)}</td></tr>`;
  return html`<div class="card"><h2>ผ่าน KTB</h2>
    ${k.warning && !warnings.includes(k.warning) ? html`<p class="imp-warn" role="status">${k.warning}</p>` : ''}
    <div class="table-wrap"><table><thead><tr><th>ผล KTB</th><th>รายการ</th><th>บาท</th></tr></thead><tbody>
      ${row('ได้รับ (นับใน DMIS)', g(k.paid).count, g(k.paid).amount)}
      ${row('KTB ไม่ชดเชย', g(k.denied).count, null)}
      ${row('ประกันสังคมจ่าย', g(k.sso).count, null)}
      ${row('รอผล KTB ภายใน 180 วัน', g(k.waiting).count, g(k.waiting).amount, 'ไม่นับเป็นความเสี่ยง')}
      ${row('ยังไม่พบใน KTB เกิน 180 วัน', g(k.missing).count, g(k.missing).amount)}
    </tbody></table></div>
    <p>KTB จ่ายแต่ HOSxP ไม่ได้ติด PP: ${fmtNum(k.hosxpMissed || 0)} รายการ</p>
    <p>จาก KTB ในเดือนที่ยังไม่มีทะเบียน: ${fmtNum(k.noRegistryMonth || 0)} รายการ</p></div>`;
}

// month: the picked 'yyyy-mm' ('' = the whole FY); the month table then lists that month only. caps: the signed-in
// user's (emptyCaps), for the banners' links.
export function bodyHtml(m, month = '', { caps = [] } = {}) {
  const months = shownMonths(m, month).map((x) => html`<tr><td>${monthName(x.month)}</td><td>${fmtNum(x.count)}</td><td>${fmtBaht(x.expected)}</td><td>${paidHtml(x)}</td><td>${fmtNum(x.ktb)}</td></tr>`);
  const funds = m.funds.map((f) => html`<tr><td>${f.fund}</td><td>${fmtNum(f.count)}</td><td>${fmtNum(f.people)}</td><td>${fmtBaht(f.expected)}</td><td>${fmtBaht(f.paid)}</td><td>${fmtBaht(f.outstanding)}</td><td>${fmtPct(f.recovery)}</td><td>${fmtNum(f.ktb)}</td><td>${alertHtml(f.alert)}</td></tr>`);
  const services = m.services.map((s) => html`<tr><td>${s.service}</td><td>${priceText(s.price)}</td><td>${fmtNum(s.count)}</td><td>${fmtNum(s.ineligible)}</td><td>${fmtPct(s.rate)}</td><td>${fmtBaht(s.expected)}</td><td>${paidHtml(s)}</td><td>${fmtNum(s.ktb)}</td><td>${statusText(s.topStatus)}</td></tr>`);
  return html`${bannersHtml(m, caps)}
    <div class="kpi-grid">${m.cards.map(tile)}</div>
    ${criteriaHtml(m.criteria, month)}
    ${ktbHtml(m.ktb, m.warnings)}
    <div class="card"><h2>รายเดือน (มูลค่าตามสิทธิ / PP(AI) ที่ได้รับ)</h2>
      <div class="chart-box" id="pp-chart-box"><canvas id="pp-chart" role="img" aria-label="กราฟแท่งมูลค่าตามสิทธิและ PP(AI) ที่ได้รับรายเดือน"></canvas></div>
      ${months.length ? html`<div class="table-wrap"><table><thead><tr><th>เดือน</th><th>รายการ</th><th>มูลค่าตามสิทธิ</th><th>PP(AI) ที่ได้รับ</th><th>ผ่าน KTB</th></tr></thead><tbody>${months}</tbody></table></div>` : ''}</div>
    ${table('รายกองทุน', html`<thead><tr><th>หมวดบริการ</th><th>รายการ</th><th>จำนวนคน</th><th>มูลค่าตามสิทธิ</th><th>PP(AI) ที่ได้รับ</th><th>ค้างรับ</th><th>% ได้รับ</th><th>ผ่าน KTB</th><th>Executive Alert</th></tr></thead>`, funds)}
    ${table('PP(AI) รายบริการ', html`<thead><tr><th>บริการ</th><th>ราคา PPFS</th><th>รายการ</th><th>ไม่นับ</th><th>อัตราจับคู่</th><th>มูลค่าตามสิทธิ</th><th>PP(AI) ที่ได้รับ</th><th>ผ่าน KTB</th><th>สถานะเด่น</th></tr></thead>`, services)}`;
}

let loadSeq = 0;

// st is the mount's state: its IRIS handle and the model on screen (null while loading, empty or failed)
async function load(root, fy, month, st) {
  const seq = ++loadSeq;
  st.model = null;
  st.iris?.scopeChanged();
  const body = root.querySelector('#pp-body');
  body.innerHTML = skeletonRows(6).toString();
  try {
    const d = await (month ? api('pp.dashboard', { fy, month }) : cachedApi('pp.dashboard', { fy }));
    if (seq !== loadSeq) return;
    const caps = emptyCaps();
    const m = dashboardModel(d, fy);
    root.querySelector('#pp-asof').textContent = m.asOf;
    if (m.empty) {
      st.iris?.scopeChanged();
      body.innerHTML = html`<div class="card">${raw(emptyStateHtml(m.empty, fy, caps, m.dataFys))}</div>`.toString();
      return;
    }
    body.innerHTML = html`${m.syncFailed ? html`<div class="card error-box" role="alert"><p>${PP_SYNC_FAILED_TEXT}</p></div>` : ''}${bodyHtml(m, month, { caps })}`.toString();
    const shown = shownMonths(m, month);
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
  bindFyHints(root); // the empty state's other-FY buttons
  const st = { model: null, iris: null };
  const monthNow = () => root.querySelector('#pp-month').value;
  st.iris = mountIris(root, {
    page: 'pp', href: '#/pp', params: () => (st.model ? (monthNow() ? { fy, month: monthNow() } : { fy }) : null),
    scopeLabel: () => (monthNow() ? `ปีงบ ${fy} · ${monthScope(monthNow())}` : `ปีงบ ${fy}`),
    asOfText: () => (st.model ? st.model.asOf : ''), filterNote: () => '',
    report: () => (st.model ? ppIrisReport(st.model, monthNow()) : null),
  });
  root.querySelector('#pp-month').addEventListener('change', (e) => { st.model = null; st.iris.scopeChanged(); load(root, fy, e.target.value, st); });
  await load(root, fy, '', st);
}
