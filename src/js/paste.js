// Clean text pasted from chats, web pages and PDFs before it reaches the editor.
// Typical damage: a leading space (Python: "unexpected indent"), non-breaking spaces,
// zero-width characters and curly quotes, all invisible but fatal to compilers.
// ZWNJ/ZWJ (U+200C/D) are kept: they belong to emoji sequences and Persian/Arabic words.

const INVISIBLE = /[\u00AD\u200B\u2060\uFEFF]/g;
const NBSP = /[\u00A0\u2007\u202F]/g;

const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;

/** Remove the indentation every non-empty line shares. */
function dedent(text) {
  const lines = text.split('\n');
  let min = Infinity;
  for (const line of lines) if (line.trim()) min = Math.min(min, indentOf(line));
  if (!Number.isFinite(min) || min === 0) return text;
  return lines.map((line) => line.slice(Math.min(min, indentOf(line)))).join('\n');
}

/**
 * @param {string} text clipboard text
 * @param {{atLineStart: boolean, code: boolean}} ctx atLineStart: only whitespace precedes the caret on its line
 */
export function cleanPaste(text, { atLineStart, code }) {
  let out = text.replace(/\r\n?/g, '\n').replace(NBSP, ' ').replace(INVISIBLE, '');
  if (code) out = out.replace(/[\u201C\u201D\u201E]/g, '"').replace(/[\u2018\u2019]/g, "'");
  return atLineStart ? dedent(out) : out;
}
