import data from './font-metrics.json' with {type:'json'};

// Cached native font advances are platform primitives, not page layout results.
// The interpreter and line/box layout never invoke a host browser.
function face(family) {
 for(const raw of (family ?? 'monospace').split(',')) {
  const name=raw.trim().replace(/^['"]|['"]$/g,'');
  if(['-apple-system','BlinkMacSystemFont','system-ui'].includes(name))return 'system-ui';
  if(/^(Menlo|Monaco)$/i.test(name))return 'Menlo';
  if(/^(Courier|Courier New|monospace)$/i.test(name))return 'Courier';
  if(/^(Arial|Helvetica|sans-serif)$/i.test(name))return 'Arial';
 }
 return null;
}
export function fontMetrics(family,size) {
 const tables=data.faces[face(family)];if(!tables)return null;
 const key=Object.keys(tables).reduce((best,key)=>Math.abs(Number(key)-size)<Math.abs(Number(best)-size) ? key : best);
 const table=tables[key],scale=size/Number(key);
 return {table,scale,ascent:table.ascent*scale,descent:table.descent*scale,leading:table.leading*scale,lineHeight:Math.ceil((table.ascent+table.descent+table.leading)*scale)};
}
export function measureText(text,size,family='monospace') {
 const metrics=fontMetrics(family,size);
 if(!metrics)return text.length*size*.6;
 let width=0,previous='';
 for(const character of text){width+=(metrics.table.advances[character] ?? size*.6/metrics.scale)+(metrics.table.kerning[previous+character] ?? 0);previous=character;}
 return width*metrics.scale;
}
