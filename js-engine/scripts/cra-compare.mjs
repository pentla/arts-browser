import {mkdirSync,readFileSync,writeFileSync,existsSync,readdirSync,copyFileSync,appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {Browser} from '../src/browser.mjs';
import {craHTML,writeCRAFixture} from './cra-fixture.mjs';
import {captureChrome} from './chrome-capture.mjs';
const directory='dist/cra';mkdirSync(directory,{recursive:true});writeCRAFixture();
const manifest=JSON.parse(readFileSync('fixtures/vendor/create-react-app/manifest.json','utf8'));
for(const [name,entry] of Object.entries(manifest.files)){const bytes=readFileSync('fixtures/vendor/create-react-app/'+name);if(createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw new Error('CRA fixture integrity mismatch '+name);}
const width=800,height=600;
writeFileSync(directory+'/reference.html',craHTML({absolute:true}));
const reference=await captureChrome(pathToFileURL(resolve(directory+'/reference.html')).href,directory+'/reference.png',{width,height,metrics:true});
writeFileSync(directory+'/reference-metrics.json',JSON.stringify(reference,null,2)+'\n');
const browser=new Browser().loadFile('fixtures/cra-starter.html');browser.flushTasks();
const scene=browser.render({width,height});writeFileSync(directory+'/actual.svg',browser.toSVG({width,height}));
await captureChrome(pathToFileURL(resolve(directory+'/actual.svg')).href,directory+'/actual.png',{width,height});
const diff=spawnSync('magick',['compare','-metric','MAE',directory+'/reference.png',directory+'/actual.png',directory+'/diff.png'],{encoding:'utf8'});
if(diff.error)throw diff.error;if(![0,1].includes(diff.status))throw new Error(diff.stderr);
const mae=Number(/\(([0-9.e+-]+)\)/.exec(diff.stderr)?.[1]);if(!Number.isFinite(mae))throw new Error('Could not parse MAE '+diff.stderr);
const pair=spawnSync('magick',[directory+'/reference.png',directory+'/actual.png','+append',directory+'/comparison.png'],{encoding:'utf8'});if(pair.status!==0)throw new Error(pair.stderr);
const selectors={'.App-header':'.App-header','.App-logo':'.App-logo','p':'p','.App-link':'.App-link'};const actual={};
for(const [key,selector] of Object.entries(selectors)){
 const node=browser.document.querySelector(selector);actual[key]=scene.boxes.get(node) ?? null;
}
const boxError=Math.max(...Object.entries(actual).map(([key,box])=>box ? Math.max(...['x','y','width','height'].map(axis=>Math.abs(box[axis]-reference.elements[key][axis]))) : Infinity));
const report={boxError,viewport:{width,height},referenceCommit:manifest.commit,mae,reference:reference.elements,actual,passed:mae<=0.02 && boxError<=8 && Object.values(actual).every(Boolean),engine:'owned React/DOM/JS/layout; Chrome reference and SVG rasterization only'};
const fingerprint=createHash('sha256');
for(const file of [...readdirSync('src').filter(name=>/\.(mjs|json)$/.test(name)).map(name=>'src/'+name),'scripts/cra-fixture.mjs','scripts/cra-compare.mjs'].sort()){fingerprint.update(file);fingerprint.update(readFileSync(file));}
report.codeHash=fingerprint.digest('hex');
const previous=existsSync(directory+'/history.jsonl') ? readFileSync(directory+'/history.jsonl','utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)).at(-1) : null;
report.stablePasses=report.passed ? previous?.passed && previous.codeHash===report.codeHash ? previous.stablePasses+1 : 1 : 0;
const run=new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid,history=directory+'/history/'+run;mkdirSync(history,{recursive:true});
writeFileSync(directory+'/comparison.json',JSON.stringify(report,null,2)+'\n');
for(const name of ['reference.png','actual.svg','actual.png','diff.png','comparison.png','comparison.json','reference-metrics.json'])copyFileSync(directory+'/'+name,history+'/'+name);
appendFileSync(directory+'/history.jsonl',JSON.stringify({run,mae,boxError,passed:report.passed,codeHash:report.codeHash,stablePasses:report.stablePasses,history})+'\n');
console.log(JSON.stringify({mae,passed:report.passed,actual,artifacts:directory},null,2));
