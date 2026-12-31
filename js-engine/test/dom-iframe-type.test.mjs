import {test} from 'node:test';import assert from 'node:assert/strict';import {Browser} from '../src/browser.mjs';
test('HTMLIFrameElement type bridge identifies iframe elements without exposing host constructors',()=>{
 const b=new Browser().loadHTML('<iframe id="f"></iframe><p id="p"></p>');
 assert.equal(b.evaluate('var f=document.getElementById("f");f instanceof HTMLIFrameElement && f instanceof HTMLElement && !(document.getElementById("p") instanceof HTMLIFrameElement) && f.constructor===HTMLIFrameElement && Object.getPrototypeOf(HTMLIFrameElement.prototype)===HTMLElement.prototype;'),true);
 assert.throws(()=>b.evaluate('new HTMLIFrameElement();'),TypeError);
});
