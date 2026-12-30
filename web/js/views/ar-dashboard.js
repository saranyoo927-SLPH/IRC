import { html, raw } from '../html.js';
import { cachedApi } from '../data-cache.js';
import { fmtNum, fmtPct, fmtDateTimeBE, fyLabel, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { barChart, lineChart, gaugeChart, chartRegistry, CHART_COLORS } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { mountIris } from '../iris/controller.js';
import { IRIS_TEXT } from '../iris/card.js';
import { arIrisReport } from '../iris/pages/ar-ipd.js';

const NONE = 'ไม่ระบุ';
export const AGE_ORDER = ['30 วัน', '90 วัน', 'ไม่เกิน 1 ปี', 'เกิน 1 ปี'];
export const FILTERS = [['fn', 'กลุ่มสิทธิ', 'a-fn'], ['ag', 'ช่วงอายุหนี้', 'a-ag'], ['st', 'สถานะการชำระ', 'a-st'], ['md', 'เดือนตั้งหนี้', 'a-md'], ['cl', 'สถานะการเคลม', 'a-cl']];
const n = (v) => Number(v) || 0;
// Cases a row stands for: 1, or `n` for a summed OPD row.
const countOf = (r) => (r.n === undefined ? 1 : n(r.n));

// 'm/yyyy' (BE) to a sortable number; anything else sorts first as 0.
export function parseMonthYear(s) {
  const parts = String(s ?? '').split('/');
  if (parts.length !== 2) return 0;
  const m = parseInt(parts[0], 10);
  const y = parseInt(parts[1], 10);
  return Number.isNaN(m) || Number.isNaN(y) ? 0 : y * 100 + m;
}

// The legacy sheet's เดือนตั้งหนี้ mixes BE text (04/2567), CE date cells (10/2025) and empty date cells, which show
// Sheets' zero date (12/1899). One 'MM/BBBB' shape lets a month merge with its twin, sort, and fall in its fiscal year.
export function arMonthNorm(s) {
  const m = /^\s*(\d{1,2})\/(\d{4})\s*$/.exec(String(s ?? ''));
  if (!m) return s;
  const mo = Number(m[1]);
  const y = Number(m[2]);
  if (mo < 1 || mo > 12) return s;
  if (y <= 1900) return NONE;
  return String(mo).padStart(2, '0') + '/' + (y < 2400 ? y + 543 : y);
}

// Fiscal year (BE) of a BE 'm/yyyy' month: October to December count in the next year. Null when there is no month.
export function arFyOf(md) {
  const m = /^(\d{1,2})\/(\d{4})$/.exec(String(md ?? ''));
  if (!m) return null;
  const mo = Number(m[1]);
  if (mo < 1 || mo > 12) return null;
  return Number(m[2]) + (mo >= 10 ? 1 : 0);
}

// Rows as the page uses them: the month normalised once, and the fiscal year of that month.
export function arPrepRows(rows) {
  return (rows || []).map((r) => {
    const md = arMonthNorm(r.md);
    return { ...r, md, fy: arFyOf(md) };
  });
}

// Fiscal years found in the rows, newest first. `keep` (the topbar's year) is always offered so the page can start on it.
export function arFyOptions(rows, keep = null) {
  const set = new Set((rows || []).map((r) => r.fy).filter(Number.isInteger));
  if (Number.isInteger(keep)) set.add(keep);
  return [...set].sort((a, b) => b - a);
}

export const arFyOptionsHtml = (list, selected) => html`<option value="">ทุกปีงบ (สะสม)</option>${(list || []).map((fy) =>
  html`<option value="${fy}" ${fy === selected ? 'selected' : ''}>${fyLabel(fy)}</option>`)}`;

const ageRank = (v) => {
  const i = AGE_ORDER.indexOf(String(v ?? '').replace(/\s+/g, ' ').trim());
  return i >= 0 ? i : AGE_ORDER.length;
};
export const ageCompare = (a, b) => ageRank(a) - ageRank(b) || String(a).localeCompare(String(b), 'th');

// Distinct values per filter key, without 'ไม่ระบุ'.
export function arFilterOptions(rows, filters = FILTERS) {
  const out = {};
  for (const [key] of filters) {
    const vals = [...new Set((rows || []).map((r) => r[key]))].filter((v) => v !== NONE && v !== undefined && v !== null && v !== '');
    if (key === 'md') vals.sort((a, b) => parseMonthYear(a) - parseMonthYear(b) || String(a).localeCompare(String(b), 'th'));
    else if (key === 'ag') vals.sort(ageCompare);
    else if (key !== 'reg') vals.sort((a, b) => String(a).localeCompare(String(b), 'th')); // registers keep their menu order
    out[key] = vals;
  }
  return out;
}

// f.fy ('' or none = every year) matches the row's fiscal year from arPrepRows; the other keys match the field itself.
export function arApplyFilters(rows, f = {}, filters = FILTERS) {
  const fy = f.fy ? Number(f.fy) : null;
  return (rows || []).filter((r) => (fy === null || r.fy === fy) && filters.every(([key]) => !f[key] || r[key] === f[key]));
}

const pct1 = (a, b) => (b > 0 ? Number(((a / b) * 100).toFixed(1)) : null);

export function arTotals(rows) {
  const t = { db: 0, cp: 0, pd: 0, ou: 0, count: 0 };
  for (const r of rows || []) { t.db += n(r.db); t.cp += n(r.cp); t.pd += n(r.pd); t.ou += n(r.ou); t.count += countOf(r); }
  return { ...t, pComp: pct1(t.cp, t.db), pPaid: pct1(t.pd, t.cp), pOut: pct1(t.ou, t.db) };
}

// Group by key; outstanding desc; limit 0 = all.
export function arAgg(rows, key, limit = 0) {
  const map = new Map();
  for (const r of rows || []) {
    const k = r[key];
    if (!map.has(k)) map.set(k, { name: k, db: 0, cp: 0, pd: 0, ou: 0, count: 0 });
    const m = map.get(k);
    m.db += n(r.db); m.cp += n(r.cp); m.pd += n(r.pd); m.ou += n(r.ou); m.count += countOf(r);
  }
  const arr = [...map.values()].sort((a, b) => b.ou - a.ou);
  return limit > 0 ? arr.slice(0, limit) : arr;
}

export function arFundTable(rows, key = 'fn') {
  const list = arAgg(rows, key).map((d) => ({ ...d, rate: pct1(d.pd, d.cp) }));
  const t = arTotals(rows);
  return { rows: list, total: { name: 'รวมทั้งหมด', count: t.count, db: t.db, cp: t.cp, pd: t.pd, ou: t.ou, rate: pct1(t.pd, t.cp) } };
}

// Four funnel bars; width in percent of the largest, never under 5 so a small value is still visible.
export function arFunnel(t) {
  const max = Math.max(n(t.db), n(t.cp), n(t.pd), n(t.ou), 1);
  const w = (v) => Math.max((n(v) / max) * 100, 5);
  return [
    { key: 'bill', label: 'เรียกเก็บ', value: n(t.db), width: w(t.db) },
    { key: 'comp', label: 'ประมาณการชดเชย', value: n(t.cp), width: w(t.cp) },
    { key: 'paid', label: 'รับชดเชย', value: n(t.pd), width: w(t.pd) },
    { key: 'out', label: 'คงเหลือ', value: n(t.ou), width: w(t.ou) },
  ];
}

// <option> list; both value and text go through html`` (escaped).
export const arOptionsHtml = (vals) => html`<option value="">ทั้งหมด</option>${(vals || []).map((v) => html`<option value="${v}">${v}</option>`)}`;

const rateCell = (rate) => rate === null
  ? '–'
  : html`<span class="progress-bar"><i class="${rate >= 100 ? 'full' : ''}" style="width:${Math.min(rate, 100)}%"></i></span>${fmtPct(rate)}`;

export const arFundTableHtml = (t, head = 'กลุ่มสิทธิการเงิน', unit = 'จำนวนราย') => html`<div class="table-wrap"><table><thead><tr><th>${head}</th><th class="num">${unit}</th><th class="num">ภาระหนี้ (เรียกเก็บ)</th><th class="num">ประมาณการชดเชย</th><th class="num">รับชำระแล้ว</th><th class="num">ลูกหนี้คงเหลือ</th><th>อัตราจัดเก็บ (%)</th></tr></thead>
  <tbody>${t.rows.map((d) => html`<tr><td>${d.name}</td><td class="num">${fmtNum(d.count)}</td><td class="num">${fmtNum(d.db)}</td><td class="num">${fmtNum(d.cp)}</td><td class="num">${fmtNum(d.pd)}</td><td class="num">${fmtNum(d.ou)}</td><td>${rateCell(d.rate)}</td></tr>`)}</tbody>
  <tfoot><tr><td>${t.total.name}</td><td class="num">${fmtNum(t.total.count)}</td><td class="num">${fmtNum(t.total.db)}</td><td class="num">${fmtNum(t.total.cp)}</td><td class="num">${fmtNum(t.total.pd)}</td><td class="num">${fmtNum(t.total.ou)}</td><td>${t.total.rate === null ? '–' : fmtPct(t.total.rate)}</td></tr></tfoot></table></div>`;

// The legacy endpoint stamps asOf as free text; a d/m/yyyy date with a CE year is shown in BE like every other date here.
export const arAsOfBE = (s) => String(s ?? '').replace(/\b(\d{1,2}\/\d{1,2}\/)(\d{4})\b/g, (m, dm, y) => (Number(y) < 2400 ? dm + (Number(y) + 543) : m));

const ctx = (p, tail) => (p === null ? 'ยังคำนวณไม่ได้' : html`คิดเป็น ${fmtPct(p)} ${tail}`);
export function arTiles(t) {
  return [
    { icon: 'file-text', st: 'info', label: 'ภาระหนี้ (เรียกเก็บ)', value: fmtNum(t.db), sub: '100% ของยอดตั้งต้นทั้งหมด' },
    { icon: 'receipt', st: 'info', label: 'ประมาณการชดเชย', value: fmtNum(t.cp), sub: ctx(t.pComp, 'ของยอดเรียกเก็บ') },
    { icon: 'check-circle', st: 'ok', label: 'รับชำระแล้ว', value: fmtNum(t.pd), sub: ctx(t.pPaid, 'ของประมาณการชดเชย') },
    { icon: 'alert-circle', st: 'warn', label: 'ลูกหนี้คงเหลือ', value: fmtNum(t.ou), sub: ctx(t.pOut, 'ของยอดเรียกเก็บ') },
  ];
}

const skeleton = () => html`<div aria-busy="true"><div class="kpi-grid ar-kpi">${Array.from({ length: 4 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

export const cut = (s, k) => (String(s).length > k ? String(s).slice(0, k) + '…' : String(s));

// The series of the fund and month charts, shared with the IRIS report (iris/pages/ar-ipd.js) so both carry the same legend.
export const arFundSeries = (fund) => [
  { label: 'ภาระหนี้', data: fund.map((d) => d.db), color: CHART_COLORS[0] },
  { label: 'ประมาณการชดเชย', data: fund.map((d) => d.cp), color: CHART_COLORS[4] },
  { label: 'รับชำระ', data: fund.map((d) => d.pd), color: CHART_COLORS[1] },
  { label: 'คงเหลือ', data: fund.map((d) => d.ou), color: CHART_COLORS[2] },
];
export const arMonthSeries = (month) => [
  { label: 'ภาระหนี้ตั้งต้น', data: month.map((d) => d.db), color: CHART_COLORS[0] },
  { label: 'ยอดคงเหลือปัจจุบัน', data: month.map((d) => d.ou), color: CHART_COLORS[2] },
];
const chartCard = (title, id, label) => html`<div class="card"><h2>${title}</h2><div class="chart-box" id="${id + '-box'}"><canvas id="${id}" role="img" aria-label="${label}"></canvas></div></div>`;

const charts = chartRegistry();

function drawBody(body, rows, cfg) {
  charts.destroyAll();
  const t = arTotals(rows);
  const funnel = arFunnel(t);
  const rateTxt = t.pPaid === null ? '–' : fmtPct(t.pPaid);
  body.innerHTML = html`<div class="insight-bar">
      <div class="ins-card ins-rate">อัตราการจัดเก็บรวมเทียบประมาณการชดเชย: <b>${rateTxt}</b></div>
      <div class="ins-card ins-warn">ยอดลูกหนี้คงเหลือรวมทั้งหมด: <b>${fmtNum(t.ou)} บาท</b></div></div>
    <div class="kpi-grid ar-kpi">${arTiles(t).map(tlmKpiTileHtml)}</div>
    <div class="ar-grid">
      <div class="card"><h2>เส้นทางเงิน</h2>${funnel.map((f) => html`<div class="funnel-row"><div class="f-label">${f.label}</div><div class="f-track"><div class="f-bar f-${f.key}" style="width:${f.width}%"></div></div><div class="f-val f-${f.key}">${fmtNum(f.value)}</div></div>`)}</div>
      <div class="card"><h2>อัตราการจัดเก็บรวม</h2><p class="muted">รับชำระแล้ว ÷ ประมาณการชดเชย</p>${t.pPaid === null ? raw('<p class="muted">ยังไม่มีข้อมูล</p>')
        : html`<div class="gauge-box" id="ar-gauge-box"><canvas id="ar-gauge" role="img" aria-label="${'อัตราจัดเก็บรวม ' + rateTxt}"></canvas><div class="gauge-center"><span class="gauge-val">${rateTxt}</span></div></div>`}</div>
    </div>
    ${chartCard('กลุ่มสิทธิ (Top 10): ภาระหนี้ ประมาณการ รับชำระ คงเหลือ', 'ar-fund', 'กราฟแท่งเปรียบเทียบตามกลุ่มสิทธิ')}
    ${chartCard('อัตราจัดเก็บตามกลุ่มสิทธิ (%)', 'ar-rate', 'กราฟแท่งแนวนอนอัตราจัดเก็บ')}
    ${chartCard('ยอดคงเหลือแยกตามช่วงอายุหนี้', 'ar-age', 'กราฟแท่งยอดคงเหลือตามอายุหนี้')}
    ${chartCard('ยอดคงเหลือตามสถานะการเคลม (Top 10)', 'ar-claim', 'กราฟแท่งยอดคงเหลือตามสถานะเคลม')}
    ${chartCard('แนวโน้มรายเดือน', 'ar-month', 'กราฟเส้นภาระหนี้และยอดคงเหลือรายเดือน')}
    ${cfg.byReg ? html`<div class="card"><h2>ตารางสรุปรายทะเบียน</h2>${arFundTableHtml(arFundTable(rows, 'reg'), 'ทะเบียน', cfg.unit)}</div>` : ''}
    <div class="card"><h2>ตารางสรุปรายกลุ่มสิทธิ</h2>${arFundTableHtml(arFundTable(rows), 'กลุ่มสิทธิการเงิน', cfg.unit)}</div>`.toString();

  const q = (id) => body.querySelector('#' + id);
  const hide = (id, c) => { if (!c) body.querySelector('#' + id + '-box')?.remove(); else charts.track(c); };
  const fund = arAgg(rows, 'fn', 10);
  if (q('ar-gauge')) hide('ar-gauge', gaugeChart(q('ar-gauge'), t.pPaid));
  hide('ar-fund', barChart(q('ar-fund'), { labels: fund.map((d) => cut(d.name, 20)), series: arFundSeries(fund) }));
  hide('ar-rate', barChart(q('ar-rate'), { labels: fund.map((d) => cut(d.name, 15)), horizontal: true, yUnit: '%',
    series: [{ label: 'อัตราจัดเก็บ (%)', data: fund.map((d) => pct1(d.pd, d.cp)), color: CHART_COLORS[1] }] }));
  const age = arAgg(rows, 'ag').sort((a, b) => ageCompare(a.name, b.name));
  hide('ar-age', barChart(q('ar-age'), { labels: age.map((d) => d.name), series: [{ label: 'ยอดคงเหลือ', data: age.map((d) => d.ou), color: CHART_COLORS[2] }] }));
  const claim = arAgg(rows, 'cl', 10);
  hide('ar-claim', barChart(q('ar-claim'), { labels: claim.map((d) => cut(d.name, 15)), series: [{ label: 'คงเหลือ (รอเคลม)', data: claim.map((d) => d.ou), color: CHART_COLORS[3] }] }));
  const month = arAgg(rows, 'md').sort((a, b) => parseMonthYear(a.name) - parseMonthYear(b.name));
  hide('ar-month', lineChart(q('ar-month'), { labels: month.map((d) => d.name), series: arMonthSeries(month) }));
}

let loadSeq = 0;

const IPD = {
  title: 'ลูกหนี้ค่ารักษาพยาบาลผู้ป่วยใน (IPD)', desc: 'ภาพรวมการเรียกเก็บและการรับชำระ แยกตามกลุ่มสิทธิ',
  page: 'ar-ipd', href: '#/ar', unit: 'จำนวนราย', filters: FILTERS, report: arIrisReport,
  load: async () => {
    const { data, meta } = await cachedApi('ar.data', {}, { withMeta: true });
    return { rows: Array.isArray(data?.rows) ? data.rows : [], asOf: data?.asOf, cachedAt: meta?.cachedAt };
  },
};

export const mount = (root) => mountArDashboard(root, IPD);

// The dashboard page of the IPD register and of the OPD registers together (ar-opd-dashboard.js). cfg: title, desc, page
// and href (IRIS), unit (the count column), filters, byReg (adds the per-register table), report(rows) and load() ->
// { rows, asOf, cachedAt, warning }. A warning means some rows are missing: it shows above the figures and IRIS stays off.
export async function mountArDashboard(root, cfg) {
  const { filters } = cfg;
  const seq = ++loadSeq;
  charts.destroyAll();
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: cfg.title, desc: cfg.desc })}
    <div class="card"><div class="filters filters-bar" id="ar-filters">
      <div class="field field-fy"><label for="a-fy">ปีงบประมาณ</label><select id="a-fy" disabled title="ปีงบนับจากเดือนตั้งหนี้ (ต.ค.–ก.ย.)"><option value="">ทุกปีงบ (สะสม)</option></select></div>
      ${filters.map(([, label, id]) => html`<div class="field"><label for="${id}">${label}</label><select id="${id}" disabled><option value="">ทั้งหมด</option></select></div>`)}
      <button class="btn" type="button" id="ar-clear" disabled>ล้างตัวกรอง</button></div>
      <div class="ar-meta muted"><span id="ar-asof"></span><span id="ar-count" aria-live="polite"></span></div></div>
    <div id="ar-warn"></div>
    <div id="ar-body">${skeleton()}</div>`.toString();
  const body = root.querySelector('#ar-body');
  // The page opens on the topbar's year; changing the topbar re-mounts the page, so it follows.
  const topFy = getFy() ?? currentFyBE();
  let loaded = null; // the prepared rows, once all of them are in
  const fySel = () => root.querySelector('#a-fy');
  const fyNow = () => (fySel().value === '' ? 'all' : Number(fySel().value));
  const iris = mountIris(root, {
    page: cfg.page, href: cfg.href, params: () => (loaded ? { fy: fyNow() } : null),
    scopeLabel: () => (fyNow() === 'all' ? 'ทุกปีงบ (สะสม)' : fyLabel(fyNow())),
    asOfText: () => root.querySelector('#ar-asof')?.textContent || '',
    filterNote: () => (filters.some(([, , id]) => (root.querySelector('#' + id)?.value || '') !== '') ? IRIS_TEXT.filterNote : ''),
    report: () => cfg.report(arApplyFilters(loaded, { fy: fyNow() === 'all' ? '' : fyNow() })),
  });
  try {
    const got = await cfg.load();
    if (seq !== loadSeq) return;
    const rows = arPrepRows(got.rows);
    if (got.warning) root.querySelector('#ar-warn').innerHTML = html`<div class="card error-box" role="alert"><p>${got.warning}</p></div>`.toString();
    const asOf = [got.asOf ? `ข้อมูล ณ ${arAsOfBE(got.asOf)}` : '', got.cachedAt ? `แคชเมื่อ ${fmtDateTimeBE(got.cachedAt)} น.` : ''].filter(Boolean).join(' · ');
    root.querySelector('#ar-asof').textContent = asOf;
    if (!rows.length) { iris.scopeChanged(); body.innerHTML = html`<div class="card"><p class="muted">ยังไม่มีข้อมูล</p></div>`.toString(); return; }
    const opts = arFilterOptions(rows, filters);
    const fyEl = root.querySelector('#a-fy');
    fyEl.innerHTML = arFyOptionsHtml(arFyOptions(rows, topFy), topFy).toString();
    fyEl.disabled = false;
    const els = Object.fromEntries(filters.map(([key, , id]) => [key, root.querySelector('#' + id)]));
    for (const [key] of filters) { els[key].innerHTML = arOptionsHtml(opts[key]).toString(); els[key].disabled = false; }
    // The month list holds only the chosen year's months; a chosen month outside that year is let go.
    const fillMonths = () => {
      const keep = els.md.value;
      const months = arFilterOptions(arApplyFilters(rows, { fy: fyEl.value })).md;
      els.md.innerHTML = arOptionsHtml(months).toString();
      els.md.value = months.includes(keep) ? keep : '';
    };
    fillMonths();
    const clear = root.querySelector('#ar-clear');
    const countEl = root.querySelector('#ar-count');
    clear.disabled = false;
    if (!got.warning) loaded = rows;
    iris.scopeChanged();
    const draw = () => {
      const f = { fy: fyEl.value, ...Object.fromEntries(filters.map(([key]) => [key, els[key].value])) };
      const shown = arApplyFilters(rows, f, filters);
      countEl.textContent = `แสดง ${fmtNum(arTotals(shown).count)} จาก ${fmtNum(arTotals(rows).count)} รายการ`;
      if (!shown.length) { charts.destroyAll(); body.innerHTML = html`<div class="card"><p class="muted">ไม่พบข้อมูลตามตัวกรอง</p></div>`.toString(); return; }
      drawBody(body, shown, cfg);
    };
    fyEl.addEventListener('change', () => { fillMonths(); draw(); iris.scopeChanged(); });
    for (const [key] of filters) els[key].addEventListener('change', () => { draw(); iris.scopeChanged(); });
    clear.addEventListener('click', () => { fyEl.value = ''; for (const [key] of filters) els[key].value = ''; fillMonths(); draw(); iris.scopeChanged(); });
    draw();
  } catch (err) {
    if (seq !== loadSeq) return;
    iris.scopeChanged();
    body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
  }
}
