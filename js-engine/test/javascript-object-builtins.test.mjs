import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('Object call/new and create use owned prototypes and retain existing identity', () => {
  assert.equal(run('var o = {}; Object(o) === o && new Object(o) === o;'), true);
  assert.equal(run('Object.getPrototypeOf({}) === Object.prototype && {} instanceof Object;'), true);
  assert.equal(run('Object.getPrototypeOf(Object.create(null)) === null;'), true);
  assert.equal(run('var p = {x: 3}; var o = Object.create(p); o.x === 3 && p.isPrototypeOf(o) && o.constructor === Object;'), true);
  assert.equal(run('Object(null) instanceof Object && new Object() instanceof Object;'), true);
});

test('keys and property names respect own enumeration and numeric ordering without invoking getters', () => {
  assert.equal(run('var n = 0; var o = {z: 1, 2: 2, 1: 1}; Object.defineProperty(o,"hidden",{value: 5}); Object.defineProperty(o,"read",{get: function () { n++; return 7; }, enumerable: true}); Object.keys(o).join() + ":" + n;'), '1,2,z,read:0');
  assert.equal(run('Object.getOwnPropertyNames([1]).join();'), '0,length');
  assert.equal(run('var o = Object.create({inherited: 1}); o.own = 2; Object.keys(o).join();'), 'own');
  assert.equal(run('var o = {}; Object.defineProperty(o,"x",{value: 1}); o.hasOwnProperty("x") && !o.propertyIsEnumerable("x") && Object.hasOwn(o,"x");'), true);
});

test('data descriptors default flags to false and preserve absent fields on redefinition', () => {
  assert.equal(run('var o = {}; Object.defineProperty(o,"x",{value: 2}); var d = Object.getOwnPropertyDescriptor(o,"x"); d.value === 2 && !d.writable && !d.enumerable && !d.configurable;'), true);
  assert.throws(() => run('var o = {}; Object.defineProperty(o,"x",{value: 1}); o.x = 2;'), /not writable/);
  assert.equal(run('var o = {x: 1}; Object.defineProperty(o,"x",{value: 3}); var d = Object.getOwnPropertyDescriptor(o,"x"); d.value === 3 && d.writable && d.enumerable && d.configurable;'), true);
  assert.throws(() => run('var o = {}; Object.defineProperty(o,"x",{value: 1}); Object.defineProperty(o,"x",{value: 2});'), /non-configurable/);
  assert.equal(run('Object.getOwnPropertyDescriptor({},"missing");'), undefined);
});

test('owned getter/setter descriptors preserve inherited receiver and support configurable conversion', () => {
  assert.equal(run('var p = {}; Object.defineProperty(p,"x",{get: function () { return this.y; }, set: function (v) { this.y = v; }, enumerable: true}); var o = Object.create(p); o.x = 7; o.x === 7 && !p.hasOwnProperty("y") && !o.hasOwnProperty("x");'), true);
  assert.equal(run('var o = {}; var g = function () { return 5; }; Object.defineProperty(o,"x",{get: g, configurable: true}); var d = Object.getOwnPropertyDescriptor(o,"x"); d.get === g && d.set === undefined && !("value" in d);'), true);
  assert.equal(run('var o = {x: 1}; Object.defineProperty(o,"x",{get: function () { return 8; }}); Object.defineProperty(o,"x",{value: 9}); o.x;'), 9);
  assert.throws(() => run('var o = {}; Object.defineProperty(o,"x",{get: function () { return 1; }}); o.x = 2;'), /no setter/);
  assert.throws(() => run('Object.defineProperty({},"x",{get: 3});'), /callable/);
  assert.throws(() => run('Object.defineProperty({},"x",{get: function () {}, value: 2});'), /Mixed/);
});

test('defineProperties validates all input descriptors before target effects', () => {
  const r = new JavaScriptRuntime(); r.run('var o = {};');
  assert.throws(() => r.run('Object.defineProperties(o,{a: {value: 1}, b: {get: 3}});'), /callable/);
  assert.equal(r.run('Object.keys(o).length;'), 0);
  assert.equal(run('var o = Object.create(null,{x: {value: 4, enumerable: true}}); Object.getOwnPropertyDescriptors(o).x.value;'), 4);
});

test('assign reads own enumerable getters, invokes target setters and skips null sources', () => {
  assert.equal(run('var n = 0; var source = {x: 2}; Object.defineProperty(source,"y",{get: function () { n++; return 3; }, enumerable: true}); var target = {}; Object.defineProperty(target,"y",{set: function (v) { this.z = v; }}); Object.assign(target,null,source,undefined); target.x + target.z + n;'), 6);
  assert.equal(run('var p = {x: 1}; var source = Object.create(p); source.y = 2; Object.keys(Object.assign({},source)).join();'), 'y');
  assert.equal(run('Object.is(0,-0) === false && Object.is(NaN,NaN);'), true);
});

test('preventExtensions/seal/freeze enforce owned invariants and preserve accessor setters', () => {
  assert.throws(() => run('var o = Object.preventExtensions({}); o.x = 1;'), /not extensible/);
  assert.equal(run('var o = Object.seal({x: 1}); o.x = 3; Object.isSealed(o) && !Object.isFrozen(o) && o.x === 3;'), true);
  assert.throws(() => run('var a = Object.freeze([1]); a.push(2);'), /extensible|writable/);
  assert.equal(run('Object.isFrozen(Object.freeze([1]));'), true);
  assert.equal(run('var n = 0; var o = {}; Object.defineProperty(o,"x",{set: function (v) { n = v; }}); Object.freeze(o); o.x = 9; n;'), 9);
  assert.equal(run('var o = Object.preventExtensions({}); Object.setPrototypeOf(o,Object.getPrototypeOf(o)) === o;'), true);
  assert.throws(() => run('var o = Object.preventExtensions({}); Object.setPrototypeOf(o,{});'), /not extensible/);
  assert.throws(() => run('var o = {}; Object.setPrototypeOf(o,o);'), /Cyclic/);
  assert.equal(run('Object.freeze(3);'), 3);
  assert.equal(run('Object.isFrozen(3) && !Object.isExtensible(3);'), true);
});

test('native objects stay outside owned Object APIs until an explicit bridge exists', () => {
  const r = new JavaScriptRuntime({ native: {} });
  assert.throws(() => r.run('Object.getPrototypeOf(native);'), /owned object/);
  assert.throws(() => r.run('Object.isFrozen(native);'), /owned object/);
  assert.equal(run('var o = {}; o.toString();'), '[object Object]');
  assert.equal(run('[1].toString();'), '1');
});
