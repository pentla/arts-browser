import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';
import { Browser } from '../src/browser.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('delete removes only own configurable properties and reveals inherited values', () => {
  assert.equal(run('var p = {x:1}; var o = Object.create(p); o.x = 2; var success = delete o.x; success && o.x === 1 && !o.hasOwnProperty("x");'), true);
  assert.equal(run('var o = Object.create({x:1}); delete o.x; o.x;'), 1);
  assert.equal(run('delete {}.missing;'), true);
  assert.equal(run('var a = [1,2,3]; delete a[1]; a.length === 3 && !(1 in a);'), true);
});

test('delete does not call property getters/setters and evaluates base/key exactly once', () => {
  assert.equal(run('var log = ""; var o = {get x() { log += "G"; return 1; }, set x(v) { log += "S"; }}; function base() { log += "B"; return o; } var key = {toString:function () { log += "K"; return "x"; }}; var result = delete base()[key]; result && log === "BK" && !Object.hasOwn(o,"x");'), true);
  assert.equal(run('var n = 0; function effect() { n++; return {}; } var result = delete effect(); result && n === 1;'), true);
});

test('non-configurable and string index deletion fail with strict-style errors', () => {
  assert.throws(() => run('var o = {}; Object.defineProperty(o,"x",{value:1}); delete o.x;'), /non-configurable/);
  assert.throws(() => run('delete [1].length;'), /non-configurable/);
  assert.throws(() => run('delete "abc"[0];'), /non-configurable/);
  assert.equal(run('delete (3).missing;'), true);
  assert.throws(() => run('delete null.x;'), TypeError);
});

test('void evaluates side effects and exceptions without coercing or returning the value', () => {
  assert.equal(run('var n = 0; var o = {valueOf:function () { n += 10; return 1; }}; var result = void (n++,o); result === undefined && n === 1;'), true);
  assert.equal(run('void 0;'), undefined);
  assert.equal(run('void 0, 7;'), 7);
  assert.throws(() => run('void missing;'), ReferenceError);
  assert.equal(run('try { void (function () { throw 9; })(); } catch (e) { e; }'), 9);
});

test('delete rejects unqualified bindings early but permits non-reference expressions', () => {
  for (const source of ['delete x;', 'var x = 1; delete (x);', 'delete;', 'void;']) assert.throws(() => parseJavaScript(source), SyntaxError, source);
  assert.equal(run('delete this;'), true);
  assert.equal(run('delete (1 + 2);'), true);
  const runtime = new JavaScriptRuntime(); runtime.run('var n = 0;');
  assert.throws(() => runtime.run('n++; delete n;'), SyntaxError);
  assert.equal(runtime.run('n;'), 0);
});

test('DOM bridge deletes script expandos while preserving class backing properties', () => {
  const b = new Browser().loadHTML('<html><body><button id="b">x</button></body></html>');
  assert.equal(b.evaluate('var button = document.getElementById("b"); button.tracked = {n:1}; var result = delete button.tracked; result && button.tracked === undefined && button instanceof Element;'), true);
  assert.equal(b.evaluate('delete button.nodeType; button.nodeType === 1 && button.textContent === "x";'), true);
  assert.equal(b.evaluate('delete button.constructor; button.constructor === Element;'), true);
  const r = new JavaScriptRuntime({native:{x:1}});
  assert.throws(() => r.run('delete native.x;'), /explicit bridge/);
});

test('computed delete keys and void callbacks obey the runtime budget', () => {
  for (const source of ['var o = {}; var key = {toString:function () { while (true) {} }}; delete o[key];', 'void (function () { while (true) {} })();']) {
    assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run(source), /step limit/);
  }
});
