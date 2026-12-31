import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('string replace handles first literal match, no match, empty search and substitution tokens', () => {
  for (const [text, search, replacement] of [
    ['aba','a','x'], ['abc','z','x'], ['abc','','x'], ['', '', 'x'],
    ['abc','b', "$$:$&:$`:$':$1:$<x>"], ['abc', 'b', '$0:$00:$01:$99:$'],
    ['undefined', undefined, 'x'], ['null', null, 'x'], ['aaaa','aa','$$&'],
  ]) {
    const source = `${JSON.stringify(text)}.replace(${search === undefined ? 'undefined' : JSON.stringify(search)},${JSON.stringify(replacement)});`;
    assert.equal(run(source), text.replace(search, replacement), source);
  }
  assert.equal(run('"aba".replace("a",function(m,pos,s){return this === undefined && m === "a" && pos === 0 && s === "aba" ? "ok" : "bad";});'), 'okba');
  assert.equal(run('"xundefined".replace(undefined);'), 'xundefined');
});

test('regexp replace substitutions match an independent host oracle across captures and global flags', () => {
  const patterns = ['(a)|(b)', '(a)(b)?', '(?:)', '(a*)', 'a+', '[ab]'];
  const inputs = ['', 'ab', 'baab', '😀a'];
  const replacements = ['X', '$$', '$&', "$`-$'", '$1/$2/$3', '$01/$10/$20/$00/$99'];
  for (const pattern of patterns) for (const flags of ['', 'g']) for (const text of inputs) for (const replacement of replacements) {
    const source = `${JSON.stringify(text)}.replace(new RegExp(${JSON.stringify(pattern)},${JSON.stringify(flags)}),${JSON.stringify(replacement)});`;
    assert.equal(run(source), text.replace(new RegExp(pattern, flags), replacement), source);
  }
});

test('replace callbacks receive captures, position and input after all matches have been collected', () => {
  assert.equal(run('var log = "", n = 0; var r = {flags:"g",exec:function(){log += "E"; if(n === 2)return null; return {0:"a",1:undefined,length:2,index:n++};}}; var s = RegExp.prototype[Symbol.replace].call(r,"aa",function(m,c,pos,text){log += "C";return c === undefined && text === "aa" && this === undefined ? pos : "bad";}); s + ":" + log;'), '01:EEECC');
  assert.equal(run('var r = /(a)|(b)/g; "ab".replace(r,function(m,a,b,pos,s){return a === undefined ? "B" + pos : "A" + pos;});'), 'A0B1');
  assert.equal(run('var r = /a/g; var s = "aa".replace(r,function(){ r.lastIndex = 99; return "x";}); s + ":" + r.lastIndex;'), 'xx:99');
  assert.equal(run('"aba".replace(/a/g,function(){return {toString:function(){return "X";}};});'), 'XbX');
});

test('Symbol.replace dispatch preserves raw receiver/replacement before string conversion', () => {
  assert.equal(run('var log = "", text = {toString:function(){log += "S";return "a";}}, value = {}; var p = {}; Object.defineProperty(p,Symbol.replace,{get:function(){log += "G";return function(s,r){return this === p && s === text && r === value ? 7 : 0;};}}); String.prototype.replace.call(text,p,value) + ":" + log;'), '7:G');
  assert.equal(run('var log = ""; var s = {toString:function(){log += "S";return "a";}}, p = {toString:function(){log += "P";return "z";}}, r = {toString:function(){log += "R";return "x";}}; String.prototype.replace.call(s,p,r); log;'), 'SPR');
  assert.equal(run('var log = ""; var r = {get flags(){log += "F";return "";},exec:function(){log += "E";return null;}}; RegExp.prototype[Symbol.replace].call(r,{toString:function(){log += "S";return "a";}},{toString:function(){log += "R";return "x";}}); log;'), 'SRFE');
  assert.equal(run('String.prototype.replace.length + ":" + RegExp.prototype[Symbol.replace].length;'), '2:2');
});

test('generic exec results support named substitution and raw groups as callback arguments', () => {
  assert.equal(run('var r = {flags:"",exec:function(){return {0:"b",length:1,index:1,groups:{name:"N"}};}}; RegExp.prototype[Symbol.replace].call(r,"abc","$<name>:$<missing>:$<");'), 'aN::$<c');
  assert.equal(run('var g = {name:"N"}; var r = {flags:"",exec:function(){return {0:"b",1:undefined,length:2,index:1,groups:g};}}; RegExp.prototype[Symbol.replace].call(r,"abc",function(m,c,p,s,groups){return c === undefined && p === 1 && s === "abc" && groups === g ? "X" : "bad";});'), 'aXc');
  assert.equal(run('var r = {flags:"",exec:function(){return {0:"a",length:1,index:0,groups:3};}}; RegExp.prototype[Symbol.replace].call(r,"a",function(m,p,s,g){return g;});'), '3');
  assert.equal(run('var r = {flags:"",exec:function(){return {0:"a",length:1,index:0,groups:{get x(){return {toString:function(){return "X";}};}}};}}; RegExp.prototype[Symbol.replace].call(r,"a","$<x>");'), 'X');
});

test('custom overlapping results still call the replacer but do not insert duplicate text', () => {
  assert.equal(run('var n = 0, log = ""; var r = {flags:"g",exec:function(){if(n === 2)return null;return {0:"b",length:1,index:n++ === 0 ? 1 : 0};}}; RegExp.prototype[Symbol.replace].call(r,"abc",function(m,p){log += p;return "X";}) + ":" + log;'), 'aXc:10');
  assert.equal(run('var r = {flags:"",exec:function(){return {0:"a",length:1,index:Infinity};}}; RegExp.prototype[Symbol.replace].call(r,"abc","X");'), 'abcX');
  assert.equal(run('var r = {flags:"",exec:function(){return {0:"a",length:1,index:-5};}}; RegExp.prototype[Symbol.replace].call(r,"abc","X");'), 'Xbc');
});

test('global empty match advances and lastIndex uses builtin matcher semantics', () => {
  assert.equal(run('var r = /(?:)/g; r.lastIndex=5; var s = "ab".replace(r,"-"); s + ":" + r.lastIndex;'), '-a-b-:0');
  assert.equal(run('var r = /a/; r.lastIndex=9; "a".replace(r,"x"); r.lastIndex;'), 9);
  assert.equal(run('var r = /a/y; r.lastIndex=1; "baa".replace(r,"x") + ":" + r.lastIndex;'), 'bxa:2');
  assert.equal(run('var r = {flags:"gu",exec:function(s){if(this.lastIndex>s.length)return null;return {0:"",length:1,index:this.lastIndex};}}; RegExp.prototype[Symbol.replace].call(r,"😀","-");'), '-😀-');
});

test('invalid hooks/groups and resource exhaustion fail in the owned execution system', () => {
  for (const source of [
    'var p = {}; p[Symbol.replace] = 1; "a".replace(p,"x");',
    'String.prototype.replace.call(undefined,/a/,"x");',
    'RegExp.prototype[Symbol.replace].call(1,"a","x");',
    'var r = /a/g; Object.freeze(r); "a".replace(r,"x");',
    'var r = {flags:"",exec:function(){return {0:"a",length:1,index:0,groups:null};}}; RegExp.prototype[Symbol.replace].call(r,"a","x");',
  ]) assert.throws(() => run(source), TypeError, source);
  for (const source of [
    'var r = {flags:"g",exec:function(){return {0:"a"};}}; RegExp.prototype[Symbol.replace].call(r,"a","x");',
    'var r = {flags:"",exec:function(){return {0:"a",length:1000000000,index:0};}}; RegExp.prototype[Symbol.replace].call(r,"a","x");',
  ]) assert.throws(() => new JavaScriptRuntime({}, {maxSteps:1000}).run('try {' + source + '} catch(e) {}'), /step limit/);
});
