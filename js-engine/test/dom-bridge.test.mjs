import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Browser } from '../src/browser.mjs';
const page = () => new Browser().loadHTML('<html><body><div id="parent"><button id="button">go</button></div></body></html>');

test('owned Event options and listener dictionaries preserve event/target/currentTarget identity', () => {
  const b = page();
  assert.equal(b.evaluate('var parent = document.getElementById("parent"); var button = document.getElementById("button"); var saved; var log = ""; var event = new Event("demo",{bubbles:true,cancelable:true,composed:true}); parent.addEventListener("demo",function (e) { saved = e; log += "P"; if (this === parent && e.currentTarget === parent && e.target === button) e.preventDefault(); },{capture:true,once:true}); var first = button.dispatchEvent(event); first === false && saved === event && event.defaultPrevented && event.composed && event.currentTarget === null && log === "P";'), true);
  assert.equal(b.evaluate('button.dispatchEvent(new Event("demo",{bubbles:true})); log;'), 'P');
  assert.equal(b.evaluate('event instanceof Event && button instanceof Node && button instanceof Element && button instanceof HTMLElement;'), true);
});

test('callback identity is retained across add/remove, duplicates and owned handleEvent listeners', () => {
  const b = page();
  assert.equal(b.evaluate('var button = document.getElementById("button"); var n = 0; function cb() { n++; } button.addEventListener("x",cb,{capture:false}); button.addEventListener("x",cb,{capture:false,once:true}); button.dispatchEvent(new Event("x")); button.removeEventListener("x",cb,{capture:false}); button.dispatchEvent(new Event("x")); n;'), 1);
  assert.equal(b.evaluate('var listener = {n:0, handleEvent:function (e) { this.n++; saved = e; }}; var saved; var e = new Event("x"); button.addEventListener("x",listener,{once:true}); button.dispatchEvent(e); button.dispatchEvent(e); listener.n === 1 && saved === e;'), true);
  assert.equal(b.evaluate('button.addEventListener("x",listener); button.removeEventListener("x",listener); button.dispatchEvent(new Event("x")); listener.n;'), 1);
});

test('dictionary getters run once in conversion order and options are snapshotted', () => {
  const b = page();
  assert.equal(b.evaluate('var log = ""; var options = {}; Object.defineProperty(options,"capture",{get:function () { log += "C"; return true; }}); Object.defineProperty(options,"once",{get:function () { log += "O"; return true; }}); Object.defineProperty(options,"passive",{get:function () { log += "P"; return false; }}); var button = document.getElementById("button"); var n = 0; button.addEventListener("x",function () { n++; },options); button.dispatchEvent(new Event("x")); button.dispatchEvent(new Event("x")); log === "COP" && n === 1;'), true);
  assert.equal(b.evaluate('var initLog = ""; var init = {}; Object.defineProperty(init,"bubbles",{get:function () { initLog += "B"; return true; }}); Object.defineProperty(init,"cancelable",{get:function () { initLog += "C"; return true; }}); Object.defineProperty(init,"composed",{get:function () { initLog += "M"; return true; }}); var event = new Event({toString:function () { return "custom"; }},init); initLog === "BCM" && event.type === "custom";'), true);
});

test('passive listeners cannot cancel an event while a later active listener can', () => {
  const b = page();
  assert.equal(b.evaluate('var button = document.getElementById("button"); var passiveSaw; button.addEventListener("x",function (e) { e.preventDefault(); passiveSaw = e.defaultPrevented; },{passive:true}); var event = new Event("x",{cancelable:true}); button.dispatchEvent(event); !passiveSaw && !event.defaultPrevented;'), true);
  assert.equal(b.evaluate('button.addEventListener("x",function (e) { e.preventDefault(); }); button.dispatchEvent(event); event.defaultPrevented;'), true);
});

test('DOM method adapters are stable and callable through owned Function methods', () => {
  const b = page();
  assert.equal(b.evaluate('var button = document.getElementById("button"); button.addEventListener === Node.prototype.addEventListener && button.addEventListener.constructor === Function && button.constructor === Element;'), true);
  assert.equal(b.evaluate('var n = 0; Node.prototype.addEventListener.call(button,"x",function () { n++; },true); button.dispatchEvent(new Event("x")); n;'), 1);
  assert.throws(() => b.evaluate('Node.prototype.appendChild.call({},document.body);'), /Invalid DOM method receiver/);
  assert.throws(() => b.evaluate('new Node();'), /constructor/);
  assert.throws(() => b.evaluate('Event("x");'), /requires new/);
  assert.throws(() => b.evaluate('new Event();'), /required/);
});

test('DOM string arguments and setters invoke owned conversion without cloning nodes', () => {
  const b = page();
  assert.equal(b.evaluate('var label = {toString:function () { return "button"; }}; var button = document.getElementById(label); var text = {toString:function () { return "changed"; }}; button.textContent = text; button.setAttribute("title",text); button === document.querySelector("#button") && button.textContent === "changed" && button.getAttribute("title") === "changed";'), true);
  assert.equal(b.evaluate('var child = document.createElement({toString:function () { return "span"; }}); child.id = {toString:function () { return "owned-id"; }}; button.appendChild(child) === child && document.getElementById("owned-id") === child;'), true);
  assert.equal(b.evaluate('var snapshot = document.querySelectorAll("button"); Array.isArray(snapshot) && snapshot[0] === button;'), true);
});

test('listener adaptation also works for coordinate clicks and interpreted execution budgets', () => {
  const b = page();
  b.evaluate('var button = document.getElementById("button"); var n = 0; button.addEventListener("click",{handleEvent:function () { n++; button.textContent = String(n); }},{once:true});');
  const box = b.render().hitRegions[0];
  b.clickAt(box.x + 1, box.y + 1); b.clickAt(box.x + 1, box.y + 1);
  assert.equal(b.evaluate('n;'), 1);
  assert.equal(b.document.getElementById('button').textContent, '1');
  b.evaluate('button.addEventListener("click",function () { while (true) {} });');
  b.runtime.maxSteps = 1000;
  assert.throws(() => b.click('#button'), /step limit/);
});
