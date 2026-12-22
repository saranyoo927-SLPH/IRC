// Usage: node scripts/pp-legacy/diffpart.mjs <gas/src/PpEngineX.js>
// Compares every `function name(` in a ported file with the function of the same name in
// scripts/vendor/pp-legacy/engine.js (first one), ignoring whitespace and comments and reading `X.name(` as `name(`.
// Prints only function names. Exits 1 when a body differs or its braces do not balance.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WORD = /[A-Za-z0-9_$\u0080-\uffff]/;
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'yield', 'await']);

function skipQuoted(src, i) {
  const q = src[i];
  for (i++; i < src.length && src[i] !== q && src[i] !== '\n'; i += src[i] === '\\' ? 2 : 1);
  return Math.min(i + 1, src.length);
}
// i is just after the opening backtick. Returns [end, text]: literal parts verbatim, ${…} parts normalized.
function readTemplate(src, i) {
  let text = '`';
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { text += src.slice(i, i + 2); i += 2; }
    else if (c === '`') return [i + 1, text + '`'];
    else if (c === '$' && src[i + 1] === '{') {
      const toks = [];
      i = scan(src, i + 2, true, (t) => { if (t.kind !== 'ws' && t.kind !== 'comment') toks.push(t); });
      text += '${' + normalize(toks) + '}';
    } else { text += c; i++; }
  }
  return [i, text];
}
function skipRegex(src, i) { // i is just after the opening slash
  let inClass = false;
  while (i < src.length && src[i] !== '\n') {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      for (i++; i < src.length && /[a-z]/i.test(src[i]); i++);
      return i;
    }
    i++;
  }
  return i;
}
function regexAllowed(prev) {
  if (!prev) return true;
  if (prev.kind === 'word') return REGEX_AFTER_WORD.has(prev.text);
  return prev.kind === 'punct' && !')]}'.includes(prev.text);
}

// Scans code from i and hands each token to emit(kind, text). Kinds: ws, comment, lit (string, template or
// regex literal, kept whole), word, punct (one character). Inside a template's ${…} (inExpr) it stops after the
// closing brace and returns the index past it.
function scan(src, i, inExpr, emit) {
  let prev = null, depth = 0;
  const push = (kind, start, end, text = src.slice(start, end)) => {
    const t = { kind, text };
    emit(t);
    if (kind !== 'ws' && kind !== 'comment') prev = t;
    return end;
  };
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (inExpr && c === '}' && depth === 0) return i + 1;
    if (/\s/.test(c)) { let j = i; while (j < src.length && /\s/.test(src[j])) j++; i = push('ws', i, j); }
    else if (c === '/' && d === '/') { const j = src.indexOf('\n', i); i = push('comment', i, j < 0 ? src.length : j); }
    else if (c === '/' && d === '*') { const j = src.indexOf('*/', i + 2); i = push('comment', i, j < 0 ? src.length : j + 2); }
    else if (c === '"' || c === "'") i = push('lit', i, skipQuoted(src, i));
    else if (c === '`') { const [end, text] = readTemplate(src, i + 1); i = push('lit', i, end, text); }
    else if (c === '/' && regexAllowed(prev)) i = push('lit', i, skipRegex(src, i + 1));
    else if (WORD.test(c)) { let j = i; while (j < src.length && WORD.test(src[j])) j++; i = push('word', i, j); }
    else {
      if (c === '{') depth++;
      else if (c === '}') depth--;
      i = push('punct', i, i + 1);
    }
  }
  return i;
}

export function tokenize(src) {
  const toks = [];
  scan(src, 0, false, (t) => { if (t.kind !== 'ws' && t.kind !== 'comment') toks.push(t); });
  return toks;
}

// Index just past the bracket that closes the one at `open` (tokens are already free of ws/comments), or -1.
function closeOf(toks, open, a, b) {
  let depth = 0;
  for (let k = open; k < toks.length; k++) {
    if (toks[k].kind !== 'punct') continue;
    if (toks[k].text === a) depth++;
    else if (toks[k].text === b && --depth === 0) return k + 1;
  }
  return -1;
}

// name -> normalized body text, or null when its parentheses or braces do not balance. First definition wins.
export function functionBodies(src) {
  const toks = tokenize(src), out = new Map();
  for (let k = 0; k + 2 < toks.length; k++) {
    const name = toks[k + 1];
    if (toks[k].text !== 'function' || name.kind !== 'word' || toks[k + 2].text !== '(' || out.has(name.text)) continue;
    const params = closeOf(toks, k + 2, '(', ')');
    const end = params > 0 && toks[params]?.text === '{' ? closeOf(toks, params, '{', '}') : -1;
    out.set(name.text, end < 0 ? null : normalize(toks.slice(k, end)));
  }
  return out;
}
function normalize(toks) {
  const out = [];
  for (let k = 0; k < toks.length; k++) {
    // X.name( -> name(
    if (toks[k].text === 'X' && toks[k + 1]?.text === '.' && toks[k + 2]?.kind === 'word' && toks[k + 3]?.text === '(') { k++; continue; }
    out.push(toks[k].text);
  }
  return out.join('');
}

export function diffFunctions(portSrc, legacySrc) {
  const port = functionBodies(portSrc), legacy = functionBodies(legacySrc);
  const differ = [], missing = [], unbalanced = [];
  for (const [name, body] of port) {
    if (body === null) unbalanced.push(name);
    else if (!legacy.has(name)) missing.push(name);
    else if (legacy.get(name) === null) unbalanced.push(name);
    else if (legacy.get(name) !== body) differ.push(name);
  }
  return { differ, missing, unbalanced };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const file = process.argv[2];
  const engine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../vendor/pp-legacy/engine.js');
  if (!file) {
    console.error('วิธีใช้: node scripts/pp-legacy/diffpart.mjs <gas/src/PpEngineX.js>');
    process.exit(1);
  }
  if (!fs.existsSync(engine)) {
    console.error('ไม่พบ scripts/vendor/pp-legacy/engine.js ให้รัน node scripts/pp-legacy/extract.mjs <path/to/index.html> ก่อน');
    process.exit(1);
  }
  const portSrc = fs.readFileSync(file, 'utf8');
  const { differ, missing, unbalanced } = diffFunctions(portSrc, fs.readFileSync(engine, 'utf8'));
  const total = functionBodies(portSrc).size;
  console.log('differ: ' + (differ.join(', ') || '-'));
  console.log('missing from legacy: ' + (missing.join(', ') || '-'));
  console.log('unbalanced braces: ' + (unbalanced.join(', ') || '-'));
  console.log(`same: ${total - differ.length - missing.length - unbalanced.length} of ${total}`);
  if (differ.length || unbalanced.length) process.exit(1);
}
