import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('String match/search use owned regex creation and return captures or first index', () => {
  assert.equal(run('var m = "xbc".match(/(a)|(bc)/); Array.isArray(m) && m[0] === "bc" && m[1] === undefined && m[2] === "bc" && m.index === 1 && m.input === "xbc";'), true);
  assert.equal(run('"ababa".match(/a/g).join(",");'), 'a,a,a');
  assert.equal(run('"xb".match("(b)")[1];'), 'b');
  assert.equal(run('"abc".match()[0];'), '');
  assert.equal(run('"abc".match(/z/g);'), null);
  assert.equal(run('"abc".search(/b/g);'), 1);
  assert.equal(run('"abc".search("z");'), -1);
  assert.equal(run('"abc".search();'), 0);
});

test('global match resets lastIndex, omits captures and advances empty matches by UTF-16 units', () => {
  assert.equal(run('var r = /(a)/g; r.lastIndex = 99; var m = "aba".match(r); m.length === 2 && m[0] === "a" && m[1] === "a" && m.index === undefined && r.lastIndex === 0;'), true);
  assert.equal(run('"ab".match(/(?:)/g).length;'), 3);
  assert.equal(run('"😀".match(/(?:)/g).length;'), 3);
  assert.equal(run('"".match(/(?:)/g).length;'), 1);
  assert.equal(run('var r = /a/; r.lastIndex = 99; "a".match(r); r.lastIndex;'), 99);
});

test('symbol hooks run before receiver string conversion and retain original receiver/arguments', () => {
  assert.equal(run('var log = "", text = {toString:function(){log += "S"; return "a";}}; var p = {}; Object.defineProperty(p,Symbol.match,{get:function(){log += "G"; return function(value){return this === p && value === text ? 7 : 0;};}}); String.prototype.match.call(text,p) + ":" + log;'), '7:G');
  assert.equal(run('var p = {}; p[Symbol.search] = function(value){return this === p && value === "abc" ? "custom" : "bad";}; "abc".search(p);'), 'custom');
  assert.equal(run('var log = ""; var text = {toString:function(){log += "S";return "a";}}; var pattern = {toString:function(){log += "P";return "a";}}; String.prototype.match.call(text,pattern); log;'), 'SP');
  assert.equal(run('var p = {toString:function(){return "b";}}; p[Symbol.match] = null; "abc".match(p)[0];'), 'b');
  assert.equal(run('var d = Object.getOwnPropertyDescriptor(RegExp.prototype,Symbol.match); !d.enumerable && d.writable && d.configurable && d.value.length === 1;'), true);
});

test('generic match uses overridden exec, flag getters and Unicode-aware empty advancement', () => {
  assert.equal(run('var log = "", n = 0; var p = {get flags(){log += "F";return "g";},exec:function(s){log += "E"; if(n++ === 2) return null;return {0:"x"};}}; var a = RegExp.prototype[Symbol.match].call(p,"hi"); a.join("") + ":" + log;'), 'xx:FEEE');
  assert.equal(run('var p = {flags:"gu",exec:function(s){if(this.lastIndex > s.length)return null;return {0:""};}}; RegExp.prototype[Symbol.match].call(p,"😀").length + ":" + p.lastIndex;'), '2:3');
  assert.equal(run('var p = {flags:"g",exec:function(s){if(this.lastIndex > s.length)return null;return {0:""};}}; RegExp.prototype[Symbol.match].call(p,"😀").length;'), 3);
  assert.equal(run('var result = {}; var p = {flags:"",exec:function(s){return result;}}; RegExp.prototype[Symbol.match].call(p,"hi") === result;'), true);
  assert.equal(run('var p = {flags:"g",exec:function(){return null;}}; RegExp.prototype[Symbol.match].call(p,"hi") === null && p.lastIndex === 0;'), true);
});

test('search restores raw lastIndex by SameValue on normal completion, including negative zero', () => {
  assert.equal(run('var r = /a/g; r.lastIndex = 2; var index = "ba".search(r); index === 1 && r.lastIndex === 2;'), true);
  assert.equal(run('var old = {valueOf:function(){throw 1;}}; var r = /a/y; r.lastIndex = old; var n = "ba".search(r); n === -1 && r.lastIndex === old;'), true);
  assert.equal(run('var r = /a/; r.lastIndex = -0; "a".search(r); Object.is(r.lastIndex,-0);'), true);
  assert.equal(run('var r = /a/; r.lastIndex = NaN; "a".search(r); Object.is(r.lastIndex,NaN);'), true);
  assert.equal(run('var result = {index:"custom"}; var p = {lastIndex:3,exec:function(){this.lastIndex = 7;return result;}}; RegExp.prototype[Symbol.search].call(p,"abc") + ":" + p.lastIndex;'), 'custom:3');
  assert.equal(run('var p = {lastIndex:3,exec:function(){this.lastIndex = 7;throw 1;}}; try { RegExp.prototype[Symbol.search].call(p,"abc"); } catch(e) {} p.lastIndex;'), 7);
});

test('search observable getter/setter order includes reading index after lastIndex restoration', () => {
  assert.equal(run('var log = "", index = 2; var p = {get lastIndex(){log += "L";return index;},set lastIndex(v){log += "S" + v;index=v;},exec:function(){log += "E";return {get index(){log += "I";return 1;}};}}; RegExp.prototype[Symbol.search].call(p,"a"); log;'), 'LS0ELS2I');
});

test('includes/startsWith/endsWith respect IsRegExp and Symbol.match overrides', () => {
  for (const name of ['includes', 'startsWith', 'endsWith']) {
    assert.throws(() => run(`"a".${name}(/a/);`), TypeError, name);
    assert.throws(() => run(`var p = {}; p[Symbol.match] = true; "a".${name}(p);`), TypeError, name);
    assert.equal(run(`var r = /a/; r[Symbol.match] = false; "/a/".${name}(r);`), true);
  }
});

test('bad hooks/receivers/exec results and readonly lastIndex reject without host dispatch', () => {
  for (const source of [
    'var p = {}; p[Symbol.match] = 1; "a".match(p);',
    'var p = {}; p[Symbol.search] = {}; "a".search(p);',
    'String.prototype.match.call(null,/a/);',
    'RegExp.prototype[Symbol.match].call(3,"a");',
    'RegExp.prototype[Symbol.search].call(null,"a");',
    'var r = /a/g; Object.freeze(r); "a".match(r);',
    'var p = {flags:"g",exec:function(){return 3;}}; RegExp.prototype[Symbol.match].call(p,"a");',
  ]) assert.throws(() => run(source), TypeError, source);
});

test('unbounded custom exec and zero-length loops consume the fatal runtime budget', () => {
  for (const source of [
    'var p = {flags:"g",exec:function(){return {0:"x"};}}; try { RegExp.prototype[Symbol.match].call(p,"a"); } catch(e) {}',
    'var p = {flags:"g",exec:function(){return {0:""};}}; RegExp.prototype[Symbol.match].call(p,"a");',
  ]) assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run(source), /step limit/);
});
