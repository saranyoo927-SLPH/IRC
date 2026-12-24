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
import { priceRowsValid, syncRowLabel, syncWarnings, ruleKindLabel, REF_SOURCE_LABEL, mergeSettings, createGuard, ruleTotals, noDataText, countedPayload, ktbNormItem, ktbMapValid } from '../pp/settings-model.js';

const errMsg = (e) => (e instanceof ApiError || e?.message ? e.message : 'ทำรายการไม่สำเร็จ กรุณาลองใหม่');

// Page state (one page at a time; the app remounts on fy-changed).
let S = null;

const IMPORT_KIND = { visits: 'ข้อมูลรับบริการ HOSxP', statement: 'Statement' };

function importedHtml() {
  const d = S.data.data || {};
  const months = (d.months || []).map((m) => ({ month: m.month, visits: m.visits, missing: false }))
    .concat((d.missingMonths || []).map((m) => ({ month: m, visits: 0, missing: true })))
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  const imports = (d.imports || []).slice(0, 10);
  return html`<div class="card"><h2>1. ข้อมูลที่นำเข้า</h2>
    ${months.length === 0 ? html`<p class="muted">${noDataText(S.fy)}</p>` : html`<div class="table-wrap"><table><thead><tr><th>เดือน</th><th>ครั้งบริการ</th></tr></thead>
      <tbody>${months.map((m) => html`<tr><td>${m.month}</td><td>${m.missing ? html`<span class="badge badge-error">ยังไม่มีข้อมูลนำเข้า</span>` : fmtNum(m.visits)}</td></tr>`)}</tbody></table></div>`}
    <p>แถว Statement ${fmtNum(d.stmN || 0)} แถว</p>
    <h3>การนำเข้าล่าสุด</h3>
    ${imports.length === 0 ? html`<p class="muted">ยังไม่มีการนำเข้า</p>` : html`<div class="table-wrap"><table><thead><tr><th>เวลา</th><th>ผู้นำเข้า</th><th>ไฟล์</th><th>ชนิด</th><th>เพิ่ม</th><th>แทนที่</th><th>ยอด PP</th></tr></thead>
      <tbody>${imports.map((r) => html`<tr><td>${ppDateTimeBE(r.at) || '—'}</td><td>${r.by || '—'}</td><td>${(r.fileNames || []).join(', ') || '—'}</td><td>${IMPORT_KIND[r.kind] || r.kind || '—'}</td><td>${fmtNum(r.added)}</td><td>${fmtNum(r.replaced)}</td><td>${fmtBaht(r.pp)}</td></tr>`)}</tbody></table></div>`}
    <p><a href="#/import">ไปศูนย์นำเข้าไฟล์</a></p></div>`;
}

function countedHtml() {
  const unknown = S.data.unknownLabels || [];
  return html`<div class="card"><h2>2. รายการที่นับ</h2>
    <ul>${S.counted.map((c) => html`<li><label><input type="checkbox" data-kind="${c.kind}" ${c.on ? raw('checked') : ''}> ${c.label} (${c.code})</label>${c.hasPrice ? '' : html` <span class="muted">ไม่มีราคาในปีงบนี้</span>`}</li>`)}</ul>
    <p class="muted" id="pp-counted-dirty" role="status" ${S.dirtyCounted ? '' : raw('hidden')}>มีการแก้ไขที่ยังไม่ได้บันทึก</p>
    <p><button type="button" class="btn btn-primary" data-act="save-counted">บันทึกรายการที่นับ</button></p>
    ${unknown.length ? html`<p>ป้าย BH ที่ไม่รู้จัก ${fmtNum(unknown.length)} แบบ</p>
      <ul>${unknown.map((u) => html`<li>${u.label} · ${fmtNum(u.count)}</li>`)}</ul>` : ''}</div>`;
}

function ktbHtml() {
  const rows = S.ktbRows;
  const taken = new Set(rows.map((r) => ktbNormItem(r.item)));
  const unmapped = (S.data.ktbMap?.unmapped || []).map((u, i) => ({ ...u, i })).filter((u) => !taken.has(ktbNormItem(u.item)));
  return html`<div class="card"><h2>4. จับคู่รายการ KTB</h2>
    ${S.ktbError ? html`<p class="error-box" role="alert">${S.ktbError}</p>` : ''}
    ${rows.length === 0 ? html`<p class="muted">ยังไม่มีรายการที่จับคู่</p>` : html`<div class="table-wrap"><table><thead><tr><th>รายการ KTB</th><th>รหัส PPFS</th><th>ใช้งาน</th><th><span class="sr-only">ลบ</span></th></tr></thead>
      <tbody>${rows.map((r, i) => html`<tr><td><input data-kf="item" data-ki="${i}" value="${r.item}" aria-label="รายการ KTB"></td>
        <td><input data-kf="code" data-ki="${i}" value="${r.code}" size="10" aria-label="รหัส PPFS">${r.inPrices === false ? html`<br><span class="muted" role="status">รหัสนี้ไม่อยู่ในตารางราคา PP ปีงบ ${S.fy}</span>` : ''}</td>
        <td><input type="checkbox" data-kf="active" data-ki="${i}" aria-label="ใช้งาน" ${r.active ? raw('checked') : ''}></td>
        <td><button type="button" class="btn" data-act="del-ktb" data-i="${i}" aria-label="ลบแถว">ลบ</button></td></tr>`)}</tbody></table></div>`}
    <h3>รายการที่ยังไม่จับคู่</h3>
    ${unmapped.length === 0 ? html`<p class="muted">ไม่มี</p>` : html`<div class="table-wrap"><table><thead><tr><th>รายการ</th><th>แถว</th><th>ยอดเงิน</th><th><span class="sr-only">เพิ่ม</span></th></tr></thead>
      <tbody>${unmapped.map((u) => html`<tr><td>${u.item}</td><td>${fmtNum(u.rows)}</td><td>${fmtBaht(u.amount)}</td><td><button type="button" class="btn" data-act="add-ktb" data-i="${u.i}">เพิ่มคู่</button></td></tr>`)}</tbody></table></div>`}
    <p class="muted" id="pp-ktb-dirty" role="status" ${S.dirtyKtb ? '' : raw('hidden')}>มีการแก้ไขการจับคู่ที่ยังไม่ได้บันทึก</p>
    <p><button type="button" class="btn btn-primary" data-act="save-ktb">บันทึกการจับคู่</button></p></div>`;
}

function priceRowHtml(r, i) {
  const bad = (f) => S.priceErrors.find((e) => e.index === i && e.field === f);
  const cell = (f, label, extra = '') => html`<td><input data-f="${f}" data-i="${i}" value="${r[f] ?? ''}" aria-label="${label}" ${raw(extra)} ${bad(f) ? html`aria-invalid="true" title="${bad(f).message}"` : ''}></td>`;
  return html`<tr data-row="${i}"><td>${r.code ? html`<code>${r.code}</code>` : html`<span class="muted">ใหม่</span>`}</td>
    ${cell('category', 'หมวด')}${cell('name', 'ชื่อ')}${cell('rate', 'ราคา', 'inputmode="decimal" size="8"')}${cell('unit', 'หน่วย')}${cell('evidence', 'หลักฐาน')}<td class="muted">${r.limit || '—'}</td>
    <td><button type="button" class="btn" data-act="del-price" data-i="${i}" aria-label="ลบแถว">ลบ</button></td></tr>`;
}

function pricesHtml() {
  return html`<div class="card"><h2>3. ตารางราคา PPFS</h2>
    ${S.data.canCopyFrom && !S.prices.length ? html`<p><button type="button" class="btn btn-primary" data-act="copy-prices">คัดลอกจากปีงบก่อน</button> <span class="muted">ปีงบ ${S.data.canCopyFrom}</span></p>` : ''}
    ${S.priceErrors.length ? html`<p class="error-box" role="alert">แก้ ${S.priceErrors.length} จุดที่ทำเครื่องหมายก่อนบันทึก: ${S.priceErrors.slice(0, 3).map((e) => `แถว ${e.index + 1} ${e.message}`).join(' · ')}</p>` : ''}
    <p class="muted" id="pp-dirty" role="status" ${S.dirtyPrices ? '' : raw('hidden')}>มีการแก้ไขตารางราคาที่ยังไม่ได้บันทึก</p>
    <div class="table-wrap"><table><thead><tr><th>รหัส</th><th>หมวด</th><th>ชื่อ</th><th>ราคา</th><th>หน่วย</th><th>หลักฐาน</th><th>ข้อจำกัด</th><th><span class="sr-only">ลบ</span></th></tr></thead>
      <tbody>${S.prices.map(priceRowHtml)}</tbody></table></div>
    ${(S.data.officialMissing || []).length ? html`<p><select id="pp-official" aria-label="รายการจากตารางทางการ">${S.data.officialMissing.map((o) => html`<option value="${o.code}">${o.code} ${o.name} · ${fmtBaht(o.rate)}</option>`)}</select> <button type="button" class="btn" data-act="add-official">เพิ่มแถวจากตารางทางการ</button></p>` : ''}
    <p><button type="button" class="btn" data-act="add-price">เพิ่มแถว</button> <button type="button" class="btn btn-primary" data-act="save-prices">บันทึกตารางราคา</button></p></div>`;
}

function healthHtml() {
  const h = S.data.ruleHealth || [], b = ruleTotals(S.data);
  return html`<div class="card"><h2>5. สุขภาพของกฎ</h2>
    ${h.length === 0 ? html`<p class="muted">ไม่มีกฎที่ถูกปิด</p>` : html`<div class="table-wrap"><table><thead><tr><th>กฎ</th><th>ประเภท</th><th>เหตุผล</th></tr></thead>
      <tbody>${h.map((r) => html`<tr><td>${r.id}</td><td>${ruleKindLabel(r.kind)}</td><td>${r.reason}</td></tr>`)}</tbody></table></div>`}
    <h3>ยอดตะกร้าและแพ็กเกจจากราคาปีนี้</h3>
    ${b.length === 0 ? html`<p class="muted">ยังไม่มีข้อมูล</p>` : html`<div class="table-wrap"><table><thead><tr><th>รายการ</th><th>ประเภท</th><th>ยอดรวม</th></tr></thead>
      <tbody>${b.map((r) => html`<tr><td>${r.label}</td><td>${ruleKindLabel(r.kind)}</td><td>${fmtBaht(r.total)}</td></tr>`)}</tbody></table></div>`}</div>`;
}

const noData = () => !(S.data.data?.visitsN > 0);

function syncHtml() {
  const s = S.data.sync || {}, rows = s.last || [];
  return html`<div class="card"><h2>6. ซิงก์</h2>
    <p><button type="button" class="btn btn-primary" data-act="sync" ${S.syncing ? html`disabled aria-busy="true"` : noData() ? raw('disabled') : ''}>${S.syncing ? 'กำลังซิงก์…' : 'ซิงก์ตอนนี้'}</button>
      <span class="muted">ซิงก์อัตโนมัติล่าสุดเมื่อ ${s.lastNightlyOn || 'ยังไม่เคย'}</span></p>
    ${noData() ? html`<p class="muted" role="status">${noDataText(S.fy)}</p>` : ''}
    ${rows.length === 0 ? html`<p class="muted">ยังไม่มีประวัติการซิงก์</p>` : html`<div class="table-wrap"><table><thead><tr><th>เริ่ม</th><th>ระยะเวลา</th><th>ผล</th><th>แถวที่อ่าน</th><th>คำเตือน</th><th>ผู้สั่ง</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><td>${ppDateTimeBE(r.started_at)}</td><td>${r.ms === '' || r.ms == null ? '—' : fmtNum(Math.round(Number(r.ms) / 1000)) + ' วิ'}</td>
        <td><span class="badge ${r.status === 'ok' ? 'badge-ok' : r.status === 'busy' ? 'badge-muted' : 'badge-error'}">${syncRowLabel(r)}</span></td>
        <td>ทะเบียน ${fmtNum(r.svc_rows)} · Statement ${fmtNum(r.stm_rows)}</td>
        <td>${r.status === 'failed' ? syncWarnings(r).slice(1).join(' · ') || '—' : syncWarnings(r).join(' · ') || '—'}</td>
        <td>${r.by || '—'} (${r.trigger === 'nightly' ? 'อัตโนมัติ' : 'ด้วยมือ'})</td></tr>`)}</tbody></table></div>`}</div>`;
}

function refsHtml() {
  const r = S.data.refSummary;
  return html`<div class="card"><h2>7. สรุปเลขอ้างอิง REP/SEQ</h2>
    ${!r ? html`<p class="muted">ยังไม่มีข้อมูล (ยังไม่ได้ซิงก์)</p>` : html`<div class="table-wrap"><table><thead><tr><th>ที่มาของเลขอ้างอิง</th><th>จำนวนบริการ</th></tr></thead>
      <tbody>${REF_SOURCE_LABEL.map(([k, l]) => html`<tr><td>${l}</td><td>${fmtNum(r[k] || 0)}</td></tr>`)}</tbody></table></div>`}</div>`;
}

function basketsHtml() {
  const pats = S.data.patterns || [], prom = S.data.promotable || [], stale = S.data.staleVerifications || [];
  const on = (p) => p.active === true || String(p.active).toUpperCase() === 'TRUE';
  return html`<div class="card"><h2>8. การยืนยันและตะกร้า</h2>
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

// pp.settings.get says setupNeeded while the import history or the KTB map sheet is missing (setup() not run since PP
// moved to imported data): the page still works, with those parts empty.
export const PP_SETUP_NEEDED_TEXT = 'ยังไม่ได้ตั้งค่าที่เก็บข้อมูลของ PP ครบ (ประวัติการนำเข้า / การจับคู่ KTB) ให้ผู้ดูแลระบบรัน setup() ใน Apps Script แล้วเปิดหน้านี้ใหม่';
const setupHtml = () => (S.data.setupNeeded ? html`<div class="card warn-box" role="status"><p>${PP_SETUP_NEEDED_TEXT}</p></div>` : '');

function render(root) {
  root.querySelector('#pp-set-body').innerHTML = html`${setupHtml()}${importedHtml()}${countedHtml()}${pricesHtml()}${ktbHtml()}${healthHtml()}${syncHtml()}${refsHtml()}${basketsHtml()}`.toString();
}

// Refreshes the server data of this mount. Unsaved edits (price rows, counted choices, KTB rows) stay unless the action
// replaced them.
// A response that is not the newest, or that belongs to an older mount, is dropped.
async function reload(root, st, keep = { keepPrices: true, keepCounted: true, keepKtb: true }) {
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

async function onClick(root, ev) {
  const b = ev.target.closest('[data-act]');
  if (!b) return;
  const st = S; // state of this mount; a later mount must never be touched by this handler
  if (!st) return;
  const { act } = b.dataset, i = Number(b.dataset.i);
  if (act === 'save-counted') {
    await run(root, async () => { await api('pp.counted.save', { fy: st.fy, counted: countedPayload(st.counted) }); await reload(root, st, { keepPrices: true, keepCounted: false, keepKtb: true }); }, 'บันทึกรายการที่นับแล้ว');
  } else if (act === 'add-official') {
    const code = root.querySelector('#pp-official')?.value;
    if (!code) return;
    readPrices(root, st);
    await run(root, async () => {
      const r = await api('pp.prices.addOfficial', { fy: st.fy, codes: [code] });
      // Unsaved edits stay; only the rows the table does not have yet are appended, in the server's order.
      const have = new Set(st.prices.map((x) => x.code).filter(Boolean));
      (r?.prices || []).filter((x) => x.code && !have.has(x.code)).forEach((x) => st.prices.push({ ...x }));
      await reload(root, st, { keepPrices: true, keepCounted: true, keepKtb: true });
    }, 'เพิ่มแถวจากตารางทางการแล้ว');
  } else if (act === 'add-ktb') {
    const u = (st.data.ktbMap?.unmapped || [])[i];
    if (!u) return;
    readPrices(root, st);
    st.ktbRows.push({ item: u.item, code: '', active: true }); st.dirtyKtb = true; st.ktbError = ''; render(root);
  } else if (act === 'del-ktb') {
    readPrices(root, st); st.ktbRows.splice(i, 1); st.dirtyKtb = true; st.ktbError = ''; render(root);
  } else if (act === 'save-ktb') {
    const rows = st.ktbRows.map((r) => ({ item: ktbNormItem(r.item), code: String(r.code ?? '').trim(), active: !!r.active }));
    st.ktbError = ktbMapValid(rows);
    if (st.ktbError) { readPrices(root, st); render(root); return toast(st.ktbError, 'error'); }
    await run(root, async () => { await api('pp.ktbMap.save', { rows }); await reload(root, st, { keepPrices: true, keepCounted: true, keepKtb: false }); }, 'บันทึกการจับคู่แล้ว');
  } else if (act === 'add-price') {
    readPrices(root, st).push({ code: '', category: '', name: '', rate: '', unit: '', source: '', evidence: '' }); st.dirtyPrices = true; render(root);
  } else if (act === 'del-price') {
    readPrices(root, st).splice(i, 1); st.dirtyPrices = true; render(root);
  } else if (act === 'save-prices') {
    const rows = readPrices(root, st);
    const v = priceRowsValid(rows);
    st.priceErrors = v.errors;
    if (!v.ok) { render(root); return toast('ตารางราคามีจุดที่ต้องแก้', 'error'); }
    await run(root, async () => { await api('pp.prices.save', { fy: st.fy, rows }); await reload(root, st, { keepPrices: false, keepCounted: true, keepKtb: true }); }, 'บันทึกตารางราคาแล้ว');
  } else if (act === 'copy-prices') {
    await run(root, async () => { await api('pp.prices.copyFrom', { fy: st.fy, fromFy: st.data.canCopyFrom }); await reload(root, st, { keepPrices: false, keepCounted: true, keepKtb: true }); }, 'คัดลอกตารางราคาแล้ว');
  } else if (act === 'sync') {
    if (st.syncing || !(st.data.data?.visitsN > 0)) return;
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
  const st = { fy, data: {}, prices: [], priceErrors: [], counted: [], ktbRows: [], ktbError: '', syncing: false, dirtyPrices: false, dirtyCounted: false, dirtyKtb: false, guard: createGuard() };
  S = st;
  root.innerHTML = html`${pageHead({ eyebrow: 'PP Claim', title: `ตั้งค่า PP Claim · ปีงบ ${fy}`, desc: 'ข้อมูลที่นำเข้า รายการที่นับ ตารางราคา PPFS การจับคู่ KTB สุขภาพของกฎ การซิงก์ และตะกร้า ของปีงบที่เลือก' })}
    <div id="pp-set-body">${skeletonRows(6)}</div>`.toString();
  root.addEventListener('click', (ev) => onClick(root, ev));
  root.addEventListener('input', (ev) => {
    if (S !== st) return;
    const el = ev.target.closest?.('[data-kind],[data-kf],[data-f]');
    if (!el) return;
    if (el.dataset.kind !== undefined) {
      const c = st.counted.find((x) => x.kind === el.dataset.kind);
      if (c) { c.on = !!el.checked; st.dirtyCounted = true; root.querySelector('#pp-counted-dirty')?.removeAttribute('hidden'); }
      return;
    }
    if (el.dataset.kf !== undefined) {
      const r = st.ktbRows[Number(el.dataset.ki)];
      if (!r) return;
      if (el.dataset.kf === 'active') r.active = !!el.checked;
      else { r[el.dataset.kf] = el.value; if (el.dataset.kf === 'code') r.inPrices = undefined; }
      st.dirtyKtb = true;
      root.querySelector('#pp-ktb-dirty')?.removeAttribute('hidden');
      return;
    }
    if (!st.prices[Number(el.dataset.i)]) return;
    st.prices[Number(el.dataset.i)][el.dataset.f] = el.value;
    if (!st.dirtyPrices) { st.dirtyPrices = true; root.querySelector('#pp-dirty')?.removeAttribute('hidden'); }
  });
  await reload(root, st, { keepPrices: false, keepCounted: false, keepKtb: false });
}
