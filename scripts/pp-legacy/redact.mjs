// Turns the legacy app's source into a line-aligned copy that holds only the readable ranges.
// Line N of the result is line N of the source, or '' when it is out of range or was redacted.
const LONG_DIGITS = /[0-9]{7,}/;
const THIRTEEN_DIGITS = /[0-9]{13}/;
const KEY_PREFIX = 'AI' + 'za'; // Google API key prefix, built at runtime so no file holds it

export function redactLegacy(text, ranges, allowed) {
  const lines = String(text).split(/\r?\n/);
  const inRange = (n) => ranges.some(([a, b]) => n >= a && n <= b);
  const keep = new Set(allowed);
  const redacted = [];
  const out = lines.map((line, i) => {
    const n = i + 1;
    if (!inRange(n)) return '';
    if (LONG_DIGITS.test(line) && !keep.has(n)) {
      // Blanking half of a block comment would turn the rest of the file into code or comment.
      if (line.includes('/*') || line.includes('*/')) throw new Error(`line ${n}: cannot blank a comment boundary`);
      redacted.push(n);
      return '';
    }
    return line;
  });
  out.forEach((line, i) => {
    if (THIRTEEN_DIGITS.test(line)) throw new Error(`line ${i + 1}: 13-digit run left in output`);
    if (line.includes(KEY_PREFIX)) throw new Error(`line ${i + 1}: API key prefix left in output`);
  });
  return { code: out.join('\n'), redacted };
}
