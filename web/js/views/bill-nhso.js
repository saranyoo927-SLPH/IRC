// Claim Center > อัปเดตจาก สปสช.: the admin's browser pulls the figures, the hub checks them, and nothing is stored before
// the admin saves. Saving does not change what Claim Center shows unless the source of the year is already สปสช.
import { html } from '../html.js';
import { api } from '../api.js';
import { fmtNum, fmtNum2, fmtDateTimeBE, currentFyBE } from '../format.js';
import { getFy } from '../session.js';
import { pageHead } from '../ui/page.js';
import { openModal } from '../ui/modal.js';
import { createIcons } from '../icons.js';
import { pullSmt, pullMis } from '../bill/nhso-fetch.js';
import { isNum } from '../bill/model.js';

const PART = { smt: 'เงินโอน SMT', mis: 'ตารางรายเดือน (MIS)' };
const SOURCE = { sheet: 'ชีท', nhso: 'สปสช.' };
const todayBkk = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const same = (a, b) => isNum(a) && isNum(b) && Math.abs(a - b) < 0.005;
const figure = (v, unit) => (unit === 'รายการ' || unit === 'ราย' ? fmtNum(v) : fmtNum2(v));
const diff = (a, b, unit) => (isNum(a) && isNum(b) ? (same(a, b) ? '0' : (b > a ? '+' : '') + figure(b - a, unit)) : '—');

// rows: the hub's compare list. base: 'prev' or 'sheet'. Rows where neither side has a figure are left out.
export function compareHtml(rows, base, baseLabel) {
  const list = rows.filter((r) => isNum(r[base]) || isNum(r.now));
  return html`<div class="table-wrap"><table><thead><tr><th>รายการ</th><th class="num">${baseLabel}</th><th class="num">${base === 'prev' ? 'ครั้งนี้' : 'สปสช.'}</th><th class="num">ต่าง</th><th>หน่วย</th></tr></thead>
    <tbody>${list.map((r) => html`<tr><td class="cell-wrap">${r.label}</td><td class="num">${figure(r[base], r.unit)}</td><td class="num">${figure(r.now, r.unit)}</td><td class="num">${diff(r[base], r.now, r.unit)}</td><td>${r.unit}</td></tr>`)}</tbody></table></div>`;
}

export function sheetSummary(rows) {
  const both = rows.filter((r) => isNum(r.sheet) && isNum(r.now));
  if (!both.length) return 'อ่านชีทไม่ได้หรือยังไม่มีข้อมูลให้เทียบ';
  const eq = both.filter((r) => same(r.sheet, r.now)).length;
  return `เทียบกับชีท (${eq} รายการตรงกัน, ${both.length - eq} รายการต่าง)`;
}

let running = null; // the AbortController of the pull under way: leaving the page or opening it again stops it

export async function mount(root, { saved = '' } = {}) {
  running?.abort();
  running = null;
  const fy = getFy() ?? currentFyBE();
  root.innerHTML = html`${pageHead({ eyebrow: 'Claim Center', title: 'อัปเดตจาก สปสช.', desc: `ปีงบ ${fy} · ดึงเงินโอน SMT และตารางรายเดือนจากเว็บ สปสช. ตรวจ แล้วบันทึก` })}
    <div id="bn-body" aria-busy="true"><div class="card"><p class="muted">กำลังโหลดข้อมูล...</p></div></div>`.toString();
  const body = root.querySelector('#bn-body');
  let d;
  try {
    d = await api('bill.nhso.get', { fy });
  } catch (err) {
    body.removeAttribute('aria-busy');
    body.innerHTML = html`<div class="card error-box" role="alert">${(err && err.message) || 'โหลดข้อมูลไม่สำเร็จ'}</div>`.toString();
    return;
  }
  body.removeAttribute('aria-busy');
  if (!d.allowed) {
    body.innerHTML = html`<div class="card"><p>ปีงบ ${fy} ใช้ข้อมูลจากชีทเดิมเท่านั้น หากต้องการดึงจาก สปสช. ให้เลือกปีงบ 2570 เป็นต้นไปที่แถบด้านบน</p></div>`.toString();
    return;
  }
  const latest = (part) => d.history[part].find((h) => h.active);
  const latestText = (part) => { const h = latest(part); return h ? `${PART[part]}: ${fmtDateTimeBE(h.at)} น. โดย ${h.username}` : `${PART[part]}: ยังไม่เคยบันทึก`; };
  const other = d.source === 'nhso' ? 'sheet' : 'nhso';
  const ready = !!latest('smt') && !!latest('mis');

  body.innerHTML = html`
    <div class="card"><h2>แหล่งข้อมูลที่หน้า Claim Center ใช้อยู่</h2>
      <p><span class="badge" id="bn-source">${SOURCE[d.source]}</span>
        <button type="button" class="btn" id="bn-switch" ${other === 'nhso' && !ready ? html`disabled` : ''}>เปลี่ยนไปใช้ ${SOURCE[other]}</button></p>
      ${other === 'nhso' && !ready ? html`<p class="muted">ต้องบันทึกทั้งเงินโอน SMT และตารางรายเดือน (MIS) ก่อน จึงเปลี่ยนไปใช้ สปสช. ได้</p>` : ''}
      ${d.broken.length ? html`<p class="ct-warn">⚠ ข้อมูล ${d.broken.join(', ')} ที่บันทึกไว้ไม่ครบ กรุณาดึงใหม่ หรือกลับไปใช้ครั้งก่อน</p>` : ''}
      ${d.compare.length ? html`<details><summary>ข้อมูลที่บันทึกล่าสุด: ${sheetSummary(d.compare)}</summary>${compareHtml(d.compare, 'sheet', 'ชีท')}</details>` : ''}</div>
    <div class="card"><h2>ดึงข้อมูล</h2>
      <p class="muted">อัปเดตล่าสุด · ${latestText('smt')} · ${latestText('mis')}</p>
      <p><button type="button" class="btn btn-primary" id="bn-pull">ดึงข้อมูล</button></p>
      <p class="muted">ใช้เวลาประมาณ 1–2 นาที อย่าเพิ่งออกจากหน้านี้ ยังไม่มีการบันทึกจนกว่าจะกด "บันทึก"</p>
      <ul id="bn-progress" aria-live="polite"></ul>
      <p id="bn-msg" role="alert"></p></div>
    <div id="bn-review"></div>
    <div class="card"><h2>ประวัติ 3 ครั้งล่าสุด</h2>${['smt', 'mis'].map((part) => html`<h3>${PART[part]}</h3>${d.history[part].length
    ? html`<div class="table-wrap"><table><thead><tr><th>บันทึกเมื่อ</th><th>โดย</th><th class="num">จำนวนแถว</th>${part === 'smt' ? html`<th class="num">คงเหลือ (บาท)</th>` : ''}<th></th></tr></thead><tbody>${d.history[part].map((h) => html`<tr>
      <td>${fmtDateTimeBE(h.at)} น.</td><td>${h.username}</td><td class="num">${fmtNum(h.rows)}</td>${part === 'smt' ? html`<td class="num">${fmtNum2(h.total)}</td>` : ''}
      <td>${h.active ? html`<span class="badge">ใช้อยู่</span>` : html`<button type="button" class="btn" data-back="${h.id}">กลับไปใช้ครั้งนี้</button>`}</td></tr>`)}</tbody></table></div>`
    : html`<p class="muted">ยังไม่มีข้อมูล</p>`}`)}</div>`.toString();
  createIcons(body);

  const $ = (id) => body.querySelector('#' + id);
  const msg = $('bn-msg'), review = $('bn-review'), pullBtn = $('bn-pull');
  const say = (text, bad) => { msg.textContent = text; msg.className = bad ? 'error-box' : ''; };
  if (saved) say(saved, false);

  // Asks first; run() is one action, then the page is read again from the hub.
  const confirmThen = (title, bodyHtml, label, run) => openModal({
    title, focus: 'title',
    bodyHtml: html`${bodyHtml}<p data-err role="alert"></p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-close>ยกเลิก</button><button type="button" class="btn btn-primary" data-ok>${label}</button></div>`.toString(),
    onMount: (box, close) => {
      box.querySelector('[data-close]').addEventListener('click', close);
      const ok = box.querySelector('[data-ok]');
      ok.addEventListener('click', async () => {
        if (ok.disabled) return;
        ok.disabled = true;
        try {
          const text = await run();
          close();
          if (root.isConnected) await mount(root, { saved: text });
        } catch (err) {
          const el = box.querySelector('[data-err]');
          el.textContent = (err && err.message) || 'ทำรายการไม่สำเร็จ';
          el.className = 'error-box';
          ok.disabled = false;
        }
      });
    },
  });

  $('bn-switch').addEventListener('click', () => {
    if ($('bn-switch').disabled) return;
    // The table reads from what is on now to what will be on.
    const rows = d.compare.map((r) => (other === 'nhso' ? { ...r, prev: r.sheet } : { ...r, prev: r.now, now: r.sheet }));
    confirmThen(`เปลี่ยนแหล่งข้อมูลเป็น ${SOURCE[other]}`, html`<p>ตัวเลข Claim Center ปีงบ ${fy} ของผู้ใช้ทุกคนจะเปลี่ยนตามตารางนี้ เปลี่ยนกลับได้ทุกเมื่อ</p>
      <div class="table-wrap"><table><thead><tr><th>รายการ</th><th class="num">ก่อน (${SOURCE[d.source]})</th><th class="num">หลัง (${SOURCE[other]})</th></tr></thead><tbody>${rows.filter((r) => isNum(r.prev) || isNum(r.now)).map((r) =>
    html`<tr><td class="cell-wrap">${r.label}</td><td class="num">${figure(r.prev, r.unit)}</td><td class="num">${figure(r.now, r.unit)}</td></tr>`)}</tbody></table></div>`,
    'เปลี่ยนแหล่งข้อมูล', async () => { await api('bill.nhso.source', { fy, source: other }); return `เปลี่ยนแหล่งข้อมูลเป็น ${SOURCE[other]} แล้ว`; });
  });

  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-back]');
    if (!b) return;
    const id = b.getAttribute('data-back');
    const part = ['smt', 'mis'].find((p) => d.history[p].some((h) => h.id === id));
    const h = d.history[part].find((x) => x.id === id);
    confirmThen('กลับไปใช้ข้อมูลครั้งก่อน', html`<p>${PART[part]} จะกลับไปใช้ข้อมูลที่บันทึกเมื่อ ${fmtDateTimeBE(h.at)} น. โดย ${h.username} ส่วนอื่นไม่เปลี่ยน</p>`,
      'กลับไปใช้ครั้งนี้', async () => { await api('bill.nhso.activate', { fy, id }); return 'กลับไปใช้ข้อมูลครั้งที่เลือกแล้ว'; });
  });

  function drawReview(got, p) {
    const codes = p.pairs.map((x) => x.code);
    const fresh = p.pairs.filter((x) => !x.code).length;
    const pairRow = (x, i) => html`<tr><td class="cell-wrap">${x.fund}</td><td class="cell-wrap">${x.sub}</td><td class="num">${fmtNum(x.n)}</td><td class="num">${fmtNum2(x.total)}</td>
      <td><select data-pair="${i}" aria-label="รหัสของ ${x.fund} ${x.sub}"><option value="">— เลือก —</option>${d.codes.map((c) => html`<option value="${c}" ${c === x.code ? html`selected` : ''}>${c}</option>`)}</select>${x.hint ? html` <small class="muted">แนะนำ ${x.hint}</small>` : ''}</td></tr>`;
    const pairTable = (want) => html`<div class="table-wrap"><table><thead><tr><th>กองทุน</th><th>กองทุนย่อย</th><th class="num">แถว</th><th class="num">คงเหลือ (บาท)</th><th>รหัส</th></tr></thead><tbody>${p.pairs.map((x, i) => (!!x.code === want ? pairRow(x, i) : ''))}</tbody></table></div>`;
    review.innerHTML = html`<div class="card"><h2>ตรวจก่อนบันทึก</h2>
      <h3>เทียบกับที่บันทึกครั้งก่อน</h3>${compareHtml(p.compare, 'prev', 'ครั้งก่อน')}
      <details><summary>${sheetSummary(p.compare)}</summary>${compareHtml(p.compare, 'sheet', 'ชีท')}</details>
      ${fresh ? html`<h3 class="ct-warn">⚠ กองทุนใหม่ ${fmtNum(fresh)} ชื่อ ต้องเลือกรหัสก่อนบันทึก</h3>${pairTable(false)}` : ''}
      ${p.pairs.length > fresh ? html`<details><summary>รหัสกองทุนที่ระบบรู้จัก ${fmtNum(p.pairs.length - fresh)} ชื่อ (แก้ได้)</summary>${pairTable(true)}</details>` : ''}
      ${p.warnings.length ? html`<h3 class="ct-warn">⚠ คำเตือน</h3><ul>${p.warnings.map((w) => html`<li>${w}</li>`)}</ul>
        <p><label><input type="checkbox" id="bn-ack"> ตรวจแล้วและรับทราบคำเตือนทั้งหมด</label></p>` : ''}
      <p id="bn-save-msg" role="alert"></p>
      <p><button type="button" class="btn btn-ghost" id="bn-cancel">ยกเลิก</button> <button type="button" class="btn btn-primary" id="bn-save" disabled>บันทึก</button></p></div>`.toString();
    createIcons(review);
    const save = $('bn-save'), ack = $('bn-ack');
    let busy = false;
    const refresh = () => { save.disabled = busy || codes.some((c) => !c) || (!!ack && !ack.checked); };
    refresh();
    review.querySelectorAll('[data-pair]').forEach((s) => s.addEventListener('change', () => { codes[Number(s.getAttribute('data-pair'))] = s.value; refresh(); }));
    ack?.addEventListener('change', refresh);
    $('bn-cancel').addEventListener('click', () => { if (!busy) { review.innerHTML = ''; say('ยกเลิกแล้ว ไม่มีการบันทึก', false); } });
    save.addEventListener('click', async () => {
      if (save.disabled) return;
      busy = true; refresh(); pullBtn.disabled = true;
      try {
        await api('bill.nhso.save', { fy, ...got, codes: p.pairs.map((x, i) => ({ fund: x.fund, sub: x.sub, code: codes[i] })), ack: !!ack?.checked });
        if (root.isConnected) await mount(root, { saved: 'บันทึกแล้ว' + (d.source === 'sheet' ? ' หน้า Claim Center ยังใช้ข้อมูลจากชีท จนกว่าจะเปลี่ยนแหล่งข้อมูล' : '') });
      } catch (err) {
        busy = false; refresh(); pullBtn.disabled = false;
        const el = $('bn-save-msg');
        el.textContent = (err && err.message) || 'บันทึกไม่สำเร็จ';
        el.className = 'error-box';
      }
    });
  }

  pullBtn.addEventListener('click', async () => {
    if (pullBtn.disabled) return;
    pullBtn.disabled = true;
    review.innerHTML = '';
    say('', false);
    const stop = new AbortController();
    running = stop;
    const lines = { smt: 'รอดึง', mis: 'รอดึง' };
    const draw = () => {
      if (!root.isConnected) stop.abort(); // the admin has left the page
      if (!stop.signal.aborted) $('bn-progress').innerHTML = html`${['smt', 'mis'].map((k) => html`<li>${PART[k]}: ${lines[k]}</li>`)}`.toString();
    };
    const got = {};
    // One part after the other, so no more than the pull's own limit of requests runs at once. A failed part leaves the other.
    for (const [part, pull] of [
      ['smt', () => pullSmt(fy, { today: todayBkk(), signal: stop.signal })],
      ['mis', () => pullMis(fy, { signal: stop.signal, onProgress: (n, all) => { lines.mis = `${n}/${all} รายงาน`; draw(); } })],
    ]) {
      if (stop.signal.aborted) return;
      lines[part] = 'กำลังดึง…';
      draw();
      try {
        got[part] = await pull();
        lines[part] = part === 'smt' ? `✔ ${fmtNum(got.smt.rows.length)} แถว` : '✔ ครบทุกรายงาน';
      } catch (err) { lines[part] = `✖ ${(err && err.message) || 'ดึงไม่สำเร็จ'}`; }
      draw();
    }
    if (stop.signal.aborted) return;
    try {
      if (!got.smt && !got.mis) { say('ดึงข้อมูลไม่สำเร็จ ยังใช้ข้อมูลเดิม', true); return; }
      say('กำลังตรวจข้อมูล…', false);
      const p = await api('bill.nhso.preview', { fy, ...got });
      if (stop.signal.aborted || !root.isConnected) return;
      say(got.smt && got.mis ? '' : `ดึงได้เฉพาะ ${got.smt ? PART.smt : PART.mis} ถ้าบันทึก อีกส่วนจะใช้ข้อมูลเดิม`, false);
      drawReview(got, p);
    } catch (err) {
      say((err && err.message) || 'ตรวจข้อมูลไม่สำเร็จ', true);
    } finally { pullBtn.disabled = false; }
  });
}
