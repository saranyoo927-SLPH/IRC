import { html, raw } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtBaht, fmtDateBE } from '../format.js';
import { getSession, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { openModal } from '../ui/modal.js';
import { loginBox, noteBox as note } from '../dmis/view-util.js';
import { workbookToModel } from '../dmis/xlsx-model.js';
import { parseRep } from '../dmis/rep-parse.js';
import { runImport, checkFiles, MAX_FILE_BYTES } from '../dmis/import-run.js';
import { createStatusCard } from '../dmis/import-status.js';
import { pageHead } from '../ui/page.js';

const READ_OPTS = { type: 'array', sheets: ['Summary', 'Individual', 'DENY CODE'] };
const msgOf = (e, fallback) => (e && e.message) || fallback;
const dash = (v) => (v === null || v === undefined || v === '' ? '-' : v);

function parseFile(XLSX, buf) {
  try {
    return { model: workbookToModel(XLSX, XLSX.read(buf, READ_OPTS)) };
  } catch {
    return { result: { ok: false, error: 'อ่านไฟล์ไม่ได้ ไฟล์อาจเสียหรือไม่ใช่ไฟล์ .xlsx' } };
  }
}

function checkTable(rows, confirmed) {
  const body = rows.map((r, i) => html`<tr>
    <td>${r.name}</td><td>${dash(r.fund)}</td><td>${dash(r.repNo)}</td><td>${r.repDate ? fmtDateBE(r.repDate) : '-'}</td>
    <td class="num">${r.repNo ? fmtNum(r.rows) : '-'}</td><td class="num">${r.repNo ? fmtBaht(r.claim) : '-'}</td>
    <td class="num">${r.repNo ? fmtBaht(r.pay) : '-'}</td><td class="num">${r.repNo ? fmtBaht(r.deny) : '-'}</td>
    <td><span class="badge ${r.verdict === 'ผิดรูปแบบ' ? 'badge-error' : r.importable ? 'badge-ok' : 'badge-muted'}">${r.verdict}</span>
      ${r.message ? html`<div class="muted">${r.message}</div>` : ''}
      ${r.warnings.map((w) => html`<div class="imp-warn">${w}</div>`)}
      ${r.needsConfirm && r.importable ? html`<label><input type="checkbox" class="imp-confirm" data-i="${i}" ${confirmed.has(r.name) ? raw('checked') : ''}> ยืนยันนำเข้าทั้งที่ยอดไม่ตรง</label>` : ''}</td></tr>`);
  return html`<div class="table-wrap"><table><thead><tr><th>ไฟล์</th><th>กองทุน</th><th>เลข REP</th><th>วันที่ REP</th><th class="num">แถว</th>
    <th class="num">เรียกเก็บ</th><th class="num">ชดเชย</th><th class="num">ไม่ชดเชย</th><th>ผลตรวจ</th></tr></thead><tbody>${body}</tbody></table></div>`.toString();
}

// failed: REPs whose import stopped on this page; the backend may still call them live for a few minutes.
function historyHtml(data, isAdmin, failed) {
  const del = (rep) => (isAdmin && rep ? html`<button type="button" class="btn imp-del" data-rep="${rep}">ลบ REP</button>` : '');
  // The backend lists only REPs still in the system; an older one also sends unfinished imports.
  const rows = (data.imports || []).filter((r) => r.result === 'ok').map((r) => html`<tr><td>${r.started_at ? fmtDateBE(r.started_at.slice(0, 10)) : '-'}</td><td>${dash(r.username)}</td>
    <td>${dash(r.fund)}</td><td>${dash(r.rep_no)}</td><td>${dash(r.files)}</td><td class="num">${fmtNum(r.row_count)}</td><td>${del(r.rep_no)}</td></tr>`);
  const stale = (data.stale || []).map((r) => {
    const live = r.live === true && !failed.has(r.rep_no);
    return html`<tr><td>${dash(r.fund)}</td><td>${dash(r.rep_no)}</td><td>${r.imported_at ? fmtDateBE(r.imported_at.slice(0, 10)) : '-'}</td><td>${dash(r.imported_by)}</td>
      <td><span class="badge ${live ? 'badge-muted' : 'badge-error'}">${live ? 'กำลังนำเข้า' : 'หยุดกลางทาง'}</span></td><td>${live ? '' : del(r.rep_no)}</td></tr>`;
  });
  return html`${stale.length ? html`<h2>REP ที่ยังนำเข้าไม่ครบ</h2><p class="muted">ยังไม่ถูกนับในรายงาน ถ้าหยุดกลางทาง ให้นำเข้าไฟล์เดิมซ้ำ ระบบล้างของค้างให้เอง ไม่ต้องลบก่อน</p>
      <div class="table-wrap"><table><thead><tr><th>กองทุน</th><th>เลข REP</th><th>เริ่มเมื่อ</th><th>ผู้นำเข้า</th><th>สถานะ</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>${stale}</tbody></table></div>` : ''}
    <h2>ประวัติการนำเข้า</h2>
    ${rows.length ? html`<div class="table-wrap"><table><thead><tr><th>วันที่</th><th>ผู้นำเข้า</th><th>กองทุน</th><th>เลข REP</th><th>ไฟล์</th><th class="num">แถว</th><th><span class="sr-only">จัดการ</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : html`<p class="muted">ยังไม่มีข้อมูล</p>`}`.toString();
}

// The files that went in; the status card names the others.
export function summaryHtml(results, isAdmin) {
  return html`<h2>สรุปผลการนำเข้า</h2><ul>${results.map((r) => (r.recovered
      ? html`<li><strong>${r.repNo}</strong> · <span class="badge badge-ok">นำเข้าแล้ว</span> ระบบยืนยันว่านำเข้า REP นี้สำเร็จ แต่ไม่ได้รับสรุปงานติดตาม</li>`
      : html`<li><strong>${r.repNo}</strong> · <span class="badge badge-ok">นำเข้าแล้ว</span> ${fmtNum(r.rowCount)} แถว · งานติดตามใหม่ ${fmtNum(r.cases.opened)} · ได้ชดเชยแล้ว ${fmtNum(r.cases.paid)}
        ${isAdmin && r.capacityWarn ? html`<div class="imp-warn">พื้นที่เก็บข้อมูลใกล้เต็ม ควรแยกข้อมูลปีงบเก่าไปไฟล์อื่น</div>` : ''}</li>`))}</ul>`.toString();
}

export async function mount(root) {
  if (!getSession()) { root.innerHTML = loginBox('#/dmis/import'); return; }
  if (!hasCap('dmis.import')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const isAdmin = hasCap('admin');
  root.innerHTML = html`${pageHead({ eyebrow: 'Seamless For DMIS', title: 'นำเข้าไฟล์ REP' })}
    <div class="card">
      <div id="i-drop" class="imp-drop" tabindex="0" role="button" aria-label="ลากไฟล์ REP มาวางที่นี่ หรือกดเพื่อเลือกไฟล์">
        <p>ลากไฟล์ REP (.xlsx) มาวางที่นี่ หรือ</p>
        <label class="btn btn-primary" for="i-file">เลือกไฟล์</label>
        <input id="i-file" type="file" accept=".xlsx" multiple class="sr-only">
        <p class="muted">ไฟล์ละไม่เกิน 25 MB ระบบอ่านไฟล์ในเบราว์เซอร์แล้วส่งเป็นชุด ชุดละไม่เกิน 500 แถว</p>
      </div>
      <p id="i-msg" class="muted" aria-live="polite"></p>
      <div id="i-check"></div>
      <div id="i-act" hidden><button type="button" class="btn btn-primary" id="i-go"></button></div>
      <div id="i-sum"></div>
    </div>
    <div class="card" id="i-stat" hidden></div>
    <div class="card" id="i-hist" aria-busy="true"><p class="muted">กำลังโหลด...</p></div>`.toString();
  const $ = (s) => root.querySelector(s);
  const msgEl = $('#i-msg'), checkEl = $('#i-check'), actEl = $('#i-act'), goBtn = $('#i-go'),
    sumEl = $('#i-sum'), histEl = $('#i-hist'), fileEl = $('#i-file'), dropEl = $('#i-drop');

  const status = createStatusCard($('#i-stat'));

  const st = { entries: [], rows: [], confirmed: new Set(), failed: new Set(), busy: false };
  const readyRows = () => st.rows.filter((r) => r.importable && (!r.needsConfirm || st.confirmed.has(r.name)));
  const refreshAct = () => {
    const n = readyRows().length;
    actEl.hidden = !st.rows.length;
    goBtn.textContent = `นำเข้า ${fmtNum(n)} REP`;
    goBtn.disabled = st.busy || n === 0;
  };
  const renderCheck = () => {
    checkEl.innerHTML = checkTable(st.rows, st.confirmed);
    checkEl.querySelectorAll('.imp-confirm').forEach((cb) => cb.addEventListener('change', () => {
      const name = st.rows[Number(cb.dataset.i)].name;
      if (cb.checked) st.confirmed.add(name); else st.confirmed.delete(name);
      refreshAct();
    }));
    refreshAct();
  };

  async function loadHistory() {
    try {
      histEl.innerHTML = historyHtml(await api('dmis.imports.list'), isAdmin, st.failed);
      histEl.querySelectorAll('.imp-del').forEach((b) => b.addEventListener('click', () => confirmDelete(b.dataset.rep)));
    } catch (e) {
      histEl.innerHTML = note(msgOf(e, 'โหลดประวัติการนำเข้าไม่สำเร็จ'));
    }
    histEl.removeAttribute('aria-busy');
  }

  function confirmDelete(repNo) {
    openModal({
      title: 'ลบ REP',
      bodyHtml: html`<p>การลบจะเอาข้อมูลรายการและยอดของ REP นี้ออกทั้งหมด และคำนวณงานติดตามใหม่ พิมพ์เลข REP <strong>${repNo}</strong> เพื่อยืนยัน</p>
        <div class="field"><label for="d-rep">เลข REP</label><input id="d-rep" autocomplete="off"></div>
        <button type="button" class="btn btn-primary" id="d-go" disabled>ลบ REP</button>`.toString(),
      onMount(box, close) {
        const inp = box.querySelector('#d-rep'), go = box.querySelector('#d-go');
        inp.addEventListener('input', () => { go.disabled = inp.value.trim() !== repNo; });
        go.addEventListener('click', async () => {
          if (inp.value.trim() !== repNo) return;
          go.disabled = true;
          try {
            await api('dmis.deleteRep', { repNo });
            toast('ลบ REP แล้ว', 'success');
            close();
            loadHistory();
          } catch (e) {
            toast(msgOf(e, 'ลบ REP ไม่สำเร็จ'), 'error');
            go.disabled = false;
          }
        });
      },
    });
  }

  async function handleFiles(list) {
    if (st.busy) return;
    const files = [...list];
    if (!files.length) return;
    sumEl.innerHTML = '';
    const XLSX = globalThis.XLSX;
    if (!XLSX) { msgEl.textContent = 'โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ตแล้วรีเฟรชหน้า'; return; }
    st.busy = true; st.confirmed.clear(); refreshAct();
    msgEl.textContent = 'กำลังอ่านไฟล์...';
    try {
      const entries = [];
      for (const f of files) {
        const e = { name: f.name, size: f.size, model: null, result: null };
        if (f.size <= MAX_FILE_BYTES) {
          const p = parseFile(XLSX, await f.arrayBuffer());
          e.model = p.model || null;
          e.result = p.result || (e.model ? parseRep(e.model, { hcode: null }) : null);
        }
        entries.push(e);
      }
      const checked = await checkFiles(api, entries);
      if (checked.error) msgEl.textContent = checked.error;
      st.entries = checked.entries;
      st.rows = checked.rows;
      if (msgEl.textContent === 'กำลังอ่านไฟล์...') msgEl.textContent = '';
      renderCheck();
      const bad = st.rows.filter((r) => r.verdict === 'ผิดรูปแบบ').length;
      if (bad && !checked.error) toast(`มี ${fmtNum(bad)} ไฟล์ที่นำเข้าไม่ได้ ดูสาเหตุในตารางผลตรวจ`, 'error');
    } finally {
      st.busy = false; refreshAct();
    }
  }

  async function startImport() {
    const ready = new Set(readyRows());
    if (!ready.size || st.busy) return;
    st.busy = true; refreshAct();
    sumEl.innerHTML = '';
    // The files going in, and those the check refused; duplicates and unconfirmed files are not part of this import.
    const todo = st.rows.map((row, i) => ({ row, entry: st.entries[i], go: ready.has(row) })).filter((x) => x.go || x.row.verdict === 'ผิดรูปแบบ');
    status.start(todo.map(({ row, go }) => ({ name: row.name, repNo: row.repNo, rows: row.rows, state: go ? 'queued' : 'failed', error: go ? '' : row.message })));
    const results = [];
    for (const [i, { row, entry, go }] of todo.entries()) {
      if (!go) continue;
      status.update(i, { state: 'sending' });
      try {
        const res = await runImport(api, entry.result, {
          fileName: entry.name,
          onProgress: ({ sent, total }) => status.update(i, { sent, state: sent >= total ? 'saving' : 'sending' }),
        });
        results.push(res);
        st.failed.delete(row.repNo);
        status.update(i, { state: 'done' });
      } catch (e) {
        st.failed.add(row.repNo);
        status.update(i, { state: 'failed', error: msgOf(e, 'นำเข้าไม่สำเร็จ') });
        toast(`นำเข้า ${row.repNo} ไม่สำเร็จ`, 'error');
      }
    }
    if (!status.finish()) toast(`นำเข้าสำเร็จครบ ${fmtNum(results.length)} ไฟล์`, 'success');
    if (results.length) sumEl.innerHTML = summaryHtml(results, isAdmin);
    const done = new Set(results.map((r) => r.repNo));
    st.rows = st.rows.map((r) => (done.has(r.repNo) ? { ...r, verdict: 'ซ้ำ', importable: false, message: 'นำเข้าแล้ว' } : r));
    st.busy = false;
    renderCheck();
    loadHistory();
  }

  fileEl.addEventListener('change', () => { handleFiles(fileEl.files); fileEl.value = ''; });
  dropEl.addEventListener('dragover', (e) => { e.preventDefault(); dropEl.classList.add('over'); });
  dropEl.addEventListener('dragleave', () => dropEl.classList.remove('over'));
  dropEl.addEventListener('drop', (e) => { e.preventDefault(); dropEl.classList.remove('over'); handleFiles(e.dataTransfer?.files || []); });
  dropEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileEl.click(); } });
  goBtn.addEventListener('click', startImport);
  loadHistory();
}
