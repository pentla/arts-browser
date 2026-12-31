import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';
import { createObject, getPrototype, setPrototype, getData, setData, defineData, isOwned } from '../src/values.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('owned property storage traverses only the engine prototype chain', () => {
  const parent = createObject(), child = createObject(parent);
  defineData(parent, 'x', 2);
  assert.equal(getData(child, 'x'), 2);
  setData(child, 'x', 3);
  assert.equal(getData(child, 'x'), 3); assert.equal(getData(parent, 'x'), 2);
  assert.equal(Object.getPrototypeOf(child), null);
  assert.equal(getData(child, 'toString'), undefined);
  assert.equal(getData(child, '__proto__'), undefined);
  defineData(parent, 'fixed', 7, { writable: false });
  assert.throws(() => setData(child, 'fixed', 8), /not writable/);
  assert.throws(() => setPrototype(parent, child), /Cyclic/);
  assert.throws(() => setPrototype(child, {}), /owned/);
});

test('new initializes owned instances with constructor arguments and method this', () => {
  assert.equal(run('function C(v) { this.v = v; } C.prototype.read = function () { return this.v; }; var c = new C(7); c.read();'), 7);
  assert.equal(run('function C(v) { this.v = v; } var c = new C(4); c.v++; c.v;'), 5);
  const result = run('function C() {} new C();');
  assert.equal(isOwned(result), true);
  assert.equal(Object.getPrototypeOf(result), null);
});

test('constructors honor object/function returns but ignore primitive returns', () => {
  assert.equal(run('function C() { this.v = 3; return 9; } new C().v;'), 3);
  assert.equal(run('function C() { return {v: 8}; } new C().v;'), 8);
  assert.equal(run('function C() { return function () { return 6; }; } new C()();'), 6);
  assert.equal(run('function C() { this.v = 2; return null; } new C().v;'), 2);
});

test('prototype replacement changes new instances without rewriting existing instances', () => {
  assert.equal(run('function C() {} var a = new C(); C.prototype = {v: 4}; var b = new C(); (a instanceof C ? 100 : 0) + (b instanceof C ? 10 : 0) + b.v;'), 14);
  assert.equal(run('function A() {} A.prototype.v = 8; function B() {} B.prototype = new A(); var b = new B(); (b instanceof A) && (b instanceof B) && b.v === 8;'), true);
  assert.equal(run('function C() {} C.prototype = 1; var c = new C(); typeof c;'), 'object');
  assert.throws(() => run('function C() {} C.prototype = 1; var c = new C(); c instanceof C;'), /prototype is not an object/);
});

test('instanceof and in use owned identity, inherited membership and type errors', () => {
  assert.equal(run('function C() {} C.prototype.x = 1; var c = new C(); (c.constructor === C) && ("x" in c) && !("absent" in c);'), true);
  assert.equal(run('function C() {} 3 instanceof C;'), false);
  assert.throws(() => run('var c = {}; c instanceof 1;'), /constructor/);
  assert.throws(() => run('"x" in 1;'), TypeError);
});

test('new parser respects member, call and nested construction precedence', () => {
  assert.equal(run('var ns = {C: function (v) { this.v = v; }}; new ns.C(4).v;'), 4);
  assert.equal(run('function C() { return function () { this.v = 7; }; } new new C()().v;'), 7);
  assert.equal(run('function C() { return function () { return 5; }; } new C()();'), 5);
  assert.equal(run('function C() { this.x = {read: function () { return 8; }}; } new C().x.read();'), 8);
  assert.equal(run('function C() { this.v = 3; } new C instanceof C;'), true);
  assert.throws(() => parseJavaScript('new ;'), SyntaxError);
  assert.throws(() => run('var x = 1; new x();'), /constructor/);
});

test('function metadata and user prototype values never expose the native function prototype', () => {
  assert.equal(run('function C(a,b) {} C.length;'), 2);
  assert.equal(run('function C() {} C.name;'), 'C');
  assert.equal(run('function C() {} C.prototype.constructor === C;'), true);
  assert.equal(run('function C() {} C.constructor === Function;'), true);
  assert.equal(run('var o = {}; o.__proto__ = 9; o.__proto__;'), 9);
  assert.equal(run('var o = {prototype: 4, constructor: 5}; o.prototype + o.constructor;'), 9);
  const r = new JavaScriptRuntime();
  const C = r.run('function C() {} C;');
  assert.equal(getPrototype(C), r.functionPrototype);
  assert.notEqual(getData(C, 'prototype'), C.prototype);
});
