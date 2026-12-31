import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
import { getData } from '../src/values.mjs';
const run = source => new JavaScriptRuntime().run(source);
const items = array => Array.from({length:getData(array, 'length')}, (_value, i) => getData(array, String(i)));

test('literal String split handles empty/undefined separators, bounds and owned arrays', () => {
  for (const text of ['', 'a,b,,c,', '😀a']) for (const separator of [undefined, '', ',', 'x', null]) for (const limit of [undefined, 0, 1, 3, -1, 2.9, 4294967296]) {
    const source = `${JSON.stringify(text)}.split(${separator === undefined ? 'undefined' : JSON.stringify(separator)},${limit === undefined ? 'undefined' : String(limit)});`;
    assert.deepEqual(items(run(source)), text.split(separator, limit), source);
  }
  assert.equal(run('Array.isArray("a,b".split(","));'), true);
});

test('regexp split matches independent host oracle for captures, empty matches and sticky/global flags', () => {
  for (const pattern of [',', '(,)', '(a)|(b)', 'a*', '(a*)', '(?:)', '[ab]', '$', '^']) for (const flags of ['', 'g', 'y']) for (const text of ['', 'a,b,,', 'aba', '😀a']) for (const limit of [undefined, 0, 1, 3]) {
    const source = `${JSON.stringify(text)}.split(new RegExp(${JSON.stringify(pattern)},${JSON.stringify(flags)}),${limit === undefined ? 'undefined' : limit});`;
    assert.deepEqual(items(run(source)), text.split(new RegExp(pattern, flags), limit), source);
  }
});

test('split clones the matcher, preserves original lastIndex and ignores original exec overrides', () => {
  assert.equal(run('var r = /,/g; r.lastIndex=7; r.exec=function(){throw 1;}; "a,b".split(r).join("|") + ":" + r.lastIndex;'), 'a|b:7');
  assert.equal(run('var r = /,/; Object.freeze(r); "a,b".split(r).join("|");'), 'a|b');
  assert.equal(run('RegExp[Symbol.species] === RegExp && String.prototype.split.length === 2 && RegExp.prototype[Symbol.split].length === 2;'), true);
  assert.equal(run('var r = /,/; r.constructor={}; r.constructor[Symbol.species]=null; "a,b".split(r).join("|");'), 'a|b');
});

test('String split hooks receive raw receiver and limit before any conversion', () => {
  assert.equal(run('var log="", text={toString:function(){log+="S";return "a";}}, limit={valueOf:function(){log+="L";return 0;}}; var p={}; Object.defineProperty(p,Symbol.split,{get:function(){log+="G";return function(s,n){return s===text && n===limit && this===p ? 7 : 0;};}}); String.prototype.split.call(text,p,limit) + ":" + log;'), '7:G');
  assert.equal(run('var log=""; var s={toString:function(){log+="S";return "abc";}}, p={toString:function(){log+="P";return ",";}}, limit={valueOf:function(){log+="L";return 0;}}; String.prototype.split.call(s,p,limit); log;'), 'SLP');
  assert.equal(run('var p={toString:function(){return ",";}}; p[Symbol.split]=null; "a,b".split(p).join("|");'), 'a|b');
});

test('owned species constructors receive original matcher and sticky flags; captures stay raw', () => {
  assert.equal(run('var capture={}, r=/,/g, received=false; r.lastIndex=9; function C(pattern,flags){received=pattern===r && flags==="gy"; return {lastIndex:0,exec:function(s){if(this.lastIndex!==1)return null;this.lastIndex=2;return {length:2,1:capture};}};} r.constructor={};r.constructor[Symbol.species]=C; var a="a,b".split(r); received && a.length===3 && a[0]==="a" && a[1]===capture && a[2]==="b" && r.lastIndex===9;'), true);
  assert.equal(run('var log=""; function C(r,f){return {lastIndex:0,exec:function(s){log+=this.lastIndex;return null;}};} var r={flags:"u",constructor:{}};r.constructor[Symbol.species]=C; RegExp.prototype[Symbol.split].call(r,"😀x");log;'), '02');
});

test('species and flag access precede clone construction and limit conversion even for zero limit', () => {
  assert.equal(run('var log=""; function C(r,f){log+="N";return {exec:function(){throw 1;}};} var c={};Object.defineProperty(c,Symbol.species,{get:function(){log+="P";return C;}});var r={get constructor(){log+="C";return c;},get flags(){log+="F";return "";}}; RegExp.prototype[Symbol.split].call(r,{toString:function(){log+="S";return "a";}},{valueOf:function(){log+="L";return 0;}});log;'), 'SCPFNL');
});

test('split captures include unmatched undefined and obey limits inside capture insertion', () => {
  assert.deepEqual(items(run('"ab".split(/(a)|(b)/);')), ['', 'a', undefined, '', undefined, 'b', '']);
  assert.deepEqual(items(run('"ab".split(/(a)|(b)/,3);')), ['', 'a', undefined]);
  assert.deepEqual(items(run('"".split(/(?:)/);')), []);
  assert.deepEqual(items(run('"".split(/x/);')), ['']);
  assert.deepEqual(items(run('"😀".split(/(?:)/);')), ['\ud83d', '\ude00']);
});

test('bad hooks/species/receivers and unbounded capture insertion fail explicitly', () => {
  for (const source of [
    'var p={};p[Symbol.split]=1;"a".split(p);',
    'String.prototype.split.call(null,",");',
    'RegExp.prototype[Symbol.split].call(1,"a");',
    'var r=/a/;r.constructor=null;"a".split(r);',
    'var r=/a/;r.constructor={};r.constructor[Symbol.species]=Symbol;"a".split(r);',
  ]) assert.throws(() => run(source), TypeError, source);
  const source = 'function C(){return {lastIndex:0,exec:function(){this.lastIndex=1;return {length:1000000000};}};}var r=/a/;r.constructor={};r.constructor[Symbol.species]=C;try {"ab".split(r);} catch(e) {}';
  assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run(source), /step limit/);
});
