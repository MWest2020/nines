import { describe, expect, it } from 'vitest';
import { expandWord, MAX_LINE, parseFlags, parseLine, type Step, type Word } from '../../src/sim/shell/parse';

const flat = (w: Word, vars: Record<string, string> = {}) => expandWord(w, (n) => (Object.hasOwn(vars, n) ? vars[n]! : '')).map((x) => x.text);
const steps = (line: string): Step[] => {
  const r = parseLine(line);
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.steps;
};
/** Pipelines as words, variables left empty. */
const words = (line: string, vars: Record<string, string> = {}) => steps(line).map((st) => st.pipeline.map((c) => c.words.flatMap((w) => flat(w, vars))));

describe('parseLine', () => {
  it('splits words on spaces and tabs', () => {
    expect(words('ls   -la\t/var')).toEqual([[['ls', '-la', '/var']]]);
  });
  it('handles quotes and escapes', () => {
    expect(words(`git commit -m "fix the \\"pipeline\\""`)).toEqual([[['git', 'commit', '-m', 'fix the "pipeline"']]]);
    expect(words(`grep 'a b' x`)).toEqual([[['grep', 'a b', 'x']]]);
    expect(words('cat my\\ file')).toEqual([[['cat', 'my file']]]);
    expect(words('echo ""')).toEqual([[['echo', '']]]);
  });
  it('splits pipes', () => {
    expect(words('journalctl -u nginx | grep emerg')).toEqual([[['journalctl', '-u', 'nginx'], ['grep', 'emerg']]]);
  });
  it('marks unquoted globs only', () => {
    const r = steps(`rm *.gz '*.log' \\*.x`)[0]!.pipeline[0]!.words.map((w) => expandWord(w, () => '')[0]!.glob);
    expect(r).toEqual([false, true, false, false]);
  });
  it('splits command lists on ; && and ||, with the join of each step', () => {
    const s = steps('a; b && c || d');
    expect(s.map((x) => x.join)).toEqual([null, ';', '&&', '||']);
    expect(words('a;b&&c||d')).toEqual([[['a']], [['b']], [['c']], [['d']]]);
    expect(steps('ls;').length).toBe(1);
  });
  it('reads redirections, also glued to words, and 2>&1', () => {
    const c = steps('echo hi>out.txt 2>>err.log')[0]!.pipeline[0]!;
    expect(c.words.flatMap((w) => flat(w))).toEqual(['echo', 'hi']);
    expect(c.redirects.map((r) => [r.op, r.target ? flat(r.target)[0] : null])).toEqual([['>', 'out.txt'], ['2>>', 'err.log']]);
    expect(steps('cmd > f 2>&1')[0]!.pipeline[0]!.redirects.map((r) => r.op)).toEqual(['>', '2>&1']);
    expect(steps('cmd &> f')[0]!.pipeline[0]!.redirects.map((r) => r.op)).toEqual(['&>']);
    expect(steps('sort < in.txt')[0]!.pipeline[0]!.redirects.map((r) => r.op)).toEqual(['<']);
    // a quoted 2 is a word, not a stream
    expect(steps("echo '2'>f")[0]!.pipeline[0]!.words.flatMap((w) => flat(w))).toEqual(['echo', '2']);
  });
  it('keeps variables for later expansion: unquoted ones split, quoted ones do not', () => {
    expect(words('echo $A "$A" ${A}x $?', { A: 'one two', '?': '0' })).toEqual([[['echo', 'one', 'two', 'one two', 'one', 'twox', '0']]]);
    expect(words("echo '$A' \\$A", { A: 'x' })).toEqual([[['echo', '$A', '$A']]]);
    // an unset unquoted variable is no word at all; a quoted one is an empty word
    expect(words('echo $NOPE "$NOPE"')).toEqual([[['echo', '']]]);
    // a lone $ is just a dollar
    expect(words('echo $ 5$')).toEqual([[['echo', '$', '5$']]]);
  });
  it('ignores comments', () => {
    expect(words('ls # list it')).toEqual([[['ls']]]);
    expect(words('echo a#b')).toEqual([[['echo', 'a#b']]]);
  });
  it('refuses what a real shell would do but this one does not', () => {
    for (const [line, op] of [['echo $(ls)', '$( )'], ['echo `ls`', '`'], ['sleep 5 &', '&'], ['cat <<EOF', '<<'], ['(cd /tmp)', '( )'], ['a |& b', '|&'], ['echo "$(id)"', '$( )']] as const) {
      expect(parseLine(line), line).toEqual({ ok: false, error: 'unsupported', op });
    }
  });
  it('reports syntax errors as bash does', () => {
    expect(parseLine('ls >')).toEqual({ ok: false, error: 'syntax', near: 'newline' });
    expect(parseLine('ls &&')).toEqual({ ok: false, error: 'syntax', near: 'newline' });
    expect(parseLine('&& ls')).toEqual({ ok: false, error: 'syntax', near: '&&' });
    expect(parseLine('; ls')).toEqual({ ok: false, error: 'syntax', near: ';' });
    expect(parseLine('a ;; b')).toEqual({ ok: false, error: 'syntax', near: ';;' });
    expect(parseLine('echo ${A')).toEqual({ ok: false, error: 'syntax', near: '${' });
  });
  it('reports unterminated quotes and empty pipe sides', () => {
    expect(parseLine('cat "x')).toEqual({ ok: false, error: 'unterminated_quote' });
    expect(parseLine('| grep x')).toEqual({ ok: false, error: 'empty_pipe' });
    expect(parseLine('ls |')).toEqual({ ok: false, error: 'empty_pipe' });
  });
  it('returns no steps for a blank line or a comment', () => {
    expect(parseLine('   ')).toEqual({ ok: true, steps: [] });
    expect(parseLine('# nothing')).toEqual({ ok: true, steps: [] });
  });
  it('bounds its input: line length, steps and pipe stages', () => {
    expect(parseLine('x'.repeat(MAX_LINE + 1))).toEqual({ ok: false, error: 'too_long' });
    expect(parseLine(Array(40).fill('true').join(';'))).toEqual({ ok: false, error: 'too_long' });
    expect(parseLine(Array(20).fill('cat').join('|'))).toEqual({ ok: false, error: 'too_long' });
  });
  it('treats names from Object.prototype as plain text', () => {
    expect(words('echo $constructor $__proto__')).toEqual([[['echo']]]);
  });
});

describe('parseFlags', () => {
  const spec = { bool: 'rfh', value: 'n', long: { 'no-pager': 'bool' as const, tail: 'value' as const } };
  it('reads clusters, values and long options', () => {
    expect(parseFlags(['-rf', '-n', '5', 'x', '--no-pager', '--tail=3'], spec)).toEqual({
      ok: true,
      flags: { r: true, f: true, n: '5', 'no-pager': true, tail: '3' },
      rest: ['x'],
    });
    expect(parseFlags(['-n20'], spec)).toEqual({ ok: true, flags: { n: '20' }, rest: [] });
    expect(parseFlags(['-hn', '7'], spec)).toEqual({ ok: true, flags: { h: true, n: '7' }, rest: [] });
  });
  it('stops at -- and keeps - as an operand', () => {
    expect(parseFlags(['--', '-r', '-'], spec)).toEqual({ ok: true, flags: {}, rest: ['-r', '-'] });
    expect(parseFlags(['-'], spec)).toEqual({ ok: true, flags: {}, rest: ['-'] });
  });
  it('names the bad option', () => {
    expect(parseFlags(['-x'], spec)).toEqual({ ok: false, bad: '-x' });
    expect(parseFlags(['--nope'], spec)).toEqual({ ok: false, bad: '--nope' });
    expect(parseFlags(['-n'], spec)).toEqual({ ok: false, bad: '-n' });
  });
});
