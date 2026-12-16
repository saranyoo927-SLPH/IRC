// Local verification of REP files: prints TOTALS ONLY (no PID, name, trans_id or item rows).
import { loadGas } from '../tests/helpers/gas.js';
import { makeFakeSvc } from '../tests/helpers/fakes.js';
import { loginAs, importRep } from '../tests/helpers/dmis.js';

const num = (v) => String(Math.round((Number(v) || 0) * 100) / 100);
const pct = (pay, claim) => (Number(claim) ? ((Number(pay) / Number(claim)) * 100).toFixed(1) : '-');
const okWord = (b) => (b ? 'ตรง' : 'ไม่ตรง');

function fileLine(name, r) {
  if (!r || !r.ok) return `${name} | ไม่รับ: ${(r && r.error) || 'ไม่ทราบสาเหตุ'}`;
  const p = r.rep;
  const c = r.checks || {};
  return [name, p.fund, p.rep_no, r.items.length, num(p.normal_claim), num(p.normal_pay), num(p.normal_deny),
    pct(p.normal_pay, p.normal_claim), `ตรวจ T=K ${okWord(c.sumPayOk)} U=M ${okWord(c.sumDenyOk)}`].join(' | ');
}

// Imports the accepted REPs (newest first, so order must not matter) into a fake backend and returns the CASES rows.
function importAll(good) {
  const { ctx } = loadGas();
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'verify' } });
  const seed = JSON.parse(JSON.stringify(ctx.dmisSeedRows_()));
  f.sheets.dmis.FUNDS.push(...seed.FUNDS);
  f.sheets.dmis.DENY_CODES.push(...seed.DENY_CODES);
  const token = loginAs(f, ctx, 'ADMIN');
  const failed = [];
  [...good].sort((a, b) => (a.rep.rep_date < b.rep.rep_date ? 1 : a.rep.rep_date > b.rep.rep_date ? -1 : 0)).forEach((r) => {
    const out = importRep(f, ctx, token, r, { chunkSize: 500 });
    if (!out.ok) failed.push(`${r.rep.rep_no}: ${out.error.code}`);
  });
  return { cases: JSON.parse(JSON.stringify(f.sheets.dmis.CASES)), failed };
}

function fundLines(cases) {
  const out = [];
  const funds = [...new Set(cases.map((c) => c.fund))].sort();
  funds.forEach((fund) => {
    const cs = cases.filter((c) => c.fund === fund);
    const paid = cs.filter((c) => c.state === 'PAID').length;
    const open = cs.filter((c) => c.state !== 'PAID');
    const resub = open.filter((c) => Number(c.resubmit_count) > 0).length;
    const never = open.filter((c) => Number(c.resubmit_count) === 0).length;
    out.push(`สรุป ${fund}: เปิดทั้งหมด ${cs.length} | ได้ชดเชยภายหลัง ${paid} | ส่งใหม่แล้วยังไม่ผ่าน ${resub} | ไม่กลับมาอีก ${never}`);
    const by = {};
    cs.forEach((c) => {
      const k = c.first_code || '(ไม่มีรหัส)';
      const g = by[k] || (by[k] = { n: 0, baht: 0, resub: 0, paid: 0, times: 0 });
      g.n += 1;
      g.baht += Number(c.claim_amount) || 0;
      if (Number(c.resubmit_count) > 0) g.resub += 1;
      if (c.state === 'PAID') g.paid += 1;
      g.times += Number(c.resubmit_count) || 0;
    });
    Object.keys(by).sort((a, b) => by[b].n - by[a].n || (a < b ? -1 : 1)).slice(0, 10).forEach((k) => {
      const g = by[k];
      out.push(`  ${fund} ${k} | งาน ${g.n} | ฿ ${num(g.baht)} | ส่งใหม่ ${g.resub} | ได้ชดเชย ${g.paid} | ส่งซ้ำรวม ${g.times} ครั้ง`);
    });
  });
  return out;
}

export function verifySummary(parsedList, fileNames) {
  const lines = parsedList.map((r, i) => fileLine(fileNames[i], r));
  const good = parsedList.filter((r) => r && r.ok);
  if (!good.length) return lines;
  const { cases, failed } = importAll(good);
  failed.forEach((x) => lines.push(`นำเข้าจำลองไม่ผ่าน ${x}`));
  return lines.concat(fundLines(cases));
}
