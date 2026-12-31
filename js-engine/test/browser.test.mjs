import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Browser } from '../src/browser.mjs';
import { parseHTML } from '../src/html.mjs';

test('HTML parser preserves attributes, void tags, entities, comments and raw scripts', () => {
  const d = parseHTML('<!doctype html><html><head><title>A &amp; B</title></head><body><input disabled><p id="a" title="x > y">&#65;&#x42;&lt;</p><!--c--><script>if (1 < 2) { "&amp;"; }</script></body></html>');
  assert.equal(d.querySelector('title').textContent, 'A & B');
  assert.equal(d.getElementById('a').textContent, 'AB<');
  assert.equal(d.getElementById('a').getAttribute('title'), 'x > y');
  assert.equal(d.querySelector('input').hasAttribute('disabled'), true);
  assert.equal(d.querySelector('p').parentNode, d.body);
  assert.match(d.querySelector('script').textContent, /1 < 2/);
  assert.match(d.querySelector('script').textContent, /&amp;/);
});

test('owned HTML + DOM + JavaScript interpreter runs the real counter fixture repeatedly', () => {
  const browser = new Browser().loadHTML(readFileSync('fixtures/dom-counter.html', 'utf8'));
  const count = browser.document.getElementById('count');
  assert.equal(count.textContent, '0');
  for (let i = 1; i <= 10; i++) { browser.click('#increment'); assert.equal(count.textContent, String(i)); }
  assert.equal(browser.document.readyState, 'complete');
  assert.equal(browser.evaluate('window === self'), true);
});

test('reload creates a fresh document and execution context', () => {
  const b = new Browser().loadHTML('<html><body><script>var secret = 42;</script></body></html>');
  assert.equal(b.evaluate('secret'), 42);
  b.loadHTML('<html><body>fresh</body></html>');
  assert.equal(b.evaluate('typeof secret'), 'undefined');
  assert.equal(b.document.body.textContent, 'fresh');
});

test('unsupported resources and runaway scripts fail explicitly', () => {
  assert.throws(() => new Browser().loadHTML('<script src="remote.js"></script>'), /External scripts/);
  assert.throws(() => new Browser().loadHTML('<script type="module"></script>'), /Unsupported script/);
  assert.throws(() => new Browser().loadHTML('<script>while(true) {}</script>'), /step limit/);
});
