// Run in a package folder after its CommonJS build. Tells Node.js that dist/cjs holds CommonJS, because the
// package itself is marked as ES modules.
import { writeFile } from 'node:fs/promises';

await writeFile('dist/cjs/package.json', '{ "type": "commonjs" }\n');
