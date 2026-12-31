import {test} from 'node:test';import assert from 'node:assert/strict';import {JavaScriptRuntime} from '../src/javascript.mjs';
const run=s=>new JavaScriptRuntime().run(s);
test('concat copies shallowly and preserves holes and inherited indexes',()=>{
 assert.equal(run('var o={},a=[o,,3],b=a.concat([4],5);b!==a && b.length===5 && b[0]===o && !(1 in b) && b[2]===3 && b[3]===4 && b[4]===5 && a.length===3;'),true);
 assert.equal(run('Array.prototype[0]=9;var a=Array(1).concat([]);Object.hasOwn(a,"0") && a[0]===9;'),true);
 assert.equal(run('Array.prototype.concat.length;'),1);
});
test('isConcatSpreadable controls arrays and array-like objects without spreading primitive strings',()=>{
 assert.equal(run('var o={0:"x",2:"z",length:3};o[Symbol.isConcatSpreadable]=true;var a=[1].concat(o,"hi");a.length===5 && a[1]==="x" && !(2 in a) && a[3]==="z" && a[4]==="hi";'),true);
 assert.equal(run('var a=[1];a[Symbol.isConcatSpreadable]=false;[].concat(a)[0]===a;'),true);
 assert.equal(run('var o={};Array.prototype.concat.call(o,1)[0]===o;'),true);
});
test('concat selects owned species, defines own indexes and sets final length',()=>{
 assert.equal(run('var a=[1,2],created;function C(n){created=n;return {};}a.constructor={};a.constructor[Symbol.species]=C;var b=a.concat([3]);created===0 && !Array.isArray(b) && b[2]===3 && b.length===3;'),true);
 assert.equal(run('Array[Symbol.species]===Array;'),true);
 assert.throws(()=>run('var a=[];a.constructor=null;a.concat();'),TypeError);
 assert.throws(()=>run('var a=[];a.constructor={};a.constructor[Symbol.species]=Symbol;a.concat();'),TypeError);
});
test('spread length is snapshotted and getter order/holes follow owned descriptors',()=>{
 assert.equal(run('var log="",size=2,o={get length(){log+="L";return size;},get 0(){log+="V";size=0;return 7;},1:8};o[Symbol.isConcatSpreadable]=true;var a=[].concat(o);a.join(",")+":"+log;'),'7,8:LV');
});
test('concat rejects null receivers and huge spreads consume the fatal budget',()=>{
 assert.throws(()=>run('Array.prototype.concat.call(null);'),TypeError);
 assert.throws(()=>new JavaScriptRuntime({}, {maxSteps:1000}).run('var o={length:1000000};o[Symbol.isConcatSpreadable]=true;try{[].concat(o);}catch(e){}'),/step limit/);
});
