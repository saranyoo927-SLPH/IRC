import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateTimeBE, monthLabelBE, fyList } from '../format.js';
import { getFy, hasCap } from '../session.js';
import { currentFyBE } from './home.js';
import { barChart, chartRegistry, CHART_COLORS } from '../ui/charts.js';
import { pageHead } from '../ui/page.js';
import { tlmKpiTileHtml } from './tlm-dashboard.js';
import { CT_STATUSES, CT_STATUS_TEXT } from '../ct/labels.js';

// A money tile: a million or more reads as "2.0 ล้าน"; below that the full baht; unknown (null) stays a dash.
export function ctMoneyTile(v) {
  if (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) return fmtBaht(null);
  const x = Number(v);
  return Math.abs(x) >= 1000000 ? `${(x / 1000000).toFixed(1)} ล้าน` : fmtBaht(x);
}

export function ctKpiTiles(k) {
  return [
    { icon: 'activity', st: 'info', label: 'CT ทั้งหมด', value: `${fmtNum(k.ct_n)} รายการ`, sub: `${fmtNum(k.ep_n)} ราย` },
    { icon: 'table', st: 'info', label: 'ต้นทุนจ่ายตึก CT', value: ctMoneyTile(k.cost), sub: 'ตามราคาสัญญา' },
    { icon: 'file-search', st: 'info', label: 'ยอดเรียกเก็บ CT', value: ctMoneyTile(k.billed), sub: 'ตามรายงาน HOSxP' },
    { icon: 'bar-chart-3', st: 'ok', label: 'ชดเชยที่ได้', value: ctMoneyTile(k.comp), sub: `จาก ${fmtNum(k.comp_n)} ราย` },
    { icon: 'refresh-cw', st: Number(k.waiting_n) > 0 ? 'warn' : 'ok', label: 'ยังรอเงิน', value: `${fmtNum(k.waiting_n)} ราย`, sub: 'รอ REP · จับคู่ไม่ชัดเจน · ไม่พบ' },
  ];
}

const skeleton = () => html`<div aria-busy="true"><p class="muted">กำลังโหลดข้อมูล...</p><div class="kpi-grid">${Array.from({ length: 5 }, () =>
  html`<div class="card kpi-tile"><div class="skeleton" style="height:1rem;width:60%"></div><div class="skeleton" style="height:1.8rem;margin:.5rem 0"></div><div class="skeleton" style="height:.9rem"></div></div>`)}</div></div>`;

const charts = chartRegistry();
let loadSeq = 0;

export function ctItemsHref(f, status) {
  const p = new URLSearchParams();
  if (f.fy !== 'all') p.set('fy', f.fy);
  if (f.month) p.set('month', f.month);
  if (f.type) p.set('type', f.type);
  if (f.main) p.set('main', f.main);
  if (status) p.set('status', status);
  const q = p.toString();
  return '#/ct/items' + (q ? '?' + q : '');
}

function bodyHtml(s, f) {
  const k = s.kpi || {};
  const canList = hasCap('view.individual');
  const mainRows = (s.by_main || []).map((b) => html`<tr><td>${b.main_right}</td><td>${fmtNum(b.ep_n)}</td><td>${fmtNum(b.ct_n)}</td><td>${fmtBaht(b.billed)}</td><td>${fmtBaht(b.cost)}</td><td>${fmtNum(b.comp_n)}</td><td>${fmtBaht(b.comp)}</td><td>${fmtBaht(b.comp_minus_cost)}</td><td>${fmtNum(b.waiting_n)}</td></tr>`);
  const orderRows = (s.by_order || []).map((o) => html`<tr><td>${o.ct_order}</td><td>${fmtNum(o.n)}</td><td>${fmtBaht(o.unit_cost)}</td><td>${fmtBaht(o.cost)}</td><td>${fmtBaht(o.billed)}</td></tr>`);
  const st = s.statuses || {};
  const statusItems = CT_STATUSES.map((c) => {
    const label = `${CT_STATUS_TEXT[c]} ${fmtNum(st[c] || 0)}`;
    return canList ? html`<a class="status-link" data-status="${c}" href="${ctItemsHref(f, c)}">${label}</a>` : html`<span class="status-link" data-status="${c}">${label}</span>`;
  });
  const hasMonths = (s.months || []).length > 0;
  return html`<div class="kpi-grid">${ctKpiTiles(k).map(tlmKpiTileHtml)}</div>
    <div class="card"><h2>รายเดือน</h2>${hasMonths ? html`<div class="chart-box" id="ct-chart-box"><canvas id="ct-chart" role="img" aria-label="กราฟแท่งต้นทุน CT และเงินชดเชยรายเดือน"></canvas></div>` : raw('<p class="muted">ไม่มีข้อมูลในช่วงที่เลือก</p>')}</div>
    <div class="card"><h2>แยกตามสิทธิหลัก</h2><div class="table-wrap"><table id="ct-by-main"><thead><tr><th>สิทธิหลัก</th><th>ราย</th><th>CT</th><th>เรียกเก็บ</th><th>ต้นทุน</th><th>ได้ชดเชย (ราย)</th><th>ชดเชย</th><th>ชดเชย−ต้นทุน</th><th>ยังรอ (ราย)</th></tr></thead>
      <tbody>${mainRows.length ? mainRows : raw('<tr><td colspan="9" class="muted">ไม่มีข้อมูลในช่วงที่เลือก</td></tr>')}</tbody></table></div></div>
    <div class="card"><h2>แยกตามชนิด CT</h2><div class="table-wrap"><table id="ct-by-order"><thead><tr><th>ชนิด CT</th><th>รายการ</th><th>ต้นทุน/ครั้ง</th><th>ต้นทุนรวม</th><th>เรียกเก็บรวม</th></tr></thead>
      <tbody>${orderRows.length ? orderRows : raw('<tr><td colspan="5" class="muted">ไม่มีข้อมูลในช่วงที่เลือก</td></tr>')}</tbody></table></div></div>
    <div class="card"><h2>สถานะเงินชดเชย</h2><div class="status-row" id="ct-statuses">${statusItems}</div></div>`.toString();
}

export async function mount(root, { query = {} } = {}) {
  const hasSync = hasCap('ct.import');
  const fyNow = currentFyBE();
  const state = { fy: String(query.fy ?? getFy() ?? fyNow), month: '', type: '', main: '' };
  const fyOpts = fyList(fyNow).map(String);
  if (state.fy !== 'all' && !fyOpts.includes(state.fy)) fyOpts.push(state.fy);
  charts.destroyAll();
  root.innerHTML = html`${pageHead({ eyebrow: 'ระบบติดตาม CT Scan', title: 'ติดตาม CT Scan', desc: 'ต้นทุน ยอดเรียกเก็บ และเงินชดเชยของ CT', actions: hasSync ? html`<button class="btn btn-primary" type="button" id="ct-sync">ดึงเงินชดเชยล่าสุด</button>` : '' })}
    <p id="ct-syncline" class="muted" aria-live="polite"></p>
    <div id="ct-notice" aria-live="polite"></div>
    <div class="card"><div class="filters">
      <div class="field"><label for="ct-fy">ปีงบ</label><select id="ct-fy">${fyOpts.map((y) => html`<option value="${y}" ${y === state.fy ? raw('selected') : ''}>${y}</option>`)}</select></div>
      <div class="field"><label for="ct-month">เดือน</label><select id="ct-month"><option value="">ทุกเดือน</option></select></div>
      <div class="field"><label for="ct-type">ประเภท</label><select id="ct-type"><option value="">ทั้งหมด</option><option value="IP">IP</option><option value="OP">OP</option></select></div>
      <div class="field"><label for="ct-main">สิทธิหลัก</label><select id="ct-main"><option value="">ทั้งหมด</option></select></div>
    </div></div>
    <div id="ct-body">${skeleton()}</div>`.toString();
  const $ = (id) => root.querySelector('#' + id);
  const body = $('ct-body'), syncBtn = $('ct-sync');
  let syncing = false;

  const fillOptions = (id, first, values, cur, label = (v) => v) => {
    const list = values.includes(cur) || cur === '' ? values : [...values, cur];
    $(id).innerHTML = html`<option value="">${first}</option>${list.map((v) => html`<option value="${v}" ${v === cur ? raw('selected') : ''}>${label(v)}</option>`)}`.toString();
  };

  const load = async () => {
    const seq = ++loadSeq;
    charts.destroyAll();
    body.innerHTML = skeleton().toString();
    try {
      const s = await api('ct.summary', { fy: state.fy === 'all' ? 'all' : Number(state.fy), month: state.month, type: state.type, main_right: state.main });
      if (seq !== loadSeq) return;
      const f = (s.filters || {});
      fillOptions('ct-month', 'ทุกเดือน', f.months || [], state.month, monthLabelBE);
      fillOptions('ct-main', 'ทั้งหมด', f.main_rights || [], state.main);
      $('ct-syncline').textContent = s.last_sync_at ? `ดึงเงินชดเชยล่าสุด ${fmtDateTimeBE(s.last_sync_at)}` : 'ยังไม่เคยดึงเงินชดเชย';
      $('ct-notice').innerHTML = s.ar_changed ? '<div class="card" role="status"><p>ทะเบียนลูกหนี้เปลี่ยนไปหลังดึงเงินชดเชยครั้งล่าสุด กด "ดึงเงินชดเชยล่าสุด" เพื่ออัปเดตยอด</p></div>' : '';
      body.innerHTML = bodyHtml(s, state);
      const canvas = body.querySelector('#ct-chart');
      if (canvas) {
        const ms = s.months || [];
        const made = charts.track(barChart(canvas, {
          labels: ms.map((m) => `${monthLabelBE(m.month)} (${fmtNum(m.ct_n)})`),
          series: [{ label: 'ต้นทุน CT', data: ms.map((m) => m.cost), color: CHART_COLORS[3] }, { label: 'ชดเชย', data: ms.map((m) => m.comp), color: CHART_COLORS[0] }],
        }));
        if (!made) body.querySelector('#ct-chart-box')?.remove();
      }
    } catch (err) {
      if (seq !== loadSeq) return;
      body.innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${(err && err.message) || ''}</p></div>`.toString();
    }
  };

  const bind = (id, key) => $(id).addEventListener('change', () => { state[key] = $(id).value; load(); });
  $('ct-fy').addEventListener('change', () => { state.fy = $('ct-fy').value; state.month = ''; state.main = ''; load(); });
  bind('ct-month', 'month'); bind('ct-type', 'type'); bind('ct-main', 'main');
  if (syncBtn) {
    syncBtn.addEventListener('click', async () => {
      if (syncing) return;
      syncing = true; syncBtn.disabled = true;
      try {
        await api('ct.sync', {});
      } catch (err) {
        $('ct-notice').innerHTML = html`<div class="card error-box" role="alert"><p>${(err && err.message) || 'ดึงเงินชดเชยไม่สำเร็จ'}</p></div>`.toString();
        syncing = false; syncBtn.disabled = false;
        return;
      }
      syncing = false; syncBtn.disabled = false;
      await load();
    });
  }
  await load();
}
