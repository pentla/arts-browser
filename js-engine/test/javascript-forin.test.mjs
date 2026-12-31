import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';
import { createObject, defineData, deleteData, enumerateProperties } from '../src/values.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('for-in enumerates owned own/prototype keys in order and suppresses duplicates', () => {
  assert.equal(run('var p = {2:2, a:1, shared:2}; var o = Object.create(p); o[1] = 1; o.b = 2; o.shared = 3; var keys = []; for (var key in o) keys.push(key); keys.join();'), '1,b,shared,2,a');
  assert.equal(run('var p = {hidden: 1}; var o = Object.create(p); Object.defineProperty(o,"hidden",{value:2}); var keys = []; for (var key in o) keys.push(key); keys.length;'), 0);
  assert.equal(run('var n = 0; var o = {}; Object.defineProperty(o,"x",{get:function () { n++; },enumerable:true}); for (var key in o) {} n;'), 0);
});

test('var is hoisted, lexical bindings are isolated and each key gets its own closure', () => {
  assert.equal(run('if (false) for (var key in {}) {} key;'), undefined);
  assert.equal(run('var callbacks = []; for (let key in {a:1,b:2}) callbacks.push(function () { return key; }); callbacks[0]() + callbacks[1]();'), 'ab');
  assert.equal(run('var key = "outside"; for (const key in {a:1}) {} key;'), 'outside');
  assert.throws(() => run('var obj = {}; for (let obj in obj) {}'), /before initialization/);
  assert.throws(() => run('for (const key in {a:1}) { key = "b"; }'), /constant/);
});

test('RHS is evaluated once and member LHS is evaluated once for every yielded key', () => {
  assert.equal(run('var calls = 0; function source() { calls++; return {a:1,b:2}; } var target = {}, writes = 0; function field() { writes++; return "key"; } for (target[field()] in source()) {} calls === 1 && writes === 2 && target.key === "b";'), true);
  assert.equal(run('var n = 0; for (var key in null) n++; for (key in undefined) n++; n;'), 0);
  assert.equal(run('var keys = []; for (var key in "ab") keys.push(key); keys.join();'), '0,1');
  assert.equal(run('var n = 0; for (var key in 3) n++; n;'), 0);
});

test('for-in controls cooperate with finally, nested loops, return and throw', () => {
  assert.equal(run('var log = ""; for (var key in {a:1,b:2,c:3}) { try { if (key === "a") continue; if (key === "b") break; } finally { log += key; } } log;'), 'ab');
  assert.equal(run('var n = 0; for (var outer in {a:1,b:2}) { for (var inner in {c:1,d:2}) { n++; break; } } n;'), 2);
  assert.equal(run('function f() { for (const key in {x:1}) return key; } f();'), 'x');
  assert.equal(run('try { for (const key in {x:1}) throw key; } catch (e) { e; }'), 'x');
});

test('NoIn parsing permits parenthesized in expressions without misreading classic for headers', () => {
  assert.equal(run('var o = {x:1}; var n = 0; for (var i = ("x" in o) ? 0 : 9; i < 2; i++) n++; n;'), 2);
  assert.equal(run('var o = {x:1}; var n = 0; for (var i = true ? ("x" in o) : false; n < 1; n++) {} i;'), true);
  for (const source of ['for (var x,y in o) {}', 'for (var x = 1 in o) {}', 'for (let x = 1 in o) {}', 'for (1 in o) {}', 'for (let x in o) { var x; }', 'for (const x; false;) {}']) assert.throws(() => parseJavaScript(source), SyntaxError, source);
});

test('enumeration rechecks deleted keys and ignores new keys on an already visited object', () => {
  const object = createObject(); defineData(object, 'a', 1); defineData(object, 'b', 2);
  const iterator = enumerateProperties(object);
  assert.equal(iterator.next().value, 'a');
  deleteData(object, 'b'); defineData(object, 'c', 3);
  assert.equal(iterator.next().done, true);
  assert.equal(run('var o = {a:1,b:2}; var keys = []; for (var key in o) { keys.push(key); Object.defineProperty(o,"b",{enumerable:false}); } keys.join();'), 'a');
});

test('for-in rejects unadapted native objects and respects execution limits', () => {
  assert.throws(() => new JavaScriptRuntime({ native: {a:1} }).run('for (var key in native) {}'), /owned object/);
  assert.throws(() => new JavaScriptRuntime({}, { maxSteps: 1000 }).run('for (var key in {a:1}) { while (true) {} }'), /step limit/);
});
