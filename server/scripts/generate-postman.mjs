/* eslint-disable no-console */
import config from '../src/config/env.js';
import { generatePostman } from '../src/modules/openapi/postman.generator.js';

const args = process.argv.slice(2);
if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
  console.log('Usage: npm run postman:generate. Regenerates the current OpenAPI-derived Postman collections.');
} else if (args.length) {
  console.error('The Postman generator accepts no options. Run with --help for usage.');
  process.exitCode = 1;
} else {
  await generatePostman({ config });
  console.log('Postman artifacts successfully generated');
}
