// Pure builders for the BILL executive report (legacy Word reports, index.html 6046-6251 text-only and 7977-8235 with charts).
// Every text and number comes from the whitelisted erp.billing object `d`; there are no fallback figures and no 0 for an absent value.
import { fmtNum, fmtDateTimeBE } from '../format.js';
import { isNum, arr, billFundCards, billDqNote, BILL_BLANK_NOTE, OP_FIELDS } from './model.js';
import { billTables, billHasData } from './tables.js';

export const NO_DATA = 'ยังไม่มีข้อมูล';
const AUTHOR = 'จัดทำโดย: Intelligent Revenue Insight System รพ.เสลภูมิ';

const f2 = fmtNum; // whole numbers without decimals, others with 2
const f0 = fmtNum;
const nonZero = (v) => isNum(v) && v !== 0; // the hub spells an absent figure as 0
const mil = (n) => `${(Number(n) / 1e6).toFixed(2)}M`;
const share = (part, whole) => (isNum(part) && isNum(whole) && whole > 0 ? `${((part / whole) * 100).toFixed(2)}%` : '');

const MMAP = {
  'ต.ค.': 'ตุลาคม', 'พ.ย.': 'พฤศจิกายน', 'ธ.ค.': 'ธันวาคม', 'ม.ค.': 'มกราคม', 'ก.พ.': 'กุมภาพันธ์', 'มี.ค.': 'มีนาคม',
  'เม.ย.': 'เมษายน', 'พ.ค.': 'พฤษภาคม', 'มิ.ย.': 'มิถุนายน', 'ก.ค.': 'กรกฎาคม', 'ส.ค.': 'สิงหาคม', 'ก.ย.': 'กันยายน',
};
const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const KTP_LABEL = {
  S04: 'DMHT/Metabolic (S04)', S03: 'FPG (S03)', P51: 'HPV DNA (P51)', B68: 'Hep C (B68)', B67: 'Hep B (B67)', B39: 'Fit Test (B39)',
  C30: 'เก็บตัวอย่าง (C30)', B11: 'วัคซีน (B11)', V11: 'ฉีดวัคซีนไข้หวัดใหญ่ (V11)', B21: 'CBC (B21)', I01: 'ยาเสริมธาตุเหล็ก (I01)', L43: 'LBC (L43)',
};
const CODE_LABEL = {
  OP: 'OP ผู้ป่วยนอก', IP: 'IP ผู้ป่วยใน', PP: 'PP สร้างเสริมสุขภาพ', CR: 'Central Reimburse', HD: 'ไตวาย HD', INVS: 'งบลงทุน',
  LGO: 'LGO อปท.', TTM: 'แพทย์แผนไทย', RH: 'ฟื้นฟูสมรรถภาพ', DMHT: 'DM/HT', PH: 'ปฐมภูมิเพิ่มเติม', HIV: 'เอดส์',
};

// 17 ธันวาคม 2569, Bangkok time.
export function thaiDateBE(nowMs) {
  const d = new Date(nowMs + 7 * 3600 * 1000);
  return `${d.getUTCDate()} ${TH_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
}

// 'ธ.ค. 69' / 'ธ.ค.69' / 'ธ.ค. 2569' -> 'ธันวาคม2569'; '' when it cannot be read.
export function billMonthFull(label) {
  const m = /^\s*(\S+?\.)\s*(\d{2}|\d{4})\s*$/.exec(typeof label === 'string' ? label : '');
  if (!m || !MMAP[m[1]]) return '';
  return MMAP[m[1]] + (m[2].length === 2 ? '25' : '') + m[2];
}

const lastMonth = (section) => {
  const ms = arr(section && section.months).filter((m) => m && typeof m.month === 'string');
  return ms.length ? ms[ms.length - 1].month : '';
};

// For a figure that comes from the sheet while the rest is from สปสช.: missing reads —, not left out.
const sheetLine = (d, label, v) => line(label, v) ?? (d && d.nhso ? `${label}: —` : null);
// One "label: value unit" line, or null when the value is not a number.
const line = (label, v, unit = 'บาท', f = f2) => (isNum(v) ? `${label}: ${f(v)}${unit ? ` ${unit}` : ''}` : null);
const lines = (list) => list.filter((x) => x !== null);

// Table from a billTables set: all columns (or `keys`), the total row last. Cells are strings; absent values are blank,
// or — in a table with a note about them.
function tableOf(t, { keys, withTotal = true } = {}) {
  const cols = keys ? keys.map((k) => t.columns.find((c) => c.key === k)).filter(Boolean) : t.columns.filter((c) => c.kind !== 'bar');
  const cell = (c, v) => {
    if (v === null || v === undefined || v === '') return t.note && c.num ? '—' : '';
    if (c.kind === 'int' || c.kind === 'baht') return isNum(v) ? f2(v) : '';
    if (c.kind === 'pct') return isNum(v) ? `${f2(v)}%` : '';
    return String(v);
  };
  const row = (r) => cols.map((c) => cell(c, r[c.key]));
  const rows = t.rows.map(row);
  if (withTotal && t.total) rows.push(row(t.total));
  return { columns: cols.map((c) => c.label), rows };
}

// Year printed in titles and file names: the year the data is for (fyReturned), else the requested one.
export const billReportFy = (fy, fyReturned) => (isNum(fyReturned) ? fyReturned : fy);

// A set whose total row is all 0/null has no data (the hub turns missing figures into 0).
const live = (t) => !t.total || t.columns.some((c) => c.num && nonZero(t.total[c.key]));

// True when the report would carry at least one table; the Word buttons stay disabled otherwise.
export const billReportHasData = (d) => billHasData(billTables(d).filter(live));

export function billReportModel(d, fy, nowMs = Date.now()) {
  const tables = billTables(d).filter(live);
  const T = Object.fromEntries(tables.map((t) => [t.id, t]));
  const tot = (id) => (T[id] && T[id].total) || {};
  const cards = billFundCards(d);
  const remainAll = cards.reduce((a, c) => a + (isNum(c.remain) ? c.remain : 0), 0);
  const fund = (code) => cards.find((c) => c.code === code);
  // SMT remaining for a fund code; 0 is how the hub spells an absent figure, so only a non-zero amount is shown (a negative one is a real clawback).
  const fundLine = (code, label) => {
    const c = fund(code);
    return c && nonZero(c.remain) ? `${label}: ${mil(c.remain)} (${share(c.remain, remainAll)})` : null;
  };
  const sec = (heading, paragraphs, table = null) => (paragraphs.length || (table && table.rows.length)
    ? { heading, paragraphs, table: table && table.rows.length ? table : null }
    : { heading, paragraphs: [NO_DATA], table: null });

  const smt = d && d.smt;
  const smtSum = (smt && smt.summary) || {};
  const lm = lastMonth(smt && { months: smt.byMonth });
  const sections = [];

  // 1 overview
  const shares = cards.filter((c) => nonZero(c.remain)).sort((a, b) => b.remain - a.remain)
    .map((c) => `• ${c.name === c.code ? c.code : `${c.code} ${c.name}`}: ${mil(c.remain)} (${share(c.remain, remainAll)})`);
  const fundCount = d && d.pivot ? arr(d.pivot.funds).length : 0;
  sections.push(sec(`1. ภาพรวมการเรียกเก็บ ${lm ? `ถึงเดือน ${lm}` : `ปีงบประมาณ ${fy}`}`, [
    ...lines([
      isNum(smtSum.totalNet) && smtSum.totalNet !== 0 ? line('ยอดคงเหลือรวม (SMT โอนเข้าบัญชี)', smtSum.totalNet) : null,
      fundCount ? `จำนวนประเภทกองทุน: ${f0(fundCount)} กองทุน` : null,
      isNum(smtSum.totalRecords) && smtSum.totalRecords !== 0 ? line('จำนวนรายการโอน', smtSum.totalRecords, 'รายการ', f0) : null,
      d && d.pivot && isNum(d.pivot.totalAmount) && d.pivot.totalAmount !== 0 ? `ยอดรวมกองทุน: ${mil(d.pivot.totalAmount)} (${f2(d.pivot.totalAmount)} บาท)` : null,
    ]),
    ...(shares.length ? ['สัดส่วนกองทุนหลัก (ตาม SMT คงเหลือ)', ...shares] : []),
  ]));

  // 2 OP
  const SUB = [['opaeComp', 'OPAE อุบัติเหตุฉุกเฉิน'], ['erComp', 'ER คุณภาพ'], ['ucepTotal', 'UCEP ภาครัฐ'], ['ambulComp', 'ค่าพาหนะส่งต่อ'],
    ['walkinTotal', 'Walkin รับบริการ'], ['ttmComp', 'แพทย์แผนไทย/สมุนไพร'], ['pcTotal', 'Palliative Care (PC)'], ['prosTotal', 'อวัยวะเทียม/อุปกรณ์']];
  const opMonths = arr(T.op && T.op.rows);
  const monthSum = (k) => opMonths.reduce((a, r) => a + (isNum(r[k]) ? r[k] : 0), 0);
  // RH is part of the OP claim column below, so it is listed too. TLM: the summary figure when the hub sent one, else the month sum (legacy 4062).
  const rhSum = monthSum('rh');
  const tlmSummary = d && d.op && d.op.summary ? d.op.summary.totalTlm : null;
  const tlm = isNum(tlmSummary) ? tlmSummary : monthSum('thalassemia');
  const opParts = lines([
    ...SUB.map(([k, l]) => (k === 'ucepTotal' && T.op ? sheetLine(d, l, tot('op')[k]) : line(l, tot('op')[k]))),
    rhSum !== 0 ? line('ฟื้นฟูสภาพ (RH)', rhSum) : null,
    isNum(tlmSummary) || tlm !== 0 ? line('ธาลัสซีเมีย (TLM)', tlm) : null,
  ]);
  const opTable = T.op && {
    columns: ['เดือน', 'ราย', 'ผ่าน', 'ไม่ผ่าน', 'ยอดเคลม (บาท)'],
    rows: T.op.rows.map((r) => [r.month, ...['totalCases', 'passed', 'notPassed'].map((k) => (isNum(r[k]) ? f0(r[k]) : '')),
      f2(OP_FIELDS.reduce((a, k) => a + (isNum(r[k]) ? r[k] : 0), 0))]),
  };
  const opSmt = lines([fundLine('OP', 'ยอดรวม OP (SMT คงเหลือ)')]);
  sections.push(sec('2. กองทุนผู้ป่วยนอก (OP)', opSmt.concat(opParts.length ? ['กองทุนย่อย OP (สะสม)', ...opParts.map((p) => `• ${p}`)] : []), opTable));

  // 3 IP
  const ip = tot('ip');
  const ipParts = T.ip ? lines([
    line('ผู้ป่วย Admit ทั้งหมด', ip.totalCases, 'ราย', f0),
    isNum(ip.passed) ? `ผ่านการตรวจสอบ: ${f0(ip.passed)} ราย${share(ip.passed, ip.totalCases) ? ` (${share(ip.passed, ip.totalCases)})` : ''}` : null,
    line('ไม่ผ่านการตรวจสอบ', ip.notPassed, 'ราย', f0),
    line('AdjRW รวม', ip.sumAdjRW, ''),
    sheetLine(d, 'ค่าชดเชยรวม (หลังหักค่าแรง)', ip.compAfterCut),
    sheetLine(d, 'ค่าชดเชยก่อนหักค่าแรง', ip.compBeforeCut),
  ]) : [];
  const ipKeys = ['month', 'totalCases', 'passed', 'notPassed', 'sumAdjRW', 'compAfterCut'];
  sections.push(sec('3. กองทุนผู้ป่วยใน (IP)', lines([fundLine('IP', 'ยอดรวม IP (SMT คงเหลือ)')]).concat(ipParts), T.ip && tableOf(T.ip, { keys: ipKeys })));

  // 4 ANC
  const ANC = [['totalAll', 'ยอดรวมสะสม'], ['ancComp', d && d.nhso ? 'ฝากครรภ์ (ANC รวม LAB)' : 'ฝากครรภ์ (ANC)'], ['familyComp', 'วางแผนครอบครัว'], ['postnatalComp', 'ตรวจหลังคลอด (PNC)'],
    ['ironComp', 'ยาเสริมธาตุเหล็ก'],
    ['labComp', 'LAB'], ['scanComp', 'อัลตราซาวด์'], ['dentalComp', 'ทันตกรรม'], ['prtComp', 'ทดสอบการตั้งครรภ์ (PRT)']];
  sections.push(sec('4. บริการหญิงตั้งครรภ์', T.anc ? lines(ANC.map(([k, l]) => line(l, tot('anc')[k]))) : [], T.anc && tableOf(T.anc, { keys: ['month', 'totalAll'] })));

  // 5 KTP
  const ktp = tot('ktp');
  const byComp = (a, b) => (isNum(b.comp) ? b.comp : 0) - (isNum(a.comp) ? a.comp : 0);
  const ktpTable = T.ktp && tableOf({ ...T.ktp, rows: [...T.ktp.rows].sort(byComp).map((r) => ({ ...r, name: KTP_LABEL[r.code] || r.name })) });
  const ktpLine = T.ktp && isNum(ktp.comp) ? `ยอดรวม: ${f2(ktp.comp)} บาท${isNum(ktp.count) ? ` (${f0(ktp.count)} ครั้ง)` : ''}` : null;
  sections.push(sec('5. KTP-Claim (บริการคัดกรอง)', lines([ktpLine]), ktpTable));

  // 6 Telemedicine
  const tele = tot('telemed');
  sections.push(sec('6. Telemedicine', T.telemed ? lines([line('จำนวนครั้งรวม', tele.count, 'ครั้ง', f0), line('ค่าชดเชยรวม', tele.comp)]) : [],
    T.telemed && tableOf(T.telemed)));

  // 7 HD
  const hdLines = lines([fundLine('HD', 'ยอดรวม HD (SMT คงเหลือ)'), T.kidney ? line('ยอดรวมไตวาย (สะสม)', tot('kidney').comp) : null]);
  sections.push(sec('7. กองทุนไตวายเรื้อรัง (HD)', hdLines, T.kidney && tableOf(T.kidney)));

  // 8 HC-Drug / CR
  const hc = tot('hcDrug');
  sections.push(sec('8. HC-Drug / CR (ยาราคาแพงและรายการชดเชยกลาง)', lines([
    fundLine('CR', 'ยอดรวม CR (SMT คงเหลือ)'),
    T.hcDrug ? line('ค่าชดเชย HC-Drug รวม', hc.total) : null,
    T.hcDrug && isNum(hc.strokeComp) ? `Stroke${isNum(hc.strokeCnt) ? ` ${f0(hc.strokeCnt)} ราย` : ''}: ${f2(hc.strokeComp)} บาท` : null,
    T.hcDrug && isNum(hc.stemiComp) ? `STEMI${isNum(hc.stemiCnt) ? ` ${f0(hc.stemiCnt)} ราย` : ''}: ${f2(hc.stemiComp)} บาท` : null,
  ]), T.hcDrug && tableOf(T.hcDrug)));

  // 9 DMHT (SMT only, as the legacy report)
  sections.push(sec('9. บริการ DMHT', lines([fundLine('DMHT', 'ยอดรวม DMHT (SMT คงเหลือ)')])));

  // 10 PP / OFC
  sections.push(sec('10. กองทุน PP / OFC (สร้างเสริมสุขภาพ)', lines([
    fundLine('PP', 'ยอดรวม PP (SMT คงเหลือ)'),
    T.ofc ? line('ยอดรวม OFC จ่ายตรงข้าราชการ (สะสม)', tot('ofc').total) : null,
  ])));

  // 11 LGO
  sections.push(sec('11. กองทุน LGO (สวัสดิการ อปท.)', lines([
    fundLine('LGO', 'ยอดรวม LGO (SMT คงเหลือ)'),
    T.lgo ? line('ยอดรวม LGO (สะสม ผลบวกรายเดือน)', tot('lgo').total) : null,
  ])));

  // 12 other funds
  const OF = [['sso', 'ประกันสังคม'], ['prb', 'พรบ.'], ['bkk', 'กทม.'], ['bmta', 'ขสมก.'], ['teacher', 'ครูเอกชน'], ['srt', 'รฟท.']];
  const ofLines = T.other ? lines([line('ยอดรวม', tot('other').total), ...OF.map(([k, l]) => (k === 'sso' || k === 'prb' ? sheetLine(d, l, tot('other')[k]) : line(l, tot('other')[k])))]) : [];
  sections.push(sec('12. กองทุนอื่นๆ', ofLines, T.other && tableOf(T.other)));

  // verification notes (v2, 8190-8200)
  const notes = [];
  if (billHasData(tables)) {
    if (T.lgo) notes.push('ข้อ 11 (LGO): ตัดแถว "รวม" ที่นับซ้ำออก ใช้ผลบวกรายเดือนที่ถูกต้อง');
    if (T.other) notes.push('ข้อ 12 (กองทุนอื่นๆ): ใช้ผลบวกรายกองทุนย่อย แทนยอดรวมจากต้นทาง');
    const dq = billDqNote(d);
    if (dq) notes.push(`คุณภาพข้อมูล SMT: ${dq}`);
    if (d.nhso) notes.push(`ข้อมูลจาก สปสช. ณ ${fmtDateTimeBE(d.timestamp)} น. ช่อง UCEP ธาลัสซีเมีย ชดเชย IP ประกันสังคม และ พรบ. มาจากชีท (${BILL_BLANK_NOTE})`);
    notes.push(`ตัวเลขทั้งหมดมาจากข้อมูลการเรียกเก็บ สปสช. ปีงบประมาณ ${fy} ผ่านระบบ IRIS`);
  }

  const ipMonth = billMonthFull(lastMonth(d && d.ip));
  return {
    title: `รายงานการเรียกเก็บชดเชยค่าบริการทางการแพทย์ โรงพยาบาลเสลภูมิ ปีงบประมาณ ${fy}`,
    fileName: `รายงานการเรียกเก็บ_NHSO_ปีงบ${fy}.docx`,
    fileNameCharts: `รายงานสรุปการเรียกเก็บ_${ipMonth || `ปีงบ${fy}`}_รพเสลภูมิ.docx`,
    sections,
    notes,
    footer: [AUTHOR, `วันที่: ${thaiDateBE(nowMs)}`],
  };
}

// The six charts of the legacy v2 report. A set without data (nothing or only 0, as the hub fills absent figures) is skipped.
// Spec: {id, section, type: 'doughnut'|'bar'|'hbar'|'combo', title, caption, labels, datasets:[{label?, data, colors?, axis?, kind?, highlightLast?}],
//        center?, valueFormat?, width, height, docWidth}. `section` = index of the report section the chart follows (v2 places them inline).
export function billChartSpecs(d) {
  if (!d) return [];
  const T = Object.fromEntries(billTables(d).filter(live).map((t) => [t.id, t]));
  const out = [];
  const anyValue = (...lists) => lists.some((l) => l.some(nonZero));

  const cards = billFundCards(d).filter((c) => isNum(c.remain) && c.remain > 0).sort((a, b) => b.remain - a.remain);
  if (cards.length) {
    const top = cards.slice(0, 7);
    const rest = cards.slice(7).reduce((a, c) => a + c.remain, 0);
    const total = cards.reduce((a, c) => a + c.remain, 0);
    const names = top.map((c) => CODE_LABEL[c.code] || c.code);
    const vals = top.map((c) => c.remain);
    if (rest > 0) { names.push('อื่นๆ'); vals.push(rest); }
    out.push({ id: 'funds', section: 0, type: 'doughnut', title: 'สัดส่วนกองทุน (SMT คงเหลือ)', caption: 'แผนภูมิ 1 : สัดส่วนกองทุน (SMT คงเหลือ)',
      labels: names.map((n, i) => `${n}  ${mil(vals[i])} (${((vals[i] / total) * 100).toFixed(1)}%)`), datasets: [{ data: vals }],
      center: ['รวมคงเหลือ', mil(total), 'บาท'], width: 1100, height: 620, docWidth: 520 });
  }

  const bm = arr(d.smt && d.smt.byMonth).filter((m) => m && typeof m.month === 'string' && isNum(m.net));
  if (anyValue(bm.map((m) => m.net))) {
    out.push({ id: 'smtMonthly', section: 0, type: 'bar', title: 'ยอดเรียกเก็บรายเดือน (Net) — ล้านบาท', caption: 'แผนภูมิ 2 : ยอดเรียกเก็บรายเดือน (Net)',
      labels: bm.map((m) => m.month), datasets: [{ data: bm.map((m) => m.net / 1e6), highlightLast: true }], valueFormat: 'm1', width: 1200, height: 560, docWidth: 580 });
  }

  if (T.op) {
    const sumKey = (k) => T.op.rows.reduce((a, r) => a + (isNum(r[k]) ? r[k] : 0), 0);
    const ucepOp = sumKey('ucepOpComp');
    const ucepIp = sumKey('ucepIpComp');
    // v2 shows UCEP OP and IP apart; when the hub gave only the combined figure, show that one bar.
    const ucep = ucepOp !== 0 || ucepIp !== 0 ? [['UCEP ภาครัฐ OP', ucepOp], ['UCEP ภาครัฐ IP', ucepIp]] : [['UCEP ภาครัฐ', T.op.total.ucepTotal]];
    const items = [...ucep, ['อวัยวะเทียม/อุปกรณ์', T.op.total.prosTotal], ['OPAE ฉุกเฉิน', T.op.total.opaeComp], ['แพทย์แผนไทย', T.op.total.ttmComp],
      ['ER คุณภาพ', T.op.total.erComp], ['Palliative Care', T.op.total.pcTotal], ['ค่าพาหนะส่งต่อ', T.op.total.ambulComp], ['Walkin', T.op.total.walkinTotal]]
      .filter(([, v]) => isNum(v) && v > 0).sort((a, b) => a[1] - b[1]);
    if (items.length) {
      out.push({ id: 'opSub', section: 1, type: 'hbar', title: 'กองทุนย่อย OP จำแนกรายรายการ (สะสม)', caption: 'แผนภูมิ 3 : กองทุนย่อย OP จำแนกรายรายการ',
        labels: items.map((x) => x[0]), datasets: [{ data: items.map((x) => x[1]), highlightLast: true }], valueFormat: 'int', width: 1200, height: 560, docWidth: 560 });
    }
  }

  const ipRows = arr(T.ip && T.ip.rows).filter((r) => isNum(r.compAfterCut) || isNum(r.totalCases));
  const ipComp = ipRows.map((r) => (isNum(r.compAfterCut) ? r.compAfterCut / 1e6 : null));
  const ipCases = ipRows.map((r) => (isNum(r.totalCases) ? r.totalCases : null));
  if (anyValue(ipComp, ipCases)) {
    out.push({ id: 'ipCombo', section: 2, type: 'combo', title: 'ผู้ป่วยใน (IP): ค่าชดเชย & จำนวน Admit รายเดือน', caption: 'แผนภูมิ 4 : ค่าชดเชยและจำนวน Admit รายเดือน',
      labels: ipRows.map((r) => r.month),
      datasets: [{ label: 'ค่าชดเชย (ล้านบาท)', kind: 'bar', axis: 'y', data: ipComp }, { label: 'จำนวน Admit (ราย)', kind: 'line', axis: 'y1', data: ipCases }],
      width: 1200, height: 560, docWidth: 580 });
  }

  const ip = (T.ip && T.ip.total) || {};
  if (isNum(ip.passed) && isNum(ip.notPassed) && ip.passed + ip.notPassed > 0) {
    const cases = isNum(ip.totalCases) && ip.totalCases > 0 ? ip.totalCases : ip.passed + ip.notPassed;
    const pct = (v) => ((v / cases) * 100).toFixed(2);
    out.push({ id: 'ipChart', section: 2, type: 'doughnut', title: 'การตรวจสอบเวชระเบียน IP', caption: 'แผนภูมิ 5 : ผลการตรวจสอบเวชระเบียน IP',
      labels: [`ผ่าน ${f0(ip.passed)} (${pct(ip.passed)}%)`, `ไม่ผ่าน ${f0(ip.notPassed)} (${pct(ip.notPassed)}%)`],
      datasets: [{ data: [ip.passed, ip.notPassed], colors: ['#4caf7d', '#d76a6a'] }], center: [f0(cases), 'ราย', ''], width: 760, height: 620, docWidth: 300 });
  }

  const ki = arr(T.ktp && T.ktp.rows).filter((r) => isNum(r.comp)).sort((a, b) => a.comp - b.comp);
  if (anyValue(ki.map((r) => r.comp))) {
    out.push({ id: 'ktp', section: 4, type: 'hbar', title: 'KTP-Claim บริการคัดกรอง จำแนกรายรายการ (สะสม)', caption: 'แผนภูมิ 6 : KTP-Claim จำแนกรายรายการ',
      labels: ki.map((r) => KTP_LABEL[r.code] || r.name || r.code), datasets: [{ data: ki.map((r) => r.comp), highlightLast: true }], valueFormat: 'int',
      width: 1200, height: 620, docWidth: 560 });
  }
  return out;
}
