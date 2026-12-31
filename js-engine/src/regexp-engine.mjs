import { ExecutionLimitError } from './errors.mjs';

// UTF-16 pattern parser and ordered backtracking VM. Page patterns never go
// through the host RegExp constructor or host matching/string-regexp methods.
const lineTerminator = char => char === '\n' || char === '\r' || char === '\u2028' || char === '\u2029';
const digit = char => char >= '0' && char <= '9';
const word = char => char !== undefined && (digit(char) || char >= 'a' && char <= 'z' || char >= 'A' && char <= 'Z' || char === '_');
const space = char => char !== undefined && ('\t\n\v\f\r \u00a0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff'.includes(char) || char >= '\u2000' && char <= '\u200a');
const canonical = char => {
  const upper = char.toUpperCase();
  return upper.length !== 1 || char.charCodeAt(0) >= 128 && upper.charCodeAt(0) < 128 ? char : upper;
};
const budget = () => { let remaining = 100000; return () => { if (--remaining < 0) throw new ExecutionLimitError(); }; };

export function compilePattern(source, flags = '', { tick = budget() } = {}) {
  if (typeof source !== 'string' || typeof flags !== 'string') throw new TypeError('Pattern and flags must be strings');
  const seen = new Set();
  for (const flag of flags) {
    tick();
    if (!'gimsy'.includes(flag) || seen.has(flag)) throw new SyntaxError(`Unsupported or duplicate regular expression flag ${flag}`);
    seen.add(flag);
  }
  let pos = 0, captures = 0, depth = 0;
  const fail = message => { throw new SyntaxError(`${message} in regular expression at ${pos}`); };
  const read = () => { tick(); return source[pos++]; };
  const literal = value => ({ type: 'char', value });
  const hex = length => {
    let value = 0;
    for (let i = 0; i < length; i++) {
      const char = read();
      const code = char === undefined ? -1 : '0123456789abcdef'.indexOf(char.toLowerCase());
      if (code < 0) fail('Invalid hexadecimal escape');
      value = value * 16 + code;
    }
    return literal(String.fromCharCode(value));
  };
  function escape(inClass) {
    const char = read();
    if (char === undefined) fail('Unterminated escape');
    if ('dDsSwW'.includes(char)) return { type: 'set', kind: char.toLowerCase(), negate: char === char.toUpperCase() };
    if (char === 'b' || char === 'B') return inClass ? literal(char === 'b' ? '\b' : 'B') : { type: 'assert', kind: char };
    const controls = { n: '\n', r: '\r', t: '\t', f: '\f', v: '\v' };
    if (Object.hasOwn(controls, char)) return literal(controls[char]);
    if (char === 'x' || char === 'u') return hex(char === 'x' ? 2 : 4);
    if (char === 'c') {
      const control = read();
      if (control === undefined || !(control >= 'a' && control <= 'z' || control >= 'A' && control <= 'Z')) fail('Invalid control escape');
      return literal(String.fromCharCode(control.toUpperCase().charCodeAt(0) % 32));
    }
    if (digit(char)) {
      if (char !== '0' || digit(source[pos])) fail('Backreferences and legacy octal escapes are not implemented');
      return literal('\0');
    }
    if (char === 'k' && source[pos] === '<') fail('Named backreferences are not implemented');
    return literal(char);
  }
  function characterClass() {
    const negate = source[pos] === '^'; if (negate) read();
    const entries = [];
    const item = () => source[pos] === '\\' ? (read(), escape(true)) : literal(read());
    while (pos < source.length && source[pos] !== ']') {
      const left = item();
      if (source[pos] === '-' && pos + 1 < source.length && source[pos + 1] !== ']') {
        read(); const right = item();
        if (left.type !== 'char' || right.type !== 'char') fail('Class range endpoints must be characters');
        const from = left.value.charCodeAt(0), to = right.value.charCodeAt(0);
        if (from > to) fail('Reversed character class range');
        entries.push({ type: 'range', from, to });
      } else entries.push(left);
    }
    if (read() !== ']') fail('Unterminated character class');
    return { type: 'class', entries, negate };
  }
  function group() {
    if (++depth > 128) throw new RangeError('Regular expression nesting limit exceeded');
    let capture = null;
    if (source[pos] === '?') {
      read();
      if (read() !== ':') fail('Lookarounds and named groups are not implemented');
    } else {
      capture = ++captures;
      if (captures > 128) throw new RangeError('Regular expression capture limit exceeded');
    }
    const child = disjunction();
    if (read() !== ')') fail('Unterminated group');
    depth--;
    return { type: 'group', capture, child };
  }
  function quantifier(atom, firstCapture) {
    let min, max;
    const next = source[pos];
    if (next === '*' || next === '+' || next === '?') {
      read(); min = next === '+' ? 1 : 0; max = next === '?' ? 1 : Infinity;
    } else if (next === '{') {
      read();
      const number = () => {
        if (!digit(source[pos])) fail('Invalid repetition count');
        let value = 0;
        while (digit(source[pos])) { value = value * 10 + Number(read()); if (!Number.isSafeInteger(value)) fail('Repetition count too large'); }
        return value;
      };
      min = number(); max = min;
      if (source[pos] === ',') { read(); max = source[pos] === '}' ? Infinity : number(); }
      if (read() !== '}' || min > max) fail('Invalid repetition range');
    } else return atom;
    if (atom.type === 'assert') fail('Cannot quantify an assertion');
    const greedy = source[pos] !== '?'; if (!greedy) read();
    return { type: 'repeat', child: atom, min, max, greedy, firstCapture, lastCapture: captures };
  }
  function disjunction() {
    const alternatives = [];
    do {
      const children = [];
      while (pos < source.length && source[pos] !== ')' && source[pos] !== '|') {
        const firstCapture = captures + 1, char = read();
        let atom;
        if (char === '\\') atom = escape(false);
        else if (char === '[') atom = characterClass();
        else if (char === '(') atom = group();
        else if (char === '.') atom = { type: 'dot' };
        else if (char === '^' || char === '$') atom = { type: 'assert', kind: char };
        else if ('*+?{}'.includes(char)) fail('Unexpected quantifier or unsupported legacy brace');
        else atom = literal(char);
        children.push(quantifier(atom, firstCapture));
      }
      alternatives.push({ type: 'sequence', children });
      if (source[pos] !== '|') break;
      read();
    } while (true);
    return { type: 'alternation', alternatives };
  }
  const ast = disjunction();
  if (pos !== source.length) fail('Unexpected closing group');
  const code = [];
  let repeats = 0;
  function compile(node) {
    tick();
    switch (node.type) {
      case 'sequence': for (const child of node.children) compile(child); break;
      case 'alternation': {
        const jumps = [];
        for (let i = 0; i < node.alternatives.length; i++) {
          const split = i < node.alternatives.length - 1 ? { type: 'split', alternate: null } : null;
          if (split) code.push(split);
          compile(node.alternatives[i]);
          if (split) { const jump = { type: 'jump', target: null }; code.push(jump); jumps.push(jump); split.alternate = code.length; }
        }
        for (const jump of jumps) jump.target = code.length;
        break;
      }
      case 'group':
        if (node.capture !== null) code.push({ type: 'save', slot: node.capture * 2 });
        compile(node.child);
        if (node.capture !== null) code.push({ type: 'save', slot: node.capture * 2 + 1 });
        break;
      case 'repeat': {
        const id = repeats++, init = { type: 'repeatInit', id };
        code.push(init);
        const gate = code.length;
        const instruction = { ...node, type: 'repeat', id, end: null };
        delete instruction.child;
        code.push(instruction); compile(node.child);
        code.push({ type: 'repeatEnd', id, min: node.min, gate });
        instruction.end = code.length;
        break;
      }
      case 'class': {
        // Canonicalize the finite UTF-16 range ourselves for legacy /i.
        const folded = seen.has('i') ? new Set() : null;
        if (folded) for (const entry of node.entries) {
          tick();
          if (entry.type === 'char') folded.add(canonical(entry.value));
          if (entry.type === 'range') for (let c = entry.from; c <= entry.to; c++) { tick(); folded.add(canonical(String.fromCharCode(c))); }
        }
        code.push({ ...node, folded }); break;
      }
      default: code.push(node);
    }
  }
  compile(ast); code.push({ type: 'accept' });
  return { source, flags, code, captureCount: captures };
}

export function matchPattern(compiled, input, { start = 0, sticky = compiled.flags.includes('y'), tick = budget() } = {}) {
  if (typeof input !== 'string' || !Number.isSafeInteger(start) || start < 0) throw new TypeError('Expected string input and non-negative integer start');
  const insensitive = compiled.flags.includes('i'), multiline = compiled.flags.includes('m'), dotAll = compiled.flags.includes('s');
  const equal = (left, right) => insensitive ? canonical(left) === canonical(right) : left === right;
  const inSet = (entry, char) => {
    const member = entry.kind === 'd' ? digit(char) : entry.kind === 'w' ? word(char) : space(char);
    return entry.negate ? !member : member;
  };
  const classContains = (node, char) => {
    const code = char.charCodeAt(0);
    let found = insensitive && node.folded.has(canonical(char));
    if (!found) for (const entry of node.entries) {
      tick();
      const matches = entry.type === 'set' ? inSet(entry, char) : !insensitive && (entry.type === 'range' ? code >= entry.from && code <= entry.to : entry.value === char);
      if (matches) { found = true; break; }
    }
    return node.negate ? !found : !!found;
  };
  for (let begin = start; begin <= input.length; begin++) {
    tick();
    const stack = [{ pc: 0, pos: begin, captures: [], repeats: [] }];
    while (stack.length) {
      let state = stack.pop();
      while (state) {
        tick();
        const instruction = compiled.code[state.pc], char = input[state.pos];
        switch (instruction.type) {
          case 'accept': {
            const values = [input.slice(begin, state.pos)];
            for (let i = 1; i <= compiled.captureCount; i++) {
              tick();
              values.push(state.captures[i * 2] === undefined || state.captures[i * 2 + 1] === undefined ? undefined : input.slice(state.captures[i * 2], state.captures[i * 2 + 1]));
            }
            return { index: begin, end: state.pos, values };
          }
          case 'char': case 'dot': case 'set': case 'class': {
            const matches = char !== undefined && (instruction.type === 'char' ? equal(instruction.value, char) : instruction.type === 'dot' ? dotAll || !lineTerminator(char) : instruction.type === 'set' ? inSet(instruction, char) : classContains(instruction, char));
            if (matches) { state.pos++; state.pc++; } else state = null;
            break;
          }
          case 'assert': {
            const position = state.pos, before = input[position - 1];
            const boundary = word(before) !== word(char);
            const matches = instruction.kind === '^' ? position === 0 || multiline && lineTerminator(before) : instruction.kind === '$' ? position === input.length || multiline && lineTerminator(char) : instruction.kind === 'b' ? boundary : !boundary;
            if (matches) state.pc++; else state = null;
            break;
          }
          case 'jump': state.pc = instruction.target; break;
          case 'split':
            stack.push({ ...state, pc: instruction.alternate, captures: state.captures.slice(), repeats: state.repeats.slice() });
            state.pc++; break;
          case 'save': state.captures[instruction.slot] = state.pos; state.pc++; break;
          case 'repeatInit':
            state.repeats[instruction.id] = { count: 0, start: state.pos }; state.pc++; break;
          case 'repeat': {
            const counter = state.repeats[instruction.id];
            const canExit = counter.count >= instruction.min, canRepeat = counter.count < instruction.max;
            const exit = canExit ? { ...state, pc: instruction.end, captures: state.captures.slice(), repeats: state.repeats.slice() } : null;
            const body = canRepeat ? { ...state, pc: state.pc + 1, captures: state.captures.slice(), repeats: state.repeats.slice() } : null;
            if (body) {
              for (let i = instruction.firstCapture; i <= instruction.lastCapture; i++) { tick(); body.captures[i * 2] = undefined; body.captures[i * 2 + 1] = undefined; }
              body.repeats[instruction.id] = { count: counter.count, start: state.pos };
            }
            const first = instruction.greedy ? body : exit, second = instruction.greedy ? exit : body;
            if (first && second) stack.push(second);
            state = first ?? second; break;
          }
          case 'repeatEnd': {
            const counter = state.repeats[instruction.id];
            // An optional empty repetition must fail this path, so captures from
            // that abandoned iteration cannot replace the previous captures.
            if (counter.start === state.pos && counter.count >= instruction.min) state = null;
            else { state.repeats[instruction.id] = { count: counter.count + 1, start: state.pos }; state.pc = instruction.gate; }
            break;
          }
          default: throw new Error('Unknown regular expression instruction');
        }
      }
    }
    if (sticky) break;
  }
  return null;
}
