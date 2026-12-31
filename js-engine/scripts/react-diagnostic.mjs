import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tokenize, parseJavaScript, JavaScriptRuntime } from '../src/javascript.mjs';

export const vendorDirectory = 'fixtures/vendor/react-18.2.0';
export function verifyReactFixtures() {
  const manifest = JSON.parse(readFileSync(`${vendorDirectory}/manifest.json`, 'utf8'));
  for (const item of manifest.files) {
    const bytes = readFileSync(`${vendorDirectory}/${item.file}`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== item.bytes || hash !== item.sha256) throw new Error(`Fixture integrity mismatch: ${item.file}`);
  }
  return manifest;
}
export function diagnoseReact() {
  const manifest = verifyReactFixtures();
  return manifest.files.filter(item => item.file.endsWith('.js')).map(item => {
    const source = readFileSync(`${vendorDirectory}/${item.file}`, 'utf8');
    const phases = [];
    const globals = { console: { log() {}, warn() {}, error() {} } };
    globals.self = globals; globals.window = globals;
    for (const [phase, action] of [
      ['tokenize', () => tokenize(source)],
      ['parse', () => parseJavaScript(source)],
      ['execute', () => new JavaScriptRuntime(globals).run(source)],
    ]) {
      try { action(); phases.push({ phase, status: 'passed' }); }
      catch (error) {
        const match = /at (\d+)/.exec(error.message);
        const offset = error.runtimeLocation?.offset ?? (match ? Number(match[1]) : null);
        const line = error.runtimeLocation?.line ?? (offset === null ? null : source.slice(0, offset).split('\n').length);
        const column = error.runtimeLocation?.column ?? (offset === null ? null : offset - source.lastIndexOf('\n', offset - 1));
        phases.push({ phase, status: 'unsupported', error: error.name, message: error.message, offset, line, column,
          excerpt: offset === null ? null : source.slice(Math.max(0, offset - 40), offset + 40) });
        // Do not call parse/execution if the previous phase failed.
        break;
      }
    }
    return { file: item.file, version: manifest.version, sha256: item.sha256, phases };
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const result = diagnoseReact();
  mkdirSync('dist', { recursive: true });
  writeFileSync('dist/react-diagnostic.json', JSON.stringify(result, null, 2) + '\n');
  for (const entry of result) {
    const last = entry.phases.at(-1);
    console.log(`${entry.file}: ${last.phase} ${last.status}${last.message ? `: ${last.message} (line ${last.line}, column ${last.column})` : ''}`);
  }
  console.log('Compatibility diagnostic only; this is not proof of a React mount. Output: dist/react-diagnostic.json');
}
