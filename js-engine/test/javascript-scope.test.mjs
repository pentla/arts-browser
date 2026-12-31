import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';

const run = source => new JavaScriptRuntime().run(source);

test('var is hoisted through nested control flow, without resetting existing values', () => {
  assert.equal(run('var result = x; if (false) { var x = 1; } result;'), undefined);
  assert.equal(run('var x = 1; var x; { var x; } x;'), 1);
  assert.equal(run('function f(a) { var a; if (false) { var b = 2; } return a; } f(3);'), 3);
  assert.equal(run('function f() { var f; return f; } f();'), undefined);
  assert.equal(run('var result = f(); function f() { return 7; } result;'), 7);
});

test('let/const isolate block scope and preserve outer bindings and closures', () => {
  assert.equal(run('let x = 1; { let x = 2; x = 3; } x;'), 1);
  assert.equal(run('{ let inner = 2; } typeof inner;'), 'undefined');
  assert.equal(run('var get; { let x = 4; get = function () { x += 1; return x; }; } get(); get();'), 6);
  assert.equal(run('var first; var second; var i = 0; while (i < 2) { let x = i; if (i === 0) first = function () { return x; }; else second = function () { return x; }; i += 1; } first() * 10 + second();'), 1);
  assert.equal(run('let outer = 1; function f() { let outer = 2; return outer; } f() + outer;'), 3);
});

test('TDZ applies to read, write, typeof and shadowed initializers', () => {
  for (const source of ['x; let x = 1;', 'x = 2; let x;', 'typeof x; let x;', 'let x = 1; { let x = x; }', 'function f() { return x; } f(); let x = 1;']) {
    assert.throws(() => run(source), /before initialization/, source);
  }
  assert.equal(run('let x; x;'), undefined);
  assert.equal(run('typeof noSuchBinding;'), 'undefined');
});

test('duplicate lexical declarations and var conflicts are early syntax errors', () => {
  for (const source of ['let x; let x;', 'let x; var x;', 'var x; const x = 1;', '{ let x; if (false) { var x; } }', 'function f(a) { let a; }', 'if (false) { let x; let x; }', 'let f; function f() {}', 'const x;', 'if (true) let x = 1;']) {
    assert.throws(() => parseJavaScript(source), SyntaxError, source);
  }
  const r = new JavaScriptRuntime();
  r.run('var touched = 0;');
  assert.throws(() => r.run('touched = 1; let x; let x;'), SyntaxError);
  assert.equal(r.run('touched;'), 0);
});

test('lexical bindings persist across scripts and reject redeclaration before effects', () => {
  const r = new JavaScriptRuntime();
  r.run('let x = 3; var touched = 0;');
  assert.equal(r.run('x += 1; x;'), 4);
  assert.throws(() => r.run('touched = 1; var x;'), SyntaxError);
  assert.throws(() => r.run('let x = 8;'), SyntaxError);
  assert.equal(r.run('touched;'), 0);
  r.run('var y = 1;'); r.run('var y;');
  assert.equal(r.run('y;'), 1);
  assert.throws(() => r.run('let y = 8;'), SyntaxError);
});

test('const protects the binding while objects remain mutable', () => {
  assert.throws(() => run('const x = 1; x += 1;'), /constant/);
  assert.equal(run('const o = {x: 1}; o.x = 2; o.x;'), 2);
  assert.equal(run('const f = function () { return 9; }; f();'), 9);
});

test('function names and parameters have distinct declaration behavior', () => {
  assert.equal(run('var f = function named(n) { if (n === 0) return 1; return n * named(n - 1); }; f(4);'), 24);
  assert.equal(run('var f = function named() { let named = 7; return named; }; f();'), 7);
  assert.equal(run('var f = function named(named) { return named; }; f(8);'), 8);
  assert.equal(run('function f(a) { function a() { return 5; } return a(); } f(1);'), 5);
  assert.equal(run('var f; { function inner() { return 3; } f = inner; } f();'), 3);
  assert.equal(run('{ function inner() {} } typeof inner;'), 'undefined');
});
