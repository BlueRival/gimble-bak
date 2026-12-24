// Packs every published workspace package exactly as npm would publish it, installs the
// tarballs into a new empty project, and loads every entry point with import and with require.
// Fails when an entry point does not load, or when import and require export different names.
// Run after `npm run build`.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { entryPoints, exportDifference } from './packed.mjs';

const run = (command, args, cwd, stderr = 'inherit') =>
  execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', stderr] });

// The first line of the error a child process wrote, which names what failed to load.
const firstErrorLine = (caught) => {
  const stderr = caught instanceof Error && 'stderr' in caught ? String(caught.stderr) : '';
  return stderr.split('\n').find((line) => /^\w*Error\b/.test(line)) ?? 'see the output above';
};

// The scratch directory is made here and removed at the end, so its path is checked to lie
// inside a temporary directory at least two levels below the root before anything is written or
// removed. It is outside the repository, so the installed tarballs cannot borrow the repository's
// node_modules. GitHub Actions names a deep temporary directory in RUNNER_TEMP; elsewhere the
// system's is used, and a TMPDIR deeper than /tmp can be given.
const base = realpathSync(process.env.RUNNER_TEMP ?? tmpdir());
if (base.split(path.sep).filter(Boolean).length < 2) {
  throw new Error(
    `The temporary directory ${base} is too close to the root of the disk. Set TMPDIR to a directory at least two levels deep.`,
  );
}
const scratch = realpathSync(mkdtempSync(path.join(base, 'gimble-packed-')));
if (!scratch.startsWith(`${base}${path.sep}`)) {
  throw new Error(`${scratch} is not inside ${base}.`);
}

// Loads one module both ways inside the project and prints the export names of each.
const LOADER = `
import { createRequire } from 'node:module';
const specifier = process.argv[2];
const result = { import: null, require: null };
if (process.argv[3] === 'true') result.import = Object.keys(await import(specifier));
if (process.argv[4] === 'true') result.require = Object.keys(createRequire(import.meta.url)(specifier));
console.log(JSON.stringify(result));
`;

// `gimble` and a connector must share one copy of core with the application: the same functions, not equal ones.
const SAME = `
for (const entry of ['', '/app', '/connector', '/testkit']) {
  const [short, core] = [await import('gimble' + entry), await import('@gimble/server' + entry)];
  const wrong = Object.keys(core).filter((name) => short[name] !== core[name]);
  if (wrong.length > 0) throw new Error('gimble' + entry + ' gives another ' + wrong.join(', ') + ' than @gimble/server');
}
`;

let failures = 0;
try {
  const root = process.cwd();
  const workspaces = JSON.parse(run('npm', ['query', '.workspace'], root)).filter(
    (workspace) => workspace.private !== true,
  );
  const tarballs = path.join(scratch, 'tarballs');
  const project = path.join(scratch, 'project');
  mkdirSync(tarballs);
  mkdirSync(project);
  const packed = workspaces.map((workspace) => {
    const [result] = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', tarballs], workspace.path));
    return path.join(tarballs, result.filename);
  });
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'packed-check', private: true }));
  writeFileSync(path.join(project, 'load.mjs'), LOADER);
  writeFileSync(path.join(project, 'same.mjs'), SAME);
  run('npm', ['install', '--no-audit', '--no-fund', '--no-package-lock', ...packed], project);

  for (const workspace of workspaces) {
    const manifest = JSON.parse(
      readFileSync(path.join(project, 'node_modules', workspace.name, 'package.json'), 'utf8'),
    );
    const entries = entryPoints(manifest.name, manifest.exports);
    const failuresBefore = failures;
    for (const entry of entries) {
      try {
        const args = ['load.mjs', entry.specifier, String(entry.import), String(entry.require)];
        const names = JSON.parse(run('node', args, project, 'pipe'));
        const difference =
          names.import !== null && names.require !== null ? exportDifference(names.import, names.require) : [];
        for (const line of difference) {
          console.error(`${entry.specifier}: ${line}.`);
          failures += 1;
        }
      } catch (caught) {
        console.error(`${entry.specifier} does not load from the installed tarball: ${firstErrorLine(caught)}`);
        failures += 1;
      }
    }
    const verdict = failures === failuresBefore ? 'load the same names with import and require' : 'have problems';
    console.log(`${manifest.name}@${manifest.version}: ${String(entries.length)} entry points ${verdict}.`);
  }
  try {
    run('node', ['same.mjs'], project, 'pipe');
    console.log('gimble and @gimble/server give the same functions.');
  } catch (caught) {
    console.error(firstErrorLine(caught));
    failures += 1;
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
if (failures > 0) {
  console.error(`${String(failures)} problems in the packed packages.`);
  process.exitCode = 1;
}
