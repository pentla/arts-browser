import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
import { createArray, isArray, getData, setData, defineData, getOwnDescriptor, ownKeys } from '../src/values.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('array literals, holes, trailing commas and constructors use owned storage', () => {
  assert.equal(run('var a = [1,,3,]; a.length * 10 + (1 in a ? 1 : 0);'), 30);
  assert.equal(run('Array.isArray([]) && Array.isArray(Array.prototype) && !Array.isArray({});'), true);
  assert.equal(run('Array(3).length;'), 3);
  assert.equal(run('new Array("3").join();'), '3');
  assert.equal(run('Array.of(3).join();'), '3');
  assert.equal(run('[] instanceof Array;'), true);
  assert.equal(run('[1,2].constructor === Array;'), true);
  const array = run('[1,2];');
  assert.equal(isArray(array), true); assert.equal(Object.getPrototypeOf(array), null);
  assert.equal(Array.isArray(array), false);
  assert.equal(getData(array, '0'), 1);
  assert.equal(getOwnDescriptor(array, 'length').enumerable, false);
});

test('index writes grow length and shrinking length removes elements without filling holes', () => {
  assert.equal(run('var a = []; a[4] = 9; a.length;'), 5);
  assert.equal(run('var a = [1,2,3]; a.length = 1; a.length * 10 + (2 in a ? 1 : 0);'), 10);
  assert.equal(run('var a = []; a.length = 5; 0 in a;'), false);
  assert.equal(run('var a = []; a["01"] = 7; a[4294967295] = 8; a.length;'), 0);
  for (const source of ['new Array(-1);', 'new Array(1.5);', 'var a = []; a.length = -1;', 'var a = []; a.length = 4294967296;']) assert.throws(() => run(source), RangeError);
});

test('length/index descriptor restrictions and sparse shrink failure preserve valid length', () => {
  const array = createArray(null, 4);
  defineData(array, '2', 8, { configurable: false });
  defineData(array, '3', 9);
  assert.throws(() => setData(array, 'length', 1), /non-configurable/);
  assert.equal(getData(array, 'length'), 3);
  assert.equal(getData(array, '3'), undefined);
  defineData(array, 'length', 3, { writable: false, enumerable: false, configurable: false });
  assert.throws(() => setData(array, '4', 7), /length is not writable/);
  assert.throws(() => setData(array, 'length', 3), /length is not writable/);
  assert.deepEqual(ownKeys(array), ['2', 'length']);
  const locked = createArray(null, 4);
  defineData(locked, '2', 8, { configurable: false });
  assert.throws(() => defineData(locked, 'length', 1, { writable: false, enumerable: false, configurable: false }), /non-configurable/);
  assert.equal(getOwnDescriptor(locked, 'length').writable, false);
  assert.equal(getData(locked, 'length'), 3);
});

test('push/pop and join preserve order, null/undefined/holes and nested cycles', () => {
  assert.equal(run('var a = [1]; a.push(2,3); a.pop(); a.join("-");'), '1-2');
  assert.equal(run('[null, undefined,,4].join("|");'), '|||4');
  assert.equal(run('[[1,2],[3]].join(";");'), '1,2;3');
  assert.equal(run('var a = []; a.push(a); a.join();'), '');
  assert.equal(run('[].pop();'), undefined);
});

test('slice handles negative bounds, shallow identity and sparse results', () => {
  assert.equal(run('[1,2,3,4].slice(-3,-1).join();'), '2,3');
  assert.equal(run('[1,2].slice(2).length;'), 0);
  assert.equal(run('var o = {}; [o].slice()[0] === o;'), true);
  assert.equal(run('var a = [,2,,4].slice(0,3); a.length === 3 && !(0 in a) && (1 in a) && !(2 in a);'), true);
});

test('map/forEach invoke interpreted callbacks, preserve holes and snapshot length', () => {
  assert.equal(run('var a = [1,,3]; var o = {n: 4}; var b = a.map(function (v,i,src) { return v + this.n + i + (src === a ? 10 : 0); }, o); b.join();'), '15,,19');
  assert.equal(run('var a = [1,2]; var n = 0; a.forEach(function (v) { n += v; a.push(9); }); n;'), 3);
  assert.equal(run('var a = [1,2,3]; var n = 0; a.forEach(function (v) { n += v; a.length = 1; }); n;'), 1);
  assert.equal(run('var a = [1]; a.forEach(function () {});'), undefined);
  assert.throws(() => run('[1].map(3);'), /not callable/);
});

test('arguments are owned array-like values and native array prototype methods stay hidden', () => {
  assert.equal(run('function f(a) { return arguments.length * 10 + arguments[0]; } f(3,4);'), 23);
  assert.equal(run('function f() { return Array.isArray(arguments); } f();'), false);
  assert.equal(run('typeof [].sort;'), 'undefined');
  assert.throws(() => run('var fn = [].push; new fn();'), /constructor/);
});

test('large array algorithms honor runtime step limits', () => {
  const runtime = new JavaScriptRuntime({}, { maxSteps: 1000 });
  assert.throws(() => runtime.run('var a = new Array(100000); a.join();'), /step limit/);
});
