import {test} from 'node:test';import assert from 'node:assert/strict';import {Browser} from '../src/browser.mjs';import {JavaScriptRuntime} from '../src/javascript.mjs';
test('DOM in bridge recognizes native own/prototype properties and converts keys once',()=>{
 const b=new Browser().loadHTML('<p id="p"></p>');
 assert.equal(b.evaluate('"readyState" in document && "createElement" in document && !("documentMode" in document) && "textContent" in document.getElementById("p") && "type" in new Event("x");'),true);
 assert.equal(b.evaluate('var n=0,key={toString:function(){n++;return "createElement";}};var exists=key in document;exists && n===1;'),true);
 assert.equal(b.evaluate('document.extra=1;var before="extra" in document;delete document.extra;before && !("extra" in document);'),true);
});
test('in rejects primitive targets before key coercion and requires an explicit native bridge',()=>{
 const b=new Browser().loadHTML('<p></p>');
 assert.equal(b.evaluate('var n=0,key={toString:function(){n++;return "x";}};try{key in 1;}catch(e){}n;'),0);
 assert.throws(()=>new JavaScriptRuntime({native:{x:1}}).run('"x" in native;'),/explicit bridge/);
});
