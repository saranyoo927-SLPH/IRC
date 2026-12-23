import { html, raw } from '../html.js';
import { api, ApiError } from '../api.js';
import { fmtBaht, fmtNum } from '../format.js';
import { getFy, hasCap } from '../session.js';
import { toast } from '../ui/toast.js';
import { skeletonRows } from '../auth-ui.js';
import { noteBox as note } from '../dmis/view-util.js';
import { pageHead } from '../ui/page.js';
import { currentFyBE } from './home.js';
import { ppDateTimeBE } from '../pp/model.js';
import { parseSheetId, priceRowsValid, syncRowLabel, syncWarnings, syncSkippedTabs, ruleKindLabel, REF_SOURCE_LABEL, mergeSettings, createGuard, filesReady, FILES_NOT_READY_TEXT, ruleTotals } from '../pp/settings-model.js';

const SIDES = [['service', 'ไฟล์ทะเบียนบริการ'], ['statement', 'ไฟล์ Statement']];
const TAB_KIND = { service: 'ทะเบียนบริการ', statement: 'Statement', skip: 'ข้าม' };
const errMsg = (e) => (e instanceof ApiError || e?.message ? e.message : 'ทำรายการไม่สำเร็จ กรุณาลองใหม่');

// Page state (one page at a time; the app remounts on fy-changed).
let S = null;

const idLabel = (id) => id.slice(0, 6) + '…' + id.slice(-4);

function filesHtml() {
  const hints = S.data.neighborHints || [];
  return html`<div class="card"><h2>1. ไฟล์ต้นทาง</h2>
    ${hints.length ? html`<div class="card error-box" role="alert"><p>มีไฟล์ของปีงบข้างเคียงที่ยังไม่อยู่ในรายการของปีงบ ${S.fy}</p>
      ${hints.map((h, i) => html`<p>${h.side === 'service' ? 'ทะเบียนบริการ' : 'Statement'} จากปีงบ ${h.fy} · ${idLabel(h.id)} <button type="button" class="btn" data-act="hint" data-i="${i}">เพิ่มให้ปีงบนี้</button></p>`)}</div>` : ''}
    ${SIDES.map(([side, label]) => html`<h3>${label}</h3>
      ${S.files[side].length === 0 ? html`<p class="muted">ยังไม่มีไฟล์</p>` : html`<ul>${S.files[side].map((id, i) => html`<li>${idLabel(id)}
        <button type="button" class="btn" data-act="check" data-side="${side}" data-i="${i}">ตรวจไฟล์</button>
        <button type="button" class="btn" data-act="remove" data-side="${side}" data-i="${i}">เอาออก</button>
        ${S.checks[id] ? checkHtml(S.checks[id]) : ''}</li>`)}</ul>`}
      <p><input data-add="${side}" size="50" placeholder="วางลิงก์หรือรหัสไฟล์" aria-label="เพิ่ม${label}"> <button type="button" class="btn" data-act="add" data-side="${side}">เพิ่ม</button></p>`)}
    ${S.dirtyFiles ? html`<p class="muted" role="status">มีการแก้ไขรายการไฟล์ที่ยังไม่ได้บันทึก</p>` : ''}
    <p><button type="button" class="btn btn-primary" data-act="save-files">บันทึกไฟล์</button></p></div>`;
}

function checkHtml(c) {
  if (c.error) return html`<p class="muted" role="alert">${c.error}</p>`;
  return html`<div class="table-wrap"><table><caption>${c.title}</caption><thead><tr><th>แท็บ</th><th>ผล</th><th>จำนวนแถว</th></tr></thead>
    <tbody>${(c.tabs || []).map((t) => html`<tr><td>${t.title}</td><td>${TAB_KIND[t.kind] || t.kind}</td><td>${fmtNum(t.rows)}</td></tr>`)}</tbody></table></div>`;
}

function priceRowHtml(r, i) {
  const bad = (f) => S.priceErrors.find((e) => e.index === i && e.field === f);
  const cell = (f, label, extra = '') => html`<td><input data-f="${f}" data-i="${i}" value="${r[f] ?? ''}" aria-label="${label}" ${raw(extra)} ${bad(f) ? html`aria-invalid="true" title="${bad(f).message}"` : ''}></td>`;
  return html`<tr data-row="${i}"><td>${r.code ? html`<code>${r.code}</code>` : html`<span class="muted">ใหม่</span>`}</td>
    ${cell('category', 'หมวด')}${cell('name', 'ชื่อ')}${cell('rate', 'ราคา', 'inputmode="decimal" size="8"')}${cell('unit', 'หน่วย')}${cell('evidence', 'หลักฐาน')}
    <td><button type="button" class="btn" data-act="del-price" data-i="${i}" aria-label="ลบแถว">ลบ</button></td></tr>`;
}

function pricesHtml() {
  return html`<div class="card"><h2>2. ตารางราคา PPFS</h2>
    ${S.data.canCopyFrom && !S.prices.length ? html`<p><button type="button" class="btn btn-primary" data-act="copy-prices">คัดลอกจากปีงบก่อน</button> <span class="muted">ปีงบ ${S.data.canCopyFrom}</span></p>` : ''}
    ${S.priceErrors.length ? html`<p class="error-box" role="alert">แก้ ${S.priceErrors.length} จุดที่ทำเครื่องหมายก่อนบันทึก: ${S.priceErrors.slice(0, 3).map((e) => `แถว ${e.index + 1} ${e.message}`).join(' · ')}</p>` : ''}
    <p class="muted" id="pp-dirty" role="status" ${S.dirtyPrices ? '' : raw('hidden')}>มีการแก้ไขตารางราคาที่ยังไม่ได้บันทึก</p>
    <div class="table-wrap"><table><thead><tr><th>รหัส</th><th>หมวด</th><th>ชื่อ</th><th>ราคา</th><th>หน่วย</th><th>หลักฐาน</th><th><span class="sr-only">ลบ</span></th></tr></thead>
      <tbody>${S.prices.map(priceRowHtml)}</tbody></table></div>
    <p><button type="button" class="btn" data-act="add-price">เพิ่มแถว</button> <button type="button" class="btn btn-primary" data-act="save-prices">บันทึกตารางราคา</button></p></div>`;
}

function healthHtml() {
  const h = S.data.ruleHealth || [], b = ruleTotals(S.data);
  return html`<div class="card"><h2>3. สุขภาพของกฎ</h2>
    ${h.length === 0 ? html`<p class="muted">ไม่มีกฎที่ถูกปิด</p>` : html`<div class="table-wrap"><table><thead><tr><th>กฎ</th><th>ประเภท</th><th>เหตุผล</th></tr></thead>
      <tbody>${h.map((r) => html`<tr><td>${r.id}</td><td>${ruleKindLabel(r.kind)}</td><td>${r.reason}</td></tr>`)}</tbody></table></div>`}
    <h3>ยอดตะกร้าและแพ็กเกจจากราคาปีนี้</h3>
    ${b.length === 0 ? html`<p class="muted">ยังไม่มีข้อมูล</p>` : html`<div class="table-wrap"><table><thead><tr><th>รายการ</th><th>ประเภท</th><th>ยอดรวม</th></tr></thead>
      <tbody>${b.map((r) => html`<tr><td>${r.label}</td><td>${ruleKindLabel(r.kind)}</td><td>${fmtBaht(r.total)}</td></tr>`)}</tbody></table></div>`}</div>`;
}

function syncHtml() {
  const s = S.data.sync || {}, rows = s.last || [];
  return html`<div class="card"><h2>4. ซิงก์</h2>
    <p><button type="button" class="btn btn-primary" data-act="sync" ${S.syncing ? html`disabled aria-busy="true"` : ''}>${S.syncing ? 'กำลังซิงก์…' : 'ซิงก์ตอนนี้'}</button>
      <span class="muted">ซิงก์อัตโนมัติล่าสุดเมื่อ ${s.lastNightlyOn || 'ยังไม่เคย'}</span></p>
    ${filesReady(S.data.files) ? '' : html`<p class="muted" role="status">${FILES_NOT_READY_TEXT}</p>`}
    ${rows.length === 0 ? html`<p class="muted">ยังไม่มีประวัติการซิงก์</p>` : html`<div class="table-wrap"><table><thead><tr><th>เริ่ม</th><th>ระยะเวลา</th><th>ผล</th><th>แถวที่อ่าน</th><th>แท็บที่ข้าม</th><th>คำเตือน</th><th>ผู้สั่ง</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><td>${ppDateTimeBE(r.started_at)}</td><td>${r.ms === '' || r.ms == null ? '—' : fmtNum(Math.round(Number(r.ms) / 1000)) + ' วิ'}</td>
        <td><span class="badge ${r.status === 'ok' ? 'badge-ok' : r.status === 'busy' ? 'badge-muted' : 'badge-error'}">${syncRowLabel(r)}</span></td>
        <td>ทะเบียน ${fmtNum(r.svc_rows)} · Statement ${fmtNum(r.stm_rows)}</td>
        <td>${syncSkippedTabs(r).join(', ') || '—'}</td>
        <td>${r.status === 'failed' ? syncWarnings(r).slice(1).join(' · ') || '—' : syncWarnings(r).join(' · ') || '—'}</td>
        <td>${r.by || '—'} (${r.trigger === 'nightly' ? 'อัตโนมัติ' : 'ด้วยมือ'})</td></tr>`)}</tbody></table></div>`}</div>`;
}

function refsHtml() {
  const r = S.data.refSummary;
  return html`<div class="card"><h2>5. สรุปเลขอ้างอิง REP/SEQ</h2>
    ${!r ? html`<p class="muted">ยังไม่มีข้อมูล (ยังไม่ได้ซิงก์)</p>` : html`<div class="table-wrap"><table><thead><tr><th>ที่มาของเลขอ้างอิง</th><th>จำนวนบริการ</th></tr></thead>
      <tbody>${REF_SOURCE_LABEL.map(([k, l]) => html`<tr><td>${l}</td><td>${fmtNum(r[k] || 0)}</td></tr>`)}</tbody></table></div>`}</div>`;
}

function basketsHtml() {
  const pats = S.data.patterns || [], prom = S.data.promotable || [], stale = S.data.staleVerifications || [];
  const on = (p) => p.active === true || String(p.active).toUpperCase() === 'TRUE';
  return html`<div class="card"><h2>6. การยืนยันและตะกร้า</h2>
    <h3>ตะกร้าที่ยกขึ้นแล้ว</h3>
    ${pats.length === 0 ? html`<p class="muted">ยังไม่มี</p>` : html`<div class="table-wrap"><table><thead><tr><th>รูปแบบ</th><th>ยอดรวม</th><th>จำนวนเคส</th><th>สถานะ</th><th><span class="sr-only">สลับ</span></th></tr></thead>
      <tbody>${pats.map((p, i) => html`<tr><td>${p.pattern_id}</td><td>${fmtBaht(Number(p.total))}</td><td>${fmtNum(p.cases_n)}</td>
        <td><span class="badge ${on(p) ? 'badge-ok' : 'badge-muted'}">${on(p) ? 'ใช้งาน' : 'ปิด'}</span></td>
        <td><button type="button" class="btn" data-act="toggle-pattern" data-i="${i}">${on(p) ? 'ปิด' : 'เปิด'}</button></td></tr>`)}</tbody></table></div>`}
    <h3>รูปแบบที่ยกเป็นตะกร้าได้</h3>
    ${prom.length === 0 ? html`<p class="muted">ยังไม่มีรูปแบบที่ยืนยันครบเกณฑ์</p>` : html`<ul>${prom.map((p, i) => html`<li>${p.patternId} · ${fmtNum(p.count)} เคส <button type="button" class="btn" data-act="promote" data-i="${i}">ยกเป็นตะกร้า</button></li>`)}</ul>`}
    <h3>การยืนยันที่หมดผล</h3>
    ${stale.length === 0 ? html`<p class="muted">ไม่มี</p>` : html`<div class="table-wrap"><table><thead><tr><th>ยืนยันเมื่อ</th><th>โดย</th><th>รายการ</th><th>หมายเหตุ</th><th><span class="sr-only">ยกเลิก</span></th></tr></thead>
      <tbody>${stale.map((v, i) => html`<tr><td>${ppDateTimeBE(v.at) || '—'}</td><td>${v.by || '—'}</td><td>${fmtNum(v.lines)}</td><td>${v.note || '—'}</td>
        <td><button type="button" class="btn" data-act="revoke" data-i="${i}">ยกเลิก</button></td></tr>`)}</tbody></table></div>`}</div>`;
}

function render(root) {
  root.querySelector('#pp-set-body').innerHTML = html`${filesHtml()}${pricesHtml()}${healthHtml()}${syncHtml()}${refsHtml()}${basketsHtml()}`.toString();
}

// Refreshes the server data of this mount. Unsaved price rows / file lists stay unless the action replaced them.
// A response that is not the newest, or that belongs to an older mount, is dropped.
async function reload(root, st, keep = { keepPrices: true, keepFiles: true }) {
  if (S !== st) return;
  const token = st.guard.begin();
  try {
    const data = await api('pp.settings.get', { fy: st.fy });
    if (S !== st || !st.guard.isCurrent(token)) return;
    Object.assign(st, mergeSettings(st, data, keep));
    render(root);
  } catch (e) {
    if (S !== st || !st.guard.isCurrent(token)) return;
    root.querySelector('#pp-set-body').innerHTML = html`<div class="card error-box" role="alert"><h2>โหลดข้อมูลไม่สำเร็จ</h2><p class="muted">${errMsg(e)}</p></div>`.toString();
  }
}

function readPrices(root, st = S) {
  const rows = st.prices.map((r) => ({ ...r }));
  root.querySelectorAll('#pp-set-body [data-f]').forEach((el) => { if (rows[Number(el.dataset.i)]) rows[Number(el.dataset.i)][el.dataset.f] = el.value; });
  st.prices = rows;
  return rows;
}

const run = async (root, fn, okMsg) => {
  try { await fn(); if (okMsg) toast(okMsg, 'ok'); } catch (e) { toast(errMsg(e), 'error'); }
};

async function saveFiles(root, st, files, msg) {
  await run(root, async () => { await api('pp.settings.saveFiles', { fy: st.fy, service: files.service, statement: files.statement }); await reload(root, st, { keepPrices: true, keepFiles: false }); }, msg);
}

async function onClick(root, ev) {
  const b = ev.target.closest('[data-act]');
  if (!b) return;
  const st = S; // state of this mount; a later mount must never be touched by this handler
  if (!st) return;
  const { act, side } = b.dataset, i = Number(b.dataset.i);
  if (act === 'add') {
    const input = root.querySelector(`[data-add="${side}"]`);
    const id = parseSheetId(input.value);
    if (!id) return toast('ลิงก์หรือรหัสไฟล์ไม่ถูกต้อง', 'error');
    if (!st.files[side].includes(id)) st.files[side].push(id);
    st.dirtyFiles = true;
    readPrices(root, st); render(root);
  } else if (act === 'remove') {
    readPrices(root, st); st.files[side].splice(i, 1); st.dirtyFiles = true; render(root);
  } else if (act === 'save-files') {
    await saveFiles(root, st, st.files, 'บันทึกไฟล์แล้ว');
  } else if (act === 'hint') {
    const h = st.data.neighborHints[i];
    const files = { service: [...st.files.service], statement: [...st.files.statement] };
    if (!files[h.side].includes(h.id)) files[h.side].push(h.id);
    await saveFiles(root, st, files, 'เพิ่มไฟล์ให้ปีงบนี้แล้ว');
  } else if (act === 'check') {
    const id = st.files[side][i];
    b.disabled = true;
    try { const c = await api('pp.sources.check', { id }); st.checks[id] = { title: c.title, tabs: c.tabs }; } catch (e) { st.checks[id] = { error: errMsg(e) }; }
    if (S !== st) return;
    readPrices(root, st); render(root);
  } else if (act === 'add-price') {
    readPrices(root, st).push({ code: '', category: '', name: '', rate: '', unit: '', source: '', evidence: '' }); st.dirtyPrices = true; render(root);
  } else if (act === 'del-price') {
    readPrices(root, st).splice(i, 1); st.dirtyPrices = true; render(root);
  } else if (act === 'save-prices') {
    const rows = readPrices(root, st);
    const v = priceRowsValid(rows);
    st.priceErrors = v.errors;
    if (!v.ok) { render(root); return toast('ตารางราคามีจุดที่ต้องแก้', 'error'); }
    await run(root, async () => { await api('pp.prices.save', { fy: st.fy, rows }); await reload(root, st, { keepPrices: false, keepFiles: true }); }, 'บันทึกตารางราคาแล้ว');
  } else if (act === 'copy-prices') {
    await run(root, async () => { await api('pp.prices.copyFrom', { fy: st.fy, fromFy: st.data.canCopyFrom }); await reload(root, st, { keepPrices: false, keepFiles: true }); }, 'คัดลอกตารางราคาแล้ว');
  } else if (act === 'sync') {
    if (st.syncing) return;
    st.syncing = true; readPrices(root, st); render(root);
    try {
      const r = await api('pp.sync.run', { fy: st.fy });
      if (r.status === 'busy') toast('มีการซิงก์อื่นทำงานอยู่ ลองใหม่ภายหลัง', 'error');
      else if (r.status === 'ok') toast('ซิงก์สำเร็จ', 'ok');
      else toast(syncRowLabel({ status: r.status, warnings: r.message ? [r.message] : [] }), 'error');
    } catch (e) { toast(e?.code === 'CONFLICT' ? 'มีการซิงก์อื่นทำงานอยู่ ลองใหม่ภายหลัง' : errMsg(e), 'error'); }
    st.syncing = false;
    if (S !== st) return;
    await reload(root, st);
  } else if (act === 'toggle-pattern') {
    const p = st.data.patterns[i];
    const on = p.active === true || String(p.active).toUpperCase() === 'TRUE';
    await run(root, async () => { await api('pp.patterns.setActive', { patternId: p.pattern_id, active: !on, fy: st.fy }); await reload(root, st); }, on ? 'ปิดตะกร้าแล้ว' : 'เปิดตะกร้าแล้ว');
  } else if (act === 'promote') {
    const p = st.data.promotable[i];
    await run(root, async () => { await api('pp.patterns.promote', { fy: st.fy, patternId: p.patternId }); await reload(root, st); }, 'ยกเป็นตะกร้าแล้ว');
  } else if (act === 'revoke') {
    const v = st.data.staleVerifications[i];
    const text = window.prompt('ระบุหมายเหตุที่ยกเลิกการยืนยันนี้');
    if (text === null) return;
    if (!text.trim()) return toast('ต้องระบุหมายเหตุ', 'error');
    await run(root, async () => { await api('pp.verify.revoke', { verifyId: v.verifyId, note: text.trim() }); await reload(root, st); }, 'ยกเลิกการยืนยันแล้ว');
  }
}

// The app remounts the page on fy-changed, so the year is read fresh here.
export async function mount(root) {
  if (!hasCap('admin')) { root.innerHTML = note('บัญชีนี้ไม่มีสิทธิ์เข้าหน้านี้'); return; }
  const fy = getFy() ?? currentFyBE();
  const st = { fy, data: {}, files: { service: [], statement: [] }, prices: [], priceErrors: [], checks: {}, syncing: false, dirtyPrices: false, dirtyFiles: false, guard: createGuard() };
  S = st;
  root.innerHTML = html`${pageHead({ eyebrow: 'PP Claim', title: `ตั้งค่า PP Claim · ปีงบ ${fy}`, desc: 'ไฟล์ต้นทาง ตารางราคา PPFS สุขภาพของกฎ การซิงก์ และตะกร้า ของปีงบที่เลือก' })}
    <div id="pp-set-body">${skeletonRows(6)}</div>`.toString();
  root.addEventListener('click', (ev) => onClick(root, ev));
  root.addEventListener('input', (ev) => {
    const el = ev.target.closest?.('[data-f]');
    if (!el || S !== st || !st.prices[Number(el.dataset.i)]) return;
    st.prices[Number(el.dataset.i)][el.dataset.f] = el.value;
    if (!st.dirtyPrices) { st.dirtyPrices = true; root.querySelector('#pp-dirty')?.removeAttribute('hidden'); }
  });
  await reload(root, st, { keepPrices: false, keepFiles: false });
}
