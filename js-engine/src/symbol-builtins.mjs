import { createObject, isOwned, defineData, defineProperty, getData, ownKeys } from './values.mjs';

// Host Symbol only allocates an opaque primitive atom. Registry, metadata,
// prototypes, conversions and all property algorithms are owned by this engine.
const descriptions = new Map();
const registry = new Map();
const registryKeys = new Map();
const wellKnown = new Map();
const allocate = description => { const atom = Symbol(description); descriptions.set(atom, description); return atom; };
const knownNames = ['iterator', 'asyncIterator', 'toPrimitive', 'toStringTag', 'hasInstance', 'species', 'match', 'matchAll', 'replace', 'search', 'split', 'isConcatSpreadable', 'unscopables'];
for (const name of knownNames) wellKnown.set(name, allocate(`Symbol.${name}`));

export function installSymbols(runtime) {
  const slots = new WeakMap();
  const prototype = createObject(runtime.objectPrototype);
  runtime.symbolPrototype = prototype;
  runtime.wellKnownSymbols = Object.fromEntries(wellKnown);
  const unbox = value => {
    const atom = typeof value === 'symbol' ? value : isOwned(value) ? slots.get(value) : undefined;
    if (typeof atom !== 'symbol' || !descriptions.has(atom)) throw new TypeError('Expected engine Symbol receiver');
    return atom;
  };
  runtime.symbolToString = value => `Symbol(${descriptions.get(unbox(value)) ?? ''})`;
  runtime.boxSymbol = atom => { unbox(atom); const object = createObject(prototype); slots.set(object, atom); return object; };
  const primitiveKind = runtime.primitiveKind;
  runtime.primitiveKind = value => isOwned(value) && slots.has(value) ? 'symbol' : primitiveKind(value);
  const constructor = runtime.builtin('Symbol', (_receiver, args) => allocate(args[0] === undefined ? undefined : runtime.toString(args[0])), {length:0});
  defineData(constructor, 'prototype', prototype, {writable:false,enumerable:false,configurable:false});
  defineData(prototype, 'constructor', constructor, {enumerable:false});
  const method = (target, key, name, length, callback) => defineData(target, key, runtime.builtin(name, callback, {length}), {enumerable:false});
  method(constructor, 'for', 'for', 1, (_receiver, args) => {
    const key = runtime.toString(args[0]);
    if (!registry.has(key)) { const atom = allocate(key); registry.set(key, atom); registryKeys.set(atom, key); }
    return registry.get(key);
  });
  method(constructor, 'keyFor', 'keyFor', 1, (_receiver, args) => {
    if (typeof args[0] !== 'symbol') throw new TypeError('Expected engine Symbol receiver');
    return registryKeys.get(unbox(args[0]));
  });
  method(prototype, 'valueOf', 'valueOf', 0, receiver => unbox(receiver));
  method(prototype, 'toString', 'toString', 0, receiver => runtime.symbolToString(receiver));
  defineData(prototype, wellKnown.get('toPrimitive'), runtime.builtin('[Symbol.toPrimitive]', receiver => unbox(receiver), {length:1}), {writable:false,enumerable:false});
  defineProperty(prototype, 'description', {get:runtime.builtin('get description', receiver => descriptions.get(unbox(receiver))),enumerable:false,configurable:true});
  defineData(prototype, wellKnown.get('toStringTag'), 'Symbol', {writable:false,enumerable:false});
  for (const [name, atom] of wellKnown) defineData(constructor, name, atom, {writable:false,enumerable:false,configurable:false});
  runtime.environment.declare('Symbol', constructor);
  const reflect = createObject(runtime.objectPrototype);
  defineData(reflect, 'ownKeys', runtime.builtin('ownKeys', (_receiver, args) => {
    if (!isOwned(args[0])) throw new TypeError('Reflect.ownKeys requires an owned object');
    return runtime.arrayFrom(ownKeys(args[0]));
  }, {length:1}), {enumerable:false});
  runtime.environment.declare('Reflect', reflect);
}
