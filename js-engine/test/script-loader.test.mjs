import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Browser} from '../src/browser.mjs';

test('local scripts and inline scripts share globals in order with currentScript/ready states',()=>{
 const root=mkdtempSync(join(tmpdir(),'arts-scripts-'));
 try{
  writeFileSync(join(root,'first file.js'),'window.Library={value:3};var order="A";var current=document.currentScript.getAttribute("src");var state=document.readyState;');
  writeFileSync(join(root,'second.js'),'order+="C";document.getElementById("out").textContent=Library.value+step;');
  writeFileSync(join(root,'index.html'),'<p id="out"></p><script src="first%20file.js"></script><script>var step=2;order+="B";document.addEventListener("DOMContentLoaded",function(){order+="D";state+=":"+document.readyState;});</script><script src="second.js"></script>');
  const b=new Browser().loadFile(join(root,'index.html'));
  assert.equal(b.evaluate('order;'),'ABCD');assert.equal(b.evaluate('state;'),'loading:interactive');
  assert.equal(b.evaluate('current;'),'first%20file.js');assert.equal(b.evaluate('document.currentScript===null && document.readyState==="complete";'),true);
  assert.equal(b.document.getElementById('out').textContent,'5');
  b.loadHTML('<p>fresh</p>');assert.equal(b.evaluate('typeof Library;'),'undefined');
 }finally{rmSync(root,{recursive:true,force:true});}
});

test('external errors retain source filename, stop following scripts and reset currentScript',()=>{
 const b=new Browser();
 assert.throws(()=>b.loadHTML('<script src="broken.js"></script><script>var later=1;</script>',{url:'file:///virtual/index.html',loadScript:()=> 'missing();'}),error=>error.runtimeLocation.filename==='file:///virtual/broken.js');
 assert.equal(b.document.currentScript,null);assert.equal(b.evaluate('typeof later;'),'undefined');assert.equal(b.document.readyState,'loading');
 assert.throws(()=>new Browser().loadHTML('<script src="x"></script>',{url:'file:///virtual/a',loadScript:()=>Promise.resolve('')}),/synchronously/);
});

test('file loader rejects network resources, path escape and symlink escape',()=>{
 const root=mkdtempSync(join(tmpdir(),'arts-root-')), outside=mkdtempSync(join(tmpdir(),'arts-outside-'));
 try{
  writeFileSync(join(outside,'outside.js'),'var leaked=1;');symlinkSync(join(outside,'outside.js'),join(root,'link.js'));
  const html=join(root,'index.html');
  writeFileSync(html,'<script src="https://example.com/a.js"></script>');assert.throws(()=>new Browser().loadFile(html),/Only local/);
  writeFileSync(html,'<script src="link.js"></script>');assert.throws(()=>new Browser().loadFile(html),/outside the local resource root/);
  writeFileSync(html,'<script src="../'+outside.split('/').at(-1)+'/outside.js"></script>');assert.throws(()=>new Browser().loadFile(html),/outside the local resource root/);
  writeFileSync(html,'<script src="missing.js"></script>');assert.throws(()=>new Browser().loadFile(html),/ENOENT/);
  for(const attr of ['async','defer']) assert.throws(()=>new Browser().loadHTML('<script '+attr+'></script>'),/Async\/defer/);
 }finally{rmSync(root,{recursive:true,force:true});rmSync(outside,{recursive:true,force:true});}
});
