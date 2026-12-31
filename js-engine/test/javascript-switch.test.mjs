import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('switch uses strict equality and evaluates discriminant and case tests only as needed', () => {
  assert.equal(run('var log = ""; function test(v) { log += v; return v; } var out; switch (test(2)) { case test(1): out = "bad"; break; case test(2): out = "ok"; break; case test(3): out = "bad"; } log + ":" + out;'), '212:ok');
  assert.equal(run('var out; switch (1) { case "1": out = "bad"; break; default: out = "ok"; } out;'), 'ok');
  assert.equal(run('var n = 0; var o = {valueOf:function () { n++; return 1; }}; switch (o) { case 1: n += 10; break; case o: n += 2; } n;'), 2);
  assert.equal(run('var out; switch (NaN) { case NaN: out = "bad"; break; default: out = "ok"; } out;'), 'ok');
});

test('fallthrough and default position follow source order after selection', () => {
  assert.equal(run('var log = ""; switch (2) { case 1: log += "a"; case 2: log += "b"; default: log += "d"; case 3: log += "c"; } log;'), 'bdc');
  assert.equal(run('var log = ""; switch (9) { case 1: log += "a"; default: log += "d"; case 2: log += "b"; } log;'), 'db');
  assert.equal(run('var log = ""; switch (2) { case 1: log += "a"; default: log += "d"; case 2: log += "b"; } log;'), 'b');
  assert.equal(run('var n = 0; switch (n++) {} n;'), 1);
});

test('switch break is local and continue reaches the enclosing iteration', () => {
  assert.equal(run('var n = 0; for (var i = 0; i < 3; i++) { switch (i) { case 1: continue; default: n += i; break; } n += 10; } n;'), 22);
  assert.equal(run('var log = ""; switch (1) { case 1: switch (2) { case 2: log += "i"; break; } log += "o"; break; default: log += "bad"; } log;'), 'io');
  assert.equal(run('var n = 0; switch (1) { case 1: while (true) { n++; break; } n++; break; } n;'), 2);
});

test('return/throw/finally propagate through switch without consuming other completions', () => {
  assert.equal(run('function f() { switch (1) { case 1: return 8; } return 9; } f();'), 8);
  assert.equal(run('var log = ""; switch (1) { case 1: try { break; } finally { log += "f"; } default: log += "bad"; } log;'), 'f');
  assert.equal(run('try { switch (1) { case 1: throw 7; } } catch (e) { e; }'), 7);
});

test('all cases share lexical scope while discriminant runs in the outer scope', () => {
  assert.equal(run('let x = 2; var out; switch (x) { case 2: let x = 8; out = x; } out + x;'), 10);
  assert.throws(() => run('switch (1) { case 0: let x = 3; break; case 1: x; }'), /before initialization/);
  assert.throws(() => run('switch (1) { case x: break; default: let x = 1; }'), /before initialization/);
  assert.equal(run('switch (0) { case f(): break; default: function f() { return 0; } } typeof f;'), 'undefined');
  assert.equal(run('switch (1) { case 0: var x = 2; } x;'), undefined);
  assert.equal(run('var log = ""; switch (1) { case 1: { let x = 1; log += x; } case 2: { let x = 2; log += x; } } log;'), '12');
});

test('invalid switch syntax and lexical collisions fail before evaluation', () => {
  for (const source of [
    'switch (1) { default: break; default: break; }', 'switch (1) { 3; }',
    'switch (1) { case 1 break; }', 'switch (1) { case 1:',
    'switch (1) { case 1: let x; case 2: let x; }',
    'switch (1) { case 1: let x; case 2: var x; }',
    'switch (1) { case 1: continue; }',
    'switch (1) { case 1: function f() { break; } }',
  ]) assert.throws(() => parseJavaScript(source), SyntaxError, source);
  const r = new JavaScriptRuntime(); r.run('var n = 0;');
  assert.throws(() => r.run('n++; switch (1) { default: default: }'), SyntaxError);
  assert.equal(r.run('n;'), 0);
});

test('switch search and executed case bodies are bounded by the runtime budget', () => {
  const source = 'switch (-1) {' + Array.from({length:500}, (_, i) => `case ${i}: break;`).join('') + '}';
  assert.throws(() => new JavaScriptRuntime({}, {maxSteps:100}).run(source), /step limit/);
  assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run('switch (1) { case 1: while (true) {} }'), /step limit/);
});
