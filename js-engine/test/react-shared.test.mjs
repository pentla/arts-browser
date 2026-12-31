import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnoseSharedReact} from '../scripts/react-shared-diagnostic.mjs';

test('real libraries share the file loader/global environment and report the first mount blocker',()=>{
 const result=diagnoseSharedReact();
 assert.equal(result.version,'18.2.0');assert.equal(result.exports.React,'object');assert.equal(result.exports.createElement,'function');
 assert.equal(result.elementProbe.status,'passed');assert.ok(result.svg.includes('<svg'));
 if(result.load.failure){assert.equal(result.mount.status,'not reached');assert.ok(result.load.failure.message);assert.ok(result.load.failure.location?.filename);assert.ok(result.load.failure.location?.line>0);}
 else assert.ok(['passed','pending'].includes(result.mount.status));
 if(result.mount.status==='passed')assert.equal(result.mount.text,'0');
});
