import { createArray, isArray, isOwned, isObjectValue, defineData, getData, setData, hasData, deleteData } from './values.mjs';

export function installArray(runtime) {
  const prototype = createArray(runtime.objectPrototype);
  runtime.arrayPrototype = prototype;
  runtime.arrayFrom = items => {
    const array = createArray(prototype);
    for (let i = 0; i < items.length; i++) defineData(array, String(i), items[i]);
    return array;
  };
  const construct = args => {
    if (args.length === 1 && typeof args[0] === 'number') return createArray(prototype, args[0]);
    return runtime.arrayFrom(args);
  };
  const ArrayConstructor = runtime.builtin('Array', (_receiver, args) => construct(args), { construct, length: 1 });
  defineData(ArrayConstructor, 'prototype', prototype, { writable: false, enumerable: false, configurable: false });
  defineData(prototype, 'constructor', ArrayConstructor, { enumerable: false });
  defineData(ArrayConstructor, 'isArray', runtime.builtin('isArray', (_receiver, args) => isArray(args[0])), { enumerable: false });
  defineData(ArrayConstructor, 'of', runtime.builtin('of', (_receiver, args) => runtime.arrayFrom(args)), { enumerable: false });
  runtime.environment.declare('Array', ArrayConstructor);
  runtime.arrayConstructor = ArrayConstructor;

  const receiver = value => runtime.toObject(value);
  const lengthOf = value => Math.min(Math.max(Math.floor(runtime.toNumber(getData(value, 'length')) || 0), 0), Number.MAX_SAFE_INTEGER);
  const integer = value => { const n = runtime.toNumber(value); return Number.isNaN(n) ? 0 : Math.trunc(n); };
  const bound = (index, length) => index < 0 ? Math.max(length + index, 0) : Math.min(index, length);
  const method = (name, callback, length = 0) => defineData(prototype, name, runtime.builtin(name, callback, {length}), { enumerable: false });
  for(const reverse of [false,true]) method(reverse ? 'lastIndexOf' : 'indexOf',(value,args)=>{
    const object=receiver(value),length=lengthOf(object);
    if(!length)return -1;
    const from=reverse && args.length<2 ? length-1 : integer(args[1]);
    let index=from>=0 ? reverse ? Math.min(from,length-1) : from : reverse ? length+from : Math.max(length+from,0);
    for(;reverse ? index>=0 : index<length;index+=reverse ? -1 : 1) {
      runtime.tick();if(hasData(object,String(index)) && getData(object,String(index))===args[0])return index;
    }
    return -1;
  },1);
  method('concat', (value,args) => {
    const original=receiver(value);
    let constructor=ArrayConstructor;
    if(isArray(original)) {
      let candidate=getData(original,'constructor');
      if(isObjectValue(candidate)) {
        if(!isOwned(candidate))throw new TypeError('Array species requires an owned constructor');
        candidate=getData(candidate,runtime.wellKnownSymbols.species);
        if(candidate===null)candidate=undefined;
      }
      if(candidate!==undefined) constructor=candidate;
    }
    const result=runtime.construct(constructor,[0]);
    if(!isOwned(result))throw new TypeError('Array species must create an owned object');
    let next=0;
    for(const item of [original,...args]) {
      runtime.tick();let spread=false;
      if(isObjectValue(item)) {
        if(!isOwned(item))throw new TypeError('Concat spreading requires owned objects');
        const hook=getData(item,runtime.wellKnownSymbols.isConcatSpreadable);
        spread=hook===undefined ? isArray(item) : !!hook;
      }
      if(spread) {
        const length=lengthOf(item);
        if(next+length>Number.MAX_SAFE_INTEGER)throw new TypeError('Concat length overflow');
        for(let index=0;index<length;index++,next++) {
          runtime.tick();if(hasData(item,String(index)))defineData(result,String(next),getData(item,String(index)));
        }
      } else {
        if(next>=Number.MAX_SAFE_INTEGER)throw new TypeError('Concat length overflow');
        defineData(result,String(next++),item);
      }
    }
    setData(result,'length',next);return result;
  },1);
  method('push', (value, args) => {
    const object = receiver(value); let length = lengthOf(object);
    if (length + args.length > Number.MAX_SAFE_INTEGER) throw new TypeError('Array-like length overflow');
    for (const arg of args) { runtime.tick(); setData(object, String(length++), arg); }
    setData(object, 'length', length); return length;
  });
  method('pop', value => {
    const object = receiver(value), length = lengthOf(object);
    if (length === 0) { setData(object, 'length', 0); return undefined; }
    const key = String(length - 1), result = getData(object, key);
    if (!deleteData(object, key)) throw new TypeError('Cannot delete array index');
    setData(object, 'length', length - 1); return result;
  });
  method('slice', (value, args) => {
    const object = receiver(value), length = lengthOf(object);
    const start = bound(integer(args[0] ?? 0), length), end = args[1] === undefined ? length : bound(integer(args[1]), length);
    const result = createArray(prototype, Math.max(end - start, 0));
    for (let index = start; index < end; index++) {
      runtime.tick();
      if (hasData(object, String(index))) defineData(result, String(index - start), getData(object, String(index)));
    }
    return result;
  });
  const joining = new Set();
  const join = (object, separator) => {
    if (joining.has(object)) return '';
    const length = lengthOf(object); let result = '';
    joining.add(object);
    try {
      for (let index = 0; index < length; index++) {
        runtime.tick();
        if (index) result += separator;
        const item = getData(object, String(index));
        if (item != null) result += runtime.toString(item);
      }
      return result;
    } finally { joining.delete(object); }
  };
  method('join', (value, args) => join(receiver(value), args[0] === undefined ? ',' : runtime.toString(args[0])));
  method('toString', value => {
    const object = receiver(value), callback = getData(object, 'join');
    return typeof callback === 'function' ? Reflect.apply(callback, object, []) : `[object ${isArray(object) ? 'Array' : 'Object'}]`;
  });
  const iterate = (map, value, args) => {
    const object = receiver(value), length = lengthOf(object), callback = args[0];
    if (typeof callback !== 'function') throw new TypeError('Array callback is not callable');
    const result = map ? createArray(prototype, length) : undefined;
    for (let index = 0; index < length; index++) {
      runtime.tick();
      if (!hasData(object, String(index))) continue;
      const mapped = Reflect.apply(callback, args[1], [getData(object, String(index)), index, object]);
      if (map) defineData(result, String(index), mapped);
    }
    return result;
  };
  method('map', (value, args) => iterate(true, value, args));
  method('forEach', (value, args) => iterate(false, value, args));
}
