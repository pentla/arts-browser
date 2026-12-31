import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime, parseJavaScript } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('literal accessors are not called during construction and carry correct descriptor flags', () => {
  assert.equal(run('var n = 0; var o = {get x() { n++; return 3; }}; var d = Object.getOwnPropertyDescriptor(o,"x"); n === 0 && d.enumerable && d.configurable && !("value" in d) && d.get.length === 0 && d.get.name === "get x";'), true);
  assert.equal(run('var o = {set x(v) {}}; var d = Object.getOwnPropertyDescriptor(o,"x"); d.set.length === 1 && d.set.name === "set x" && d.get === undefined;'), true);
  assert.equal(run('var o = {get:3,set:4,get "named key"() { return 5; }, get 7() { return 6; },}; o.get + o.set + o["named key"] + o[7];'), 18);
});

test('getters/setters merge by key and use the actual receiver including inherited access', () => {
  assert.equal(run('var p = {get x() { return this.backing; }, set x(v) { this.backing = v; }}; var o = Object.create(p); o.x = 9; o.x === 9 && !p.hasOwnProperty("backing") && !o.hasOwnProperty("x");'), true);
  assert.equal(run('var stored = 0; var o = {set x(v) { stored = v; }, get x() { return stored + 1; }}; var result = o.x = 4; result === 4 && o.x === 5;'), true);
});

test('duplicate getter/data definitions preserve replacement semantics and insertion order', () => {
  assert.equal(run('var stored = 0; var o = {get x() { return 1; }, set x(v) { stored = v; }, get x() { return 3; }}; o.x = 8; o.x === 3 && stored === 8;'), true);
  assert.equal(run('var o = {get x() { return 1; }, x:4}; var d = Object.getOwnPropertyDescriptor(o,"x"); d.value === 4 && d.writable && !("get" in d);'), true);
  assert.equal(run('var o = {x:4,get x() { return 5; }}; var d = Object.getOwnPropertyDescriptor(o,"x"); d.get !== undefined && d.set === undefined && !("value" in d);'), true);
  assert.equal(run('var o = {a:1,get x() { return 1; },b:2,set x(v) {}}; Object.keys(o).join();'), 'a,x,b');
});

test('literal accessor bodies are interpreted closures and propagate exceptions', () => {
  assert.equal(run('function make(n) { return {get x() { return n; }, set x(v) { n = v; }}; } var o = make(3); o.x = 7; o.x;'), 7);
  assert.equal(run('var o = {get x() { throw new Error("getter"); }}; try { o.x; } catch (e) { e.message; }'), 'getter');
  assert.equal(run('var o = {set x(v) { throw v; }}; try { o.x = 9; } catch (e) { e; }'), 9);
});

test('accessor functions are callable through owned Function but are not constructors', () => {
  assert.equal(run('var o = {get x() { return this.n; }}; var getter = Object.getOwnPropertyDescriptor(o,"x").get; getter.call({n:8});'), 8);
  assert.equal(run('var o = {get x() {}}; var getter = Object.getOwnPropertyDescriptor(o,"x").get; !Object.hasOwn(getter,"prototype") && getter instanceof Function;'), true);
  assert.throws(() => run('var o = {get x() {}}; var getter = Object.getOwnPropertyDescriptor(o,"x").get; new getter();'), /constructor/);
});

test('accessor arity and grammar reject invalid source before evaluation', () => {
  for (const source of [
    '({get x(a) {}});', '({set x() {}});', '({set x(a,b) {}});',
    '({get x() 3});', '({get () {}});', 'while (false) { var o = {get x() { break; }}; }',
    '({set x(v) { let v; }});',
  ]) assert.throws(() => parseJavaScript(source), SyntaxError, source);
});

test('accessor execution obeys the runtime step budget', () => {
  assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run('var o = {get x() { while (true) {} }}; o.x;'), /step limit/);
});
