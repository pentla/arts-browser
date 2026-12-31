import { installMath } from './math-builtins.mjs';
import { installClock } from './clock-builtins.mjs';
import { installIterators } from './iterator-builtins.mjs';
import { installCollections } from './collection-builtins.mjs';
import { installRegExp } from './regexp-builtins.mjs';
import { installSymbols } from './symbol-builtins.mjs';
import { ExecutionLimitError, ThrownValue, UncaughtJavaScriptError, makeLocator, formatRuntimeStack, installErrors } from './errors.mjs';
import { installPrimitives } from './primitive-builtins.mjs';
import { installConversions } from './conversions.mjs';
import { installFunction } from './function-builtins.mjs';
import { installObject } from './object-builtins.mjs';
import { installArray } from './array-builtins.mjs';
import { createArray, createObject, registerOwned, isOwned, getPrototype, defineData, getData, setData, hasData, isObjectValue, isArray, enumerateProperties, defineProperty, deleteData, getOwnDescriptor, isExtensible } from './values.mjs';

// An intentionally small JavaScript interpreter. No eval, Function or host VM.
export function tokenize(source) {
  const tokens = [];
  let i = 0;
  let expressionAllowed = true, statementStart = true;
  let pendingFunction = null, functionBody = null;
  const contexts = [];
  const statementIdentifiers = new WeakSet();
  const expressionKeywords = new Set(['return', 'throw', 'typeof', 'void', 'delete', 'new', 'in', 'instanceof', 'yield', 'await']);
  const controls = new Set(['if', 'while', 'for', 'with', 'switch', 'catch']);
  // Track lexical goals without evaluating patterns. Parenthesis/brace contexts
  // distinguish division after a value from regexp at a statement/expression start.
  function emit(token) {
    const previous = tokens.at(-1);
    const value = token.value;
    tokens.push(token);
    if (token.kind === 'identifier') {
      if (statementStart) statementIdentifiers.add(token);
      const property = previous?.value === '.' || (contexts.at(-1)?.type === 'object' && ['{', ','].includes(previous?.value));
      if (!property && value === 'function') pendingFunction = { expression: !statementStart };
      expressionAllowed = !property && (expressionKeywords.has(value) || ['else', 'do', 'case'].includes(value));
      statementStart = !property && ['else', 'do'].includes(value);
      return;
    }
    if (token.kind !== 'punctuation') { expressionAllowed = false; statementStart = false; return; }
    if (value === '(') {
      if (pendingFunction) {
        contexts.push({ type: 'functionParams', fn: pendingFunction }); pendingFunction = null;
      } else contexts.push({ type: 'paren', control: previous?.kind === 'identifier' && controls.has(previous.value) && tokens.at(-3)?.value !== '.' });
      expressionAllowed = true; statementStart = false;
    } else if (value === ')') {
      const context = contexts.pop();
      if (context?.type === 'functionParams') functionBody = context.fn;
      expressionAllowed = !!context?.control; statementStart = !!context?.control;
    } else if (value === '{') {
      const type = functionBody ? (functionBody.expression ? 'functionExpression' : 'functionDeclaration') : statementStart || !expressionAllowed ? 'block' : 'object';
      contexts.push({ type }); functionBody = null;
      expressionAllowed = true; statementStart = type !== 'object';
    } else if (value === '}') {
      const context = contexts.pop();
      expressionAllowed = context?.type === 'block' || context?.type === 'functionDeclaration';
      statementStart = expressionAllowed;
    } else if (value === '[') {
      contexts.push({ type: 'bracket' }); expressionAllowed = true; statementStart = false;
    } else if (value === ']') {
      contexts.pop(); expressionAllowed = false; statementStart = false;
    } else if (value === ':' && statementIdentifiers.has(previous) && !['case', 'default'].includes(previous.value)) {
      expressionAllowed = true; statementStart = true;
    } else if (value === '++' || value === '--') {
      statementStart = false; // prefix preserves the expression goal; postfix the value goal
    } else {
      expressionAllowed = value !== '.';
      statementStart = value === ';' && !contexts.some(context => context.control && context.type === 'paren');
    }
  }
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    if (source.startsWith('//', i)) { const end = source.indexOf('\n', i); i = end < 0 ? source.length : end; continue; }
    if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) throw new SyntaxError('Unterminated comment');
      i = end + 2; continue;
    }
    const start = i;
    if (source[i] === '/' && expressionAllowed) {
      i++;
      const patternStart = i;
      let inClass = false, closed = false;
      while (i < source.length) {
        const character = source[i];
        if (/[\r\n\u2028\u2029]/.test(character)) throw new SyntaxError(`Newline in regular expression at ${i}`);
        if (character === '\\') {
          if (i + 1 >= source.length || /[\r\n\u2028\u2029]/.test(source[i + 1])) throw new SyntaxError(`Unterminated regular expression escape at ${i}`);
          i += 2; continue;
        }
        if (character === '[') inClass = true;
        else if (character === ']') inClass = false;
        else if (character === '/' && !inClass) { closed = true; break; }
        i++;
      }
      if (!closed) throw new SyntaxError(`Unterminated regular expression at ${start}`);
      const pattern = source.slice(patternStart, i++);
      const flagStart = i;
      while (i < source.length && /[\w$]/.test(source[i])) i++;
      const flags = source.slice(flagStart, i);
      if (/[^dgimsuvy]/.test(flags) || new Set(flags).size !== flags.length || (flags.includes('u') && flags.includes('v'))) {
        throw new SyntaxError(`Invalid regular expression flags at ${flagStart}`);
      }
      emit({ kind: 'regexp', value: { pattern, flags }, start });
      continue;
    }
    const quote = source[i];
    if (quote === '"' || quote === "'") {
      i++;
      let value = '';
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\n' || source[i] === '\r') throw new SyntaxError('Newline in string');
        if (source[i] === '\\') {
          i++;
          const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' };
          if (i >= source.length) throw new SyntaxError('Unterminated escape');
          value += escapes[source[i]] ?? source[i]; i++;
        } else value += source[i++];
      }
      if (source[i] !== quote) throw new SyntaxError('Unterminated string');
      i++;
      emit({ kind: 'string', value, start }); continue;
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(source.slice(i));
    if (number) { emit({ kind: 'number', value: Number(number[0]), start }); i += number[0].length; continue; }
    const identifier = /^[a-z_$][\w$]*/i.exec(source.slice(i));
    if (identifier) { emit({ kind: 'identifier', value: identifier[0], start }); i += identifier[0].length; continue; }
    const operator = /^(>>>=|<<=|>>=|===|!==|>>>|<<|>>|==|!=|<=|>=|&&|\|\||\+=|-=|\*=|\/=|%=|\|=|&=|\^=|\+\+|--|[{}()[\].,;:+*/%<>=!\-?|&^~])/.exec(source.slice(i));
    if (!operator) throw new SyntaxError(`Unsupported token at ${i}: ${source[i]}`);
    emit({ kind: 'punctuation', value: operator[0], start }); i += operator[0].length;
  }
  emit({ kind: 'eof', value: '<eof>', start: i });
  return tokens;
}

const assignmentOperators = new Set(['=', '+=', '-=', '*=', '/=', '%=', '|=', '&=', '^=', '<<=', '>>=', '>>>=']);
const precedence = {
  ',': 0, ...Object.fromEntries([...assignmentOperators].map(operator => [operator, 1])),
  '||': 3, '&&': 4, '|': 5, '^': 6, '&': 7,
  '==': 8, '!=': 8, '===': 8, '!==': 8,
  '<': 9, '>': 9, '<=': 9, '>=': 9, 'instanceof': 9, 'in': 9,
  '<<': 10, '>>': 10, '>>>': 10, '+': 11, '-': 11, '*': 12, '/': 12, '%': 12,
};
export function parseJavaScript(source, { filename = 'page.js' } = {}) {
  const locate = makeLocator(source, filename);
  try { return parseProgram(source, locate); }
  catch (error) {
    if (error instanceof SyntaxError && !error.runtimeLocation) {
      const offset = Number(/at (\d+)/.exec(error.message)?.[1] ?? source.length);
      error.runtimeLocation = locate(offset);
    }
    throw error;
  }
}
function parseProgram(source, locate) {
  const tokens = tokenize(source);
  let pos = 0, loopDepth = 0, switchDepth = 0, functionDepth = 0, labels = [];
  const reservedLabels = new Set(('break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with let static yield await implements interface package private protected public').split(' '));
  const isLabel = offset => tokens[offset]?.kind === 'identifier' && tokens[offset + 1]?.value === ':' && !reservedLabels.has(tokens[offset].value);
  const peek = () => tokens[pos];
  const at = value => peek().kind !== 'string' && peek().value === value;
  const take = value => { if (at(value)) { pos++; return true; } return false; };
  const expect = value => { if (!take(value)) throw new SyntaxError(`Expected ${value} at ${peek().start}`); };
  const identifier = () => {
    const token = tokens[pos++];
    if (token.kind !== 'identifier') throw new SyntaxError(`Expected identifier at ${token.start}`);
    return token.value;
  };
  function functionExpression() {
    const name = at('(') ? null : identifier();
    return functionTail(name);
  }
  function functionTail(name) {
    expect('(');
    const params = [];
    if (!at(')')) do { params.push(identifier()); } while (take(','));
    expect(')');
    const outerLoop = loopDepth, outerSwitch = switchDepth, outerLabels = labels;
    loopDepth = 0; switchDepth = 0; labels = []; functionDepth++;
    const body = block();
    functionDepth--; loopDepth = outerLoop; switchDepth = outerSwitch; labels = outerLabels;
    return { type: 'function', name, params, body };
  }
  function atom() {
    let node;
    const token = peek();
    if (token.kind === 'regexp') { pos++; node = { type: 'regexp', ...token.value }; }
    else if (token.kind === 'number' || token.kind === 'string') { pos++; node = { type: 'literal', value: token.value }; }
    else if (take('(')) { node = expression(); expect(')'); }
    else if (take('function')) node = functionExpression();
    else if (take('[')) {
      const items = [];
      while (!at(']')) {
        if (take(',')) { items.push(null); continue; }
        items.push(expression(1));
        if (!take(',')) break;
      }
      expect(']'); node = { type: 'array', items };
    } else if (take('{')) {
      const entries = [];
      while (!at('}')) {
        const first = tokens[pos++];
        if (!['identifier', 'string', 'number'].includes(first.kind)) throw new SyntaxError(`Invalid object key at ${first.start}`);
        if (first.kind === 'identifier' && ['get', 'set'].includes(first.value) && !at(':')) {
          const key = tokens[pos++];
          if (!['identifier', 'string', 'number'].includes(key.kind)) throw new SyntaxError(`Invalid accessor key at ${key.start}`);
          const fn = functionTail(`${first.value} ${key.value}`);
          if (fn.params.length !== (first.value === 'get' ? 0 : 1)) throw new SyntaxError(`Invalid ${first.value} parameter count at ${key.start}`);
          fn.method = true;
          entries.push([key.value, fn, first.value]);
        } else {
          expect(':'); entries.push([first.value, expression(1)]);
        }
        if (!take(',')) break;
      }
      expect('}'); node = { type: 'object', entries };
    } else if (token.kind === 'identifier') {
      pos++;
      if (['true', 'false', 'null'].includes(token.value)) node = { type: 'literal', value: { true: true, false: false, null: null }[token.value] };
      else node = { type: 'identifier', name: token.value };
    } else throw new SyntaxError(`Expected expression at ${token.start}`);
    return node;
  }
  function memberTail(node, calls = true) {
    while (true) {
      if (take('.')) node = { type: 'member', object: node, key: { type: 'literal', value: identifier() } };
      else if (take('[')) { const key = expression(); expect(']'); node = { type: 'member', object: node, key }; }
      else if (calls && take('(')) {
        const args = [];
        if (!at(')')) do { args.push(expression(1)); } while (take(','));
        expect(')'); node = { type: 'call', callee: node, args };
      } else break;
    }
    return node;
  }
  function memberExpression() {
    if (take('new')) {
      const callee = memberExpression();
      const args = [];
      if (take('(')) {
        if (!at(')')) do { args.push(expression(1)); } while (take(','));
        expect(')');
      }
      return memberTail({ type: 'new', callee, args }, false);
    }
    return memberTail(atom(), false);
  }
  function primary() { return memberTail(memberExpression()); }
  const isReference = node => node.type === 'member' || (node.type === 'identifier' && node.name !== 'this');
  function unary() {
    if (['++', '--'].some(at)) {
      const operator = tokens[pos++].value, argument = unary();
      if (!isReference(argument)) throw new SyntaxError('Invalid update target');
      return { type: 'update', operator, argument, prefix: true };
    }
    if (['!', '~', '-', '+', 'typeof', 'void', 'delete'].some(at)) {
      const operator = tokens[pos++].value;
      const argument = unary();
      if (operator === 'delete' && argument.type === 'identifier' && argument.name !== 'this') throw new SyntaxError('Cannot delete an unqualified identifier');
      return { type: 'unary', operator, argument };
    }
    const argument = primary();
    if (['++', '--'].some(at) && !/[\r\n]/.test(source.slice(tokens[pos - 1].start, peek().start))) {
      const operator = tokens[pos++].value;
      if (!isReference(argument)) throw new SyntaxError('Invalid update target');
      return { type: 'update', operator, argument, prefix: false };
    }
    return argument;
  }
  function expression(min = 0, allowIn = true) {
    let left = unary();
    while (true) {
      if (at('?') && min <= 2) {
        pos++;
        const consequent = expression(1);
        expect(':');
        left = { type: 'conditional', test: left, consequent, alternate: expression(1, allowIn) };
        continue;
      }
      const priority = ['punctuation', 'identifier'].includes(peek().kind) ? precedence[peek().value] : undefined;
      if (priority === undefined || priority < min || (!allowIn && at('in'))) break;
      const operator = tokens[pos++].value;
      const assignment = assignmentOperators.has(operator);
      if (assignment && !isReference(left)) throw new SyntaxError('Invalid assignment target');
      const right = expression(priority + (assignment ? 0 : 1), allowIn);
      left = { type: assignment ? 'assign' : 'binary', operator, left, right };
    }
    return left;
  }
  function declaration(header = false) {
    const kind = tokens[pos++].value, declarations = [];
    do {
      const name = identifier();
      const init = take('=') ? expression(1, !header) : null;
      if (kind === 'const' && !init && !header) throw new SyntaxError('Missing initializer in const declaration');
      declarations.push({ name, init });
    } while (take(','));
    if (!header) take(';');
    return { type: 'declare', kind, declarations };
  }
  function loopBody() {
    loopDepth++;
    const body = statement(true);
    loopDepth--;
    return body;
  }
  function block() {
    expect('{'); const body = [];
    while (!at('}')) { if (at('<eof>')) throw new SyntaxError('Unterminated block'); body.push(statement()); }
    expect('}'); return { type: 'block', body };
  }
  function statement(single = false) {
    if (isLabel(pos)) {
      const name = identifier(); expect(':');
      if (labels.some(label => label.name === name)) throw new SyntaxError(`Duplicate label ${name} at ${peek().start}`);
      let target = pos;
      while (isLabel(target)) target += 2;
      const iteration = ['while', 'do', 'for'].includes(tokens[target]?.value);
      labels.push({ name, iteration });
      const body = statement(true);
      labels.pop();
      // Every label in a directly chained label set targets the same iteration.
      let loop = body;
      while (loop.type === 'label') loop = loop.body;
      if (iteration) (loop.labels ??= []).push(name);
      return { type: 'label', name, body };
    }
    if (single && ['let', 'const', 'function'].some(at)) throw new SyntaxError('Lexical declaration requires a block');
    if (take(';')) return { type: 'empty' };
    if (at('{')) return block();
    if (['var', 'let', 'const'].some(at)) return declaration();
    if (take('function')) {
      const fn = functionExpression();
      if (!fn.name) throw new SyntaxError('Function declaration requires a name');
      return { type: 'functionDeclaration', fn };
    }
    if (take('return')) { if (!functionDepth) throw new SyntaxError('Return outside function'); const argument = at(';') || at('}') ? null : expression(); take(';'); return { type: 'return', argument }; }
    if (take('throw')) {
      const keyword = tokens[pos - 1];
      if (/[\r\n\u2028\u2029]/.test(source.slice(keyword.start + 5, peek().start))) throw new SyntaxError(`Newline after throw at ${keyword.start}`);
      const argument = expression();
      if (!take(';') && !at('}') && !at('<eof>')) throw new SyntaxError(`Expected semicolon at ${peek().start}`);
      return { type: 'throw', argument };
    }
    if (take('try')) {
      const body = block();
      let handler = null;
      if (take('catch')) {
        let param = null;
        if (take('(')) { param = identifier(); expect(')'); }
        handler = { type: 'catchClause', param, body: block() };
      }
      const finalizer = take('finally') ? block() : null;
      if (!handler && !finalizer) throw new SyntaxError(`try requires catch or finally at ${peek().start}`);
      return { type: 'try', body, handler, finalizer };
    }
    if (take('if')) {
      expect('('); const test = expression(); expect(')'); const consequent = statement(true);
      return { type: 'if', test, consequent, alternate: take('else') ? statement(true) : null };
    }
    if (take('switch')) {
      expect('('); const discriminant = expression(); expect(')'); expect('{');
      const cases = [];
      let hasDefault = false;
      switchDepth++;
      while (!at('}')) {
        let test;
        if (take('case')) test = expression();
        else if (take('default')) {
          if (hasDefault) throw new SyntaxError(`Duplicate default clause at ${peek().start}`);
          hasDefault = true; test = null;
        } else throw new SyntaxError(`Expected case or default at ${peek().start}`);
        expect(':');
        const consequent = [];
        while (!at('case') && !at('default') && !at('}')) {
          if (at('<eof>')) throw new SyntaxError('Unterminated switch');
          consequent.push(statement());
        }
        cases.push({ type: 'switchCase', test, consequent });
      }
      expect('}'); switchDepth--;
      return { type: 'switch', discriminant, cases };
    }
    if (take('do')) {
      const body = loopBody();
      expect('while'); expect('('); const test = expression(); expect(')'); take(';');
      return { type: 'doWhile', body, test };
    }
    if (take('while')) { expect('('); const test = expression(); expect(')'); return { type: 'while', test, body: loopBody() }; }
    if (take('for')) {
      expect('(');
      const init = at(';') ? null : ['var', 'let', 'const'].some(at) ? declaration(true) : expression(0, false);
      if (take('in')) {
        if (init?.type === 'declare') {
          if (init.declarations.length !== 1 || init.declarations[0].init) throw new SyntaxError('for-in requires one uninitialized binding');
        } else if (!init || !isReference(init)) throw new SyntaxError('Invalid for-in assignment target');
        const right = expression(); expect(')');
        return { type: 'forIn', left: init, right, body: loopBody() };
      }
      if (init?.type === 'declare' && init.kind === 'const' && init.declarations.some(item => !item.init)) throw new SyntaxError('Missing initializer in const declaration');
      expect(';');
      const test = at(';') ? null : expression(); expect(';');
      const update = at(')') ? null : expression(); expect(')');
      return { type: 'for', init, test, update, body: loopBody() };
    }
    if (at('break') || at('continue')) {
      const keyword = tokens[pos++], type = keyword.value;
      const newline = /[\r\n\u2028\u2029]/.test(source.slice(keyword.start + type.length, peek().start));
      const target = !newline && peek().kind === 'identifier' ? identifier() : null;
      if (target !== null) {
        const label = labels.find(label => label.name === target);
        if (!label || (type === 'continue' && !label.iteration)) throw new SyntaxError(`Invalid ${type} target ${target} at ${keyword.start}`);
      } else if (type === 'continue' ? !loopDepth : !loopDepth && !switchDepth) throw new SyntaxError(`${type} outside loop or switch`);
      const lineEnd = /[\r\n\u2028\u2029]/.test(source.slice(tokens[pos - 1].start + String(tokens[pos - 1].value).length, peek().start));
      if (!take(';') && !at('}') && !at('<eof>') && !lineEnd) throw new SyntaxError(`Expected semicolon at ${peek().start}`);
      return target === null ? { type } : { type, target };
    }
    const value = expression();
    // Require a terminator; unsupported syntax must not be silently ignored.
    if (!take(';') && !at('}') && !at('<eof>')) throw new SyntaxError(`Expected semicolon at ${peek().start}`);
    return { type: 'expression', value };
  }
  const located = parser => (...args) => {
    const start = peek().start;
    const node = parser(...args);
    if (node?.type && !node.loc) Object.defineProperty(node, 'loc', { value: locate(start) });
    return node;
  };
  // Non-enumerable source locations preserve the public AST's structural shape.
  statement = located(statement); expression = located(expression); atom = located(atom);
  primary = located(primary); unary = located(unary); memberExpression = located(memberExpression);
  block = located(block); declaration = located(declaration); functionExpression = located(functionExpression); functionTail = located(functionTail);
  const body = [];
  while (!at('<eof>')) body.push(statement());
  const program = { type: 'program', body };
  Object.defineProperty(program, 'loc', { value: locate(0) });
  validateScopes(program);
  return program;
}

// Collect var declarations without crossing a function boundary. Block functions
// use lexical bindings (strict-style semantics; Annex B is not implemented).
function varNames(node) {
  if (node.type === 'declare') return node.kind === 'var' ? node.declarations.map(item => item.name) : [];
  if (node.type === 'program' || node.type === 'block') return node.body.flatMap(varNames);
  if (node.type === 'if') return [...varNames(node.consequent), ...(node.alternate ? varNames(node.alternate) : [])];
  if (node.type === 'switch') return node.cases.flatMap(clause => clause.consequent.flatMap(varNames));
  if (['while', 'doWhile', 'label'].includes(node.type)) return varNames(node.body);
  if (node.type === 'try') return [...varNames(node.body), ...(node.handler ? varNames(node.handler.body) : []), ...(node.finalizer ? varNames(node.finalizer) : [])];
  if (node.type === 'forIn') return [...varNames(node.left), ...varNames(node.body)];
  if (node.type === 'for') return [...(node.init ? varNames(node.init) : []), ...varNames(node.body)];
  return [];
}
function scopeStatements(scope) { return scope.type === 'switch' ? scope.cases.flatMap(clause => clause.consequent) : scope.body; }
function lexicalNames(scope, functionBody = false) {
  return scopeStatements(scope).flatMap(child => child.type === 'declare' && child.kind !== 'var'
    ? child.declarations.map(item => ({ name: item.name, constant: child.kind === 'const' }))
    : child.type === 'functionDeclaration' && ['block', 'switch'].includes(scope.type) && !functionBody
      ? [{ name: child.fn.name, constant: false }] : []);
}
function validateScopes(node, params = null) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'function' || node.type === 'functionDeclaration') {
    const fn = node.type === 'function' ? node : node.fn;
    validateScopes(fn.body, fn.params);
    return;
  }
  if (node.type === 'catchClause' && node.param && lexicalNames(node.body).some(item => item.name === node.param)) throw new SyntaxError('Catch parameter conflicts with lexical declaration');
  if (node.type === 'forIn' && node.left.type === 'declare' && node.left.kind !== 'var' && varNames(node.body).includes(node.left.declarations[0].name)) throw new SyntaxError('Duplicate lexical declaration in for-in loop');
  if (node.type === 'for' && node.init?.type === 'declare' && node.init.kind !== 'var') {
    const names = node.init.declarations.map(item => item.name);
    if (new Set(names).size !== names.length || varNames(node.body).some(name => names.includes(name))) {
      throw new SyntaxError('Duplicate lexical declaration in for loop');
    }
  }
  if (['program', 'block', 'switch'].includes(node.type)) {
    const lexical = lexicalNames(node, params !== null), seen = new Set();
    const vars = new Set(varNames(node));
    // Direct function declarations are var-scoped in a program/function body.
    if (node.type === 'program' || params !== null) {
      for (const child of node.body) if (child.type === 'functionDeclaration') vars.add(child.fn.name);
    }
    for (const { name } of lexical) {
      if (seen.has(name) || vars.has(name) || params?.includes(name)) throw new SyntaxError(`Identifier '${name}' has already been declared`);
      seen.add(name);
    }
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) for (const child of value) {
      if (Array.isArray(child)) { for (const item of child) validateScopes(item); }
      else validateScopes(child);
    }
    else if (value && typeof value === 'object') validateScopes(value);
  }
}

class Environment {
  constructor(parent = null, kind = 'block') { this.parent = parent; this.kind = kind; this.bindings = new Map(); this.varDeclaredNames = new Set(); }
  declare(name, value, constant = false) {
    this.bindings.set(name, { value, constant, initialized: true, lexical: false });
    if (this.globalObject && name !== 'this') defineData(this.globalObject, name, value, {writable:!constant,enumerable:false});
  }
  propertyBinding(name) {
    const object = this.globalObject;
    return { initialized:true, lexical:false, constant:false,
      get value() { return getData(object,name); },
      set value(value) { setData(object,name,value); } };
  }
  validateLexical(name) {
    if (this.globalObject) {
      const descriptor = getOwnDescriptor(this.globalObject,name);
      if (!this.bindings.get(name)?.lexical && !this.varDeclaredNames.has(name) && (!descriptor || descriptor.configurable)) return;
    } else if (!this.bindings.has(name)) return;
    throw new SyntaxError(`Identifier '${name}' has already been declared`);
  }
  validateVar(name, functionDeclaration = false) {
    if (this.bindings.get(name)?.lexical) throw new SyntaxError(`Identifier '${name}' has already been declared`);
    if (!this.globalObject) return;
    const descriptor = getOwnDescriptor(this.globalObject,name);
    if (!descriptor && !isExtensible(this.globalObject)) throw new SyntaxError('Global object is not extensible');
    if (functionDeclaration && descriptor && !descriptor.configurable && (!('value' in descriptor) || !descriptor.writable || !descriptor.enumerable)) throw new SyntaxError(`Cannot declare global function ${name}`);
  }
  declareFunction(name, value) {
    if (this.globalObject) defineData(this.globalObject,name,value,{enumerable:true,configurable:false});
    else this.set(name,value);
  }
  declareLexical(name, constant = false) {
    if (this.bindings.has(name) && (!this.globalObject || this.bindings.get(name).lexical || this.varDeclaredNames.has(name))) throw new SyntaxError(`Identifier '${name}' has already been declared`);
    this.bindings.set(name, { value: undefined, constant, initialized: false, lexical: true });
  }
  declareVar(name) {
    const existing = this.bindings.get(name);
    if (existing?.lexical) throw new SyntaxError(`Identifier '${name}' has already been declared`);
    if (this.globalObject) {
      if (!getOwnDescriptor(this.globalObject,name)) defineData(this.globalObject,name,undefined,{enumerable:true,configurable:false});
      this.varDeclaredNames.add(name);
      if (!existing) this.bindings.set(name,{initialized:true,lexical:false});
    } else if (!existing) this.declare(name, undefined);
  }
  variableScope() { return this.kind === 'block' ? this.parent.variableScope() : this; }
  find(name) {
    const binding = this.bindings.get(name);
    if (!this.globalObject || binding?.lexical || name === 'this') return binding ?? this.parent?.find(name);
    return hasData(this.globalObject,name) ? this.propertyBinding(name) : undefined;
  }
  resolve(name) {
    const binding = this.find(name);
    if (!binding) throw new ReferenceError(`${name} is not defined`);
    if (!binding.initialized) throw new ReferenceError(`Cannot access '${name}' before initialization`);
    return binding;
  }
  initialize(name, value) {
    const binding = this.bindings.get(name);
    if (!binding || binding.initialized) throw new Error(`Invalid lexical initialization: ${name}`);
    binding.value = value; binding.initialized = true;
  }
  get(name) { return this.resolve(name).value; }
  set(name, value) { const binding = this.resolve(name); if (binding.constant) throw new TypeError('Assignment to constant'); binding.value = value; return value; }
}
const forbidden = new Set(['constructor', '__proto__', 'prototype', 'caller', 'callee', 'arguments']);
class ReturnValue { constructor(value) { this.value = value; } }
class LoopControl { constructor(type, target = null) { this.type = type; this.target = target; } }
function targetsLoop(control, node) {
  return control instanceof LoopControl && (control.target === null || node.labels?.includes(control.target));
}

export class JavaScriptRuntime {
  constructor(globals = {}, { maxSteps = 100000, clock = () => Date.now(), random = () => Math.random() } = {}) {
    this.objectPrototype = createObject();
    this.functionPrototype = registerOwned(function () { return undefined; }, this.objectPrototype);
    defineData(this.functionPrototype, 'length', 0, { writable: false, enumerable: false });
    defineData(this.functionPrototype, 'name', '', { writable: false, enumerable: false });
    this.functions = new WeakMap();
    this.functions.set(this.functionPrototype, { constructable: false });
    this.environment = new Environment(null, 'global');
    this.maxSteps = maxSteps;
    this.remaining = maxSteps;
    this.currentLocation = null;
    this.callFrames = [];
    installConversions(this);
    installArray(this);
    installObject(this);
    installFunction(this, parseJavaScript);
    installPrimitives(this);
    installSymbols(this);
    installIterators(this);
    installCollections(this);
    installClock(this, clock);
    installMath(this, random);
    installRegExp(this);
    installErrors(this);
    for (const [name, value] of Object.entries({ undefined, NaN, Infinity, ...globals })) this.environment.declare(name, value);
    this.globalObject = createObject(this.objectPrototype);
    for (const [name,binding] of this.environment.bindings) {
      if (['window','self','globalThis'].includes(name)) continue;
      const fixed = ['undefined','NaN','Infinity'].includes(name);
      defineData(this.globalObject,name,binding.value,{writable:!fixed,enumerable:false,configurable:!fixed});
    }
    this.environment.globalObject = this.globalObject;
    for (const name of ['window','self','globalThis']) this.environment.declare(name,this.globalObject);
    this.environment.declare('this', this.globalObject);
    // Explicitly exposed native bridges only. This is a language implementation,
    // not a hardened sandbox for hostile code.
  }
  tick() { if (--this.remaining < 0) throw new ExecutionLimitError(); }
  run(source, options) {
    const ast = parseJavaScript(source, options);
    this.remaining = this.maxSteps;
    this.currentLocation = ast.loc;
    try { return this.execute(ast, this.environment); }
    catch (error) { throw this.normalizeException(error); }
  }
  normalizeException(error) {
    if (error instanceof ReturnValue) return new SyntaxError('Return outside function');
    if (error instanceof ThrownValue) return new UncaughtJavaScriptError(error);
    return error;
  }
  annotate(error, location) {
    if (error instanceof Error && !error.runtimeLocation) {
      error.runtimeLocation = location;
      error.runtimeFrames = this.callFrames.map(frame => ({ ...frame }));
      error.interpretedStack = formatRuntimeStack(error.name, error.message, location, error.runtimeFrames);
    }
  }
  reference(node, env) {
    if (node.type === 'identifier') return { get: () => env.get(node.name), set: value => env.set(node.name, value), receiver: undefined };
    if (node.type !== 'member') throw new SyntaxError('Invalid reference');
    const object = this.evaluate(node.object, env), key = this.toPropertyKey(this.evaluate(node.key, env));
    if (object == null) throw new TypeError(`Cannot access ${key} of ${object}`);
    const deleteOwned = value => { if (!deleteData(value, key)) throw new TypeError('Cannot delete non-configurable property'); return true; };
    if (isOwned(object)) return { delete: () => deleteOwned(object), get: () => getData(object, key), set: value => { setData(object, key, isArray(object) && key === 'length' ? this.toNumber(value) : value); return value; }, receiver: object };
    if (!isObjectValue(object)) {
      const boxed = this.toObject(object);
      return { delete: () => deleteOwned(boxed), get: () => this.getPrimitiveProperty(object, boxed, key), set: value => this.setPrimitiveProperty(object, boxed, key, value), receiver: object };
    }
    const bridge = this.nativeReference?.(object, key);
    if (bridge) return bridge;
    if (forbidden.has(key)) throw new Error(`Unsupported property: ${key}`);
    return { delete: () => { throw new TypeError('Native property deletion requires an explicit bridge'); }, get: () => object[key], set: value => { object[key] = value; return value; }, receiver: object };
  }
  makeFunction(node, env, declaration = false) {
    const runtime = this;
    let closure = env;
    const fn = function (...args) {
      runtime.tick();
      const local = new Environment(closure, 'function');
      local.declare('this', this);
      const argumentsObject = createObject(runtime.objectPrototype);
      defineData(argumentsObject, 'length', args.length, { enumerable: false });
      args.forEach((value, index) => defineData(argumentsObject, String(index), value));
      local.declare('arguments', argumentsObject);
      node.params.forEach((name, index) => local.declare(name, args[index]));
      runtime.callFrames.push({ name: node.name ?? '<anonymous>', location: runtime.currentLocation });
      try { runtime.executeScope(node.body, local, true); }
      catch (result) { if (result instanceof ReturnValue) return result.value; throw result; }
      finally { runtime.callFrames.pop(); }
    };
    if (node.name && !declaration) {
      closure = new Environment(env);
      closure.declare(node.name, fn, true);
    }
    registerOwned(fn, this.functionPrototype);
    if (!node.method) {
      const prototype = createObject(this.objectPrototype);
      defineData(prototype, 'constructor', fn, { enumerable: false });
      defineData(fn, 'prototype', prototype, { enumerable: false, configurable: false });
    }
    defineData(fn, 'length', node.params.length, { writable: false, enumerable: false });
    defineData(fn, 'name', node.name ?? '', { writable: false, enumerable: false });
    this.functions.set(fn, { constructable: !node.method });
    return fn;
  }
  builtin(name, callback, { construct = null, length = 0 } = {}) {
    const runtime = this;
    const fn = function (...args) { runtime.tick(); return callback(this, args); };
    registerOwned(fn, this.functionPrototype);
    defineData(fn, 'name', name, { writable: false, enumerable: false });
    defineData(fn, 'length', length, { writable: false, enumerable: false });
    this.functions.set(fn, { constructable: !!construct, construct });
    return fn;
  }
  construct(callee, args) {
    if (!this.functions.get(callee)?.constructable) throw new TypeError('Value is not an interpreted constructor');
    const metadata = this.functions.get(callee);
    if (metadata.construct) { this.tick(); return metadata.construct(args); }
    const prototype = getData(callee, 'prototype');
    const instance = createObject(isOwned(prototype) ? prototype : this.objectPrototype);
    const result = Reflect.apply(callee, instance, args);
    return isObjectValue(result) ? result : instance;
  }
  instanceOf(value, constructor) {
    this.tick();
    if (isOwned(constructor) && this.wellKnownSymbols) {
      const custom = getData(constructor, this.wellKnownSymbols.hasInstance);
      if (custom != null) {
        if (typeof custom !== 'function') throw new TypeError('Symbol.hasInstance is not callable');
        return !!Reflect.apply(custom, constructor, [value]);
      }
    }
    if (this.functions.get(constructor)?.boundTarget) return this.instanceOf(value, this.functions.get(constructor).boundTarget);
    if (!this.functions.has(constructor)) throw new TypeError('Right operand is not an interpreted constructor');
    if (this.functions.get(constructor).nativeInstanceOf) return this.functions.get(constructor).nativeInstanceOf(value);
    if (!isObjectValue(value)) return false;
    const prototype = getData(constructor, 'prototype');
    if (!isOwned(prototype)) throw new TypeError('Constructor prototype is not an object');
    if (!isOwned(value)) return false;
    for (let current = getPrototype(value); current !== null; current = getPrototype(current)) {
      this.tick();
      if (current === prototype) return true;
    }
    return false;
  }
  instantiateScope(node, env, functionBody = false) {
    const lexical = lexicalNames(node, functionBody);
    const variable = env.variableScope();
    const hoistVars = node.type === 'program' || functionBody;
    const functions = scopeStatements(node).filter(child => child.type === 'functionDeclaration');
    const vars = hoistVars ? [...varNames(node), ...functions.map(child => child.fn.name)] : [];
    // Reject global redeclarations before changing any binding or running code.
    for (const { name } of lexical) env.validateLexical(name);
    for (const name of vars) variable.validateVar(name, functions.some(child => child.fn.name === name));
    for (const name of vars) variable.declareVar(name);
    for (const { name, constant } of lexical) env.declareLexical(name, constant);
    for (const child of functions) {
      const fn = this.makeFunction(child.fn, env, true);
      if (hoistVars) variable.declareFunction(child.fn.name, fn);
      else env.initialize(child.fn.name, fn);
    }
    return env;
  }
  executeScope(node, env, functionBody = false) {
    this.instantiateScope(node, env, functionBody);
    let result;
    for (const child of scopeStatements(node)) result = this.execute(child, env);
    return result;
  }
  execute(node, env) {
    this.currentLocation = node.loc ?? this.currentLocation;
    try { return this.executeNode(node, env); }
    catch (error) { this.annotate(error, this.currentLocation); throw error; }
  }
  executeNode(node, env) {
    this.tick();
    switch (node.type) {
      case 'program': return this.executeScope(node, env);
      case 'block': return this.executeScope(node, new Environment(env));
      case 'empty': case 'functionDeclaration': return undefined;
      case 'declare':
        for (const item of node.declarations) {
          if (node.kind === 'var') {
            if (item.init) env.set(item.name, this.evaluate(item.init, env));
          } else env.initialize(item.name, item.init ? this.evaluate(item.init, env) : undefined);
        }
        return undefined;
      case 'expression': return this.evaluate(node.value, env);
      case 'throw': {
        const value = this.evaluate(node.argument, env);
        throw new ThrownValue(value, node.loc, this.callFrames.map(frame => ({ ...frame })));
      }
      case 'try': {
        try { return this.execute(node.body, env); }
        catch (error) {
          if (error instanceof ReturnValue || error instanceof LoopControl || error instanceof ExecutionLimitError || !node.handler) throw error;
          const local = new Environment(env);
          const value = error instanceof ThrownValue ? error.value : error instanceof Error ? this.errorObject(error.name, error.message, error.runtimeLocation, error.runtimeFrames) : error;
          if (node.handler.param) local.declare(node.handler.param, value);
          return this.execute(node.handler.body, local);
        } finally {
          // A resource limit is fatal, not a page-catchable language exception.
          if (node.finalizer && this.remaining >= 0) this.execute(node.finalizer, env);
        }
      }
      case 'return': throw new ReturnValue(node.argument ? this.evaluate(node.argument, env) : undefined);
      case 'if': return this.evaluate(node.test, env) ? this.execute(node.consequent, env) : node.alternate ? this.execute(node.alternate, env) : undefined;
      case 'label':
        try { return this.execute(node.body, env); }
        catch (control) {
          if (!(control instanceof LoopControl) || control.type !== 'break' || control.target !== node.name) throw control;
          return undefined;
        }
      case 'break': case 'continue': throw new LoopControl(node.type, node.target);
      case 'switch': {
        const discriminant = this.evaluate(node.discriminant, env);
        const local = this.instantiateScope(node, new Environment(env));
        let start = -1, defaultIndex = -1;
        for (let index = 0; index < node.cases.length; index++) {
          this.tick();
          const clause = node.cases[index];
          if (clause.test === null) { defaultIndex = index; continue; }
          if (discriminant === this.evaluate(clause.test, local)) { start = index; break; }
        }
        if (start < 0) start = defaultIndex;
        if (start < 0) return undefined;
        let result;
        try {
          for (let index = start; index < node.cases.length; index++) {
            for (const statement of node.cases[index].consequent) result = this.execute(statement, local);
          }
        } catch (control) { if (!(control instanceof LoopControl) || control.type !== 'break' || control.target !== null) throw control; }
        return result;
      }
      case 'doWhile':
        do {
          this.tick();
          try { this.execute(node.body, env); }
          catch (control) { if (!targetsLoop(control, node)) throw control; if (control.type === 'break') break; }
        } while (this.evaluate(node.test, env));
        return undefined;
      case 'while':
        while (this.evaluate(node.test, env)) {
          try { this.execute(node.body, env); }
          catch (control) { if (!targetsLoop(control, node)) throw control; if (control.type === 'break') break; }
        }
        return undefined;
      case 'forIn': {
        const declaration = node.left.type === 'declare' ? node.left : null;
        const lexical = declaration && declaration.kind !== 'var';
        const name = declaration?.declarations[0].name;
        const rightEnv = lexical ? new Environment(env) : env;
        if (lexical) rightEnv.declareLexical(name, declaration.kind === 'const');
        const value = this.evaluate(node.right, rightEnv);
        if (value == null) return undefined;
        const object = this.toObject(value);
        for (const key of enumerateProperties(object, () => this.tick())) {
          const local = lexical ? new Environment(env) : env;
          if (lexical) { local.declareLexical(name, declaration.kind === 'const'); local.initialize(name, key); }
          else if (declaration) env.set(name, key);
          else this.reference(node.left, env).set(key);
          try { this.execute(node.body, local); }
          catch (control) { if (!targetsLoop(control, node)) throw control; if (control.type === 'break') break; }
        }
        return undefined;
      }
      case 'for': {
        let local = new Environment(env);
        const lexical = node.init?.type === 'declare' && node.init.kind !== 'var';
        if (lexical) for (const item of node.init.declarations) local.declareLexical(item.name, node.init.kind === 'const');
        if (node.init) {
          if (node.init.type === 'declare') this.execute(node.init, local);
          else this.evaluate(node.init, local);
        }
        const nextIteration = () => {
          if (!lexical || node.init.kind !== 'let') return;
          const copy = new Environment(env);
          for (const item of node.init.declarations) copy.bindings.set(item.name, { ...local.bindings.get(item.name) });
          local = copy;
        };
        nextIteration();
        while (true) {
          this.tick();
          if (node.test && !this.evaluate(node.test, local)) break;
          try { this.execute(node.body, local); }
          catch (control) { if (!targetsLoop(control, node)) throw control; if (control.type === 'break') break; }
          nextIteration();
          if (node.update) this.evaluate(node.update, local);
        }
        return undefined;
      }
      default: throw new Error(`Unsupported statement: ${node.type}`);
    }
  }
  evaluate(node, env) {
    this.currentLocation = node.loc ?? this.currentLocation;
    try { return this.evaluateNode(node, env); }
    catch (error) { this.annotate(error, this.currentLocation); throw error; }
  }
  binaryValue(operator, left, right) {
    switch (operator) {
      case '|': return this.toInt32(left) | this.toInt32(right);
      case '&': return this.toInt32(left) & this.toInt32(right);
      case '^': return this.toInt32(left) ^ this.toInt32(right);
      case '<<': return this.toInt32(left) << (this.toUint32(right) % 32);
      case '>>': return this.toInt32(left) >> (this.toUint32(right) % 32);
      case '>>>': return this.toUint32(left) >>> (this.toUint32(right) % 32);
      case 'instanceof': return this.instanceOf(left, right);
      case 'in': {
        if (!isObjectValue(right)) throw new TypeError('Right operand of in must be an object');
        const key = this.toPropertyKey(left);
        if (isOwned(right)) return hasData(right,key);
        const bridged = this.nativeHas?.(right,key);
        if (typeof bridged === 'boolean') return bridged;
        throw new TypeError('Native in requires an explicit bridge');
      }
      case '+': return this.add(left, right); case '-': return this.toNumber(left) - this.toNumber(right);
      case '*': return this.toNumber(left) * this.toNumber(right); case '/': return this.toNumber(left) / this.toNumber(right); case '%': return this.toNumber(left) % this.toNumber(right);
      case '===': return left === right; case '!==': return left !== right;
      case '==': return this.looseEqual(left, right); case '!=': return !this.looseEqual(left, right);
      case '<': case '>': case '<=': case '>=': return this.relational(operator, left, right);
      default: throw new Error(`Unsupported operator: ${operator}`);
    }
  }
  evaluateNode(node, env) {
    this.tick();
    switch (node.type) {
      case 'regexp': return this.createRegExp(node.pattern, node.flags);
      case 'literal': return node.value;
      case 'identifier': return env.get(node.name);
      case 'member': return this.reference(node, env).get();
      case 'array': {
        const value = createArray(this.arrayPrototype, node.items.length);
        node.items.forEach((item, index) => { if (item !== null) defineData(value, String(index), this.evaluate(item, env)); });
        return value;
      }
      case 'object': {
        const value = createObject(this.objectPrototype);
        for (const [key, item, kind] of node.entries) {
          if (kind) defineProperty(value, key, { [kind]: this.makeFunction(item, env, true), enumerable: true, configurable: true });
          else defineData(value, key, this.evaluate(item, env));
        }
        return value;
      }
      case 'function': return this.makeFunction(node, env);
      case 'new': {
        const callee = this.evaluate(node.callee, env), args = node.args.map(arg => this.evaluate(arg, env));
        this.currentLocation = node.loc;
        return this.construct(callee, args);
      }
      case 'call': {
        const ref = ['member', 'identifier'].includes(node.callee.type) ? this.reference(node.callee, env) : { get: () => this.evaluate(node.callee, env), receiver: undefined };
        const fn = ref.get();
        if (typeof fn !== 'function') throw new TypeError('Value is not callable');
        const args = node.args.map(arg => this.evaluate(arg, env));
        this.currentLocation = node.loc;
        return Reflect.apply(fn, ref.receiver, args);
      }
      case 'conditional': return this.evaluate(node.test, env) ? this.evaluate(node.consequent, env) : this.evaluate(node.alternate, env);
      case 'update': {
        const ref = this.reference(node.argument, env);
        const old = this.toNumber(ref.get());
        const value = old + (node.operator === '++' ? 1 : -1);
        ref.set(value);
        return node.prefix ? value : old;
      }
      case 'assign': {
        const ref = this.reference(node.left, env);
        const old = node.operator === '=' ? undefined : ref.get();
        const value = this.evaluate(node.right, env);
        return ref.set(node.operator === '=' ? value : this.binaryValue(node.operator.slice(0, -1), old, value));
      }
      case 'unary': {
        if (node.operator === 'delete') {
          if (node.argument.type === 'member') return this.reference(node.argument, env).delete();
          this.evaluate(node.argument, env); return true;
        }
        if (node.operator === 'typeof' && node.argument.type === 'identifier') {
          if (!env.find(node.argument.name)) return 'undefined';
          return typeof env.get(node.argument.name);
        }
        const value = this.evaluate(node.argument, env);
        if (node.operator === 'void') return undefined;
        return node.operator === '~' ? ~this.toInt32(value) : node.operator === '!' ? !value : node.operator === '-' ? -this.toNumber(value) : node.operator === '+' ? this.toNumber(value) : typeof value;
      }
      case 'binary': {
        const left = this.evaluate(node.left, env);
        if (node.operator === ',') return this.evaluate(node.right, env);
        if (node.operator === '&&') return left && this.evaluate(node.right, env);
        if (node.operator === '||') return left || this.evaluate(node.right, env);
        const right = this.evaluate(node.right, env);
        return this.binaryValue(node.operator, left, right);
      }
      default: throw new Error(`Unsupported expression: ${node.type}`);
    }
  }
}
