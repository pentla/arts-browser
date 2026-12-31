import {test} from 'node:test';import assert from 'node:assert/strict';import {Browser} from '../src/browser.mjs';import {verifyReactFixtures} from '../scripts/react-diagnostic.mjs';
test('real React keyed lists add/remove/reorder and toggle conditional DOM across ten coordinate actions',()=>{
 verifyReactFixtures();const b=new Browser().loadFile('fixtures/react-list.html');b.flushTasks();
 const app=b.document.getElementById('app'),original=b.document.getElementById('item-2');
 const ids=()=>b.document.getElementById('items').children.map(node=>node.id);
 assert.deepEqual(ids(),['item-1','item-2']);
 const actions=[['add',['item-1','item-2','item-3']],['rotate',['item-2','item-3','item-1']],['remove',['item-3','item-1']],['toggle',['item-3','item-1']],['add',['item-3','item-1','item-4']],['rotate',['item-1','item-4','item-3']],['toggle',['item-1','item-4','item-3']],['remove',['item-4','item-3']],['add',['item-4','item-3','item-5']],['rotate',['item-3','item-5','item-4']]];
 let visible=true;
 for(let i=0;i<actions.length;i++){
  const [id,expected]=actions[i];const button=b.document.getElementById(id);const region=b.render().hitRegions.find(r=>r.node===button);assert.ok(region);
  b.clickAt(region.x+1,region.y+1);b.flushTasks();
  assert.deepEqual(ids(),expected,`${i+1}: ${id}`);assert.equal(b.document.getElementById('actions').textContent,`Actions: ${i+1}`);
  if(id==='toggle')visible=!visible;assert.equal(!!b.document.getElementById('details'),visible);
  assert.equal(b.document.getElementById('app'),app);
  if(i===1)assert.equal(b.document.getElementById('item-2'),original);
  const text=b.render().commands.filter(c=>c.type==='text').map(c=>c.text).join('');for(const item of expected)assert.ok(text.includes('Item '+item.slice(5)));
 }
 assert.equal(b.document.getElementById('item-2'),null);assert.equal(original.parentNode,null);
 assert.match(b.toSVG(),/Actions:/);
 b.loadFile('fixtures/react-list.html');b.flushTasks();assert.deepEqual(ids(),['item-1','item-2']);assert.equal(b.document.getElementById('actions').textContent,'Actions: 0');assert.notEqual(b.document.getElementById('app'),app);
});
