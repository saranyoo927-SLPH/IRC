import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht } from '../format.js';
import { getSession } from '../session.js';
import { toast } from '../ui/toast.js';
import { skeletonRows, adminGate } from '../auth-ui.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { normText } from '../ar/util.js';
import { parseMapping, parseRegister } from '../ar/migrate-parse.js';
import { runArImport, commitArImport } from '../ar/import-run.js';
import { workbookToModel } from '../dmis/xlsx-model.js';
import { AR_REGS, regTabsHtml, rightOwners } from '../ar/registers.js';
import { mappingGroups, pickMappingRows, mappingGroupsHtml } from '../ar/mapping-groups.js';
import { checkMapping, accountCheckHtml } from '../ar/account-check.js';
import { arRegOf, NO_ROWS_MSG, unmappedBannerHtml } from '../ar/view-util.js';
import { mountOpdMigrate } from './ar-opd-migrate.js';

const msgOf = (e, fallback) => (e && e.message) || fallback;
const MAX_LEGACY_BYTES = 60 * 1024 * 1024;
export const FIELDS = ['n', 'due', 'comp', 'net', 'received', 'outstanding'];
export const FIELD_LABEL = { n: 'ราย', due: 'ภาระหนี้', comp: 'ประมาณการชดเชย', net: 'ลูกหนี้รอชำระ', received: 'รับชำระลูกหนี้', outstanding: 'ลูกหนี้คงเหลือ' };
const TOLERANCE = 0.01;

// Sheet totals (by the sheet's group label) against the IRC byGroup rows -> one row per group, either side.
export function compareTotals(sheetTotals, byGroup, fields = FIELDS) {
  const sheet = sheetTotals || {};
  const irc = {};
  for (const g of byGroup || []) irc[g.group] = g;
  const groups = [...Object.keys(sheet), ...Object.keys(irc).filter((g) => !Object.hasOwn(sheet, g))];
  return groups.map((group) => {
    const s = Object.fromEntries(fields.map((f) => [f, Number(sheet[group]?.[f]) || 0]));
    const i = Object.fromEntries(fields.map((f) => [f, Number(irc[group]?.[f]) || 0]));
    const diff = Object.fromEntries(fields.map((f) => [f, Math.round((i[f] - s[f]) * 100) / 100]));
    return { group, sheet: s, irc: i, diff, mismatch: fields.some((f) => Math.abs(diff[f]) > TOLERANCE) };
  });
}

export function compareHtml(rows, fields = FIELDS) {
  const body = rows.map((r) => html`<tr class="${r.mismatch ? 'cmp-bad' : ''}"><th scope="row">${r.group || '(ไม่ระบุกลุ่ม)'}${r.mismatch ? html` <span class="badge badge-error">ไม่ตรง</span>` : ''}</th>
    ${fields.map((f) => html`<td class="num">${fmtBaht(r.sheet[f])}<br>${fmtBaht(r.irc[f])}${r.diff[f] ? html`<br><span class="imp-warn">${r.diff[f] > 0 ? '+' : ''}${fmtNum(r.diff[f])}</span>` : ''}</td>`)}</tr>`);
  return html`<p class="muted">แต่ละช่อง: บรรทัดบน = ยอดในชีต · บรรทัดกลาง = ยอดที่ IRIS คิด · บรรทัดล่าง = ผลต่าง</p><div class="table-wrap"><table><thead><tr><th>กลุ่ม</th>
    ${fields.map((f) => html`<th class="num">${FIELD_LABEL[f]}</th>`)}</tr></thead><tbody>${body}</tbody></table></div>`.toString();
}

export const migrateDoneMsg = (r) => `นำเข้าแล้ว${r && r.cases !== undefined ? ` ${fmtNum(r.cases)} ราย` : ''}${r && r.refs !== undefined ? `, ${fmtNum(r.refs)} งวด` : ''}`;

// Reads only the wanted sheets of a (large) legacy workbook: names first, then those sheets alone.
async function readSheets(file, wanted) {
  const XLSX = globalThis.XLSX;
  if (!XLSX) throw new Error('โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ตแล้วรีเฟรชหน้า');
  if (file.size > MAX_LEGACY_BYTES) throw new Error('ไฟล์ใหญ่เกิน 60 MB');
  try {
    const buf = await file.arrayBuffer();
    const names = XLSX.read(buf, { type: 'array', bookSheets: true }).SheetNames;
    const pick = names.filter((n) => wanted.includes(normText(n).toLowerCase()));
    return workbookToModel(XLSX, XLSX.read(buf, { type: 'array', sheets: pick }));
  } catch {
    throw new Error('อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ไฟล์ Excel');
  }
}

// The sections a register's settings page shows, and the right-name settings it keeps (OPD has no พ.ร.บ. right and no legacy source switch).
export const settingsSections = (rule) => (rule === 'OPD' ? ['mapping', 'migrate', 'rights'] : ['mapping', 'migrate', 'rights', 'source']);
export const rightFields = (rule) => (rule === 'OPD' ? ['cr_right'] : ['cr_right', 'prb_right']);

const field = (id, label, control) => html`<div class="field"><label for="${id}">${label}</label>${control}</div>`;
const mapRow = (r) => html`<tr><td><input class="mp-right" value="${r.right_name}" aria-label="ชื่อสิทธิ HOSxP"></td><td><input class="mp-group" value="${r.group}" aria-label="กลุ่ม"></td>
  <td><input class="mp-ar" value="${r.ar_account}" aria-label="บัญชีลูกหนี้"></td><td><input class="mp-rev" value="${r.rev_account}" aria-label="บัญชีรายได้"></td>
  <td><button type="button" class="btn mp-del" aria-label="ลบแถว">ลบ</button></td></tr>`;

export async function mount(root, { params = {} } = {}) {
  const reg = arRegOf(params.reg === undefined ? { reg: 'IPD' } : params); // #/ar/settings (no reg) is the IPD page
  if (!reg) { root.innerHTML = note('ไม่พบทะเบียนนี้'); return; }
  if (!getSession()) { root.innerHTML = loginBox(`#/ar/${reg}/settings`); return; }
  if (!adminGate(root)) return;
  const rule = AR_REGS[reg].rule, opd = rule === 'OPD';
  const sections = settingsSections(rule), rights = rightFields(rule);
  root.innerHTML = html`${pageHead({ eyebrow: 'ทะเบียนลูกหนี้ค่ารักษาพยาบาล', title: `ตั้งค่าทะเบียนลูกหนี้ ${AR_REGS[reg].short}` })}${regTabsHtml(reg, 'settings')}
    <div id="ar-unmapped"></div><div class="card" id="st-body" aria-busy="true">${skeletonRows(5)}</div>`.toString();
  const body = root.querySelector('#st-body');
  const bannerEl = root.querySelector('#ar-unmapped');
  let meta;
  try { meta = await api('ar.meta', { reg }); } catch (e) { body.innerHTML = note(msgOf(e, 'โหลดการตั้งค่าไม่สำเร็จ')); return; }
  body.removeAttribute('aria-busy');
  bannerEl.innerHTML = unmappedBannerHtml(meta);
  const s = meta.settings || {};
  body.innerHTML = html`
    <h2>1. จับคู่สิทธิ (MAPPING)</h2>
    <p class="muted">ต้องนำเข้า MAPPING (ขั้นที่ 1) ก่อนย้ายทะเบียนเดิม (ขั้นที่ 2) เพราะกลุ่มลูกหนี้ของ IRIS มาจากการจับคู่นี้</p>
    <div class="filters"><label class="btn" for="mp-file">นำเข้าจากไฟล์ทะเบียนเดิม</label><input id="mp-file" type="file" accept=".xlsx,.xls" class="sr-only">
      <button type="button" class="btn" id="mp-add">เพิ่มแถว</button><button type="button" class="btn btn-primary" id="mp-save">บันทึกการจับคู่</button></div>
    <p id="mp-msg" class="muted" aria-live="polite"></p>
    <div id="mp-groups" hidden></div>
    <div id="mp-check"></div>
    <div class="table-wrap"><table><thead><tr><th>ชื่อสิทธิ HOSxP</th><th>กลุ่ม</th><th>บัญชีลูกหนี้</th><th>บัญชีรายได้</th><th><span class="sr-only">ลบ</span></th></tr></thead><tbody id="mp-body"></tbody></table></div>
    <h2>2. ย้ายทะเบียนเดิม (ครั้งเดียว)</h2>
    ${opd ? html`<div id="om-root"></div>` : html`<p class="muted">ทำได้เมื่อทะเบียนยังไม่มีรายการ เลือกไฟล์ทะเบียนเดิม (ไม่เกิน 60 MB) ระบบอ่านเฉพาะแผ่น "ทะเบียนคุมลูกหนี้"</p>
    <div class="filters"><label class="btn" for="mg-file">เลือกไฟล์ทะเบียนเดิม</label><input id="mg-file" type="file" accept=".xlsx,.xls" class="sr-only">
      <button type="button" class="btn btn-primary" id="mg-check" disabled>ตรวจสอบ</button></div>
    <p id="mg-msg" class="muted" aria-live="polite"></p>
    <div id="mg-prog" hidden><progress id="mg-bar" max="100" value="0"></progress> <span id="mg-prog-t" aria-live="polite"></span></div>
    <div id="mg-cmp"></div>
    <div id="mg-act" hidden><label class="ar-check" id="mg-force-l" hidden><input type="checkbox" id="mg-force"> ยืนยันนำเข้าทั้งที่ยอดไม่ตรง</label>
      <button type="button" class="btn btn-primary" id="mg-go" disabled>นำเข้าทะเบียนเดิม</button> <button type="button" class="btn" id="mg-cancel">ยกเลิก</button></div>`}
    <h2>3. ${opd ? 'ชื่อสิทธิ CR' : 'ชื่อสิทธิ CR และ พ.ร.บ.'}</h2>
    <form id="rt-form" class="filters">${field('rt-cr', 'สิทธิ CR', html`<input id="rt-cr" value="${s.cr_right || ''}" maxlength="120" required>`)}
      ${rights.includes('prb_right') ? field('rt-prb', 'สิทธิ พ.ร.บ.', html`<input id="rt-prb" value="${s.prb_right || ''}" maxlength="120" required>`) : ''}<button type="submit" class="btn btn-primary">บันทึก</button></form>
    ${sections.includes('source') ? html`<h2>4. แหล่งข้อมูลหน้า "ลูกหนี้ IPD"</h2>
    <form id="src-form" class="filters"><label class="ar-check"><input type="radio" name="src" value="legacy" ${meta.source === 'irc' ? '' : raw('checked')}> ชีตเดิม (legacy)</label>
      <label class="ar-check"><input type="radio" name="src" value="irc" ${meta.source === 'irc' ? raw('checked') : ''}> ทะเบียนใน IRIS</label><button type="submit" class="btn btn-primary">บันทึก</button></form>` : ''}`.toString();
  const $ = (q) => body.querySelector(q);

  // ---- 1. mapping ----
  const mpBody = $('#mp-body'), mpMsg = $('#mp-msg'), mpCheck = $('#mp-check');
  const rowOf = (tr) => ({ right_name: tr.querySelector('.mp-right').value, group: tr.querySelector('.mp-group').value,
    ar_account: tr.querySelector('.mp-ar').value, rev_account: tr.querySelector('.mp-rev').value });
  const readRows = () => [...mpBody.querySelectorAll('tr')].map(rowOf).filter((r) => r.right_name.trim() || r.group.trim());
  // Account codes are checked against the MOPH chart as the table changes: a warning only, saving is never blocked.
  const recheck = () => {
    const trs = [...mpBody.querySelectorAll('tr')];
    const issues = checkMapping(trs.map(rowOf), rule);
    const byRow = new Map(issues.map((i) => [i.row - 1, i.warnings]));
    trs.forEach((tr, i) => {
      tr.classList.toggle('mp-warn', byRow.has(i));
      if (byRow.has(i)) tr.title = byRow.get(i).join('\n'); else tr.removeAttribute('title');
    });
    mpCheck.innerHTML = accountCheckHtml(issues).toString();
    return issues.length;
  };
  const checkNote = (n) => (n ? ` — รหัสบัญชีที่ควรตรวจ ${fmtNum(n)} แถว (ดูรายการเหนือตาราง)` : '');
  const setRows = (rows) => { mpBody.innerHTML = rows.map(mapRow).join(''); return recheck(); };
  setRows(meta.mapping || []);
  $('#mp-add').addEventListener('click', () => { mpBody.insertAdjacentHTML('beforeend', mapRow({ right_name: '', group: '', ar_account: '', rev_account: '' }).toString()); mpBody.lastElementChild.querySelector('input').focus(); });
  mpBody.addEventListener('click', (e) => { if (e.target.closest('.mp-del')) { e.target.closest('tr').remove(); recheck(); } });
  mpBody.addEventListener('change', recheck);
  $('#mp-save').addEventListener('click', async () => {
    try {
      const r = await api('ar.mapping.save', { reg, rows: readRows() });
      mpMsg.textContent = `บันทึกแล้ว ${fmtNum(r.rows)} แถว${checkNote(recheck())}`; toast('บันทึกการจับคู่แล้ว', 'success');
      api('ar.meta', { reg }).then((m) => { bannerEl.innerHTML = unmappedBannerHtml(m); }).catch(() => { /* the banner keeps its last count */ });
    } catch (e) { mpMsg.textContent = msgOf(e, 'บันทึกไม่สำเร็จ'); }
  });
  // An OPD register keeps only its own groups of the legacy file (the sheet lists every right of the hospital).
  const grpEl = $('#mp-groups');
  let pending = null; // { rows, owners } while the group chooser is open
  const closeGroups = () => { pending = null; grpEl.hidden = true; grpEl.innerHTML = ''; };
  const showRows = (rows, msg) => { mpMsg.textContent = msg + checkNote(setRows(rows)); };
  const dupNote = (res) => (res.duplicates || res.conflicts ? ` — พบชื่อสิทธิซ้ำ ${fmtNum(res.duplicates)} แถว (ค่าไม่ตรงกัน ${fmtNum(res.conflicts)} แถว) — ใช้แถวแรกตามที่ชีตเดิมใช้` : '');
  const droppedNote = (dropped) => {
    if (!dropped.length) return '';
    const names = dropped.slice(0, 5).map((d) => `${d.right_name} (${AR_REGS[d.reg] ? AR_REGS[d.reg].short : d.reg})`).join(', ');
    return ` — ตัดออก ${fmtNum(dropped.length)} สิทธิที่อยู่ในทะเบียนอื่นแล้ว: ${names}${dropped.length > 5 ? ` และอีก ${fmtNum(dropped.length - 5)} สิทธิ` : ''}`;
  };
  $('#mp-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    closeGroups();
    mpMsg.textContent = 'กำลังอ่านไฟล์...';
    try {
      const res = parseMapping(await readSheets(f, ['mapping']), { rule });
      if (res.error) { mpMsg.textContent = res.error; return; }
      if (!res.rows.length) { mpMsg.textContent = NO_ROWS_MSG; return; }
      if (!opd) { showRows(res.rows, `อ่านได้ ${fmtNum(res.rows.length)} แถว ตรวจแล้วกด "บันทึกการจับคู่"${dupNote(res)}`); return; }
      let owners = null;
      try { owners = rightOwners(await api('ar.mappings'), reg); } catch { owners = null; }
      const groups = mappingGroups(res.rows, owners, s.cr_right);
      pending = { rows: res.rows, owners };
      grpEl.innerHTML = mappingGroupsHtml(groups).toString(); grpEl.hidden = false;
      mpMsg.textContent = `อ่านได้ ${fmtNum(res.rows.length)} สิทธิ ใน ${fmtNum(groups.length)} กลุ่ม — ติ๊กกลุ่มของทะเบียนนี้ แล้วกด "ใช้กลุ่มที่เลือก"`
        + (owners ? '' : ' (อ่านรายชื่อสิทธิของทะเบียนอื่นไม่ได้ ระบบจะตรวจซ้ำตอนบันทึก)') + dupNote(res);
    } catch (err) { mpMsg.textContent = msgOf(err, 'อ่านไฟล์ไม่ได้'); }
  });
  grpEl.addEventListener('click', (e) => {
    if (!pending) return;
    if (e.target.closest('#mp-gcancel')) { closeGroups(); mpMsg.textContent = 'ยกเลิกแล้ว ตารางยังเป็นการจับคู่ที่บันทึกไว้'; return; }
    if (!e.target.closest('#mp-apply')) return;
    const picked = new Set([...grpEl.querySelectorAll('input[name="mp-g"]:checked')].map((x) => x.value));
    if (!picked.size) { mpMsg.textContent = 'ยังไม่ได้ติ๊กกลุ่ม'; return; }
    const out = pickMappingRows(pending.rows, picked, pending.owners, s.cr_right);
    closeGroups();
    showRows(out.rows, `ใช้ ${fmtNum(out.rows.length)} สิทธิ จาก ${fmtNum(picked.size)} กลุ่ม ตรวจแล้วกด "บันทึกการจับคู่"${droppedNote(out.dropped)}`);
  });

  // ---- 2. migrate ----
  function mountIpdMigrate() {
    const mgMsg = $('#mg-msg'), mgCheck = $('#mg-check'), mgGo = $('#mg-go'), mgAct = $('#mg-act'), mgForce = $('#mg-force'), mgForceL = $('#mg-force-l'), mgCmp = $('#mg-cmp');
    const prog = $('#mg-prog'), bar = $('#mg-bar'), progT = $('#mg-prog-t');
    const mg = { parsed: null, name: '', importId: null, mismatch: false, busy: false };
    const mgRefresh = () => {
      mgCheck.disabled = mg.busy || !mg.parsed || !!mg.importId;
      mgAct.hidden = !mg.importId;
      mgForceL.hidden = !mg.mismatch;
      mgGo.disabled = mg.busy || (mg.mismatch && !mgForce.checked);
    };
    const mgReset = () => { mg.importId = null; mg.mismatch = false; mgForce.checked = false; mgCmp.innerHTML = ''; };
    async function mgDrop() {
      if (!mg.importId) return;
      const importId = mg.importId; mgReset();
      try { await api('ar.import.cancel', { reg, importId }); } catch { /* stale stages are cleared by the backend */ }
    }
    $('#mg-file').addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f || mg.busy) return;
      mg.busy = true; mg.parsed = null; mgRefresh(); await mgDrop();
      mgMsg.textContent = 'กำลังอ่านไฟล์ (ไฟล์ใหญ่อาจใช้เวลาสักครู่)...';
      try {
        const res = parseRegister(await readSheets(f, ['ทะเบียนคุมลูกหนี้']), { crRight: s.cr_right, prbRight: s.prb_right });
        if (res.error) mgMsg.textContent = res.error;
        else if (!res.rows.length) mgMsg.textContent = NO_ROWS_MSG;
        else { mg.parsed = res; mg.name = f.name; mgMsg.textContent = `อ่านได้ ${fmtNum(res.rows.length)} แถว กด "ตรวจสอบ"`; }
      } catch (err) { mgMsg.textContent = msgOf(err, 'อ่านไฟล์ไม่ได้'); }
      mg.busy = false; mgRefresh();
    });
    mgCheck.addEventListener('click', async () => {
      if (mg.busy || !mg.parsed) return;
      if (!mg.parsed.rows.length) { mgMsg.textContent = NO_ROWS_MSG; return; }
      mg.busy = true; mgRefresh(); prog.hidden = false; mgMsg.textContent = 'กำลังส่งข้อมูลเพื่อตรวจสอบ...';
      try {
        const out = await runArImport(api, { reg, kind: 'MIGRATE', fileNames: [mg.name], rows: mg.parsed.rows }, {
          onProgress: ({ sent, total }) => { bar.value = Math.round((sent / total) * 100); progT.textContent = `${fmtNum(sent)} / ${fmtNum(total)} แถว`; },
        });
        const cmp = compareTotals(mg.parsed.sheetTotals, out.preview.byGroup);
        mg.importId = out.importId; mg.mismatch = cmp.some((r) => r.mismatch);
        mgCmp.innerHTML = compareHtml(cmp);
        mgMsg.textContent = mg.mismatch ? 'ยอดบางกลุ่มไม่ตรงกับชีต' : 'ยอดทุกกลุ่มตรงกับชีต';
      } catch (err) { mgMsg.textContent = msgOf(err, 'ตรวจไฟล์ไม่สำเร็จ'); }
      prog.hidden = true; mg.busy = false; mgRefresh();
    });
    mgForce.addEventListener('change', mgRefresh);
    mgGo.addEventListener('click', async () => {
      if (mg.busy || !mg.importId) return;
      mg.busy = true; mgRefresh(); mgMsg.textContent = 'กำลังนำเข้าทะเบียน...';
      try {
        const r = await commitArImport(api, { reg, importId: mg.importId });
        mgMsg.textContent = migrateDoneMsg(r);
        toast('ย้ายทะเบียนเดิมแล้ว', 'success');
        mgReset(); mg.parsed = null;
      } catch (err) { mgMsg.textContent = msgOf(err, 'นำเข้าไม่สำเร็จ'); }
      mg.busy = false; mgRefresh();
    });
    $('#mg-cancel').addEventListener('click', async () => { mg.busy = true; mgRefresh(); await mgDrop(); mg.busy = false; mgMsg.textContent = 'ยกเลิกแล้ว'; mgRefresh(); });
    mgRefresh();
  }
  if (opd) mountOpdMigrate($('#om-root'), { reg, s, compare: { compareTotals, compareHtml } });
  else mountIpdMigrate();

  // ---- 3 & 4. settings ----
  $('#rt-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cr_right = $('#rt-cr').value.trim(), prb_right = rights.includes('prb_right') ? $('#rt-prb').value.trim() : undefined;
    try {
      await api('ar.settings.save', prb_right === undefined ? { reg, cr_right } : { reg, cr_right, prb_right });
      s.cr_right = cr_right; if (prb_right !== undefined) s.prb_right = prb_right; toast('บันทึกแล้ว', 'success');
    } catch (err) { toast(msgOf(err, 'บันทึกไม่สำเร็จ'), 'error'); }
  });
  $('#src-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('ar.settings.save', { reg, source: body.querySelector('input[name=src]:checked').value });
      toast('บันทึกแล้ว', 'success');
    } catch (err) { toast(msgOf(err, 'บันทึกไม่สำเร็จ'), 'error'); }
  });
}
