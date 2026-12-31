import { createObject, isOwned, isObjectValue, isArray, getPrototype, setPrototype, defineData, defineProperty, getOwnDescriptor, getData, setData, hasData, ownKeys, preventExtensions, isExtensible } from './values.mjs';

export function installObject(runtime) {
  const owned = value => { if (!isOwned(value)) throw new TypeError('Expected owned object (primitive boxing/native bridge pending)'); return value; };
  const fromEntries = entries => {
    const object = createObject(runtime.objectPrototype);
    for (const [key, value] of entries) defineData(object, key, value);
    return object;
  };
  const construct = args => args[0] == null ? createObject(runtime.objectPrototype) : runtime.toObject(args[0]);
  const ObjectConstructor = runtime.builtin('Object', (_receiver, args) => construct(args), { construct, length: 1 });
  defineData(ObjectConstructor, 'prototype', runtime.objectPrototype, { writable: false, enumerable: false, configurable: false });
  defineData(runtime.objectPrototype, 'constructor', ObjectConstructor, { enumerable: false });
  // Function constructor arrives in T10c; never expose the host Function here.
  defineData(runtime.functionPrototype, 'constructor', undefined, { enumerable: false });
  runtime.environment.declare('Object', ObjectConstructor);
  const method = (target, name, callback) => defineData(target, name, runtime.builtin(name, callback), { enumerable: false });
  const staticMethod = (name, callback) => method(ObjectConstructor, name, callback);
  const keyOf = value => runtime.toPropertyKey(value);
  const define = (target, key, descriptor) => {
    key = keyOf(key);
    if (isArray(target) && key === 'length' && 'value' in descriptor) descriptor.value = runtime.toNumber(descriptor.value);
    return defineProperty(target, key, descriptor);
  };
  const objectOf = value => runtime.toObject(value);
  const enumerableKeys = (value, symbols = true) => ownKeys(value).filter(key => (symbols || typeof key === 'string') && getOwnDescriptor(value, key).enumerable);
  const descriptorFrom = value => {
    owned(value);
    const descriptor = {};
    for (const field of ['enumerable', 'configurable', 'value', 'writable', 'get', 'set']) {
      if (hasData(value, field)) descriptor[field] = getData(value, field);
    }
    // Validate before any target mutation, including defineProperties collection.
    if (('get' in descriptor || 'set' in descriptor) && ('value' in descriptor || 'writable' in descriptor)) throw new TypeError('Mixed data/accessor descriptor');
    for (const field of ['get', 'set']) if (descriptor[field] !== undefined && typeof descriptor[field] !== 'function') throw new TypeError('Accessor must be callable');
    return descriptor;
  };
  const defineMany = (target, descriptors) => {
    owned(target); descriptors = runtime.toObject(descriptors);
    const pending = enumerableKeys(descriptors).map(key => { runtime.tick(); return [key, descriptorFrom(getData(descriptors, key))]; });
    for (const [key, descriptor] of pending) { runtime.tick(); define(target, key, descriptor); }
    return target;
  };
  staticMethod('keys', (_receiver, args) => runtime.arrayFrom(enumerableKeys(objectOf(args[0]), false)));
  staticMethod('getOwnPropertyNames', (_receiver, args) => runtime.arrayFrom(ownKeys(objectOf(args[0])).filter(key => typeof key === 'string')));
  staticMethod('getOwnPropertySymbols', (_receiver, args) => runtime.arrayFrom(ownKeys(objectOf(args[0])).filter(key => typeof key === 'symbol')));
  staticMethod('getOwnPropertyDescriptor', (_receiver, args) => {
    const descriptor = getOwnDescriptor(objectOf(args[0]), keyOf(args[1]));
    return descriptor ? fromEntries(Object.entries(descriptor)) : undefined;
  });
  staticMethod('getOwnPropertyDescriptors', (_receiver, args) => {
    const target = objectOf(args[0]);
    return fromEntries(ownKeys(target).map(key => { runtime.tick(); return [key, fromEntries(Object.entries(getOwnDescriptor(target, key)))]; }));
  });
  staticMethod('defineProperty', (_receiver, args) => define(owned(args[0]), keyOf(args[1]), descriptorFrom(args[2])));
  staticMethod('defineProperties', (_receiver, args) => defineMany(args[0], args[1]));
  staticMethod('create', (_receiver, args) => {
    if (args[0] !== null) owned(args[0]);
    const object = createObject(args[0]);
    if (args[1] !== undefined) defineMany(object, args[1]);
    return object;
  });
  staticMethod('getPrototypeOf', (_receiver, args) => getPrototype(objectOf(args[0])));
  staticMethod('setPrototypeOf', (_receiver, args) => {
    if (args[0] == null) throw new TypeError('Cannot set prototype of null or undefined');
    if (args[1] !== null) owned(args[1]);
    if (isObjectValue(args[0])) { owned(args[0]); setPrototype(args[0], args[1]); }
    return args[0];
  });
  staticMethod('assign', (_receiver, args) => {
    const target = objectOf(args[0]);
    for (const source of args.slice(1)) {
      if (source == null) continue;
      const object = objectOf(source);
      for (const key of enumerableKeys(object)) { runtime.tick(); setData(target, key, getData(object, key)); }
    }
    return target;
  });
  staticMethod('is', (_receiver, args) => Object.is(args[0], args[1]));
  staticMethod('hasOwn', (_receiver, args) => !!getOwnDescriptor(objectOf(args[0]), keyOf(args[1])));
  staticMethod('preventExtensions', (_receiver, args) => isObjectValue(args[0]) ? preventExtensions(owned(args[0])) : args[0]);
  staticMethod('isExtensible', (_receiver, args) => isObjectValue(args[0]) ? isExtensible(owned(args[0])) : false);
  for (const [name, frozen] of [['seal', false], ['freeze', true]]) {
    staticMethod(name, (_receiver, args) => {
      if (!isObjectValue(args[0])) return args[0];
      const target = owned(args[0]); preventExtensions(target);
      for (const key of ownKeys(target)) {
        runtime.tick();
        const descriptor = getOwnDescriptor(target, key);
        const change = { configurable: false };
        if (frozen && 'writable' in descriptor) change.writable = false;
        defineProperty(target, key, change);
      }
      return target;
    });
  }
  for (const [name, frozen] of [['isSealed', false], ['isFrozen', true]]) {
    staticMethod(name, (_receiver, args) => !isObjectValue(args[0]) || (!isExtensible(owned(args[0])) && ownKeys(args[0]).every(key => {
      runtime.tick(); const descriptor = getOwnDescriptor(args[0], key);
      return !descriptor.configurable && (!frozen || !descriptor.writable);
    })));
  }
  method(runtime.objectPrototype, 'hasOwnProperty', (receiver, args) => !!getOwnDescriptor(objectOf(receiver), keyOf(args[0])));
  method(runtime.objectPrototype, 'propertyIsEnumerable', (receiver, args) => !!getOwnDescriptor(objectOf(receiver), keyOf(args[0]))?.enumerable);
  method(runtime.objectPrototype, 'isPrototypeOf', (receiver, args) => {
    receiver = objectOf(receiver);
    if (!isOwned(args[0])) return false;
    for (let current = getPrototype(args[0]); current !== null; current = getPrototype(current)) { runtime.tick(); if (current === receiver) return true; }
    return false;
  });
  method(runtime.objectPrototype, 'valueOf', receiver => objectOf(receiver));
  method(runtime.objectPrototype, 'toString', receiver => {
    const kind = runtime.primitiveKind?.(receiver);
    let tag = receiver === null ? 'Null' : receiver === undefined ? 'Undefined' : isArray(receiver) ? 'Array' : runtime.hasRegExpSlot?.(receiver) ? 'RegExp' : typeof receiver === 'function' ? 'Function' : ({string:'String',number:'Number',boolean:'Boolean',symbol:'Symbol'})[kind] ?? 'Object';
    if (receiver != null && (!isObjectValue(receiver) || isOwned(receiver)) && runtime.wellKnownSymbols) {
      const custom = getData(runtime.toObject(receiver), runtime.wellKnownSymbols.toStringTag);
      if (typeof custom === 'string') tag = custom;
    }
    return `[object ${tag}]`;
  });
}
