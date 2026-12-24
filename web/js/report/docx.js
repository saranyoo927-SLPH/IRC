// Browser side of the Word reports (Claim Center and the IRIS dashboards): loads docx 8.5.0 on demand, renders the report charts to PNG and builds the document.
// docx is never imported statically and index.html never loads it; the <script> is created when a report button is clicked.
export const DOCX_URL = 'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js';
const LOAD_ERROR = 'โหลดตัวสร้างไฟล์ Word ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต';
export const WORD_FAILED = 'สร้างไฟล์ Word ไม่สำเร็จ กรุณาลองใหม่';

// The line a Word button shows when building the file failed: our own Thai messages (the loader, Chart.js missing) as
// they are; anything else, such as an English error from the docx library or the browser, becomes WORD_FAILED.
export function wordErrorText(err) {
  const m = err && typeof err.message === 'string' ? err.message : '';
  return /[\u0E01-\u0E5B]/.test(m) ? m : WORD_FAILED;
}
const FONT = 'TH Sarabun New';
const FONT_UI = "'IBM Plex Sans Thai', system-ui, sans-serif";

let pending = null;

// Test hook: forget a finished or failed load.
export function _resetDocxLoader() { pending = null; }

// One <script> tag and one shared promise; a failure removes the tag and clears the promise so a later click can retry.
export function loadDocx() {
  if (globalThis.docx && globalThis.docx.Packer) return Promise.resolve(globalThis.docx);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    const fail = () => { try { s.remove(); } catch { /* already gone */ } pending = null; reject(new Error(LOAD_ERROR)); };
    s.onload = () => (globalThis.docx && globalThis.docx.Packer ? resolve(globalThis.docx) : fail());
    s.onerror = fail;
    s.src = DOCX_URL;
    s.async = true;
    document.head.appendChild(s);
  });
  return pending;
}

// ---- charts ----
const NAVY = '#12335b', TEAL = '#2ca6a4', SKY = '#4c9be8', AMBER = '#e6a532';
const PAL = [NAVY, TEAL, SKY, AMBER, '#4caf7d', '#7d6bb0', '#d76a6a', '#9aa7b4'];
const fmtVal = (kind) => (kind === 'm1' ? (v) => Number(v).toFixed(1) : (v) => Number(v).toLocaleString('th-TH', { maximumFractionDigits: 0 }));

const whiteBg = {
  id: 'whiteBg',
  beforeDraw(ch) {
    const c = ch.ctx;
    c.save(); c.globalCompositeOperation = 'destination-over'; c.fillStyle = '#fff'; c.fillRect(0, 0, ch.width, ch.height); c.restore();
  },
};
const valueLabels = (fmt) => ({
  id: 'valueLabels',
  afterDatasetsDraw(ch) {
    const c = ch.ctx;
    c.save(); c.font = `600 13px ${FONT_UI}`; c.fillStyle = NAVY;
    const horiz = ch.options.indexAxis === 'y';
    ch.data.datasets.forEach((ds, di) => {
      if (ds.type === 'line') return;
      ch.getDatasetMeta(di).data.forEach((el, i) => {
        if (ds.data[i] === null || ds.data[i] === undefined) return;
        const t = fmt(ds.data[i]);
        if (horiz) { c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillText(t, el.x + 6, el.y); } else { c.textAlign = 'center'; c.textBaseline = 'bottom'; c.fillText(t, el.x, el.y - 4); }
      });
    });
    c.restore();
  },
});
const centerText = (lines) => ({
  id: 'centerText',
  afterDraw(ch) {
    const a = ch.chartArea;
    if (!a) return;
    const c = ch.ctx, x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2;
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = NAVY;
    lines.forEach((t, i) => { c.font = `${i === 1 ? 'bold 30px' : '18px'} ${FONT_UI}`; c.fillText(t, x, y + (i - 1) * 30); });
    c.restore();
  },
});

// Chart.js config for one chart spec (billChartSpecs() or an IRIS page): fixed size, no animation, white background (so the PNG reads on any page).
// The shared barChart/doughnutChart helpers of ui/charts.js are not used here on purpose: they are responsive, in-page helpers
// (animated, no value labels, centre text or combo axes), while an off-screen PNG needs a fixed size and a synchronous draw.
export function chartConfig(spec) {
  const title = { display: true, text: spec.title, color: NAVY, font: { size: 19, weight: 'bold', family: FONT_UI } };
  const options = { responsive: false, maintainAspectRatio: false, animation: false, devicePixelRatio: 1, font: { family: FONT_UI }, plugins: { title, legend: { display: false } } };
  const plugins = [whiteBg];
  const ds0 = spec.datasets[0];
  if (spec.type === 'doughnut') {
    options.cutout = '58%';
    options.plugins.legend = { display: true, position: spec.id === 'funds' ? 'right' : 'bottom', labels: { font: { size: 15, family: FONT_UI }, boxWidth: 14 } };
    if (spec.center) plugins.push(centerText(spec.center));
    return { type: 'doughnut', data: { labels: spec.labels, datasets: [{ data: ds0.data, backgroundColor: ds0.colors || PAL, borderColor: '#fff', borderWidth: 2 }] }, options, plugins };
  }
  if (spec.type === 'combo') {
    options.plugins.legend = { display: true, position: 'top', labels: { font: { size: 14, family: FONT_UI } } };
    options.scales = {
      y: { position: 'left', title: { display: true, text: 'ล้านบาท' }, grid: { color: '#eee' } },
      y1: { position: 'right', title: { display: true, text: 'ราย' }, grid: { drawOnChartArea: false } },
    };
    return {
      type: 'bar',
      data: { labels: spec.labels, datasets: spec.datasets.map((s) => (s.kind === 'line'
        ? { type: 'line', label: s.label, data: s.data, borderColor: AMBER, backgroundColor: AMBER, yAxisID: s.axis, tension: 0.3, pointRadius: 4, borderWidth: 3 }
        : { type: 'bar', label: s.label, data: s.data, backgroundColor: NAVY, yAxisID: s.axis })) },
      options, plugins,
    };
  }
  if (spec.type === 'group') {
    options.plugins.legend = { display: true, position: 'top', labels: { font: { size: 14, family: FONT_UI } } };
    const pct = spec.unit === '%';
    options.scales = {
      x: { ...(spec.stacked ? { stacked: true } : {}), ticks: { font: { size: 14, family: FONT_UI } } },
      y: { ...(spec.stacked ? { stacked: true } : {}), ...(pct ? { max: 100 } : {}), ...(spec.unit ? { title: { display: true, text: spec.unit } } : {}), grid: { color: '#eee' } },
    };
    return {
      type: 'bar',
      data: { labels: spec.labels, datasets: spec.datasets.map((s, i) => ({ label: s.label, data: s.data, backgroundColor: s.color || PAL[i % PAL.length] })) },
      options, plugins,
    };
  }
  if (spec.type === 'line') {
    options.plugins.legend = { display: true, position: 'top', labels: { font: { size: 14, family: FONT_UI } } };
    options.scales = { x: { ticks: { font: { size: 14, family: FONT_UI } } }, y: { grid: { color: '#eee' }, ...(spec.unit ? { title: { display: true, text: spec.unit } } : {}) } };
    return {
      type: 'line',
      data: { labels: spec.labels, datasets: spec.datasets.map((s, i) => { const c = s.color || PAL[i % PAL.length]; return { label: s.label, data: s.data, borderColor: c, backgroundColor: c, tension: 0.3, spanGaps: false, pointRadius: 4, borderWidth: 3 }; }) },
      options, plugins,
    };
  }
  const horiz = spec.type === 'hbar';
  const n = ds0.data.length;
  if (horiz) { options.indexAxis = 'y'; options.layout = { padding: { right: 150 } }; }
  plugins.push(valueLabels(fmtVal(spec.valueFormat)));
  const base = ds0.color || (horiz ? SKY : TEAL); // an IRIS chart keeps its page colour; the Claim Center specs pass none
  const last = horiz ? NAVY : AMBER;
  return {
    type: 'bar',
    data: { labels: spec.labels, datasets: [{ data: ds0.data, backgroundColor: ds0.data.map((_, i) => (ds0.highlightLast && i === n - 1 ? last : base)), borderColor: '#fff', borderWidth: 1 }] },
    options: { ...options, scales: { [horiz ? 'x' : 'y']: { grid: { color: '#eee' } }, [horiz ? 'y' : 'x']: { ticks: { font: { size: 14, family: FONT_UI } } } } },
    plugins,
  };
}

const pngBytes = (dataUrl) => {
  const b = atob(dataUrl.split(',')[1]);
  const a = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
  return a;
};

// Draws each spec on an off-screen canvas and returns [{section, caption, png: Uint8Array, dataUrl, width, height}] (width/height = size in the document).
// Every chart is destroyed once its PNG is read; one that fails to draw is left out.
export async function renderChartPngs(specs) {
  if (!specs.length) return [];
  const C = globalThis.Chart;
  if (!C) throw new Error('ไม่พบ Chart.js บนหน้านี้ จึงสร้างกราฟไม่ได้');
  const out = [];
  for (const spec of specs) {
    const canvas = document.createElement('canvas');
    canvas.width = spec.width;
    canvas.height = spec.height;
    let chart = null;
    try {
      chart = new C(canvas, chartConfig(spec));
      const dataUrl = canvas.toDataURL('image/png');
      out.push({ section: spec.section, caption: spec.caption, png: pngBytes(dataUrl), dataUrl, width: spec.docWidth, height: Math.round(spec.docWidth * spec.height / spec.width) });
    } catch { /* this chart is skipped */ } finally {
      try { chart?.destroy(); } catch { /* already gone */ }
    }
  }
  return out;
}

// ---- document ----
const PAGE = { width: 11906, height: 16838 }; // A4 in twips
const MARGIN = 1134;
const CONTENT_W = PAGE.width - 2 * MARGIN;
const NUMERIC = /^-?[\d,]+(\.\d+)?%?$/;

// model: billReportModel() result or an IRIS report model (optional subtitle: string[]); images: renderChartPngs() result (may be empty). D: the docx namespace (default: the loaded global).
// Returns a Blob.
export async function buildReportDocx(model, images = [], D = globalThis.docx) {
  const { Document, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun, Packer, AlignmentType, WidthType, BorderStyle, ShadingType } = D;
  const run = (text, o = {}) => new TextRun({ text, bold: !!o.bold, italics: !!o.italics, size: o.size || 32, color: o.color, font: FONT });
  const para = (text, o = {}) => new Paragraph({ alignment: o.align, spacing: { before: o.before || 0, after: o.after ?? 60 }, indent: o.indent, border: o.border, children: [run(text, o)] });
  const heading = (text) => para(text, { bold: true, size: 36, color: '12335b', before: 240, after: 100 });
  const bullet = (text) => para(text, { indent: { left: 360 } });

  const cell = (text, w, { head, num }) => new TableCell({
    width: { size: w, type: WidthType.DXA },
    shading: head ? { type: ShadingType.CLEAR, fill: 'E6F2F1', color: 'auto' } : undefined,
    children: [new Paragraph({ alignment: num ? AlignmentType.RIGHT : undefined, children: [run(String(text ?? ''), { size: 22, bold: head })] })],
  });
  const tableOf = (t) => {
    const n = t.columns.length;
    // every row has exactly one cell per column: a short row is padded, a long one cut, so Word never gets a ragged table
    const rows = (Array.isArray(t.rows) ? t.rows : []).map((r) => Array.from({ length: n }, (_, i) => (Array.isArray(r) ? r[i] : undefined)));
    const w = Math.floor(CONTENT_W / n);
    const widths = t.columns.map(() => w);
    const numeric = t.columns.map((_, i) => rows.some((r) => NUMERIC.test(String(r[i] ?? ''))));
    const edge = { style: BorderStyle.SINGLE, size: 4, color: 'BBBBBB' };
    return new Table({
      width: { size: w * n, type: WidthType.DXA },
      columnWidths: widths,
      borders: { top: edge, bottom: edge, left: edge, right: edge, insideHorizontal: edge, insideVertical: edge },
      rows: [
        new TableRow({ tableHeader: true, cantSplit: true, children: t.columns.map((c, i) => cell(c, w, { head: true, num: numeric[i] })) }),
        ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(v, w, { num: numeric[i] })) })),
      ],
    });
  };

  const K = [para(model.title, { bold: true, size: 40, color: '064e3b', align: AlignmentType.CENTER, after: 240 })];
  // subtitle: a list of lines; a single string is one line, anything else none
  const subs = Array.isArray(model.subtitle) ? model.subtitle.map(String) : (typeof model.subtitle === 'string' && model.subtitle ? [model.subtitle] : []);
  for (const [i, t] of subs.entries()) K.push(para(t, { size: 28, color: '555555', align: AlignmentType.CENTER, after: i === subs.length - 1 ? 200 : 40 }));
  const imageBlock = (im) => [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 80, after: 60 },
      children: [new ImageRun({ data: im.png, transformation: { width: im.width, height: im.height } })] }),
    para(im.caption, { size: 26, color: '555555', align: AlignmentType.CENTER, after: 160 }),
  ];
  for (const [i, s] of model.sections.entries()) {
    K.push(heading(s.heading));
    for (const p of s.paragraphs) K.push(bullet(p));
    if (s.table) { K.push(tableOf(s.table)); K.push(para('', { after: 60 })); }
    images.filter((im) => im.section === i).forEach((im) => K.push(...imageBlock(im)));
  }
  // Images that name no section (or one that does not exist) go in a block of their own at the end.
  const loose = images.filter((im) => !(Number.isInteger(im.section) && im.section >= 0 && im.section < model.sections.length));
  if (loose.length) {
    K.push(heading('แผนภูมิประกอบรายงาน'));
    loose.forEach((im) => K.push(...imageBlock(im)));
  }
  if (model.notes.length) {
    K.push(para('หมายเหตุการตรวจสอบความถูกต้องของข้อมูล', { bold: true, before: 240, after: 80, border: { top: { style: BorderStyle.SINGLE, size: 6, color: '888888', space: 6 } } }));
    for (const n of model.notes) K.push(para(`• ${n}`, { size: 28, color: '555555', indent: { left: 360 }, after: 40 }));
  }
  (model.footer || []).forEach((t, i) => K.push(para(t, { italics: true, size: 28, color: '777777', before: i === 0 ? 300 : 0 })));

  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: 32 } } } },
    sections: [{ properties: { page: { size: PAGE, margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN } } }, children: K }],
  });
  return Packer.toBlob(doc);
}

// Saves a Blob through a temporary link; the object URL is revoked afterwards.
export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
