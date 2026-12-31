import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Browser } from '../src/browser.mjs';

test('regexp protocols compose through interpreted callbacks, DOM redraws, invalid/empty input and reload', () => {
  const source = readFileSync('fixtures/regexp-report.html', 'utf8');
  const browser = new Browser().loadHTML(source);
  const report = browser.document.getElementById('report');
  const expected = [
    {raw:' alpha:2, beta:5 ', report:'ALPHA=2|BETA=5 total=7', normalized:' #ALPHA:2, #BETA:5 ', first:7, labels:2, valid:true},
    {raw:'gamma:10', report:'GAMMA=10 total=10', normalized:'#GAMMA:10', first:6, labels:1, valid:true},
    {raw:'oops, delta:4', report:'invalid total=4', normalized:'#OOPS, #DELTA:4', first:12, labels:2, valid:false},
    {raw:'', report:'invalid total=0', normalized:'', first:-1, labels:0, valid:false},
  ];
  const check = index => {
    const value = expected[index % expected.length];
    assert.equal(report.textContent, value.report);
    assert.equal(browser.document.getElementById('source').textContent, value.raw);
    assert.equal(browser.document.getElementById('normalized').textContent, value.normalized);
    assert.equal(browser.document.getElementById('details').textContent, `first=${value.first} labels=${value.labels} empty=${value.raw.length + 1}`);
    assert.equal(browser.document.getElementById('report'), report);
    assert.equal(browser.evaluate('state.valid;'), value.valid);
    assert.equal(browser.evaluate('Object.isFrozen(state) && Object.isFrozen(state.pairs) && Array.isArray(state.pairs);'), true);
    assert.equal(browser.evaluate('digits.lastIndex === 999 && labels.lastIndex === 0 && boundaries.lastIndex === 0;'), true);
    assert.equal(browser.evaluate('calls.split === step + 1 && calls.search === step + 1 && calls.replace === step + 1;'), true);
    assert.ok(browser.render().commands.filter(command => command.type === 'text').map(command => command.text).join('').includes(value.report));
  };
  check(0);
  const before = browser.toSVG();
  for (let index = 1; index <= 10; index++) {
    const button = browser.render().hitRegions.find(region => region.node.id === 'advance');
    assert.ok(button);
    assert.equal(browser.clickAt(button.x + 1, button.y + 1), true);
    check(index);
  }
  assert.notEqual(browser.toSVG(), before);
  assert.match(browser.toSVG(), /invalid/);
  browser.loadHTML(source);
  assert.notEqual(browser.document.getElementById('report'), report);
  assert.equal(browser.document.getElementById('report').textContent, expected[0].report);
  assert.equal(browser.evaluate('step === 0 && calls.split === 1 && calls.search === 1 && calls.replace === 1;'), true);
});
