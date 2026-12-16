import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRep } from '../../web/js/dmis/rep-parse.js';
import { REPS, PEOPLE } from '../fixtures/dmis/reps.js';
import { makeRepModel, makeSheet1Model } from '../fixtures/dmis/rep-model.js';
import { verifySummary } from '../../scripts/dmis-verify-core.mjs';
import { makeDmisReps } from '../../scripts/dev-data.mjs';
import { loadGas, plain } from '../helpers/gas.js';
import { makeFakeSvc } from '../helpers/fakes.js';
import { loginAs, importRep } from '../helpers/dmis.js';

test('verifySummary on synthetic REPs prints aggregates only', () => {
  const keys = ['A', 'B', 'C', 'E', 'F'];
  const parsed = keys.map((k) => parseRep(makeRepModel(REPS[k])));
  parsed.push(parseRep(makeSheet1Model()));
  const names = [...keys.map((k) => k + '.xls'), 'Sheet1.xlsx'];
  const lines = verifySummary(parsed, names);
  const text = lines.join('\n');
  const c = lines.find((l) => l.includes('DMTB69103100902'));
  assert.equal(c, 'C.xls | DMTB | DMTB69103100902 | 3 | 420 | 320 | 100 | 76.2 | ตรวจ T=K ตรง U=M ตรง');
  assert.ok(lines.find((l) => l.startsWith('Sheet1.xlsx | ไม่รับ')));
  // Backend recompute of A,B,C,E,F, matching the fixture design in reps.js: the four cases are
  // P2 ค่ายา (TB305, paid in C), P3 ค่าบริการ (TB301, paid via add in B), P1 ค่าบริการ (TB332, denied again in E/F) and P4 (KT099).
  const sum = lines.find((l) => l.startsWith('สรุป DMTB'));
  assert.equal(sum, 'สรุป DMTB: เปิดทั้งหมด 4 | ได้ชดเชยภายหลัง 2 | ส่งใหม่แล้วยังไม่ผ่าน 1 | ไม่กลับมาอีก 1');
  assert.ok(lines.includes('  DMTB TB332 | งาน 1 | ฿ 100 | ส่งใหม่ 1 | ได้ชดเชย 0 | ส่งซ้ำรวม 2 ครั้ง'), text);
  assert.ok(lines.some((l) => l.startsWith('  DMTB ')), 'per-code lines');
  // privacy: no pid, name or trans_id anywhere
  for (const p of Object.values(PEOPLE)) {
    assert.ok(!text.includes(p.pid), 'pid leaked');
    if (p.name) assert.ok(!text.includes(p.name), 'name leaked');
  }
  for (const k of Object.keys(REPS)) for (const it of REPS[k].items) assert.ok(!text.includes(it.trans_id), 'trans_id leaked');
});

test('dev data imports cleanly', () => {
  const reps = makeDmisReps();
  assert.deepEqual(plain(makeDmisReps()), plain(reps), 'deterministic');
  const funds = new Set(reps.map((r) => r.rep.fund));
  assert.deepEqual([...funds].sort(), ['DKTP', 'DMTB', 'DNAP']);
  for (const f of funds) assert.equal(reps.filter((r) => r.rep.fund === f).length, 6);
  const total = reps.reduce((s, r) => s + r.items.length, 0);
  assert.ok(total >= 300, 'rows ' + total);
  for (const r of reps) for (const it of r.items) assert.match(it.pid, /^(99|ANTIHIV-99999-)/);
  for (const r of reps) {
    assert.ok(r.rep.rep_date >= '2025-10-01' && r.rep.rep_date <= '2026-12-31');
    assert.equal(r.rep.row_count, r.items.length);
  }

  const { ctx } = loadGas();
  const f = makeFakeSvc({ props: { PIN_PEPPER: 'p' } });
  const seed = plain(ctx.dmisSeedRows_());
  f.sheets.dmis.FUNDS.push(...seed.FUNDS);
  f.sheets.dmis.DENY_CODES.push(...seed.DENY_CODES);
  const token = loginAs(f, ctx, 'ADMIN');
  [...reps].reverse().forEach((d) => {
    const out = importRep(f, ctx, token, d, { chunkSize: 500 });
    assert.equal(out.ok, true, d.rep.rep_no + ' ' + JSON.stringify(out.error));
  });
  const cases = plain(f.sheets.dmis.CASES);
  assert.ok(cases.some((c) => c.state === 'PAID'), 'paid later');
  assert.ok(cases.some((c) => Number(c.resubmit_count) > 0 && c.state !== 'PAID'), 'failed resubmit');
  assert.ok(cases.some((c) => c.state === 'NO_ACTION'), 'unfixable code');
});
