import {test} from 'node:test';import assert from 'node:assert/strict';import {Browser} from '../src/browser.mjs';
test('microtask checkpoints precede stable timers and nested tasks with a deterministic clock',()=>{
 const b=new Browser({clockStart:100}).loadHTML('<script>var log="";setTimeout(function(x){log+=x+Date.now();queueMicrotask(function(){log+="m";});setTimeout(function(){log+="n";},0);},5,"a");setTimeout(function(){log+="b";},5);queueMicrotask(function(){log+="q";});log+="s";</script>');
 assert.equal(b.evaluate('log;'),'sq');assert.equal(b.flushTasks(),3);assert.equal(b.evaluate('log;'),'sqa105mbn');assert.equal(b.evaluate('Date.now();'),105);
});
test('interval cancellation, timer this/args and due-only flushing preserve identity',()=>{
 const b=new Browser().loadHTML('<script>var n=0,ctx=false;var id=setInterval(function(){n++;ctx=this===window;if(n===2)clearInterval(id);},3);var gone=setTimeout(function(){throw 1;},1);clearTimeout(gone);</script>');
 assert.equal(b.flushTasks({advance:false}),0);assert.equal(b.flushTasks(),2);assert.equal(b.evaluate('n===2 && ctx;'),true);
 b.loadHTML('<p></p>');assert.equal(b.flushTasks(),0);
});
test('string timers and infinite microtask/interval work fail without host execution',()=>{
 assert.throws(()=>new Browser().loadHTML('<script>setTimeout("bad",0);</script>'),/string callbacks/);
 const b=new Browser().loadHTML('<script>setInterval(function(){},0);</script>');assert.throws(()=>b.flushTasks({maxTasks:10}),/step limit/);
 assert.throws(()=>new Browser().loadHTML('<script>function again(){queueMicrotask(again);}queueMicrotask(again);</script>'),/step limit/);
});
