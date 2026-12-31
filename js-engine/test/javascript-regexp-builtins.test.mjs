import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
import { Browser } from '../src/browser.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('RegExp literals and constructor produce owned objects and fresh evaluations', () => {
  assert.equal(run('var r = /a+/gi; r instanceof RegExp && Object.getPrototypeOf(r) === RegExp.prototype && r.constructor === RegExp;'), true);
  assert.equal(run('function make() { return /a/g; } var a = make(), b = make(); a.lastIndex = 3; a !== b && b.lastIndex === 0;'), true);
  assert.equal(run('var r = /a/g, copy = new RegExp(r); RegExp(r) === r && copy !== r && copy.source === "a" && copy.flags === "g" && copy.lastIndex === 0;'), true);
  assert.equal(run('var r = /a/g; new RegExp(r, "i").flags;'), 'i');
  assert.equal(run('RegExp().source + ":" + new RegExp(undefined).source;'), '(?:):(?:)');
  assert.equal(run('Object.prototype.toString.call(/a/);'), '[object RegExp]');
  assert.equal(run('Object.prototype.toString.call(RegExp.prototype);'), '[object Object]');
});

test('exec returns owned capture arrays with index/input/groups and unmatched captures', () => {
  assert.equal(run('var r = /(a)|(bc)/; var m = r.exec("xbc"); Array.isArray(m) && m.length === 3 && m[0] === "bc" && m[1] === undefined && m[2] === "bc" && m.index === 1 && m.input === "xbc" && m.groups === undefined;'), true);
  assert.equal(run('var m = /a/.exec("ba"); Object.keys(m).join(",");'), '0,index,input,groups');
  assert.equal(run('/(a|b)+c/.exec("zabbc")[1];'), 'b');
  assert.equal(run('/not/.exec("here");'), null);
  assert.equal(run('/undefined/.test();'), true);
});

test('global and sticky lastIndex convert/clamp, advance on success and reset on failure', () => {
  assert.equal(run('var r = /a/g; var a = r.exec("aba"), i = r.lastIndex, b = r.exec("aba"), j = r.lastIndex, c = r.exec("aba"); a.index === 0 && i === 1 && b.index === 2 && j === 3 && c === null && r.lastIndex === 0;'), true);
  assert.equal(run('var r = /a/y; r.lastIndex = 1; r.test("baa") && r.lastIndex === 2 && r.test("baa") && r.lastIndex === 3 && !r.test("baa") && r.lastIndex === 0;'), true);
  assert.equal(run('var r = /a/y; r.lastIndex = 0; !r.test("ba") && r.lastIndex === 0;'), true);
  assert.equal(run('var r = /a/g; r.lastIndex = -4; var a = r.test("a"); r.lastIndex = 1.9; var b = r.exec("baa"); a && b.index === 1 && r.lastIndex === 2;'), true);
  assert.equal(run('var r = /a/g; r.lastIndex = Infinity; !r.test("a") && r.lastIndex === 0;'), true);
  assert.equal(run('var r = /(?:)/g; r.lastIndex = 1; r.exec("a")[0] === "" && r.lastIndex === 1;'), true);
  assert.equal(run('var r = /a/; r.lastIndex = 99; r.exec("a").index === 0 && r.lastIndex === 99;'), true);
});

test('conversion order, overridden exec and IsRegExp hooks run interpreted functions', () => {
  assert.equal(run('var log = ""; var r = /a/; r.lastIndex = {valueOf:function(){log += "L"; return 4;}}; var text = {toString:function(){log += "S"; return "a";}}; r.test(text); log;'), 'SL');
  assert.equal(run('var log = ""; var p = {toString:function(){log += "P"; return "a";}}; var f = {toString:function(){log += "F"; return "i";}}; RegExp(p,f); log;'), 'PF');
  assert.equal(run('var r = /a/; r.exec = function(s){ return s === "yes" ? {} : null; }; r.test("yes") && !r.test("no");'), true);
  assert.equal(run('var o = {exec:function(s){return {0:s};}}; RegExp.prototype.test.call(o,"x");'), true);
  assert.equal(run('var r = /a/; r.exec = 3; r.test("a");'), true);
  assert.equal(run('var o = {source:"b",flags:"i"}; o[Symbol.match] = true; new RegExp(o).test("B");'), true);
  assert.equal(run('var r = /a/g; r[Symbol.match] = false; RegExp(r) !== r && RegExp(r).flags === "g";'), true);
  assert.equal(run('var o = {constructor:RegExp}; o[Symbol.match] = true; RegExp(o) === o;'), true);
  assert.throws(() => run('var r = /a/; r.exec = function(){return true;}; r.test("a");'), /object or null/);
});

test('source/toString/flags getters preserve escaping and generic property access order', () => {
  assert.equal(run('new RegExp("a/b").source;'), 'a\\/b');
  assert.equal(run('new RegExp("[/]").source;'), '[/]');
  assert.equal(run(String.raw`new RegExp("\n").source;`), '\\n');
  assert.equal(run('/a/mi.toString();'), '/a/im');
  assert.equal(run('RegExp.prototype.toString.call({source:"x",flags:"y"});'), '/x/y');
  assert.equal(run('RegExp.prototype.source + ":" + RegExp.prototype.flags + ":" + RegExp.prototype.global;'), '(?:)::undefined');
  assert.equal(run('var log = ""; var o = {get global(){log += "g"; return true;},get ignoreCase(){log += "i";return false;},get multiline(){log += "m"; return true;}}; Object.getOwnPropertyDescriptor(RegExp.prototype,"flags").get.call(o) + ":" + log;'), 'gm:gim');
  assert.equal(run('var r = /a/g; Object.defineProperty(r,"global",{value:false}); r.flags === "" && r.test("a") && r.lastIndex === 1;'), true);
});

test('descriptor and brand errors reject fake RegExp receivers and readonly lastIndex writes', () => {
  assert.equal(run('var d = Object.getOwnPropertyDescriptor(/a/,"lastIndex"); d.writable && !d.enumerable && !d.configurable;'), true);
  assert.equal(run('var r = /a/; Object.defineProperty(r,"lastIndex",{writable:false}); r.test("a");'), true);
  for (const source of [
    'RegExp.prototype.exec.call({},"a");', 'RegExp.prototype.exec.call(RegExp.prototype,"a");',
    'Object.getOwnPropertyDescriptor(RegExp.prototype,"source").get.call({});',
    'var r = /a/g; Object.freeze(r); r.exec("a");',
    'var r = /a/y; Object.freeze(r); r.exec("b");',
    'var r = /a/; r.source = "b";',
  ]) assert.throws(() => run(source), TypeError, source);
  assert.equal(run('try { new RegExp("("); } catch(e) { e instanceof SyntaxError; }'), true);
  for (const source of ['new RegExp("a","gg");','/a/u;','/a/d;','/(?=a)/;']) assert.throws(() => run(source), SyntaxError, source);
});

test('RegExp compilation and matching use the fatal interpreter budget', () => {
  assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run('try { /(a+)+b/.test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"); } catch(e) { 1; }'), /step limit/);
  const pattern = 'a'.repeat(2000);
  assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run('new RegExp("' + pattern + '");'), /step limit/);
});

test('Browser globals expose the owned RegExp and DOM callbacks can execute it', () => {
  const browser = new Browser().loadHTML('<button>ready</button><script>var r = /go/i; document.querySelector("button").addEventListener("click",function(){document.querySelector("button").textContent = r.test("GO") ? "ok" : "bad";});</script>');
  assert.equal(browser.evaluate('window.RegExp === RegExp;'), true);
  browser.click('button');
  assert.equal(browser.document.querySelector('button').textContent, 'ok');
});
