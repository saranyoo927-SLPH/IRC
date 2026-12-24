// IRIS report model: the page's own numbers (PageReport, built by a per-page adapter) plus IRIS's wording, in three shapes:
// the Word model, an HTML preview and the plain text of the copy button. Pure: the caller passes `nowIso`.
import { html } from '../html.js';
import { fmtDateTimeBE } from '../format.js';
import { AI_STATUS, AI_LEVEL } from '../exec/ai.js';
import { IRIS_TEXT } from './card.js';

export const IRIS_TABLE_MAX = 30;
// A chart with nothing to draw for the scope: the page card and the report both say so, never leave a gap.
export const IRIS_NO_DATA = 'ไม่มีข้อมูลในช่วงที่เลือก';
const NO_CHART = 'ไม่มีกราฟ (โหลดตัววาดกราฟไม่สำเร็จ)';

const own = (t, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(t, k) ? t[k] : null);
const str = (v) => (typeof v === 'string' ? v : '');
// Word fonts and a plain-text paste may lack emoji glyphs: the report uses the labels of AI_LEVEL / AI_STATUS without the leading emoji.
// Emoji parts: pictographs, flag letters, the keycap mark, variation selector, joiner and the tag letters of subdivision flags.
const EMOJI = '\\p{Extended_Pictographic}\\p{Regional_Indicator}\\uFE0F\\u200D\\u20E3\\u{E0020}-\\u{E007F}';
const LEAD_EMOJI = new RegExp('^[' + EMOJI + '\\s]+', 'u');
const ANY_EMOJI = new RegExp('[' + EMOJI + ']', 'gu');
const plain = (s) => s.replace(LEAD_EMOJI, '');
// AI-written text must carry no markdown or emoji into the Word file or the copied text.
const clean = (v) => str(v).replace(/\*\*|__/g, '').replace(/^\s*#+\s*/gm, '').replace(/\|/g, ' ').replace(ANY_EMOJI, '')
  .replace(/[ \t]{2,}/g, ' ').replace(/^[ \t]+|[ \t]+$/gm, '').trim();
const levelText = (lv) => plain((own(AI_LEVEL, lv) || AI_LEVEL.info).text);

export function irisChart({ id, title, type, labels, datasets, stacked, unit }) {
  return { id, title, type, labels, datasets, stacked, unit, width: 1000, height: 500, docWidth: 600, section: 2, caption: title };
}

// A chart the page shows as a "no data" card: the report names it with IRIS_NO_DATA instead of drawing it.
export function irisEmptyChart(title) {
  return { title, empty: true };
}

const numbered = (list) => list.map((x, i) => `${i + 1}. ${x}`);

export function buildIrisReport({ page, scopeLabel, asOfText, nowIso, filterNote, iris, irisError }) {
  const r = (iris && iris.result) || null;
  const sub2 = [asOfText, 'จัดทำเมื่อ ' + fmtDateTimeBE(nowIso) + ' น.', r ? 'บทวิเคราะห์โดย น้อง IRIS' : ''].filter(Boolean).join(' · ');
  const subtitle = ['โรงพยาบาลเสลภูมิ', sub2];
  if (filterNote) subtitle.push(filterNote);
  const irisMissing = r ? '' : 'ยังไม่มีคำบรรยายจาก IRIS: ' + str(irisError);
  const stat = r ? (own(AI_STATUS, r.status) || AI_STATUS.yellow) : null;
  const rt = r && Array.isArray(r.reportText) ? r.reportText.map(clean).filter(Boolean) : [];
  const summary = r ? [`สถานะภาพรวม: ${plain(clean(r.statusText) || stat.text)}`, ...(rt.length ? rt : [clean(r.summary)])].filter(Boolean) : [];
  const findings = r && Array.isArray(r.findings) ? r.findings.map((f) => ({
    level: levelText(f && f.level), title: clean(f && f.title), detail: clean(f && f.detail), action: clean(f && f.action),
  })) : [];
  const recommendations = r && Array.isArray(r.recommendations) ? r.recommendations.map(clean).filter(Boolean) : [];
  const tables = (page.tables || []).map((t) => {
    // a row is cut or padded to the header, so a short or long row never shifts the columns of the Word table
    const width = t.columns.length;
    const rows = (Array.isArray(t.rows) ? t.rows : []).map((r) => Array.from({ length: width }, (_, i) => (Array.isArray(r) && r[i] !== undefined && r[i] !== null ? r[i] : '')));
    const total = rows.length;
    const cut = total > IRIS_TABLE_MAX;
    return { title: t.title, columns: t.columns, rows: cut ? rows.slice(0, IRIS_TABLE_MAX) : rows, moreHref: t.moreHref,
      note: cut ? `แสดง ${IRIS_TABLE_MAX} จาก ${total} แถว ดูทั้งหมดในหน้า ${page.title}` : '' };
  });
  const fileName = ('รายงาน_' + page.shortName + '_' + scopeLabel).replace(/[\s·/\\:*?"<>|]/g, '') + '.docx';
  // The title names the period, so the Word heading, the preview, the dialog label and the copied text all carry it.
  const title = [page.title, str(scopeLabel)].filter(Boolean).join(' · ');
  const allCharts = page.charts || [];
  const charts = allCharts.filter((c) => !c.empty);
  const emptyCharts = allCharts.filter((c) => c.empty).map((c) => c.title);
  return { title, subtitle, summary, irisMissing, tiles: page.tiles || [], charts, emptyCharts, tables, findings, recommendations, disclaimer: IRIS_TEXT.disclaimer, fileName };
}

const findingLine = (f) => `[${f.level}] ${f.title} — ${f.detail}${f.action ? ' แนะนำ: ' + f.action : ''}`;
const adviceParas = (rm) => (rm.irisMissing ? [rm.irisMissing]
  : [...rm.findings.map(findingLine), ...numbered(rm.recommendations)]);
const chartNotes = (rm, images) => [
  ...(rm.charts.length && !images.length ? [NO_CHART] : []),
  ...(rm.emptyCharts || []).map((t) => `${t}: ${IRIS_NO_DATA}`),
];

// images: the charts that were drawn (renderChartPngs); charts that could not be drawn leave the no-chart note in section 3.
export function reportDocxModel(rm, images = []) {
  const sections = [
    { heading: '1. บทสรุป', paragraphs: rm.irisMissing ? [rm.irisMissing] : rm.summary },
    { heading: '2. ตัวชี้วัดหลัก', paragraphs: [], table: { columns: ['รายการ', 'ค่า', 'หมายเหตุ'], rows: rm.tiles.map((t) => [t.label, t.value, t.sub || '']) } },
    { heading: '3. กราฟ', paragraphs: chartNotes(rm, images) },
    ...rm.tables.map((t, i) => ({ heading: `4.${i + 1} ${t.title}`, paragraphs: t.note ? [t.note] : [], table: { columns: t.columns, rows: t.rows } })),
    { heading: '5. ข้อสังเกตและข้อเสนอแนะ', paragraphs: adviceParas(rm) },
  ];
  return { title: rm.title, subtitle: rm.subtitle, sections, notes: [], footer: [rm.disclaimer] };
}

export function reportPreviewHtml(rm, images = []) {
  const m = reportDocxModel(rm, images);
  const body = m.sections.map((s, i) => {
    const imgs = i === 2 ? images.map((im) => html`<figure><img src="${im.dataUrl}" alt="${im.caption}"><figcaption>${im.caption}</figcaption></figure>`) : '';
    const tbl = s.table ? html`<div class="table-wrap"><table><thead><tr>${s.table.columns.map((c) => html`<th>${c}</th>`)}</tr></thead>
      <tbody>${s.table.rows.map((row) => html`<tr>${row.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>` : '';
    return html`<section><h3>${s.heading}</h3>${s.paragraphs.map((p) => (i === 2 ? html`<p class="muted">${p}</p>` : html`<p>${p}</p>`))}${tbl}${imgs}</section>`;
  });
  return html`<article class="iris-report"><h2>${m.title}</h2>${m.subtitle.map((s) => html`<p class="muted">${s}</p>`)}${body}
    <p class="muted ai-disclaimer">${rm.disclaimer}</p></article>`;
}

export function reportPlainText(rm) {
  const L = [rm.title, ...rm.subtitle, ''];
  L.push('บทสรุป', ...(rm.irisMissing ? [rm.irisMissing] : rm.summary), '');
  L.push('ตัวชี้วัดหลัก', ...rm.tiles.map((t) => `• ${t.label}: ${t.value}${t.sub ? ` (${t.sub})` : ''}`), '');
  if (rm.irisMissing) L.push('ข้อสังเกตและข้อเสนอแนะ', rm.irisMissing, '');
  else {
    if (rm.findings.length) L.push('ข้อสังเกต', ...rm.findings.map((f) => '• ' + findingLine(f)), '');
    if (rm.recommendations.length) L.push('ข้อเสนอแนะ', ...numbered(rm.recommendations), '');
  }
  L.push(rm.disclaimer);
  return L.join('\n');
}
