import { html } from '../html.js';
import { fmtNum } from '../format.js';

// Account codes a MAPPING row should carry, from the MOPH chart for service units ("การรับรู้ลูกหนี้-ผังบัญชี",
// กองเศรษฐกิจสุขภาพฯ). Where the slides repeat a copy error, the revenue code follows คู่มือบัญชีหน่วยบริการ สป.สธ. 2561.
// AR code -> { name, rev: the revenue codes it pairs with, kind: 'OP' | 'IP' | '*' (either) }.
// The page only warns: a hospital may hold codes this list does not know, and saving is never blocked.
const A = '1102050101.', B = '1102050102.';
const entry = (name, rev, kind) => ({ name, rev: [].concat(rev), kind });
export const AR_CHART = Object.freeze({
  [A + '102']: entry('สิ่งส่งตรวจ หน่วยงานภาครัฐ', '4301020102.103', '*'),
  [A + '103']: entry('ตรวจสุขภาพ หน่วยงานภาครัฐ', '4301020102.104', '*'),
  [A + '104']: entry('วัสดุ/อุปกรณ์/น้ำยา/เลือด หน่วยงานภาครัฐ', '4313010199.101', '*'),
  [A + '109']: entry('EMS', '4301020102.105', '*'),
  [A + '201']: entry('UC-OP ใน CUP', '4301020105.201', 'OP'),
  [A + '202']: entry('UC-IP', '4301020105.202', 'IP'),
  [A + '203']: entry('UC-OP นอก CUP ในจังหวัด', '4301020105.203', 'OP'),
  [A + '204']: entry('UC-OP นอก CUP ต่างจังหวัด', '4301020105.205', 'OP'),
  [A + '209']: entry('UC P&P', ['4301020105.223', '4301020105.241'], '*'),
  [A + '216']: entry('UC-OP บริการเฉพาะ (CR)', '4301020105.244', 'OP'),
  [A + '217']: entry('UC-IP บริการเฉพาะ (CR)', '4301020105.245', 'IP'),
  [A + '222']: entry('UC-OP Refer', '4301020105.263', 'OP'),
  [A + '223']: entry('COVID-19 OP', '4301020105.267', 'OP'),
  [A + '224']: entry('COVID-19 IP', '4301020105.268', 'IP'),
  [A + '301']: entry('ปกส. OP เครือข่าย', '4301020106.305', 'OP'),
  [A + '302']: entry('ปกส. IP เครือข่าย', '4301020106.306', 'IP'),
  [A + '303']: entry('ปกส. OP นอกเครือข่าย สังกัด สป.สธ.', '4301020106.307', 'OP'),
  [A + '304']: entry('ปกส. IP นอกเครือข่าย สังกัด สป.สธ.', '4301020106.308', 'IP'),
  [A + '307']: entry('ปกส. กองทุนทดแทน', '4301020106.311', '*'),
  [A + '308']: entry('ปกส. 72 ชั่วโมงแรก', '4301020106.312', 'IP'),
  [A + '309']: entry('ปกส. ค่าใช้จ่ายสูง/อุบัติเหตุ/ฉุกเฉิน OP', '4301020106.313', 'OP'),
  [A + '310']: entry('ปกส. ค่าใช้จ่ายสูง IP', '4301020106.314', 'IP'),
  [A + '401']: entry('กรมบัญชีกลาง OP', '4301020104.401', 'OP'),
  [A + '402']: entry('กรมบัญชีกลาง IP', '4301020104.402', 'IP'),
  [A + '501']: entry('ต่างด้าว OP', '4301020106.503', 'OP'),
  [A + '502']: entry('ต่างด้าว IP', '4301020106.504', 'IP'),
  [A + '503']: entry('ต่างด้าว OP นอก CUP', '4301020106.512', 'OP'),
  [A + '504']: entry('ต่างด้าว IP นอก CUP', '4301020106.513', 'IP'),
  [A + '505']: entry('ต่างด้าว เบิกจากส่วนกลาง OP', '4301020106.509', 'OP'),
  [A + '506']: entry('ต่างด้าว เบิกจากส่วนกลาง IP', '4301020106.514', 'IP'),
  [A + '701']: entry('ปัญหาสถานะและสิทธิ OP ใน CUP', '4301020106.709', 'OP'),
  [A + '702']: entry('ปัญหาสถานะและสิทธิ OP นอก CUP', '4301020106.701', 'OP'),
  [A + '703']: entry('ปัญหาสถานะและสิทธิ เบิกจากส่วนกลาง OP', '4301020106.703', 'OP'),
  [A + '704']: entry('ปัญหาสถานะและสิทธิ เบิกจากส่วนกลาง IP', '4301020106.710', 'IP'),
  [B + '102']: entry('สิ่งส่งตรวจ บุคคลภายนอก', '4301020102.101', '*'),
  [B + '103']: entry('ตรวจสุขภาพ บุคคลภายนอก', '4301020102.102', '*'),
  [B + '106']: entry('ชำระเงิน OP', '4301020104.106', 'OP'),
  [B + '107']: entry('ชำระเงิน IP', '4301020104.107', 'IP'),
  [B + '108']: entry('เบิกต้นสังกัด OP', '4301020104.104', 'OP'),
  [B + '109']: entry('เบิกต้นสังกัด IP', '4301020104.105', 'IP'),
  [B + '110']: entry('เบิกจ่ายตรงหน่วยงานอื่น OP', '4301020104.108', 'OP'),
  [B + '111']: entry('เบิกจ่ายตรงหน่วยงานอื่น IP', '4301020104.109', 'IP'),
  [B + '201']: entry('UC-OP นอกสังกัด สธ.', '4301020105.207', 'OP'),
  [B + '301']: entry('ปกส. OP นอกเครือข่าย ต่างสังกัด สธ.', '4301020106.309', 'OP'),
  [B + '302']: entry('ปกส. IP นอกเครือข่าย ต่างสังกัด สธ.', '4301020106.310', 'IP'),
  [B + '602']: entry('พ.ร.บ.รถ OP', '4301020104.602', 'OP'),
  [B + '603']: entry('พ.ร.บ.รถ IP', '4301020104.603', 'IP'),
  [B + '801']: entry('อปท. OP', '4301020104.801', 'OP'),
  [B + '802']: entry('อปท. IP', '4301020104.802', 'IP'),
  [B + '803']: entry('อปท. รูปแบบพิเศษ OP', '4301020104.805', 'OP'),
  [B + '804']: entry('อปท. รูปแบบพิเศษ IP', '4301020104.806', 'IP'),
});

// revenue code -> the AR codes it pairs with
const REV_AR = new Map();
for (const [ar, ref] of Object.entries(AR_CHART)) for (const rev of ref.rev) REV_AR.set(rev, (REV_AR.get(rev) || []).concat(ar));

const CODE = /^\d{10}\.\d{3}$/;
const KIND_TEXT = { OP: 'ผู้ป่วยนอก', IP: 'ผู้ป่วยใน' };
const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const or = (codes) => codes.join(' หรือ ');

// The warnings for one MAPPING row of a register of `rule` ('IPD' | 'OPD'); [] when the row matches the chart.
export function accountWarnings(row, rule) {
  const ar = text(row && row.ar_account), rev = text(row && row.rev_account);
  if (!ar && !rev) return ['ยังไม่ใส่รหัสบัญชีลูกหนี้และรายได้'];
  const ref = AR_CHART[ar] || null;
  const revOf = REV_AR.get(rev) || null;
  const arHint = revOf ? ` (รายได้ ${rev} คู่กับลูกหนี้ ${or(revOf)})` : '';
  const revHint = ref ? ` (ลูกหนี้ ${ar} คู่กับรายได้ ${or(ref.rev)})` : '';
  const out = [];
  if (!ar) out.push('ยังไม่ใส่รหัสบัญชีลูกหนี้' + arHint);
  else if (!CODE.test(ar)) out.push(`รหัสบัญชีลูกหนี้ "${ar}" ไม่ใช่รูปแบบ 10 หลัก จุด 3 หลัก${arHint}`);
  else if (!ref) out.push(`ไม่พบรหัสบัญชีลูกหนี้ ${ar} ในผังที่ใช้ตรวจ${arHint}`);
  if (!rev) { if (ar) out.push('ยังไม่ใส่รหัสบัญชีรายได้' + revHint); }
  else if (!CODE.test(rev)) out.push(`รหัสบัญชีรายได้ "${rev}" ไม่ใช่รูปแบบ 10 หลัก จุด 3 หลัก${revHint}`);
  else if (ref && !ref.rev.includes(rev)) {
    out.push(`ลูกหนี้ ${ar} (${ref.name}) ต้องคู่กับรายได้ ${or(ref.rev)} แต่ใส่ ${rev}${revOf ? ` ซึ่งเป็นรายได้ของลูกหนี้ ${or(revOf)}` : ''}`);
  }
  const want = rule === 'IPD' ? 'IP' : 'OP';
  if (ref && ref.kind !== '*' && ref.kind !== want) out.push(`ทะเบียน ${rule} แต่ ${ar} (${ref.name}) เป็นบัญชี${KIND_TEXT[ref.kind]}`);
  return out;
}

// [{ row, right_name, warnings }] for the rows that have warnings; `row` counts the given rows from 1. Rows with
// neither a right nor a group are skipped, the same rows the save leaves out.
export function checkMapping(rows, rule) {
  const out = [];
  (rows || []).forEach((r, i) => {
    if (!text(r.right_name) && !text(r.group)) return;
    const warnings = accountWarnings(r, rule);
    if (warnings.length) out.push({ row: i + 1, right_name: text(r.right_name), warnings });
  });
  return out;
}

const LIST_MAX = 20;

// The box above the MAPPING table; empty when every row matches the chart.
export function accountCheckHtml(issues) {
  if (!issues || !issues.length) return html``;
  const more = issues.length - LIST_MAX;
  return html`<div class="mp-check" role="note"><p><span class="badge badge-warn">ควรตรวจ</span> รหัสบัญชี ${fmtNum(issues.length)} แถวไม่ตรงผังบัญชี สป.สธ. — บันทึกได้ แต่รายงานตามบัญชีจะใช้รหัสตามที่บันทึก แถวที่ควรตรวจมีพื้นสีเหลืองในตาราง</p>
    <ul>${issues.slice(0, LIST_MAX).map((i) => html`<li><strong>${i.right_name || `แถวที่ ${i.row}`}</strong>: ${i.warnings.join(' · ')}</li>`)}</ul>
    ${more > 0 ? html`<p class="muted">และอีก ${fmtNum(more)} แถว</p>` : ''}</div>`;
}
