import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('for initialization, condition, update and continue/break order', () => {
  assert.equal(run('var sum = 0; var i; for (i = 0; i < 8; i++) { if (i === 2) continue; if (i === 5) break; sum += i; } sum * 10 + i;'), 85);
  assert.equal(run('var i = 0; for (;;) { i++; if (i === 3) break; } i;'), 3);
  assert.equal(run('var a = 0, b = 0; for (a = 0, b = 1; a < 3; a++, b += 2) {} b;'), 7);
  assert.equal(run('var i = 0; for (; i < 2;) i++; i;'), 2);
});

test('nested loop controls target only the nearest loop and return crosses loops', () => {
  assert.equal(run('var n = 0; for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { if (j === 1) break; n++; } } n;'), 3);
  assert.equal(run('var n = 0; var i = 0; while (i < 4) { i++; if (i === 2) continue; if (i === 4) break; n += i; } n;'), 4);
  assert.equal(run('function f() { for (;;) { while (true) { return 9; } } } f();'), 9);
});

test('for lexical bindings are scoped, enforce TDZ and retain each iteration closure', () => {
  assert.equal(run('var callbacks = []; for (let i = 0; i < 3; i++) { callbacks[i] = function () { return i; }; } callbacks[0]() * 100 + callbacks[1]() * 10 + callbacks[2]();'), 12);
  assert.equal(run('var init; for (let i = 0, capture = function () { return i; }; i < 2; i++) { init = capture; } init();'), 0);
  assert.equal(run('for (let i = 0; i < 1; i++) {} typeof i;'), 'undefined');
  assert.equal(run('if (false) for (var i = 0; i < 1; i++) {} i;'), undefined);
  assert.throws(() => run('let i = 7; for (let i = i; false;) {}'), /before initialization/);
  assert.throws(() => run('for (const i = 0; i < 1; i++) {}'), /constant/);
});

test('prefix/postfix convert values and evaluate member references once', () => {
  assert.equal(run('var x = "2"; var a = x++; var b = ++x; a * 100 + b * 10 + x;'), 244);
  assert.equal(run('var x = 3; var a = x--; var b = --x; a * 100 + b * 10 + x;'), 311);
  assert.equal(run('var a = [5, 9]; var i = 0; var old = a[i++]++; old * 100 + a[0] * 10 + i;'), 561);
  assert.throws(() => run('const x = 1; ++x;'), /constant/);
  assert.throws(() => run('x++; let x;'), /before initialization/);
});

test('conditional expressions are lazy, right associative and lower than logical operators', () => {
  assert.equal(run('true ? 3 : unknown();'), 3);
  assert.equal(run('false ? unknown() : true ? 4 : 5;'), 4);
  assert.equal(run('false || true ? 7 : 9;'), 7);
  assert.equal(run('var x = 0; var y = false ? x = 1 : x = 2; x * 10 + y;'), 22);
  assert.equal(run('var x = 0; true ? x = 2 : x = 3; x;'), 2);
});

test('comma sequence preserves left-to-right effects and argument/declaration separators', () => {
  assert.equal(run('var x = 0; (x = 1, x += 2, x * 3);'), 9);
  assert.equal(run('function f(a, b) { return a * 10 + b; } var a = 1, b = 2; f((a++, a), b);'), 22);
  assert.equal(run('var a = [(1, 2), 3]; var o = {x: (4, 5), y: 6}; a[0] * 100 + a[1] * 10 + o.x + o.y;'), 241);
  assert.equal(run('var x = 0; false ? unknown() : x = 3, x += 4;'), 7);
});

test('invalid loop controls, headers and update targets fail before execution', () => {
  for (const source of ['break;', 'continue;', 'while (true) { function f() { break; } }', 'for (let i; true; i++) { var i; }', 'for (let i = 0, i = 1;;) {}', 'for (var i = 0 i < 2; i++) {}', 'for (var x, y in z) {}', '++1;', '(1 + 2)++;', '++this;', 'true ? 1;', 'return 1;']) {
    assert.throws(() => parseJavaScript(source), SyntaxError, source);
  }
  const r = new JavaScriptRuntime();
  r.run('var touched = 0;');
  assert.throws(() => r.run('touched = 1; break;'), SyntaxError);
  assert.equal(r.run('touched;'), 0);
});

test('for execution budget also bounds omitted conditions and endless continue', () => {
  for (const source of ['for (;;) {}', 'for (;;) continue;', 'for (let i = 0; true; i++) {}']) {
    assert.throws(() => new JavaScriptRuntime({}, { maxSteps: 1000 }).run(source), /step limit/);
  }
});
