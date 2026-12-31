import { installRegExpString } from './regexp-string.mjs';
import { compilePattern, matchPattern } from './regexp-engine.mjs';
import { createObject, isOwned, isObjectValue, defineData, defineProperty, getData, setData } from './values.mjs';

export function installRegExp(runtime) {
  const slots = new WeakMap();
  const prototype = createObject(runtime.objectPrototype);
  runtime.regexpPrototype = prototype;
  runtime.hasRegExpSlot = value => slots.has(value);
  const requireObject = value => {
    if (!isOwned(value)) throw new TypeError('RegExp method requires an owned object');
    return value;
  };
  const requireSlot = value => {
    const slot = slots.get(value);
    if (!slot) throw new TypeError('RegExp method requires a RegExp receiver');
    return slot;
  };
  runtime.isRegExp = value => {
    if (!isObjectValue(value)) return false;
    requireObject(value);
    const match = getData(value, runtime.wellKnownSymbols.match);
    return match !== undefined ? !!match : slots.has(value);
  };
  runtime.createRegExp = (source, flags) => {
    const compiled = compilePattern(source, flags, {tick:() => runtime.tick()});
    const object = createObject(prototype);
    slots.set(object, compiled);
    defineData(object, 'lastIndex', 0, {enumerable:false,configurable:false});
    return object;
  };
  let constructor;
  const construct = (args, called) => {
    const [pattern, flags] = args;
    const regexp = runtime.isRegExp(pattern);
    if (called && regexp && flags === undefined && getData(pattern, 'constructor') === constructor) return pattern;
    let source = pattern, options = flags;
    if (slots.has(pattern)) {
      const slot = slots.get(pattern);
      source = slot.source;
      if (flags === undefined) options = slot.flags;
    } else if (regexp) {
      source = getData(pattern, 'source');
      if (flags === undefined) options = getData(pattern, 'flags');
    }
    source = source === undefined ? '' : runtime.toString(source);
    options = options === undefined ? '' : runtime.toString(options);
    return runtime.createRegExp(source, options);
  };
  constructor = runtime.builtin('RegExp', (_receiver, args) => construct(args, true), {length:2,construct:args => construct(args, false)});
  defineData(constructor, 'prototype', prototype, {writable:false,enumerable:false,configurable:false});
  defineData(prototype, 'constructor', constructor, {enumerable:false});
  runtime.environment.declare('RegExp', constructor);
  defineProperty(constructor, runtime.wellKnownSymbols.species, {get:runtime.builtin('get [Symbol.species]', receiver => receiver),enumerable:false,configurable:true});
  const method = (name, length, callback) => defineData(prototype, name, runtime.builtin(name, callback, {length}), {enumerable:false});
  const getter = (name, callback) => defineProperty(prototype, name, {get:runtime.builtin(`get ${name}`, callback),enumerable:false,configurable:true});
  const flagNames = [['hasIndices','d'], ['global','g'], ['ignoreCase','i'], ['multiline','m'], ['dotAll','s'], ['unicode','u'], ['unicodeSets','v'], ['sticky','y']];
  for (const [name, flag] of flagNames) getter(name, receiver => receiver === prototype ? undefined : requireSlot(receiver).flags.includes(flag));
  getter('flags', receiver => {
    const object = requireObject(receiver);
    let flags = '';
    for (const [name, flag] of flagNames) { runtime.tick(); if (getData(object, name)) flags += flag; }
    return flags;
  });
  const escapeSource = source => {
    if (!source.length) return '(?:)';
    let result = '', inClass = false;
    const lines = {'\n':'\\n','\r':'\\r','\u2028':'\\u2028','\u2029':'\\u2029'};
    for (let i = 0; i < source.length; i++) {
      runtime.tick(); const char = source[i];
      if (char === '\\' && i + 1 < source.length) {
        const next = source[++i]; result += lines[next] ?? '\\' + next;
      } else {
        if (char === '[') inClass = true;
        if (char === ']') inClass = false;
        result += lines[char] ?? (char === '/' && !inClass ? '\\/' : char);
      }
    }
    return result;
  };
  getter('source', receiver => receiver === prototype ? '(?:)' : escapeSource(requireSlot(receiver).source));
  method('toString', 0, receiver => {
    const object = requireObject(receiver);
    const source = runtime.toString(getData(object, 'source'));
    const flags = runtime.toString(getData(object, 'flags'));
    return `/${source}/${flags}`;
  });
  const toLength = value => {
    const number = runtime.toNumber(value);
    return Number.isNaN(number) || number <= 0 ? 0 : Math.min(Math.trunc(number), Number.MAX_SAFE_INTEGER);
  };
  const builtinExec = (receiver, input) => {
    const compiled = requireSlot(receiver);
    // Even a non-global regex must observe lastIndex conversion side effects.
    let start = toLength(getData(receiver, 'lastIndex'));
    const global = compiled.flags.includes('g'), sticky = compiled.flags.includes('y');
    if (!global && !sticky) start = 0;
    const result = matchPattern(compiled, input, {start,sticky,tick:() => runtime.tick()});
    if (global || sticky) setData(receiver, 'lastIndex', result ? result.end : 0);
    if (!result) return null;
    const array = runtime.arrayFrom(result.values);
    defineData(array, 'index', result.index);
    defineData(array, 'input', input);
    defineData(array, 'groups', undefined);
    return array;
  };
  method('exec', 1, (receiver, args) => {
    requireSlot(receiver);
    return builtinExec(receiver, runtime.toString(args[0]));
  });
  // RegExpExec is shared with the String protocols added in T32c. User exec
  // overrides run in the interpreter and must return an object or null.
  runtime.regexpExec = (receiver, input) => {
    const callback = getData(requireObject(receiver), 'exec');
    if (typeof callback === 'function') {
      const result = Reflect.apply(callback, receiver, [input]);
      if (result !== null && !isObjectValue(result)) throw new TypeError('RegExp exec must return an object or null');
      return result;
    }
    return builtinExec(receiver, input);
  };
  method('test', 1, (receiver, args) => {
    requireObject(receiver);
    const input = runtime.toString(args[0]);
    return runtime.regexpExec(receiver, input) !== null;
  });
  installRegExpString(runtime, prototype, constructor);
}
