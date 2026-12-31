import { createObject, defineData, defineProperty, getData, isOwned } from './values.mjs';

export function installIterators(runtime) {
  defineProperty(runtime.arrayConstructor,runtime.wellKnownSymbols.species,{get:runtime.builtin('get [Symbol.species]',receiver=>receiver),enumerable:false,configurable:true});
  const base = createObject(runtime.objectPrototype);
  defineData(base, runtime.wellKnownSymbols.iterator, runtime.builtin('[Symbol.iterator]', receiver => receiver), {enumerable:false});
  const slots = new WeakMap(), prototypes = new Map();
  runtime.iteratorResult = (value, done) => {
    const result = createObject(runtime.objectPrototype);
    defineData(result, 'value', value); defineData(result, 'done', done); return result;
  };
  runtime.createIterator = (tag, next) => {
    if (!prototypes.has(tag)) {
      const prototype = createObject(base);
      defineData(prototype, 'next', runtime.builtin('next', receiver => {
        const state = slots.get(receiver);
        if (!state || state.tag !== tag) throw new TypeError('Invalid iterator receiver');
        return state.next();
      }), {enumerable:false});
      defineData(prototype, runtime.wellKnownSymbols.toStringTag, tag, {writable:false,enumerable:false});
      prototypes.set(tag, prototype);
    }
    const iterator = createObject(prototypes.get(tag));
    slots.set(iterator, {tag,next}); return iterator;
  };
  runtime.forEachIterable = (value, callback) => {
    const object = runtime.toObject(value), method = getData(object, runtime.wellKnownSymbols.iterator);
    if (typeof method !== 'function') throw new TypeError('Value is not iterable');
    const iterator = Reflect.apply(method, value, []);
    if (!isOwned(iterator)) throw new TypeError('Iterator must be an owned object');
    const next = getData(iterator, 'next');
    if (typeof next !== 'function') throw new TypeError('Iterator next is not callable');
    while (true) {
      runtime.tick();
      const result = Reflect.apply(next, iterator, []);
      if (!isOwned(result)) throw new TypeError('Iterator result must be an owned object');
      if (getData(result, 'done')) return;
      const item = getData(result, 'value');
      try { callback(item); }
      catch (error) {
        // Preserve the original throw completion even if return lookup/call fails.
        try {
          const close = getData(iterator, 'return');
          if (close != null) {
            if (typeof close !== 'function') throw new TypeError('Iterator return is not callable');
            const closed = Reflect.apply(close, iterator, []);
            if (!isOwned(closed)) throw new TypeError('Iterator return must return an object');
          }
        } catch { /* original completion wins */ }
        throw error;
      }
    }
  };
  const lengthOf = value => {
    const number = runtime.toNumber(getData(value, 'length'));
    return Number.isNaN(number) || number <= 0 ? 0 : Math.min(Math.trunc(number), Number.MAX_SAFE_INTEGER);
  };
  const arrayMethods = {};
  for (const kind of ['keys','values','entries']) {
    const method = runtime.builtin(kind, receiver => {
      const object = runtime.toObject(receiver); let index = 0, done = false;
      return runtime.createIterator('Array Iterator', () => {
        if (done || index >= lengthOf(object)) { done = true; return runtime.iteratorResult(undefined,true); }
        const current = index++;
        const value = kind === 'keys' ? current : getData(object, String(current));
        return runtime.iteratorResult(kind === 'entries' ? runtime.arrayFrom([current,value]) : value,false);
      });
    });
    defineData(runtime.arrayPrototype, kind, method, {enumerable:false}); arrayMethods[kind] = method;
  }
  defineData(runtime.arrayPrototype, runtime.wellKnownSymbols.iterator, arrayMethods.values, {enumerable:false});
  defineData(runtime.stringPrototype, runtime.wellKnownSymbols.iterator, runtime.builtin('[Symbol.iterator]', receiver => {
    if (receiver == null) throw new TypeError('String iterator requires a receiver');
    const text = runtime.toString(receiver); let index = 0;
    return runtime.createIterator('String Iterator', () => {
      if (index >= text.length) return runtime.iteratorResult(undefined,true);
      const first = text.charCodeAt(index), second = text.charCodeAt(index+1);
      const width = first >= 0xd800 && first <= 0xdbff && second >= 0xdc00 && second <= 0xdfff ? 2 : 1;
      const value = text.slice(index,index+width); index += width;
      return runtime.iteratorResult(value,false);
    });
  }), {enumerable:false});
}
