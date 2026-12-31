import { InlineStyle } from './style.mjs';
import { isOwned, getData } from './values.mjs';

// A small, owned DOM implementation. No host browser DOM is used.
export class BrowserEvent {
  constructor(type, options = {}) {
    this.type = type;
    this.bubbles = options.bubbles ?? false;
    this.cancelable = options.cancelable ?? false;
    this.composed = options.composed ?? false;
    this._passive = false;
    this.defaultPrevented = false;
    this.target = null;
    this.currentTarget = null;
    this.eventPhase = 0;
    this.isTrusted = false;
    this.timeStamp = options.timeStamp ?? 0;
    this._stopped = false;
  }
  preventDefault() { if (this.cancelable && !this._passive) this.defaultPrevented = true; }
  stopPropagation() { this._stopped = true; }
  stopImmediatePropagation() { this._immediate = true; this._stopped = true; }
  composedPath() { return [...(this._path ?? [])]; }
}

export class Node {
  constructor(type, name, document) {
    this.nodeType = type;
    this.nodeName = name;
    this.ownerDocument = document;
    this.parentNode = null;
    this.childNodes = [];
    this._listeners = new Map();
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() {
    return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null;
  }
  get previousSibling() {
    return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) - 1] ?? null;
  }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
  get isConnected() {
    let root = this;
    while (root.parentNode) root = root.parentNode;
    return root.nodeType === 9;
  }
  contains(other) { return this === other || this.childNodes.some(child => child.contains(other)); }
  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, before) {
    if (!(child instanceof Node)) throw new TypeError('Expected a Node');
    if (before !== null && before.parentNode !== this) throw new Error('NotFoundError');
    if (child === this || child.contains(this)) throw new Error('HierarchyRequestError');
    if (child === before) return child;
    if (child.nodeType === 11) {
      for (const item of [...child.childNodes]) this.insertBefore(item, before);
      return child;
    }
    child.parentNode?.removeChild(child);
    const index = before === null ? this.childNodes.length : this.childNodes.indexOf(before);
    this.childNodes.splice(index, 0, child);
    child.parentNode = this;
    const adopt = node => { node.ownerDocument=this.nodeType===9 ? this : this.ownerDocument; for(const nested of node.childNodes)adopt(nested); };
    adopt(child);
    return child;
  }
  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index < 0) throw new Error('NotFoundError');
    this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }
  replaceChild(child, old) { this.insertBefore(child, old); this.removeChild(old); return old; }
  cloneNode(deep = false) {
    const document=this.nodeType===9 ? new Document() : this.ownerDocument;
    const clone=this.nodeType===9 ? document : this.nodeType===1 ? new Element(this.localName,document,this.namespaceURI) : new Node(this.nodeType,this.nodeName,document);
    if(this.nodeType===1){for(const [name,value] of this.attributes)clone.setAttribute(name,value);clone._value=this._value;clone._checked=this._checked;}
    if(this.nodeType===3 || this.nodeType===8)clone.data=this.data;
    if(deep)for(const child of this.childNodes)clone.appendChild(child.cloneNode(true));
    return clone;
  }
  remove() { this.parentNode?.removeChild(this); }
  get textContent() {
    if (this.nodeType === 3 || this.nodeType === 8) return this.data;
    return this.childNodes.filter(child => child.nodeType !== 8).map(child => child.textContent).join('');
  }
  set textContent(value) {
    if (this.nodeType === 3 || this.nodeType === 8) { this.data = String(value ?? ''); return; }
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    if (value !== '' && value != null) this.appendChild(this.ownerDocument.createTextNode(String(value)));
  }
  get nodeValue() { return this.nodeType === 3 || this.nodeType === 8 ? this.data : null; }
  set nodeValue(value) { if (this.nodeType === 3 || this.nodeType === 8) this.data = String(value ?? ''); }
  addEventListener(type, callback, options = {}) {
    if (!callback) return;
    const capture = typeof options === 'boolean' ? options : !!options.capture;
    const list = this._listeners.get(type) ?? [];
    if (!list.some(item => item.callback === callback && item.capture === capture)) {
      list.push({ callback, capture, once: !!options.once, passive: !!options.passive });
    }
    this._listeners.set(type, list);
  }
  removeEventListener(type, callback, options = {}) {
    const capture = typeof options === 'boolean' ? options : !!options.capture;
    this._listeners.set(type, (this._listeners.get(type) ?? []).filter(item => item.callback !== callback || item.capture !== capture));
  }
  dispatchEvent(event) {
    if (!(event instanceof BrowserEvent)) throw new TypeError('Expected a BrowserEvent');
    event.target = this; event._stopped=false; event._immediate=false;
    const path = [];
    for (let node = this; node; node = node.parentNode) path.push(node);
    event._path=path;
    const invoke = (node, capture) => {
      event.eventPhase=node===this ? 2 : capture ? 1 : 3;
      event.currentTarget = node;
      for (const item of [...(node._listeners.get(event.type) ?? [])]) {
        if(event._immediate)break;
        if (item.capture !== capture || !(node._listeners.get(event.type) ?? []).includes(item)) continue;
        if (item.once) node.removeEventListener(event.type, item.callback, item.capture);
        event._passive = item.passive;
        try {
          if (typeof item.callback === 'function') Reflect.apply(item.callback, node, [event]);
          else {
            const handler = isOwned(item.callback) ? getData(item.callback, 'handleEvent') : item.callback.handleEvent;
            if (typeof handler !== 'function') throw new TypeError('Event listener handleEvent is not callable');
            Reflect.apply(handler, item.callback, [event]);
          }
        } finally { event._passive = false; }
      }
    };
    try {
      for (const node of path.slice(1).reverse()) { invoke(node, true); if (event._stopped) return !event.defaultPrevented; }
      invoke(this, true);
      invoke(this, false);
      if (event.bubbles && !event._stopped) {
        for (const node of path.slice(1)) { invoke(node, false); if (event._stopped) break; }
      }
      return !event.defaultPrevented;
    } finally { event.currentTarget = null; event.eventPhase=0; event._path=[]; }
  }
}

export class Element extends Node {
  constructor(tag, document, namespace = 'http://www.w3.org/1999/xhtml') {
    super(1, tag.toUpperCase(), document);
    this.tagName = this.nodeName;
    this.localName = tag.toLowerCase();
    this.namespaceURI = namespace;
    this.attributes = new Map();
    this._style = new InlineStyle(() => this.getAttribute('style') ?? '', text => this.attributes.set('style', text));
  }
  get style() { return this._style; }
  set style(value) { this._style.cssText = value == null ? '' : String(value); }
  get children() { return this.childNodes.filter(child => child.nodeType === 1); }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') ?? ''; }
  set className(value) { this.setAttribute('class', value); }
  setAttribute(name, value) { this.attributes.set(name.toLowerCase(), String(value)); }
  getAttribute(name) { return this.attributes.get(name.toLowerCase()) ?? null; }
  hasAttribute(name) { return this.attributes.has(name.toLowerCase()); }
  removeAttribute(name) { this.attributes.delete(name.toLowerCase()); }
  get defaultValue() { return this.localName==='textarea' ? this.textContent : this.getAttribute('value') ?? ''; }
  set defaultValue(value) { if(this.localName==='textarea')this.textContent=value;else this.setAttribute('value',value); }
  get value() { return this._value ?? (this.type==='checkbox' || this.type==='radio' ? this.getAttribute('value') ?? 'on' : this.defaultValue); }
  set value(value) { this._value=String(value ?? ''); }
  get type() { return this.getAttribute('type') ?? (this.localName==='input' ? 'text' : this.localName==='button' ? 'submit' : ''); }
  set type(value) { this.setAttribute('type',value); }
  get defaultChecked() { return this.hasAttribute('checked'); }
  set defaultChecked(value) { if(value)this.setAttribute('checked','');else this.removeAttribute('checked'); }
  get checked() { return this._checked ?? this.defaultChecked; }
  set checked(value) { this._checked=!!value; }
  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(value) { if(value)this.setAttribute('disabled','');else this.removeAttribute('disabled'); }
  focus() {
    if(this.disabled || this.ownerDocument.activeElement===this)return;
    this.ownerDocument._activeElement?.blur();this.ownerDocument._activeElement=this;
    this.dispatchEvent(new BrowserEvent('focus'));this.dispatchEvent(new BrowserEvent('focusin',{bubbles:true}));
  }
  blur() {
    if(this.ownerDocument._activeElement!==this)return;
    this.ownerDocument._activeElement=null;
    this.dispatchEvent(new BrowserEvent('blur'));this.dispatchEvent(new BrowserEvent('focusout',{bubbles:true}));
  }
  click() {
    if(this.disabled)return;
    const old=this.checked,toggle=this.localName==='input' && this.type==='checkbox';
    if(toggle)this.checked=!old;
    if(!this.dispatchEvent(new BrowserEvent('click', {bubbles:true,cancelable:true})) && toggle)this.checked=old;
  }

  querySelector(selector) { return query(this, selector)[0] ?? null; }
  querySelectorAll(selector) { return query(this, selector); }
}

function query(root, selector) {
  if (!/^(#[\w-]+|\.[\w-]+|[\w-]+|\*)$/.test(selector)) throw new Error(`Unsupported selector: ${selector}`);
  const match = node => selector === '*' || (selector[0] === '#' ? node.id === selector.slice(1)
    : selector[0] === '.' ? node.className.split(/\s+/).includes(selector.slice(1)) : node.localName === selector.toLowerCase());
  const found = [];
  const visit = node => {
    for (const child of node.childNodes) {
      if (child.nodeType === 1 && match(child)) found.push(child);
      visit(child);
    }
  };
  visit(root);
  return found;
}

export class Document extends Node {
  constructor() { super(9, '#document', null); this.readyState = 'loading'; }
  createElement(tag) { return new Element(tag, this); }
  createElementNS(namespace, tag) { return new Element(tag, this, namespace); }
  createTextNode(data) { const node = new Node(3, '#text', this); node.data = String(data); return node; }
  createComment(data) { const node = new Node(8, '#comment', this); node.data = String(data); return node; }
  createDocumentFragment() { return new Node(11, '#document-fragment', this); }
  get activeElement() { return this._activeElement?.isConnected ? this._activeElement : this.body ?? this.documentElement; }
  get documentElement() { return this.childNodes.find(node => node.nodeType === 1) ?? null; }
  get head() { return this.querySelector('head'); }
  get body() { return this.querySelector('body'); }
  getElementById(id) { return query(this, '*').find(node => node.id === String(id)) ?? null; }
  querySelector(selector) { return query(this, selector)[0] ?? null; }
  querySelectorAll(selector) { return query(this, selector); }
}
