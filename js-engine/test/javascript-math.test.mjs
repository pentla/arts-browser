import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JavaScriptRuntime} from '../src/javascript.mjs';
const run=s=>new JavaScriptRuntime().run(s);
test('owned Math exposes numeric primitives with arity, constants and special-number behavior',()=>{
 assert.equal(run('Math.floor(2.9)===2 && Math.pow(2,5)===32 && Math.imul(4294967295,2)===-2 && Math.clz32(1)===31 && Math.hypot(3,4)===5 && Math.max()===-Infinity && Number.isNaN(Math.min(1,NaN)) && Object.is(Math.round(-0.1),-0);'),true);
 assert.equal(run('Object.getPrototypeOf(Math)===Object.prototype && Object.getPrototypeOf(Math.floor)===Function.prototype && Math.pow.length===2 && Math.abs.length===1 && Object.prototype.toString.call(Math)==="[object Math]" && !Object.getOwnPropertyDescriptor(Math,"PI").writable;'),true);
 assert.throws(()=>run('Math.PI=0;'),TypeError);
});
test('Math coercion preserves argument order and ignores unused extra arguments',()=>{
 assert.equal(run('var log="";var a={valueOf:function(){log+="A";return NaN;}},b={valueOf:function(){log+="B";return 2;}};Math.max(a,b);log;'),'AB');
 assert.equal(run('Math.abs(-2,{valueOf:function(){throw 1;}});'),2);
 assert.throws(()=>new JavaScriptRuntime({}, {maxSteps:1000}).run('try{while(true){Math.floor(1);}}catch(e){}'),/step limit/);
});
test('random reads a supplied primitive provider once and rejects invalid providers',()=>{
 let calls=0;const r=new JavaScriptRuntime({}, {random:()=>{calls++;return 0.25;}});
 assert.equal(r.run('Math.random({valueOf:function(){throw 1;}});'),0.25);assert.equal(calls,1);
 for(const value of [NaN,1,-1,'0']) assert.throws(()=>new JavaScriptRuntime({}, {random:()=>value}).run('Math.random();'),/Random provider/);
});
