import { test } from 'node:test';
import assert from 'node:assert/strict';

const { AI_STATUS, AI_LEVEL, AI_DISCLAIMER, AI_NEED_TWO, scoreSt, aiResultHtml, aiCardHtml } = await import('../../web/js/exec/ai.js');
const { navFor, MODULES } = await import('../../web/js/nav.js');

const IMG = '<img src=x onerror=alert(1)>';
const good = () => ({
  executiveSummary: 'สรุปทดสอบ', overallStatus: 'green', overallStatusText: 'ภาพรวมดี', scorePercent: 82,
  anomalies: [{ level: 'high', title: 'หัวข้อ', description: 'รายละเอียด', recommendation: 'ตรวจสอบ' }],
  strengths: ['ข้อดี'], risks: ['ข้อเสี่ยง'], recommendations: ['ทำข้อหนึ่ง', 'ทำข้อสอง'],
});
const run = (r, missing = []) => aiResultHtml({ result: r, model: 'm-test', missing }, { at: '2026-12-18T03:00:00.000Z' }).toString();

test('tables are the fixed ones', () => {
  assert.deepEqual(Object.keys(AI_STATUS), ['green', 'yellow', 'red']);
  assert.deepEqual(Object.keys(AI_LEVEL), ['high', 'medium', 'low', 'info']);
  assert.equal(AI_DISCLAIMER, 'ผลการวิเคราะห์นี้สร้างโดย AI — กรุณาใช้วิจารณญาณประกอบการตัดสินใจ');
});

test('normal result has all six headings and the disclaimer', () => {
  const s = run(good());
  for (const t of ['บทสรุปสำหรับผู้บริหาร (Executive Summary)', 'Financial Health', 'การตรวจจับความผิดปกติ (Anomaly Detection)', '✅ จุดแข็ง', '⚠️ ความเสี่ยง', 'คำแนะนำสำหรับผู้บริหาร', AI_DISCLAIMER, 'รุ่น m-test', 'วิเคราะห์เมื่อ', '82/100', '🔴 ความเสี่ยงสูง', '💡 แนะนำ: ตรวจสอบ']) assert.ok(s.includes(t), t);
  assert.match(s, /data-st="ok"/);
  assert.ok(!s.includes('หมวดที่ไม่มีข้อมูล'));
});

test('unknown status falls back to yellow, never reaches markup', () => {
  const s = run({ ...good(), overallStatus: '<b>', overallStatusText: '' });
  assert.ok(!s.includes('<b>'));
  assert.match(s, /data-st="warn"/);
  assert.ok(s.includes(AI_STATUS.yellow.text));
});

test('unknown level becomes info and cannot break out of an attribute', () => {
  const s = run({ ...good(), anomalies: [{ level: 'x" onmouseover="y', title: 't', description: 'd', recommendation: '' }] });
  assert.ok(!s.includes('onmouseover="y'));
  assert.ok(s.includes('🔵 ข้อมูล'));
  assert.ok(!s.includes('💡'));
});

test('every text field is escaped', () => {
  const s = run({ executiveSummary: IMG, overallStatus: 'red', overallStatusText: IMG, scorePercent: 10,
    anomalies: [{ level: 'low', title: IMG, description: IMG, recommendation: IMG }], strengths: [IMG], risks: [IMG], recommendations: [IMG] }, [IMG]);
  assert.ok(!s.includes('<img'));
  assert.ok(s.includes('&lt;img'));
});

test('score: 0 stays 0, null says no score', () => {
  assert.ok(run({ ...good(), scorePercent: 0 }).includes('0/100'));
  assert.equal(scoreSt(0), 'bad');
  assert.equal(scoreSt(50), 'warn');
  assert.equal(scoreSt(75), 'ok');
  assert.equal(scoreSt(null), 'none');
  const s = run({ ...good(), scorePercent: null });
  assert.ok(s.includes('ไม่มีคะแนน'));
  assert.ok(!s.includes('/100'));
});

test('empty lists and missing sections', () => {
  const s = run({ ...good(), anomalies: [], strengths: [], risks: [] }, ['รายรับ SMT']);
  assert.ok(s.includes('✅ ไม่พบความผิดปกติที่มีนัยสำคัญ'));
  assert.ok(s.includes('หมวดที่ไม่มีข้อมูลขณะวิเคราะห์: รายรับ SMT'));
  assert.equal(s.split('<p class="muted">—</p>').length - 1, 2);
  const e = run({ ...good(), strengths: [], risks: [], recommendations: [] });
  assert.equal(e.split('<p class="muted">—</p>').length - 1, 3);
});

test('EXEC is live with a #/exec link visible to the public', () => {
  assert.equal(MODULES.find((m) => m.code === 'EXEC').live, true);
  const item = navFor(['view.summary']).flatMap((g) => g.items).find((i) => i.href === '#/exec');
  assert.ok(item);
  assert.equal(item.locked, false);
});

test('AI card: logged out, no reports cap, too little data, ready', () => {
  const out = aiCardHtml({ session: null, canReports: false, usable: 8 }).toString();
  assert.ok(out.includes('เข้าสู่ระบบเพื่อใช้ AI วิเคราะห์'));
  assert.ok(out.includes('href="#/login?returnTo=%23%2Fexec"'));
  assert.ok(!out.includes('id="ai-go"'));
  assert.equal(String(aiCardHtml({ session: { token: 't' }, canReports: false, usable: 8 })), '');
  const few = aiCardHtml({ session: { token: 't' }, canReports: true, usable: 1 }).toString();
  assert.match(few, /id="ai-go"[^>]*disabled/);
  assert.ok(few.includes(AI_NEED_TWO));
  const ok = aiCardHtml({ session: { token: 't' }, canReports: true, usable: 2 }).toString();
  assert.match(ok, /id="ai-go"/);
  assert.doesNotMatch(ok, /id="ai-go"[^>]*disabled/);
  assert.ok(!ok.includes(AI_NEED_TWO));
});
