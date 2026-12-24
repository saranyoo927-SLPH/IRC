import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { billBody as rawBody } from '../fixtures/bill.js';
import { loadGas, plain } from '../helpers/gas.js';

const { ctx: G } = loadGas();
const billBody = plain(G.billClean_(JSON.parse(JSON.stringify(rawBody)))); // hub-shaped, as erp.billing returns it

globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location ??= { hash: '#/bill/report', hostname: 'example.org' };

const { billReportModel, billChartSpecs } = await import('../../web/js/bill/report.js');
const R = await import('../../web/js/bill/report.js');
const X = await import('../../web/js/bill/docx.js');
const V = await import('../../web/js/views/bill-report.js');
const { hasIcon } = await import('../../web/js/icons.js');

const clone = (o) => JSON.parse(JSON.stringify(o));
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const XSS = '<img src=x onerror=alert(1)>';
const NOW = Date.UTC(2026, 11, 17, 5, 0, 0); // 17 Dec 2026 12:00 Bangkok
const text = (sec) => sec.paragraphs.join('\n');

test('billReportModel: 12 numbered sections for full data, no SMART ERP anywhere', () => {
  const m = billReportModel(billBody, 2570, NOW);
  assert.equal(m.sections.length, 12);
  m.sections.forEach((s, i) => assert.ok(s.heading.startsWith(`${i + 1}. `), s.heading));
  assert.match(m.title, /ปีงบประมาณ 2570/);
  assert.ok(!JSON.stringify(m).includes('SMART ERP'));
  assert.deepEqual(m.footer, ['จัดทำโดย: Intelligent Revenue Insight System รพ.เสลภูมิ', 'วันที่: 17 ธันวาคม 2569']);
});

test('billReportModel: numbers come from d (IP, KTP, other funds, OP sub-funds)', () => {
  const m = billReportModel(billBody, 2570, NOW);
  const s = m.sections;
  assert.match(text(s[0]), /3,000/); // SMT net
  assert.match(s[0].heading, /ถึงเดือน ธ\.ค\. 69|ถึงเดือน พ\.ย\. 69/);
  assert.match(text(s[2]), /18 ราย/); // IP admits 5+6+7
  assert.match(text(s[2]), /66\.67%/); // passed 12 of 18
  assert.match(text(s[2]), /270/); // after labour cut
  assert.equal(s[1].table.rows.length, 3);
  assert.equal(s[1].table.rows[0].length, s[1].table.columns.length);
  assert.match(text(s[4]), /100/);
  assert.ok(s[4].table.rows.some((r) => r.includes('รายการ KTP ทดสอบ')));
  assert.match(text(s[11]), /ครูเอกชน: 5/);
  assert.match(text(s[10]), /LGO/);
});

test('billReportModel: missing teacher/SRT lines are left out, not shown as 0', () => {
  const d = clone(billBody);
  d.otherFunds.summary.totalTeacher = null; d.otherFunds.summary.totalSrt = null;
  d.otherFunds.months.forEach((r) => { r.teacher = 0; r.srt = 0; });
  const t = text(billReportModel(d, 2570, NOW).sections[11]);
  assert.ok(!t.includes('ครูเอกชน') && !t.includes('รฟท.'));
  assert.match(t, /ประกันสังคม/);
});

test('billReportModel: LGO total ignores the รวม row; other funds use the sum of parts', () => {
  const d = clone(billBody);
  d.otherFunds.summary.totalAll = 999999;
  const m = billReportModel(d, 2570, NOW);
  assert.match(text(m.sections[10]), /6/);
  assert.ok(!text(m.sections[11]).includes('999,999'));
  assert.ok(m.notes.some((n) => n.includes('LGO') && n.includes('รวม')));
  assert.ok(m.notes.some((n) => n.includes('กองทุนอื่น')));
  assert.ok(m.notes.some((n) => n.includes('SMT') && n.includes('2'))); // duplicate count 2 from billDqNote
});

test('billReportModel: sections without data say ยังไม่มีข้อมูล, no zeros', () => {
  const d = clone(billBody);
  d.ip = null; d.telemed = null; d.anc = { summary: null, months: [] };
  d.smt.byFund = d.smt.byFund.filter((f) => f.code !== 'IP'); // the SMT IP line would be data of its own
  const m = billReportModel(d, 2570, NOW);
  for (const i of [2, 3, 5]) {
    assert.deepEqual(m.sections[i].paragraphs, ['ยังไม่มีข้อมูล']);
    assert.equal(m.sections[i].table, null);
  }
  const empty = billReportModel(null, 2570, NOW);
  assert.equal(empty.sections.length, 12);
  for (const s of empty.sections) {
    assert.deepEqual(s.paragraphs, ['ยังไม่มีข้อมูล']);
    assert.equal(s.table, null);
  }
  assert.deepEqual(empty.notes, []);
  assert.equal(billReportModel({}, 2570, NOW).sections.length, 12);
});

test('billReportModel: file names', () => {
  const m = billReportModel(billBody, 2570, NOW);
  assert.equal(m.fileName, 'รายงานการเรียกเก็บ_NHSO_ปีงบ2570.docx');
  assert.equal(m.fileNameCharts, 'รายงานสรุปการเรียกเก็บ_ธันวาคม2569_รพเสลภูมิ.docx'); // last ip month 'ธ.ค. 69'
  const d = clone(billBody);
  d.ip.months = [];
  assert.equal(billReportModel(d, 2570, NOW).fileNameCharts, 'รายงานสรุปการเรียกเก็บ_ปีงบ2570_รพเสลภูมิ.docx');
  d.ip = { months: [{ month: 'ก.ย.70' }] };
  assert.equal(billReportModel(d, 2570, NOW).fileNameCharts, 'รายงานสรุปการเรียกเก็บ_กันยายน2570_รพเสลภูมิ.docx');
});

test('billReportModel: hostile upstream text stays text (escaping happens at render)', () => {
  const d = clone(billBody);
  d.ktpClaim.items[0].name = XSS;
  const m = billReportModel(d, 2570, NOW);
  assert.ok(m.sections[4].table.rows.some((r) => r.includes(XSS)));
});

test('billChartSpecs: six charts, empty sets skipped', () => {
  const specs = billChartSpecs(billBody);
  assert.deepEqual(specs.map((s) => s.id), ['funds', 'smtMonthly', 'opSub', 'ipCombo', 'ipChart', 'ktp']);
  const funds = specs[0];
  assert.equal(funds.type, 'doughnut');
  assert.equal(funds.datasets[0].data.length, funds.labels.length);
  assert.ok(funds.labels[0].includes('IP')); // largest remain first
  assert.deepEqual(specs[1].datasets[0].data, [900 / 1e6, 2100 / 1e6]);
  assert.deepEqual(specs[4].datasets[0].data, [12, 3]);
  assert.equal(specs[3].datasets.length, 2);
  for (const s of specs) { assert.ok(s.caption && s.title && s.width > 0 && s.height > 0 && s.docWidth > 0); }
  const d = clone(billBody);
  d.ktpClaim = null; d.ip = null; d.smt = null;
  assert.deepEqual(billChartSpecs(d).map((s) => s.id), ['opSub']);
  assert.deepEqual(billChartSpecs(null), []);
});

test('billReportAiHtml: AI text is escaped, kept verbatim, no <br>, pre-wrap', () => {
  const out = V.billReportAiHtml(`บรรทัด1\n${XSS}\n**bold** [หมายเหตุ: รายงานยาวเกินกำหนด ข้อความอาจไม่ครบ]`).toString();
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img'));
  assert.ok(!/<br/i.test(out));
  assert.ok(!out.includes('<strong>'));
  assert.ok(out.includes('**bold**'));
  assert.ok(out.includes('\n'));
  assert.match(out, /white-space:\s*pre-wrap/);
  assert.ok(out.includes('[หมายเหตุ: รายงานยาวเกินกำหนด ข้อความอาจไม่ครบ]'));
});

test('billReportModesHtml: three modes, no free text or key input', () => {
  const out = V.billReportModesHtml('detailed').toString();
  assert.match(out, /สรุปผู้บริหาร/);
  assert.match(out, /รายงานเต็ม 13 หมวด/);
  assert.match(out, /เปรียบเทียบรายเดือน/);
  assert.equal((out.match(/data-mode="/g) || []).length, 3);
  assert.ok(!/<textarea|<input/.test(out));
});

test('static checks: no localStorage/apiKey/generativelanguage in the view; docx not statically imported', () => {
  const view = read('web/js/views/bill-report.js');
  for (const w of ['localStorage', 'apiKey', 'generativelanguage']) assert.ok(!view.includes(w), w);
  const dx = read('web/js/report/docx.js');
  assert.ok(!/^\s*import[^;\n]*docx@|^\s*import[^;\n]*from\s+['"][^'"]*docx@/m.test(dx));
  assert.ok(!/import\s*\(/.test(dx), 'no dynamic import either');
  assert.ok(dx.includes('https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js'));
  assert.equal(X.DOCX_URL, 'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js');
  assert.ok(!/docx@9|esm\.sh/.test(dx + view));
  assert.ok(!/docx/.test(read('web/index.html')), 'docx is never loaded by index.html');
});

test('icons used by the view exist', () => {
  const src = read('web/js/views/bill-report.js');
  const names = [...src.matchAll(/data-lucide="([a-z0-9-]+)"/g)].map((m) => m[1]);
  assert.ok(names.length > 0);
  for (const n of names) assert.ok(hasIcon(n), n);
});

// ---- loadDocx with a stubbed document ----
function fakeDoc() {
  const tags = [];
  return {
    tags,
    createElement: () => { const el = { removed: false, remove() { this.removed = true; } }; tags.push(el); return el; },
    head: { appendChild() {} },
  };
}

test('loadDocx: one script tag, shared promise, global check, retry after failure', async () => {
  const realDoc = globalThis.document;
  const doc = fakeDoc();
  globalThis.document = doc;
  delete globalThis.docx;
  try {
    X._resetDocxLoader();
    const p1 = X.loadDocx();
    const p2 = X.loadDocx();
    assert.equal(p1, p2);
    assert.equal(doc.tags.length, 1);
    assert.equal(doc.tags[0].src, X.DOCX_URL);
    // script loads but defines no global -> rejects with the fixed message
    doc.tags[0].onload();
    await assert.rejects(p1, { message: 'โหลดตัวสร้างไฟล์ Word ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต' });
    assert.ok(doc.tags[0].removed);
    // retry creates a fresh tag; network error rejects the same way
    const p3 = X.loadDocx();
    assert.equal(doc.tags.length, 2);
    doc.tags[1].onerror();
    await assert.rejects(p3, { message: 'โหลดตัวสร้างไฟล์ Word ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต' });
    // and a later retry succeeds
    const p4 = X.loadDocx();
    globalThis.docx = { Packer: {}, marker: 1 };
    doc.tags[2].onload();
    assert.equal((await p4).marker, 1);
    assert.equal(doc.tags.length, 3);
    // once loaded, no new tag
    assert.equal((await X.loadDocx()).marker, 1);
    assert.equal(doc.tags.length, 3);
  } finally {
    delete globalThis.docx;
    globalThis.document = realDoc;
    X._resetDocxLoader();
  }
});

// ---- buildBillDocx with a recording stand-in for the docx namespace ----
const fakeDocx = () => {
  const mk = (name) => class { constructor(o) { this.name = name; this.o = o; } };
  const D = {};
  for (const n of ['Document', 'Paragraph', 'TextRun', 'Table', 'TableRow', 'TableCell', 'ImageRun']) D[n] = mk(n);
  D.Packer = { toBlob: async (doc) => ({ doc }) };
  D.AlignmentType = { CENTER: 'center', RIGHT: 'right' };
  D.WidthType = { DXA: 'dxa', PERCENTAGE: 'pct' };
  D.BorderStyle = { SINGLE: 'single' };
  D.ShadingType = { CLEAR: 'clear' };
  return D;
};
const walk = (n, f) => { if (n && typeof n === 'object') { f(n); for (const v of Object.values(n)) walk(v, f); } };

test('buildBillDocx: A4, margins, font, headings, table, images, footer', async () => {
  const D = fakeDocx();
  const model = billReportModel(billBody, 2570, NOW);
  const images = [{ caption: 'แผนภูมิ 1', png: new Uint8Array([1, 2, 3]), width: 500, height: 300 }];
  const { doc } = await X.buildBillDocx(model, images, D);
  assert.equal(doc.name, 'Document');
  assert.equal(doc.o.styles.default.document.run.font, 'TH Sarabun New');
  assert.equal(doc.o.styles.default.document.run.size, 32);
  const sec = doc.o.sections[0];
  assert.deepEqual(sec.properties.page.size, { width: 11906, height: 16838 });
  assert.equal(sec.properties.page.margin.top, 1134);
  assert.equal(sec.properties.page.margin.left, 1134);
  const seen = { Table: 0, ImageRun: 0, texts: [] };
  walk(sec.children, (n) => {
    if (n.name === 'Table') seen.Table++;
    if (n.name === 'ImageRun') { seen.ImageRun++; assert.deepEqual(n.o.transformation, { width: 500, height: 300 }); assert.ok(n.o.data instanceof Uint8Array); }
    if (n.name === 'TextRun') seen.texts.push(n.o.text);
  });
  assert.ok(seen.Table >= 5);
  assert.equal(seen.ImageRun, 1);
  assert.ok(seen.texts.includes('แผนภูมิ 1'));
  assert.ok(seen.texts.some((t) => t.startsWith('1. ')));
  assert.ok(seen.texts.includes('จัดทำโดย: Intelligent Revenue Insight System รพ.เสลภูมิ'));
  const heading = sec.children.flatMap((c) => c.o?.children ?? []).find((r) => r.o?.text?.startsWith('1. '));
  assert.equal(heading.o.size, 36); // 18pt heading
  const noImg = await X.buildBillDocx(model, [], D);
  let n = 0; walk(noImg.doc.o.sections[0].children, (x) => { if (x.name === 'ImageRun') n++; });
  assert.equal(n, 0);
});

test('renderChartPngs: missing Chart.js throws a Thai message', async () => {
  const had = globalThis.Chart;
  delete globalThis.Chart;
  try { await assert.rejects(X.renderChartPngs(billChartSpecs(billBody)), /Chart\.js/); } finally { if (had) globalThis.Chart = had; }
  assert.deepEqual(await X.renderChartPngs([]), []);
});

test('billChartConfig: fixed size, no animation, every spec type maps to a Chart.js type', () => {
  for (const s of billChartSpecs(billBody)) {
    const c = X.billChartConfig(s);
    assert.equal(c.options.animation, false, s.id);
    assert.equal(c.options.responsive, false, s.id);
    assert.equal(c.options.devicePixelRatio, 1, s.id);
    assert.ok(['bar', 'doughnut'].includes(c.type), s.id);
    assert.equal(c.data.labels.length, s.labels.length, s.id);
  }
  const hbar = X.billChartConfig(billChartSpecs(billBody).find((s) => s.id === 'ktp'));
  assert.equal(hbar.options.indexAxis, 'y');
  const combo = X.billChartConfig(billChartSpecs(billBody).find((s) => s.id === 'ipCombo'));
  assert.deepEqual(combo.data.datasets.map((x) => x.type), ['bar', 'line']);
});

// ---- review fixes: absent vs hub-coerced zero ----
const cleaned = (mut) => { const raw = clone(rawBody); mut(raw); return plain(G.billClean_(raw)); };

test('TLM: summary figure, else month sum, else no line (never 0 for absent)', () => {
  const opText = (d) => text(billReportModel(d, 2570, NOW).sections[1]);
  assert.match(opText(billBody), /ธาลัสซีเมีย \(TLM\): 9 บาท/); // summary.totalTlm wins over the month sum 27
  const noSummary = cleaned((r) => { delete r.op.summary.totalTlm; });
  assert.match(opText(noSummary), /ธาลัสซีเมีย \(TLM\): 27 บาท/); // legacy fallback: sum of months
  const absent = cleaned((r) => { delete r.op.summary.totalTlm; r.op.months.forEach((m) => { delete m.thalassemia; }); });
  assert.ok(!opText(absent).includes('TLM'));
  assert.ok(!opText(absent).includes('ธาลัสซีเมีย'));
  assert.match(opText(absent), /RH|ฟื้นฟูสภาพ/); // RH (fixture rh=1 per month) is listed as in v1
});

test('sections and charts whose figures are all hub-coerced 0 are "no data"', () => {
  const empty = cleaned((r) => {
    r.ip = { months: [{ month: 'ต.ค. 69' }, { month: 'พ.ย. 69' }] };
    r.telemed = { months: [{ month: 'ต.ค. 69' }] };
    r.ktpClaim = { items: [{ code: 'S04', name: 'x' }] };
    r.smt.byMonth = [{ month: 'ต.ค. 69' }, { month: 'พ.ย. 69' }];
    r.smt.byFund = [];
  });
  assert.equal(empty.ip.months[0].totalCases, 0); // the hub really did turn them into 0
  const m = billReportModel(empty, 2570, NOW);
  for (const i of [2, 4, 5]) { assert.deepEqual(m.sections[i].paragraphs, ['ยังไม่มีข้อมูล'], m.sections[i].heading); assert.equal(m.sections[i].table, null); }
  const ids = billChartSpecs(empty).map((s) => s.id);
  for (const id of ['smtMonthly', 'ipCombo', 'ipChart', 'ktp', 'funds']) assert.ok(!ids.includes(id), id);
});

test('negative SMT remain still shows in the text lines', () => {
  const d = clone(billBody);
  d.smt.byFund.push({ code: 'LGO', name: 'x', remain: -500 });
  assert.match(text(billReportModel(d, 2570, NOW).sections[10]), /LGO \(SMT คงเหลือ\): -0\.00M/);
});

test('billReportFy: data year wins over the requested one', () => {
  assert.equal(R.billReportFy(2570, 2569), 2569);
  assert.equal(R.billReportFy(2570, undefined), 2570);
  assert.equal(R.billReportFy(2570, null), 2570);
  assert.equal(billReportModel(billBody, R.billReportFy(2570, 2569), NOW).fileName, 'รายงานการเรียกเก็บ_NHSO_ปีงบ2569.docx');
});

test('chart specs carry the section they follow; UCEP OP and IP are split', () => {
  const specs = billChartSpecs(billBody);
  assert.deepEqual(specs.map((s) => s.section), [0, 0, 1, 2, 2, 4]);
  const op = specs.find((s) => s.id === 'opSub');
  assert.ok(op.labels.includes('UCEP ภาครัฐ OP') && op.labels.includes('UCEP ภาครัฐ IP'));
});

test('buildBillDocx: an image follows its own section', async () => {
  const D = fakeDocx();
  const model = billReportModel(billBody, 2570, NOW);
  const im = (section, caption) => ({ section, caption, png: new Uint8Array([1]), width: 10, height: 10 });
  const { doc } = await X.buildBillDocx(model, [im(1, 'หลังหัวข้อ 2'), im(undefined, 'ท้ายเล่ม')], D);
  const order = [];
  for (const c of doc.o.sections[0].children) {
    walk(c, (n) => { if (n.name === 'TextRun') order.push(n.o.text); });
  }
  const at = (t) => order.indexOf(t);
  assert.ok(at('2. กองทุนผู้ป่วยนอก (OP)') < at('หลังหัวข้อ 2') && at('หลังหัวข้อ 2') < at('3. กองทุนผู้ป่วยใน (IP)'));
  assert.ok(at('ท้ายเล่ม') > at('12. กองทุนอื่นๆ'));
});

test('view: AI text is set with textContent; BOM is an escape; docx loads before the charts render', () => {
  const v = read('web/js/views/bill-report.js');
  assert.ok(v.includes("$('#ai-text').textContent = text"));
  assert.ok(v.includes("'\\uFEFF'") && !v.includes('\uFEFF'));
  assert.ok(v.indexOf('await loadDocx()') < v.indexOf('await renderChartPngs'));
});

test('billReportHasData: false for null and zero-filled data, true when a table would print', () => {
  assert.equal(R.billReportHasData(null), false);
  const zero = clone(billBody);
  ['op', 'ip', 'anc', 'ofc', 'lgo', 'telemed', 'kidney', 'rh', 'hcDrug', 'otherFunds', 'ktpClaim', 'mophClaim'].forEach((k) => { zero[k] = null; });
  zero.opFixed = null; zero.ipSum = null; zero.pivotMap = null;
  zero.smt = { summary: { totalAmount: 0, totalNet: 0, totalRecords: 0 }, byFund: [{ code: 'OP', name: 'x', count: 0, amount: 0, net: 0, remain: 0 }], byMonth: [] };
  assert.equal(R.billReportHasData(zero), false);
  const keepMap = G.billClean_({ success: true, fiscalYear: 2570, pivotMap: { mappings: [{ shortCode: 'OP', mainFund: 'x', subFund: 'y' }] } });
  assert.equal(R.billReportHasData(plain(keepMap)), false); // a reference table alone is not data
  assert.equal(R.billReportHasData(clone(billBody)), true);
});

test('view: AI card shows the fiscal-year note and the .txt is named with the data year; word buttons gated by billReportHasData', () => {
  const v = read('web/js/views/bill-report.js');
  assert.ok(v.includes('id="ai-fynote"') && v.includes("$('#ai-fynote').textContent = fyNote"));
  assert.ok(v.includes('ปีงบ${dataFy}.txt') && !v.includes('ปีงบ${fy}.txt'));
  assert.ok(v.includes('billReportHasData(d)'));
});
