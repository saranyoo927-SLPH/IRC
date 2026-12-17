import { html } from '../html.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { pageHead } from '../ui/page.js';
import { loginBox, noteBox } from '../dmis/view-util.js';
import { instReadRows, instAggregateUsage, instFilterUsage } from '../inst/excel.js';

export function instReportRowsHtml(list) {
  if (!list.length) return html`<tr><td colspan="6" class="muted">ไม่พบข้อมูลตามเงื่อนไขที่เลือก</td></tr>`;
  return html`${list.map((it, i) => html`<tr><td>${i + 1}</td><td>${it.code}</td><td>${it.name}</td><td class="num">${fmtNum(it.qty)}</td><td class="num">${fmtNum(it.unitPrice)}</td><td class="num">${fmtNum(it.total)}</td></tr>`)}`;
}

// Blank (not 0) when nothing matches.
export const instReportTotals = (list) => (list.length
  ? { qty: fmtNum(list.reduce((a, it) => a + it.qty, 0)), total: fmtNum(list.reduce((a, it) => a + it.total, 0)) }
  : { qty: '', total: '' });

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/inst/report'); return; }
  if (!hasCap('view.reports')) { root.innerHTML = noteBox('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'รายงานการใช้อุปกรณ์', desc: 'เลือกไฟล์รายงานรายเดือน ระบบสรุปการใช้อุปกรณ์หมวด 02 ในเบราว์เซอร์ ไม่ส่งข้อมูลออกไป',
    actions: html`<a class="btn" href="#/inst">← แดชบอร์ด</a>` })}
    <div class="card"><div class="filters">
      <div class="field"><label for="r-file">ไฟล์ Excel รายเดือน</label><input id="r-file" type="file" accept=".xlsx,.xls"></div>
      <button class="btn btn-primary" type="button" id="r-go">สร้างรายงาน</button></div>
      <p class="muted" id="r-msg" role="status" aria-live="polite"></p></div>
    <div class="card" id="r-sec" hidden>
      <div class="filters">
        <div class="field"><label for="r-code">กรองรหัส</label><input id="r-code" type="search" autocomplete="off"></div>
        <div class="field"><label for="r-name">กรองชื่อ</label><input id="r-name" type="search" autocomplete="off"></div>
        <button class="btn" type="button" id="r-clear">ล้าง</button></div>
      <p class="muted" id="r-count" aria-live="polite"></p>
      <div class="table-wrap"><table><thead><tr><th>ลำดับ</th><th>รหัส</th><th>ชื่อ</th><th class="num">จำนวนรวม</th><th class="num">ราคาหน่วย</th><th class="num">รวมสุทธิ</th></tr></thead>
      <tbody id="r-body"></tbody><tfoot><tr><td colspan="3">Grand Total</td><td class="num" id="r-gq"></td><td></td><td class="num" id="r-gt"></td></tr></tfoot></table></div></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#r-msg'), secEl = $('#r-sec');
  let data = [], seq = 0;
  const draw = () => {
    const list = instFilterUsage(data, $('#r-code').value, $('#r-name').value);
    const g = instReportTotals(list);
    $('#r-body').innerHTML = instReportRowsHtml(list).toString();
    $('#r-gq').textContent = g.qty;
    $('#r-gt').textContent = g.total;
    $('#r-count').textContent = `${fmtNum(list.length)} รายการ`;
  };
  $('#r-go').addEventListener('click', async () => {
    const file = $('#r-file').files[0];
    if (!file) { msgEl.textContent = 'กรุณาเลือกไฟล์ก่อน'; return; }
    const mine = ++seq;
    secEl.hidden = true; msgEl.textContent = 'กำลังอ่านไฟล์...';
    try {
      const list = instAggregateUsage(await instReadRows(file));
      if (mine !== seq) return;
      if (!list.length) throw new Error('ไม่พบข้อมูลหมวด 02');
      data = list;
      $('#r-code').value = ''; $('#r-name').value = '';
      msgEl.textContent = '';
      secEl.hidden = false;
      draw();
    } catch (err) {
      if (mine !== seq) return;
      msgEl.textContent = (err && err.message) || 'อ่านไฟล์ไม่สำเร็จ';
    }
  });
  $('#r-code').addEventListener('input', draw);
  $('#r-name').addEventListener('input', draw);
  $('#r-clear').addEventListener('click', () => { $('#r-code').value = ''; $('#r-name').value = ''; draw(); });
}
