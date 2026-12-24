// `npm run metrics:repository`: measures the repository metrics and compares them with the `repository` block of
// metrics.json. Exits 1 when a metric got worse. `-- --update` also records every value that improved.
// It needs the network (npm's advisories, the public Scorecard API and the GitHub API), so it is apart from the
// offline `npm run metrics`. A GITHUB_TOKEN in the environment, when present, is sent to the GitHub API only.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compareRepository, improveRepository, measureRepository, outageOf } from './repository-metrics.mjs';

const root = path.resolve(import.meta.dirname, '..');
const recordedFile = path.join(root, 'metrics.json');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** `owner/name` of the repository, from the repository URL that the core package publishes. */
function slug() {
  const { url } = readJson(path.join(root, 'packages', 'server', 'package.json')).repository;
  const match = /github\.com\/([^/]+\/[^/.]+)/.exec(url);
  if (match?.[1] === undefined) throw new Error(`The repository URL ${url} names no GitHub repository.`);
  return match[1];
}

function audit() {
  try {
    return JSON.parse(execFileSync('npm', ['audit', '--package-lock-only', '--json'], { cwd: root, encoding: 'utf8' }));
  } catch (error) {
    // npm audit exits 1 when it finds a vulnerability; the report is still on stdout.
    if (typeof error.stdout === 'string' && error.stdout.startsWith('{')) return JSON.parse(error.stdout);
    throw error;
  }
}

/** The one place that sends a request. */
async function get(url, headers = {}) {
  const response = await fetch(url, { headers: { accept: 'application/json', ...headers } });
  return response;
}

async function getJson(url, headers) {
  const response = await get(url, headers);
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`);
  return response.json();
}

/** The project at Scorecard's public API, or why that service gave no answer. */
async function scorecardOf(repo) {
  const url = `https://api.securityscorecards.dev/projects/github.com/${repo}`;
  const response = await get(url).catch((error) => ({ failed: error.message }));
  if (response.failed !== undefined) return { unavailable: `${url} did not answer: ${response.failed}.` };
  if (outageOf(response.status)) return { unavailable: `${url} answered ${response.status}.` };
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`);
  return response.json();
}

/** The latest release: when its commit was made, which is when the queue merged it, and when it was published. */
async function latestRelease(repo) {
  const token = process.env.GITHUB_TOKEN;
  const headers = token === undefined || token === '' ? {} : { authorization: `Bearer ${token}` };
  const api = `https://api.github.com/repos/${repo}`;
  const release = await getJson(`${api}/releases/latest`, headers);
  const commit = await getJson(`${api}/commits/${encodeURIComponent(release.tag_name)}`, headers);
  return { mergedAt: commit.commit?.committer?.date, publishedAt: release.published_at };
}

const repo = slug();
const scorecard = await scorecardOf(repo);
const measured = measureRepository({
  audit: audit(),
  scorecard,
  release: await latestRelease(repo),
});
const all = readJson(recordedFile);
const recorded = all.repository ?? {};
const rows = compareRepository(recorded, measured);
const lines = rows.map(({ metric, bar, actual, pass }) => [
  metric,
  String(bar),
  actual === undefined ? 'not measured' : String(actual),
  pass ? 'pass' : 'FAIL',
]);
console.log(['metric | bar | actual | result', ...lines.map((line) => line.join(' | '))].join('\n'));
// GitHub shows a line that starts with ::warning:: on the run's page.
if (scorecard.unavailable !== undefined)
  console.log(`::warning::scorecardScore not measured: ${scorecard.unavailable}`);
for (const [metric, reason] of Object.entries(recorded.notMeasured ?? {}))
  console.log(`${metric}: not measured, ${reason}`);
if (process.argv.includes('--update')) {
  writeFileSync(
    recordedFile,
    JSON.stringify({ ...all, repository: improveRepository(recorded, measured) }, null, 2) + '\n',
  );
  console.log('metrics.json now holds every repository value that improved.');
}
const failed = rows.filter(({ pass }) => !pass).length;
if (failed > 0) {
  console.log(`${failed} check(s) failed. A metric that got worse is fixed, or reported for approval.`);
  process.exitCode = 1;
}
