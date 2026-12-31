import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
import { isOwned } from '../src/values.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('owned Symbol allocation is unique and registry symbols share identity across runtime realms', () => {
  assert.equal(run('var a = Symbol("x"), b = Symbol("x"); typeof a === "symbol" && a !== b && a.description === "x";'), true);
  assert.equal(run('Symbol().description === undefined && Symbol("").description === "";'), true);
  assert.equal(run('Symbol.for("shared") === Symbol.for("shared") && Symbol.keyFor(Symbol.for("shared")) === "shared" && Symbol.keyFor(Symbol("shared")) === undefined;'), true);
  assert.equal(new JavaScriptRuntime().run('Symbol.for("realm-key");'), new JavaScriptRuntime().run('Symbol.for("realm-key");'));
  assert.throws(() => run('new Symbol();'), /constructor/);
  assert.throws(() => run('Symbol.keyFor(3);'), /Symbol receiver/);
  assert.throws(() => run('Symbol.keyFor(Object(Symbol.for("shared")));'), /Symbol receiver/);
});

test('symbol keys preserve identity and cannot collide with descriptive strings', () => {
  assert.equal(run('var a = Symbol("x"), b = Symbol("x"), o = {}; o[a] = 1; o[b] = 2; o["Symbol(x)"] = 3; o[a] + o[b] + o["Symbol(x)"];'), 6);
  assert.equal(run('var s = Symbol(); var p = {}; p[s] = 7; var o = Object.create(p); o[s] = 8; delete o[s]; o[s] === 7 && (s in o);'), true);
  assert.equal(run('var s = Symbol(); var a = []; a[s] = 9; a.length === 0 && a[s] === 9;'), true);
});

test('Object/Reflect enumeration separates string and symbol keys and assign copies enumerable symbols', () => {
  assert.equal(run('var s = Symbol("s"), o = {2:2,a:1}; o[s] = 3; Object.keys(o).join() === "2,a" && Object.getOwnPropertyNames(o).join() === "2,a" && Object.getOwnPropertySymbols(o)[0] === s && Reflect.ownKeys(o)[2] === s;'), true);
  assert.equal(run('var s = Symbol(); var o = {a:1}; o[s] = 2; var keys = []; for (var key in o) keys.push(key); keys.join();'), 'a');
  assert.equal(run('var s = Symbol(); var o = {}; o[s] = 9; Object.assign({},o)[s];'), 9);
  assert.equal(run('var s = Symbol(); var descriptors = {}; descriptors[s] = {value:4,enumerable:true}; var o = Object.create(null,descriptors); Object.getOwnPropertyDescriptors(o)[s].value;'), 4);
  assert.throws(() => run('var s = Symbol(); var o = {}; o[s] = 1; Object.freeze(o); delete o[s];'), /non-configurable/);
});

test('explicit String supports symbols while implicit string/number conversion rejects them', () => {
  assert.equal(run('var s = Symbol("text"); String(s);'), 'Symbol(text)');
  assert.equal(run('Symbol().toString();'), 'Symbol()');
  assert.throws(() => run('"" + Symbol("x");'), /symbol to string/);
  assert.throws(() => run('Number(Symbol());'), /numeric primitive/);
  assert.throws(() => run('[Symbol()].join();'), /symbol to string/);
  assert.throws(() => run('new String(Symbol());'), /symbol to string/);
});

test('boxed Symbol values use owned prototypes and primitive conversion hooks', () => {
  assert.equal(run('var s = Symbol("s"), o = Object(s); Object.getPrototypeOf(o) === Symbol.prototype && o.valueOf() === s && o == s && o.constructor === Symbol;'), true);
  assert.equal(run('Object.prototype.toString.call(Object(Symbol()));'), '[object Symbol]');
  assert.equal(run('var s = Symbol(); var key = Object(s); var o = {}; o[key] = 7; o[s];'), 7);
  assert.throws(() => run('Symbol.prototype.valueOf.call({});'), /Symbol receiver/);
  assert.throws(() => run('String(Object(Symbol()));'), /symbol to string/);
  assert.equal(isOwned(run('Object(Symbol());')), true);
});

test('well-known hooks implement ToPrimitive, ToStringTag and custom instanceof without host protocol delegation', () => {
  assert.equal(run('var log = ""; var o = {}; o[Symbol.toPrimitive] = function (hint) { log += hint + ","; return hint === "string" ? "key" : 4; }; var a = String(o), b = o + 1, c = o - 1; a === "key" && b === 5 && c === 3 && log === "string,default,number,";'), true);
  assert.equal(run('var s = Symbol(); var key = {}; key[Symbol.toPrimitive] = function () { return s; }; var o = {}; o[key] = 8; o[s];'), 8);
  assert.equal(run('var o = {}; o[Symbol.toStringTag] = "Custom"; Object.prototype.toString.call(o);'), '[object Custom]');
  assert.equal(run('var checker = {}; checker[Symbol.hasInstance] = function (value) { return value === 7; }; 7 instanceof checker;'), true);
  assert.throws(() => run('var o = {}; o[Symbol.toPrimitive] = 3; +o;'), /not callable/);
  assert.throws(() => run('var o = {}; o[Symbol.toPrimitive] = function () { return {}; }; +o;'), /Cannot convert/);
});

test('well-known identities and descriptor attributes stay stable and readonly', () => {
  assert.equal(run('typeof Symbol.iterator === "symbol" && Symbol.iterator === Symbol.iterator && Symbol.iterator !== Symbol.for("Symbol.iterator");'), true);
  assert.equal(run('var d = Object.getOwnPropertyDescriptor(Symbol,"iterator"); !d.writable && !d.enumerable && !d.configurable;'), true);
  assert.throws(() => run('Symbol.iterator = 3;'), /not writable/);
});

test('registry key conversion and custom symbolic hooks obey execution budgets', () => {
  assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run('Symbol.for({toString:function () { while (true) {} }});'), /step limit/);
  assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run('var o = {}; o[Symbol.toPrimitive] = function () { while (true) {} }; +o;'), /step limit/);
});
