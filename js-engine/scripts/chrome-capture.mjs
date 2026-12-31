import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// Chrome is an independent reference and SVG rasterizer only. Actual page DOM,
// JS execution and layout are always produced by src/browser.mjs.
export async function captureChrome(url,png,{width=800,height=600,metrics=false}={}) {
 const profile=mkdtempSync(join(tmpdir(),'arts-capture-'));
 const child=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--allow-file-access-from-files','--remote-debugging-pipe','--user-data-dir='+profile],{stdio:['ignore','ignore','pipe','pipe','pipe']});
 const pending=new Map();let id=0,buffer=Buffer.alloc(0),errors='';
 child.stderr.on('data',data=>{errors=(errors+data).slice(-2000);});
 const send=(method,params={},sessionId)=>new Promise((resolve,reject)=>{
  const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(new Error('CDP timeout '+method+' '+errors));},15000);
  pending.set(key,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});
  child.stdio[3].write(JSON.stringify({id:key,method,params,...sessionId ? {sessionId} : {}})+'\0');
 });
 child.stdio[4].on('data',chunk=>{
  buffer=Buffer.concat([buffer,chunk]);let end;
  while((end=buffer.indexOf(0))>=0){const raw=buffer.subarray(0,end).toString();buffer=buffer.subarray(end+1);if(!raw)continue;const message=JSON.parse(raw),request=pending.get(message.id);if(request){pending.delete(message.id);message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);}}
 });
 child.on('error',error=>{for(const p of pending.values())p.reject(error);pending.clear();});
 child.on('exit',()=>{for(const p of pending.values())p.reject(new Error('Chrome exited '+errors));pending.clear();});
 try{
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false},sessionId);
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},sessionId);
  await send('Page.enable',{},sessionId);await send('Page.navigate',{url},sessionId);
  const result=await send('Runtime.evaluate',{expression:`(async function(){for(var i=0;i<300;i++){if(document.readyState==='complete' && (${metrics ? "document.querySelector('.App-logo')" : 'true'}))break;await new Promise(r=>setTimeout(r,10));}await document.fonts.ready;await Promise.all(Array.from(document.images).map(img=>img.complete ? Promise.resolve() : new Promise(r=>{img.onload=r;img.onerror=r;})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));var data={viewport:{width:innerWidth,height:innerHeight},reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,elements:{}};${metrics ? "['.App-header','.App-logo','p','.App-link'].forEach(function(selector){var e=document.querySelector(selector),r=e.getBoundingClientRect(),s=getComputedStyle(e);data.elements[selector]={x:r.x,y:r.y,width:r.width,height:r.height,fontSize:s.fontSize,color:s.color,background:s.backgroundColor};});" : ''}return data;})()`,awaitPromise:true,returnByValue:true},sessionId);
  if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));
  const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false},sessionId);
  writeFileSync(png,Buffer.from(shot.data,'base64'));return result.result.value;
 }finally{
  try{await send('Browser.close');}catch{}
  if(child.exitCode===null){await new Promise(resolve=>{const t=setTimeout(()=>{child.kill();resolve();},2000);child.once('exit',()=>{clearTimeout(t);resolve();});});}
  rmSync(profile,{recursive:true,force:true});
 }
}
