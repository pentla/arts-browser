import {test} from 'node:test';import assert from 'node:assert/strict';import {Browser} from '../src/browser.mjs';import {Document} from '../src/dom.mjs';
const page=()=>new Browser().loadHTML('<p id="p" style="color:red; margin-top: 2px"></p>');
test('style facade has stable owned identity, supported properties and attribute synchronization',()=>{
 const b=page();assert.equal(b.evaluate('var p=document.getElementById("p"),s=p.style;s===p.style && "animation" in s && "color" in s && Object.prototype.toString.call(s)==="[object CSSStyleDeclaration]" && s.color==="red" && s.marginTop==="2px";'),true);
 assert.equal(b.evaluate('s.backgroundColor="blue";p.getAttribute("style");'),'color: red; margin-top: 2px; background-color: blue;');
 assert.equal(b.evaluate('p.setAttribute("style","opacity: .5");s===p.style && s.color==="" && s.opacity===".5" && s.length===1 && s.item(0)==="opacity";'),true);
 assert.equal(b.evaluate('p.removeAttribute("style");s.length===0 && s.cssText==="" && !p.hasAttribute("style");'),true);
});
test('CSS text scanner preserves quoted/function delimiters, custom properties and priority',()=>{
 const b=page();assert.equal(b.evaluate('var s=document.getElementById("p").style;s.cssText="color: red !important; color: blue; --Theme: \\\"a;b\\\";background: url(data:x;y); /* hi; */ opacity: .5";s.color==="red" && s.getPropertyPriority("color")==="important" && s.getPropertyValue("--Theme")==="\\\"a;b\\\"" && s.background==="url(data:x;y)" && s.opacity===".5";'),true);
 assert.equal(b.evaluate('s.setProperty("color","green","important");s.setProperty("color","bad","invalid");s.color;'),'green');
 assert.equal(b.evaluate('s.removeProperty("color");'),'green');assert.equal(b.evaluate('s.color;'),'');
 assert.equal(b.evaluate('s.setProperty("--x","1");s.getPropertyValue("--X");'),'');
});
test('style forwards assignment and converts interpreted values, while native DOM sees the same declarations',()=>{
 const b=page();assert.equal(b.evaluate('var p=document.getElementById("p"),s=p.style,n=0;p.style={toString:function(){n++;return "color: blue;";}};s===p.style && n===1 && s.color==="blue";'),true);
 assert.equal(b.evaluate('s.cssFloat="left";s.setProperty("opacity",{toString:function(){return "0.5";}});s.cssFloat+":"+s.opacity;'),'left:0.5');
 const p=b.document.getElementById('p');assert.equal(p.style.color,'blue');p.style.color='green';assert.equal(b.evaluate('s.color;'),'green');
 const direct=new Document().createElement('p');direct.style.color='red';assert.equal(direct.getAttribute('style'),'color: red;');
});
test('style methods check brand, leave unknown CSS declarations out and consume parsing budget',()=>{
 const b=page();assert.throws(()=>b.evaluate('var s=document.getElementById("p").style;s.setProperty.call({},"color","red");'),TypeError);
 assert.equal(b.evaluate('s.setProperty("not-real","x");s.getPropertyValue("not-real");'),'');
 b.runtime.maxSteps=1000;
 assert.throws(()=>b.evaluate('try{s.cssText="'+ ' '.repeat(2000) +'";}catch(e){}'),/step limit/);
});
