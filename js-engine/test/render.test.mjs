import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Browser } from '../src/browser.mjs';

test('own renderer excludes hidden content, escapes SVG and wraps text', () => {
  const b = new Browser().loadHTML('<html><head><title>private title</title></head><body><p>&lt;hello&gt; &amp; world</p><div hidden>hidden content</div></body></html>');
  const svg = b.toSVG({ width: 100 });
  assert.match(svg, /&lt;hello&gt;/); assert.match(svg, /&amp;/);
  assert.doesNotMatch(svg, /private title|hidden content/);
  const lines = new Set(b.render({ width: 100 }).commands.filter(c => c.type === 'text').map(c => c.y));
  assert.ok(lines.size > 1);
});

test('coordinate hit testing runs interpreted handlers and redraws changed state', () => {
  const b = new Browser().loadHTML(readFileSync('fixtures/dom-counter.html', 'utf8'));
  const before = b.toSVG();
  const button = b.render().hitRegions[0];
  assert.equal(b.clickAt(-1, -1), false);
  for (let i = 1; i <= 3; i++) {
    assert.equal(b.clickAt(button.x + 1, button.y + 1), true);
    assert.equal(b.document.getElementById('count').textContent, String(i));
  }
  assert.notEqual(b.toSVG(), before);
  assert.match(b.toSVG(), />3<\/text>/);
});
