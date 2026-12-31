import { createObject, isOwned, defineData, getData, hasData } from './values.mjs';

export class ExecutionLimitError extends Error {
  constructor() { super('JavaScript execution step limit exceeded'); this.name = 'ExecutionLimitError'; }
}
export class ThrownValue {
  constructor(value, location, frames) { this.value = value; this.runtimeLocation = location; this.runtimeFrames = frames; }
}
export class UncaughtJavaScriptError extends Error {
  constructor(completion) {
    super('Uncaught JavaScript exception');
    this.name = 'UncaughtJavaScriptError';
    this.thrownValue = completion.value;
    this.runtimeLocation = completion.runtimeLocation;
    this.runtimeFrames = completion.runtimeFrames;
    this.interpretedStack = formatRuntimeStack(this.name, this.message, this.runtimeLocation, this.runtimeFrames);
    this.stack = this.interpretedStack;
  }
}
export function makeLocator(source, filename = 'page.js') {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\r') { if (source[i + 1] === '\n') i++; starts.push(i + 1); }
    else if (['\n', '\u2028', '\u2029'].includes(source[i])) starts.push(i + 1);
  }
  return offset => {
    let low = 0, high = starts.length;
    while (low + 1 < high) { const middle = (low + high) >>> 1; if (starts[middle] <= offset) low = middle; else high = middle; }
    return { filename, offset, line: low + 1, column: offset - starts[low] + 1 };
  };
}
export function formatRuntimeStack(name, message, location, frames = []) {
  const position = value => value ? `${value.filename}:${value.line}:${value.column}` : '<unknown>';
  return [`${name}${message ? `: ${message}` : ''}`, `    at ${frames.at(-1)?.name ?? '<script>'} (${position(location)})`, ...frames.slice().reverse().map(frame => `    at ${frame.name} (${position(frame.location)})`)].join('\n');
}
export function installErrors(runtime) {
  const prototypes = new Map();
  runtime.errorObject = (name, message, location = runtime.currentLocation, frames = runtime.callFrames) => {
    const object = createObject(prototypes.get(name) ?? prototypes.get('Error'));
    if (message !== undefined) defineData(object, 'message', message, { enumerable: false });
    defineData(object, 'stack', formatRuntimeStack(name, message ?? '', location, frames), { enumerable: false });
    return object;
  };
  for (const name of ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError']) {
    const prototype = createObject(name === 'Error' ? runtime.objectPrototype : prototypes.get('Error'));
    prototypes.set(name, prototype);
    defineData(prototype, 'name', name, { enumerable: false });
    defineData(prototype, 'message', '', { enumerable: false });
    const construct = args => {
      const object = runtime.errorObject(name, args[0] === undefined ? undefined : runtime.toString(args[0]));
      if (isOwned(args[1]) && hasData(args[1], 'cause')) defineData(object, 'cause', getData(args[1], 'cause'), { enumerable: false });
      return object;
    };
    const constructor = runtime.builtin(name, (_receiver, args) => construct(args), { construct, length: 1 });
    defineData(constructor, 'prototype', prototype, { writable: false, enumerable: false, configurable: false });
    defineData(prototype, 'constructor', constructor, { enumerable: false });
    runtime.environment.declare(name, constructor);
  }
  const toString = runtime.builtin('toString', (receiver) => {
    if (!isOwned(receiver)) throw new TypeError('Error.toString requires an owned receiver');
    const name = getData(receiver, 'name'), message = getData(receiver, 'message');
    const a = name === undefined ? 'Error' : runtime.toString(name), b = message === undefined ? '' : runtime.toString(message);
    return !a ? b : !b ? a : `${a}: ${b}`;
  });
  defineData(prototypes.get('Error'), 'toString', toString, { enumerable: false });
}
