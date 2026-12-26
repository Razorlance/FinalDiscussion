type MathPart = { text: string; display?: boolean };

export function splitMath(value: string, preserveInlineDollars = false): MathPart[] {
  const parts: MathPart[] = [];
  // Skip escaped characters and backtick spans before looking for math delimiters.
  const tokens = /```[\s\S]*?(?:```|$)|`[^`\n]*`|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([^\n]+?)\\\)|\\[^\n]|(?<!\$)\$(?![\s$])((?:\\[^\n]|[^\\$\n])+?)(?<!\s)\$(?![$\d])/g;
  let start = 0;
  for (const match of value.matchAll(tokens)) {
    const [, block, bracket, paren, inline] = match;
    const math = block ?? bracket ?? paren ?? inline;
    if (!math?.trim() || math.length > 4000 || (preserveInlineDollars && inline !== undefined)) continue;
    const index = match.index;
    if (index > start) parts.push({ text: value.slice(start, index) });
    parts.push({ text: math, display: block !== undefined || bracket !== undefined });
    start = index + match[0].length;
  }
  if (start < value.length) parts.push({ text: value.slice(start) });
  return parts;
}
