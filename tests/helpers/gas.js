import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../gas/src');

// Runs every gas/src/*.js (sorted by name) in one shared vm context, like Apps Script.
export function loadGas(globals = {}) {
  const ctx = vm.createContext({ console, ...globals });
  const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.js')).sort();
  for (const f of files) {
    vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f });
  }
  return { ctx, ev: (expr) => vm.runInContext(expr, ctx) };
}

// JSON round-trip: strips vm cross-realm prototypes so assert/strict deepEqual works.
export function plain(x) { return JSON.parse(JSON.stringify(x)); }
