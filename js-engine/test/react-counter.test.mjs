import {test} from 'node:test';import assert from 'node:assert/strict';import {Browser} from '../src/browser.mjs';import {verifyReactFixtures} from '../scripts/react-diagnostic.mjs';
test('unmodified React/ReactDOM mount and update a hook counter through ten coordinate clicks and reload',()=>{
 verifyReactFixtures();const b=new Browser().loadFile('fixtures/react-counter.html');b.flushTasks();
 const app=b.document.getElementById('app'),node=app.querySelector('button');assert.equal(node.textContent,'0');
 assert.equal(b.evaluate('React.version==="18.2.0" && typeof ReactDOM.createRoot==="function";'),true);
 for(let i=1;i<=10;i++){const region=b.render().hitRegions.find(r=>r.node===node);assert.ok(region);assert.equal(b.clickAt(region.x+1,region.y+1),true);b.flushTasks();assert.equal(app.textContent,String(i));assert.equal(app.querySelector('button'),node);}
 assert.match(b.toSVG(),/>10<\/text>/);
 b.loadFile('fixtures/react-counter.html');b.flushTasks();assert.equal(b.document.getElementById('app').textContent,'0');assert.notEqual(b.document.getElementById('app'),app);
});
