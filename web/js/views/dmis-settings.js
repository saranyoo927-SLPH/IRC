import { html, raw } from '../html.js';
import { api, ApiError } from '../api.js';
import { fmtNum } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { skeletonRows } from '../auth-ui.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';

const FUND_FIELDS = ['code', 'name_th', 'description', 'icon', 'deadline_days', 'assignee', 'sort'];
const HCODE_RE = /^\d{5}$/;

const text = (v) => (v === null || v === undefined ? '' : String(v).trim());

// form: { code, name_th, description, icon, deadline_days, assignee, sort, active (boolean or 'Y'|'N') } -> params for dmis.settings.saveFund
export function fundFormToParams(form) {
  const p = {};
  for (const k of FUND_FIELDS) p[k] = text(form[k]);
  p.active = form.active === true || form.active === 'Y' ? 'Y' : 'N';
  return p;
}

// Mirrors dmisSettingsParseFund_ (gas/src/DmisSettings.js): same rules, same Thai messages; null when valid.
export function validateFundParams(p) {
  const code = text(p.code);
  if (!/^[A-Z]{2,8}$/.test(code)) return 'รหัสกองทุนต้องเป็นตัวอักษรภาษาอังกฤษพิมพ์ใหญ่ 2–8 ตัว';
  const name = text(p.name_th);
  if (!name || name.length > 80) return 'ชื่อกองทุนต้องมี 1–80 ตัวอักษร';
  if (text(p.description).length > 200) return 'คำอธิบายต้องไม่เกิน 200 ตัวอักษร';
  if (!/^[a-z0-9-]{1,40}$/.test(text(p.icon))) return 'ชื่อไอคอนไม่ถูกต้อง';
  const active = p.active === true ? 'Y' : p.active === false ? 'N' : p.active;
  if (active !== 'Y' && active !== 'N') return 'สถานะการใช้งานไม่ถูกต้อง';
  const intBad = (v, min, max) => { const s = text(v); const n = /^\d{1,5}$/.test(s) ? Number(s) : -1; return n < min || n > max; };
  const days = text(p.deadline_days);
  if (days !== '' && intBad(days, 1, 3650)) return 'จำนวนวันส่งแก้ ต้องเป็นจำนวนเต็ม 1–3650';
  if (intBad(p.sort, 0, 9999)) return 'ลำดับ ต้องเป็นจำนวนเต็ม 0–9999';
  return null;
}

const errMsg = (e) => (e instanceof ApiError || e?.message ? e.message : 'บันทึกไม่สำเร็จ กรุณาลองใหม่');

function assigneeSelect(assignees, cur) {
  const known = (assignees || []).some((a) => a.username === cur);
  return html`<select data-f="assignee" aria-label="ผู้รับผิดชอบ"><option value="" ${cur ? '' : raw('selected')}>-</option>${cur && !known ? html`<option value="${cur}" selected>${cur}</option>` : ''}${(assignees || []).map((a) => html`<option value="${a.username}" ${a.username === cur ? raw('selected') : ''}>${a.displayName || a.username}</option>`)}</select>`;
}

function fundRow(f, assignees, isNew) {
  const v = (k) => (f[k] === undefined || f[k] === null ? '' : f[k]);
  return html`<tr class="fund-row" data-new="${isNew ? '1' : ''}">
    <td><input data-f="code" value="${v('code')}" maxlength="8" size="9" aria-label="รหัสกองทุน" ${isNew ? '' : raw('readonly')}></td>
    <td><input data-f="name_th" value="${v('name_th')}" maxlength="80" aria-label="ชื่อกองทุน"></td>
    <td><input data-f="description" value="${v('description')}" maxlength="200" aria-label="คำอธิบาย"></td>
    <td><input data-f="icon" value="${v('icon')}" maxlength="40" size="12" aria-label="ไอคอน"></td>
    <td><input data-f="deadline_days" value="${v('deadline_days')}" inputmode="numeric" maxlength="4" size="5" aria-label="ส่งแก้ได้ (วัน)"></td>
    <td>${assigneeSelect(assignees, text(f.assignee))}</td>
    <td><input data-f="sort" value="${v('sort')}" inputmode="numeric" maxlength="4" size="5" aria-label="ลำดับ"></td>
    <td><input type="checkbox" data-f="active" aria-label="เปิดใช้งาน" ${isNew || f.active === 'Y' ? raw('checked') : ''}></td>
    <td><button type="button" class="btn btn-primary fund-save">${isNew ? 'เพิ่ม' : 'บันทึก'}</button></td></tr>`;
}

function fundsHtml(funds, assignees) {
  const rows = (funds || []).map((f) => fundRow(f, assignees, false));
  return html`<div class="table-wrap"><table><thead><tr><th>รหัส</th><th>ชื่อ</th><th>คำอธิบาย</th><th>ไอคอน</th><th>ส่งแก้ได้ (วัน)</th><th>ผู้รับผิดชอบ</th><th>ลำดับ</th><th>ใช้งาน</th><th><span class="sr-only">บันทึก</span></th></tr></thead>
    <tbody>${rows}${fundRow({ sort: String((funds || []).length + 1), icon: 'folder' }, assignees, true)}</tbody></table></div>`.toString();
}

// f: { q, fix: '' | 'Y' | 'N' }. Like the checkbox, any flag but 'N' counts as fixable.
export function matchCode(c, f) {
  if (f.fix && (c.fixable === 'N' ? 'N' : 'Y') !== f.fix) return false;
  return `${text(c.code)} ${text(c.description)}`.toLowerCase().includes(text(f.q).toLowerCase());
}

const FIX_OPTIONS = [['', 'ทั้งหมด'], ['Y', 'แก้ได้'], ['N', 'แก้ไม่ได้']];

// The description is plain text: it comes only from the REP files, so nobody can change it here by accident.
function codesHtml(codes, f) {
  if (!(codes || []).length) return '<p class="muted">ยังไม่มีข้อมูล</p>';
  return html`<div class="filters filters-bar">
      <div class="field field-grow"><label for="s-code-q">ค้นหารหัส / คำอธิบาย</label><input id="s-code-q" type="search" maxlength="100" autocomplete="off" value="${f.q}"></div>
      <div class="field"><label for="s-code-fix">การแก้ไข</label><select id="s-code-fix">${FIX_OPTIONS.map(([v, label]) => html`<option value="${v}" ${v === f.fix ? raw('selected') : ''}>${label}</option>`)}</select></div>
      <p class="filters-hint muted" id="s-code-count" role="status"></p></div>
    <div class="table-wrap"><table><thead><tr><th>รหัส</th><th>คำอธิบาย</th><th>แก้ไขได้</th><th><span class="sr-only">บันทึก</span></th></tr></thead>
    <tbody>${codes.map((c) => html`<tr class="code-row" data-code="${c.code}"><td>${c.code}</td>
      <td class="code-desc">${text(c.description) || '-'}</td>
      <td><label><input type="checkbox" data-f="fixable" aria-label="รหัส ${c.code} แก้ไขได้" ${c.fixable === 'N' ? '' : raw('checked')}> แก้ไขได้</label></td>
      <td><button type="button" class="btn code-save">บันทึก</button></td></tr>`)}</tbody></table></div>`.toString();
}

function capacityHtml(s) {
  return html`<p>ใช้ไป ${fmtNum(s.cellCount)} จาก ${fmtNum(s.cellLimit)} เซลล์</p>${s.cellWarn ? html`<p class="badge badge-error" role="alert">ใกล้เต็มแล้ว ควรเริ่มย้ายเข้าระยะ 2</p>` : ''}`.toString();
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/dmis/settings'); return; }
  if (!hasCap('admin')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  root.innerHTML = html`${pageHead({ eyebrow: 'Seamless For DMIS', title: 'ตั้งค่า Seamless For DMIS' })}<div id="s-body" aria-busy="true">${skeletonRows(4)}</div>`.toString();
  const body = root.querySelector('#s-body');
  let assignees = [];
  let codes = [];
  const codeFilter = { q: '', fix: '' }; // kept across the reload after each save

  // Hides rows instead of redrawing them, so an unsaved edit in a row survives a search.
  function applyCodeFilter() {
    const countEl = body.querySelector('#s-code-count');
    if (!countEl) return;
    const keep = new Set(codes.filter((c) => matchCode(c, codeFilter)).map((c) => String(c.code)));
    body.querySelectorAll('.code-row').forEach((tr) => { tr.hidden = !keep.has(tr.dataset.code); });
    countEl.textContent = keep.size ? `แสดง ${fmtNum(keep.size)} จาก ${fmtNum(codes.length)} รหัส` : 'ไม่พบรหัสที่ตรงกับเงื่อนไข';
  }

  async function load() {
    let s;
    try { s = await api('dmis.settings.get', {}); } catch (e) {
      body.removeAttribute('aria-busy');
      body.innerHTML = note(errMsg(e));
      return;
    }
    body.removeAttribute('aria-busy');
    codes = s.codes || [];
    body.innerHTML = html`
      <section class="card"><h2>รหัสหน่วยบริการ</h2>
        <div class="field"><label for="s-hcode">รหัสหน่วยบริการ (5 หลัก)</label><input id="s-hcode" value="${s.hcode}" inputmode="numeric" maxlength="5" autocomplete="off"></div>
        <button type="button" class="btn btn-primary" id="s-hcode-save">บันทึก</button></section>
      <section class="card"><h2>กองทุน</h2>${raw(fundsHtml(s.funds, assignees))}</section>
      <section class="card"><h2>รหัสไม่ชดเชย</h2>${raw(codesHtml(codes, codeFilter))}</section>
      <section class="card"><h2>ความจุข้อมูล</h2>${raw(capacityHtml(s))}</section>`.toString();
    applyCodeFilter();
  }

  async function save(btn, action, params) {
    btn.disabled = true;
    try {
      await api(action, params);
      toast('บันทึกเรียบร้อย', 'success');
      await load();
    } catch (e) {
      toast(errMsg(e), 'error');
      btn.disabled = false;
    }
  }

  const onCodeFilter = (e) => {
    if (e.target.id === 's-code-q') codeFilter.q = e.target.value;
    else if (e.target.id === 's-code-fix') codeFilter.fix = e.target.value;
    else return;
    applyCodeFilter();
  };
  body.addEventListener('input', onCodeFilter);
  body.addEventListener('change', onCodeFilter);

  body.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.id === 's-hcode-save') {
      const hcode = body.querySelector('#s-hcode').value.trim();
      if (!HCODE_RE.test(hcode)) { toast('รหัสหน่วยบริการต้องเป็นตัวเลข 5 หลัก', 'error'); return; }
      save(btn, 'dmis.settings.saveHcode', { hcode });
    } else if (btn.classList.contains('fund-save')) {
      const tr = btn.closest('tr');
      const form = {};
      tr.querySelectorAll('[data-f]').forEach((el) => { form[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; });
      const p = fundFormToParams(form);
      const bad = validateFundParams(p);
      if (bad) { toast(bad, 'error'); return; }
      save(btn, 'dmis.settings.saveFund', p);
    } else if (btn.classList.contains('code-save')) {
      const tr = btn.closest('tr');
      save(btn, 'dmis.settings.saveCode', {
        code: tr.dataset.code,
        // unchanged; only a backend older than this page still reads (and requires) it
        description: text(codes.find((c) => String(c.code) === tr.dataset.code)?.description),
        fixable: tr.querySelector('[data-f=fixable]').checked ? 'Y' : 'N',
      });
    }
  });

  // assignee list is optional (needs dmis.cases.edit); the page still works without it
  try { const list = await api('dmis.assignees', {}); assignees = Array.isArray(list) ? list : []; } catch { assignees = []; }
  await load();
}
