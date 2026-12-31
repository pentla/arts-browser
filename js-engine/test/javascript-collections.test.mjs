import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
import { Browser } from '../src/browser.mjs';
const run = source => new JavaScriptRuntime().run(source);

test('Map uses SameValueZero and key identity without coercion, and preserves update order', () => {
  assert.equal(run('var m=new Map(), a={toString:function(){throw 1;}}, b={}; m.set(a,1).set(b,2).set(NaN,3).set(-0,4).set(+0,5);m.size===4 && m.get(a)===1 && m.get(b)===2 && m.get(NaN)===3 && m.get(0)===5;'), true);
  assert.equal(run('var m=new Map([["a",1],["b",2],["a",3]]);var it=m.entries();it.next().value.join(":")+","+it.next().value.join(":");'), 'a:3,b:2');
  assert.equal(run('var m=new Map([["a",undefined]]);m.has("a") && m.get("a")===undefined && !m.has("b") && m.delete("a") && !m.delete("a") && m.size===0;'), true);
  assert.equal(run('var s=Symbol("key"),m=new Map();m.set(s,3);m.get(s)===3 && !m.has(Symbol("key"));'), true);
  assert.equal(run('new Map([[-0,1]]).keys().next().value;'), 0);
});

test('Set canonicalizes zero, supports string iteration and its key/value aliases', () => {
  assert.equal(run('var s=new Set([NaN,NaN,-0,+0,1,"1"]);s.size===4 && s.has(NaN) && s.has(0) && s.add(2)===s && s.delete(1) && !s.delete(1);'), true);
  assert.equal(run('var s=new Set("😀😀x");s.size===2 && s.values().next().value==="😀" && s.has("x");'), true);
  assert.equal(run('Set.prototype.keys===Set.prototype.values && Set.prototype.values===Set.prototype[Symbol.iterator] && Map.prototype.entries===Map.prototype[Symbol.iterator];'), true);
  assert.equal(run('var o={},s=new Set([o]);var e=s.entries().next().value;e[0]===o && e[1]===o;'), true);
});

test('collection iterators observe live deletion/clear/re-add and remain done after exhaustion', () => {
  assert.equal(run('var m=new Map([["a",1],["b",2]]),it=m.keys();var a=it.next().value;m.delete("b");m.set("c",3);var c=it.next().value;var done=it.next().done;m.set("d",4);a==="a" && c==="c" && done && it.next().done;'), true);
  assert.equal(run('var s=new Set([1,2]),it=s.values();it.next();s.clear();s.add(3);it.next().value===3 && it.next().done;'), true);
  assert.equal(run('var m=new Map([["a",1],["b",2]]),it=m.values();it.next();m.set("b",9);it.next().value;'), 9);
  assert.equal(run('var s=new Set([1,2]);s.delete(1);s.add(1);var it=s.values();it.next().value*10+it.next().value;'), 21);
});

test('forEach sees live mutation and interpreted callback this/arguments', () => {
  assert.equal(run('var m=new Map([["a",1],["b",2]]),log="",ctx={};m.forEach(function(v,k,self){if(this!==ctx || self!==m)throw 1;log+=k+v;if(k==="a"){m.delete("b");m.set("c",3);}},ctx);log;'), 'a1c3');
  assert.equal(run('var s=new Set([1,2]),log="";s.forEach(function(v,k,self){if(v!==k || self!==s)throw 1;log+=v;if(v===1){s.clear();s.add(3);}});log;'), '13');
});

test('constructors consume owned iterables, copy collections and obtain adder/next only once', () => {
  assert.equal(run('var a=new Map([["a",1]]),b=new Map(a);b!==a && b.get("a")===1 && new Set(a.keys()).has("a");'), true);
  assert.equal(run('var gets=0,nexts=0,adds=0,n=0;var orig=Map.prototype.set;Object.defineProperty(Map.prototype,"set",{get:function(){adds++;return orig;}});var source={};source[Symbol.iterator]=function(){return {get next(){gets++;return function(){nexts++;return n++===0 ? {done:false,value:["x",9]} : {done:true};};}};};var m=new Map(source);m.get("x")===9 && gets===1 && adds===1 && nexts===2;'), true);
  assert.equal(run('new Map(null).size===0 && new Set(undefined).size===0;'), true);
});

test('constructor closes iterators on entry/adder errors and preserves original thrown completion', () => {
  assert.equal(run('var closed=0,source={};source[Symbol.iterator]=function(){return {next:function(){return {done:false,value:1};},return:function(){closed++;return {};}};};try{new Map(source);}catch(e){}closed;'), 1);
  assert.equal(run('var marker={},closed=0;Set.prototype.add=function(){throw marker;};var source={};source[Symbol.iterator]=function(){return {next:function(){return {value:1,done:false};},get return(){closed++;throw 2;}};};try{new Set(source);}catch(e){e===marker && closed===1;}'), true);
});

test('Array/String iterators are owned, dynamic, self-iterable and preserve code points/holes', () => {
  assert.equal(run('var a=[1,,3],it=a.values();it.next().value===1 && it.next().value===undefined && (a.push(4),it.next().value===3) && it.next().value===4 && it.next().done;'), true);
  assert.equal(run('var a=[1,2],it=a.keys();a.length=0;it.next().done && (a.push(3),it.next().done);'), true);
  assert.equal(run('var it="😀x"[Symbol.iterator]();it[Symbol.iterator]()===it && it.next().value==="😀" && it.next().value==="x" && it.next().done;'), true);
  assert.equal(run('var it=[7].entries();var r=it.next();Object.getPrototypeOf(r)===Object.prototype && Array.isArray(r.value) && r.value[0]===0 && r.value[1]===7;'), true);
});

test('brand/descriptors/new/iterability failures reject and infinite mutation consumes the budget', () => {
  assert.equal(run('var m=new Map(),s=new Set();m instanceof Map && s instanceof Set && Object.prototype.toString.call(m)==="[object Map]" && Object.prototype.toString.call(s)==="[object Set]" && Map[Symbol.species]===Map && !Object.getOwnPropertyDescriptor(Map.prototype,"size").enumerable;'), true);
  for(const source of ['Map();','Set();','Map.prototype.get.call({},1);','Set.prototype.add.call(new Map(),1);','new Map([1]);','new Set({length:1,0:1});','new Map().size=3;','var it=[].values();it.next.call({});']) assert.throws(()=>run(source),TypeError,source);
  for(const source of ['var s=new Set([1]);s.forEach(function(v){s.delete(v);s.add(v);});','var o={};o[Symbol.iterator]=function(){return {next:function(){return {value:1,done:false};}};};new Set(o);']) assert.throws(()=>new JavaScriptRuntime({}, {maxSteps:1000}).run(source),/step limit/);
});

test('Browser exposes owned collections and DOM callbacks can mutate them', () => {
  const b=new Browser().loadHTML('<button id="b">0</button><script>var m=new Map();document.getElementById("b").addEventListener("click",function(){m.set("n",(m.get("n") || 0)+1);document.getElementById("b").textContent=m.get("n");});</script>');
  assert.equal(b.evaluate('window.Map===Map && window.Set===Set;'),true);
  for(let i=1;i<=3;i++){b.click('#b');assert.equal(b.document.getElementById('b').textContent,String(i));}
});
