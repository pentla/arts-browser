import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript, tokenize } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('labelled blocks exit directly and do not create scopes or lose hoisted vars', () => {
  assert.equal(run('var n = 0; exit: { n++; break exit; n += 100; } n;'), 1);
  assert.equal(run('var before = x; mark: if (true) var x = 7; before === undefined && x === 7;'), true);
  assert.equal(run('var label = 4; label: { break label; } label;'), 4);
  assert.equal(run('var n = 0; first: { second: { n++; break first; } n++; } n;'), 1);
  assert.equal(run('same: ; same: ; 7;'), 7);
  assert.throws(() => parseJavaScript('let x; label: { var x; }'), SyntaxError);
  assert.throws(() => parseJavaScript('label: let x;'), SyntaxError);
  assert.throws(() => parseJavaScript('label: function f() {}'), SyntaxError);
});

test('labelled continue crosses nested loops and switch then performs the target for update', () => {
  assert.equal(run('var log = ""; outer: for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { switch (j) { case 0: log += i; continue outer; } } log += "bad"; } log + ":" + i;'), '012:3');
  assert.equal(run('var log = ""; outer: for (let i = 0; i < 3; i++) { var f = function() { return i; }; log += f(); while (true) { continue outer; } } log;'), '012');
});

test('chained iteration labels target the same while, do-while and for-in statements', () => {
  assert.equal(run('var n = 0; a: b: while (n < 3) { n++; if (n < 3) continue a; break b; } n;'), 3);
  assert.equal(run('var n = 0, tests = 0; a: b: do { n++; if (n < 3) continue b; } while ((tests++, n < 3)); n * 10 + tests;'), 33);
  assert.equal(run('var log = ""; a: b: for (const key in {x:1,y:2,z:3}) { log += key; for (;;) { if (key === "y") break a; continue b; } } log;'), 'xy');
  assert.equal(run('var tests = 0; a: do { break a; } while ((tests++,true)); tests;'), 0);
});

test('break targets propagate through nested loops/switch while unlabelled completions stay local', () => {
  assert.equal(run('var n = 0; exit: { while (true) { switch (1) { case 1: n++; break exit; } n += 10; } n += 100; } n;'), 1);
  assert.equal(run('var n = 0; outer: while (n < 2) { inner: while (true) { n++; break; } switch (n) { case 1: break; default: break outer; } n += 10; } n;'), 11);
  assert.equal(run('var n = 0; outer: while (true) { inner: while (true) { n++; break outer; } } n;'), 1);
  assert.equal(run('var n = 0; label: switch (1) { case 1: n++; break label; default: n += 10; } n;'), 1);
});

test('finally runs on labelled jumps and can replace a break or continue completion', () => {
  assert.equal(run('var log = ""; outer: for (var i = 0; i < 2; i++) { inner: while (true) { try { continue outer; } catch (e) { log += "bad"; } finally { log += i; } } } log;'), '01');
  assert.equal(run('var n = 0; outer: while (true) { try { break outer; } finally { n++; if (n < 2) continue outer; } } n;'), 2);
  assert.equal(run('var n = 0; outer: while (true) { try { continue outer; } finally { n++; break outer; } } n;'), 1);
  assert.equal(run('function f() { outer: { try { break outer; } finally { return 8; } } return 9; } f();'), 8);
  assert.equal(run('try { outer: { try { break outer; } finally { throw 7; } } } catch (e) { e; }'), 7);
});

test('labels are validated before execution and cannot cross functions or target non-iterations with continue', () => {
  for (const source of [
    'break missing;', 'continue missing;', 'label: { continue label; }',
    'label: { while (true) { continue label; } }',
    'label: if (true) while (true) { continue label; }',
    'label: label: ;', 'label: { label: ; }',
    'label: while (true) { var f = function() { break label; }; }',
    'label: while (true) { var o = {get x() { continue label; }}; }',
    'label: { break; }', 'true: ;', 'while: ;', 'label: { break label extra; }',
  ]) assert.throws(() => parseJavaScript(source), SyntaxError, source);
  const runtime = new JavaScriptRuntime(); runtime.run('var n = 0;');
  assert.throws(() => runtime.run('n++; label: { continue label; }'), SyntaxError);
  assert.equal(runtime.run('n;'), 0);
  assert.equal(run('label: while (false) {} function f() { label: { break label; } return 3; } f();'), 3);
});

test('break/continue obey line terminator restrictions, including comment newlines', () => {
  assert.equal(run('var n = 0; outer: while (true) { n++; while (true) { break\n outer; } break outer; } n;'), 1);
  assert.equal(run('var n = 0, count = 0; outer: while (n < 2) { n++; var j = 0; while (j++ < 2) { count++; continue /*\n*/ outer; } } count;'), 4);
  assert.throws(() => parseJavaScript('outer: { break\n outer; }'), SyntaxError);
  assert.equal(run('var n = 0; outer: while (true) { n++; break outer\n n++; } n;'), 1);
});

test('labelled blocks preserve regexp lexical goals and execution limits remain fatal', () => {
  const tokens = tokenize('first: second: {} /x/.test("x");');
  assert.equal(tokens.find(token => token.kind === 'regexp')?.value.pattern, 'x');
  assert.doesNotThrow(() => parseJavaScript('first: second: {} /x/.test("x");'));
  for (const source of ['outer: while (true) { continue outer; }', 'a: b: for (;;) { try { continue a; } catch(e) {} finally {} }']) {
    assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run(source), /step limit/);
  }
});
