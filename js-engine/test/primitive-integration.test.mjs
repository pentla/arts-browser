import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Browser } from '../src/browser.mjs';

test('HTML page combines owned boxing, conversion, bound callbacks and immutable reports across redraws', () => {
  const browser = new Browser().loadHTML(readFileSync('fixtures/primitive-report.html', 'utf8'));
  const report = browser.document.getElementById('report');
  assert.equal(report.textContent, 'A=3|B=5');
  assert.equal(browser.document.getElementById('shape').textContent, '0,1:true');
  assert.equal(browser.evaluate('Object.isFrozen(state);'), true);
  assert.equal(browser.evaluate('state.values instanceof Array && rows[0].value instanceof Number;'), true);
  for (let i = 1; i <= 3; i++) {
    browser.click('#advance');
    assert.equal(report.textContent, `A=${3 + i}|B=${5 + i}`);
    assert.equal(browser.document.getElementById('report'), report);
    assert.equal(browser.evaluate('Object.isFrozen(state);'), true);
  }
  assert.match(browser.toSVG(), /A=6\|B=8/);
  browser.loadHTML(readFileSync('fixtures/primitive-report.html', 'utf8'));
  assert.equal(browser.document.getElementById('report').textContent, 'A=3|B=5');
});
