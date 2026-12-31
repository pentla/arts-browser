import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyReactFixtures, diagnoseReact, vendorDirectory } from '../scripts/react-diagnostic.mjs';

test('offline React/ReactDOM fixture bytes match the pinned manifest and licenses exist', () => {
  const manifest = verifyReactFixtures();
  assert.equal(manifest.version, '18.2.0');
  assert.equal(manifest.files.length, 4);
  for (const file of ['LICENSE-react', 'LICENSE-react-dom']) {
    assert.match(readFileSync(`${vendorDirectory}/${file}`, 'utf8'), /MIT License/);
  }
});

test('compatibility diagnostic records the first unsupported phase without falling back to a host engine', () => {
  const results = diagnoseReact();
  assert.equal(results.length, 2);
  for (const result of results) {
    assert.ok(result.phases.length > 0);
    assert.equal(result.version, '18.2.0');
    for (const phase of result.phases) assert.ok(['passed', 'unsupported'].includes(phase.status));
    const last = result.phases.at(-1);
    if (last.status === 'unsupported') {
      assert.ok(last.message.length > 0);
      if (last.offset !== null) {
        assert.ok(last.line > 0); assert.ok(last.column > 0); assert.ok(last.excerpt.length > 0);
      }
    } else assert.equal(last.phase, 'execute');
  }
});

test('unmodified React initializes in the owned interpreter and builds a real React element', async () => {
  const { JavaScriptRuntime } = await import('../src/javascript.mjs');
  const globals = {console:{log(){},warn(){},error(){}}};
  globals.self = globals; globals.window = globals;
  const runtime = new JavaScriptRuntime(globals);
  verifyReactFixtures();
  runtime.run(readFileSync(`${vendorDirectory}/react.development.js`, 'utf8'), {filename:'react.development.js'});
  assert.equal(runtime.run('var React=self.React; var element=React.createElement("div",{id:"app"},"hello"); React.version === "18.2.0" && element.type === "div" && element.props.id === "app" && element.props.children === "hello" && element.$$typeof === Symbol.for("react.element");'), true);
  assert.equal(runtime.run('Object.getPrototypeOf(React) === Object.prototype && Object.getPrototypeOf(element.props) === Object.prototype && Object.isFrozen(element);'), true);
});
