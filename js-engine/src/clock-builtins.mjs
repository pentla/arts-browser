import { createObject, defineData } from './values.mjs';

// The host supplies a clock reading, never a host Date object or page-code VM.
// Date instance/calendar semantics are explicitly outside this initial slice.
export function installClock(runtime, clock) {
  if (typeof clock !== 'function') throw new TypeError('Clock provider must be callable');
  runtime.now = () => {
    runtime.tick();
    const value = clock();
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Clock provider must return finite milliseconds');
    return Math.trunc(value);
  };
  const unsupported = () => { throw new Error('Date construction and formatting are not implemented'); };
  const constructor = runtime.builtin('Date', unsupported, {length:7,construct:unsupported});
  const prototype = createObject(runtime.objectPrototype);
  defineData(constructor,'prototype',prototype,{writable:false,enumerable:false,configurable:false});
  defineData(prototype,'constructor',constructor,{enumerable:false});
  defineData(constructor,'now',runtime.builtin('now', () => runtime.now(), {length:0}),{enumerable:false});
  runtime.environment.declare('Date',constructor);
}
