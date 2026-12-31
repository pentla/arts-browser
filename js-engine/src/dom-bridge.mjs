import { styleProperties, cssName } from './style.mjs';
import { Node, Element, BrowserEvent } from './dom.mjs';
import { createObject, isOwned, isObjectValue, defineData, defineProperty, getData } from './values.mjs';

// Explicit adapters for our DOM classes, preserving nodes, events and callbacks.
// Arbitrary native objects are not cloned or implicitly exposed as owned objects.
export function installDOMBridge(runtime) {
  const read = (value, key) => isOwned(value) ? getData(value, key) : value?.[key];
  const options = (value, fields) => {
    const result = {};
    for (const field of fields) result[field] = !!read(value, field);
    return result;
  };
  const methods = new Map();
  const backingFields = new WeakMap();
  const textMethods = new Set(['createElement', 'createTextNode', 'createComment', 'getElementById', 'querySelector', 'querySelectorAll', 'getAttribute', 'hasAttribute', 'removeAttribute']);
  const wrap = (fn, name) => {
    if (methods.has(fn)) return methods.get(fn);
    const wrapped = runtime.builtin(name, (receiver, args) => {
      if (!(receiver instanceof Node) && !(receiver instanceof BrowserEvent)) throw new TypeError('Invalid DOM method receiver');
      const values = [...args];
      if (textMethods.has(name)) values[0] = runtime.toString(values[0]);
      if (name === 'createElementNS' || name === 'setAttribute') {
        values[0] = name === 'createElementNS' && values[0] == null ? null : runtime.toString(values[0]); values[1] = runtime.toString(values[1]);
      }
      if (name === 'addEventListener' || name === 'removeEventListener') {
        values[0] = runtime.toString(values[0]);
        if (values[1] != null && !isObjectValue(values[1])) throw new TypeError('Event listener must be a function or object');
        const input = values[2];
        values[2] = input != null && !isObjectValue(input) ? !!input : options(input, name === 'addEventListener' ? ['capture', 'once', 'passive'] : ['capture']);
      }
      const result = Reflect.apply(fn, receiver, values);
      // querySelectorAll is a snapshot. Live NodeList/HTMLCollection adapters are later work.
      return ['querySelectorAll','composedPath'].includes(name) ? runtime.arrayFrom(result) : result;
    });
    methods.set(fn, wrapped);
    return wrapped;
  };
  const nodePrototype = createObject(runtime.objectPrototype);
  const elementPrototype = createObject(nodePrototype);
  const eventPrototype = createObject(runtime.objectPrototype);
  const illegal = () => { throw new TypeError('Illegal DOM constructor'); };
  const NodeConstructor = runtime.builtin('Node', illegal);
  const ElementConstructor = runtime.builtin('Element', illegal);
  const IFrameConstructor = runtime.builtin('HTMLIFrameElement', illegal);
  const iframePrototype = createObject(elementPrototype);
  defineData(IFrameConstructor,'prototype',iframePrototype,{writable:false,enumerable:false,configurable:false});
  defineData(iframePrototype,'constructor',IFrameConstructor,{enumerable:false});
  runtime.functions.get(IFrameConstructor).nativeInstanceOf = value => value instanceof Element && value.localName === 'iframe';
  const EventConstructor = runtime.builtin('Event', () => { throw new TypeError('Event constructor requires new'); }, {
    length: 1,
    construct: args => {
      if (args.length === 0) throw new TypeError('Event type is required');
      const type = runtime.toString(args[0]);
      if (args[1] != null && !isObjectValue(args[1])) throw new TypeError('Event options must be a dictionary');
      return new BrowserEvent(type, options(args[1], ['bubbles', 'cancelable', 'composed']));
    },
  });
  for (const [constructor, prototype, accepts] of [
    [NodeConstructor, nodePrototype, value => value instanceof Node],
    [ElementConstructor, elementPrototype, value => value instanceof Element],
    [EventConstructor, eventPrototype, value => value instanceof BrowserEvent],
  ]) {
    defineData(constructor, 'prototype', prototype, { writable: false, enumerable: false, configurable: false });
    defineData(prototype, 'constructor', constructor, { enumerable: false });
    runtime.functions.get(constructor).nativeInstanceOf = accepts;
  }
  for (const [prototype, nativePrototype] of [[nodePrototype, Node.prototype], [elementPrototype, Element.prototype], [eventPrototype, BrowserEvent.prototype]]) {
    for (const name of Object.getOwnPropertyNames(nativePrototype)) {
      const descriptor = Object.getOwnPropertyDescriptor(nativePrototype, name);
      if (name !== 'constructor' && typeof descriptor.value === 'function') defineData(prototype, name, wrap(descriptor.value, name), { enumerable: false });
    }
  }
  const stylePrototype = createObject(runtime.objectPrototype), styleObjects = new WeakMap(), styleSlots = new WeakMap();
  const styleOf = receiver => {
    const style=styleSlots.get(receiver);
    if(!style)throw new TypeError('Expected style receiver');
    return style.sync(() => runtime.tick());
  };
  const text = value => value == null ? '' : runtime.toString(value);
  const styleMethod = (name,length,callback) => defineData(stylePrototype,name,runtime.builtin(name,callback,{length}),{enumerable:false});
  styleMethod('getPropertyValue',1,(receiver,args)=>styleOf(receiver).getPropertyValue(runtime.toString(args[0])));
  styleMethod('getPropertyPriority',1,(receiver,args)=>styleOf(receiver).getPropertyPriority(runtime.toString(args[0])));
  styleMethod('setProperty',2,(receiver,args)=>styleOf(receiver).setProperty(runtime.toString(args[0]),text(args[1]),text(args[2]),()=>runtime.tick()));
  styleMethod('removeProperty',1,(receiver,args)=>styleOf(receiver).removeProperty(runtime.toString(args[0]),()=>runtime.tick()));
  styleMethod('item',1,(receiver,args)=>styleOf(receiver).item(runtime.toUint32(args[0])));
  defineProperty(stylePrototype,'length',{get:runtime.builtin('get length',receiver=>styleOf(receiver).length),enumerable:true,configurable:true});
  defineProperty(stylePrototype,'cssText',{get:runtime.builtin('get cssText',receiver=>styleOf(receiver).serialize(()=>runtime.tick())),set:runtime.builtin('set cssText',(receiver,args)=>styleOf(receiver).replace(text(args[0]),()=>runtime.tick())),enumerable:true,configurable:true});
  for(const name of [...styleProperties,'cssFloat']) {
    const property=cssName(name);
    for(const key of new Set([name,property])) defineProperty(stylePrototype,key,{get:runtime.builtin(`get ${key}`,receiver=>styleOf(receiver).getPropertyValue(property)),set:runtime.builtin(`set ${key}`,(receiver,args)=>styleOf(receiver).setProperty(property,text(args[0]),'',()=>runtime.tick())),enumerable:true,configurable:true});
  }
  defineData(stylePrototype,runtime.wellKnownSymbols.toStringTag,'CSSStyleDeclaration',{writable:false,enumerable:false});
  const styleObject = element => {
    if(!styleObjects.has(element)) {const object=createObject(stylePrototype);styleObjects.set(element,object);styleSlots.set(object,element.style);}
    return styleObjects.get(element);
  };
  runtime.nativeHas = (object, key) => object instanceof Node || object instanceof BrowserEvent ? key in object : null;
  runtime.nativeReference = (object, key) => {
    if (!(object instanceof Node) && !(object instanceof BrowserEvent)) return null;
    if (!backingFields.has(object)) backingFields.set(object, new Set(Object.getOwnPropertyNames(object)));
    if (object instanceof Element && key === 'style') return {receiver:object,delete:()=>true,get:()=>styleObject(object),set:value=>{object.style.sync(()=>runtime.tick()).replace(text(value),()=>runtime.tick());return value;}};
    if (key === 'constructor') return { delete: () => true, get: () => object instanceof BrowserEvent ? EventConstructor : object instanceof Element ? object.localName === 'iframe' ? IFrameConstructor : ElementConstructor : NodeConstructor, set: () => { throw new TypeError('DOM constructor assignment is unsupported'); }, receiver: object };
    if (['__proto__', 'prototype', 'caller', 'callee', 'arguments'].includes(key)) throw new Error(`Unsupported property: ${key}`);
    return {
      delete: () => {
        // Native class storage models inherited DOM properties; delete must not
        // destroy that backing storage. Script-created expando properties are own.
        if (backingFields.get(object).has(key)) return true;
        if (!Reflect.deleteProperty(object, key)) throw new TypeError('Cannot delete non-configurable DOM property');
        return true;
      },
      get: () => {
        const value = object[key];
        return typeof value === 'function' && !isOwned(value) ? wrap(value, key) : value;
      },
      set: value => {
        object[key] = ['textContent', 'nodeValue'].includes(key) ? value == null ? '' : runtime.toString(value) : ['id', 'className','value','defaultValue','type'].includes(key) ? value == null ? '' : runtime.toString(value) : ['checked','defaultChecked','disabled'].includes(key) ? !!value : value;
        return value;
      }, receiver: object,
    };
  };
  const globals = { Node: NodeConstructor, Element: ElementConstructor, HTMLElement: ElementConstructor, HTMLIFrameElement: IFrameConstructor, Event: EventConstructor };
  for (const [name, value] of Object.entries(globals)) runtime.environment.declare(name, value);
  return globals;
}
