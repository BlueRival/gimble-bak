// Fails when site/ breaks the format bluerival.com reads it in.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { siteFaults } from './site.mjs';

const root = path.resolve(import.meta.dirname, '..', 'site');
const files = new Map(
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return [path.relative(root, file).split(path.sep).join('/'), readFileSync(file, 'utf8')];
    }),
);
const faults = siteFaults(files);
for (const fault of faults) console.error(`site/${fault}`);
if (faults.length > 0) {
  console.error(
    `${faults.length} problems in site/. bluerival.com would refuse the folder; fix them before the release.`,
  );
  process.exitCode = 1;
}
