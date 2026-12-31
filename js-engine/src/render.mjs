import {measureText,fontMetrics} from './text-metrics.mjs';
export {measureText} from './text-metrics.mjs';
import {computeStyles,cssLength} from './css.mjs';
const hidden=new Set(['head','script','style','meta','link','title']);
const blocks=new Set(['html','body','div','p','h1','h2','h3','section','main','ul','li','header','footer']);
const escape=text=>String(text).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'})[c]);
export function layout(document,{width=800,height,loadImage=null}={}) {
 if(!Number.isFinite(width) || width<80 || height!==undefined && (!Number.isFinite(height) || height<1))throw new RangeError('Invalid viewport');
 const viewport={width,height:height ?? 600},styles=computeStyles(document,viewport),commands=[],hitRegions=[],boxes=new Map(),boxOrder=[];
 const bodyCSS=styles.get(document.body) ?? {},edge=bodyCSS['margin-left']!==undefined ? 0 : 16;
 let lineStart=edge,right=width-edge,x=edge,y=edge,lineHeight=24;
 const length=(value,reference,fallback=0,size=16)=>cssLength(value,reference,fallback,size,viewport);
 const normalLine=(css,size)=>css['font-family'] ? fontMetrics(css['font-family'],size)?.lineHeight ?? size*1.2 : size*1.4;
 const record=(node,box)=>{if(!boxes.has(node))boxOrder.push(node);boxes.set(node,box);};
 const newline=()=>{x=lineStart;y+=lineHeight;lineHeight=24;};
 function text(content,size,node,css={}) {
  const leading=length(css['line-height'],size,normalLine(css,size),size),metrics=css['font-family'] ? fontMetrics(css['font-family'],size) : null;
  const baseline=metrics ? metrics.ascent+(leading-metrics.ascent-metrics.descent)/2 : size;
  for(const word of content.replace(/\s+/g,' ').split(/( )/)){
   if(!word || x===lineStart && word===' ')continue;
   const w=measureText(word,size,css['font-family']);if(x+w>right && x>lineStart)newline();
   commands.push({type:'text',x,y:y+baseline,text:word,size,width:w,node,color:css.color,family:css['font-family'],weight:css['font-weight'],decoration:css['text-decoration'],smoothing:css['-webkit-font-smoothing']});
   x+=w;lineHeight=Math.max(lineHeight,leading);
  }
 }
 function visit(node,size=16,inherited={}) {
  if(node.nodeType===3){text(node.data,size,node,inherited);return;}
  if(node.nodeType!==1)return;
  const css=styles.get(node) ?? inherited;if(hidden.has(node.localName) || node.hasAttribute('hidden') || css.display==='none')return;
  size=length(css['font-size'],size,size,size);
  if(node.localName==='br'){newline();return;}
  if(node.localName==='img'){
   if(!loadImage){text(node.getAttribute('alt') ?? '',size,node,css);return;}
   const image=loadImage(node.getAttribute('src') ?? '');
   let w=length(css.width,right-lineStart,Number(node.getAttribute('width')) || NaN,size),h=length(css.height,viewport.height,Number(node.getAttribute('height')) || NaN,size);
   if(!Number.isFinite(w) && !Number.isFinite(h)){w=image.width;h=image.height;}else if(!Number.isFinite(w))w=h*image.width/image.height;else if(!Number.isFinite(h))h=w*image.height/image.width;
   if(x+w>right && x>lineStart)newline();const box={x,y,width:w,height:h};commands.push({type:'image',...box,href:image.href,node});record(node,box);x+=w;lineHeight=Math.max(lineHeight,h);return;
  }
  if(node.localName==='button'){
   const label=node.textContent.replace(/\s+/g,' ').trim(),w=length(css.width,right-lineStart,measureText(label,size,css['font-family'])+24,size),h=length(css.height,0,34,size);
   if(x+w>right && x>lineStart)newline();const region={x,y,width:w,height:h,node};commands.push({type:'rect',...region,fill:css['background-color']});
   commands.push({type:'text',x:x+12,y:y+22,text:label,size,width:measureText(label,size,css['font-family']),node,color:css.color,family:css['font-family'],weight:css['font-weight']});hitRegions.push(region);record(node,{x,y,width:w,height:h});x+=w+8;lineHeight=Math.max(lineHeight,h+6);return;
  }
  if(css.display==='flex'){
   if(x>lineStart)newline();const originX=x,originY=y,available=right-lineStart;
   const padding=side=>length(css['padding-'+side],available,0,size);
   const w=length(css.width,available,available,size),innerW=Math.max(0,w-padding('left')-padding('right')),column=css['flex-direction']==='column';
   const captures=[];
   for(const child of node.childNodes){
    if(child.nodeType===3 && !child.data.trim())continue;
    const saved={x,y,lineStart,right,lineHeight},start=commands.length,hitStart=hitRegions.length,boxStart=boxOrder.length;
    x=0;y=0;lineStart=0;right=innerW;lineHeight=normalLine(css,size);visit(child,size,css);
    let cw=0;for(let i=start;i<commands.length;i++){const c=commands[i];cw=Math.max(cw,c.x+(c.width ?? 0));}
    const ch=y+(x>lineStart ? lineHeight : 0);
    captures.push({child,start,end:commands.length,hitStart,hitEnd:hitRegions.length,boxStart,boxEnd:boxOrder.length,width:cw,height:ch});
    ({x,y,lineStart,right,lineHeight}=saved);
   }
   const gap=length(css.gap,available,0,size),sum=captures.reduce((n,c)=>n+(column ? c.height : c.width),0)+Math.max(0,captures.length-1)*gap;
   const naturalH=column ? sum : Math.max(0,...captures.map(c=>c.height));
   const h=Math.max(length(css.height,viewport.height,naturalH,size),length(css['min-height'],viewport.height,0,size),naturalH)+padding('top')+padding('bottom');
   let main=css['justify-content']==='center' ? Math.max(0,((column ? h-padding('top')-padding('bottom') : innerW)-sum)/2) : 0;
   for(const capture of captures){
    const cross=css['align-items']==='center' ? Math.max(0,((column ? innerW : h)- (column ? capture.width : capture.height))/2) : 0;
    const dx=originX+padding('left')+(column ? cross : main),dy=originY+padding('top')+(column ? main : cross);
    for(let i=capture.start;i<capture.end;i++){commands[i].x+=dx;commands[i].y+=dy;}
    for(let i=capture.hitStart;i<capture.hitEnd;i++){hitRegions[i].x+=dx;hitRegions[i].y+=dy;}
    for(let i=capture.boxStart;i<capture.boxEnd;i++){const box=boxes.get(boxOrder[i]);box.x+=dx;box.y+=dy;}
    if(capture.child.nodeType===1){const box=boxes.get(capture.child);if(box && css['align-items']==='center' && !styles.get(capture.child)?.width)box.width=capture.width;}
    main+=(column ? capture.height : capture.width)+gap;
   }
   if(css['background-color'])commands.splice(captures[0]?.start ?? commands.length,0,{type:'rect',x:originX,y:originY,width:w,height:h,fill:css['background-color'],stroke:'none',node});
   record(node,{x:originX,y:originY,width:w,height:h});x=lineStart;y=originY+h;lineHeight=24;return;
  }
  const block=css.display ? css.display==='block' : blocks.has(node.localName);
  if(block && x>lineStart)newline();
  const savedStart=lineStart,savedRight=right,baseY=y,baseX=x,start=commands.length;
  const dim=name=>length(css[name],savedRight-savedStart,0,size);
  if(block){lineStart+=dim('margin-left')+dim('padding-left');y+=dim('margin-top')+dim('padding-top');x=lineStart;right=Math.min(savedRight-dim('margin-right')-dim('padding-right'),lineStart+length(css.width,savedRight-savedStart,savedRight-lineStart,size));}
  const contentY=y,contentX=x;
  for(const child of node.childNodes)visit(child,size,css);
  if(block){
   if(x>lineStart)newline();y=Math.max(y,contentY+length(css.height,viewport.height,0,size));y+=dim('padding-bottom')+dim('margin-bottom');
   const box={x:savedStart+dim('margin-left'),y:baseY+dim('margin-top'),width:right-lineStart+dim('padding-left')+dim('padding-right'),height:y-baseY-dim('margin-top')-dim('margin-bottom')};record(node,box);
   if(css['background-color'])commands.splice(start,0,{type:'rect',...box,fill:css['background-color'],stroke:'none',node});
   lineStart=savedStart;right=savedRight;x=lineStart;
  }else record(node,{x:baseX,y:baseY,width:Math.max(0,x-contentX),height:lineHeight});
 }
 if(document.body)visit(document.body);else for(const child of document.childNodes)visit(child);
 return {width,height:Math.max(height ?? 0,Math.ceil(y+(height ? 0 : lineHeight+16))),commands,hitRegions,boxes};
}
export function toSVG(result){
 const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${result.width}" height="${result.height}" viewBox="0 0 ${result.width} ${result.height}">`,'<rect width="100%" height="100%" fill="white"/>'];
 for(const c of result.commands){
  if(c.type==='rect')parts.push(`<rect x="${c.x}" y="${c.y}" width="${c.width}" height="${c.height}" rx="${c.node?.localName==='button' ? 4 : 0}" fill="${escape(c.fill ?? '#e8edf5')}" stroke="${escape(c.stroke ?? '#53627a')}"/>`);
  else if(c.type==='image')parts.push(`<image x="${c.x}" y="${c.y}" width="${c.width}" height="${c.height}" href="${escape(c.href)}"/>`);
  else parts.push(`<text x="${c.x}" y="${c.y}" font-family="${escape(c.family ?? 'monospace')}" font-size="${c.size}" font-weight="${escape(c.weight ?? 'normal')}" fill="${escape(c.color ?? '#182336')}" style="-webkit-font-smoothing:${escape(c.smoothing ?? 'auto')}" text-decoration="${escape(c.decoration ?? 'none')}" textLength="${c.width}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${escape(c.text)}</text>`);
 }
 return parts.join('\n')+'\n</svg>\n';
}
export function hitTest(result,x,y){return [...result.hitRegions].reverse().find(box=>x>=box.x && y>=box.y && x<box.x+box.width && y<box.y+box.height)?.node ?? null;}
