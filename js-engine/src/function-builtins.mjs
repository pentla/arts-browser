import { isOwned, getData, defineData, getPrototype, setPrototype } from './values.mjs';

export function installFunction(runtime, parseJavaScript) {
  const callable = value => { if (typeof value !== 'function') throw new TypeError('Value is not callable'); return value; };
  const property = (fn, key) => isOwned(fn) ? getData(fn, key) : fn[key];
  const dynamic = args => {
    // Parse and interpret the constructed source ourselves. Never use host Function.
    const strings = args.map(value => runtime.toString(value));
    const body = strings.length ? strings.pop() : '';
    const source = `function anonymous(${strings.join(',')}) {\n${body}\n}`;
    const program = parseJavaScript(source, { filename: '<Function>' });
    if (program.body.length !== 1 || program.body[0].type !== 'functionDeclaration' || program.body[0].fn.name !== 'anonymous') throw new SyntaxError('Invalid Function constructor source');
    return runtime.makeFunction(program.body[0].fn, runtime.environment, true);
  };
  const constructor = runtime.builtin('Function', (_receiver, args) => dynamic(args), { construct: dynamic, length: 1 });
  defineData(constructor, 'prototype', runtime.functionPrototype, { writable: false, enumerable: false, configurable: false });
  defineData(runtime.functionPrototype, 'constructor', constructor, { enumerable: false });
  runtime.environment.declare('Function', constructor);
  const method = (name, length, callback) => defineData(runtime.functionPrototype, name, runtime.builtin(name, callback, { length }), { enumerable: false });
  method('call', 1, (receiver, args) => Reflect.apply(callable(receiver), args[0], args.slice(1)));
  method('apply', 2, (receiver, args) => {
    const fn = callable(receiver), list = args[1];
    if (list == null) return Reflect.apply(fn, args[0], []);
    if (!isOwned(list)) throw new TypeError('apply expects an owned array-like argument list');
    const length = Math.min(Math.max(Math.floor(runtime.toNumber(getData(list, 'length')) || 0), 0), Number.MAX_SAFE_INTEGER);
    const values = [];
    for (let index = 0; index < length; index++) { runtime.tick(); values.push(getData(list, String(index))); }
    return Reflect.apply(fn, args[0], values);
  });
  method('bind', 1, (receiver, args) => {
    const target = callable(receiver), boundThis = args[0], boundArgs = args.slice(1);
    const targetLength = property(target, 'length');
    const name = property(target, 'name');
    const length = typeof targetLength === 'number' && !Number.isNaN(targetLength) ? Math.max(Math.trunc(targetLength) - boundArgs.length, 0) : 0;
    const bound = runtime.builtin(`bound ${typeof name === 'string' ? name : ''}`, (_receiver, values) => Reflect.apply(target, boundThis, [...boundArgs, ...values]), {
      length,
      construct: runtime.functions.get(target)?.constructable ? values => runtime.construct(target, [...boundArgs, ...values]) : null,
    });
    runtime.functions.get(bound).boundTarget = target;
    if (isOwned(target)) setPrototype(bound, getPrototype(target));
    return bound;
  });
}
