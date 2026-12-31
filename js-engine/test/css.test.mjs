import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {Browser} from '../src/browser.mjs';import {computeStyles} from '../src/css.mjs';
test('saved CSS fixture applies selectors, specificity, inheritance and content box dimensions',()=>{
 const b=new Browser().loadHTML(readFileSync('fixtures/css-report.html','utf8'));const scene=b.render();const text=scene.commands.find(c=>c.type==='text' && c.text==='Styled');
 assert.equal(text.color,'red');assert.equal(text.size,20);assert.equal(text.x,31);const box=scene.commands.find(c=>c.fill==='#eeeeee');assert.equal(box.x,21);assert.equal(box.width,220);assert.ok(box.height>=48);
 assert.equal(scene.hitRegions.length,1);assert.equal(scene.hitRegions[0].node.id,'show');assert.doesNotMatch(b.toSVG(),/Hidden/);assert.match(b.toSVG(),/fill="red"/);
});
test('cascade resolves important, inline styles, comma/compound selectors and later rules',()=>{
 const b=new Browser().loadHTML('<html><head><style>.a,.b{color:green}.a.b{color:blue}#x{color:red !important}.b{font-size:18px}.b{font-size:22px}</style></head><body><p id="x" class="a b" style="color:purple">Hello</p></body></html>');
 const x=b.document.getElementById('x');assert.equal(computeStyles(b.document).get(x).color,'red');assert.equal(computeStyles(b.document).get(x)['font-size'],'22px');
 b.evaluate('document.getElementById("x").style.setProperty("color","orange","important");');assert.equal(computeStyles(b.document).get(x).color,'orange');
});
test('CSS display/width changes rerender and update button hit regions',()=>{
 const b=new Browser().loadHTML('<html><body><button id="b" style="width:120px">Change</button></body></html>');assert.equal(b.render().hitRegions[0].width,120);
 b.evaluate('document.getElementById("b").style.display="none";');assert.equal(b.render().hitRegions.length,0);
 b.evaluate('document.getElementById("b").style.display="inline";');assert.equal(b.render().hitRegions.length,1);
});
