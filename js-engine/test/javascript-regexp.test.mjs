import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, parseJavaScript, JavaScriptRuntime } from '../src/javascript.mjs';

const patterns = source => tokenize(source).filter(token => token.kind === 'regexp').map(token => token.value);

test('regexp literals preserve escapes, character classes and flags as syntax data', () => {
  assert.deepEqual(patterns(String.raw`var a = /a\/b/gi; var b = /[/\]x]+/u;`), [
    { pattern: String.raw`a\/b`, flags: 'gi' },
    { pattern: String.raw`[/\]x]+`, flags: 'u' },
  ]);
  assert.deepEqual(patterns('var a = /[/*]/; /* comment */ var b = /[//]/;'), [
    { pattern: '[/*]', flags: '' }, { pattern: '[//]', flags: '' },
  ]);
});

test('division after values stays division, including calls, brackets and function expressions', () => {
  for (const source of [
    'var a = 12 / 3 / 2;', '(12) / 3;', 'f() / 2;', 'a[0] / 2;',
    'a++ / 2;', '--a / 2;', '({x: 1}) / 2;',
    'var f = function () {} / 2;', '(function () {}) / 2;',
    'obj.return / 2;', 'obj.if(x) / 2;', 'obj.while(x) / 2;',
  ]) assert.equal(patterns(source).length, 0, source);
  assert.equal(new JavaScriptRuntime().run('var a = 12 / 3 / 2; a;'), 2);
  const tokens = tokenize('a /= 2;');
  assert.equal(tokens[1].value, '/=');
});

test('expression and statement starts admit regexps after operators and control headers', () => {
  for (const source of [
    '/x/;', 'var r = /x/;', 'function f() { return /x/; }',
    'f(/x/);', '[/x/];', '({x: /x/});', 'true ? /x/ : /y/;',
    'if (ok) /x/.test(s);', 'while ((ok)) /x/.test(s);',
    'for (; ok;) /x/.test(s);', 'if (ok) {} /x/.test(s);',
    'function f() {} /x/.test(s);', 'value / /x/.source.length;',
  ]) assert.ok(patterns(source).length > 0, source);
});

test('keyword-like property names do not change the lexical goal of subsequent calls', () => {
  assert.equal(patterns('var o = {function: 1, return: /a/, if: /b/}; f() / 2;').length, 2);
  assert.equal(patterns('({function: 1}).function / 2;').length, 0);
});

test('regexp AST nodes participate in arrays, calls and member access', () => {
  const ast = parseJavaScript(String.raw`var r = /a\/b/gi; var x = [/c/]; /d/.test('d');`);
  assert.deepEqual(ast.body[0].declarations[0].init, { type: 'regexp', pattern: String.raw`a\/b`, flags: 'gi' });
  assert.equal(ast.body[1].declarations[0].init.items[0].type, 'regexp');
  assert.equal(ast.body[2].value.callee.object.type, 'regexp');
});

test('unterminated literals, line breaks and invalid flags fail with syntax errors', () => {
  for (const source of [
    'var r = /abc', 'var r = /[abc/;', 'var r = /abc\\',
    'var r = /a\nb/;', 'var r = /a\\\nb/;', 'var r = /a\u2028b/;',
    '/a/gg;', '/a/z;', '/a/uv;', '/a/g2;',
  ]) assert.throws(() => tokenize(source), SyntaxError, source);
});

test('evaluation uses owned pattern objects and skipped expressions stay lazy', () => {
  assert.equal(new JavaScriptRuntime().run('/a/.test("a");'), true);
  assert.throws(() => new JavaScriptRuntime().run('/(?=a)/.test("a");'), /Lookarounds/);
  // Scanning/AST support must not accidentally invoke the host RegExp engine.
  assert.equal(new JavaScriptRuntime().run('false ? /a/ : 7;'), 7);
});
