// A KPI figure stays inside its card: the markup tells CSS how many characters the figure needs (--fit-len), and CSS
// shrinks the figure until it fits the card's width on one line. Before this, ฿1,234.50 overflowed a TLM or DMIS tile
// on a 1600px screen, 1,278,000 touched the edge of an INST tile, and DMIS fund cards cut ฿245,800.50 to "฿245,800.…".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.location = { hash: '#/', hostname: 'example.org' };
globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { fitLen } = await import('../../web/js/ui/fit.js');
const { tlmKpiTileHtml } = await import('../../web/js/views/tlm-dashboard.js');
const { dmisKpiTileHtml } = await import('../../web/js/views/dmis-dashboard.js');
const { buildFundCards, renderFundCards } = await import('../../web/js/views/dmis-funds.js');
const { buildHomeModel, renderHome } = await import('../../web/js/views/home.js');
const { MODULES } = await import('../../web/js/nav.js');

const css = readFileSync(new URL('../../web/css/app.css', import.meta.url), 'utf8');
const rule = (sel) => css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'))?.[1] ?? '';

test('fitLen: characters a figure needs; Thai marks above or below a letter take no width', () => {
  assert.equal(fitLen('฿39,493,244.97'), 14);
  assert.equal(fitLen('39.49 ล้านบาท'), 12);
  assert.equal(fitLen('12 รายการ'), 9);
  assert.equal(fitLen('ผู้ป่วย'), 4);
  assert.equal(fitLen(1234), 4);
  assert.equal(fitLen(''), 1);
  assert.equal(fitLen(null), 1);
});

test('KPI tiles (TLM, CHART, INST, AR, BILL share tlmKpiTileHtml; DMIS has its own) carry --fit-len on the figure', () => {
  const t = tlmKpiTileHtml({ icon: 'wallet', st: 'ok', label: 'x', value: '฿1,234.50', sub: 'y' }).toString();
  assert.ok(t.includes('<strong class="v" style="--fit-len:9">฿1,234.50</strong>'), t);
  const d = dmisKpiTileHtml({ icon: 'receipt', st: 'info', label: 'เรียกเก็บ', value: '฿245,800.50', unit: '' }).toString();
  assert.ok(d.includes('<strong class="v" style="--fit-len:11">฿245,800.50</strong>'), d);
});

test('DMIS fund cards and home cards carry --fit-len on each figure', () => {
  const card = { code: 'DMTB', name: 'วัณโรค', description: 'x', icon: 'microscope', hasData: true, repCount: 1, itemCount: 3,
    claim: 245800.5, pay: 198300, deny: 47500.5, pct: 80.67, openCount: 0, openAmount: 0, recovered: 0 };
  const funds = renderFundCards(buildFundCards({ fy: 2570, cards: [card] }, ['view.summary']), { loggedIn: true }).toString();
  assert.ok(funds.includes('<strong style="--fit-len:11">฿245,800.50</strong>'), 'claim');
  assert.ok(funds.includes('<strong style="--fit-len:8">฿198,300</strong>'), 'pay');
  const summary = { fy: 2570, cards: { CHART: { state: 'ok', metrics: [{ label: 'รอรับชดเชย', value: 300, unit: 'บาท' }, { label: 'ติด C', value: 12, unit: 'รายการ' }] } } };
  const home = renderHome(buildHomeModel(MODULES, summary, {}, ['view.summary'], {})).toString();
  assert.ok(home.includes('<strong style="--fit-len:4">฿300</strong>'), 'home baht');
  assert.ok(home.includes('<strong style="--fit-len:9">12 รายการ</strong>'), 'home count');
});

test('CSS: a KPI figure shrinks to fit its card on one line, and DMIS/home figures are no longer cut with …', () => {
  assert.match(rule('.kpi-tile'), /container-type:\s*inline-size/);
  assert.match(rule('.kpi-tile:has(> .ico)'), /--ico-w:\s*66px/);
  const v = rule('.kpi-tile strong, .kpi-tile .v');
  assert.match(v, /font-size:\s*clamp\(14px,\s*calc\(\(100cqi - var\(--ico-w, 0px\)\) \/ \(var\(--fit-len, 1\) \* \.6\)\),\s*30px\)/);
  assert.match(v, /white-space:\s*nowrap/);
  assert.match(rule('.fund-fig'), /container-type:\s*inline-size/);
  const f = rule('.fund-fig strong');
  assert.match(f, /font-size:\s*clamp\(12px,\s*calc\(100cqi \/ \(var\(--fit-len, 1\) \* \.6\)\),\s*19px\)/);
  assert.match(f, /white-space:\s*nowrap/);
  assert.doesNotMatch(f, /ellipsis|overflow:\s*hidden/);
  // AR and BILL keep their own rule: every figure in the row the same size, scaled to the tile
  assert.match(css, /\.ar-kpi \.kpi-tile \.v, \.bill-kpi \.kpi-tile \.v\s*\{[^}]*100cqi - 66px\) \/ 8\.6/);
});
