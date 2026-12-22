// Usage: node scripts/pp-bench.mjs
// Speed check of ppRunEngine_ on one synthetic fiscal year: 30,000 registry services and 60,000 Statement rows
// over 3,000 patients (scripts/pp-bench-data.mjs, fixed seed: HNs start with 99, ID numbers have 9 digits, no names).
// Prints the time of each phase (dedupe, the rest of recomputeAll, buildExceptionItems) and the total.
import { performance } from 'node:perf_hooks';
import { loadGas, plain } from '../tests/helpers/gas.js';
import { ppBenchData } from './pp-bench-data.mjs';

// exceptionDaysOpen reads dates as local midnight; Apps Script runs in the hospital's time zone.
process.env.TZ = 'Asia/Bangkok';

const SIZE = { patients: 3000, services: 30000, statements: 60000, seed: 2569 };
const NOW = Date.parse('2026-12-15T10:00:00+07:00');
const { services, statements } = ppBenchData(SIZE);

// Load the GAS code the way the tests do, and time three engine functions through the X object of the run.
const { ctx, ev } = loadGas();
const times = { dedupe: 0, recomputeAll: 0, buildExceptionItems: 0 };
const timed = (X, name, phase) => {
  const f = X[name];
  X[name] = function () { const t = performance.now(); try { return f.apply(this, arguments); } finally { times[phase] += performance.now() - t; } };
};
const build = ev('ppEngineBuild_');
ctx.ppEngineBuild_ = function (opts) {
  const X = build(opts);
  timed(X, 'applySourceDuplicateGuard', 'dedupe');
  timed(X, 'recomputeAll', 'recomputeAll');
  timed(X, 'buildExceptionItems', 'buildExceptionItems');
  return X;
};

const t0 = performance.now();
const out = ev('ppRunEngine_')({
  fy: 2569, nowMs: NOW, services, statements, prices: plain(ev('PP_PPFS_2569_')), verifications: [], patterns: [],
});
const total = performance.now() - t0;

const s = (ms) => (ms / 1000).toFixed(2) + ' s';
const count = (arr, key) => Object.entries(arr.reduce((m, x) => ((m[key(x)] = (m[key(x)] || 0) + 1), m), {})).sort().map(([k, v]) => `${k} ${v}`).join(', ');
console.log(`rows: ${services.length} services, ${statements.length} Statement rows, ${SIZE.patients} patients (seed ${SIZE.seed})`);
console.log(`after dedupe: ${out.E.state.services.length} services, ${out.statements.length} Statement rows; recon ${out.recon.length}`);
console.log(`status: ${count(out.recon, (r) => r.matchStatus)}`);
console.log(`jobs: ${out.exceptions.length} (${count(out.exceptions, (e) => e.type)})`);
console.log(`dedupe               ${s(times.dedupe)}`);
console.log(`recomputeAll (rest)  ${s(times.recomputeAll - times.dedupe)}`);
console.log(`buildExceptionItems  ${s(times.buildExceptionItems)}`);
console.log(`total ppRunEngine_   ${s(total)}`);
