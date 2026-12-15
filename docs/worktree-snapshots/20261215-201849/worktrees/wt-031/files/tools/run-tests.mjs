// Run the project test suite explicitly from the tests/ directory.
// node --test <directory> is treated as a module on Node 24 (Windows), and
// npm on Windows does not expand shell globs such as tests/*.test.mjs.
// Enumerating the files here keeps discovery limited to tests/ and avoids
// relying on the test runner's recursive glob detection.

import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = resolve(root, 'tests');

let entries;
try {
  entries = readdirSync(testsDir, { withFileTypes: true });
} catch (error) {
  console.error(`Cannot read tests directory: ${testsDir}`);
  console.error(error);
  process.exit(1);
}

const testFiles = entries
  .filter((entry) => entry.isFile() && entry.name.endsWith('.test.mjs'))
  .map((entry) => `tests/${entry.name}`)
  .sort();

if (testFiles.length === 0) {
  console.error(`No *.test.mjs files found in ${testsDir}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...testFiles], {
  cwd: root,
  stdio: 'inherit',
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
