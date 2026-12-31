import {InlineStyle} from './style.mjs';
const inherited=['color','font-size','font-family','font-weight','line-height','text-align','visibility','-webkit-font-smoothing','-moz-osx-font-smoothing'];
const parts=selector=>selector.trim().split(/\s+/);
function simple(node,selector){
 const tokens=selector.match(/(?:^[a-z][\w-]*|^\*|[.#][\w-]+)/gi);
 if(!tokens || tokens.join('')!==selector)return false;
 return tokens.every(token=>token==='*' || token[0]==='#' ? token==='*' || node.id===token.slice(1) : token[0]==='.' ? node.className.split(/\s+/).includes(token.slice(1)) : node.localName===token.toLowerCase());
}
function matches(node,selector){
 const chain=parts(selector);if(!simple(node,chain.pop()))return false;
 for(let i=chain.length-1;i>=0;i--){node=node.parentElement;while(node && !simple(node,chain[i]))node=node.parentElement;if(!node)return false;}
 return true;
}
const specificity=selector=>[0,(selector.match(/#/g)||[]).length,(selector.match(/\./g)||[]).length,parts(selector).filter(s=>/^[a-z]/i.test(s)).length];
const higher=(a,b)=>{for(let i=0;i<a.length;i++){if(a[i]!==b[i])return a[i]>b[i];}return true;};
export function cssLength(value,reference,fallback=0,font=16,viewport={width:reference,height:reference}){
 if(typeof value!=='string')return fallback;
 const calc=/^calc\(\s*(.+?)\s+([+-])\s+(.+)\s*\)$/.exec(value.trim());
 if(calc){const a=cssLength(calc[1],reference,NaN,font,viewport),b=cssLength(calc[3],reference,NaN,font,viewport);return Number.isFinite(a+b) ? calc[2]==='+' ? a+b : a-b : fallback;}
 const found=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(px|%|em|rem|vh|vw|vmin|vmax)?$/.exec(value.trim());
 if(!found)return fallback;const n=Number(found[1]),unit=found[2];
 if(unit==='%')return reference*n/100;if(unit==='em')return font*n;if(unit==='rem')return 16*n;
 if(unit==='vh')return viewport.height*n/100;if(unit==='vw')return viewport.width*n/100;
 if(unit==='vmin')return Math.min(viewport.width,viewport.height)*n/100;if(unit==='vmax')return Math.max(viewport.width,viewport.height)*n/100;
 return n;
}
export function computeStyles(document,{width=800,height=600}={}){
 const rules=[],parser=new InlineStyle(()=>'',()=>{});let order=0;
 for(const sheet of document.querySelectorAll('style')){
  const text=sheet.textContent.replace(/\/\*[\s\S]*?\*\//g,'');let at=0;
  while(at<text.length){const open=text.indexOf('{',at);if(open<0)break;let close=open+1,depth=1,quote=null;
   for(;close<text.length && depth;close++){const c=text[close];if(quote){if(c==='\\')close++;else if(c===quote)quote=null;}else if(c==='\"' || c==="'")quote=c;else if(c==='{')depth++;else if(c==='}')depth--;}
   if(depth)break;close--;const selector=text.slice(at,open).trim();at=close+1;if(selector.startsWith('@'))continue;
   const declarations=parser.parse(text.slice(open+1,close));for(const item of selector.split(','))rules.push({selector:item.trim(),declarations,specificity:specificity(item),order:order++});
  }
 }
 const styles=new WeakMap();
 const visit=(node,parent={})=>{
  if(node.nodeType!==1)return;
  const style={},winning=new Map();for(const name of inherited)if(parent[name]!==undefined)style[name]=parent[name];
  if(node.localName==='p'){style['margin-top']='1em';style['margin-bottom']='1em';}
  if(node.localName==='a'){style.color='#0000ee';style['text-decoration']='underline';}
  if(node.localName==='h1')style['font-size']='32px';
  if(node.localName==='h2')style['font-size']='24px';
  const apply=(declarations,specificity,order)=>{
   for(const [name,entry] of declarations){
    const pairs=(name==='margin' || name==='padding') ? (()=>{const v=entry.value.split(/\s+/);return ['top','right','bottom','left'].map((side,i)=>[name+'-'+side,[v[0],v[1]??v[0],v[2]??v[0],v[3]??v[1]??v[0]][i]]);})() : [[name,entry.value]];
    for(const [property,value] of pairs){const score=[entry.priority==='important'?1:0,...specificity,order],previous=winning.get(property);if(!previous || higher(score,previous)){style[property]=value==='inherit' ? parent[property] : value;winning.set(property,score);}}
   }
  };
  for(const rule of rules)if(matches(node,rule.selector))apply(rule.declarations,rule.specificity,rule.order);
  apply(node.style.sync().declarations,[1,0,0,0],order);
  const parentSize=cssLength(parent['font-size'],16,16);
  style['font-size']=cssLength(style['font-size'],parentSize,parentSize,parentSize,{width,height})+'px';
  styles.set(node,style);for(const child of node.children)visit(child,style);
 };
 for(const child of document.children ?? document.childNodes)visit(child,{});
 return styles;
}
