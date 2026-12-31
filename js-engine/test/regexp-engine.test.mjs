import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compilePattern, matchPattern } from '../src/regexp-engine.mjs';
import { ExecutionLimitError } from '../src/errors.mjs';
const match = (source, input, flags = '', options) => matchPattern(compilePattern(source, flags), input, options);

// Host RegExp is an independent test oracle only. The implementation does not
// import/use this oracle and the page interpreter still has no regexp intrinsic.
const oracle = (source, input, flags = '') => {
  const found = new RegExp(source, flags).exec(input);
  return found ? { index: found.index, end: found.index + found[0].length, values: Array.from(found) } : null;
};

test('own pattern VM finds leftmost matches, source-order alternatives and captures', () => {
  assert.deepEqual(match('a(b|bc)c', 'zabcc'), {index:1, end:4, values:['abc', 'b']});
  assert.deepEqual(match('(ab)|(c)', 'zc'), {index:1, end:2, values:['c', undefined, 'c']});
  assert.deepEqual(match('(?:a|b)(c)', 'bc'), {index:0, end:2, values:['bc', 'c']});
  assert.deepEqual(match('', 'abc'), {index:0, end:0, values:['']});
  assert.deepEqual(match('a|', 'z'), {index:0, end:0, values:['']});
  assert.equal(match('z', 'abc'), null);
});

test('character classes, negation, shorthand sets and explicit escapes use UTF-16 units', () => {
  for (const [source, input] of [
    ['[a-cx-z]+', 'wbcxyz'], ['[^a-c]+', 'abXYZc'], ['[]', 'abc'], ['[^]', '\n'],
    ['[-a]+', '-aa'], ['[a-]+', 'a--'], ['[\\dA]+', 'aA12'], ['[^\\W]+', '!a_2'],
    ['\\d+\\s\\w+', 'x12\u00a0abc_'], ['\\D+\\S\\W', 'ab!~'],
    ['\\x41\\u0042\\cC\\0', 'AB\x03\0'], ['[\\b]', '\b'], ['\\/\\+\\.', '/+.'],
    ['..', '😀'], ['[\\s]+', '\ufeff\u2003\u2028'], ['\\S+', '\u0085\u180e'],
  ]) assert.deepEqual(match(source, input), oracle(source, input), source);
});

test('greedy/lazy and bounded quantifiers backtrack through following expressions', () => {
  for (const [source, input] of [
    ['a*ab', 'aaaab'], ['a+?', 'aaa'], ['a??a', 'aaa'], ['a{2,4}a', 'aaaaa'],
    ['a{2,4}?a', 'aaaaa'], ['a{2,}b', 'aaaab'], ['a{0}b', 'ab'],
    ['(ab|a)+b', 'aaab'], ['(a+)(a*)', 'aaa'], ['(a+?)(a*)', 'aaa'],
    ['(a(b)?)+', 'aba'], ['((a)|(b))*', 'ab'], ['(?:ab|a)*b', 'aaaab'],
    ['(a|(b))*c', 'abc'], ['(a?)*', ''], ['(a?)+', ''], ['(a?){2}', ''],
    ['(?:)*', 'x'], ['((?:)*)*', 'x'], ['(a*)*b', 'aaab'], ['(a?){2,4}', 'a'],
  ]) assert.deepEqual(match(source, input), oracle(source, input), source);
});

test('anchors, word boundaries, multiline and dotAll have explicit line terminator rules', () => {
  for (const [source, input, flags = ''] of [
    ['^a$', 'a'], ['^a$', 'a\n'], ['^a$', 'x\na\ny', 'm'], ['^a$', 'x\ra\r\ny', 'm'],
    ['a.b', 'a\nb'], ['a.b', 'a\nb', 's'], ['a.b', 'a\u2028b'], ['a.b', 'a\u2028b', 's'],
    ['\\bcat\\b', 'scatter cat!'], ['\\Bcat', 'scatter'], ['\\b', ''], ['\\B', ''],
    ['^$', '\n', 'm'], ['$', 'a\n'], ['^b', 'a\u2029b', 'm'],
  ]) assert.deepEqual(match(source, input, flags), oracle(source, input, flags), `${source}/${flags}`);
});

test('legacy ignoreCase canonicalizes literals and class ranges without Unicode-mode folding', () => {
  for (const [source, input] of [
    ['abc', 'AbC'], ['[a-z]+', 'ABC'], ['[E-f]+', '^_`aZ'], ['[^a-z]+', 'Aa!'],
    ['[\\w]+', 'AZ_'], ['[\\W]+', '!'], ['é', 'É'], ['σ', 'ς'], ['k', 'K'],
    ['s', 'ſ'], ['ß', 'SS'], ['[à-ö]+', 'ÉÖ'], ['[^A-Z]+', 'xyz!'],
  ]) assert.deepEqual(match(source, input, 'i'), oracle(source, input, 'i'), source);
});

test('stateless search start and sticky matching leave lastIndex policy to the future intrinsic', () => {
  const compiled = compilePattern('(a+)', 'gy');
  assert.deepEqual(matchPattern(compiled, 'baa', {start:1}), {index:1, end:3, values:['aa', 'aa']});
  assert.equal(matchPattern(compiled, 'baa'), null);
  assert.deepEqual(match('a', 'bba', '', {start:1}), {index:2, end:3, values:['a']});
  assert.deepEqual(match('', 'abc', '', {start:3}), {index:3, end:3, values:['']});
  assert.equal(match('', 'abc', '', {start:4}), null);
  assert.deepEqual(matchPattern(compiled, 'aa'), matchPattern(compiled, 'aa'));
});

test('unsupported syntax/flags and malformed patterns fail explicitly rather than changing meaning', () => {
  for (const source of ['(', ')', '[abc', '[z-a]', '[a-\\d]', '*a', 'a++', 'a{3,2}', 'a{', 'a{9007199254740992}', '\\', '\\xG0', '\\u00x0', '\\c1', '(?=a)', '(?!a)', '(?<=a)', '(?<name>a)', '(a)\\1', '\\k<name>', '\\01', '^*']) {
    assert.throws(() => compilePattern(source), SyntaxError, source);
  }
  for (const flags of ['ii', 'z', 'u', 'v', 'd']) assert.throws(() => compilePattern('a', flags), SyntaxError, flags);
  assert.throws(() => compilePattern('('.repeat(130) + ')'.repeat(130)), /nesting limit/);
  assert.throws(() => match('a', 'a', '', {start:-1}), TypeError);
});

test('iterative matching handles long repetition without host recursion and bounds exponential backtracking', () => {
  const long = 'a'.repeat(8000) + 'b';
  assert.equal(match('^a+b$', long).end, long.length);
  assert.throws(() => match('(a+)+b', 'a'.repeat(30)), ExecutionLimitError);
  let steps = 50;
  assert.throws(() => compilePattern('a'.repeat(100), '', {tick:() => { if (--steps < 0) throw new ExecutionLimitError(); }}), ExecutionLimitError);
  steps = 100;
  assert.throws(() => matchPattern(compilePattern('[' + 'a'.repeat(1000) + ']'), 'z', {tick:() => { if (--steps < 0) throw new ExecutionLimitError(); }}), ExecutionLimitError);
  steps = 100;
  assert.throws(() => matchPattern(compilePattern('a{1000000000}'), 'a'.repeat(1000), {tick:() => { if (--steps < 0) throw new ExecutionLimitError(); }}), ExecutionLimitError);
});

test('small independent differential corpus covers branch ordering and capture restoration', () => {
  const patterns = ['a?', 'a*', 'a+', '(a|b)', '(a|(b))', '(?:a|)', '(a?)(b?)', '[ab]', '[^a]', '.'];
  const inputs = ['', 'a', 'b', 'aa', 'ab', 'ba', 'bb', 'aba', 'aab', 'bab', 'bbaa', 'a\nb'];
  for (const source of ['((ab)?|a)*b', '((a|b){1,2})+?a', '((a?){1,3})*b', '(a|(ab)?)+b', '((a*)*)*']) {
    for (const input of inputs) assert.deepEqual(match(source, input), oracle(source, input), `${source} on ${JSON.stringify(input)}`);
  }
  for (const first of patterns) for (const second of ['a', 'b?', '$', '|ab']) {
    const source = first + second;
    for (const input of inputs) assert.deepEqual(match(source, input), oracle(source, input), `${source} on ${JSON.stringify(input)}`);
  }
});
