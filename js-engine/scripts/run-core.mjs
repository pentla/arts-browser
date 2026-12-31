import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Include future core tests automatically; only HTTP requires port permissions.
const files = readdirSync('test').filter(name => name.endsWith('.test.mjs') && name !== 'server.test.mjs').sort().map(name => `test/${name}`);
if (files.length === 0) throw new Error('No core tests found');
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
