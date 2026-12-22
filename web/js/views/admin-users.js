import { html } from '../html.js';
import { api } from '../api.js';
import { openModal } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { pageHead } from '../ui/page.js';
import { ROLES, roleLabel, adminGate, skeletonRows } from '../auth-ui.js';
import { validatePinInput, USERNAME_RE, normalizeUsername } from './login.js';

export const USERNAME_MESSAGE = 'ชื่อผู้ใช้ต้องขึ้นต้นด้วย a-z หรือ 0-9 และมีได้เฉพาะ a-z 0-9 . _ - ยาว 3–32 ตัว';
const MISMATCH = 'PIN ทั้งสองช่องไม่ตรงกัน';

export function validateUsernameInput(u) {
  return typeof u === 'string' && USERNAME_RE.test(u) ? null : USERNAME_MESSAGE;
}

// Builds admin.users.save params from the form's fields, or returns { error }.
// A new username is normalised the way the login box does it, so "Buakaew" is saved as "buakaew".
export function userSaveParams(f, existing) {
  const create = !existing;
  const username = create ? normalizeUsername(f.username) : existing.username;
  const displayName = String(f.displayName ?? '').trim();
  const badName = validateUsernameInput(username);
  if (badName) return { error: badName };
  if (!displayName) return { error: 'กรุณากรอกชื่อที่แสดง' };
  const params = { username, displayName, role: f.role, active: f.active };
  if (create) {
    const bad = validatePinInput(f.pin);
    if (bad) return { error: bad };
    params.pin = f.pin;
  }
  return { params };
}

function statusBadge(u) {
  if (u.locked) return html`<span class="badge badge-warn">ล็อกชั่วคราว</span>`;
  return u.active ? html`<span class="badge badge-ok">ใช้งาน</span>` : html`<span class="badge badge-muted">ปิดใช้งาน</span>`;
}

export function renderUsersTable(users) {
  if (!users || !users.length) return html`<p class="muted">ยังไม่มีข้อมูล</p>`;
  return html`<div class="table-wrap"><table>
    <thead><tr><th>ชื่อผู้ใช้</th><th>ชื่อที่แสดง</th><th>บทบาท</th><th>สถานะ</th><th>จัดการ</th></tr></thead>
    <tbody>${users.map((u) => html`<tr>
      <td>${u.username}</td><td>${u.displayName}</td><td>${roleLabel(u.role)}</td><td>${statusBadge(u)}</td>
      <td><button type="button" class="btn" data-act="edit" data-username="${u.username}">แก้ไข</button>
        <button type="button" class="btn" data-act="reset" data-username="${u.username}">รีเซ็ต PIN</button></td>
    </tr>`)}</tbody></table></div>`;
}

function userForm(u) {
  const create = !u;
  const v = u || { username: '', displayName: '', role: 'VIEWER', active: true };
  return html`<form id="u-form" novalidate>
    <div class="field"><label for="uf-user">ชื่อผู้ใช้</label>
      <input id="uf-user" name="username" value="${v.username}" ${create ? '' : html`readonly`} autocapitalize="none"></div>
    <div class="field"><label for="uf-name">ชื่อที่แสดง</label>
      <input id="uf-name" name="displayName" maxlength="100" value="${v.displayName}"></div>
    <div class="field"><label for="uf-role">บทบาท</label>
      <select id="uf-role" name="role">${ROLES.map((r) => html`<option value="${r}" ${r === v.role ? html`selected` : ''}>${roleLabel(r)}</option>`)}</select></div>
    <div class="field"><label><input type="checkbox" name="active" ${v.active ? html`checked` : ''}> ใช้งาน</label></div>
    ${create ? html`<div class="field"><label for="uf-pin">PIN เริ่มต้น</label>
      <input id="uf-pin" name="pin" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12"></div>` : ''}
    <p class="form-error" data-err role="alert" aria-live="polite"></p>
    <div class="modal-actions"><button type="button" class="btn" data-cancel>ยกเลิก</button>
      <button type="submit" class="btn btn-primary">บันทึก</button></div>
  </form>`;
}

function resetForm(username) {
  return html`<form id="r-form" novalidate>
    <p>ผู้ใช้: <strong>${username}</strong></p>
    <div class="field"><label for="rf-new">PIN ใหม่</label>
      <input id="rf-new" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12"></div>
    <div class="field"><label for="rf-cf">ยืนยัน PIN ใหม่</label>
      <input id="rf-cf" type="password" inputmode="numeric" autocomplete="new-password" maxlength="12"></div>
    <p class="form-error" data-err role="alert" aria-live="polite"></p>
    <div class="modal-actions"><button type="button" class="btn" data-cancel>ยกเลิก</button>
      <button type="submit" class="btn btn-primary">รีเซ็ต PIN</button></div>
  </form>`;
}

// Wires a modal form: runs `submit(form)` (returns error text or throws) with submit disabled while pending.
function wire(box, close, submit, done) {
  const form = box.querySelector('form');
  const errEl = box.querySelector('[data-err]');
  const btn = form.querySelector('[type=submit]');
  const clearPins = () => form.querySelectorAll('input[type=password]').forEach((i) => { i.value = ''; });
  box.querySelector('[data-cancel]').addEventListener('click', close);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    btn.disabled = true;
    try {
      const msg = await submit(form);
      if (msg) { if (msg === MISMATCH) clearPins(); errEl.textContent = msg; return; }
      close();
      await done();
    } catch (err) {
      clearPins();
      errEl.textContent = err.message || 'บันทึกไม่สำเร็จ';
    } finally {
      btn.disabled = false;
    }
  });
}

export async function mount(root) {
  if (!adminGate(root)) return;
  root.innerHTML = html`${pageHead({ eyebrow: 'ผู้ดูแลระบบ', title: 'จัดการผู้ใช้', actions: html`<button type="button" class="btn btn-primary" id="u-add">เพิ่มผู้ใช้</button>` })}
    <div class="card"><div id="u-list">${skeletonRows()}</div></div>`.toString();
  const listEl = root.querySelector('#u-list');
  let users = [];

  async function load() {
    try {
      users = (await api('admin.users.list')).users || [];
      listEl.innerHTML = renderUsersTable(users).toString();
    } catch (err) {
      listEl.innerHTML = html`<p class="form-error" role="alert">${err.message || 'โหลดข้อมูลไม่สำเร็จ'}</p>`.toString();
    }
  }

  function openUserModal(u) {
    const create = !u;
    openModal({
      title: create ? 'เพิ่มผู้ใช้' : 'แก้ไขผู้ใช้',
      bodyHtml: userForm(u).toString(),
      onMount: (box, close) => wire(box, close, async (form) => {
        const r = userSaveParams({
          username: create ? form.username.value : '',
          displayName: form.displayName.value,
          role: form.role.value,
          active: form.active.checked,
          pin: create ? form.pin.value : undefined,
        }, u);
        if (r.error) return r.error;
        await api('admin.users.save', r.params);
        return null;
      }, async () => { toast('บันทึกผู้ใช้เรียบร้อย'); await load(); }),
    });
  }

  function openResetModal(username) {
    openModal({
      title: 'รีเซ็ต PIN',
      bodyHtml: resetForm(username).toString(),
      onMount: (box, close) => wire(box, close, async (form) => {
        const [a, b] = form.querySelectorAll('input[type=password]');
        const bad = validatePinInput(a.value);
        if (bad) return bad;
        if (a.value !== b.value) return MISMATCH;
        await api('admin.users.resetPin', { username, newPin: a.value });
        return null;
      }, async () => { toast('รีเซ็ต PIN เรียบร้อย'); await load(); }),
    });
  }

  root.querySelector('#u-add').addEventListener('click', () => openUserModal(null));
  listEl.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-username]');
    if (!b) return;
    const username = b.dataset.username;
    if (b.dataset.act === 'edit') openUserModal(users.find((x) => x.username === username) || null);
    else openResetModal(username);
  });
  await load();
}
