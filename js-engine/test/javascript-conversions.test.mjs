import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('ToPrimitive invokes interpreted valueOf/toString by hint and skips non-callables', () => {
  assert.equal(run('var log = ""; var o = {valueOf: function () { log += "V"; return {}; }, toString: function () { log += "S"; return "4"; }}; var n = o * 2; log + ":" + n;'), 'VS:8');
  assert.equal(run('var o = {valueOf: 3, toString: function () { return "6"; }}; +o;'), 6);
  assert.throws(() => run('var o = {valueOf: function () { return {}; }, toString: function () { return {}; }}; +o;'), /Cannot convert/);
  assert.throws(() => run('+Object.create(null);'), /Cannot convert/);
});

test('arithmetic, updates and compound assignment use owned conversion rather than host prototypes', () => {
  assert.equal(run('var o = {valueOf: function () { return 4; }}; o + 2;'), 6);
  assert.equal(run('var o = {valueOf: function () { return "4"; }}; o + 2;'), '42');
  assert.equal(run('var o = {valueOf: function () { return "6"; }}; o - 1 + o / 2 + o % 4;'), 10);
  assert.equal(run('var o = {valueOf: function () { return 4; }}; var old = o++; old * 10 + o;'), 45);
  assert.equal(run('var o = {valueOf: function () { return 4; }}; o += 2; o;'), 6);
  assert.equal(run('var o = {}; o + 1;'), '[object Object]1');
});

test('expression evaluation precedes left-to-right coercion in arithmetic and relational operators', () => {
  assert.equal(run('var log = ""; function left() { log += "a"; return {valueOf: function () { log += "L"; return 2; }}; } function right() { log += "b"; return {valueOf: function () { log += "R"; return 3; }}; } var x = left() + right(); log + ":" + x;'), 'abLR:5');
  assert.equal(run('var log = ""; var a = {valueOf: function () { log += "L"; return 2; }}; var b = {valueOf: function () { log += "R"; return 3; }}; var x = a > b; log + ":" + x;'), 'LR:false');
  assert.equal(run('var a = {valueOf: function () { return "20"; }}; a < "3";'), true);
  assert.equal(run('var a = {valueOf: function () { return "bad"; }}; !(a <= 3) && !(a >= 3);'), true);
});

test('loose equality converts objects/booleans but strict equality and truthiness do not', () => {
  assert.equal(run('var o = {valueOf: function () { return 1; }}; o == true && o == "1" && !(o === 1);'), true);
  assert.equal(run('null == undefined && !(null == 0) && !(undefined == 0);'), true);
  assert.equal(run('var n = 0; var o = {valueOf: function () { n++; return 0; }}; var yes = !!o; var same = o === o; yes && same && n === 0 && !(o == null);'), true);
  assert.equal(run('var o = {}; o != {};'), true);
});

test('property keys use string hint in reads, writes, in and Object descriptor APIs', () => {
  assert.equal(run('var log = ""; var key = {toString: function () { log += "S"; return "x"; }, valueOf: function () { log += "V"; return 2; }}; var o = {}; o[key] = 3; var v = o[key]; var exists = key in o; Object.defineProperty(o,key,{value:4}); Object.getOwnPropertyDescriptor(o,key).value + ":" + log;'), '4:SSSSS');
  assert.equal(run('var o = {x: 2}; var key = {toString: function () { return "x"; }}; Object.hasOwn(o,key) && o.hasOwnProperty(key);'), true);
});

test('Array join/slice/length and Function apply/constructor share conversion rules', () => {
  assert.equal(run('[{toString: function () { return "item"; }},{}].join({toString: function () { return "|"; }});'), 'item|[object Object]');
  assert.equal(run('var nested = [1]; nested.toString = function () { return "custom"; }; [nested].join();'), 'custom');
  assert.equal(run('[1,2,3].slice({valueOf: function () { return 1; }}).join();'), '2,3');
  assert.equal(run('var a = [1,2,3]; a.length = {valueOf: function () { return 1; }}; a.join();'), '1');
  assert.equal(run('var a = [1,2,3]; Object.defineProperty(a,"length",{value:{valueOf: function () { return 2; }}}); a.length;'), 2);
  assert.equal(run('function f(a) { return a; } f.apply(null,{0:7,length:{valueOf: function () { return 1; }}});'), 7);
  assert.equal(run('Function({toString: function () { return "return 9;"; }})();'), 9);
});

test('native object conversion is explicitly rejected until bridge support exists', () => {
  const runtime = new JavaScriptRuntime({ native: { valueOf() { return 4; } } });
  assert.throws(() => runtime.run('native + 1;'), /explicit bridge/);
});

test('interpreted conversion hooks obey the execution step budget', () => {
  assert.throws(() => new JavaScriptRuntime({}, { maxSteps: 1000 }).run('var o = {valueOf: function () { while (true) {} }}; +o;'), /step limit/);
});
