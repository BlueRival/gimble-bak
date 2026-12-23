import { describe, expect, test } from 'vitest';
import { runConnectorContract } from '../../../src/testkit/contract.js';
import type { CallFixture } from '../../../src/testkit/fixtures.js';
import { runLiveSuite } from '../../../src/testkit/live-suite.js';
import { openCrm } from '../../../src/testkit/open-crm.js';
import { recordingFetch } from '../../../src/testkit/recording.js';
import { noFields, setup } from '../../testkit/http-connector.js';
import { vendorConnector, vendorFetch } from '../../testkit/http-vendor.js';
import { replayClock } from '../../../src/testkit/replay-clock.js';

const unchanged = (text: string) => text;

/** A live run against the in-memory vendor over HTTP, with every call it makes recorded. */
async function recorded(scrub = unchanged) {
  const recording = recordingFetch(vendorFetch().fetch);
  // Time moves only while no request is open, so no timeout ends a request the vendor answers.
  let open = 0;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    open += 1;
    try {
      return await recording.fetch(input, init);
    } finally {
      open -= 1;
    }
  };
  const clock = replayClock(() => open > 0);
  const connector = vendorConnector();
  const opened = await openCrm({ connector, options: {}, version: 'v1', setup, fetch, clock });
  if (!opened.ok) throw new Error(opened.message);
  const saved = new Map<string, CallFixture>();
  const lines: string[] = [];
  const save = (file: string, fixture: CallFixture) => {
    saved.set(file, fixture);
  };
  const log = (line: string) => {
    lines.push(line);
  };
  const report = await runLiveSuite({
    crm: opened.crm,
    seed: 7,
    clock,
    log,
    record: { take: recording.take, save, scrub },
  });
  return { report, saved, lines };
}

/** The saved fixtures run through the contract suite, as a connector's fixture directory would hold them. */
async function replayed(saved: ReadonlyMap<string, CallFixture>) {
  const calls = Object.fromEntries([...saved].map(([file, fixture]) => [file.slice('company/'.length, -5), fixture]));
  const fixtures = { v1: { calls: { company: calls }, fields: { company: noFields }, setup } };
  const report = await runConnectorContract({ connector: vendorConnector(), options: {}, fixtures });
  const failed = report.flatMap((result) => (result.passed ? [] : [[result.check, result.message] as const]));
  return { ...Object.fromEntries(report.map(({ check }) => [check, true])), ...Object.fromEntries(failed) };
}

const operations = (saved: ReadonlyMap<string, CallFixture>) => [...saved.values()].map(({ operation }) => operation);

describe('runLiveSuite with record', () => {
  test('passes, and saves one fixture per call that sent a request, numbered in the order of the run', async () => {
    const { report, saved } = await recorded();
    expect(report.problems).toEqual([]);
    const files = [...saved.keys()];
    expect(files.length).toBeGreaterThan(6);
    files.forEach((file, index) => {
      const number = String(index + 1).padStart(3, '0');
      expect(file).toBe(`company/live-${number}-${saved.get(file)?.operation ?? ''}.json`);
    });
    expect(new Set(operations(saved))).toEqual(new Set(['list', 'create', 'get', 'update', 'search', 'delete']));
  });

  test('keeps the call, its request, every response and how it ended', async () => {
    const { saved } = await recorded();
    const [create] = [...saved.values()].filter(({ operation }) => operation === 'create');
    expect(create).toMatchObject({
      source: 'sandbox 2026-01-01',
      input: { name: expect.stringContaining('gimble-live-7-') },
      request: { method: 'POST', url: 'https://api.example.com/companies', body: { name: create?.input?.['name'] } },
      responses: [{ status: 201, body: { id: 'c-1' } }],
      expect: { ok: true },
    });
    const gone = [...saved.values()].filter(({ operation }) => operation === 'get').at(-1);
    expect(gone).toMatchObject({ input: { id: 'c-1' }, expect: { ok: false, code: 'not_found', retryable: false } });
  });

  test('records no request sent outside a call: the sign-in, the field definitions', async () => {
    const { saved } = await recorded();
    const urls = [...saved.values()].flatMap(({ request }) => (request === undefined ? [] : [request.url]));
    expect(urls.every((url) => url.startsWith('https://api.example.com/companies'))).toBe(true);
    const responses = [...saved.values()].map(({ responses }) => responses.length);
    expect(responses.every((count) => count === 1)).toBe(true);
  });

  test('saves fixtures that pass the contract suite', async () => {
    const { saved } = await recorded();
    const checks = await replayed(saved);
    expect({ read: checks['read'], errors: checks['errors'], request: checks['request'] }).toEqual({
      read: true,
      errors: true,
      request: true,
    });
  });

  test('saves each fixture as scrub returns it, and the scrubbed fixtures still pass', async () => {
    const { saved } = await recorded((text) => text.replaceAll(/\bc-(\d+)/g, 'id-$1'));
    expect(JSON.stringify([...saved.values()])).not.toMatch(/\bc-\d/);
    expect([...saved.values()].some((fixture) => JSON.stringify(fixture).includes('id-1'))).toBe(true);
    const checks = await replayed(saved);
    expect([checks['read'], checks['request']]).toEqual([true, true]);
  });

  test('does not save a fixture that scrub left unfit, and names its file in the log', async () => {
    const { saved, lines, report } = await recorded((text) => text.replace('"operation":"create"', '"operation":"x"'));
    expect(operations(saved)).not.toContain('create');
    expect(lines).toContainEqual(expect.stringMatching(/^Recording: company\/live-\d{3}-create\.json is not saved: /));
    expect(report.passed).toBe(true);
  });

  test('does not save a fixture whose text scrub left as JSON no more', async () => {
    const { saved, lines } = await recorded((text) => (text.includes('"delete"') ? `${text}}` : text));
    expect(operations(saved)).not.toContain('delete');
    expect(lines).toContainEqual(expect.stringMatching(/^Recording: company\/live-\d{3}-delete\.json is not saved: /));
  });
});
