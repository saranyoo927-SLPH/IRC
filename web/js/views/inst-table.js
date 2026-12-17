import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum } from '../format.js';
import { pageHead } from '../ui/page.js';

export const instTableRowsHtml = (rows) => html`${(rows || []).map((r) => html`<tr><td>${r.code}</td><td>${r.name}</td><td>${r.cat}</td><td>${r.unit}</td>${['ofc', 'ucs', 'lgo', 'bkk', 'bmt', 'nhs', 'sss'].map((k) => html`<td class="num">${fmtNum(r[k])}</td>`)}</tr>`)}`;

export async function mount(root) {
  root.innerHTML = html`${pageHead({ eyebrow: 'เรียกเก็บ/ลูกหนี้', title: 'ตารางอ้างอิงราคา', desc: 'ราคาอุปกรณ์และอวัยวะเทียมตามสิทธิการรักษา',
    actions: html`<a class="btn" href="#/inst">← แดชบอร์ด</a><a class="btn" href="#/inst/calc">ประมาณราคาตามสิทธิ</a>` })}
    <div class="card">
      <form id="t-form" class="filters">
        <div class="field"><label for="t-code">รหัส ADP</label><input id="t-code" type="search" maxlength="30" autocomplete="off"></div>
        <div class="field"><label for="t-name">ชื่ออุปกรณ์</label><input id="t-name" type="search" maxlength="100" autocomplete="off"></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
      </form>
      <div id="t-list" aria-busy="true"><div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div><div class="skeleton" style="height:1.4rem;margin:.5rem 0"></div></div>
    </div>`.toString();
  const $ = (id) => root.querySelector(id);
  const listEl = $('#t-list'), form = $('#t-form'), submit = form.querySelector('button[type=submit]');
  let seq = 0;
  const load = async () => {
    const mine = ++seq;
    submit.disabled = true;
    listEl.setAttribute('aria-busy', 'true');
    const params = {};
    const code = $('#t-code').value.trim(), name = $('#t-name').value.trim();
    if (code) params.code = code;
    if (name) params.name = name;
    try {
      const data = await api('inst.table', params);
      if (mine !== seq) return;
      const rows = Array.isArray(data?.rows) ? data.rows : [];
      listEl.innerHTML = rows.length
        ? html`<div class="table-wrap"><table><thead><tr><th>รหัส</th><th>ชื่ออุปกรณ์</th><th>หมวด</th><th>หน่วย</th><th class="num">OFC</th><th class="num">UCS</th><th class="num">LGO</th><th class="num">BKK</th><th class="num">BMT</th><th class="num">NHS</th><th class="num">SSS</th></tr></thead><tbody>${instTableRowsHtml(rows)}</tbody></table></div>
          <p class="muted">แสดง ${fmtNum(rows.length)} รายการ</p>`.toString()
        : html`<p class="muted">${code || name ? 'ไม่พบข้อมูลตามเงื่อนไขที่เลือก' : 'ยังไม่มีข้อมูล'}</p>`.toString();
    } catch (err) {
      if (mine !== seq) return;
      listEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
    } finally {
      if (mine === seq) { submit.disabled = false; listEl.setAttribute('aria-busy', 'false'); }
    }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); load(); });
  load();
}
