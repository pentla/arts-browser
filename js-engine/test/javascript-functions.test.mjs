import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('Function.prototype is callable and constructor links stay inside the engine', () => {
  assert.equal(run('Function.prototype();'), undefined);
  assert.equal(run('function f() {} f instanceof Function && f.constructor === Function && Function.constructor === Function;'), true);
  assert.equal(run('Object.getPrototypeOf(Function.prototype) === Object.prototype;'), true);
  assert.equal(run('Function.prototype.length === 0 && Function.prototype.call.length === 1 && Function.prototype.apply.length === 2;'), true);
  assert.throws(() => run('new Function.prototype();'), /constructor/);
});

test('owned Function constructor parses code itself and captures global rather than caller scope', () => {
  assert.equal(run('var f = Function("a", "b", "return a + b;"); f(3,4);'), 7);
  assert.equal(run('new Function("return 8;")();'), 8);
  assert.equal(run('let x = 4; function caller() { let x = 9; return Function("return x;")(); } caller();'), 4);
  assert.equal(run('Function("return typeof anonymous;")();'), 'undefined');
  assert.equal(run('Function("return typeof process;")();'), 'undefined');
  assert.equal(run('Function("a", "return a;").name;'), 'anonymous');
  assert.throws(() => run('Function("a", "return +;");'), SyntaxError);
  assert.throws(() => run('Function("return process;")();'), ReferenceError);
});

test('call forwards receiver and variadic arguments to interpreted functions', () => {
  assert.equal(run('function f(a,b) { return this.n + a + b; } f.call({n: 2},3,4);'), 9);
  assert.equal(run('function f() { "use strict"; return this; } f.call(undefined);'), undefined);
  assert.equal(run('var o = {x: 1}; Object.prototype.hasOwnProperty.call(o,"x");'), true);
  assert.throws(() => run('Function.prototype.call.call(3,null);'), /not callable/);
});

test('apply reads owned array-like arguments in order, with holes and null lists', () => {
  assert.equal(run('function f(a,b) { return a + b; } f.apply(null,[3,4]);'), 7);
  assert.equal(run('function f() { return arguments.length; } f.apply(null,null);'), 0);
  assert.equal(run('function f(a,b) { return a === undefined && b === 4; } f.apply(null,{1:4,length:2});'), true);
  assert.equal(run('var n = 0; var args = {length:2}; Object.defineProperty(args,"0",{get: function () { n++; return n; }}); Object.defineProperty(args,"1",{get: function () { n++; return n; }}); function f(a,b) { return a * 10 + b; } f.apply(null,args);'), 12);
  assert.equal(run('function f(a,b) { return Array.prototype.slice.call(arguments).join(); } f(3,4);'), '3,4');
  assert.throws(() => run('function f() {} f.apply(null,3);'), /array-like/);
});

test('bind locks this, prepends arguments and preserves name/length without a prototype property', () => {
  assert.equal(run('function f(a,b) { return this.n + a + b; } var g = f.bind({n: 2},3); g.call({n:100},4);'), 9);
  assert.equal(run('function f(a,b,c) {} var g = f.bind(null,1); g.length === 2 && g.name === "bound f" && !Object.hasOwn(g,"prototype");'), true);
  assert.equal(run('function f(a,b,c) { return a * 100 + b * 10 + c; } f.bind(null,1).bind(null,2)(3);'), 123);
});

test('bound construction ignores bound this and instanceof delegates to the target prototype', () => {
  assert.equal(run('function C(a,b) { this.n = a + b; } var receiver = {n: 0}; var B = C.bind(receiver,3); var b = new B(4); b.n === 7 && receiver.n === 0 && b instanceof B && b instanceof C;'), true);
  assert.equal(run('function C() {} var B = C.bind(null); C.prototype = {n: 9}; new B().n;'), 9);
  assert.equal(run('var B = Array.bind(null,3); new B().length;'), 3);
  assert.throws(() => run('var f = Array.isArray.bind(null); new f();'), /constructor/);
});

test('bound metadata getters run in length/name order', () => {
  assert.equal(run('function f() {} var log = ""; Object.defineProperty(f,"length",{get: function () { log += "L"; return 3; }}); Object.defineProperty(f,"name",{get: function () { log += "N"; return "custom"; }}); var b = f.bind(null,1); log === "LN" && b.length === 2 && b.name === "bound custom";'), true);
});

test('dynamic interpreted code and apply argument collection obey execution budgets', () => {
  assert.throws(() => new JavaScriptRuntime({}, { maxSteps: 1000 }).run('Function("while (true) {}")();'), /step limit/);
  assert.throws(() => new JavaScriptRuntime({}, { maxSteps: 1000 }).run('function f() {} f.apply(null,{length:100000});'), /step limit/);
});
