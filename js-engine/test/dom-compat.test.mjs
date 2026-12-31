import {test} from 'node:test';import assert from 'node:assert/strict';import {Browser} from '../src/browser.mjs';import {Document} from '../src/dom.mjs';
test('cloneNode copies attributes/style/form state and descendants without listeners or shared nodes',()=>{
 const b=new Browser().loadHTML('<html><body><div id="a" style="color:red"><input value="initial"><span>text</span></div></body></html>');
 assert.equal(b.evaluate('var a=document.getElementById("a"),input=a.querySelector("input");input.value="changed";var n=0;a.addEventListener("click",function(){n++;});var c=a.cloneNode(true);c.click();c!==a && c.parentNode===null && c.getAttribute("style")==="color:red" && c.querySelector("input").value==="changed" && c.querySelector("span").textContent==="text" && c.firstChild!==a.firstChild && n===0;'),true);
 const other=new Document(),node=other.createElement('p');b.document.body.appendChild(node);assert.equal(node.ownerDocument,b.document);
});
test('input/textarea value defaults, checkbox cancellation/disabled and focus state work through the bridge',()=>{
 const b=new Browser().loadHTML('<html><body><input id="i" value="a"><input id="c" type="checkbox"><textarea id="t">old</textarea></body></html>');
 assert.equal(b.evaluate('var i=document.getElementById("i"),c=document.getElementById("c"),t=document.getElementById("t");i.value={toString:function(){return "b";}};i.defaultValue="z";i.value==="b" && i.defaultValue==="z" && t.value==="old";'),true);
 assert.equal(b.evaluate('c.click();var before=c.checked;c.addEventListener("click",function(e){e.preventDefault();});c.click();before && c.checked;'),true);
 assert.equal(b.evaluate('c.disabled=true;c.click();c.checked && c.hasAttribute("disabled");'),true);
 assert.equal(b.evaluate('i.focus();var yes=document.activeElement===i;i.blur();yes && document.activeElement===document.body;'),true);
});
test('event phases/path and immediate propagation preserve once/removal semantics',()=>{
 const b=new Browser().loadHTML('<div><button id="b">go</button></div>');
 assert.equal(b.evaluate('var b=document.getElementById("b"),log="";b.parentNode.addEventListener("x",function(e){log+=e.eventPhase;},true);b.addEventListener("x",function(e){log+=e.eventPhase+":"+e.composedPath().length;e.stopImmediatePropagation();});b.addEventListener("x",function(){log+="bad";});var e=new Event("x",{bubbles:true});b.dispatchEvent(e);log.indexOf("12:")===0 && log.indexOf("bad")===-1 && e.eventPhase===0 && e.composedPath().length===0;'),true);
});
