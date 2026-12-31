import { isOwned, createArray, defineData, getData, setData } from './values.mjs';

// Protocol dispatch and matching use owned objects/functions exclusively. No
// host String.match/search or RegExp protocol is used for page patterns.
export function installRegExpString(runtime, prototype, constructor) {
  const requireObject = value => {
    if (!isOwned(value)) throw new TypeError('RegExp protocol requires an owned object');
    return value;
  };
  const coercible = value => {
    if (value == null) throw new TypeError('String method requires a receiver');
    return value;
  };
  const methodOf = (value, symbol) => {
    const method = getData(runtime.toObject(value), symbol);
    if (method == null) return undefined;
    if (typeof method !== 'function') throw new TypeError('String protocol hook is not callable');
    return method;
  };
  const toLength = value => {
    const number = runtime.toNumber(value);
    return Number.isNaN(number) || number <= 0 ? 0 : Math.min(Math.trunc(number), Number.MAX_SAFE_INTEGER);
  };
  const advance = (text, index, unicode) => {
    if (!unicode || index + 1 >= text.length) return index + 1;
    const first = text.charCodeAt(index), second = text.charCodeAt(index + 1);
    return index + (first >= 0xd800 && first <= 0xdbff && second >= 0xdc00 && second <= 0xdfff ? 2 : 1);
  };
  runtime.advanceStringIndex = advance;
  const protocol = (name, callback, length = 1) => defineData(prototype, runtime.wellKnownSymbols[name], runtime.builtin(`[Symbol.${name}]`, callback, {length}), {enumerable:false});
  const stringMethod = (name, callback, length = 1) => defineData(runtime.stringPrototype, name, runtime.builtin(name, callback, {length}), {enumerable:false});
  for (const name of ['match', 'search']) stringMethod(name, (receiver, args) => {
    coercible(receiver);
    const pattern = args[0], symbol = runtime.wellKnownSymbols[name];
    if (pattern != null) {
      const hook = methodOf(pattern, symbol);
      if (hook !== undefined) return Reflect.apply(hook, pattern, [receiver]);
    }
    const text = runtime.toString(receiver);
    const regexp = runtime.construct(constructor, [pattern]);
    return Reflect.apply(getData(regexp, symbol), regexp, [text]);
  });
  protocol('match', (receiver, args) => {
    const regexp = requireObject(receiver), text = runtime.toString(args[0]);
    const flags = runtime.toString(getData(regexp, 'flags'));
    if (!flags.includes('g')) return runtime.regexpExec(regexp, text);
    const unicode = flags.includes('u') || flags.includes('v');
    setData(regexp, 'lastIndex', 0);
    const matches = createArray(runtime.arrayPrototype);
    let count = 0;
    while (true) {
      runtime.tick();
      const result = runtime.regexpExec(regexp, text);
      if (result === null) return count === 0 ? null : matches;
      const matched = runtime.toString(getData(requireObject(result), '0'));
      defineData(matches, String(count++), matched);
      if (matched === '') setData(regexp, 'lastIndex', advance(text, toLength(getData(regexp, 'lastIndex')), unicode));
    }
  });
  protocol('search', (receiver, args) => {
    const regexp = requireObject(receiver), text = runtime.toString(args[0]);
    const previous = getData(regexp, 'lastIndex');
    if (!Object.is(previous, 0)) setData(regexp, 'lastIndex', 0);
    const result = runtime.regexpExec(regexp, text);
    const current = getData(regexp, 'lastIndex');
    if (!Object.is(previous, current)) setData(regexp, 'lastIndex', previous);
    return result === null ? -1 : getData(requireObject(result), 'index');
  });
  const substitution = (matched, text, position, captures, groups, replacement) => {
    const named = groups === undefined ? undefined : runtime.toObject(groups);
    let output = '';
    for (let i = 0; i < replacement.length; i++) {
      runtime.tick();
      const char = replacement[i], next = replacement[i + 1];
      if (char !== '$' || next === undefined) { output += char; continue; }
      if (next === '$') { output += '$'; i++; }
      else if (next === '&') { output += matched; i++; }
      else if (next === '`') { output += text.slice(0, position); i++; }
      else if (next === "'") { output += text.slice(position + matched.length); i++; }
      else if (next >= '0' && next <= '9') {
        let index = Number(next), consumed = 1;
        const second = replacement[i + 2];
        if (second >= '0' && second <= '9') {
          const pair = index * 10 + Number(second);
          if (pair > 0 && pair <= captures.length) { index = pair; consumed = 2; }
        }
        if (index > 0 && index <= captures.length) { output += captures[index - 1] ?? ''; i += consumed; }
        else output += '$';
      } else if (next === '<' && named !== undefined) {
        let end = i + 2;
        while (end < replacement.length && replacement[end] !== '>') { runtime.tick(); end++; }
        if (end === replacement.length) output += '$';
        else {
          const capture = getData(named, replacement.slice(i + 2, end));
          output += capture === undefined ? '' : runtime.toString(capture); i = end;
        }
      } else output += '$';
    }
    return output;
  };
  stringMethod('replace', (receiver, args) => {
    coercible(receiver);
    const [pattern, replacement] = args;
    if (pattern != null) {
      const hook = methodOf(pattern, runtime.wellKnownSymbols.replace);
      if (hook !== undefined) return Reflect.apply(hook, pattern, [receiver, replacement]);
    }
    const text = runtime.toString(receiver), search = runtime.toString(pattern);
    const functional = typeof replacement === 'function';
    const replaceText = functional ? undefined : runtime.toString(replacement);
    const position = text.indexOf(search);
    if (position < 0) return text;
    const replaced = functional ? runtime.toString(Reflect.apply(replacement, undefined, [search, position, text])) : substitution(search, text, position, [], undefined, replaceText);
    return text.slice(0, position) + replaced + text.slice(position + search.length);
  }, 2);
  protocol('replace', (receiver, args) => {
    const regexp = requireObject(receiver), text = runtime.toString(args[0]), replacement = args[1];
    const functional = typeof replacement === 'function';
    const replaceText = functional ? undefined : runtime.toString(replacement);
    const flags = runtime.toString(getData(regexp, 'flags'));
    const global = flags.includes('g'), unicode = flags.includes('u') || flags.includes('v');
    if (global) setData(regexp, 'lastIndex', 0);
    const results = [];
    while (true) {
      runtime.tick();
      const result = runtime.regexpExec(regexp, text);
      if (result === null) break;
      results.push(requireObject(result));
      if (!global) break;
      const matched = runtime.toString(getData(result, '0'));
      if (matched === '') setData(regexp, 'lastIndex', advance(text, toLength(getData(regexp, 'lastIndex')), unicode));
    }
    let output = '', nextSource = 0;
    for (const result of results) {
      runtime.tick();
      const count = Math.max(toLength(getData(result, 'length')) - 1, 0);
      const matched = runtime.toString(getData(result, '0'));
      const number = runtime.toNumber(getData(result, 'index'));
      const position = Math.min(Math.max(Number.isNaN(number) ? 0 : Math.trunc(number), 0), text.length);
      const captures = [];
      for (let i = 1; i <= count; i++) {
        runtime.tick(); const capture = getData(result, String(i));
        captures.push(capture === undefined ? undefined : runtime.toString(capture));
      }
      const groups = getData(result, 'groups');
      let replaced;
      if (functional) {
        const callbackArgs = [matched, ...captures, position, text];
        if (groups !== undefined) callbackArgs.push(groups);
        replaced = runtime.toString(Reflect.apply(replacement, undefined, callbackArgs));
      } else replaced = substitution(matched, text, position, captures, groups, replaceText);
      // Custom exec may provide overlapping/out-of-order positions. Callbacks
      // still run for those results, but their text must not be inserted twice.
      if (position >= nextSource) {
        output += text.slice(nextSource, position) + replaced;
        nextSource = position + matched.length;
      }
    }
    return output + text.slice(nextSource);
  }, 2);

  stringMethod('split', (receiver, args) => {
    coercible(receiver);
    const [separator, limit] = args;
    if (separator != null) {
      const hook = methodOf(separator, runtime.wellKnownSymbols.split);
      if (hook !== undefined) return Reflect.apply(hook, separator, [receiver, limit]);
    }
    const text = runtime.toString(receiver);
    const maximum = limit === undefined ? 4294967295 : runtime.toUint32(limit);
    const search = runtime.toString(separator);
    const result = createArray(runtime.arrayPrototype);
    let count = 0;
    const append = value => { runtime.tick(); defineData(result, String(count++), value); };
    if (maximum === 0) return result;
    if (separator === undefined) { append(text); return result; }
    if (search === '') {
      for (let i = 0; i < text.length && count < maximum; i++) append(text[i]);
      return result;
    }
    let position = 0;
    while (true) {
      runtime.tick();
      const end = text.indexOf(search, position);
      if (end < 0) { append(text.slice(position)); return result; }
      append(text.slice(position, end));
      if (count === maximum) return result;
      position = end + search.length;
    }
  }, 2);
  protocol('split', (receiver, args) => {
    const regexp = requireObject(receiver), text = runtime.toString(args[0]);
    // Species selection is owned too. Custom interpreted constructors may
    // return a custom exec object; general subclass/newTarget is still absent.
    let species = constructor;
    const creator = getData(regexp, 'constructor');
    if (creator !== undefined) {
      requireObject(creator);
      const candidate = getData(creator, runtime.wellKnownSymbols.species);
      if (candidate != null) {
        if (!runtime.functions.get(candidate)?.constructable) throw new TypeError('RegExp species is not an interpreted constructor');
        species = candidate;
      }
    }
    const flags = runtime.toString(getData(regexp, 'flags'));
    const unicode = flags.includes('u') || flags.includes('v');
    const splitter = requireObject(runtime.construct(species, [regexp, flags.includes('y') ? flags : flags + 'y']));
    const result = createArray(runtime.arrayPrototype);
    const maximum = args[1] === undefined ? 4294967295 : runtime.toUint32(args[1]);
    let count = 0;
    const append = value => { runtime.tick(); defineData(result, String(count++), value); return count === maximum; };
    if (maximum === 0) return result;
    if (text.length === 0) {
      if (runtime.regexpExec(splitter, text) === null) append(text);
      return result;
    }
    let previous = 0, position = 0;
    while (position < text.length) {
      runtime.tick();
      setData(splitter, 'lastIndex', position);
      const match = runtime.regexpExec(splitter, text);
      if (match === null) { position = advance(text, position, unicode); continue; }
      const end = Math.min(toLength(getData(splitter, 'lastIndex')), text.length);
      if (end === previous) { position = advance(text, position, unicode); continue; }
      if (append(text.slice(previous, position))) return result;
      previous = end;
      const captures = Math.max(toLength(getData(requireObject(match), 'length')) - 1, 0);
      for (let i = 1; i <= captures; i++) {
        runtime.tick();
        if (append(getData(match, String(i)))) return result;
      }
      position = previous;
    }
    append(text.slice(previous));
    return result;
  }, 2);

}
