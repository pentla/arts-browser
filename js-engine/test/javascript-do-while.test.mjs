import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('do-while runs once before testing and reevaluates the condition after every iteration', () => {
  assert.equal(run('var n = 0; do { n++; } while (false); n;'), 1);
  assert.equal(run('var log = ""; var n = 0; do { log += "B"; n++; } while ((log += "T", n < 3)); log;'), 'BTBTBT');
  assert.equal(run('var n = 0; do n++; while (n < 2); n;'), 2);
  assert.equal(run('var n = 0; do { n++; } while (false) n;'), 1);
});

test('continue reaches the trailing condition and break bypasses it', () => {
  assert.equal(run('var n = 0, tests = 0; do { n++; if (n < 3) continue; } while ((tests++,n < 3)); tests;'), 3);
  assert.equal(run('var tests = 0; do { break; } while ((tests++,true)); tests;'), 0);
  assert.equal(run('var n = 0; do { switch (n) { case 0: n++; continue; default: n++; } } while (n < 2); n;'), 2);
});

test('nested control, return, throw and finally preserve the enclosing completion', () => {
  assert.equal(run('var n = 0, count = 0; do { n++; do { count++; break; } while (true); } while (n < 3); count;'), 3);
  assert.equal(run('var n = 0; do { try { break; } finally { n++; } } while (true); n;'), 1);
  assert.equal(run('function f() { do { return 7; } while (true); } f();'), 7);
  assert.equal(run('try { do { throw 8; } while (true); } catch (e) { e; }'), 8);
});

test('body var is hoisted and block lexical bindings remain per iteration', () => {
  assert.equal(run('var before = value; do { var value = 4; } while (false); before === undefined && value === 4;'), true);
  assert.equal(run('var n = 0, callbacks = []; do { let value = n; callbacks.push(function () { return value; }); n++; } while (n < 2); callbacks[0]() * 10 + callbacks[1]();'), 1);
  assert.equal(run('do { let hidden = 1; } while (false); typeof hidden;'), 'undefined');
  assert.throws(() => parseJavaScript('let x; do { var x; } while (false);'), SyntaxError);
});

test('invalid syntax and function-boundary control transfer fail early', () => {
  for (const source of ['do {}', 'do {} while ();', 'do {} if (true);', 'do { function f() { break; } } while (false);', 'do let x = 1; while (false);']) assert.throws(() => parseJavaScript(source), SyntaxError, source);
});

test('do-while execution and endless continue obey the runtime budget', () => {
  for (const source of ['do {} while (true);', 'do { continue; } while (true);']) {
    assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run(source), /step limit/);
  }
});
