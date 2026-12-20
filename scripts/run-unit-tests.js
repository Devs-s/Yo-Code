// Runs every compiled unit test (out/test/unit/*.test.js) with Node's built-in test runner.
// Written as a script so it behaves the same on Windows, macOS and Linux.
const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const dir = join(__dirname, '..', 'out', 'test', 'unit');
let files = [];
try {
  files = readdirSync(dir).filter((name) => name.endsWith('.test.js')).map((name) => join(dir, name));
} catch {
  console.error('No compiled tests found. Run "npm run compile" first.');
  process.exit(1);
}
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(result.status ?? 1);
