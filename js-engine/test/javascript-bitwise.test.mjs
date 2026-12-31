import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, tokenize, parseJavaScript } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('bitwise OR/AND/XOR/NOT operate on signed 32-bit values', () => {
  assert.equal(run('5 | 2;'), 7);
  assert.equal(run('5 & 3;'), 1);
  assert.equal(run('5 ^ 3;'), 6);
  assert.equal(run('~0;'), -1);
  assert.equal(run('4294967295 | 0;'), -1);
  assert.equal(run('4294967296 | 0;'), 0);
  assert.equal(run('~NaN;'), -1);
});

test('shifts mask counts and distinguish sign extension from zero fill', () => {
  assert.equal(run('1 << 31;'), -2147483648);
  assert.equal(run('-8 >> 2;'), -2);
  assert.equal(run('-1 >>> 1;'), 2147483647);
  assert.equal(run('1 << 32;'), 1);
  assert.equal(run('1 << -1;'), -2147483648);
  assert.equal(run('16 >>> 2.9;'), 4);
  const r = new JavaScriptRuntime();
  assert.equal(r.toUint32(Infinity), 0);
  assert.equal(r.toUint32(-1.9), 4294967295);
  assert.equal(Object.is(r.toUint32(-0), -0), false);
});

test('operator priority separates equality, bitwise, logical, shifts and arithmetic', () => {
  assert.equal(run('1 | 2 & 4 ^ 8;'), 9);
  assert.equal(run('1 | 2 === 2;'), 1);
  assert.equal(run('8 >> 1 + 1;'), 2);
  assert.equal(run('1 << 2 < 5;'), true);
  assert.equal(run('0 || 1 | 2;'), 3);
  assert.equal(run('~1 + 2;'), 0);
});

test('compound assignments reuse references and preserve right associativity', () => {
  assert.equal(run('var x = 1, y = 7; x |= y &= 3; x * 10 + y;'), 33);
  assert.equal(run('var x = 8; x >>= 1; x <<= 2; x ^= 3; x &= 15; x;'), 3);
  assert.equal(run('var x = -1; x >>>= 1; x;'), 2147483647);
  assert.equal(run('var x = 12; x /= 3; x *= 5; x %= 6; x;'), 2);
  assert.equal(run('var log = ""; var result; var o = {}; Object.defineProperty(o,"flags",{get:function () { log += "G"; return 2; },set:function (v) { log += "S"; result = v; }}); function key() { log += "K"; return "flags"; } function right() { log += "R"; return 4; } o[key()] |= right(); log === "KGRS" && result === 6;'), true);
});

test('bitwise conversion invokes owned hooks from left to right after evaluating both expressions', () => {
  assert.equal(run('var log = ""; function left() { log += "a"; return {valueOf:function () { log += "L"; return "5"; }}; } function right() { log += "b"; return {valueOf:function () { log += "R"; return 2; }}; } var result = left() | right(); log + ":" + result;'), 'abLR:7');
  assert.equal(run('var x = {valueOf:function () { return 2; }}; x <<= 3; x;'), 16);
  assert.equal(run('true | "2";'), 3);
});

test('longest-token matching distinguishes shifts, assignments and regex lexical goals', () => {
  assert.deepEqual(tokenize('a >>>= 1; b >>= 2; c <<= 3;').filter(t => t.kind === 'punctuation').map(t => t.value), ['>>>=',';','>>=',';','<<=',';']);
  assert.equal(tokenize('var x = 1 | /a/;').filter(t => t.kind === 'regexp').length, 1);
  assert.equal(tokenize('var x = 8 / 2 >> 1;').filter(t => t.kind === 'regexp').length, 0);
});

test('new assignments reject invalid targets, respect readonly bindings and report unsupported numeric types', () => {
  for (const source of ['1 |= 2;', '(a + b) >>= 1;', 'a &=;', '~;']) assert.throws(() => parseJavaScript(source), SyntaxError, source);
  assert.throws(() => run('const x = 1; x |= 2;'), /constant/);
  const r = new JavaScriptRuntime({ big: 1n });
  assert.throws(() => r.run('big | 1;'), /Unsupported numeric primitive/);
});
