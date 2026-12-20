// `npm run check:maps`: fails when a source map in a built package names a source the package does not ship.
// Run it after `npm run build`.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { missingSources } from './maps.mjs';

const root = path.resolve(import.meta.dirname, '..');
const run = (command, args) => execFileSync(command, args, { cwd: root, encoding: 'utf8', stdio: 'pipe' });

let failed = 0;
for (const { name, location } of JSON.parse(run('npm', ['query', '.workspace']))) {
  const [report] = JSON.parse(run('npm', ['pack', '--dry-run', '--json', '--workspace', name]));
  const packed = report.files.map(({ path: file }) => file);
  const maps = Object.fromEntries(
    packed
      .filter((file) => file.endsWith('.map'))
      .map((file) => [file, JSON.parse(readFileSync(path.join(root, location, file), 'utf8'))]),
  );
  const missing = missingSources(packed, maps);
  for (const { map, source } of missing)
    console.error(`${name}: ${map} names ${source}, which the package does not ship.`);
  console.log(`${name}: ${Object.keys(maps).length} source maps, ${missing.length} missing sources.`);
  failed += missing.length;
}
if (failed > 0) process.exit(1);
