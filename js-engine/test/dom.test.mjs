import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Document, BrowserEvent } from '../src/dom.mjs';

test('tree mutations preserve identity, order, siblings and parent pointers', () => {
  const d = new Document(), root = d.createElement('div');
  d.appendChild(root);
  const a = d.createElement('a'), b = d.createElement('b');
  root.appendChild(a); root.appendChild(b); root.insertBefore(b, a);
  assert.deepEqual(root.childNodes, [b, a]);
  assert.equal(b.nextSibling, a); assert.equal(a.previousSibling, b);
  assert.equal(a.isConnected, true);
  assert.throws(() => a.appendChild(root), /Hierarchy/);
  assert.throws(() => root.insertBefore(d.createElement('p'), d.createElement('p')), /NotFound/);
  root.removeChild(a); assert.equal(a.parentNode, null); assert.equal(a.isConnected, false);
});

test('fragments, text replacement and lookup work together', () => {
  const d = new Document(), root = d.createElement('html'); d.appendChild(root);
  const f = d.createDocumentFragment(), p = d.createElement('p');
  p.id = 'counter'; p.className = 'a b'; p.textContent = '0'; f.appendChild(p); root.appendChild(f);
  assert.equal(f.childNodes.length, 0);
  assert.equal(d.getElementById('counter'), p);
  assert.equal(d.querySelector('.b'), p);
  const old = p.firstChild;
  p.textContent = '1'; assert.equal(old.parentNode, null); assert.equal(root.textContent, '1');
  p.appendChild(d.createComment('hidden')); assert.equal(root.textContent, '1');
});

test('capture, target and bubbling support delegated listeners', () => {
  const d = new Document(), root = d.createElement('div'), button = d.createElement('button');
  d.appendChild(root); root.appendChild(button);
  const log = [];
  root.addEventListener('click', () => log.push('capture'), true);
  button.addEventListener('click', e => { assert.equal(e.target, button); log.push('target'); });
  const bubble = e => { assert.equal(e.currentTarget, root); log.push('bubble'); e.preventDefault(); };
  root.addEventListener('click', bubble, { once: true });
  const e = new BrowserEvent('click', { bubbles: true, cancelable: true });
  assert.equal(button.dispatchEvent(e), false); assert.equal(e.currentTarget, null);
  assert.deepEqual(log, ['capture', 'target', 'bubble']);
  log.length = 0; button.click(); assert.deepEqual(log, ['capture', 'target']);
});
