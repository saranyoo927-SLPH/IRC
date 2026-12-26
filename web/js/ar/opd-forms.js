// Column-template forms and import warnings of the OPD pages (R2). The *Html and *Form helpers are pure (no DOM);
// readTypedForm and bindTypedForm take the rendered form element and are called by the pages only.
// Nothing here renders an HN, VN or patient name: warnings carry counts, row numbers, right names and file names.
import { html, raw } from '../html.js';
import { fmtNum, fmtDateBE } from '../format.js';
import { normText, round2 } from './util.js';
import { AR_REGS, normRight } from './registers.js';
import { columnIndex } from './rep-map.js';
import { vnDateTime, matchTypedTemplate } from './opd-map.js';

export const TYPE_TEXT = { SETUP: 'ไฟล์ตั้งหนี้', CR: 'ไฟล์แถว CR', REP: 'REP/Statement', MIGRATE: 'ทะเบียนเดิม' };
export const VN_CONFIRM = 'วันเวลาที่ถอดจาก VN ถูกต้อง';
export const VN_CONFIRM_MSG = `กรุณาตรวจตัวอย่างวันเวลาที่ถอดจาก VN แล้วติ๊ก "${VN_CONFIRM}" ก่อนบันทึกแม่แบบ`;
export const TEMPLATE_NAME_MAX = 60;
export const HEADER_ROW_MAX = 15; // matchTypedTemplate looks for a header in the first 15 rows
const COL_MAX = 80;
const COLS_MAX = 10;
const FACTOR_MAX = 100000;
const LIST_MAX = 5;
const textOf = (v) => String(v ?? '').trim();
const fail = (error) => ({ spec: null, error });
const amountOf = (v) => { const s = textOf(v).replace(/,/g, ''); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
const hhmmText = (t) => `${t.slice(0, 2)}:${t.slice(2)}`;

// The visit key of a form: HN + date (+ time), HN + VN (date and time decoded from the VN), or one key column.
function keyOf(type, v) {
  const hn = textOf(v.hn);
  if (v.keyMode === 'hnDateTime') {
    const date = textOf(v.date), time = textOf(v.time);
    if (!hn) return { error: 'กรุณาเลือกคอลัมน์ HN' };
    if (!date) return { error: 'กรุณาเลือกคอลัมน์วันที่รับบริการ' };
    if (!time && type === 'SETUP') return { error: 'ไฟล์ตั้งหนี้ต้องมีเวลาของทุกครั้งบริการ กรุณาเลือกคอลัมน์เวลา หรือใช้วันเวลาจาก VN' };
    if (!time && type === 'MIGRATE') return { error: 'ทะเบียนเดิมต้องมีเวลาของทุกครั้งบริการ กรุณาเลือกคอลัมน์เวลา หรือใช้วันเวลาจาก VN' };
    return { key: time ? { hn, date, time } : { hn, date } };
  }
  if (v.keyMode === 'hnVn') {
    const vn = textOf(v.vn);
    if (!hn) return { error: 'กรุณาเลือกคอลัมน์ HN' };
    if (!vn) return { error: 'กรุณาเลือกคอลัมน์ VN' };
    return { key: { hn, vn } };
  }
  if (v.keyMode === 'col') {
    const col = textOf(v.keyCol);
    return col ? { key: { col } } : { error: 'กรุณาเลือกคอลัมน์คีย์' };
  }
  return { error: 'กรุณาเลือกวิธีระบุครั้งบริการ' };
}

function setupFields(v) {
  const right = textOf(v.right);
  if (!right) return { error: 'กรุณาเลือกคอลัมน์ชื่อสิทธิ' };
  let amount;
  if (v.amountMode === 'col') {
    const col = textOf(v.amountCol);
    if (!col) return { error: 'กรุณาเลือกคอลัมน์ภาระหนี้' };
    amount = { col };
  } else if (v.amountMode === 'parts') {
    const cost = textOf(v.cost);
    if (!cost) return { error: 'กรุณาเลือกคอลัมน์ค่าใช้จ่าย' };
    amount = { cost };
    for (const f of ['discount', 'paid']) if (textOf(v[f])) amount[f] = textOf(v[f]);
  } else return { error: 'กรุณาเลือกที่มาของภาระหนี้' };
  const out = {};
  if (v.keyMode !== 'hnVn' && textOf(v.vnCol)) out.vn = textOf(v.vnCol); // with a VN key the VN comes from the key
  if (textOf(v.name)) out.name = textOf(v.name);
  return { fields: { ...out, right, amount } };
}

function crFields(v) {
  const col = textOf(v.amountCol);
  if (v.amountMode === 'col') return col ? { fields: { amount: { col, factor: 1 } } } : { error: 'กรุณาเลือกคอลัมน์ยอด' };
  if (v.amountMode === 'factor') {
    if (!col) return { error: 'กรุณาเลือกคอลัมน์จำนวน' };
    const factor = amountOf(v.factor);
    if (factor === null || factor <= 0 || factor > FACTOR_MAX) return { error: `ตัวคูณต้องมากกว่า 0 และไม่เกิน ${fmtNum(FACTOR_MAX)}` };
    return { fields: { amount: { col, factor } } };
  }
  if (v.amountMode === 'fixed') {
    const fixed = amountOf(v.fixed);
    if (fixed === null || round2(fixed) <= 0) return { error: 'ยอดคงที่ต่อแถวต้องมากกว่า 0 บาท' };
    return { fields: { amount: { fixed: round2(fixed) } } };
  }
  return { error: 'กรุณาเลือกวิธีคิดยอด CR' };
}

function repFields(v) {
  const comp = (v.comp || []).map(textOf).filter(Boolean);
  if (!comp.length) return { error: 'กรุณาเลือกคอลัมน์ยอดชดเชยอย่างน้อย 1 คอลัมน์' };
  const cr = (v.cr || []).map(textOf).filter(Boolean);
  if (comp.length > COLS_MAX || cr.length > COLS_MAX) return { error: `เลือกคอลัมน์ได้ไม่เกิน ${COLS_MAX} คอลัมน์` };
  let ref;
  if (v.refMode === 'col') {
    const col = textOf(v.refCol);
    if (!col) return { error: 'กรุณาเลือกคอลัมน์เลขงวด' };
    ref = { col };
  } else if (v.refMode === 'fileName') ref = { fileName: true };
  else if (v.refMode === 'fixed') ref = { fixed: true };
  else return { error: 'กรุณาเลือกที่มาของเลขงวด' };
  return { fields: { ref, comp, cr } };
}

// MIGRATE: the legacy register's columns. Key, right and setup are needed; every other column is optional and left out when blank.
const MIGRATE_OPTIONAL = [['mAdj', 'adj'], ['mRef', 'ref'], ['mComp', 'comp'], ['mReceived', 'received'], ['mReceipt', 'receipt'], ['mDue', 'due'], ['mNet', 'net'], ['mPaidAmt', 'paidAmt'], ['mOutstanding', 'outstanding']];
function migrateFields(v) {
  const right = textOf(v.right), setup = textOf(v.mSetup);
  if (!right) return { error: 'กรุณาเลือกคอลัมน์ชื่อสิทธิ' };
  if (!setup) return { error: 'กรุณาเลือกคอลัมน์ยอดตั้งหนี้' };
  const out = {};
  if (v.keyMode !== 'hnVn' && textOf(v.vnCol)) out.vn = textOf(v.vnCol);
  if (textOf(v.name)) out.name = textOf(v.name);
  out.right = right; out.setup = setup;
  for (const [k, f] of MIGRATE_OPTIONAL) if (textOf(v[k])) out[f] = textOf(v[k]);
  return { fields: out };
}

const FIELDS = { SETUP: setupFields, CR: crFields, REP: repFields, MIGRATE: migrateFields };

// Every column-name string of a spec, for the length check.
const namesOf = (x) => (typeof x === 'string' ? [x] : Array.isArray(x) ? x.flatMap(namesOf) : x && typeof x === 'object' ? Object.values(x).flatMap(namesOf) : []);

// Form values -> { spec, error }: spec in the shape ar.templates.save keeps (optional fields left out), or a Thai error.
export function typedTemplateFromForm(type, values) {
  const v = values || {};
  if (!FIELDS[type]) return fail('ไม่รู้จักชนิดแม่แบบนี้');
  const k = keyOf(type, v);
  if (k.error) return fail(k.error);
  const f = FIELDS[type](v);
  if (f.error) return fail(f.error);
  const spec = { type, key: k.key, ...f.fields };
  if (namesOf({ ...spec, type: '' }).some((n) => n.length > COL_MAX)) return fail(`ชื่อคอลัมน์ยาวเกิน ${COL_MAX} ตัวอักษร`);
  return { spec, error: null };
}

// The spec a page saves: a VN key also needs the ticked confirmation of the decoded samples (values.vnOk).
export function confirmedSpec(type, values) {
  const r = typedTemplateFromForm(type, values);
  if (!r.error && r.spec.key.vn !== undefined && !values.vnOk) return fail(VN_CONFIRM_MSG);
  return r;
}

const options = (cols, sel) => html`<option value="">เลือก</option>${cols.map((h) => html`<option value="${h}" ${h === normText(sel) ? raw('selected') : ''}>${h}</option>`)}`;
const modes = (list, sel) => list.map(([v, label]) => html`<option value="${v}" ${v === sel ? raw('selected') : ''}>${label}</option>`);
// show = 'km:hnDateTime hnVn' etc.: the field shows only while that mode select has one of the values (bindTypedForm)
const showAttr = (show) => (show ? html` data-show="${show}"` : '');
const selField = (id, label, cols, sel, show) => html`<div class="field"${showAttr(show)}><label for="${id}">${label}</label><select id="${id}">${options(cols, sel)}</select></div>`;
const inField = (id, label, value, show) => html`<div class="field"${showAttr(show)}><label for="${id}">${label}</label><input id="${id}" inputmode="decimal" value="${value}" autocomplete="off"></div>`;
const checkList = (name, cols, picked) => html`<div class="check-grid">${cols.map((h) => html`<label><input type="checkbox" name="${name}" value="${h}" ${picked.map(normText).includes(h) ? raw('checked') : ''}> ${h}</label>`)}</div>`;
// The service date column: 'วันรับรักษา' or a 'วันที่…' column, never the payment date.
const DATE_COL_RE = /^(?!.*เงิน)(วันรับ|.*วันที่)/;
// A saved spec shows exactly its own columns; a new form starts from a guess by header name.
const guess = (cols, re) => cols.find((h) => re.test(h)) || '';
const pick = (cols, spec, val, re) => val || (spec ? '' : guess(cols, re));

export const CR_HINT_OPD = 'เลือกคอลัมน์ส่วน CR เฉพาะเมื่อคอลัมน์ยอดชดเชยที่เลือกไม่รวม CR ถ้าคอลัมน์ยอดชดเชยเป็นยอดรวมอยู่แล้ว อย่าเพิ่มคอลัมน์ CR เพราะยอด CR จะถูกนับซ้ำ';

// The right-name column of a setup file, best first: HOSxP's export also has ปิดสิทธิ and สิทธิหลัก (a code), which are not names.
const SETUP_RIGHT_RE = [/^ชื่อสิทธิ/, /^สิทธิย่อย/];

function setupPart(cols, spec) {
  const s = spec || {};
  const a = s.amount || {};
  const am = a.cost !== undefined ? 'parts' : 'col';
  return html`<div class="filters">
    ${selField('t-vncol', 'คอลัมน์ VN (ไม่บังคับ)', cols, pick(cols, spec, s.vn, /^vn$/i), 'km:hnDateTime col')}
    ${selField('t-pname', 'คอลัมน์ชื่อผู้ป่วย (ไม่บังคับ)', cols, pick(cols, spec, s.name, /^ชื่อ(?!สิทธิ)/))}
    ${selField('t-right', 'คอลัมน์ชื่อสิทธิ', cols, pick(cols, spec, s.right, SETUP_RIGHT_RE.find((re) => guess(cols, re)) || /สิทธิ/))}
    <div class="field"><label for="t-amode">ภาระหนี้มาจาก</label><select id="t-amode">${modes([['col', 'คอลัมน์ภาระหนี้'], ['parts', 'ค่าใช้จ่าย − ส่วนลด − ชำระแล้ว']], am)}</select></div>
    ${selField('t-acol', 'คอลัมน์ภาระหนี้', cols, a.col || '', 'am:col')}
    ${selField('t-cost', 'คอลัมน์ค่าใช้จ่าย', cols, a.cost || '', 'am:parts')}
    ${selField('t-discount', 'คอลัมน์ส่วนลด (ถ้ามี)', cols, a.discount || '', 'am:parts')}
    ${selField('t-paid', 'คอลัมน์ชำระแล้ว (ถ้ามี)', cols, a.paid || '', 'am:parts')}</div>`;
}

const MIGRATE_COLS = [['t-msetup', 'คอลัมน์ยอดตั้งหนี้', 'setup', /ตั้งหนี้|ภาระ/], ['t-madj', 'คอลัมน์ปรับปรุง (ถ้ามี)', 'adj', /ปรับปรุง/],
  ['t-mref', 'คอลัมน์เลขงวด REP (ถ้ามี)', 'ref', /งวด|rep/i], ['t-mcomp', 'คอลัมน์ยอดชดเชย (ถ้ามี)', 'comp', /ชดเชย/],
  ['t-mreceived', 'คอลัมน์วันที่รับเงิน (ถ้ามี)', 'received', /วันที่รับ/], ['t-mreceipt', 'คอลัมน์เลขที่ใบเสร็จ (ถ้ามี)', 'receipt', /ใบเสร็จ/],
  ['t-mdue', 'คอลัมน์ภาระหนี้ ไว้เทียบยอด (ถ้ามี)', 'due', null], ['t-mnet', 'คอลัมน์ลูกหนี้รอชำระ ไว้เทียบยอด (ถ้ามี)', 'net', null],
  ['t-mpaidamt', 'คอลัมน์ยอดรับชำระ ไว้เทียบยอด (ถ้ามี)', 'paidAmt', null], ['t-moutstanding', 'คอลัมน์ลูกหนี้คงเหลือ ไว้เทียบยอด (ถ้ามี)', 'outstanding', null]];

function migratePart(cols, spec) {
  const s = spec || {};
  return html`<div class="filters">
    ${selField('t-vncol', 'คอลัมน์ VN (ไม่บังคับ)', cols, pick(cols, spec, s.vn, /^vn$/i), 'km:hnDateTime col')}
    ${selField('t-pname', 'คอลัมน์ชื่อผู้ป่วย (ไม่บังคับ)', cols, pick(cols, spec, s.name, /^ชื่อ(?!สิทธิ)/))}
    ${selField('t-right', 'คอลัมน์ชื่อสิทธิ', cols, pick(cols, spec, s.right, /สิทธิ/))}
    ${MIGRATE_COLS.map(([id, label, f, re]) => selField(id, label, cols, re ? pick(cols, spec, s[f], re) : s[f] || ''))}</div>`;
}

function crPart(cols, s) {
  const a = s.amount || {};
  const am = a.fixed !== undefined ? 'fixed' : a.factor !== undefined && a.factor !== 1 ? 'factor' : 'col';
  return html`<div class="filters">
    <div class="field"><label for="t-amode">วิธีคิดยอด CR</label><select id="t-amode">${modes([['col', 'คอลัมน์ยอด'], ['factor', 'จำนวน × ตัวคูณ'], ['fixed', 'ยอดคงที่ต่อแถว']], am)}</select></div>
    ${selField('t-acol', 'คอลัมน์ยอดหรือจำนวน', cols, a.col || '', 'am:col factor')}
    ${inField('t-factor', 'ตัวคูณ (บาทต่อหน่วย)', am === 'factor' ? a.factor : '', 'am:factor')}
    ${inField('t-fixed', 'ยอดต่อแถว (บาท)', am === 'fixed' ? a.fixed : '', 'am:fixed')}</div>`;
}

function repPart(cols, s, payers) {
  const ref = s.ref || { fileName: true };
  const rm = ref.col !== undefined ? 'col' : ref.fixed ? 'fixed' : 'fileName';
  return html`<div class="filters">
    <div class="field"><label for="t-refmode">เลขงวดมาจาก</label><select id="t-refmode">${modes([['col', 'คอลัมน์ในไฟล์'], ['fileName', 'ชื่อไฟล์'], ['fixed', 'พิมพ์เอง']], rm)}</select></div>
    ${selField('t-refcol', 'คอลัมน์เลขงวด', cols, ref.col || '', 'rm:col')}
    <div class="field" data-show="rm:fixed"><label for="t-fixedref">เลขงวด</label><input id="t-fixedref" maxlength="64" autocomplete="off"></div>
    <div class="field"><label for="t-payer">ผู้จ่าย</label><select id="t-payer">${payers.some((p) => p.sel) ? '' : html`<option value="">เลือกผู้จ่าย</option>`}${payers.map((p) => html`<option value="${p.v}" ${p.sel ? raw('selected') : ''}>${p.v}</option>`)}</select></div></div>
    <fieldset><legend>คอลัมน์ยอดชดเชย (รวมกัน)</legend>${checkList('t-comp', cols, s.comp || [])}</fieldset>
    <fieldset><legend>คอลัมน์ส่วน CR (ถ้ามี)</legend><p class="imp-warn">${CR_HINT_OPD}</p>${checkList('t-cr', cols, s.cr || [])}</fieldset>`;
}

// The column form of one template type. headers: the header row's cells (text); spec: a saved spec to show, or null.
// payers [{ v, sel }] is used by REP only.
export function typedTemplateFormHtml(type, headers, spec, { payers = [], tplName = '' } = {}) {
  const cols = [...new Set((headers || []).map(normText).filter(Boolean))];
  const s = spec || {};
  const k = s.key || {};
  const km = k.col !== undefined ? 'col' : k.vn !== undefined ? 'hnVn' : 'hnDateTime';
  const part = type === 'SETUP' ? setupPart(cols, spec) : type === 'CR' ? crPart(cols, s) : type === 'MIGRATE' ? migratePart(cols, spec) : repPart(cols, s, payers);
  const timeLabel = type === 'SETUP' || type === 'MIGRATE' ? 'คอลัมน์เวลา' : 'คอลัมน์เวลา (ถ้ามี)';
  return html`<form id="t-form" class="card-inner" data-type="${type}">
    <div class="filters">
      <div class="field"><label for="t-keymode">ระบุครั้งบริการด้วย</label><select id="t-keymode">${modes([['hnDateTime', 'HN + วันที่ + เวลา'], ['hnVn', 'HN + วันเวลาจาก VN'], ['col', 'คอลัมน์คีย์ (HN วันที่ เวลา)']], km)}</select></div>
      ${selField('t-hn', 'คอลัมน์ HN', cols, pick(cols, spec, k.hn, /^hn$/i), 'km:hnDateTime hnVn')}
      ${selField('t-date', 'คอลัมน์วันที่รับบริการ', cols, pick(cols, spec, k.date, DATE_COL_RE), 'km:hnDateTime')}
      ${selField('t-time', timeLabel, cols, pick(cols, spec, k.time, /เวลา/), 'km:hnDateTime')}
      ${selField('t-vn', 'คอลัมน์ VN (ถอดวันเวลา)', cols, pick(cols, spec, k.vn, /^vn$/i), 'km:hnVn')}
      ${selField('t-keycol', 'คอลัมน์คีย์', cols, k.col || '', 'km:col')}</div>
    <div id="t-vnbox" data-show="km:hnVn" aria-live="polite"></div>
    ${part}
    <div class="filters"><div class="field"><label for="t-tpl">ชื่อแม่แบบ</label><input id="t-tpl" maxlength="${TEMPLATE_NAME_MAX}" value="${tplName}" autocomplete="off"></div>
      <button type="button" class="btn" id="t-save">บันทึกแม่แบบ</button>
      <button type="submit" class="btn btn-primary">อ่านข้อมูล</button></div></form>`.toString();
}

// DOM (pages only): the form values typedTemplateFromForm / confirmedSpec read.
export function readTypedForm(form) {
  const val = (id) => textOf(form.querySelector(`#${id}`)?.value);
  const checked = (name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((c) => c.value);
  return {
    keyMode: val('t-keymode'), hn: val('t-hn'), date: val('t-date'), time: val('t-time'), vn: val('t-vn'), keyCol: val('t-keycol'),
    vnCol: val('t-vncol'), name: val('t-pname'), right: val('t-right'), amountMode: val('t-amode'), amountCol: val('t-acol'),
    cost: val('t-cost'), discount: val('t-discount'), paid: val('t-paid'), factor: val('t-factor'), fixed: val('t-fixed'),
    refMode: val('t-refmode'), refCol: val('t-refcol'), fixedRef: val('t-fixedref'), comp: checked('t-comp'), cr: checked('t-cr'),
    mSetup: val('t-msetup'), mAdj: val('t-madj'), mRef: val('t-mref'), mComp: val('t-mcomp'), mReceived: val('t-mreceived'), mReceipt: val('t-mreceipt'),
    mDue: val('t-mdue'), mNet: val('t-mnet'), mPaidAmt: val('t-mpaidamt'), mOutstanding: val('t-moutstanding'),
    payer: val('t-payer'), tplName: val('t-tpl'), vnOk: !!form.querySelector('#t-vnok')?.checked,
  };
}

// DOM (pages only): shows the fields of the chosen modes and, for a VN key, the decoded samples of the sheet's rows.
export function bindTypedForm(form, rows, headerRow) {
  const MODE = { km: 't-keymode', am: 't-amode', rm: 't-refmode' };
  const sync = () => form.querySelectorAll('[data-show]').forEach((el) => {
    const [m, list] = el.dataset.show.split(':');
    el.hidden = !list.split(' ').includes(form.querySelector(`#${MODE[m]}`)?.value);
  });
  const samples = () => {
    const v = readTypedForm(form);
    form.querySelector('#t-vnbox').innerHTML = v.keyMode === 'hnVn' && v.vn ? vnSampleHtml(vnSamplesOf(rows, headerRow, v.vn)) : '';
  };
  form.addEventListener('change', (e) => {
    sync();
    if (e.target.id === 't-keymode' || e.target.id === 't-vn') samples();
  });
  sync(); samples();
}

// The first `limit` data rows with a VN under the column -> [{ row (1-based sheet row), vn }].
export function vnSamplesOf(rows, headerRow, vnCol, limit = LIST_MAX) {
  const c = columnIndex((rows || [])[headerRow] || [], vnCol);
  const out = [];
  if (c < 0) return out;
  for (let r = headerRow + 1; r < rows.length && out.length < limit; r++) {
    const vn = normText((rows[r] || [])[c]);
    if (vn) out.push({ row: r + 1, vn });
  }
  return out;
}

// The date and time decoded from each sample VN (B.E. date, never the HN or VN), and the confirmation the page needs
// before it saves a VN-key template. Without any decodable VN there is nothing to confirm.
export function vnSampleHtml(samples) {
  const list = (samples || []).map((s) => ({ row: s.row, t: vnDateTime(s.vn) }));
  if (!list.length) return html`<div class="imp-warn">ไม่พบ VN ในแถวข้อมูล ตรวจคอลัมน์ VN และแถวหัวคอลัมน์</div>`.toString();
  const body = list.map((x) => html`<tr><td class="num">${fmtNum(x.row)}</td><td>${x.t ? `${fmtDateBE(x.t.ymd)} ${hhmmText(x.t.hhmm)}` : 'ถอดไม่ได้'}</td></tr>`);
  return html`<p class="muted">ตัวอย่างวันเวลาที่ถอดจาก VN ${fmtNum(list.length)} แถวแรก เทียบกับวันเวลารับบริการในไฟล์ก่อนบันทึกแม่แบบ</p>
    <div class="table-wrap"><table><thead><tr><th class="num">แถวที่</th><th>วันเวลารับบริการ</th></tr></thead><tbody>${body}</tbody></table></div>
    ${list.some((x) => x.t) ? html`<label class="ar-check"><input type="checkbox" id="t-vnok"> ${VN_CONFIRM}</label>`
    : html`<div class="imp-warn">ถอดวันเวลาจาก VN ไม่ได้ (VN ต้องเป็นเลข 12 หลักแบบ ปปดดววชชนนวว) ตรวจว่าเลือกคอลัมน์ VN ถูกต้อง</div>`}`.toString();
}

// A main-right code (UCS, OFC, SSS …) in place of a right name: the template reads HOSxP's สิทธิหลัก. Each code covers rights
// of several accounts, so it must not go into MAPPING.
const MAIN_RIGHT_CODE_RE = /^[A-Z]{3}$/;
const MAIN_RIGHT_HINT = 'แม่แบบอ่านคอลัมน์ "สิทธิหลัก" ซึ่งเป็นรหัส (เช่น UCS) ไม่ใช่ชื่อสิทธิ อย่านำรหัสเหล่านี้ไปใส่ใน MAPPING ให้ไปที่หน้า "นำเข้าข้อมูลตั้งหนี้" เลือกไฟล์ กด "จับคอลัมน์ใหม่" เลือก "คอลัมน์ชื่อสิทธิ" เป็น "สิทธิย่อย" แล้วกด "บันทึกแม่แบบ" ด้วยชื่อเดิมเพื่อบันทึกทับแม่แบบเดิม จากนั้นตรวจไฟล์ใหม่';

// combineOpdSetup's skippedRights [{ right, n }] -> the rights left out of this register, five then a count.
// With owners (Map normRight(right) -> register) each right says which OPD register has it, or that none does; the rights
// no register has are listed first. `title` heads the box and `hint` ends it (the all-registers page names no register);
// when a main-right code is among the rights, MAIN_RIGHT_HINT replaces the advice to add them to MAPPING.
export function skippedRightsHtml(list, owners = null, {
  title = 'สิทธิไม่อยู่ในทะเบียนนี้ (ไม่นำเข้า)', hint = 'ถ้าเป็นสิทธิของทะเบียนนี้ที่ตกหล่น ให้เพิ่มเข้า MAPPING ที่หน้าตั้งค่าลูกหนี้ แล้วตรวจไฟล์ใหม่',
} = {}) {
  const l = list || [];
  if (!l.length) return '';
  const coded = l.some((x) => MAIN_RIGHT_CODE_RE.test(x.right));
  const ownerOf = (x) => (owners ? owners.get(normRight(x.right)) : undefined);
  const shown = owners ? [...l.filter((x) => !ownerOf(x)), ...l.filter((x) => ownerOf(x))] : l;
  const lost = owners ? l.filter((x) => !ownerOf(x)).length : 0;
  const tail = (x) => {
    if (!owners) return '';
    const o = ownerOf(x);
    return o ? html` · อยู่ในทะเบียน ${AR_REGS[o].short}` : html` · <strong>ไม่อยู่ในทะเบียน OPD ใดเลย</strong>`;
  };
  return html`<div class="imp-warn" role="status"><strong>${title}</strong>
    ${lost && !coded ? html`<div>มี ${fmtNum(lost)} สิทธิที่ไม่อยู่ในทะเบียน OPD ใดเลย ครั้งบริการของสิทธิเหล่านี้จะไม่ถูกตั้งหนี้ในทะเบียนใด ให้เพิ่มเข้า MAPPING ของทะเบียนที่ถูกต้อง</div>` : ''}
    <ul>${shown.slice(0, LIST_MAX).map((x) => html`<li>${x.right || '(ไม่ระบุสิทธิ)'} · ${fmtNum(x.n)} ครั้ง${tail(x)}</li>`)}</ul>
    ${l.length > LIST_MAX ? html`<div>และอีก ${fmtNum(l.length - LIST_MAX)} สิทธิ</div>` : ''}
    <div>${coded ? MAIN_RIGHT_HINT : hint}</div></div>`.toString();
}

// Backend positions (1-based into the rows sent) -> the sheet rows they came from (rowNos of applyOpdRepTemplate, from the
// snapshot of what was sent); a position outside the rows sent is dropped.
export function sheetRowsOf(positions, rowNos) {
  const nos = rowNos || [];
  return (positions || []).map((p) => nos[p - 1]).filter((n) => Number.isInteger(n));
}

// The ambiguous rows of the REP preview: { n, rows: sheet row numbers (sheetRowsOf of the backend's first 100), where? }.
// where, when given, is the text that names those rows (with their sheets, when they came from several).
export function ambiguousHtml(amb) {
  if (!amb || !(Number(amb.n) > 0)) return '';
  const rows = amb.rows || [];
  return html`<div class="imp-warn" role="status">กำกวม ${fmtNum(amb.n)} แถว (HN เดียวหลายครั้งในวันเดียว ไฟล์ไม่มีเวลา) ไม่ลงผล
    <div>${amb.where ?? `แถวที่ ${rows.join(', ')}`}${amb.n > rows.length ? ` (แสดง ${fmtNum(rows.length)} แถวแรก)` : ''}</div></div>`.toString();
}

// Plain-text warnings of combineOpdSetup: one per non-zero stat, and one per file whose visits replaced an older file's.
// The CR rows it could not place (crAmbiguous, crNotFound) are shown with their sheet rows by crUnplacedHtml.
export function opdSetupWarnings(stats, winners) {
  const s = stats || {};
  const warns = [];
  const add = (n, text) => { if (Number(n) > 0) warns.push(text(fmtNum(n))); };
  add(s.dupAcross, (n) => `ครั้งบริการซ้ำข้ามไฟล์ตั้งหนี้ ${n} ครั้ง (ใช้ไฟล์ที่วันที่ไฟล์ใหม่กว่า)`);
  for (const w of winners || []) add(w.n, (n) => `ไฟล์ ${w.name} ใช้แทนไฟล์เก่า ${n} ครั้งบริการ`);
  add(s.dupWithin, (n) => `ครั้งบริการเดียวกันหลายแถวในไฟล์เดียว ${n} ครั้ง — รวมยอดแล้ว`);
  add(s.crDupAcross, (n) => `ครั้งบริการที่มีแถว CR ในหลายไฟล์ของแม่แบบ CR เดียวกัน ${n} ครั้ง (ใช้ไฟล์ที่วันที่ไฟล์ใหม่กว่า ไม่รวมซ้ำ)`);
  add(s.crOverGross, (n) => `ยอด CR เกินภาระหนี้ ${n} ครั้งบริการ (ไม่นำ CR มาใช้)`);
  add(s.crNegative, (n) => `ยอด CR ติดลบ ${n} ครั้งบริการ (ไม่นำ CR มาใช้ ตรวจไฟล์ CR)`);
  add(s.dupCrFiles, (n) => `ไฟล์ CR ซ้ำ ${n} ไฟล์ (ข้ามไฟล์ที่เหมือนกันทุกแถว)`);
  add(s.zero, (n) => `มียอด 0 บาท ${n} ครั้งบริการ`);
  add(s.negative, (n) => `มียอดติดลบ ${n} ครั้งบริการ`);
  return warns;
}

// CR rows combineOpdSetup could not place, each kind with its rows per file ([{ name, n, rows: the first 100 sheet rows }]):
// file names and row numbers only, never an HN. `notFoundWhy` says why a CR row found no visit (the all-registers page
// places CR rows in OPD_UC only).
export function crUnplacedHtml(stats, ambiguousRows, notFoundRows, { notFoundWhy = 'ไม่มีในไฟล์ตั้งหนี้ที่เลือก หรือครั้งบริการนั้นเป็นสิทธิที่ไม่อยู่ในทะเบียนนี้' } = {}) {
  const s = stats || {};
  const block = (n, title, files) => (Number(n) > 0 ? html`<div class="imp-warn" role="status">${title(fmtNum(n))}
    ${(files || []).map((f) => html`<div>${f.name}: แถวที่ ${f.rows.join(', ')}${f.n > f.rows.length ? ` (แสดง ${fmtNum(f.rows.length)} แถวแรก)` : ''}</div>`)}</div>` : '');
  return html`${block(s.crAmbiguous, (n) => `แถว CR กำกวม ${n} แถว (ไฟล์ไม่มีเวลา และ HN มีหลายครั้งบริการในวันนั้น ไม่ว่าสิทธิใด ไม่นำมาใช้)`, ambiguousRows)}${
    block(s.crNotFound, (n) => `แถว CR ที่ไม่พบครั้งบริการ ${n} แถว (${notFoundWhy} ไม่นำมาใช้)`, notFoundRows)}`.toString().trim();
}

// Rows of a file the reader could not use (column name and row number only): the first five, then a count.
export function rowErrorsHtml(errors) {
  const e = errors || [];
  if (!e.length) return '';
  return html`<div class="imp-warn">แถวที่อ่านไม่ได้ ${fmtNum(e.length)} แถว (ไม่นำเข้า แก้ไฟล์แล้วเลือกใหม่)
    ${e.slice(0, LIST_MAX).map((x) => html`<div>${x}</div>`)}${e.length > LIST_MAX ? html`<div>และอีก ${fmtNum(e.length - LIST_MAX)} แถว</div>` : ''}</div>`.toString();
}

// A first guess at the header row: the row (within the first 15) with the most text cells that are not numbers.
export function guessHeaderRow(rows, limit = HEADER_ROW_MAX) {
  let best = 0, most = 0;
  for (let r = 0; r < Math.min((rows || []).length, limit); r++) {
    const n = (rows[r] || []).filter((v) => typeof v === 'string' && normText(v) !== '' && Number.isNaN(Number(normText(v).replace(/,/g, '')))).length;
    if (n > most) { best = r; most = n; }
  }
  return best;
}

export const headersAt = (rows, headerRow) => ((rows || [])[headerRow] || []).map(normText);

// The header row a user typed (1-based) -> its 0-based index within the first 15 rows of the sheet, or null.
export function headerRowFrom(value, rows) {
  const n = Number(value), max = Math.min(HEADER_ROW_MAX, (rows || []).length);
  return Number.isInteger(n) && n >= 1 && n <= max ? n - 1 : null;
}

// Templates of the given types that fit some sheet of a workbook model -> [{ ...template, type, sheet, headerRow }].
export function fileCandidates(model, templates, types) {
  const out = [];
  for (const sheet of model.sheetNames || []) {
    const rows = model.sheets[sheet]?.rows || [];
    for (const type of types) for (const c of matchTypedTemplate(rows, templates, type).candidates) out.push({ ...c, type, sheet });
  }
  return out;
}

// Sheet, header row (1-based on screen) and, when there is a choice, the file type of a file being mapped.
export function sourceBarHtml({ sheets = [], sheet = '', headerRow = 0, types = [], type = '' } = {}) {
  return html`<div class="filters">
    ${sheets.length > 1 ? html`<div class="field"><label for="t-sheet">ชีต</label><select id="t-sheet">${sheets.map((n) => html`<option value="${n}" ${n === sheet ? raw('selected') : ''}>${n}</option>`)}</select></div>` : ''}
    <div class="field"><label for="t-hrow">แถวหัวคอลัมน์ (แถวที่)</label><input id="t-hrow" type="number" min="1" max="${HEADER_ROW_MAX}" value="${headerRow + 1}"></div>
    ${types.length > 1 ? html`<div class="field"><label for="t-type">ชนิดไฟล์</label><select id="t-type">${modes(types.map((t) => [t, TYPE_TEXT[t]]), type)}</select></div>` : ''}</div>`.toString();
}

// A preview label 'HN YYYY-MM-DD[ HH:MM]' (HN already masked by the backend) with its date in B.E.
export const visitLabelBE = (label) => String(label ?? '').replace(/^(\S+ )(\d{4}-\d{2}-\d{2})(?= |$)/, (_, who, d) => who + fmtDateBE(d));
