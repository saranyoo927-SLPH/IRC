import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE, monthLabelBE, fyList, currentFyBE } from '../format.js';
import { getFy, hasCap } from '../session.js';
import { pageHead } from '../ui/page.js';
import { exportXlsxSheets } from '../ui/export.js';
import { toast } from '../ui/toast.js';
import { pagerHtml, PAGE_SIZE } from '../dmis/view-util.js';
import { CT_STATUSES, CT_STATUS_TEXT, CT_MAIN_RIGHTS, CT_WAITING_VALUE, CT_WAITING_TEXT } from '../ct/labels.js';
import { bindCtSync } from '../ct/sync.js';

const orNull = (v) => (v === undefined ? null : v);

// The twelve month keys (YYYY-MM, Gregorian) of a fiscal year given in B.E.: Oct of fy-544 to Sep of fy-543.
export function ctFyMonths(fy) {
  const y = Number(fy);
  if (!Number.isInteger(y)) return [];
  const out = [];
  for (let i = 0; i < 12; i++) {
    const m = ((9 + i) % 12) + 1;
    out.push(`${m >= 10 ? y - 544 : y - 543}-${String(m).padStart(2, '0')}`);
  }
  return out;
}

const timeOf = (t) => (typeof t === 'string' ? t.slice(0, 5) : '');

export function ctRowHtml(e, open, idx = 0) {
  const key = String(idx);
  const detail = open ? html`<tr class="ct-detail"><td colspan="12"><table class="ct-sub"><tbody>${(e.items || []).map((it) => html`<tr><td>${it.order}</td><td>${fmtDateBE(it.date)} ${timeOf(it.time)}</td><td>${fmtNum(it.qty)}</td><td>${fmtBaht(it.billed)}</td><td>${fmtBaht(it.cost)}</td></tr>`)}</tbody></table></td></tr>` : '';
  return html`<tr class="ct-row" data-ep="${key}"><td><button type="button" class="btn ct-toggle" aria-expanded="${open ? 'true' : 'false'}" aria-label="ดูรายการ CT">${open ? '▾' : '▸'}</button> ${e.type}</td><td>${e.ep}</td><td>${e.hn}</td><td>${fmtDateBE(e.first_date)}</td><td>${fmtNum(e.ct_n)}</td><td>${fmtBaht(e.ct_billed)}</td><td>${fmtBaht(e.ct_cost)}</td><td>${e.main_right}</td><td>${CT_STATUS_TEXT[e.status] || e.status}</td><td>${fmtBaht(e.comp)}</td><td>${fmtBaht(e.comp_minus_cost)}</td><td>${fmtBaht(e.net)}</td></tr>${raw(detail.toString())}`.toString();
}

const EP_HEAD = ['ลำดับ', 'ประเภท', 'AN/VN', 'HN', 'วันที่แรก', 'จำนวน CT', 'เรียกเก็บ', 'ต้นทุน', 'สิทธิหลัก', 'การเรียกเก็บ', 'ชื่อสิทธิ', 'สถานะ', 'ชดเชย', 'ค่าใช้จ่าย', 'ชดเชย−เรียกเก็บ', 'ชดเชย−ต้นทุน', 'ค่าใช้จ่าย−ต้นทุน', 'สุทธิ'];
const IT_HEAD = ['ลำดับ', 'AN/VN', 'HN', 'ชนิด CT', 'วันที่', 'เวลา', 'จำนวน', 'ราคา', 'เรียกเก็บ', 'ต้นทุน'];

// Two sheets; ลำดับ numbers the admissions so a CT row ties back to its admission even when AN/VN is masked. Amounts of the episode once per row; one row per CT item without compensation. Unknown amounts stay empty.
export function ctExportSheets(rows) {
  const ep = rows.map((e, i) => [i + 1, e.type, e.ep, e.hn, e.first_date, e.ct_n, orNull(e.ct_billed), orNull(e.ct_cost), e.main_right, e.billing, e.right_name, CT_STATUS_TEXT[e.status] || e.status,
    orNull(e.comp), orNull(e.total), orNull(e.diff), orNull(e.comp_minus_cost), orNull(e.total_minus_cost), orNull(e.net)]);
  const items = rows.flatMap((e, i) => (e.items || []).map((it) => [i + 1, e.ep, e.hn, it.order, it.date, it.time, it.qty, orNull(it.price), orNull(it.billed), orNull(it.cost)]));
  return [{ name: 'รายแอดมิท', headers: EP_HEAD, rows: ep }, { name: 'รายการ CT', headers: IT_HEAD, rows: items }];
}

export async function mount(root, { query = {} } = {}) {
  const fyNow = currentFyBE();
  const fy0 = String(query.fy ?? getFy() ?? fyNow);
  const f = { fy: fy0, month: query.month || '', type: query.type || '', main: query.main || '', status: CT_STATUSES.includes(query.status) || query.status === CT_WAITING_VALUE ? query.status : '', below: false, zero: false, nocost: false, q: '' };
  if (f.month && !ctFyMonths(f.fy).includes(f.month)) f.month = '';
  const fyOpts = fyList(fyNow).map(String);
  if (fy0 !== 'all' && !fyOpts.includes(fy0)) fyOpts.push(fy0);
  const sel = (id, label, opts, cur) => html`<div class="field"><label for="${id}">${label}</label><select id="${id}">${opts.map(([v, t]) => html`<option value="${v}" ${v === cur ? raw('selected') : ''}>${t}</option>`)}</select></div>`;
  const monthOpts = (fy) => [['', 'ทุกเดือน'], ...ctFyMonths(fy).map((m) => [m, monthLabelBE(m)])];
  root.innerHTML = html`${pageHead({ eyebrow: 'ระบบติดตาม CT Scan', title: 'รายการ CT', desc: 'หนึ่งแถวต่อหนึ่งแอดมิทหรือครั้งบริการ', actions: html`${hasCap('ct.import') ? html`<button class="btn" type="button" id="ct-sync">ดึงเงินชดเชยล่าสุด</button> ` : ''}<button class="btn" type="button" id="ct-export">ส่งออก Excel</button>` })}
    <div id="ci-notice" aria-live="polite"></div>
    <div class="card"><form id="ct-form" class="filters">
      ${sel('ci-fy', 'ปีงบ', fyOpts.map((y) => [y, y]), f.fy)}
      <div id="ci-month-box">${sel('ci-month', 'เดือน', monthOpts(f.fy), f.month)}</div>
      ${sel('ci-type', 'ประเภท', [['', 'ทั้งหมด'], ['IP', 'IP'], ['OP', 'OP']], f.type)}
      ${sel('ci-main', 'สิทธิหลัก', [['', 'ทั้งหมด'], ...CT_MAIN_RIGHTS.map((r) => [r, r]), ['ไม่ระบุ', 'ไม่ระบุ']], f.main)}
      ${sel('ci-status', 'สถานะ', [['', 'ทั้งหมด'], [CT_WAITING_VALUE, CT_WAITING_TEXT], ...CT_STATUSES.map((c) => [c, CT_STATUS_TEXT[c]])], f.status)}
      <label><input type="checkbox" id="ci-below"> ชดเชยต่ำกว่าต้นทุน CT</label>
      <label><input type="checkbox" id="ci-zero"> ราคา 0 บาท</label>
      <label><input type="checkbox" id="ci-nocost"> ไม่มีต้นทุน</label>
      <div class="field"><label for="ci-q">ค้นหา AN/VN/HN</label><input id="ci-q" type="search" maxlength="100" autocomplete="off"></div>
      <button class="btn btn-primary" type="submit">ค้นหา</button>
    </form></div>
    <div class="card"><p id="ci-head" class="muted" aria-live="polite"></p><p id="ci-mask" class="muted"></p>
      <div id="ci-list" aria-busy="true"><p class="muted">กำลังโหลดข้อมูล...</p></div><div id="ci-pager"></div></div>`.toString();
  const $ = (id) => root.querySelector('#' + id);
  const listEl = $('ci-list'), pagerEl = $('ci-pager'), headEl = $('ci-head'), exportBtn = $('ct-export');
  let page = Math.max(1, Math.floor(Number(query.page)) || 1), seq = 0, busy = false, exporting = false, rows = [];
  const open = new Set();
  const params = () => ({ fy: f.fy === 'all' ? 'all' : Number(f.fy), month: f.month, type: f.type, main_right: f.main, status: f.status, below_cost: f.below, zero_price: f.zero, no_cost: f.nocost, q: f.q });
  const syncBtn = $('ct-sync');
  const lock = () => { exportBtn.disabled = busy || exporting; };

  const draw = () => {
    listEl.innerHTML = rows.length
      ? html`<div class="table-wrap"><table id="ci-table"><thead><tr><th>ประเภท</th><th>AN/VN</th><th>HN</th><th>วันที่แรก</th><th>CT</th><th>เรียกเก็บ</th><th>ต้นทุน</th><th>สิทธิหลัก</th><th>สถานะ</th><th>ชดเชย</th><th>ชดเชย−ต้นทุน</th><th>สุทธิ</th></tr></thead><tbody>${rows.map((e, i) => raw(ctRowHtml(e, open.has(String(i)), i)))}</tbody></table></div>`.toString()
      : '<p class="muted">ไม่มีข้อมูลในช่วงที่เลือก</p>';
  };

  const load = async () => {
    const my = ++seq;
    busy = true; lock(); listEl.setAttribute('aria-busy', 'true');
    try {
      const d = await api('ct.items', { ...params(), page });
      if (my !== seq) return;
      const pages = Math.max(1, Math.ceil((d.total || 0) / (d.pageSize || PAGE_SIZE)));
      rows = d.rows || [];
      open.clear();
      headEl.textContent = `ผลกรอง ${fmtNum(d.total || 0)} ราย`;
      $('ci-mask').textContent = hasCap('view.hn') ? '' : 'เลข HN และ AN/VN ถูกปิดบางส่วนตาม PDPA';
      draw();
      pagerEl.innerHTML = pagerHtml(page, pages);
    } catch (err) {
      if (my !== seq) return;
      headEl.textContent = '';
      listEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
      pagerEl.innerHTML = '';
    }
    busy = false; lock(); listEl.removeAttribute('aria-busy');
  };

  listEl.addEventListener('click', (e) => {
    const b = e.target.closest('.ct-toggle');
    if (!b) return;
    const ep = b.closest('.ct-row').dataset.ep;
    if (open.has(ep)) open.delete(ep); else open.add(ep);
    draw();
  });
  pagerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled || busy) return;
    page = Math.max(1, page + Number(b.dataset.pg));
    load();
  });
  const read = () => {
    f.fy = $('ci-fy').value; f.month = $('ci-month').value; f.type = $('ci-type').value; f.main = $('ci-main').value; f.status = $('ci-status').value;
    f.below = $('ci-below').checked; f.zero = $('ci-zero').checked; f.nocost = $('ci-nocost').checked; f.q = $('ci-q').value.trim();
  };
  $('ci-fy').addEventListener('change', () => {
    // Only the month choices follow the picked year; the applied filters (f) change on ค้นหา alone.
    $('ci-month-box').innerHTML = sel('ci-month', 'เดือน', monthOpts($('ci-fy').value), '').toString();
  });
  $('ct-form').addEventListener('submit', (e) => { e.preventDefault(); if (busy || exporting) return; read(); page = 1; load(); });

  exportBtn.addEventListener('click', async () => {
    if (busy || exporting) return;
    if (!globalThis.XLSX) { toast('ไม่พบไลบรารีส่งออก Excel', 'error'); return; }
    exporting = true; lock();
    try {
      const d = await api('ct.items', { ...params(), all: true });
      const all = d.rows || [];
      await api('audit.export', { module: 'ct.items', rowCount: all.length, masked: !hasCap('view.hn') }); // audit first: no file without a record
      exportXlsxSheets(`ct-items-${f.fy}.xlsx`, ctExportSheets(all));
    } catch (err) {
      toast((err && err.message) || 'ส่งออกไม่สำเร็จ', 'error');
    } finally { exporting = false; lock(); }
  });

  bindCtSync(syncBtn, $('ci-notice'), load);
  await load();
}
