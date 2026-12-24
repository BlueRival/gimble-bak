import { type ConfiguredConnector, fail, type WatchChanges } from '@gimble/server/connector';
import type { WatchStep } from '@gimble/server';
import { expect, test } from 'vitest';
import { runConnectorContract } from '../../../src/testkit/contract.js';
import type { ChangesFixture } from '../../../src/testkit/fixtures.js';
import { httpConnector, httpFixtures, httpVersionFixtures, source } from '../../testkit/http-connector.js';
import { appChanges, updated, watchChanges } from '../../support/mock-changes.js';

type Changes = NonNullable<ConfiguredConnector['changes']>;

const headers = { 'x-secret': 'secret-1' };
const received = {
  at: '2026-01-01T00:00:00Z',
  request: { method: 'POST', url: 'https://app.example.com/changes?watch=w-1', headers, body: '[]' },
  changes: [updated],
} as const;
const watch = {
  secret: 'secret-1',
  objectTypes: ['company'],
  responses: [{ status: 200, body: {} }],
  requests: ['POST https://api.example.com/hooks', 'DELETE https://api.example.com/hooks/h-1'],
} as const;
const changes: ChangesFixture = { source, watch, received: [received] };
/** The changes of a mock vendor whose supported objects are those of the HTTP mock connector. */
const good: WatchChanges = {
  ...watchChanges(),
  supports: { company: ['updated'] },
  read: (request, input) =>
    request.body === '[]' || request.headers['x-secret'] !== input.secret
      ? watchChanges().read(request, input)
      : { ok: false, error: { code: 'response_invalid', message: 'This is not a list.', retryable: false } },
};

/** The messages of the failed `changes` entries for a connector with this handler and this fixture. */
async function problems(handler: Changes | undefined, fixture: ChangesFixture | undefined) {
  const http = httpConnector();
  const connector = {
    ...http,
    configure: () => ({ ...http.configure({}), ...(handler && { changes: handler }) }),
  };
  const fixtures = fixture === undefined ? httpFixtures : { v1: { ...httpVersionFixtures, changes: fixture } };
  const report = await runConnectorContract({ connector, options: {}, fixtures });
  const failed = report.flatMap((result) => (result.passed ? [] : [result]));
  expect(failed.filter(({ check }) => check !== 'changes')).toEqual([]);
  return failed.map(({ message }) => message).join('\n');
}

test('passes changes that are proven, read, started and stopped as the fixture says', async () => {
  expect(await problems(good, changes)).toBe('');
  const app = appChanges([{ ...updated, tenantId: 't-1' }]);
  const { source: from } = changes;
  const signed = { ...received, request: { ...received.request, headers: { 'x-secret': 'app' } } };
  const own = { ...signed, changes: [{ ...updated, tenantId: 't-1' }] };
  const read: typeof app.read = (request, input) =>
    app.read(request.body === '[]' ? request : { ...request, headers: {} }, input);
  expect(await problems({ ...app, read }, { source: from, received: [own] })).toBe('');
  // It accepts a request whose body was changed after it was signed.
  expect(await problems(app, { source: from, received: [own] })).toContain('changed body');
  // It accepts a request that has lost its headers.
  const bare: typeof app.read = (request, input) =>
    app.read({ ...request, headers: { ...own.request.headers, ...request.headers } }, input);
  const open = { ...app, read: bare };
  expect(await problems(open, { source: from, received: [own] })).toContain('without its headers');
});

test('needs a fixture for changes, and changes for a fixture', async () => {
  expect(await problems(good, undefined)).toContain('no changes.json');
  expect(await problems(undefined, changes)).toContain('reports no changes');
});

test('finds a request read wrong, a forged one that is accepted, and a body that is not refused', async () => {
  const other = { ...received, changes: [{ ...updated, id: '8' }] };
  expect(await problems(good, { ...changes, received: [other] })).toContain('should give');
  const unread = { ...received, request: { ...received.request, body: { events: [] } } };
  expect(await problems(good, { ...changes, received: [unread] })).toContain('response_invalid');
  const open = { ...good, read: () => ({ ok: true as const, value: [updated] }) };
  const accepted = await problems(open, changes);
  expect(accepted).toContain('another secret');
  expect(accepted).toContain('cannot be read');
});

test('finds a throw, and changes that are declared and not shown, or shown and not declared', async () => {
  const throwing: WatchChanges = {
    ...good,
    read: () => {
      throw new Error('Not JSON.');
    },
  };
  expect(await problems(throwing, changes)).toContain('threw');
  expect(await problems({ ...good, supports: { company: ['created'] } }, changes)).toContain('"updated" of company');
  const supports = { company: ['updated'], contact: ['updated'] } as const;
  expect(await problems({ ...good, supports }, changes)).toContain('no received request changes a contact');
});

test('finds a watch that does not start or stop, and requests other than those of the fixture', async () => {
  const refused = { status: 400, body: {} };
  const watching = async (parts: object) => problems(good, { ...changes, watch: { ...watch, ...parts } });
  expect(await watching({ responses: [refused] })).toContain('starting the watch');
  expect(await watching({ requests: ['POST https://api.example.com/hooks'] })).toContain('sent');
  expect(await problems(good, { source, received: [received] })).toContain('has no "watch"');
  const stuck: WatchChanges = { ...good, stop: async () => fail('rejected', 'It stays.') };
  expect(await problems(stuck, changes)).toContain('stopping the watch');
  // A connector that sends the requests of a watch under the name of another fixture file.
  const lost: WatchChanges = {
    ...good,
    stop: async (ctx) => {
      const sent = { method: 'GET', url: 'https://api.example.com/x', operation: 'x', retrySafe: true } as const;
      const headers = { 'x-gimble-testkit-fixture': 'v1/other.json' };
      await ctx.http.text({ ...sent, auth: 'grant', headers }, () => ({ kind: 'ok' }));
      return { ok: true, value: undefined };
    },
  };
  expect(await problems(lost, changes)).toContain('No fixture answers');
});

test('needs steps from a watch that sends nothing', async () => {
  const silent = { ...changes, watch: { ...watch, responses: [], requests: [] } };
  const stop: WatchChanges['stop'] = async () => ({ ok: true, value: undefined });
  const byHand = (steps: readonly WatchStep[]): WatchChanges => ({
    ...good,
    start: async () => ({ ok: true, value: { attributes: {}, steps } }),
    stop,
  });
  expect(await problems(byHand([{ text: 'Make a workflow.', values: [] }]), silent)).toBe('');
  expect(await problems(byHand([]), silent)).toContain('gave no steps');
});
