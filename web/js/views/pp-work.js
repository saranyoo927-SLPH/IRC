import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE, monthLabelBE } from '../format.js';
import { getSession, getFy, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { openModal } from '../ui/modal.js';
import { skeletonRows } from '../auth-ui.js';
import { collectAllPages, loginBox, noteBox as note, pagerHtml } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { currentFyBE } from './home.js';
import { toCsv, downloadCsv } from '../pp/csv.js';
import { asOfText, ppEmptyText } from '../pp/model.js';
import { TYPE_LABEL, LEVEL_LABEL, STATE_LABEL, MANUAL_STATES, STATE_FILTER, verifyCheck, verifyLines, levelApplies, listParams,
  CSV_HEADERS, csvRows, csvFilename } from '../pp/work-model.js';

export const VERIFY_SAVED_TEXT = 'บันทึกแล้ว จะเห็นผลหลังซิงก์รอบถัดไป';
const NO_ASSIGNEE = '~none'; // select sentinel for "clear the assignee"
const LEVEL_CLASS = { critical: 'badge-error', high: 'badge-error', medium: 'badge-warn', low: 'badge-muted' };
const dash = (v) => (v === null || v === undefined || v === '' ? '—' : v);
const monthName = (k) => { const l = monthLabelBE(k); return l === '—' ? String(k || '—') : l; };
const typeName = (t) => TYPE_LABEL[t] || t || '—';
const opts = (pairs, sel) => pairs.map(([v, l]) => html`<option value="${v}" ${v === sel ? raw('selected') : ''}>${l}</option>`);

export function rowsHtml(rows, selectable) {
  const head = html`<tr>${selectable ? html`<th class="sel-col"><span class="sr-only">เลือก</span></th>` : ''}<th>ระดับ</th><th class="num">คะแนน</th><th>ประเภท</th><th>กองทุน</th><th>เดือน</th><th>บริการ</th>
    <th>ผู้รับบริการ</th><th class="num">ยอดเสี่ยง</th><th class="num">อายุ</th><th>สถานะติดตาม</th><th>ผู้รับผิดชอบ</th></tr>`;
  const body = rows.map((r) => {
    const open = !!r.level;
    const person = open ? [r.name, r.hn].filter(Boolean).join(' · ') : '';
    return html`<tr class="case-row" data-id="${r.id}">${selectable ? html`<td class="sel-col"><input type="checkbox" class="case-sel" data-id="${r.id}" aria-label="เลือกงาน"></td>` : ''}
      <td>${open ? html`<span class="badge ${LEVEL_CLASS[r.level] || 'badge-muted'}">${LEVEL_LABEL[r.level] || r.level}</span>` : '—'}</td><td class="num">${open ? fmtNum(r.score) : '—'}</td>
      <td>${typeName(r.type)}</td><td>${dash(r.fund)}</td><td>${monthName(r.month)}</td><td>${dash(r.service)}</td><td>${dash(person)}</td>
      <td class="num">${open ? fmtBaht(r.risk) : '—'}</td><td class="num">${open ? `${fmtNum(r.days)} วัน` : '—'}</td>
      <td>${r.open ? '' : html`<span class="badge badge-muted">${STATE_LABEL.CLOSED}</span> `}${STATE_LABEL[r.state] || dash(r.state)}${r.note ? html`<div class="muted case-note">${r.note}</div>` : ''}</td>
      <td>${dash(r.assignee)}</td></tr>`;
  });
  return html`<div class="table-wrap"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`.toString();
}

function verifyBoxHtml(d) {
  return html`<section class="card" id="v-box"><h3>ยืนยันยอด</h3>
    <p class="muted">เลือกแถว Statement แล้วระบุบริการและจำนวนที่ประกอบเป็นยอด PP(AI) ผลรวมต้องเท่ากับยอดนั้นพอดี</p>
    <div class="field"><label for="v-stm">แถว Statement</label><select id="v-stm"><option value="">เลือก…</option>${d.statements.map((s) => html`<option value="${s.id}">REP ${dash(s.rep)} · ${s.date ? fmtDateBE(s.date) : '—'} · PP(AI) ${fmtBaht(s.pp)}</option>`)}</select></div>
    <div class="table-wrap"><table><thead><tr><th class="sel-col"><span class="sr-only">เลือก</span></th><th>บริการ</th><th>วันที่</th><th class="num">มูลค่าตามสิทธิ</th><th class="num">จำนวน</th><th class="num">ยอด (บาท)</th></tr></thead>
    <tbody>${d.services.map((s) => html`<tr data-svc="${s.id}"><td class="sel-col"><input type="checkbox" data-v="on" aria-label="เลือกบริการ"></td><td>${dash(s.service)}</td><td>${s.date ? fmtDateBE(s.date) : '—'}</td>
      <td class="num">${s.expected === null || s.expected === undefined ? '—' : fmtBaht(s.expected)}</td>
      <td class="num"><input data-v="qty" type="number" min="1" step="1" value="1" inputmode="numeric" aria-label="จำนวน"></td>
      <td class="num"><input data-v="amt" type="number" min="0" step="0.01" inputmode="decimal" aria-label="ยอด"></td></tr>`)}</tbody></table></div>
    <p id="v-diff" class="muted" aria-live="polite"></p>
    <div class="field"><label for="v-note">หมายเหตุ</label><textarea id="v-note" rows="2" maxlength="500"></textarea></div>
    <button class="btn btn-primary" type="button" id="v-save" disabled>บันทึกการยืนยันยอด</button></section>`;
}

export function detailHtml(d, canEdit, assignees, canVerify) {
  const c = d.case;
  const editForm = canEdit && c.open ? html`<form id="h-form" class="filters">
      <div class="field"><label for="h-state">สถานะติดตาม</label><select id="h-state">${opts(MANUAL_STATES.map((s) => [s, STATE_LABEL[s]]), c.state)}</select></div>
      <div class="field"><label for="h-assignee">ผู้รับผิดชอบ</label><select id="h-assignee"><option value="">—</option>${c.assignee && !assignees.some((a) => a.username === c.assignee) ? html`<option value="${c.assignee}" selected>${c.assignee}</option>` : ''}${assignees.map((a) => html`<option value="${a.username}" ${a.username === c.assignee ? raw('selected') : ''}>${a.displayName || a.username}</option>`)}</select></div>
      <div class="field"><label for="h-note">หมายเหตุ</label><textarea id="h-note" maxlength="500" rows="2">${c.note || ''}</textarea></div>
      <button class="btn btn-primary" type="submit">บันทึก</button></form>` : '';
  const svcs = d.services.map((s) => html`<tr><td>${dash(s.service)}</td><td>${s.date ? fmtDateBE(s.date) : '—'}</td><td>${dash(s.fund)}</td><td>${dash([s.name, s.hn].filter(Boolean).join(' · '))}</td>
    <td class="num">${s.expected === null || s.expected === undefined ? '—' : fmtBaht(s.expected)}</td><td class="num">${fmtBaht(s.paid)}</td><td>${dash(s.status)}</td></tr>`);
  const stms = d.statements.map((s) => html`<tr><td>${dash(s.rep)}</td><td>${s.date ? fmtDateBE(s.date) : '—'}</td><td class="num">${fmtBaht(s.pp)}</td><td>${dash(s.status)}</td></tr>`);
  const hist = d.history.map((l) => html`<li>${dash(l.ts)} · ${dash(l.username)} · ${STATE_LABEL[l.from_state] || dash(l.from_state)} → ${STATE_LABEL[l.to_state] || dash(l.to_state)}${l.note ? html` · ${l.note}` : ''}</li>`);
  const rel = d.related.map((r) => html`<li>${typeName(r.exc_type)} · ${STATE_LABEL[r.manual_state] || dash(r.manual_state)}${r.open ? '' : ` (${STATE_LABEL.CLOSED})`}${r.note ? html` · ${r.note}` : ''}</li>`);
  return html`<p>${c.level ? html`<span class="badge ${LEVEL_CLASS[c.level] || 'badge-muted'}">${LEVEL_LABEL[c.level] || c.level}</span> ` : ''}<strong>${typeName(c.type)}</strong> · ${dash(c.fund)} · ${monthName(c.month)} · ${dash(c.service)}
      ${c.open ? '' : html` · <span class="badge badge-muted">${STATE_LABEL.CLOSED}</span>`}</p>
    ${c.level ? html`<p><strong>เหตุผล</strong> ${dash(c.reason)}</p><p><strong>คำแนะนำ</strong> ${dash(c.recommendation)}</p>` : html`<p class="muted">งานนี้ปิดจากข้อมูลต้นทางแล้ว จึงไม่มีรายละเอียดจากรอบซิงก์ล่าสุด</p>`}
    ${editForm}
    <h3>บริการที่เกี่ยวข้อง</h3>${svcs.length ? html`<div class="table-wrap"><table><thead><tr><th>บริการ</th><th>วันที่</th><th>กองทุน</th><th>ผู้รับบริการ</th><th class="num">มูลค่าตามสิทธิ</th><th class="num">PP(AI) ที่ได้รับ</th><th>สถานะ</th></tr></thead><tbody>${svcs}</tbody></table></div>` : html`<p class="muted">ไม่มีข้อมูล</p>`}
    <h3>แถว Statement ที่เกี่ยวข้อง</h3>${stms.length ? html`<div class="table-wrap"><table><thead><tr><th>REP</th><th>วันที่</th><th class="num">PP(AI)</th><th>สถานะ</th></tr></thead><tbody>${stms}</tbody></table></div>` : html`<p class="muted">ไม่มีข้อมูล</p>`}
    ${canVerify && d.statements.length ? verifyBoxHtml(d) : ''}
    <h3>ประวัติ</h3>${hist.length ? html`<ul>${hist}</ul>` : html`<p class="muted">ยังไม่มีประวัติ</p>`}
    <h3>งานอื่นที่ใช้บริการเดียวกัน</h3>${rel.length ? html`<ul>${rel}</ul>` : html`<p class="muted">ไม่มี</p>`}`.toString();
}

const askReason = (onOk) => openModal({ title: 'เหตุผลที่ไม่ดำเนินการ', bodyHtml: html`<form id="r-form"><div class="field"><label for="r-note">หมายเหตุ (จำเป็น)</label>
  <textarea id="r-note" maxlength="500" rows="3"></textarea></div><button class="btn btn-primary" type="submit">ยืนยัน</button></form>`.toString(),
onMount: (box, close) => {
  box.querySelector('#r-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const n = box.querySelector('#r-note').value.trim();
    if (!n) { toast('กรุณาระบุหมายเหตุ', 'error'); return; }
    close(); onOk(n);
  });
} });

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/pp/work'); return; }
  if (!hasCap('view.individual')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const canEdit = hasCap('pp.cases.edit'), canVerify = hasCap('pp.verify');
  const fy = getFy() ?? currentFyBE();

  const st = { f: { type: '', level: '', fund: '', month: '', state: 'open', assignee: '', mine: false }, page: 1, total: 0, pages: 1, rows: [], selected: new Set() };
  root.innerHTML = html`${pageHead({ eyebrow: 'PP Claim', title: `ศูนย์งานที่ต้องดำเนินการ · ปีงบ ${fy}`,
    desc: 'งานที่ต้องตามจากผลตรวจ Statement รายบริการ กรองแล้วเปิดแถวเพื่อดูรายละเอียดและติดตามงาน' })}
    <div class="card">
      <p id="w-asof" class="muted"></p>
      <form id="w-form" class="filters">
        <div class="field"><label for="w-type">ประเภท</label><select id="w-type"><option value="">ทั้งหมด</option>${opts(Object.entries(TYPE_LABEL))}</select></div>
        <div class="field"><label for="w-level">ระดับ</label><select id="w-level"><option value="">ทั้งหมด</option>${opts(Object.entries(LEVEL_LABEL))}</select></div>
        <div class="field"><label for="w-fund">กองทุน</label><select id="w-fund"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label for="w-month">เดือน</label><select id="w-month"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label for="w-state">สถานะติดตาม</label><select id="w-state">${opts(STATE_FILTER, 'open')}</select></div>
        <div class="field"><label for="w-assignee">ผู้รับผิดชอบ</label><select id="w-assignee"><option value="">ทั้งหมด</option></select></div>
        <div class="field"><label><input type="checkbox" id="w-mine"> งานของฉัน</label></div>
        <button class="btn btn-primary" type="submit">ค้นหา</button>
        <button class="btn" type="button" id="w-export">ส่งออก CSV</button>
      </form>
      <p id="w-levelnote" class="muted" hidden>งานที่ปิดจากข้อมูลต้นทางไม่มีระดับ จึงไม่ใช้ตัวกรองระดับ</p>
      <div id="w-bulk" class="filters" hidden>
        <select id="w-bstate" aria-label="เปลี่ยนสถานะ"><option value="">เปลี่ยนสถานะที่เลือกเป็น…</option>${opts(MANUAL_STATES.map((s) => [s, STATE_LABEL[s]]))}</select>
        <select id="w-bassign" aria-label="มอบหมาย"><option value="">มอบหมายที่เลือกให้…</option><option value="${NO_ASSIGNEE}">ไม่มีผู้รับผิดชอบ</option></select>
        <label class="sel-all"><input type="checkbox" id="w-selall"> เลือกทั้งหน้า</label>
        <span id="w-selcount" class="muted"></span>
      </div>
      <p id="w-total" class="muted" aria-live="polite"></p>
      <div id="w-list" aria-busy="true">${skeletonRows(5)}</div>
      <div id="w-pager"></div>
    </div>`.toString();
  const $ = (s) => root.querySelector(s);
  const listEl = $('#w-list'), pagerEl = $('#w-pager'), totalEl = $('#w-total'), exportBtn = $('#w-export'), bulkEl = $('#w-bulk');
  const form = $('#w-form'), submitBtn = form.querySelector('button[type=submit]');
  const sel = { type: $('#w-type'), level: $('#w-level'), fund: $('#w-fund'), month: $('#w-month'), state: $('#w-state'), assignee: $('#w-assignee'), mine: $('#w-mine') };
  let assignees = [], loadSeq = 0, loading = true, exporting = false, busy = false;

  const updateButtons = () => {
    const off = loading || exporting || busy;
    submitBtn.disabled = off; exportBtn.disabled = off;
    bulkEl.querySelectorAll('select,input').forEach((el) => { el.disabled = off; });
  };
  updateButtons();
  const syncLevel = () => { const on = levelApplies(sel.state.value); sel.level.disabled = !on; $('#w-levelnote').hidden = on; };
  const refreshSel = () => {
    $('#w-selcount').textContent = st.selected.size ? `เลือก ${fmtNum(st.selected.size)} งาน` : '';
    $('#w-selall').checked = st.rows.length > 0 && st.selected.size === st.rows.length;
    listEl.querySelectorAll('.case-sel').forEach((cb) => { cb.checked = st.selected.has(cb.dataset.id); });
  };
  const setFacet = (el, values, labeler) => {
    const cur = el.value;
    const list = [...new Set([...(values || []), ...(cur ? [cur] : [])])];
    el.innerHTML = html`<option value="">ทั้งหมด</option>${list.map((v) => html`<option value="${v}">${labeler(v)}</option>`)}`.toString();
    el.value = cur;
  };

  const load = async () => {
    const seq = ++loadSeq;
    loading = true; updateButtons();
    pagerEl.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    listEl.setAttribute('aria-busy', 'true');
    try {
      const data = await api('pp.work.list', { ...listParams(st.f, fy), page: st.page });
      if (seq !== loadSeq) return;
      $('#w-asof').textContent = asOfText(data.syncedAt, data.syncedBy);
      if (data.empty) {
        st.total = 0; st.rows = []; st.selected.clear(); totalEl.textContent = ''; pagerEl.innerHTML = ''; bulkEl.hidden = true;
        listEl.innerHTML = html`<p class="muted">${ppEmptyText(data.empty, fy)}</p>`.toString();
        loading = false; updateButtons(); listEl.removeAttribute('aria-busy');
        return;
      }
      st.total = data.total || 0; st.pages = data.pages || 1; st.rows = data.rows || []; st.selected.clear();
      if (st.page > st.pages) { st.page = st.pages; loading = false; return load(); }
      const fa = data.facets || {};
      setFacet(sel.fund, fa.funds, (v) => v); setFacet(sel.month, fa.months, monthName); setFacet(sel.assignee, fa.assignees, (v) => v);
      totalEl.textContent = `พบ ${fmtNum(st.total)} งาน`;
      listEl.innerHTML = st.rows.length ? rowsHtml(st.rows, canEdit) : '<p class="muted">ยังไม่มีงานตามเงื่อนไขนี้</p>';
      pagerEl.innerHTML = st.pages > 1 ? pagerHtml(st.page, st.pages) : '';
      bulkEl.hidden = !canEdit || !st.rows.length;
      refreshSel();
    } catch (err) {
      if (seq !== loadSeq) return;
      totalEl.textContent = '';
      listEl.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
      pagerEl.innerHTML = ''; bulkEl.hidden = true;
    }
    loading = false; updateButtons();
    listEl.removeAttribute('aria-busy');
  };

  sel.state.addEventListener('change', syncLevel);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (loading || exporting || busy) return;
    st.f = { type: sel.type.value, level: sel.level.value, fund: sel.fund.value, month: sel.month.value, state: sel.state.value, assignee: sel.assignee.value, mine: sel.mine.checked };
    st.page = 1; load();
  });
  pagerEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pg]');
    if (!b || b.disabled || loading || exporting || busy) return;
    st.page = Math.max(1, st.page + Number(b.dataset.pg)); load();
  });
  listEl.addEventListener('change', (e) => {
    const cb = e.target.closest?.('.case-sel');
    if (!cb) return;
    if (cb.checked) st.selected.add(cb.dataset.id); else st.selected.delete(cb.dataset.id);
    refreshSel();
  });
  $('#w-selall').addEventListener('change', (e) => {
    st.selected = new Set(e.target.checked ? st.rows.map((r) => r.id) : []);
    refreshSel();
  });

  const runBulk = async (edit) => {
    if (busy) return;
    if (!st.selected.size) { toast('กรุณาเลือกงานก่อน', 'error'); return; }
    busy = true; updateButtons();
    try {
      const res = await api('pp.work.bulkUpdate', { ids: [...st.selected], ...edit });
      toast(`เปลี่ยน ${fmtNum(res.updated || 0)} งาน`);
      busy = false; updateButtons();
      await load();
    } catch (err) { toast(err.message || 'บันทึกไม่สำเร็จ', 'error'); } finally { busy = false; updateButtons(); }
  };
  $('#w-bstate').addEventListener('change', (e) => {
    const s = e.target.value; e.target.value = '';
    if (!MANUAL_STATES.includes(s)) return;
    if (s === 'WONT_FIX') askReason((n) => runBulk({ state: s, note: n })); else runBulk({ state: s });
  });
  $('#w-bassign').addEventListener('change', (e) => {
    const v = e.target.value; e.target.value = '';
    if (v) runBulk({ assignee: v === NO_ASSIGNEE ? '' : v });
  });

  const wireVerify = (box, d, close) => {
    const vbox = box.querySelector('#v-box');
    if (!vbox) return;
    const stmSel = vbox.querySelector('#v-stm'), saveBtn = vbox.querySelector('#v-save'), diffEl = vbox.querySelector('#v-diff');
    const picks = () => [...vbox.querySelectorAll('tr[data-svc]')].map((tr) => ({ svcId: tr.dataset.svc, on: tr.querySelector('[data-v=on]').checked,
      qty: tr.querySelector('[data-v=qty]').value, amount: tr.querySelector('[data-v=amt]').value }));
    const stm = () => d.statements.find((s) => s.id === stmSel.value);
    const recheck = () => {
      const s = stm();
      if (!s) { diffEl.textContent = 'เลือกแถว Statement ก่อน'; saveBtn.disabled = true; return; }
      const v = verifyLines(picks());
      const chk = verifyCheck(v.alloc, s.pp);
      diffEl.textContent = chk.ok ? `ผลรวมเท่ากับ PP(AI) ${fmtBaht(s.pp)} พอดี` : `ผลต่างจาก PP(AI) ${fmtBaht(s.pp)}: ${chk.diff > 0 ? '+' : ''}${fmtBaht(chk.diff)}`;
      saveBtn.disabled = !(chk.ok && !v.invalid) || busy;
    };
    vbox.addEventListener('input', recheck); vbox.addEventListener('change', recheck);
    recheck();
    saveBtn.addEventListener('click', async () => {
      const s = stm();
      if (!s || busy) return;
      const v = verifyLines(picks());
      if (v.invalid || !verifyCheck(v.alloc, s.pp).ok) return;
      busy = true; saveBtn.disabled = true;
      try {
        await api('pp.verify.save', { fy, stmId: s.id, alloc: v.alloc, note: vbox.querySelector('#v-note').value.trim() });
        toast(VERIFY_SAVED_TEXT);
        close();
      } catch (err) { toast(err.message || 'บันทึกไม่สำเร็จ', 'error'); busy = false; recheck(); return; }
      busy = false;
    });
  };

  listEl.addEventListener('click', async (e) => {
    if (e.target.closest('.sel-col')) return;
    const tr = e.target.closest('.case-row');
    if (!tr || busy) return;
    const id = tr.dataset.id;
    let d;
    busy = true;
    try { d = await api('pp.work.get', { fy, id }); } catch (err) { toast(err.message || 'โหลดรายละเอียดไม่สำเร็จ', 'error'); return; } finally { busy = false; }
    openModal({ title: 'รายละเอียดงาน', bodyHtml: detailHtml(d, canEdit, assignees, canVerify), onMount: (box, close) => {
      wireVerify(box, d, close);
      const f = box.querySelector('#h-form');
      if (!f) return;
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const cur = d.case;
        const edit = {};
        const s = box.querySelector('#h-state').value, a = box.querySelector('#h-assignee').value, n = box.querySelector('#h-note').value.trim();
        if (s !== cur.state) edit.state = s;
        if (a !== (cur.assignee || '')) edit.assignee = a;
        if (n !== (cur.note || '')) edit.note = n;
        if (!Object.keys(edit).length) { toast('ไม่มีข้อมูลที่เปลี่ยน', 'error'); return; }
        const send = async (payload) => {
          const btn = f.querySelector('button'); btn.disabled = true;
          try { await api('pp.work.update', { id, ...payload }); close(); toast('บันทึกแล้ว'); await load(); } catch (err) { toast(err.message || 'บันทึกไม่สำเร็จ', 'error'); btn.disabled = false; }
        };
        if (s === 'WONT_FIX' && !(edit.note ?? cur.note)) askReason((note2) => send({ ...edit, note: note2 })); else send(edit);
      });
    } });
  });

  exportBtn.addEventListener('click', async () => {
    if (exporting || loading || busy) return;
    exporting = true; updateButtons();
    const snap = Object.freeze(listParams(st.f, fy));
    try {
      const { rows, masked } = await collectAllPages(api, 'pp.work.list', snap);
      await api('audit.export', { module: 'pp.work', rowCount: rows.length, masked }); // audit first: no file without a record
      downloadCsv(csvFilename(fy), toCsv(CSV_HEADERS, csvRows(rows)));
    } catch (err) { toast(err.message || 'ส่งออกไม่สำเร็จ', 'error'); } finally { exporting = false; updateButtons(); }
  });

  if (canEdit) {
    api('pp.work.assignees', {}).then((list) => {
      assignees = Array.isArray(list) ? list : [];
      $('#w-bassign').insertAdjacentHTML('beforeend', assignees.map((a) => html`<option value="${a.username}">${a.displayName || a.username}</option>`).join(''));
    }).catch(() => { /* assignment menu stays minimal */ });
  }
  syncLevel();
  load();
}
