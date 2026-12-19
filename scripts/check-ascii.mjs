// Fails when a file tracked by git, or added and not yet ignored, holds a character outside ASCII.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { nonAscii } from './ascii.mjs';

const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
});
const files = listed.split('\0').filter((file) => file !== '' && file !== 'package-lock.json');
let failures = 0;
for (const file of files) {
  const bytes = readFileSync(file);
  if (bytes.includes(0)) continue;
  for (const { line, column, character } of nonAscii(bytes.toString('utf8'))) {
    console.error(`${file}:${line}:${column} ${character} is not ASCII.`);
    failures += 1;
  }
}
if (failures > 0) {
  console.error(`${failures} characters outside ASCII. Replace them with ASCII.`);
  process.exitCode = 1;
}
