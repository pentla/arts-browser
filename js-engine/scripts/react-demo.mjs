import {mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {Browser} from '../src/browser.mjs';
import {verifyReactFixtures} from './react-diagnostic.mjs';
verifyReactFixtures();mkdirSync('dist',{recursive:true});
const report={version:'18.2.0',engine:'owned HTML/DOM/JavaScript/layout',counter:[],list:[]};
const counter=new Browser().loadFile('fixtures/react-counter.html');counter.flushTasks();
writeFileSync('dist/react-counter-before.svg',counter.toSVG());report.counter.push(counter.document.getElementById('app').textContent);
for(let i=1;i<=10;i++){
 const button=counter.render().hitRegions[0];counter.clickAt(button.x+1,button.y+1);counter.flushTasks();
 const text=counter.document.getElementById('app').textContent;assert.equal(text,String(i));report.counter.push(text);
 if(i===3)writeFileSync('dist/react-counter-after3.svg',counter.toSVG());
}
writeFileSync('dist/react-counter-after10.svg',counter.toSVG());
const list=new Browser().loadFile('fixtures/react-list.html');list.flushTasks();writeFileSync('dist/react-list-before.svg',list.toSVG());
for(const action of ['add','rotate','remove','toggle','add','rotate','toggle','remove','add','rotate']){
 const node=list.document.getElementById(action),region=list.render().hitRegions.find(r=>r.node===node);assert.ok(region);
 list.clickAt(region.x+1,region.y+1);list.flushTasks();report.list.push({action,items:list.document.getElementById('items').children.map(n=>n.id),details:!!list.document.getElementById('details'),actions:list.document.getElementById('actions').textContent});
}
assert.deepEqual(report.list.at(-1).items,['item-3','item-5','item-4']);assert.equal(report.list.at(-1).actions,'Actions: 10');
writeFileSync('dist/react-list-after10.svg',list.toSVG());
for(const browser of [counter,list]){browser.loadFile(browser===counter ? 'fixtures/react-counter.html' : 'fixtures/react-list.html');browser.flushTasks();}
assert.equal(counter.document.getElementById('app').textContent,'0');assert.equal(list.document.getElementById('actions').textContent,'Actions: 0');report.reload='passed';
writeFileSync('dist/react-acceptance.json',JSON.stringify(report,null,2)+'\n');
console.log('Real React/ReactDOM: counter 0→10; keyed list add/remove/reorder/conditional view; reload passed.');
console.log('SVG: dist/react-counter-before.svg, react-counter-after3.svg, react-counter-after10.svg, react-list-before.svg, react-list-after10.svg');
console.log('Trace: dist/react-acceptance.json');
