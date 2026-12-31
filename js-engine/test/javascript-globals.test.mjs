import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JavaScriptRuntime} from '../src/javascript.mjs';
import {Browser} from '../src/browser.mjs';
const run=source=>new JavaScriptRuntime().run(source);

test('owned global aliases, top-level this and intrinsic properties share identity',()=>{
 assert.equal(run('this===window && window===self && self===globalThis && window.Object===Object && "Array" in window && Object.getPrototypeOf(window)===Object.prototype;'),true);
 assert.equal(run('typeof window.this;'),'undefined');
 const b=new Browser().loadHTML('<p></p>');
 assert.equal(b.evaluate('document.defaultView===window && window.document===document && window.Event===Event;'),true);
});
test('global var/function declarations and properties stay linked across scripts',()=>{
 const r=new JavaScriptRuntime();r.run('var n=1;function f(){return n;}');
 assert.equal(r.run('window.n=4;window.f===f && f()===4;'),true);
 assert.equal(r.run('n=7;window.n;'),7);
 assert.equal(r.run('window.extra=9;function g(){return extra;}g();'),9);
 assert.equal(r.run('Object.getOwnPropertyDescriptor(window,"n").configurable;'),false);
 assert.throws(()=>r.run('delete window.n;'),TypeError);
 assert.equal(r.run('delete window.extra;typeof extra;'),'undefined');
 assert.throws(()=>r.run('extra;'),ReferenceError);
});
test('lexical globals remain isolated with TDZ and collision checks before effects',()=>{
 const r=new JavaScriptRuntime();r.run('var n=0;let hidden=3;const fixed=4;');
 assert.equal(r.run('window.hidden===undefined && hidden===3 && window.fixed===undefined && fixed===4;'),true);
 assert.throws(()=>r.run('n++;var hidden;'),SyntaxError);assert.equal(r.run('n;'),0);
 assert.throws(()=>r.run('let n;'),SyntaxError);
 assert.equal(run('window.x=1;let x=2;x===2 && window.x===1;'),true);
 assert.equal(run('let Object=3;Object===3 && typeof window.Object==="function";'),true);
 assert.throws(()=>run('let undefined;'),SyntaxError);
});
test('global object accessors preserve receiver and avoid declaration-time getters',()=>{
 const r=new JavaScriptRuntime();
 r.run('var gets=0;Object.defineProperty(window,"x",{get:function(){gets++;return this===window ? 7 : 0;},set:function(v){this.saved=v;},configurable:true});');
 assert.equal(r.run('var x;var before=gets;x=9;before===0 && x===7 && saved===9 && gets===1;'),true);
 assert.equal(run('window.x=1;var x; x;'),1);
 const functions=new JavaScriptRuntime(); functions.run('window.f=1;');
 assert.equal(functions.run('function f(){return 3;}f()===3 && !Object.getOwnPropertyDescriptor(window,"f").configurable;'),true);
});
test('global declaration validation observes extensibility and restricted properties',()=>{
 const r=new JavaScriptRuntime();r.run('var n=0;Object.preventExtensions(window);');
 assert.throws(()=>r.run('n++;var fresh;'),SyntaxError);assert.equal(r.run('n;'),0);
 assert.throws(()=>run('function undefined(){}'),SyntaxError);
 assert.throws(()=>run('undefined=3;'),TypeError);
 const restricted=new JavaScriptRuntime();restricted.run('Object.defineProperty(window,"x",{value:1,configurable:false});');assert.throws(()=>restricted.run('let x;'),SyntaxError);
});
test('multiple Browser scripts share UMD exports through properties and identifiers',()=>{
 const b=new Browser().loadHTML('<script>(function(root){root.Library={value:3};})(this);</script><script>var result=Library.value+1;window.result=result;</script><p></p>');
 assert.equal(b.evaluate('result===4 && window.Library===Library;'),true);
 assert.equal(b.evaluate('Function("return Library.value;")();'),3);
 b.loadHTML('<p></p>');assert.equal(b.evaluate('typeof Library;'),'undefined');
});
