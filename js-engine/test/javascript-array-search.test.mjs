import {test} from 'node:test';import assert from 'node:assert/strict';import {JavaScriptRuntime} from '../src/javascript.mjs';
const run=s=>new JavaScriptRuntime().run(s);
test('array searches use strict identity and skip holes while observing inherited indexes',()=>{
 assert.equal(run('var o={},a=[o,NaN,0,,undefined,o];a.indexOf(o)===0 && a.lastIndexOf(o)===5 && a.indexOf(NaN)===-1 && a.indexOf(-0)===2 && a.indexOf(undefined)===4;'),true);
 assert.equal(run('Array.prototype[0]=7;Array(1).indexOf(7);'),0);
});
test('fromIndex conversion and defaults match independent host searches',()=>{
 for(const value of [undefined,-Infinity,-9,-2,0,1.8,Infinity,NaN])for(const method of ['indexOf','lastIndexOf']) {
 const expression=value===undefined ? 'undefined' : String(value);assert.equal(run(`[1,2,1].${method}(1,${expression});`),[1,2,1][method](1,value));
 }
 assert.equal(run('[1,2,1].lastIndexOf(1);'),2);
});
test('searches snapshot length, preserve getter order and honor fatal budget',()=>{
 assert.equal(run('var size=2,o={get length(){return size;},get 0(){size=0;return 1;},1:2};Array.prototype.indexOf.call(o,2);'),1);
 assert.throws(()=>new JavaScriptRuntime({}, {maxSteps:1000}).run('try{Array.prototype.indexOf.call({length:1000000},1);}catch(e){}'),/step limit/);
});
