// `tofu fmt`: the canonical layout OpenTofu writes (hclwrite's format), for the parts Nines'
// configurations use: two spaces per nesting level, one space around an argument's `=`, the `=`
// of consecutive single-line arguments aligned (an argument whose value spans lines is not), no trailing spaces, one newline at the end.

/** Brackets opened minus closed on a line, outside strings and comments; and whether it starts by closing. */
function scan(line: string): { delta: number; closesFirst: number } {
  let delta = 0;
  let closesFirst = 0;
  let seenOther = false;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') {
      quoted = true;
      seenOther = true;
      continue;
    }
    if (c === '#' || (c === '/' && line[i + 1] === '/')) break;
    if (c === '{' || c === '[' || c === '(') {
      delta++;
      seenOther = true;
    } else if (c === '}' || c === ']' || c === ')') {
      delta--;
      if (!seenOther) closesFirst++;
    } else if (c !== ' ' && c !== '\t') seenOther = true;
  }
  return { delta, closesFirst };
}

const ATTR = /^("[^"]*"|[A-Za-z_][A-Za-z0-9_-]*)\s*=(?!=)\s*(.*)$/;

export function formatHcl(src: string): string {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === '') lines.pop();
  const out: { text: string; depth: number; key?: string; value?: string; single?: boolean }[] = [];
  let depth = 0;
  let inComment = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (inComment) {
      out.push({ text: raw.replace(/\s+$/, ''), depth });
      if (line.includes('*/')) inComment = false;
      continue;
    }
    if (line.startsWith('/*') && !line.includes('*/')) inComment = true;
    const { delta, closesFirst } = scan(line);
    const d = Math.max(0, depth - closesFirst);
    const m = ATTR.exec(line);
    if (m && !line.startsWith('#') && !line.startsWith('//')) out.push({ text: line, depth: d, key: m[1]!, value: m[2]!, single: delta === 0 });
    else out.push({ text: line, depth: d });
    depth = Math.max(0, depth + delta);
  }
  // align runs of consecutive single-line arguments at the same depth
  const res: string[] = [];
  for (let i = 0; i < out.length; ) {
    const l = out[i]!;
    if (l.key === undefined) {
      res.push(l.text === '' ? '' : '  '.repeat(l.depth) + l.text);
      i++;
      continue;
    }
    // an argument whose value spans lines stands alone (`tags = {` is not aligned); the others in a
    // row line up their `=`
    let j = i + 1;
    if (l.single) while (j < out.length && out[j]!.key !== undefined && out[j]!.single && out[j]!.depth === l.depth) j++;
    const width = Math.max(...out.slice(i, j).map((x) => x.key!.length));
    for (const x of out.slice(i, j)) res.push(`${'  '.repeat(x.depth)}${x.key!.padEnd(width)} = ${x.value}`.replace(/\s+$/, ''));
    i = j;
  }
  return `${res.join('\n')}\n`;
}
