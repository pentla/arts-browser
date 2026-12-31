import { isOwned, isObjectValue, getData } from './values.mjs';

export function installConversions(runtime) {
  runtime.toPrimitive = (value, hint = 'default') => {
    if (!isObjectValue(value)) return value;
    if (!isOwned(value)) throw new TypeError('Native object conversion requires an explicit bridge');
    const exotic = runtime.wellKnownSymbols ? getData(value, runtime.wellKnownSymbols.toPrimitive) : undefined;
    if (exotic != null) {
      if (typeof exotic !== 'function') throw new TypeError('Symbol.toPrimitive is not callable');
      const result = Reflect.apply(exotic, value, [hint]);
      if (isObjectValue(result)) throw new TypeError('Cannot convert object to primitive');
      return result;
    }
    const names = hint === 'string' ? ['toString', 'valueOf'] : ['valueOf', 'toString'];
    for (const name of names) {
      runtime.tick();
      const callback = getData(value, name);
      if (typeof callback !== 'function') continue;
      const result = Reflect.apply(callback, value, []);
      if (!isObjectValue(result)) return result;
    }
    throw new TypeError('Cannot convert object to primitive');
  };
  runtime.toNumber = value => {
    const primitive = runtime.toPrimitive(value, 'number');
    if (typeof primitive === 'bigint' || typeof primitive === 'symbol') throw new TypeError('Unsupported numeric primitive');
    return Number(primitive);
  };
  runtime.toUint32 = value => {
    const number = runtime.toNumber(value);
    if (!Number.isFinite(number) || number === 0) return 0;
    const remainder = Math.trunc(number) % 4294967296;
    return remainder < 0 ? remainder + 4294967296 : remainder === 0 ? 0 : remainder;
  };
  runtime.toInt32 = value => {
    const unsigned = runtime.toUint32(value);
    return unsigned >= 2147483648 ? unsigned - 4294967296 : unsigned;
  };
  runtime.toString = value => {
    const primitive = runtime.toPrimitive(value, 'string');
    if (typeof primitive === 'symbol') throw new TypeError('Cannot convert symbol to string');
    return String(primitive);
  };
  runtime.toPropertyKey = value => { const primitive = runtime.toPrimitive(value, 'string'); return typeof primitive === 'symbol' ? primitive : runtime.toString(primitive); };
  runtime.add = (left, right) => {
    const a = runtime.toPrimitive(left), b = runtime.toPrimitive(right);
    return typeof a === 'string' || typeof b === 'string' ? runtime.toString(a) + runtime.toString(b) : runtime.toNumber(a) + runtime.toNumber(b);
  };
  runtime.looseEqual = (left, right) => {
    runtime.tick();
    if (typeof left === typeof right) return left === right;
    if (left == null && right == null) return true;
    if (typeof left === 'boolean') return runtime.looseEqual(runtime.toNumber(left), right);
    if (typeof right === 'boolean') return runtime.looseEqual(left, runtime.toNumber(right));
    if (typeof left === 'number' && typeof right === 'string') return left === runtime.toNumber(right);
    if (typeof left === 'string' && typeof right === 'number') return runtime.toNumber(left) === right;
    if (isObjectValue(left) && ['string', 'number', 'symbol'].includes(typeof right)) return runtime.looseEqual(runtime.toPrimitive(left), right);
    if (isObjectValue(right) && ['string', 'number', 'symbol'].includes(typeof left)) return runtime.looseEqual(left, runtime.toPrimitive(right));
    return false;
  };
  runtime.relational = (operator, left, right) => {
    // Both expressions have already been evaluated; coerce left before right.
    let a = runtime.toPrimitive(left, 'number'), b = runtime.toPrimitive(right, 'number');
    if (!(typeof a === 'string' && typeof b === 'string')) { a = runtime.toNumber(a); b = runtime.toNumber(b); }
    switch (operator) {
      case '<': return a < b; case '>': return a > b;
      case '<=': return a <= b; case '>=': return a >= b;
      default: throw new Error('Unsupported relational operator');
    }
  };
}
