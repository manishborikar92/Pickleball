import { spawnSync } from 'node:child_process';

const [workflow, ...options] = process.argv.slice(2);
const npm = process.env.npm_execpath;

if (!npm) throw new Error('Run this workflow through npm.');

const run = (script, args = []) => ['run', script, '--', ...args];

const workflows = {
  setup: [
    ['ci', ...options],
    ['--prefix', 'server', 'ci', ...options],
    ['--prefix', 'web', 'ci', ...options],
    run('env:init'),
  ],
  test: [run('test:server', options), run('test:web', options)],
  lint: [run('lint:server', options), run('lint:web', options)],
  build: [run('db:generate'), run('build:web', options)],
};

const steps = workflows[workflow];
if (!Array.isArray(steps)) throw new Error(`Unknown npm workflow: ${workflow}`);

const installLocationFlags = new Set(['--prefix', '--workspace', '--workspaces', '--global', '--location', '-w', '-g']);
if (workflow === 'setup' && options.some((option) => installLocationFlags.has(option.split('=')[0]))) {
  throw new Error('Setup installs the root, server and web packages. Run npm ci in the intended package for location-specific options.');
}

if (options.length === 1 && ['--help', '-h'].includes(options[0])) {
  console.log({
    setup: 'Usage: npm run setup -- [npm ci options]. Installs all packages, then initializes missing environment files.',
    test: 'Usage: npm test -- [Node test options]. Options apply to both backend and frontend tests.',
    lint: 'Usage: npm run lint -- [ESLint options]. Options apply to both packages.',
    build: 'Usage: npm run build -- [Next.js build options]. Prisma Client is generated first.',
  }[workflow]);
} else {
  for (const step of steps) {
    const result = spawnSync(process.execPath, [npm, ...step], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1;
      break;
    }
  }
}
