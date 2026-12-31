import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, tokenize, parseJavaScript } from '../src/javascript.mjs';

test('tokenization handles comments, strings, numbers and longest operators', () => {
  assert.deepEqual(tokenize('/* c */ "a\\n" !== 2.5 // rest').slice(0, -1).map(t => t.value), ['a\n', '!==', 2.5]);
  assert.throws(() => tokenize('/* never closed'), /Unterminated/);
  assert.throws(() => tokenize('"no end'), /Unterminated/);
});

test('precedence, assignment, short circuit, objects and arrays', () => {
  const r = new JavaScriptRuntime();
  assert.equal(r.run('var x = 2 + 3 * 4; x += 1; x;'), 15);
  assert.equal(r.run('false && unknown();'), false);
  assert.equal(r.run('true || unknown();'), true);
  assert.equal(r.run('var o = {a: [3, 5]}; o.a[1] = x; o.a[1];'), 15);
  assert.equal(r.run('typeof absent;'), 'undefined');
  assert.throws(() => r.run('absent;'), /not defined/);
  assert.throws(() => r.run('const k = 1; k = 2;'), /constant/);
});

test('interpreted closures persist mutable state and support recursion and this', () => {
  const r = new JavaScriptRuntime();
  assert.equal(r.run('function counter(start) { return function () { start += 1; return start; }; } var next = counter(3); next(); next();'), 5);
  assert.equal(r.run('function factorial(n) { if (n <= 1) return 1; return n * factorial(n - 1); } factorial(5);'), 120);
  assert.equal(r.run('var o = {x: 9, f: function () { return this.x; }}; o.f();'), 9);
});

test('step budget bounds loops and unsupported syntax fails explicitly', () => {
  const r = new JavaScriptRuntime({}, { maxSteps: 1000 });
  assert.throws(() => r.run('while (true) {}'), /step limit/);
  assert.throws(() => r.run('function f() { return f(); } f();'), /step limit/);
  assert.throws(() => parseJavaScript('var f = () => 1;'), SyntaxError);
  assert.throws(() => parseJavaScript('var x = "unterminated'), SyntaxError);
  assert.equal(r.run('var o = {}; o.constructor === Object;'), true);
  const bridged = new JavaScriptRuntime({ hostString: String });
  assert.throws(() => bridged.run('hostString.constructor;'), /Unsupported property/);
});
