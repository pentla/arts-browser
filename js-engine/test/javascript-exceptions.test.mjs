import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';
import { UncaughtJavaScriptError, ExecutionLimitError } from '../src/errors.mjs';
import { Browser } from '../src/browser.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('throw preserves primitive, undefined and object identity through catch/rethrow', () => {
  assert.equal(run('var o = {}; var same; try { throw o; } catch (e) { same = e === o; } same;'), true);
  assert.equal(run('try { throw undefined; } catch (e) { e === undefined; }'), true);
  assert.equal(run('var result; try { try { throw 7; } catch (e) { throw e + 1; } } catch (e) { result = e; } result;'), 8);
  const r = new JavaScriptRuntime(); const value = r.run('var o = {}; o;');
  assert.throws(() => r.run('throw o;'), error => error instanceof UncaughtJavaScriptError && error.thrownValue === value);
});

test('finally runs for normal, throw, return, break and continue and can override completion', () => {
  assert.equal(run('var log = ""; try { log += "T"; } finally { log += "F"; } log;'), 'TF');
  assert.equal(run('function f() { try { return 1; } finally { return 2; } } f();'), 2);
  assert.equal(run('function f() { try { throw 1; } finally { return 2; } } f();'), 2);
  assert.equal(run('var n = 0; for (var i = 0; i < 3; i++) { try { if (i === 1) continue; if (i === 2) break; } finally { n++; } } n;'), 3);
  assert.equal(run('var n; try { try { returnValue; } finally { throw 9; } } catch (e) { n = e; } n;'), 9);
});

test('catch bindings are isolated while var hoisting includes try/catch/finally', () => {
  assert.equal(run('var e = 3; try { throw 1; } catch (e) { e = 2; } e;'), 3);
  assert.equal(run('try {} catch (e) { var never = 1; } finally { var value = 3; } never === undefined && value === 3;'), true);
  assert.equal(run('try { throw 1; } catch (e) { var e = 8; } e;'), undefined);
  assert.equal(run('var get; try { throw 7; } catch (e) { get = function () { return e; }; } get();'), 7);
  assert.equal(run('var n = 0; try { throw 1; } catch { n = 3; } n;'), 3);
  assert.throws(() => parseJavaScript('try {} catch (e) { let e; }'), SyntaxError);
  assert.throws(() => parseJavaScript('let x; try {} finally { var x; }'), SyntaxError);
});

test('owned Error constructors and host runtime errors are catchable with correct prototypes', () => {
  assert.equal(run('try { missing; } catch (e) { e instanceof ReferenceError && e instanceof Error && e.name === "ReferenceError" && e.message.includes("missing"); }'), true);
  assert.equal(run('try { var x = null; x.y; } catch (e) { e instanceof TypeError; }'), true);
  assert.equal(run('try { throw new TypeError("bad"); } catch (e) { e.toString(); }'), 'TypeError: bad');
  assert.equal(run('Error("x") instanceof Error && new RangeError("x") instanceof Error;'), true);
  assert.equal(run('var count = 0; var options = {}; Object.defineProperty(options,"cause",{get:function () { count++; return undefined; }}); var e = Error("x",options); Object.hasOwn(e,"cause") && count === 1;'), true);
});

test('throw syntax requires an expression on the same line and try requires a handler/finalizer', () => {
  for (const source of ['throw;', 'throw\n1;', 'throw/*\n*/1;', 'try {}', 'try {} catch () {}', 'try {} catch (e) ;']) assert.throws(() => parseJavaScript(source), SyntaxError, source);
});

test('source diagnostics retain filename/line/column and interpreted function frames', () => {
  const r = new JavaScriptRuntime();
  let caught;
  try { r.run('function outer() {\n  return inner();\n}\nfunction inner() {\n  return missing;\n}\nouter();', { filename: 'example.js' }); } catch (e) { caught = e; }
  assert.equal(caught.name, 'ReferenceError');
  assert.deepEqual(caught.runtimeLocation, { filename: 'example.js', offset: 67, line: 5, column: 10 });
  assert.deepEqual(caught.runtimeFrames.map(frame => frame.name), ['outer', 'inner']);
  assert.match(caught.interpretedStack, /inner \(example.js:5:10\)/);
  assert.equal(r.callFrames.length, 0);
  assert.throws(() => parseJavaScript('var x = ;', { filename: 'bad.js' }), e => e.runtimeLocation.filename === 'bad.js' && e.runtimeLocation.line === 1 && e.runtimeLocation.column === 9);
  assert.equal(r.run('function f() { return new Error("bad").stack; } f();', { filename: 'error.js' }).includes('error.js:1:'), true);
});

test('catch does not intercept function returns or loop controls and cannot swallow execution limits', () => {
  assert.equal(run('function f() { try { return 7; } catch (e) { return 9; } } f();'), 7);
  const r = new JavaScriptRuntime({}, { maxSteps: 1000 });
  assert.throws(() => r.run('var caught = false; try { while (true) {} } catch (e) { caught = true; }'), ExecutionLimitError);
  assert.equal(r.run('caught;'), false);
});

test('Browser click boundary normalizes thrown values while retaining page event state', () => {
  const b = new Browser().loadHTML('<html><body><button id="b">x</button><script>document.getElementById("b").addEventListener("click",function () { throw 9; });</script></body></html>');
  assert.throws(() => b.click('#b'), e => e instanceof UncaughtJavaScriptError && e.thrownValue === 9 && e.runtimeLocation.line === 1);
});
