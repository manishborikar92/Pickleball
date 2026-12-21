import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const separator = args.indexOf('--');
const selection = args.slice(0, separator);
const serial = selection[0] === '--serial';
const directories = serial ? selection.slice(1) : selection;
const options = args.slice(separator + 1);

if (separator < 1 || directories.length === 0) {
  throw new Error('Specify one or more test directories followed by -- and optional Node test flags.');
}

if (serial && options.some((option, index) => {
  const match = option.match(/^--test[-_]concurrency(?:=(.*))?$/);
  return match && (match[1] ?? options[index + 1]) !== '1';
})) {
  throw new Error('The selected database-backed suite requires --test-concurrency=1.');
}

function findTests(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return findTests(path);
    return entry.isFile() && entry.name.endsWith('.test.js') ? [path] : [];
  });
}

// Node 20 does not expand test globs itself. Pass explicit paths on every
// supported version, with user-supplied Node options before those paths.
const files = [...new Set(directories.flatMap(findTests))].sort();
if (files.length === 0) throw new Error('No test files found.');

const testArgs = ['--test', ...(serial ? ['--test-concurrency=1'] : []), ...options, ...files];
const result = spawnSync(process.execPath, testArgs, { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
