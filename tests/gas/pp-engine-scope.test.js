import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tokenize } from '../../scripts/pp-legacy/diffpart.mjs';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../gas/src');
// Every engine file that exists when the test runs; later tasks add more.
const files = () => fs.readdirSync(SRC).filter((f) => /^PpEngine.*\.js$/.test(f)).sort();
const toks = (f) => tokenize(fs.readFileSync(path.join(SRC, f), 'utf8'));

const BUILTINS = new Set(['Math', 'Number', 'String', 'Object', 'Array', 'Set', 'Map', 'WeakMap', 'JSON', 'Date', 'RegExp', 'Boolean', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Symbol', 'Error',
  'if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'function', 'new', 'else', 'do', 'void', 'delete', 'in', 'of', 'throw', 'case', 'await', 'yield']);
const FORBIDDEN = ['document', 'window', 'localStorage', 'structuredClone', 'setTimeout'];

test('pp engine files exist', () => {
  assert.ok(files().includes('PpEngine.js'));
  assert.ok(files().includes('PpEngineUtil.js'));
});

test('pp engine files use no browser APIs, Date.now or Math.random', () => {
  files().forEach((f) => {
    const t = toks(f);
    t.forEach((x, i) => {
      if (x.kind !== 'word') return;
      assert.ok(!FORBIDDEN.includes(x.text), `${f}: ${x.text}`);
      const dot = t[i + 1]?.text === '.' && t[i + 2]?.kind === 'word' ? t[i + 2].text : '';
      assert.ok(!(x.text === 'Date' && dot === 'now'), `${f}: Date.now`);
      assert.ok(!(x.text === 'Math' && dot === 'random'), `${f}: Math.random`);
    });
  });
});

// Names a file declares: functions, const/let/var (also destructuring), and parameters of functions and arrows.
function declared(t) {
  const names = new Set();
  const closeIdx = (open, a, b) => { let d = 0; for (let k = open; k < t.length; k++) { if (t[k].text === a) d++; else if (t[k].text === b && --d === 0) return k; } return -1; };
  const params = (open) => {
    const end = closeIdx(open, '(', ')');
    let depth = 0;
    for (let k = open; k < end; k++) {
      if (['(', '[', '{'].includes(t[k].text)) depth++;
      else if ([')', ']', '}'].includes(t[k].text)) depth--;
      else if (depth === 1 && t[k].kind === 'word' && ['(', ','].includes(t[k - 1].text)) names.add(t[k].text);
    }
  };
  t.forEach((x, i) => {
    if (x.text === 'function') {
      if (t[i + 1].kind === 'word') { names.add(t[i + 1].text); params(i + 2); } else if (t[i + 1].text === '(') params(i + 1);
    } else if (['const', 'let', 'var'].includes(x.text)) {
      if (t[i + 1].text === '{' || t[i + 1].text === '[') {
        const end = closeIdx(i + 1, t[i + 1].text, t[i + 1].text === '{' ? '}' : ']');
        for (let k = i + 2; k < end; k++) if (t[k].kind === 'word') names.add(t[k].text);
      } else if (t[i + 1].kind === 'word') names.add(t[i + 1].text);
    } else if (x.text === '=' && t[i + 1]?.text === '>') {
      if (t[i - 1].text === ')') { let d = 0, k = i - 1; for (; k >= 0; k--) { if (t[k].text === ')') d++; else if (t[k].text === '(' && --d === 0) break; } params(k); } else if (t[i - 1].kind === 'word') names.add(t[i - 1].text);
    }
  });
  return names;
}

test('pp engine files call only names they declare, import from X, take as params, or JS built-ins', () => {
  files().forEach((f) => {
    const t = toks(f), ok = declared(t), bad = new Set();
    t.forEach((x, i) => {
      if (x.kind !== 'word' || t[i + 1]?.text !== '(') return;
      if (t[i - 1]?.text === '.' || t[i - 1]?.text === 'function') return;
      if (/^\d/.test(x.text) || BUILTINS.has(x.text) || ok.has(x.text)) return;
      bad.add(x.text);
    });
    assert.deepEqual([...bad], [], f + ' calls undeclared names');
  });
});

// Inner functions of one factory are not visible in another: they must be reached as X.name, or through a const alias.
test('pp engine files never reference by bare name a function that another factory declares', () => {
  const inner = new Map();
  files().forEach((f) => {
    const t = toks(f);
    t.forEach((x, i) => {
      if (x.text === 'function' && t[i + 1]?.kind === 'word' && !/^pp\w*_$/.test(t[i + 1].text)) inner.set(t[i + 1].text, new Set([...(inner.get(t[i + 1].text) || []), f]));
    });
  });
  assert.ok(inner.size > 100);
  files().forEach((f) => {
    const t = toks(f), ok = declared(t), bad = new Set();
    t.forEach((x, i) => {
      if (x.kind !== 'word' || !inner.has(x.text) || ok.has(x.text)) return;
      if (t[i - 1]?.text === '.' || t[i - 1]?.text === 'function') return;
      if (t[i + 1]?.text === ':' && ['{', ','].includes(t[i - 1]?.text)) return;
      bad.add(x.text);
    });
    assert.deepEqual([...bad], [], f + ' references names declared in another factory');
  });
});
