import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEGACY_RANGES, ALLOWED_LONG_DIGIT_LINES } from '../../scripts/pp-legacy/ranges.mjs';
import { redactLegacy } from '../../scripts/pp-legacy/redact.mjs';
import { diffFunctions } from '../../scripts/pp-legacy/diffpart.mjs';

test('legacy ranges and allowed long-digit lines', () => {
  assert.deepEqual(LEGACY_RANGES, [[2436, 5597], [5793, 6446]]);
  assert.deepEqual(ALLOWED_LONG_DIGIT_LINES, [2452, 2453, 2454, 2455, 2554, 4589, 5044]);
});

test('redactLegacy keeps line count, blanks out-of-range and long-digit lines', () => {
  const src = ['a', '// rep 1234567', 'const H=2246822507;', 'b'].join('\n');
  const { code, redacted } = redactLegacy(src, [[2, 4]], [3]);
  assert.deepEqual(code.split('\n'), ['', '', 'const H=2246822507;', 'b']);
  assert.deepEqual(redacted, [2]);
});

test('redactLegacy keeps CRLF input line-aligned', () => {
  const { code } = redactLegacy('a\r\nb\r\nc', [[2, 3]], []);
  assert.deepEqual(code.split('\n'), ['', 'b', 'c']);
});

test('redactLegacy refuses to blank a comment boundary', () => {
  assert.throws(() => redactLegacy('/* x 1234567', [[1, 1]], []), /comment/);
  assert.throws(() => redactLegacy('x 1234567 */', [[1, 1]], []), /comment/);
});

test('redactLegacy refuses output with a 13-digit run or a Google API key prefix', () => {
  assert.throws(() => redactLegacy('x="' + 'AI' + 'zaXX"', [[1, 1]], [])); // built at runtime so no file holds the prefix
  assert.throws(() => redactLegacy('x=' + '1'.repeat(13), [[1, 1]], [1]));
});

test('diffFunctions: same body after whitespace, comments and X. prefixes', () => {
  const legacy = 'function a(x){ // note\n  return b(x)+1; }\nfunction c(){return 2}\n';
  const port = 'function a(x) {\n  /* moved */ return X.b(x) + 1;\n}\nfunction c(){return 3}\nfunction d(){return 4}\nfunction e(){ if (1) {\n';
  assert.deepEqual(diffFunctions(port, legacy), { differ: ['c'], missing: ['d'], unbalanced: ['e'] });
});

test('diffFunctions: braces and quotes inside strings, regexes and templates are text', () => {
  const legacy = "function f(s,o={}){return s.replace(/[{']/g,'}')+`${s.replace(/'/g,\"{\")}`}\nfunction g(){return 1}";
  const port = "function f(s, o = {}) {\n  return s.replace(/[{']/g, '}') + `${s.replace(/'/g, \"{\")}`;\n}\nfunction g() { return 1 }";
  assert.deepEqual(diffFunctions(port, legacy), { differ: ['f'], missing: [], unbalanced: [] }); // only the added `;`
  assert.deepEqual(diffFunctions(port.replace('`;', '`'), legacy), { differ: [], missing: [], unbalanced: [] });
});
