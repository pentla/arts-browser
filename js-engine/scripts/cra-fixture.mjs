import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
export function craHTML({absolute=false,reference=false}={}) {
 const base=absolute ? pathToFileURL(resolve('fixtures')+'/').href : '';
 const css=['index.css','App.css'].map(name=>readFileSync('fixtures/vendor/create-react-app/'+name,'utf8')).join('\n');
 return `<!doctype html><html><head><meta charset="utf-8"><title>Create React App — arts-browser</title><style>${css}</style></head><body><div id="root"></div>
<script src="${base}vendor/react-18.2.0/react.development.js"></script><script src="${base}vendor/react-18.2.0/react-dom.development.js"></script>
<script>
function App(){return React.createElement("div",{className:"App"},React.createElement("header",{className:"App-header"},React.createElement("img",{src:"${base}vendor/create-react-app/logo.svg",className:"App-logo",alt:"logo"}),React.createElement("p",null,"Edit ",React.createElement("code",null,"src/App.js")," and save to reload."),React.createElement("a",{className:"App-link",href:"https://reactjs.org",target:"_blank",rel:"noopener noreferrer"},"Learn React")));}
var root=ReactDOM.createRoot(document.getElementById("root"));root.render(React.createElement(App));
</script>${reference ? `<script>setTimeout(function(){var data={viewport:{width:innerWidth,height:innerHeight},reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,elements:{}};['.App-header','.App-logo','p','.App-link'].forEach(function(selector){var element=document.querySelector(selector),r=element.getBoundingClientRect(),css=getComputedStyle(element);data.elements[selector]={x:r.x,y:r.y,width:r.width,height:r.height,fontSize:css.fontSize,color:css.color,background:css.backgroundColor};});var output=document.createElement('script');output.type='application/json';output.id='reference-metrics';output.textContent=JSON.stringify(data);document.body.appendChild(output);},0);</script>` : ''}</body></html>`;
}
export function writeCRAFixture(){writeFileSync('fixtures/cra-starter.html',craHTML());}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)writeCRAFixture();
