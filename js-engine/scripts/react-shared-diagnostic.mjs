import {isOwned,getData} from '../src/values.mjs';
import { mkdirSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Browser } from '../src/browser.mjs';
import { verifyReactFixtures } from './react-diagnostic.mjs';

export function diagnoseSharedReact() {
  verifyReactFixtures();
  const browser = new Browser();
  let failure = null;
  try { browser.loadFile('fixtures/react-counter.html'); }
  catch (error) {
    const filename = error.runtimeLocation?.filename ?? null;
    failure = {phase:filename?.includes('react-dom.development.js') ? 'ReactDOM initialization' : filename?.includes('react.development.js') ? 'React initialization' : 'app/load',
      name:error.name,message:error.message,location:error.runtimeLocation ?? null};
  }
  const exports = {};
  for (const [name,expression] of [
    ['React','typeof React'],['createElement','typeof React !== "undefined" ? typeof React.createElement : "undefined"'],
    ['ReactDOM','typeof ReactDOM'],['createRoot','typeof ReactDOM !== "undefined" ? typeof ReactDOM.createRoot : "undefined"'],
  ]) exports[name] = browser.runtime ? browser.evaluate(expression) : 'undefined';
  let elementProbe;
  try {
    const passed = browser.evaluate('var probe=React.createElement("div",{id:"probe"},"hello");probe.type==="div" && probe.props.id==="probe" && probe.props.children==="hello" && probe.$$typeof===Symbol.for("react.element");');
    elementProbe = {status:passed ? 'passed' : 'failed'};
  } catch(error) {elementProbe={status:'unsupported',message:error.message};}
  if(failure && exports.createRoot==='function' && browser.evaluate('typeof root!=="undefined";')) failure.phase='app/mount';
  let tasks=0;
  if(!failure)try{tasks=browser.flushTasks({maxTasks:500});}catch(error){failure={phase:'app/mount tasks',name:error.name,message:error.message,location:error.runtimeLocation ?? null,cause:isOwned(error.thrownValue) ? {name:getData(error.thrownValue,'name'),message:getData(error.thrownValue,'message'),stack:getData(error.thrownValue,'stack')} : null};}
  const app=browser.document?.getElementById('app'),button=app?.querySelector('button');
  const mounted = !failure && button?.textContent==='0';
  return {tasks,version:'18.2.0',fixture:'fixtures/react-counter.html',load:{status:failure ? 'unsupported' : 'passed',failure},exports,elementProbe,
    mount:{status:mounted ? 'passed' : failure ? 'not reached' : 'pending',text:app?.textContent ?? '',reason:mounted ? null : failure ? 'Initialization/app execution stopped before a verified mount' : 'No counter button verified yet; task queue may need progress'},
    svg:browser.document ? browser.toSVG() : null};
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const result=diagnoseSharedReact();
  mkdirSync('dist',{recursive:true});
  if(result.svg)writeFileSync('dist/react-shared.svg',result.svg);
  const {svg,...report}=result;
  writeFileSync('dist/react-shared-diagnostic.json',JSON.stringify(report,null,2)+'\n');
  console.log(`React element probe: ${result.elementProbe.status}; mount: ${result.mount.status}`);
  if(result.load.failure)console.log(result.load.failure.phase+': '+result.load.failure.message, result.load.failure.location);
  console.log('Shared local-script diagnostic; a successful report generation does not imply a successful mount.');
}
