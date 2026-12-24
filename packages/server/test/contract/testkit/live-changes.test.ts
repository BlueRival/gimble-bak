import { get, type IncomingMessage, request } from 'node:http';
import { text } from 'node:stream/consumers';
import { type Crm, CrmError, type JsonObject, RemoteId, SavedWatch, type Watch, WatchId } from '@gimble/server';
import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import type { AppChanges } from '../../../src/contract/changes.js';
import type { ReceivedRequest } from '../../../src/runtime/receive.js';
import { encodeOpaque } from '../../../src/runtime/parse.js';
import { watchLive } from '../../../src/testkit/live-changes.js';
import { runLive } from '../../../src/testkit/live-connection.js';
import { webhookReceiver } from '../../../src/testkit/webhook-receiver.js';
import { watchChanges } from '../../support/mock-changes.js';
import { memoryCrm, steppingClock } from '../../testkit/memory-crm.js';
import { vendorFetch, tokenVendorConnector, vendorToken } from '../../testkit/http-vendor.js';
import { mockConnector } from '../../testkit/mock-connector.js';

const address = 'https://hooks.example.com/gimble';

/** Sends a request to this machine, and gives the status of the answer. */
async function send(url: string, body?: string) {
  const { promise, resolve, reject } = Promise.withResolvers<number | undefined>();
  const answered = (response: IncomingMessage) => {
    text(response).then(() => {
      resolve(response.statusCode);
    }, reject);
  };
  const sent = body === undefined ? get(url, answered) : request(url, { method: 'POST' }, answered).end(body);
  sent.on('error', reject);
  return promise;
}

describe('webhookReceiver', () => {
  test('gives each request with the public address the CRM called and the bytes it sent', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    const receiver = await webhookReceiver({ address, port: 0 });
    const got: ReceivedRequest[] = [];
    expect(await send(receiver.local)).toBe(200);
    receiver.listen((one) => got.push(one));
    expect(await send(`${receiver.local}/gimble?watch=w-1`, '{"a": 1}')).toBe(200);
    await receiver.close();
    expect(got.map(({ method, url, body }) => [method, url, new TextDecoder().decode(body)])).toEqual([
      ['POST', `${address}?watch=w-1`, '{"a": 1}'],
    ]);
    log.mockRestore();
  });

  test('waits until a person says that the steps are done, and shows the steps', async () => {
    const lines: string[] = [];
    const receiver = await webhookReceiver({ address, port: 0, log: (line) => lines.push(line) });
    const done = receiver.done([{ text: 'Make a workflow.', values: [{ label: 'Address', value: 'https://x.test' }] }]);
    expect(lines.join('\n')).toMatch(/Make a workflow\.\n {2}Address: https:\/\/x\.test/);
    expect(await send(`${receiver.local}/done`)).toBe(200);
    await done;
    await receiver.close();
  });
});

const sent = { id: 'r-1', change: 'created' };
const Body = z.object({ id: z.string(), change: z.string().optional() });
const read: AppChanges['read'] = ({ body }) => {
  const { id, change } = Body.parse(JSON.parse(body));
  return id === 'bad'
    ? { ok: false, error: { code: 'response_invalid', message: 'Unreadable.', retryable: false } }
    : {
        ok: true,
        value: [
          {
            tenantId: 't-1',
            objectType: 'company',
            id,
            change: change === 'deleted' ? 'deleted' : 'created',
          },
        ],
      };
};
const connector = mockConnector({ changes: { proof: 'app', supports: { company: ['created', 'deleted'] }, read } });

/** A watch on a CRM that sends these bodies as soon as it starts. */
async function watched(bodies: readonly JsonObject[], steps?: Watch['steps']) {
  const [events, stopped]: [string[], string[]] = [[], []];
  let receive: (request: ReceivedRequest) => void = () => undefined;
  const receiver = {
    address,
    listen: (to: typeof receive) => {
      receive = to;
    },
    done: async () => {
      events.push('done');
      return Promise.resolve();
    },
  };
  const memory = await memoryCrm();
  const capabilities = async () => {
    const got = await memory.capabilities();
    return got.ok ? { ...got, value: { ...got.value, changes: { company: ['created', 'deleted'] as const } } } : got;
  };
  const watch = {
    watchId: WatchId.parse('w-1'.padEnd(22, '0')),
    watch: SavedWatch.parse('saved'),
    ...(steps && { steps }),
  };
  const changes = {
    watch: async () => {
      for (const body of bodies) {
        receive({ method: 'POST', url: address, headers: {}, body: new TextEncoder().encode(JSON.stringify(body)) });
      }
      return Promise.resolve({ ok: true as const, value: watch });
    },
    stop: async ({ watch: saved }: { watch: string }) => {
      stopped.push(saved);
      return Promise.resolve({ ok: true as const, value: undefined });
    },
  };
  const clock = steppingClock(0);
  const live = await watchLive({ crm: { ...memory, capabilities, changes }, connector, options: {}, receiver, clock });
  return { live, events, stopped, clock };
}

const record = { objectType: 'company', id: RemoteId.parse('r-1') } as const;

describe('watchLive', () => {
  test('is content when each record it knows arrives as created and as deleted, and stops the watch', async () => {
    const { live, stopped } = await watched([sent, { ...sent, change: 'deleted' }, { id: 'other', change: 'created' }]);
    expect(await live.finish([record])).toEqual([]);
    expect(stopped).toEqual(['saved']);
  });

  test('names each change that has not come after five minutes, and each request it cannot read', async () => {
    const { live, clock } = await watched([sent, { id: 'bad' }]);
    const problems = await live.finish([record]);
    expect(problems.map(({ message }) => message)).toEqual([
      'A request could not be read: response_invalid: Unreadable.',
      'No request said that r-1 was deleted.',
    ]);
    expect(clock.now()).toBeGreaterThanOrEqual(300_000);
  });

  test('has a person do the steps before the run goes on', async () => {
    expect((await watched([], [{ text: 'Make a workflow.', values: [] }])).events).toEqual(['done']);
  });
});

function ownWatch() {
  const [secret, watchId] = ['s'.repeat(43), WatchId.parse('w'.repeat(22))];
  const common = { format: 1, connectorId: 'acme-crm', tenantId: 't-1', objectTypes: ['company'], attributes: {} };
  return { secret, watchId, watch: SavedWatch.parse(encodeOpaque({ ...common, watchId, secret })) };
}

test('watchLive finds its own watch, and names a request for another one and a stop that fails', async () => {
  const memory = await memoryCrm();
  const { secret, watchId, watch } = ownWatch();
  const receives: ((request: ReceivedRequest) => void)[] = [];
  const receiver = {
    address,
    listen: (to: (typeof receives)[number]) => receives.push(to),
    done: async () => undefined,
  };
  const error = CrmError.parse({ code: 'unavailable', message: 'Down.', retryable: true, reference: 'x-1' });
  const capabilities = async () =>
    Promise.resolve({ ok: true as const, value: { objects: {}, changes: { company: ['updated'] as const } } });
  const changes = {
    watch: async () => Promise.resolve({ ok: true as const, value: { watchId, watch } }),
    stop: async () => Promise.resolve({ ok: false as const, error }),
  };
  const live = await watchLive({
    crm: { ...memory, capabilities, changes },
    connector: mockConnector({ changes: watchChanges() }),
    options: {},
    receiver,
    clock: steppingClock(0),
  });
  for (const id of [watchId, 'other']) {
    const url = `${address}?watch=${id}`;
    receives[0]?.({ method: 'POST', url, headers: { 'x-secret': secret }, body: new Uint8Array() });
  }
  const problems = await live.finish([record, { objectType: 'contact', id: RemoteId.parse('r-2') }]);
  expect(problems.map(({ message }) => message)).toEqual([
    'A request could not be read: permission_denied: This request does not prove that it came from the CRM.',
    'stop: unavailable: Down.',
  ]);
});

test('watchLive gives the reason when the connection cannot be asked or refuses the watch', async () => {
  const memory = await memoryCrm();
  const receiver = { address, listen: () => undefined, done: async () => Promise.resolve() };
  const error = CrmError.parse({ code: 'permission_denied', message: 'No.', retryable: false, reference: 'x-1' });
  const refused = async () => Promise.resolve({ ok: false as const, error });
  const able = async () =>
    Promise.resolve({ ok: true as const, value: { objects: {}, changes: { company: ['created'] as const } } });
  const reasons = async (crm: Crm) => {
    const live = await watchLive({ crm, connector, options: {}, receiver });
    return (await live.finish([])).map(({ message }) => message);
  };
  expect(await reasons({ ...memory, capabilities: refused })).toEqual(['capabilities: No.']);
  const changes = { watch: refused, stop: refused };
  expect(await reasons({ ...memory, capabilities: able, changes })).toEqual(['watch: permission_denied: No.']);
});

test('runLive reports a connection without changes as a problem when it gets a receiver, which it closes', async () => {
  const receiver = await webhookReceiver({ address, port: 0, log: () => undefined });
  const live = { connector: tokenVendorConnector(), options: {}, inputs: { token: vendorToken }, seed: 7 };
  const lines: string[] = [];
  const report = await runLive({ ...live, fetch: vendorFetch().fetch, receiver, log: (line) => lines.push(line) });
  const message = 'This connection reports no changes, so it needs no address.';
  expect(report).toMatchObject({ ok: true, live: { passed: false, problems: [{ step: 'changes', message }] } });
  expect(lines.at(-1)).toContain(message);
  await expect(send(receiver.local)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
});
