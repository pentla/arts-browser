// Inline declaration storage only; this does not implement cascade or layout.
export const styleProperties = ['animation','animationName','transition','transitionProperty','display','position','color','background','backgroundColor','width','height','minWidth','minHeight','maxWidth','maxHeight','margin','marginTop','marginRight','marginBottom','marginLeft','padding','paddingTop','paddingRight','paddingBottom','paddingLeft','border','borderColor','borderWidth','font','fontSize','fontWeight','fontFamily','lineHeight','textAlign','textDecoration','opacity','overflow','visibility','transform','top','right','bottom','left','zIndex','float','flexDirection','alignItems','justifyContent','gap','objectFit','pointerEvents','-webkit-font-smoothing','-moz-osx-font-smoothing'];
export const cssName = name => name === 'cssFloat' ? 'float' : name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
const supported = new Set(styleProperties.map(cssName));
const normalize = name => name.startsWith('--') ? name : name.toLowerCase();
const allowed = name => name.startsWith('--') && name.length > 2 || supported.has(name);

export class InlineStyle {
  constructor(read,write) { this.read=read;this.write=write;this.raw=null;this.declarations=new Map(); }
  sync(tick=()=>{}) {
    const text=this.read();
    if (text!==this.raw) {this.declarations=this.parse(text,tick);this.raw=text;}
    return this;
  }
  parse(text,tick=()=>{}) {
    const declarations=new Map();let start=0,quote=null,depth=0,comment=false,clean='';
    // Strip comments without splitting delimiters inside quotes/functions.
    const parts=[];
    for(let index=0;index<text.length;index++) {
      tick();const char=text[index],next=text[index+1];
      if(comment){if(char==='*' && next==='/'){comment=false;index++;}continue;}
      if(quote){clean+=char;if(char==='\\' && next!==undefined){clean+=next;index++;}else if(char===quote)quote=null;continue;}
      if(char==='/' && next==='*'){comment=true;index++;continue;}
      if(char==='"' || char==="'"){quote=char;clean+=char;continue;}
      if(char==='(')depth++;if(char===')')depth=Math.max(0,depth-1);
      if(char===';' && depth===0){parts.push(clean);clean='';}else clean+=char;
    }
    parts.push(clean);
    for(const part of parts){
      tick();start=part.indexOf(':');if(start<0)continue;
      const name=normalize(part.slice(0,start).trim());let value=part.slice(start+1).trim(),priority='';
      const important=/!\s*important\s*$/i.exec(value);
      if(important){value=value.slice(0,important.index).trim();priority='important';}
      if(!allowed(name) || !value || declarations.get(name)?.priority==='important' && !priority)continue;
      declarations.set(name,{value,priority});
    }
    return declarations;
  }
  serialize(tick=()=>{}) {const values=[];for(const [name,entry] of this.declarations){tick();values.push(`${name}: ${entry.value}${entry.priority ? ' !important' : ''};`);}return values.join(' ');}
  commit(tick=()=>{}) {this.raw=this.serialize(tick);this.write(this.raw);}
  replace(text,tick=()=>{}) {this.declarations=this.parse(text,tick);this.commit(tick);}
  get cssText(){this.sync();return this.serialize();}
  set cssText(text){this.replace(String(text));}
  get length(){return this.sync().declarations.size;}
  item(index){return [...this.sync().declarations.keys()][index] ?? '';}
  getPropertyValue(name){return this.sync().declarations.get(normalize(name))?.value ?? '';}
  getPropertyPriority(name){return this.sync().declarations.get(normalize(name))?.priority ?? '';}
  setProperty(name,value,priority='',tick=()=>{}) {
    this.sync(tick);name=normalize(name);priority=priority.toLowerCase();
    if(!allowed(name))return;
    if(value===''){this.removeProperty(name,tick);return;}
    if(priority && priority!=='important')return;
    this.declarations.set(name,{value,priority});this.commit(tick);
  }
  removeProperty(name,tick=()=>{}) {this.sync(tick);name=normalize(name);const old=this.declarations.get(name)?.value ?? '';this.declarations.delete(name);this.commit(tick);return old;}
}

for (const name of [...styleProperties,'cssFloat']) {
  const property=cssName(name);
  for(const key of new Set([name,property])) Object.defineProperty(InlineStyle.prototype,key,{
    get(){return this.getPropertyValue(property);},
    set(value){this.setProperty(property,value==null ? '' : String(value));},
    enumerable:true,configurable:true,
  });
}
