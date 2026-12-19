import { constants } from 'node:fs';
import { copyFile } from 'node:fs/promises';

const files = [
  ['server/.env.example', 'server/.env'],
  ['web/.env.example', 'web/.env.local'],
];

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
