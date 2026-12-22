// Fails when a code file has a comment that switches a lint rule off. Part of `npm run lint`.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { suppressionLines } from './suppressions.mjs';

const root = path.resolve(import.meta.dirname, '..');
const patterns = ['*.js', '*.cjs', '*.mjs', '*.ts', '*.cts', '*.mts'];
// Files git has, and new ones it does not ignore. git still lists a deleted file until the deletion is staged.
const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...patterns], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\0')
  .filter((file) => file !== '' && existsSync(path.join(root, file)));
const found = files.flatMap((file) =>
  suppressionLines(readFileSync(path.join(root, file), 'utf8')).map((line) => `${file}:${line}`),
);
for (const place of found) {
  console.error(`${place}: this comment switches a lint rule off. Remove it and fix the code it hides.`);
}
if (found.length > 0) process.exitCode = 1;
