import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JavaScriptRuntime } from '../src/javascript.mjs';
import { Browser } from '../src/browser.mjs';

test('owned Date.now samples the injected clock once per call without converting unused arguments', () => {
  let calls=0;
  const runtime=new JavaScriptRuntime({}, {clock:()=>1700000000000.9+calls++});
  assert.equal(calls,0);
  assert.equal(runtime.run('var first=Date.now({valueOf:function(){throw 1;}});var second=Date.now.call(null);first===1700000000000 && second-first===1 && Object.getPrototypeOf(Date.now)===Function.prototype && Date.now.length===0;'),true);
  assert.equal(calls,2);
  assert.equal(runtime.run('Date.now();'),1700000000002);
  assert.equal(new Browser().loadHTML('<p></p>').evaluate('window.Date===Date && Number.isFinite(Date.now());'),true);
});

test('invalid clock providers, unsupported Date operations and endless clock loops fail explicitly', () => {
  assert.throws(()=>new JavaScriptRuntime({}, {clock:3}),TypeError);
  for(const value of [NaN,Infinity,'0']) assert.throws(()=>new JavaScriptRuntime({}, {clock:()=>value}).run('Date.now();'),/finite milliseconds/);
  for(const source of ['new Date();','Date();']) assert.throws(()=>new JavaScriptRuntime().run(source),/not implemented/);
  assert.throws(()=>new JavaScriptRuntime({}, {maxSteps:1000}).run('try {while(true){Date.now();}} catch(e) {}'),/step limit/);
});
