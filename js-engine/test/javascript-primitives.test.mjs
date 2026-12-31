import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
import { Browser } from '../src/browser.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('String/Number/Boolean calls convert primitives and interpreted objects', () => {
  assert.equal(run('String() + ":" + String(undefined) + ":" + String(null);'), ':undefined:null');
  assert.equal(run('Number() === 0 && Number("12") === 12 && Number.isNaN(Number(undefined));'), true);
  assert.equal(run('Boolean({}) && !Boolean(0) && !Boolean("");'), true);
  assert.equal(run('String({toString: function () { return "owned"; }});'), 'owned');
  assert.equal(run('Number({valueOf: function () { return 8; }});'), 8);
});

test('boxed values carry owned internal slots and constructor/prototype identity', () => {
  assert.equal(run('var s = new String("hi"); s instanceof String && s.valueOf() === "hi" && typeof s === "object";'), true);
  assert.equal(run('var n = new Number(7); n instanceof Number && n.valueOf() === 7 && n + 2 === 9;'), true);
  assert.equal(run('var b = new Boolean(false); b instanceof Boolean && b.valueOf() === false && !!b;'), true);
  assert.equal(run('String.prototype.valueOf() === "" && Number.prototype.valueOf() === 0 && Boolean.prototype.valueOf() === false;'), true);
  assert.equal(run('"x".constructor === String && (3).constructor === Number && true.constructor === Boolean;'), true);
  assert.throws(() => run('Number.prototype.valueOf.call({});'), /number receiver/);
  assert.throws(() => run('String.prototype.toString.call(3);'), /string receiver/);
});

test('string exotic own properties use readonly UTF-16 indices and length', () => {
  assert.equal(run('var s = Object("abc"); s[1] === "b" && s.length === 3 && Object.keys(s).join() === "0,1,2";'), true);
  assert.equal(run('var d = Object.getOwnPropertyDescriptor("abc","0"); d.value === "a" && d.enumerable && !d.writable && !d.configurable;'), true);
  assert.throws(() => run('"abc"[0] = "x";'), /primitive/);
  assert.throws(() => run('var s = new String("abc"); s[0] = "x";'), /not writable/);
  assert.equal(run('Object.getPrototypeOf("x") === String.prototype && Object.getPrototypeOf(3) === Number.prototype;'), true);
});

test('primitive methods resolve only owned prototypes and preserve getter/setter receivers', () => {
  assert.equal(run('Object.defineProperty(Number.prototype,"read",{get: function () { return this === 3; }}); (3).read;'), true);
  assert.equal(run('var n = 0; Object.defineProperty(Number.prototype,"write",{set: function (v) { n = v + this; }}); (3).write = 4; n;'), 7);
  assert.equal(run('Object.getPrototypeOf("abc".replace) === Function.prototype && "abc".replace === String.prototype.replace;'), true);
  assert.equal(run('"x".charAt.constructor === Function;'), true);
});

test('String methods return owned arrays and apply argument conversions', () => {
  assert.equal(run('"abcdef".slice(1,-1).substring(1,3);'), 'cd');
  assert.equal(run('" a,B ".trim().toLowerCase().split(",").join("|");'), 'a|b');
  assert.equal(run('Array.isArray("a,b".split(","));'), true);
  assert.equal(run('"abc".charAt({valueOf: function () { return 1; }});'), 'b');
  assert.equal(run('"abc".charCodeAt(0);'), 97);
  assert.equal(run('"abc".indexOf("b") === 1 && "abc".includes("b") && "abc".startsWith("a") && "abc".endsWith("c");'), true);
  assert.equal(run('String.fromCharCode(65,66) + String.fromCodePoint(67);'), 'ABC');
  assert.equal(run('String.prototype.charAt.call(123,1);'), '2');
  assert.throws(() => run('String.prototype.trim.call(null);'), /receiver/);
});

test('number/boolean methods validate brands and support formatting/static predicates', () => {
  assert.equal(run('(15).toString(16);'), 'f');
  assert.equal(run('(1.25).toFixed(1);'), '1.3');
  assert.equal(run('false.toString();'), 'false');
  assert.equal(run('Number.isNaN(NaN) && !Number.isNaN("bad") && Number.isInteger(3) && !Number.isFinite(Infinity);'), true);
  assert.equal(run('Number.MAX_SAFE_INTEGER;'), 9007199254740991);
  assert.throws(() => run('(3).toString(1);'), RangeError);
});

test('Object/Array boxing integration follows own string index descriptors', () => {
  assert.equal(run('Object.keys("ab").join();'), '0,1');
  assert.equal(run('Object.assign({},"ab")[1];'), 'b');
  assert.equal(run('Object.hasOwn("abc","1");'), true);
  assert.equal(run('Array.prototype.slice.call("abc",1).join();'), 'b,c');
  assert.equal(run('Object.prototype.toString.call(new Number(3));'), '[object Number]');
  assert.equal(run('Object.prototype.toString.call("a");'), '[object String]');
  assert.equal(run('Object.setPrototypeOf(3,null);'), 3);
  assert.equal(run('Object.keys(Object.create(null,3)).length;'), 0);
  assert.throws(() => run('Object.keys(null);'), /null or undefined/);
});

test('Browser page globals use owned primitive constructors', () => {
  const browser = new Browser().loadHTML('<html><body><script>var value = String({toString: function () { return "owned"; }});</script></body></html>');
  assert.equal(browser.evaluate('value;'), 'owned');
  assert.equal(browser.evaluate('window.String === String && String.constructor === Function;'), true);
});

test('eager string boxing honors the runtime budget', () => {
  const runtime = new JavaScriptRuntime({ long: 'x'.repeat(2000) }, { maxSteps: 1000 });
  assert.throws(() => runtime.run('Object(long);'), /step limit/);
});
