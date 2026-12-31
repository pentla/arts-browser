import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Browser} from '../src/browser.mjs';import {cssLength} from '../src/css.mjs';
test('viewport lengths and calc resolve independently of the CRA fixture',()=>{
 const viewport={width:800,height:600};assert.equal(cssLength('40vmin',0,0,16,viewport),240);assert.equal(cssLength('100vh',0,0,16,viewport),600);assert.equal(cssLength('calc(10px + 2vmin)',0,0,16,viewport),22);assert.equal(cssLength('2rem',0,0,10,viewport),32);
});
test('column flex centers local SVG images and text while preserving image aspect ratio',()=>{
 const root=mkdtempSync(join(tmpdir(),'arts-image-'));
 try{
 writeFileSync(join(root,'logo.svg'),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="red"/></svg>');
 writeFileSync(join(root,'index.html'),'<html><head><style>body{margin:0}.box{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;background-color:#123456}img{height:20vmin}</style></head><body><div class="box"><img src="logo.svg"><span>Hello</span></div></body></html>');
 const b=new Browser().loadFile(join(root,'index.html')),scene=b.render({width:800,height:600}),image=scene.commands.find(c=>c.type==='image');
 assert.equal(image.width,240);assert.equal(image.height,120);assert.equal(image.x,280);assert.ok(image.y>200 && image.y<300);assert.match(image.href,/^data:image\/svg\+xml;base64,/);assert.match(b.toSVG({width:800,height:600}),/<image /);
 assert.equal(scene.boxes.get(b.document.querySelector('.box')).height,600);
 writeFileSync(join(root,'index.html'),'<img src="https://example.com/logo.svg">');assert.throws(()=>new Browser().loadFile(join(root,'index.html')).render(),/Only local/);
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('unsupported nested at-rules do not swallow subsequent CSS rules',()=>{
 const b=new Browser().loadHTML('<html><head><style>@media (prefers-reduced-motion:no-preference){.x{color:red}}.x{color:green}</style></head><body><p class="x">Hi</p></body></html>');
 assert.equal(b.render().commands.find(c=>c.type==='text').color,'green');
});
