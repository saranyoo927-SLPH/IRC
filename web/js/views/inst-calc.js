import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht } from '../format.js';
import { hasCap } from '../session.js';
import { pageHead } from '../ui/page.js';
import { instCartRows, INST_RIGHTS, INST_RIGHT_LABELS } from '../inst/calc.js';

export const instSearchRowsHtml = (rows) => html`${(rows || []).map((r, i) => html`<tr><td>${r.code}</td><td>${r.name}</td><td class="num">${fmtBaht(r.unitcost)}</td><td><button class="btn" type="button" data-add="${i}">เพิ่ม</button></td></tr>`)}`;

export function instCartHtml(cart, right) {
  if (!cart.length) return html`<p class="muted">ยังไม่มีรายการ</p>`;
  const { rows, totals } = instCartRows(cart, right);
  return html`<div class="table-wrap"><table><thead><tr><th>รหัส</th><th>ชื่ออุปกรณ์</th><th>จำนวน</th><th class="num">ราคาต้นทุน</th><th class="num">เบิกได้</th><th class="num">ส่วนเกิน</th><th></th></tr></thead>
    <tbody>${rows.map((r, i) => html`<tr><td>${r.code}</td><td>${r.name}</td><td><input class="qty-input" type="number" min="1" step="1" value="${r.qty}" data-qty="${i}" aria-label="${'จำนวน ' + r.code}"></td><td class="num">${fmtNum(r.cost)}</td><td class="num">${fmtNum(r.covered)}</td><td class="num">${fmtNum(r.excess)}</td><td><button class="btn" type="button" data-rm="${i}" aria-label="${'ลบ ' + r.code}">ลบ</button></td></tr>`)}</tbody>
    <tfoot><tr><td colspan="2">รวม</td><td>${fmtNum(totals.qty)} ชิ้น</td><td class="num">${fmtNum(totals.cost)}</td><td class="num">${fmtNum(totals.covered)}</td><td class="num">${fmtNum(totals.excess)}</td><td></td></tr></tfoot></table></div>`;
}

export async function mount(root) {
  const canHn = hasCap('view.individual');
  const cart = [];
  let found = [];
  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'ประมาณราคาตามสิทธิ', desc: 'เลือกอุปกรณ์แล้วดูยอดที่เบิกได้และส่วนเกินตามสิทธิการรักษา',
    actions: html`<a class="btn" href="#/inst">← แดชบอร์ด</a><a class="btn" href="#/inst/table">ตารางอ้างอิงราคา</a>` })}
    <div class="card">
      <div class="filters">
        ${canHn ? html`<form id="c-hnform" class="filters"><div class="field"><label for="c-hn">HN (ใช้ตรวจสอบสิทธิ ไม่แสดงซ้ำ)</label><input id="c-hn" type="text" maxlength="20" autocomplete="off"></div>
          <button class="btn" type="submit" id="c-hnbtn">ตรวจสอบสิทธิ</button></form>` : ''}
        <div class="field"><label for="c-right">สิทธิ์การรักษา</label><select id="c-right">${INST_RIGHTS.map((k) => html`<option value="${k}">${INST_RIGHT_LABELS[k]}</option>`)}</select></div>
      </div>
      <p class="muted" id="c-msg" role="status" aria-live="polite"></p>
    </div>
    <div class="card">
      <form id="c-sform" class="filters"><div class="field"><label for="c-kw">ค้นหาอุปกรณ์ (รหัสหรือชื่อ)</label><input id="c-kw" type="search" maxlength="100" autocomplete="off"></div>
        <button class="btn btn-primary" type="submit" id="c-sbtn">ค้นหา</button></form>
      <div id="c-found"></div>
    </div>
    <div class="card"><h2>รายการที่เลือก</h2><div id="c-cart"></div>
      <button class="btn" type="button" id="c-clear">ล้างข้อมูล</button></div>`.toString();
  const $ = (id) => root.querySelector(id);
  const rightEl = $('#c-right'), msgEl = $('#c-msg'), foundEl = $('#c-found'), cartEl = $('#c-cart');
  const drawCart = () => { cartEl.innerHTML = instCartHtml(cart, rightEl.value).toString(); };
  drawCart();

  rightEl.addEventListener('change', drawCart);
  $('#c-hnform')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const hnEl = $('#c-hn'), btn = $('#c-hnbtn');
    const hn = hnEl.value.trim();
    if (!hn) return;
    btn.disabled = true;
    msgEl.textContent = 'กำลังตรวจสอบสิทธิ...';
    try {
      const { right } = await api('inst.right', { hn });
      if (INST_RIGHTS.includes(right)) { rightEl.value = right; msgEl.textContent = 'ตรวจพบสิทธิ์: ' + INST_RIGHT_LABELS[right]; drawCart(); }
      else msgEl.textContent = 'ไม่พบสิทธิ์ของ HN นี้ กรุณาเลือกสิทธิ์เอง';
    } catch (err) {
      msgEl.textContent = (err && err.message) || 'ตรวจสอบสิทธิ์ไม่สำเร็จ';
    } finally { btn.disabled = false; }
  });

  let seq = 0;
  $('#c-sform').addEventListener('submit', async (e) => {
    e.preventDefault();
    const kw = $('#c-kw').value.trim();
    if (!kw) return;
    const mine = ++seq, btn = $('#c-sbtn');
    btn.disabled = true;
    try {
      const data = await api('inst.search', { keyword: kw });
      if (mine !== seq) return;
      found = Array.isArray(data?.rows) ? data.rows : [];
      foundEl.innerHTML = found.length
        ? html`<div class="table-wrap"><table><thead><tr><th>รหัส</th><th>ชื่ออุปกรณ์</th><th class="num">ราคาต้นทุน</th><th></th></tr></thead><tbody>${instSearchRowsHtml(found)}</tbody></table></div>`.toString()
        : html`<p class="muted">ไม่พบข้อมูล</p>`.toString();
    } catch (err) {
      if (mine !== seq) return;
      foundEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'ค้นหาไม่สำเร็จ'}</div>`.toString();
    } finally { btn.disabled = false; }
  });
  foundEl.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-add]');
    const it = b && found[Number(b.dataset.add)];
    if (!it) return;
    cart.push({ ...it, qty: 1 });
    $('#c-kw').value = ''; found = []; foundEl.innerHTML = '';
    drawCart();
  });
  cartEl.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-rm]');
    if (!b) return;
    cart.splice(Number(b.dataset.rm), 1);
    drawCart();
  });
  cartEl.addEventListener('change', (e) => {
    const i = e.target.dataset?.qty;
    if (i === undefined) return;
    const q = Math.floor(Number(e.target.value));
    if (q >= 1 && cart[Number(i)]) cart[Number(i)].qty = q;
    drawCart();
  });
  $('#c-clear').addEventListener('click', () => {
    const hn = $('#c-hn'); if (hn) hn.value = '';
    $('#c-kw').value = ''; rightEl.selectedIndex = 0; msgEl.textContent = '';
    found = []; foundEl.innerHTML = ''; cart.length = 0;
    drawCart();
  });
}
