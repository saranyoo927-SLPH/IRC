// Acceptance helper for guide 05 step 4: runs the real gas/src CHART and AR code against the live legacy
// endpoints and prints totals only. No patient row, name or HN is printed or written anywhere.
// Usage: node scripts/verify-chart-ar.mjs [fy]   (fy defaults to 2570)
import { loadGas } from '../tests/helpers/gas.js';
import { makeFakeSvc } from '../tests/helpers/fakes.js';

const fy = process.argv[2] || '2570';
const { ctx, ev } = loadGas();
const urlOf = (key) => ev(`upstreamUrl_({ props: { get: function () { return null; } } }, '${key}')`);
const urls = { CHART: urlOf('CHART'), AR: urlOf('AR') };

const bodies = {};
for (const key of Object.keys(urls)) {
  const res = await fetch(urls[key], { redirect: 'follow' });
  bodies[urls[key]] = { status: res.status, text: await res.text() };
}

const { svc } = makeFakeSvc({ now: 'real', props: { PIN_PEPPER: 'verify' }, fetch: (url) => bodies[url] || { status: 404, text: '' } });
const fmt = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

try {
  const raw = JSON.parse(bodies[urls.CHART].text);
  const rawFy = (raw.overallByFY || {})[fy] || {};
  const irc = JSON.parse(JSON.stringify(ctx.chartSummary_({ fy }, {}, svc))).overall;
  console.log(`CHART · ปีงบ ${fy} · ทุกเดือน`);
  if (!irc) console.log('  ยังไม่มีข้อมูลของปีงบนี้ในระบบเดิม');
  else {
    const rows = [['ผู้ป่วยจำหน่าย', 'patients'], ['ถึงกำหนดส่ง', 'due'], ['ยังไม่ถึงกำหนด', 'notDue'], ['ส่งแล้ว', 'insSent'],
      ['ค้างส่ง', 'dueNotSent'], ['ส่งทันเวลา', 'onTime'], ['ชาร์ตช้า', 'late']];
    for (const [label, k] of rows) {
      const src = k === 'patients' ? (rawFy.patients ?? rawFy.total) : rawFy[k];
      console.log(`  ${label.padEnd(16)} ต้นทาง ${String(src).padStart(8)}   IRC ${String(irc[k]).padStart(8)}   ${Number(src) === irc[k] ? 'ตรง' : 'ไม่ตรง'}`);
    }
  }
} catch (e) {
  console.log('CHART: ตรวจไม่สำเร็จ (' + (e && e.message) + ')');
}

try {
  const rows = JSON.parse(JSON.stringify(ctx.arData_({}, {}, svc))).rows;
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  console.log('\nAR · ลูกหนี้ IPD · ไม่เลือกตัวกรอง');
  console.log(`  จำนวนราย               ${fmt(rows.length)}`);
  console.log(`  ภาระหนี้ (เรียกเก็บ)   ${fmt(sum('db'))}`);
  console.log(`  ประมาณการชดเชย         ${fmt(sum('cp'))}`);
  console.log(`  รับชำระแล้ว            ${fmt(sum('pd'))}`);
  console.log(`  ลูกหนี้คงเหลือ         ${fmt(sum('ou'))}`);
  console.log(`  แถวที่อายุหนี้เป็น #REF!  ${fmt(rows.filter((r) => r.ag === 'ต้องตรวจสอบสูตรอายุหนี้').length)}`);
} catch (e) {
  console.log('AR: ตรวจไม่สำเร็จ (' + (e && e.message) + ')');
}
