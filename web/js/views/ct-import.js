import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtDateBE } from '../format.js';
import { pageHead } from '../ui/page.js';
import { readWorkbookModel } from '../ar/view-util.js';
import { parseCtModel } from '../ct/parse.js';

const ERRORS_SHOWN = 20;
const TYPE_ORDER = ['IP', 'OP'];

// The preview box from ct.import.preview's answer plus the parser's row errors.
export function ctPreviewHtml({ fileName, sheet, preview: p, errors }) {
  const types = TYPE_ORDER.filter((k) => p.byType && p.byType[k]).map((k) => {
    const t = p.byType[k];
    return html`<li>${k} ${fmtNum(t.n)} แถว ช่วง ${fmtDateBE(t.min)}–${fmtDateBE(t.max)} แทนที่แถวเดิม ${fmtNum(t.replaced)} แถว</li>`;
  });
  const unknown = (p.rights.unknown || []).map((u) => html`<li>${u.right_name} (${fmtNum(u.n)} แถว)</li>`);
  const missing = (p.costs.missing || []).map((u) => html`<li>${u.ct_order} (${fmtNum(u.n)} แถว)</li>`);
  const missingRows = (p.costs.missing || []).reduce((s, u) => s + (Number(u.n) || 0), 0);
  const shown = errors.slice(0, ERRORS_SHOWN);
  return html`<p>ไฟล์: ${fileName} (ชีต ${sheet})</p>
    <ul class="ct-pv">${types}
      ${p.legacy && p.legacy.n ? html`<li>ยอดชดเชยจากไฟล์เดิม ${fmtNum(p.legacy.n)} ราย</li>` : ''}
      ${p.rights.add ? html`<li>เพิ่มสิทธิเข้าตารางสิทธิ ${fmtNum(p.rights.add)} ชื่อ</li>` : ''}
      ${p.costs.add ? html`<li>เพิ่มต้นทุนเข้าตารางต้นทุน ${fmtNum(p.costs.add)} ชนิด</li>` : ''}
    </ul>
    ${(p.rights.conflicts || []).length ? html`<p class="ct-warn">⚠ ชื่อสิทธิที่ไฟล์ให้คู่ขัดกันเอง ไม่เพิ่มเข้าตาราง ${fmtNum(p.rights.conflicts.length)} ชื่อ: ${p.rights.conflicts.join(', ')}</p>` : ''}
    ${(p.costs.conflicts || []).length ? html`<p class="ct-warn">⚠ ชนิด CT ที่ต้นทุนในไฟล์ไม่ตรงกัน ไม่เติมเข้าตาราง ${fmtNum(p.costs.conflicts.length)} ชนิด: ${p.costs.conflicts.join(', ')}</p>` : ''}
    <p class="ct-warn">⚠ สิทธิที่ยังไม่มีในตาราง ${fmtNum(unknown.length)} ชื่อ</p>${unknown.length ? html`<ul>${unknown}</ul>` : ''}
    <p class="ct-warn">⚠ ชนิด CT ที่ยังไม่มีต้นทุน ${fmtNum(missing.length)} ชนิด${missing.length ? ` (${fmtNum(missingRows)} แถว)` : ''} ${missing.length ? html`<a href="#/ct/settings">ไปหน้าตั้งค่า</a>` : ''}</p>${missing.length ? html`<ul>${missing}</ul>` : ''}
    <p class="ct-warn">⚠ แถวที่อ่านไม่ได้ ${fmtNum(errors.length)} แถว (ไม่นำเข้า)</p>
    ${errors.length ? html`<p class="ct-warn" id="ci-err-warn">⚠ แถวที่มีข้อผิดพลาดจะไม่ถูกนำเข้า แต่แถวเดิมที่เก็บไว้ในประเภทและช่วงวันที่เดียวกันยังถูกแทนที่ ควรแก้ไฟล์แล้วนำเข้าใหม่ และอย่ากรองรายงาน HOSxP ตามสิทธิหรือตึกก่อนส่งออก</p>` : ''}
    ${shown.length ? html`<ul id="ci-errors">${shown.map((e) => html`<li>แถวที่ ${e.n}: ${e.msg}</li>`)}</ul>${errors.length > shown.length ? html`<p class="muted">และอีก ${fmtNum(errors.length - shown.length)} แถว</p>` : ''}` : ''}`.toString();
}

export async function mount(root) {
  root.innerHTML = html`${pageHead({ eyebrow: 'ระบบติดตาม CT Scan', title: 'นำเข้าข้อมูล CT', desc: 'ดึงรายงาน CT จาก HOSxP ตามวันที่ทำ CT แล้วนำเข้าที่นี่ (วางไฟล์ซ้ำได้ ระบบแทนที่แถวในช่วงวันที่เดียวกัน)' })}
    <div class="card">
      <div id="ci-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์ CT มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
        <p>ลากไฟล์มาวางที่นี่ หรือ</p>
        <label class="btn btn-primary" for="ci-file">เลือกไฟล์</label>
        <input id="ci-file" type="file" accept=".xlsx,.xls" class="sr-only">
        <p class="muted">รับทีละไฟล์ ระบบอ่านไฟล์ในเบราว์เซอร์ และไม่ส่งเลขบัตร ชื่อ หรืออายุไปที่ไหน</p>
      </div>
      <p id="ci-msg" role="alert"></p>
    </div>
    <div class="card" id="ci-box" hidden>
      <div id="ci-preview"></div>
      <div id="ci-actions"></div>
    </div>
    <div id="ci-result" aria-live="polite"></div>`.toString();
  const $ = (id) => root.querySelector('#' + id);
  const msgEl = $('ci-msg'), boxEl = $('ci-box'), prevEl = $('ci-preview'), actEl = $('ci-actions'), resEl = $('ci-result'), fileEl = $('ci-file'), dropEl = $('ci-drop');
  let pending = null; // { params, ... } the rows sent to preview, kept for commit
  let busy = false, seq = 0;

  const lock = (on) => { busy = on; root.querySelectorAll('#ci-commit, #ci-cancel').forEach((b) => { b.disabled = on; }); fileEl.disabled = on; dropEl.setAttribute('aria-disabled', String(on)); };
  const clear = () => { pending = null; boxEl.hidden = true; actEl.innerHTML = ''; prevEl.innerHTML = ''; };
  const say = (text) => { msgEl.textContent = text; msgEl.className = text ? 'error-box' : ''; };

  async function handle(file) {
    if (!file || busy) return;
    const my = ++seq;
    clear(); say(''); resEl.innerHTML = '';
    lock(true);
    try {
      const model = await readWorkbookModel(file);
      const r = parseCtModel(model);
      if (!r.ok) {
        say(`${r.error} ขาดหัวคอลัมน์: ${r.missing.join(', ')}`);
        return;
      }
      if (!r.rows.length) {
        say(r.errors.length ? `ไม่พบแถวข้อมูลที่นำเข้าได้ (แถวที่อ่านไม่ได้ ${fmtNum(r.errors.length)} แถว เช่น แถวที่ ${r.errors[0].n}: ${r.errors[0].msg})` : 'ไม่พบแถวข้อมูลที่นำเข้าได้');
        return;
      }
      const params = { fileName: file.name, sheet: r.sheet, rows: r.rows };
      const preview = await api('ct.import.preview', params);
      if (my !== seq) return;
      pending = params;
      prevEl.innerHTML = ctPreviewHtml({ fileName: file.name, sheet: r.sheet, preview, errors: r.errors });
      actEl.innerHTML = '<button class="btn btn-primary" type="button" id="ci-commit">นำเข้า</button> <button class="btn" type="button" id="ci-cancel">ยกเลิก</button>';
      boxEl.hidden = false;
    } catch (err) {
      say((err && err.message) || 'อ่านไฟล์ไม่สำเร็จ');
    } finally { lock(false); }
  }

  const syncButton = () => html`<button class="btn" type="button" id="ci-sync">ดึงเงินชดเชยล่าสุด</button>`;
  const runSync = async () => {
    if (busy) return;
    lock(true); say('');
    try {
      const d = await api('ct.sync', {});
      resEl.innerHTML = html`<div class="card"><p>ดึงเงินชดเชยแล้ว${d && Number.isFinite(d.episodes) ? ` (${fmtNum(d.episodes)} แอดมิท/ครั้งบริการ)` : ''}</p></div>`.toString();
    } catch (err) {
      resEl.querySelector('#ci-sync-msg').textContent = (err && err.message) || 'ดึงเงินชดเชยไม่สำเร็จ';
    } finally { lock(false); }
  };

  const commit = async () => {
    if (busy || !pending) return;
    lock(true); say('');
    try {
      const d = await api('ct.import.commit', pending);
      const n = Object.values(d.byType || {}).reduce((s, t) => s + (t.n || 0), 0);
      clear();
      const sync = d.sync || {};
      resEl.innerHTML = sync.ok === false
        ? html`<div class="card error-box" role="alert"><p>นำเข้าแล้ว แต่ดึงเงินชดเชยไม่สำเร็จ</p><p id="ci-sync-msg">${sync.message || ''}</p>${syncButton()}</div>`.toString()
        : html`<div class="card"><p>นำเข้าแล้ว ${fmtNum(n)} แถว${Number.isFinite(sync.episodes) ? ` และดึงเงินชดเชยแล้ว (${fmtNum(sync.episodes)} แอดมิท/ครั้งบริการ)` : ''}</p></div>`.toString();
      const sb = resEl.querySelector('#ci-sync');
      if (sb) sb.addEventListener('click', runSync);
    } catch (err) {
      say((err && err.message) || 'นำเข้าไม่สำเร็จ');
    } finally { lock(false); }
  };
  actEl.addEventListener('click', (e) => {
    if (e.target.closest('#ci-commit')) commit();
    else if (e.target.closest('#ci-cancel') && !busy) { clear(); say(''); }
  });
  fileEl.addEventListener('change', () => { const f = fileEl.files && fileEl.files[0]; fileEl.value = ''; handle(f); });
  dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('over'); });
  dropEl.addEventListener('dragleave', () => dropEl.classList.remove('over'));
  dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('over'); handle((e.dataTransfer?.files || [])[0]); });
}
