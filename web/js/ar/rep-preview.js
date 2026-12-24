// The REP preview of one staged import (ar.import.preview of kind REP): periods, matched, not found, repeats and the CR
// rows to place. Drawn by the per-register REP pages (views/ar-rep.js, views/ar-opd-rep.js) and by the import hub's
// step 2, which draws one per register and payer inside a <details> under its own heading (heading: false).
import { html } from '../html.js';
import { fmtNum, fmtBaht } from '../format.js';

// exportId: the id of the "ไม่พบรายใน IRIS" export button (a page with several previews gives each its own).
export function repPreviewHtml(pv, { exportId = 'r-export', heading = true } = {}) {
  const refs = (pv.refs || []).map((r) => html`<tr><td>${r.ref}</td><td class="num">${fmtNum(r.rows)}</td><td class="num">${fmtBaht(r.comp)}</td></tr>`);
  const m = pv.matched || {}, d = pv.dup || {}, cm = pv.crMissing || {}, cd = pv.crDup || {};
  return html`${heading ? html`<h2>ตรวจก่อนนำเข้า</h2>` : ''}
    <div class="table-wrap"><table><thead><tr><th>งวด</th><th class="num">แถว</th><th class="num">ยอดชดเชย</th></tr></thead><tbody>${refs}</tbody></table></div>
    <ul><li>จับคู่ได้ ${fmtNum(m.n)} ราย · ชดเชย ${fmtBaht(m.comp)} · ส่วน CR ${fmtBaht(m.cr)}</li>
      <li>ไม่พบรายใน IRIS ${fmtNum(pv.notFoundTotal)} ราย</li>
      <li>ซ้ำ (มีผลงวดนี้แล้ว ข้าม) ${fmtNum(d.n)} ราย · ${fmtBaht(d.comp)}</li>
      <li>ไม่มีแถว CR ให้ลง ${fmtNum(cm.n)} ราย · ${fmtBaht(cm.amount)}${cd.n ? html` · CR ซ้ำ ${fmtNum(cd.n)} ราย · ${fmtBaht(cd.amount)}` : ''}</li>
      ${pv.merged ? html`<li>รวมแถวซ้ำในไฟล์ ${fmtNum(pv.merged)} แถว</li>` : ''}</ul>
    ${pv.received?.refs ? html`<div class="imp-warn">ไฟล์นี้มี ${fmtNum(pv.received.refs)} งวดที่ลงรับเงินแล้ว: ${fmtNum(pv.received.cases)} รายที่จับคู่ได้ในงวดนั้นจะนับเป็นชำระแล้วทันทีหลังนำเข้า (เมื่อทุกงวดของรายนั้นลงรับแล้ว)</div>` : ''}
    ${pv.notFoundTotal ? html`<button type="button" class="btn" id="${exportId}">ส่งออก "ไม่พบรายใน IRIS"</button>${pv.notFoundTotal > (pv.notFound || []).length ? html` <span class="muted">ส่งออกได้ ${fmtNum(pv.notFound.length)} รายแรก</span>` : ''}` : ''}`.toString();
}
