import { constants, existsSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';

const files = [
  ['server/.env.example', 'server/.env.local'],
  ['web/.env.example', 'web/.env.local'],
];

const args = process.argv.slice(2);
if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
  console.log('Usage: npm run env:init. Creates missing local environment files and preserves existing values.');
} else if (args.length) {
  console.error('Environment initialization accepts no options. Run with --help for usage.');
  process.exitCode = 1;
} else if ((process.env.NODE_ENV ?? 'development') !== 'development') {
  console.log('Skipped local environment initialization outside development.');
} else if (existsSync(new URL('../server/.env', import.meta.url)) && !existsSync(new URL('../server/.env.local', import.meta.url))) {
  console.error('An existing backend .env file was found. Rename it to server/.env.local before running setup. The existing file was preserved.');
  process.exitCode = 1;
} else {
  for (const [source, destination] of files) {
    try {
      await copyFile(
        new URL(`../${source}`, import.meta.url),
        new URL(`../${destination}`, import.meta.url),
        constants.COPYFILE_EXCL,
      );
      console.log(`Created ${destination}. Configure it before starting the application.`);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      console.log(`Kept existing ${destination}.`);
    }
  }
}
