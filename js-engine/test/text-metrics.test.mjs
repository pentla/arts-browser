import {test} from 'node:test';import assert from 'node:assert/strict';
import {measureText,fontMetrics} from '../src/text-metrics.mjs';
import {Browser} from '../src/browser.mjs';
test('generic font metrics distinguish proportional/fixed advances and include kerning',()=>{
 assert.ok(measureText('WWWW',22,'system-ui')>measureText('iiii',22,'system-ui'));
 assert.ok(Math.abs(measureText('WWWW',22,'Menlo')-measureText('iiii',22,'Menlo'))<0.001);
 assert.ok(measureText('AV',22,'system-ui')<measureText('A',22,'system-ui')+measureText('V',22,'system-ui'));
 assert.equal(measureText('hello',22,"'not-installed', Menlo, monospace"),measureText('hello',22,'Menlo'));
});
test('font sizes and line metrics scale without page-specific coordinates',()=>{
 for(const size of [12,16,22,24,32,40]){
  const metrics=fontMetrics('system-ui',size);assert.ok(metrics.ascent>0 && metrics.descent>=0);assert.ok(metrics.lineHeight>=metrics.ascent+metrics.descent);
  assert.ok(measureText('Arbitrary text 123',size,'system-ui')>0);
 }
 assert.ok(measureText('Another page',32,'system-ui')>measureText('Another page',16,'system-ui'));
 assert.ok(Number.isFinite(measureText('😀',22,'system-ui')));
});
test('font smoothing and line box geometry are propagated through generic CSS/SVG',()=>{
 const b=new Browser().loadHTML('<html><head><style>body{font-family:system-ui;font-size:22px;-webkit-font-smoothing:antialiased}p{margin:0}</style></head><body><p>Independent sample</p></body></html>');
 const scene=b.render(),p=b.document.querySelector('p');assert.equal(scene.boxes.get(p).height,26);assert.match(b.toSVG(),/-webkit-font-smoothing:antialiased/);
 assert.ok(scene.commands.find(c=>c.type==='text').width>0);
});
