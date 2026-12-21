// Local checks of the legacy IPD register and the HOSxP setup files against IRC. Prints TOTALS ONLY:
// no AN, HN, name or row ever leaves these functions.
import { loadGas } from '../tests/helpers/gas.js';
import { makeFakeSvc } from '../tests/helpers/fakes.js';
import { loginAs, call } from '../tests/helpers/dmis.js';
import { combineSetup, dedupeSetupFiles, lastFileCrRows, orderSetupFiles } from '../web/js/ar/setup-parse.js';
import { normText, round2 } from '../web/js/ar/util.js';
import { chunkRows } from '../web/js/dmis/import-run.js';

const MEASURES = [['due', 'ภาระหนี้'], ['comp', 'ประมาณการชดเชย'], ['net', 'ลูกหนี้รอชำระ'], ['received', 'รับชำระลูกหนี้'], ['outstanding', 'ลูกหนี้คงเหลือ']];
const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
const zero = () => ({ n: 0, due: 0, comp: 0, net: 0, received: 0, outstanding: 0 });
const fail = (r) => `ผิดพลาด ${r.error.code}: ${r.error.message} ที่ขั้นนำเข้าจำลอง`;

// The backend's CR / PRB right names (what parseRegister's crRight / prbRight options should be).
export function arRightDefaults() {
  const { ev } = loadGas();
  const d = JSON.parse(JSON.stringify(ev('AR_SETTING_DEFAULTS')));
  return { crRight: d.cr_right, prbRight: d.prb_right };
}

// mapping: parseMapping result; parsed: parseRegister result. Runs the real backend (mapping.save, then MIGRATE
// begin / chunk / preview; nothing is committed) and sets the sheet's totals per group against IRC's.
export function verifyRegister({ mapping, parsed }) {
  const { ctx } = loadGas();
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'verify' } });
  const token = loginAs(f, ctx, 'ADMIN');
  const api = (action, p) => call(f, ctx, token, action, { reg: 'IPD', ...p });
  let r = api('ar.mapping.save', { rows: mapping.rows });
  if (!r.ok) return [fail(r)];
  const rows = parsed.rows;
  r = api('ar.import.begin', { kind: 'MIGRATE', fileNames: ['register.xlsx'], rowCount: rows.length, meta: {} });
  if (!r.ok) return [fail(r)];
  const importId = r.data.importId;
  const chunks = chunkRows(rows);
  for (let seq = 0; seq < chunks.length; seq++) {
    r = api('ar.import.chunk', { importId, seq, rows: chunks[seq] });
    if (!r.ok) return [fail(r)];
  }
  r = api('ar.import.preview', { importId });
  if (!r.ok) return [fail(r)];
  const irc = Object.fromEntries(r.data.byGroup.map((g) => [g.group, g]));
  const sheet = parsed.sheetTotals || {};
  const names = [...new Set([...Object.keys(sheet), ...Object.keys(irc)])].sort();
  const lines = [`ทะเบียนเดิม ${rows.length} แถว | IRC ${r.data.total} แถว | ${names.length} กลุ่ม`];
  let worst = 0;
  names.forEach((name) => {
    const s = sheet[name] || zero();
    const i = irc[name] || zero();
    let diff = Math.abs(s.n - i.n);
    const cells = MEASURES.map(([k, label]) => {
      diff += Math.abs(s[k] - i[k]);
      return `${label} ชีต ${money(s[k])} IRC ${money(i[k])}`;
    });
    diff = round2(diff);
    worst = Math.max(worst, diff);
    lines.push(`กลุ่ม ${name || '(ว่าง)'} | ราย ชีต ${s.n} IRC ${i.n} | ${cells.join(' | ')} | ส่วนต่าง ${money(diff)}`);
  });
  lines.push(`ส่วนต่างรวม ${money(worst)}${worst === 0 ? ' (ตรงทุกกลุ่ม)' : ' (มีกลุ่มที่ไม่ตรง)'}`);
  return lines;
}

// files: parseSetupFile results, each with the file's name and lastModified (fs mtime, ms); they apply by date then name
// (R19) and an { error } result is counted and skipped.
// Returns totals per ar_account (gross, main = gross - cr, cr) for discharge dates in [from, to] (YYYY-MM-DD).
export function verifySetup({ mapping, files, from, to }) {
  const good = files.filter((x) => x && !x.error);
  const byKind = {};
  good.forEach((x) => { byKind[x.kind] = (byKind[x.kind] || 0) + 1; });
  const kinds = ['MAIN', 'INST', 'REFER'].map((k) => `${k} ${byKind[k] || 0}`).join(' | ');
  const rowErrors = good.reduce((n, x) => n + (x.errors || []).length, 0);
  const lines = [`ไฟล์ ${files.length} | ${kinds} | ข้าม ${files.length - good.length} (ไม่ใช่ไฟล์ตั้งหนี้หรืออ่านไม่ได้) | แถวที่อ่านยอดไม่ได้ ${rowErrors}`];
  const { rows, stats, winners } = combineSetup(good);
  const acct = new Map();
  (mapping.rows || []).forEach((m) => { const k = normText(m.right_name); if (!acct.has(k)) acct.set(k, m.ar_account); }); // first wins, like the sheet's VLOOKUP
  const by = new Map();
  rows.forEach((x) => {
    if (!x.disch_date || x.disch_date < from || x.disch_date > to) return;
    const a = acct.has(normText(x.right_name)) ? acct.get(normText(x.right_name)) : null;
    const k = a === null ? 'ยังไม่จับคู่สิทธิ' : a;
    const t = by.get(k) || { n: 0, gross: 0, cr: 0, mapped: a !== null };
    t.n++; t.gross += x.gross; t.cr += x.cr;
    by.set(k, t);
  });
  const fmt = (t) => `ราย ${t.n} | gross ${money(t.gross)} | main ${money(t.gross - t.cr)} | cr ${money(t.cr)}`;
  const total = { n: 0, gross: 0, cr: 0 };
  [...by.keys()].sort().forEach((k) => {
    const t = by.get(k);
    total.n += t.n; total.gross += t.gross; total.cr += t.cr;
    lines.push(`${t.mapped ? `บัญชี ${k}` : k} | ${fmt(t)}`);
  });
  lines.push(`รวม ${from} ถึง ${to} | ${fmt(total)}`);
  // INSTRUMENT / REFER totals of the ANs discharged in range, to compare with the month report's columns
  const dischOf = new Map(rows.map((x) => [x.an, x.disch_date]));
  const sumKind = (kind) => round2(lastFileCrRows(dedupeSetupFiles(orderSetupFiles(good)).files, kind).rows
    .reduce((t, r) => { const d = dischOf.get(r.an); return d && d >= from && d <= to ? t + r.amount : t; }, 0));
  lines.push(`ยอดไฟล์ตามวันจำหน่ายในช่วง | INSTRUMENT ${money(sumKind('INST'))} | REFER ${money(sumKind('REFER'))}`);
  if (['MAIN', 'INST', 'REFER'].some((k) => winners[k].length)) {
    lines.push(`ไฟล์ที่ใช้เมื่อ AN ซ้ำ (ใหม่สุด) | ${['MAIN', 'INST', 'REFER'].map((k) => `${k} ${winners[k].join(', ') || '-'}`).join(' | ')}`);
  }
  lines.push(`ข้อสังเกต: ภาระหนี้ 0 ${stats.zero} | ติดลบ ${stats.negative} | CR เกินภาระหนี้ ${stats.crOverGross} | CR ไม่มีไฟล์หลัก ${stats.crNoMain} | AN ซ้ำข้ามไฟล์ ${stats.dupAcross} | ไฟล์ซ้ำ ${stats.dupFiles} | AN ซ้ำข้ามไฟล์ INSTRUMENT/REFER ${stats.dupAcrossCr}`);
  return lines;
}
