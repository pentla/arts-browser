// Interpreter-owned object storage and property algorithms. No host prototype traversal.
const records = new WeakMap();
const objectLike = value => value !== null && (typeof value === 'object' || typeof value === 'function');
export const isOwned = value => objectLike(value) && records.has(value);
export const isObjectValue = objectLike;
const accessor = descriptor => Object.hasOwn(descriptor, 'get') || Object.hasOwn(descriptor, 'set');
const propertyKey = key => typeof key === 'symbol' ? key : String(key);
const arrayIndex = key => typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key) && Number(key) < 4294967295 ? Number(key) : null;
const recordOf = value => { const record = isOwned(value) && records.get(value); if (!record) throw new TypeError('Expected owned object'); return record; };

export function registerOwned(value, prototype = null) {
  if (prototype !== null && !isOwned(prototype)) throw new TypeError('Expected owned prototype');
  records.set(value, { prototype, properties: new Map(), kind: 'ordinary', extensible: true });
  return value;
}
export function createObject(prototype = null) { return registerOwned(Object.create(null), prototype); }
export function getPrototype(value) { return recordOf(value).prototype; }
export function setPrototype(value, prototype) {
  const record = recordOf(value);
  if (prototype !== null && !isOwned(prototype)) throw new TypeError('Expected owned prototype');
  if (record.prototype === prototype) return;
  if (!record.extensible) throw new TypeError('Object is not extensible');
  for (let current = prototype; current !== null; current = getPrototype(current)) {
    if (current === value) throw new TypeError('Cyclic prototype');
  }
  record.prototype = prototype;
}
export function isExtensible(value) { return recordOf(value).extensible; }
export function preventExtensions(value) { recordOf(value).extensible = false; return value; }
export function isArray(value) { return isOwned(value) && records.get(value).kind === 'array'; }
export function createArray(prototype = null, length = 0) {
  const value = createObject(prototype), record = records.get(value);
  record.kind = 'array';
  record.properties.set('length', { value: 0, writable: true, enumerable: false, configurable: false });
  setData(value, 'length', length);
  return value;
}
export function getOwnDescriptor(value, key) {
  const descriptor = recordOf(value).properties.get(propertyKey(key));
  return descriptor ? { ...descriptor } : undefined;
}
function validateChange(previous, next) {
  if (!previous || previous.configurable) return;
  if (next.configurable || next.enumerable !== previous.enumerable || accessor(previous) !== accessor(next)) throw new TypeError('Cannot redefine non-configurable property');
  if (accessor(previous)) {
    if (next.get !== previous.get || next.set !== previous.set) throw new TypeError('Cannot redefine non-configurable accessor');
  } else if (!previous.writable && (next.writable || !Object.is(next.value, previous.value))) throw new TypeError('Cannot redefine non-configurable property');
}
export function defineProperty(value, key, descriptor) {
  const record = recordOf(value); key = propertyKey(key);
  const previous = record.properties.get(key);
  const isAccessor = accessor(descriptor), isData = Object.hasOwn(descriptor, 'value') || Object.hasOwn(descriptor, 'writable');
  if (isAccessor && isData) throw new TypeError('Mixed data/accessor descriptor');
  for (const field of ['get', 'set']) if (Object.hasOwn(descriptor, field) && descriptor[field] !== undefined && typeof descriptor[field] !== 'function') throw new TypeError('Accessor must be callable');
  if (!previous && !record.extensible) throw new TypeError('Object is not extensible');
  const switching = previous && (isAccessor || isData) && accessor(previous) !== isAccessor;
  const base = previous && !switching ? { ...previous } : (isAccessor ? { get: undefined, set: undefined } : { value: undefined, writable: false });
  if (!previous || switching) { base.enumerable = previous?.enumerable ?? false; base.configurable = previous?.configurable ?? false; }
  const next = { ...base, ...descriptor };
  for (const field of ['writable', 'enumerable', 'configurable']) if (Object.hasOwn(next, field)) next[field] = !!next[field];
  if (record.kind === 'array' && key === 'length') {
    if (accessor(next)) throw new TypeError('Array length cannot be an accessor');
    const number = Number(next.value);
    if (!Number.isInteger(number) || number < 0 || number > 4294967295) throw new RangeError('Invalid array length');
    next.value = number;
    validateChange(previous, next);
    if (number < previous.value) {
      const indexes = [...record.properties.keys()].map(arrayIndex).filter(index => index !== null && index >= number).sort((a, b) => b - a);
      for (const index of indexes) {
        if (!record.properties.get(String(index)).configurable) {
          previous.value = index + 1;
          if (!next.writable) previous.writable = false;
          throw new TypeError('Cannot shrink past non-configurable index');
        }
        record.properties.delete(String(index));
      }
    }
  } else validateChange(previous, next);
  const index = record.kind === 'array' ? arrayIndex(key) : null;
  const length = record.properties.get('length');
  if (index !== null && index >= length.value && !length.writable) throw new TypeError('Array length is not writable');
  record.properties.set(key, next);
  if (index !== null && index >= length.value) length.value = index + 1;
  return value;
}
export function defineData(value, key, data, { writable = true, enumerable = true, configurable = true } = {}) {
  return defineProperty(value, key, { value: data, writable, enumerable, configurable });
}
export function deleteData(value, key) {
  const record = recordOf(value), descriptor = record.properties.get(propertyKey(key));
  if (!descriptor) return true;
  if (!descriptor.configurable) return false;
  return record.properties.delete(propertyKey(key));
}
function lookup(value, key) {
  for (let current = value; current !== null; current = getPrototype(current)) {
    const descriptor = recordOf(current).properties.get(propertyKey(key));
    if (descriptor) return descriptor;
  }
  return null;
}
export function getData(value, key, receiver = value) {
  const descriptor = lookup(value, key);
  if (!descriptor) return undefined;
  return accessor(descriptor) ? descriptor.get === undefined ? undefined : Reflect.apply(descriptor.get, receiver, []) : descriptor.value;
}
export function hasData(value, key) { return lookup(value, key) !== null; }
export function setData(value, key, data) {
  const record = recordOf(value), inherited = lookup(value, key);
  if (inherited && accessor(inherited)) {
    if (inherited.set === undefined) throw new TypeError('Property has no setter');
    Reflect.apply(inherited.set, value, [data]); return data;
  }
  if (inherited && !inherited.writable) throw new TypeError(String(key) === 'length' && record.kind === 'array' ? 'Array length is not writable' : 'Property is not writable');
  if (record.properties.has(propertyKey(key))) defineProperty(value, key, { value: data });
  else defineData(value, key, data);
  return data;
}
export function ownKeys(value) {
  const keys = [...recordOf(value).properties.keys()];
  return [...keys.filter(key => arrayIndex(key) !== null).sort((a, b) => Number(a) - Number(b)), ...keys.filter(key => typeof key === 'string' && arrayIndex(key) === null), ...keys.filter(key => typeof key === 'symbol')];
}

// Snapshot each object's own keys when reaching that prototype, rechecking the
// descriptor before yielding and deduplicating even non-enumerable shadowing.
export function* enumerateProperties(value, tick = () => {}) {
  const visited = new Set();
  for (let current = value; current !== null; current = getPrototype(current)) {
    tick();
    for (const key of ownKeys(current)) {
      tick();
      if (typeof key !== 'string') continue;
      const descriptor = getOwnDescriptor(current, key);
      if (!descriptor || visited.has(key)) continue;
      visited.add(key);
      if (descriptor.enumerable) yield key;
    }
  }
}
