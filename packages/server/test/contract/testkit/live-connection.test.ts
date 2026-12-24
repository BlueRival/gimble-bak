import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { runConnectorContract } from '../../../src/testkit/contract.js';
import { loadFixtures } from '../../../src/testkit/fixtures.js';
import { must, runLive } from '../../../src/testkit/live-connection.js';
import { replayClock } from '../../../src/testkit/replay-clock.js';
import { noFields, source } from '../../testkit/http-connector.js';
import { tokenVendorConnector, vendorFetch, vendorTenant, vendorToken } from '../../testkit/http-vendor.js';

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'gimble-live-'));
  // What a connector's fixture directory holds before a run: the setup and the field definitions of its version.
  await mkdir(path.join(directory, 'v1', 'fields'), { recursive: true });
  const setup = {
    source,
    inputs: { token: vendorToken },
    responses: [{ status: 200, body: { tenant: vendorTenant } }],
  };
  await writeFile(path.join(directory, 'v1', 'setup.json'), JSON.stringify(setup));
  await writeFile(path.join(directory, 'v1', 'fields', 'company.json'), JSON.stringify(noFields));
});

afterEach(async () => {
  await rm(directory, { recursive: true });
});

/** A run against the in-memory vendor over HTTP, with the token given in `inputs`. */
async function run(token: string, fixtures?: string) {
  const vendor = vendorFetch();
  // Time moves only while no request is open, so no timeout ends a request the vendor answers.
  let open = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    open += 1;
    try {
      return await vendor.fetch(input, init);
    } finally {
      open -= 1;
    }
  };
  const clock = replayClock(() => open > 0);
  const lines: string[] = [];
  const log = (line: string) => {
    lines.push(line);
  };
  const connector = tokenVendorConnector();
  const where = fixtures === undefined ? {} : { fixtures };
  const report = await runLive({ connector, options: {}, inputs: { token }, seed: 7, fetch, clock, log, ...where });
  return { report, lines, sent: vendor.sent };
}

const saved = async () => (await readdir(path.join(directory, 'v1', 'company'))).toSorted();
const texts = async () =>
  Promise.all((await saved()).map(async (file) => readFile(path.join(directory, 'v1', 'company', file), 'utf8')));

describe('runLive', () => {
  test('signs in with the inputs, runs the live suite and passes', async () => {
    const { report, sent } = await run(vendorToken);
    expect(report).toMatchObject({ ok: true, live: { passed: true, seed: 7, problems: [] } });
    expect(sent[0]?.url.pathname).toBe('/me');
  });

  test('saves each call under the folder of the connection version, numbered in the order of the run', async () => {
    await run(vendorToken, directory);
    const files = await saved();
    expect(files.length).toBeGreaterThan(6);
    files.forEach((file, index) => {
      expect(file).toMatch(new RegExp(`^live-${String(index + 1).padStart(3, '0')}-[a-z_]+\\.json$`));
    });
  });

  test('saves fixtures that the contract suite replays, with the fixtures already in the directory', async () => {
    await run(vendorToken, directory);
    const report = await runConnectorContract({
      connector: tokenVendorConnector(),
      options: {},
      fixtures: await loadFixtures(directory),
    });
    expect(report.filter((result) => !result.passed)).toEqual([]);
    expect(report.map(({ check }) => check)).toContain('read');
  });

  test('replaces the tenant id and the inputs in every saved file', async () => {
    await run(vendorToken, directory);
    const all = (await texts()).join('\n');
    expect(all).not.toMatch(new RegExp(`\\b${vendorTenant}\\b`));
    expect(all).not.toContain(vendorToken);
    expect(all).toContain('secret-');
  });

  test('saves nothing without a fixture directory', async () => {
    const { report } = await run(vendorToken);
    expect(report).toMatchObject({ ok: true });
    await expect(saved()).rejects.toThrow();
  });

  test('stops after the sign-in when the CRM refuses the inputs, and saves nothing', async () => {
    const { report, sent } = await run('k-wrong', directory);
    expect(report).toMatchObject({ ok: false, message: expect.stringMatching(/^The setup failed: /) });
    expect(sent.map(({ url }) => url.pathname)).toEqual(['/me']);
    await expect(saved()).rejects.toThrow();
  });

  test('logs the seed of the run', async () => {
    const { lines } = await run(vendorToken);
    expect(lines.join('\n')).toContain('7');
  });
});

describe('must', () => {
  test('gives the value of a success', () => {
    expect(must({ ok: true, value: 3 }, 'Reading')).toBe(3);
  });

  test('throws with the message of a failure, since a step that cannot fail did', () => {
    const error = { code: 'internal', message: 'It broke.', retryable: false, reference: 'r-1' } as const;
    expect(() => must({ ok: false, error }, 'Reading the new connection')).toThrow(
      'Reading the new connection failed, which is a bug in Gimble: It broke.',
    );
  });
});
