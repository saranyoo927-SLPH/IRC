// Usage: node scripts/pp-legacy/golden.mjs
// Runs the extracted legacy engine (scripts/vendor/pp-legacy/engine.js, from extract.mjs) on every synthetic scenario
// and writes tests/fixtures/pp/expected/<id>.json plus expected/helpers.json.
// Exits 1 when a scenario misses its declared `expect`: fix the scenario's rows, never its expect.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { PP_SCENARIOS } from '../../tests/fixtures/pp/scenarios.js';
import { PP_HELPER_CASES } from '../../tests/fixtures/pp/helper-cases.js';
import { PP_FIXED_NOW_ISO } from '../../tests/helpers/pp.js';
import { ppSnapshot, ppExpectMisses, pickLegacyFundFields } from '../../tests/helpers/pp-snapshot.js';

// exceptionDaysOpen reads dates as local midnight; Apps Script runs in the hospital's time zone.
process.env.TZ = 'Asia/Bangkok';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENGINE = path.join(ROOT, 'scripts/vendor/pp-legacy/engine.js');
const OUT = path.join(ROOT, 'tests/fixtures/pp/expected');

// Functions the engine calls that only draw the page. Each one becomes a no-op.
const UI_STUBS = [
  'renderAll', // UI: recomputeAll ends by redrawing every page (needs the DOM; reaches the Innovation KPI page outside the ranges)
];

function loadEngine() {
  const ctx = vm.createContext({
    console,
    document: { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    window: {},
    firebaseConfigReady: () => false,
    isPPAdmin: () => true,
    EMBEDDED: {},
  });
  vm.runInContext(`Date.now = () => ${Date.parse(PP_FIXED_NOW_ISO)};`, ctx);
  vm.runInContext(fs.readFileSync(ENGINE, 'utf8'), ctx, { filename: 'engine.js' });
  for (const name of UI_STUBS) vm.runInContext(`${name} = function () {};`, ctx);
  return (expr) => vm.runInContext(expr, ctx);
}

// A fresh engine per scenario, fed the way the legacy sync feeds it: official PPFS69 prices only
// (inferred prices are always empty there), the registry rows, the Statement rows and the human ledger.
function runScenario(sc) {
  const ev = loadEngine();
  ev(`(function (json) {
    const input = JSON.parse(json);
    state.prices = OFFICIAL_PPFS69.map((p) => ({ ...p }));
    state.services = input.services;
    state.stm = input.stm;
    state.humanAllocationLedger = input.ledger;
    state.humanValidatedBaskets = [];
    recomputeAll();
  })`)(JSON.stringify({ services: sc.services, stm: sc.stm, ledger: sc.ledger || {} }));
  const exceptions = ev('buildExceptionItems()');
  const E = {
    state: ev('state'),
    effectiveClaimREP: ev('effectiveClaimREP'),
    effectiveClaimSEQ: ev('effectiveClaimSEQ'),
    exceptionExpectedAmount: ev('exceptionExpectedAmount'),
  };
  // Dashboard numbers: the fund rows of aggregateFundPortfolio() (no month filter) and the executive alert of each.
  const rows = plain(ev('aggregateFundPortfolio().map((o) => ({ ...o, fund: o.key, people: o.peopleCount }))'));
  const alertOf = new Map(plain(ev('executiveAlertData(aggregateFundPortfolio()).alerts')).map((a) => [a.key, { level: a.alertLevel, score: a.alertScore, reasons: a.alertReasons }]));
  const summary = { funds: rows.map(pickLegacyFundFields), alerts: rows.map((o) => alertOf.get(o.key)) };
  return { snap: ppSnapshot(E, exceptions), summary };
}

// One row per line so a diff points at the row that changed.
const lines = (rows) => (rows.length ? '[\n' + rows.map((r) => '    ' + JSON.stringify(r)).join(',\n') + '\n  ]' : '[]');
const nested = (rows) => (rows.length ? '[\n' + rows.map((r) => '      ' + JSON.stringify(r)).join(',\n') + '\n    ]' : '[]');
const formatSnapshot = (s, summary) => `{\n  "summary": {\n    "funds": ${nested(summary.funds)},\n    "alerts": ${nested(summary.alerts)}\n  },\n  "services": ${lines(s.services)},\n  "exceptions": ${lines(s.exceptions)}\n}\n`;
const plain = (x) => (x === undefined ? null : JSON.parse(JSON.stringify(x)));

if (!fs.existsSync(ENGINE)) {
  console.error('ไม่พบ ' + path.relative(ROOT, ENGINE) + ' ให้รัน node scripts/pp-legacy/extract.mjs <path/to/index.html> ก่อน');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
const written = new Set();
const failed = [];
for (const sc of PP_SCENARIOS) {
  const { snap, summary } = runScenario(sc);
  fs.writeFileSync(path.join(OUT, sc.id + '.json'), formatSnapshot(snap, summary));
  written.add(sc.id + '.json');
  const miss = ppExpectMisses(sc, snap);
  console.log((miss.length ? 'MISS ' : 'ok   ') + sc.id + miss.map((m) => '\n       ' + m).join(''));
  if (miss.length) failed.push(sc.id);
}
const ev = loadEngine();
const helpers = PP_HELPER_CASES.map(([fn, args]) => [fn, args, plain(ev(fn)(...args))]);
fs.writeFileSync(path.join(OUT, 'helpers.json'), '[\n' + helpers.map((h) => '  ' + JSON.stringify(h)).join(',\n') + '\n]\n');
written.add('helpers.json');
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.json') && !written.has(f)) fs.unlinkSync(path.join(OUT, f));
console.log(`เขียน ${written.size} ไฟล์ใน ${path.relative(ROOT, OUT)}`);
if (failed.length) {
  console.error('scenario ที่ไม่ได้ผลตาม expect: ' + failed.join(', '));
  process.exit(1);
}
