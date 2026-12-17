import { html } from '../html.js';
import { api } from '../api.js';
import { pageHead } from '../ui/page.js';
import { fmtDateBE, fmtNum } from '../format.js';
import { roleLabel, adminGate, skeletonRows } from '../auth-ui.js';

const FIELDS = ['from', 'to', 'username'];
const DETAIL_MAX = 120;

// Accepts FormData or a plain object. The wire key is `auditAction` (the request's own `action` is the route).
export function auditQueryFromForm(form) {
  const get = (k) => {
    const v = typeof form.get === 'function' ? form.get(k) : form[k];
    return v === null || v === undefined ? '' : String(v).trim();
  };
  const out = {};
  for (const k of FIELDS) { const v = get(k); if (v) out[k] = v; }
  const a = get('auditAction') || get('action');
  if (a) out.auditAction = a;
  out.page = Math.max(1, Math.floor(Number(get('page'))) || 1);
  return out;
}

function hashFor(q) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) p.set(k, String(v));
  return '#/admin/audit?' + p.toString();
}

function truncate(s) {
  const t = String(s ?? '');
  return t.length > DETAIL_MAX ? t.slice(0, DETAIL_MAX) + '…' : t;
}

function table(rows) {
  if (!rows.length) return html`<p class="muted">ยังไม่มีข้อมูล</p>`;
  return html`<div class="table-wrap"><table>
    <thead><tr><th>เวลา</th><th>ผู้ใช้</th><th>บทบาท</th><th>การกระทำ</th><th>โมดูล</th><th>เป้าหมาย</th><th>รายละเอียด</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr>
      <td>${fmtDateBE(r.ts)} ${String(r.ts || '').slice(11, 16)}</td>
      <td>${r.username}</td><td>${roleLabel(r.role)}</td><td>${r.action}</td><td>${r.module}</td><td>${r.target}</td>
      <td title="${r.detail}">${truncate(r.detail)}</td>
    </tr>`)}</tbody></table></div>`;
}

export async function mount(root, { query = {} } = {}) {
  if (!adminGate(root)) return;
  const q = auditQueryFromForm({ ...query, auditAction: query.auditAction });
  root.innerHTML = html`${pageHead({ eyebrow: 'ผู้ดูแลระบบ', title: 'ประวัติการใช้งาน' })}
    <div class="card">
    <form id="a-form" class="filters">
      <div class="field"><label for="af-from">ตั้งแต่</label><input id="af-from" type="date" name="from" value="${q.from || ''}"></div>
      <div class="field"><label for="af-to">ถึง</label><input id="af-to" type="date" name="to" value="${q.to || ''}"></div>
      <div class="field"><label for="af-user">ชื่อผู้ใช้</label><input id="af-user" name="username" value="${q.username || ''}"></div>
      <div class="field"><label for="af-act">การกระทำ</label><input id="af-act" name="auditAction" value="${q.auditAction || ''}" placeholder="เช่น login.fail"></div>
      <button class="btn btn-primary" type="submit">ค้นหา</button>
    </form>
    <div id="a-list">${skeletonRows(6)}</div><div id="a-pager"></div></div>`.toString();
  root.querySelector('#a-form').addEventListener('submit', (e) => {
    e.preventDefault();
    globalThis.location.hash = hashFor(auditQueryFromForm(new FormData(e.target)));
  });
  const listEl = root.querySelector('#a-list');
  const pagerEl = root.querySelector('#a-pager');
  try {
    const d = await api('admin.audit.list', q);
    listEl.innerHTML = table(d.rows || []).toString();
    const size = d.pageSize || 100;
    const pages = Math.max(1, Math.ceil((d.total || 0) / size));
    const page = d.page || q.page;
    pagerEl.innerHTML = html`<div class="pager">
      <a class="btn" ${page > 1 ? html`href="${hashFor({ ...q, page: page - 1 })}"` : html`aria-disabled="true"`}>ก่อนหน้า</a>
      <span>หน้า ${fmtNum(page)} / ${fmtNum(pages)}</span>
      <a class="btn" ${page < pages ? html`href="${hashFor({ ...q, page: page + 1 })}"` : html`aria-disabled="true"`}>ถัดไป</a>
    </div>`.toString();
  } catch (err) {
    listEl.innerHTML = html`<p class="form-error" role="alert">${err.message || 'โหลดข้อมูลไม่สำเร็จ'}</p>`.toString();
  }
}
