import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = globalThis.document || { createElement: () => ({}) };
const R = await import('../../web/js/report/docx.js');
const B = await import('../../web/js/bill/docx.js');

const base = (o) => ({ id: 'x', title: 'หัวข้อ', labels: ['a', 'b'], width: 800, height: 400, docWidth: 600, ...o });

test('group config: legend on top, stacked and % axis max 100', () => {
  const cfg = R.chartConfig(base({ type: 'group', stacked: true, unit: '%', datasets: [{ label: 'A', data: [1, 2] }, { label: 'B', data: [3, 4], color: '#123456' }] }));
  assert.equal(cfg.type, 'bar');
  assert.equal(cfg.data.datasets.length, 2);
  assert.equal(cfg.options.plugins.legend.display, true);
  assert.equal(cfg.options.plugins.legend.position, 'top');
  assert.equal(cfg.options.scales.x.stacked, true);
  assert.equal(cfg.options.scales.y.stacked, true);
  assert.equal(cfg.options.scales.y.max, 100);
  assert.equal(cfg.data.datasets[1].backgroundColor, '#123456');
  const plain = R.chartConfig(base({ type: 'group', datasets: [{ label: 'A', data: [1, 2] }] }));
  assert.ok(!plain.options.scales.x.stacked);
  assert.equal(plain.options.scales.y.max, undefined);
});

test('line config: line type, legend, gaps not spanned', () => {
  const cfg = R.chartConfig(base({ type: 'line', datasets: [{ label: 'A', data: [1, null] }, { label: 'B', data: [2, 3] }] }));
  assert.equal(cfg.type, 'line');
  assert.equal(cfg.data.datasets.length, 2);
  assert.equal(cfg.options.plugins.legend.display, true);
  assert.equal(cfg.options.plugins.legend.position, 'top');
  for (const d of cfg.data.datasets) { assert.equal(d.spanGaps, false); assert.equal(d.tension, 0.3); }
  assert.notEqual(cfg.data.datasets[0].borderColor, cfg.data.datasets[1].borderColor);
});

test('subtitle: lines follow the title, centred', async () => {
  const mk = (name) => class { constructor(o) { this.name = name; this.o = o; } };
  const D = {};
  for (const n of ['Document', 'Paragraph', 'TextRun', 'Table', 'TableRow', 'TableCell', 'ImageRun']) D[n] = mk(n);
  D.Packer = { toBlob: async (doc) => ({ doc }) };
  D.AlignmentType = { CENTER: 'center', RIGHT: 'right' };
  D.WidthType = { DXA: 'dxa' }; D.BorderStyle = { SINGLE: 'single' }; D.ShadingType = { CLEAR: 'clear' };
  const model = { title: 'ชื่อเรื่อง', subtitle: ['บรรทัดหนึ่ง', 'บรรทัดสอง'], sections: [], notes: [], footer: [] };
  const { doc } = await R.buildReportDocx(model, [], D);
  const kids = doc.o.sections[0].children;
  const txt = (p) => p.o.children[0].o;
  assert.equal(txt(kids[0]).text, 'ชื่อเรื่อง');
  for (const [i, t] of [[1, 'บรรทัดหนึ่ง'], [2, 'บรรทัดสอง']]) {
    assert.equal(txt(kids[i]).text, t);
    assert.equal(txt(kids[i]).size, 28);
    assert.equal(txt(kids[i]).color, '555555');
    assert.equal(kids[i].o.alignment, 'center');
  }
  const none = await R.buildReportDocx({ ...model, subtitle: undefined }, [], D);
  assert.equal(none.doc.o.sections[0].children.length, 1);
  // a single string is one line; anything else adds none
  const one = await R.buildReportDocx({ ...model, subtitle: 'บรรทัดเดียว' }, [], D);
  assert.equal(one.doc.o.sections[0].children.length, 2);
  assert.equal(txt(one.doc.o.sections[0].children[1]).text, 'บรรทัดเดียว');
  for (const bad of [42, { a: 1 }, null, '']) assert.equal((await R.buildReportDocx({ ...model, subtitle: bad }, [], D)).doc.o.sections[0].children.length, 1, String(bad));
});

test('table: a short row is padded and a long row cut to the header', async () => {
  const mk = (name) => class { constructor(o) { this.name = name; this.o = o; } };
  const D = {};
  for (const n of ['Document', 'Paragraph', 'TextRun', 'Table', 'TableRow', 'TableCell', 'ImageRun']) D[n] = mk(n);
  D.Packer = { toBlob: async (doc) => ({ doc }) };
  D.AlignmentType = { CENTER: 'center', RIGHT: 'right' };
  D.WidthType = { DXA: 'dxa' }; D.BorderStyle = { SINGLE: 'single' }; D.ShadingType = { CLEAR: 'clear' };
  const model = { title: 't', sections: [{ heading: 'h', paragraphs: [], table: { columns: ['ก', 'ข', 'ค'], rows: [['1'], ['1', '2', '3', '4'], null] } }], notes: [], footer: [] };
  const { doc } = await R.buildReportDocx(model, [], D);
  const table = doc.o.sections[0].children.find((k) => k.name === 'Table');
  assert.deepEqual(table.o.rows.map((r) => r.o.children.length), [3, 3, 3, 3]);
  const text = (r, i) => r.o.children[i].o.children[0].o.children[0].o.text;
  assert.deepEqual([0, 1, 2].map((i) => text(table.o.rows[1], i)), ['1', '', '']);
  assert.deepEqual([0, 1, 2].map((i) => text(table.o.rows[2], i)), ['1', '2', '3']);
  const noRows = await R.buildReportDocx({ ...model, sections: [{ heading: 'h', paragraphs: [], table: { columns: ['ก'], rows: undefined } }] }, [], D);
  assert.equal(noRows.doc.o.sections[0].children.find((k) => k.name === 'Table').o.rows.length, 1);
});

test('wordErrorText: Thai messages pass, anything else becomes the Thai line', () => {
  assert.equal(R.wordErrorText(new Error('โหลดตัวสร้างไฟล์ Word ไม่สำเร็จ')), 'โหลดตัวสร้างไฟล์ Word ไม่สำเร็จ');
  for (const e of [new Error('Failed to fetch'), new TypeError('x is undefined'), null, undefined, 'text', { message: 42 }]) assert.equal(R.wordErrorText(e), R.WORD_FAILED);
});

test('dataUrl: renderChartPngs returns the same PNG as a data URL', async () => {
  const had = { Chart: globalThis.Chart, document: globalThis.document };
  const url = 'data:image/png;base64,AQID';
  let calls = 0;
  globalThis.document = { createElement: () => ({ toDataURL: () => { calls++; return url; } }) };
  globalThis.Chart = class { destroy() {} };
  try {
    const out = await R.renderChartPngs([base({ type: 'line', datasets: [{ label: 'A', data: [1, 2] }], caption: 'c', section: 0 })]);
    assert.equal(out.length, 1);
    assert.ok(out[0].dataUrl.startsWith('data:image/png'));
    assert.deepEqual([...out[0].png], [1, 2, 3]);
    assert.equal(calls, 1);
  } finally { globalThis.Chart = had.Chart; globalThis.document = had.document; }
});

test('re-export: bill/docx.js keeps the old names, same functions', () => {
  assert.equal(B.DOCX_URL, R.DOCX_URL);
  assert.equal(B.loadDocx, R.loadDocx);
  assert.equal(B._resetDocxLoader, R._resetDocxLoader);
  assert.equal(B.downloadBlob, R.downloadBlob);
  assert.equal(B.renderChartPngs, R.renderChartPngs);
  assert.equal(B.billChartConfig, R.chartConfig);
  assert.equal(B.buildBillDocx, R.buildReportDocx);
});
