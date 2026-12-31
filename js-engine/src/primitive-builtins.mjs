import { createObject, isOwned, isObjectValue, defineData, getOwnDescriptor, getPrototype, getData } from './values.mjs';

export function installPrimitives(runtime) {
  const slots = new WeakMap();
  const prototypes = {};
  const box = value => {
    const type = typeof value;
    if (type === 'symbol' && runtime.boxSymbol) return runtime.boxSymbol(value);
    if (!['string', 'number', 'boolean'].includes(type)) throw new TypeError('Unsupported primitive boxing');
    const object = createObject(prototypes[type] ?? runtime.objectPrototype);
    slots.set(object, value);
    if (type === 'string') {
      for (let index = 0; index < value.length; index++) {
        runtime.tick();
        defineData(object, String(index), value[index], { writable: false, configurable: false });
      }
      defineData(object, 'length', value.length, { writable: false, enumerable: false, configurable: false });
    }
    return object;
  };
  runtime.toObject = value => {
    if (isOwned(value)) return value;
    if (value == null) throw new TypeError('Cannot convert null or undefined to object');
    if (isObjectValue(value)) throw new TypeError('Expected owned object (native bridge pending)');
    return box(value);
  };
  runtime.primitiveKind = value => slots.has(value) ? typeof slots.get(value) : isObjectValue(value) ? null : typeof value;
  runtime.setPrimitiveProperty = (value, object, key, data) => {
    for (let current = object; current !== null; current = getPrototype(current)) {
      const descriptor = getOwnDescriptor(current, key);
      if (!descriptor) continue;
      if ('set' in descriptor && typeof descriptor.set === 'function') { Reflect.apply(descriptor.set, value, [data]); return data; }
      break;
    }
    throw new TypeError('Cannot assign property on primitive');
  };
  const unbox = (value, type) => {
    if (typeof value === type) return value;
    if (isOwned(value) && slots.has(value) && typeof slots.get(value) === type) return slots.get(value);
    throw new TypeError(`Expected ${type} receiver`);
  };
  const method = (target, name, length, callback) => defineData(target, name, runtime.builtin(name, callback, { length }), { enumerable: false });
  for (const [type, name, initial] of [['string', 'String', ''], ['number', 'Number', 0], ['boolean', 'Boolean', false]]) {
    prototypes[type] = box(initial);
    const convert = args => type === 'string' ? args.length ? typeof args[0] === 'symbol' && runtime.symbolToString ? runtime.symbolToString(args[0]) : runtime.toString(args[0]) : '' : type === 'number' ? args.length ? runtime.toNumber(args[0]) : 0 : !!args[0];
    const constructor = runtime.builtin(name, (_receiver, args) => convert(args), { construct: args => box(type === 'string' ? args.length ? runtime.toString(args[0]) : '' : convert(args)), length: 1 });
    defineData(constructor, 'prototype', prototypes[type], { writable: false, enumerable: false, configurable: false });
    defineData(prototypes[type], 'constructor', constructor, { enumerable: false });
    runtime.environment.declare(name, constructor);
    method(prototypes[type], 'valueOf', 0, receiver => unbox(receiver, type));
    method(prototypes[type], 'toString', type === 'number' ? 1 : 0, (receiver, args) => {
      const value = unbox(receiver, type);
      if (type === 'number') return value.toString(args[0] === undefined ? 10 : runtime.toNumber(args[0]));
      return type === 'boolean' ? value ? 'true' : 'false' : value;
    });
    if (type === 'number') {
      for (const key of ['NaN', 'POSITIVE_INFINITY', 'NEGATIVE_INFINITY', 'MAX_VALUE', 'MIN_VALUE', 'MAX_SAFE_INTEGER', 'MIN_SAFE_INTEGER', 'EPSILON']) defineData(constructor, key, Number[key], { writable: false, enumerable: false, configurable: false });
      for (const key of ['isNaN', 'isFinite', 'isInteger', 'isSafeInteger']) method(constructor, key, 1, (_receiver, args) => Number[key](args[0]));
      method(prototypes[type], 'toFixed', 1, (receiver, args) => unbox(receiver, type).toFixed(args[0] === undefined ? 0 : runtime.toNumber(args[0])));
    }
  }
  runtime.stringPrototype = prototypes.string;
  runtime.numberPrototype = prototypes.number;
  runtime.booleanPrototype = prototypes.boolean;
  const textOf = value => { if (value == null) throw new TypeError('String method requires a receiver'); return runtime.toString(value); };
  const integer = value => { const number = runtime.toNumber(value); return Number.isNaN(number) ? 0 : Math.trunc(number); };
  const stringMethod = (name, length, callback) => method(prototypes.string, name, length, (receiver, args) => callback(textOf(receiver), args));
  stringMethod('charAt', 1, (text, args) => text.charAt(integer(args[0])));
  stringMethod('charCodeAt', 1, (text, args) => text.charCodeAt(integer(args[0])));
  stringMethod('slice', 2, (text, args) => text.slice(integer(args[0]), args[1] === undefined ? undefined : integer(args[1])));
  stringMethod('substring', 2, (text, args) => text.substring(integer(args[0]), args[1] === undefined ? undefined : integer(args[1])));
  stringMethod('indexOf', 1, (text, args) => text.indexOf(runtime.toString(args[0]), integer(args[1])));
  stringMethod('includes', 1, (text, args) => { if (runtime.isRegExp?.(args[0])) throw new TypeError('String includes does not accept a RegExp'); return text.includes(runtime.toString(args[0]), integer(args[1])); });
  stringMethod('startsWith', 1, (text, args) => { if (runtime.isRegExp?.(args[0])) throw new TypeError('String startsWith does not accept a RegExp'); return text.startsWith(runtime.toString(args[0]), integer(args[1])); });
  stringMethod('endsWith', 1, (text, args) => { if (runtime.isRegExp?.(args[0])) throw new TypeError('String endsWith does not accept a RegExp'); return text.endsWith(runtime.toString(args[0]), args[1] === undefined ? undefined : integer(args[1])); });
  for (const name of ['trim', 'toLowerCase', 'toUpperCase']) stringMethod(name, 0, text => text[name]());
  stringMethod('concat', 1, (text, args) => { for (const arg of args) { runtime.tick(); text += runtime.toString(arg); } return text; });
  const StringConstructor = runtime.environment.get('String');
  for (const name of ['fromCharCode', 'fromCodePoint']) method(StringConstructor, name, 1, (_receiver, args) => String[name](...args.map(value => runtime.toNumber(value))));
  runtime.getPrimitiveProperty = (primitive, object, key) => getData(object, key, primitive);
}
