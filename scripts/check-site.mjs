// Fails when site/ breaks the format bluerival.com reads it in.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { badgeFaults, homepageFaults, siteFaults } from './site.mjs';

const repository = path.resolve(import.meta.dirname, '..');
const root = path.join(repository, 'site');
const files = new Map(
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return [path.relative(root, file).split(path.sep).join('/'), readFileSync(file, 'utf8')];
    }),
);
const packages = path.join(repository, 'packages');
const homepages = Object.fromEntries(
  readdirSync(packages).map((folder) => {
    const { name, homepage } = JSON.parse(readFileSync(path.join(packages, folder, 'package.json'), 'utf8'));
    return [name, homepage];
  }),
);
const readme = readFileSync(path.join(repository, 'README.md'), 'utf8');
const faults = [
  ...[...siteFaults(files), ...badgeFaults(files, readme)].map((fault) => `site/${fault}`),
  ...homepageFaults(files, homepages),
];
for (const fault of faults) console.error(fault);
if (faults.length > 0) {
  console.error(
    `${faults.length} problems in site/. bluerival.com would refuse the folder; fix them before the release.`,
  );
  process.exitCode = 1;
}
