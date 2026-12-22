// Usage: node scripts/pp-legacy/extract.mjs <path/to/pp-claim-intelligence-main/index.html>
// Writes scripts/vendor/pp-legacy/engine.js (gitignored): the readable ranges only, line numbers kept.
// Prints only the numbers of the lines it blanked, never their text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGACY_RANGES, ALLOWED_LONG_DIGIT_LINES } from './ranges.mjs';
import { redactLegacy } from './redact.mjs';

const src = process.argv[2];
if (!src) {
  console.error('วิธีใช้: node scripts/pp-legacy/extract.mjs <path/to/index.html>');
  process.exit(1);
}
const outFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../vendor/pp-legacy/engine.js');
const { code, redacted } = redactLegacy(fs.readFileSync(src, 'utf8'), LEGACY_RANGES, ALLOWED_LONG_DIGIT_LINES);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, code);
console.log('redacted lines: ' + (redacted.join(', ') || 'none'));
