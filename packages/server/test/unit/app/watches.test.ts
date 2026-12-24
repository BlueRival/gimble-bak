import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { type AppInput, createApp } from '../../../src/app.js';
import type { ChangesHandler, WatchChanges } from '../../../src/contract/changes.js';
import { fail } from '../../../src/contract/outcome.js';
import { UsageError } from '../../../src/contract/usage-error.js';
import { Instant, TenantId } from '../../../src/model/primitives.js';
import { fakeClock } from '../../../src/testkit/fake-clock.js';
import { json, mockFetch } from '../../../src/testkit/mock-fetch.js';
import { memoryStorage } from '../../support/memory-storage.js';
import { appChanges, updated, watchChanges, watched } from '../../support/mock-changes.js';
import { mockConnector, mockFeatures, mockVersion } from '../../support/mock-connector.js';

const publicUrl = 'https://app.example.com/crm';
const dayMs = 24 * 3_600_000;
const Hook = z.object({ address: z.string(), secret: z.string() });
const Ready = z.looseObject({ connectionId: z.string() });

interface Parts {
  readonly changes?: ChangesHandler;
  readonly status?: () => number;
  readonly isAllowed?: () => boolean;
  readonly input?: Partial<AppInput>;
}

/** Two servers of an application whose customers connect with a key, and are all in the account t-1. */
function world({ changes = watchChanges(), status = () => 200, isAllowed = () => true, input }: Parts = {}) {
  const [clock, web] = [fakeClock(), mockFetch(() => json(status(), {}))];
  const { rows, storage } = memoryStorage();
  const tenants = [{ tenantId: TenantId.parse('t-1'), attributes: {} }];
  const connector = mockConnector({
    changes,
    versions: { v2: mockVersion({ features: mockFeatures('company', 'contact'), objects: watched }) },
    setup: { inputs: () => [], plan: () => ({ ok: true, value: { kind: 'api_key', apiKey: 'k', attributes: {} } }) },
    auth: {
      apply: () => ({}),
      verifyApiKey: async (_ctx, { apiKey, attributes }) =>
        Promise.resolve({ ok: true, value: { credentials: { kind: 'api_key', apiKey, attributes }, tenants } }),
    },
  });
  const onChanges = vi.fn<NonNullable<AppInput['onChanges']>>(async () => Promise.resolve());
  const target = async () => Promise.resolve(isAllowed() ? { connector, options: {} } : undefined);
  const base = { publicUrl, returnTo: publicUrl, storage, keys: [randomBytes(32)], target, clock, fetch: web.fetch };
  const [a, b] = [createApp({ ...base, onChanges, ...input }), createApp({ ...base, onChanges, ...input })];
  const signIn = async (owner: string, body: object = { target: 'crm' }) => {
    const init = { method: 'POST', headers: { origin: 'https://app.example.com' }, body: JSON.stringify(body) };
    const got = await a.handle(new Request(`${publicUrl}/setups`, init), { user: 'pat', owner });
    return { owner, connectionId: Ready.parse(await got.json()).connectionId };
  };
  /** The address and secret of each watch the CRM was asked for. */
  const hooks = () =>
    web.sent.filter(({ method }) => method === 'POST').map(({ body }) => Hook.parse(JSON.parse(body)));
  return { a, b, clock, hooks, onChanges, rows, signIn, web };
}

/** The CRM sends a request, which reaches the server under a name of its own inside the network. */
async function send(app: ReturnType<typeof createApp>, address: string, secret: string) {
  const url = address.replace('https://app.example.com', 'http://10.0.0.1:8080');
  const init = { method: 'POST', headers: { 'X-Secret': secret }, body: '[]' };
  return (await app.handle(new Request(url, init), undefined)).status;
}

const last = <T>(all: readonly T[]) => {
  const found = all.at(-1);
  if (found === undefined) throw new Error('There is none.');
  return found;
};

const companies = { objectTypes: ['company'] } as const;

describe('a watch', () => {
  it('brings the changes of a connection to the application, on any server', async () => {
    const { a, b, hooks, onChanges, rows, signIn } = world();
    const own = await signIn('acme');
    expect(await a.watch({ ...own, ...companies })).toEqual({ ok: true, value: {} });
    const { address, secret } = last(hooks());
    expect(address).toContain(`${publicUrl}/changes?target=crm&watch=`);
    expect(await send(b, address, secret)).toBe(200);
    expect(onChanges).toHaveBeenCalledExactlyOnceWith({ ...own, changes: [{ ...updated, tenantId: 't-1' }] });
    expect(JSON.stringify([...rows.values()])).not.toContain(secret);
    expect(await a.connections(own)).toEqual([{ connectionId: own.connectionId, target: 'crm', signInNeeded: false }]);
  });

  it('refuses a request without its secret, or for a watch or target that does not exist', async () => {
    const { a, hooks, onChanges, signIn } = world();
    await a.watch({ ...(await signIn('acme')), ...companies });
    const { address, secret } = last(hooks());
    expect(await send(a, address, 'wrong')).toBe(401);
    expect(await send(a, `${address}x`, secret)).toBe(401);
    expect(await send(a, address.replace('target=crm', 'target=other'), secret)).toBe(401);
    expect(await send(a, `${publicUrl}/changes`, secret)).toBe(401);
    expect(await send(a, `${publicUrl}/changes?target=crm`, secret)).toBe(401);
    expect(onChanges).not.toHaveBeenCalled();
  });

  it('cannot be started or used once the customer may no longer use the target', async () => {
    let isAllowed = true;
    const { a, hooks, signIn } = world({ isAllowed: () => isAllowed });
    const own = await signIn('acme');
    await a.watch({ ...own, ...companies });
    isAllowed = false;
    const { address, secret } = last(hooks());
    expect(await send(a, address, secret)).toBe(401);
    expect(await a.watch({ ...own, ...companies })).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect((await a.unwatch(own)).ok).toBe(false);
  });

  it('gives 500 for a request it cannot read, and tells nothing when no watched object changed', async () => {
    const other = world({ changes: watchChanges([{ objectType: 'deal', id: '1', change: 'updated' }]) });
    await other.a.watch({ ...(await other.signIn('acme')), ...companies });
    const { address, secret } = last(other.hooks());
    expect(await send(other.a, address, secret)).toBe(200);
    expect(other.onChanges).not.toHaveBeenCalled();
    const headers = { 'x-secret': secret };
    const broken = new Request(address, { method: 'POST', headers, body: new Uint8Array([0xff]) });
    expect((await other.a.handle(broken, undefined)).status).toBe(500);
  });

  it('asks the CRM to send again when the application could not store the changes', async () => {
    const { a, hooks, onChanges, signIn } = world();
    await a.watch({ ...(await signIn('acme')), ...companies });
    const { address, secret } = last(hooks());
    onChanges.mockRejectedValueOnce(new Error('The database is down.'));
    expect([await send(a, address, secret), await send(a, address, secret)]).toEqual([500, 200]);
  });

  it('takes the place of the one before, whose last requests still count for a day', async () => {
    const { a, clock, hooks, onChanges, signIn, web } = world();
    const own = await signIn('acme');
    await a.watch({ ...own, ...companies });
    await a.watch({ ...own, objectTypes: ['contact'] });
    expect(web.sent.map(({ method }) => method)).toEqual(['POST', 'POST', 'DELETE']);
    const old = hooks()[0] ?? { address: '', secret: '' };
    expect(await send(a, old.address, old.secret)).toBe(200);
    expect(onChanges).toHaveBeenCalledTimes(1);
    clock.advance(dayMs + 1);
    await a.maintain();
    expect(await send(a, old.address, old.secret)).toBe(401);
  });

  it('stays after a new sign-in, and ends with unwatch and with disconnect', async () => {
    const { a, hooks, rows, signIn, web } = world();
    const own = await signIn('acme');
    await a.watch({ ...own, ...companies });
    await signIn('acme', { connectionId: own.connectionId });
    expect(await a.unwatch(own)).toEqual({ ok: true, value: undefined });
    expect(last(web.sent).method).toBe('DELETE');
    const { address, secret } = last(hooks());
    expect(await send(a, address, secret)).toBe(401);
    expect(await a.unwatch(own)).toEqual({ ok: true, value: undefined });
    await a.watch({ ...own, ...companies });
    expect((await a.disconnect(own)).ok).toBe(true);
    expect(last(web.sent).method).toBe('DELETE');
    expect(rows.size).toBe(0);
  });

  it('stays, with its connection, when the CRM cannot end it, unless that is forced', async () => {
    const stop: WatchChanges['stop'] = async () => Promise.resolve(fail('unavailable', 'It is down.'));
    const { a, rows, signIn } = world({ changes: { ...watchChanges(), stop } });
    const own = await signIn('acme');
    await a.watch({ ...own, ...companies });
    expect((await a.unwatch(own)).ok).toBe(false);
    expect((await a.disconnect(own)).ok).toBe(false);
    expect(rows.size).toBe(2);
    expect((await a.disconnect({ ...own, force: true })).ok).toBe(true);
    expect(rows.size).toBe(0);
  });

  it('is ended at the CRM when its connection is deleted while it starts', async () => {
    const { a, b, rows, signIn, web } = world({
      changes: {
        ...watchChanges(),
        start: async (ctx, input) => {
          await b.disconnect(own);
          return watchChanges().start(ctx, input);
        },
      },
    });
    const own = await signIn('acme');
    expect(await a.watch({ ...own, ...companies })).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(last(web.sent).method).toBe('DELETE');
    expect(rows.size).toBe(0);
  });

  it('can be ended after its stored value, or the list of its account, was damaged', async () => {
    for (const changes of [watchChanges(), appChanges([{ ...updated, tenantId: 't-1' }])]) {
      const { a, rows, signIn } = world({ changes });
      const own = await signIn('acme');
      await a.watch({ ...own, ...companies });
      for (const [key, row] of rows) if (row.collection === 'account') rows.set(key, { ...row, value: 'short' });
      expect(await send(a, `${publicUrl}/changes?target=crm`, 'app')).toBe(rows.size === 3 ? 200 : 401);
      expect((await a.unwatch(own)).ok).toBe(true);
      expect(rows.size).toBe(1);
      await a.watch({ ...own, ...companies });
      for (const [key, row] of rows) if (row.collection === 'watch') rows.set(key, { ...row, value: 'short' });
      expect(await send(a, `${publicUrl}/changes?target=crm`, 'app')).toBe(rows.size === 3 ? 200 : 401);
      expect((await a.unwatch(own)).ok).toBe(true);
    }
  });

  it('is left alone, and named in the log, when its stored value was damaged', async () => {
    const warn = vi.fn();
    const logger = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() };
    const { a, rows, signIn } = world({ input: { logger } });
    await a.watch({ ...(await signIn('acme')), ...companies });
    for (const [key, row] of rows) {
      if (row.collection === 'watch') rows.set(key, { ...row, value: 'short', dueAt: '2000-01-01T00:00:00.000Z' });
    }
    expect((await a.maintain()).watchesFailed).toEqual([]);
    expect(warn).toHaveBeenCalledWith('stored_watch_unreadable', { watchId: expect.any(String) });
  });

  it('does not keep a connection whose sign-in has ended', async () => {
    const stop: WatchChanges['stop'] = async () => Promise.resolve(fail('auth_required', 'The key was deleted.'));
    const { a, rows, signIn } = world({ changes: { ...watchChanges(), stop } });
    const own = await signIn('acme');
    await a.watch({ ...own, ...companies });
    expect((await a.disconnect(own)).ok).toBe(true);
    expect(rows.size).toBe(0);
  });

  it('is refused for a connection of another customer, and for objects without changes', async () => {
    const { a, rows, signIn } = world();
    const { connectionId } = await signIn('acme');
    const other = await a.watch({ owner: 'globex', connectionId, ...companies });
    expect(other).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect((await a.unwatch({ owner: 'globex', connectionId })).ok).toBe(false);
    expect((await a.disconnect({ owner: 'globex', connectionId, force: true })).ok).toBe(false);
    const none = await a.watch({ owner: 'acme', connectionId, objectTypes: ['task'] });
    expect(none).toMatchObject({ ok: false, error: { code: 'unsupported' } });
    expect(rows.size).toBe(1);
  });

  it('needs an application that takes the changes', async () => {
    const { a, signIn } = world({ input: { onChanges: undefined } });
    const own = await signIn('acme');
    await expect(a.watch({ ...own, ...companies })).rejects.toThrow(UsageError);
    expect(await send(a, `${publicUrl}/changes?target=crm`, 'x')).toBe(404);
  });
});

describe('a watch that the CRM ends', () => {
  const ending = (clock: { now: () => number }): ChangesHandler => ({
    ...watchChanges(),
    start: async (ctx, input) => {
      const made = await watchChanges().start(ctx, input);
      const endsAt = Instant.parse(new Date(clock.now() + 2 * dayMs).toISOString());
      return made.ok ? { ok: true, value: { ...made.value, endsAt } } : made;
    },
  });

  it('is replaced by maintain when half its time is over, once on two servers', async () => {
    const clock = fakeClock();
    const { a, b, hooks, onChanges, signIn } = world({ changes: ending(clock), input: { clock } });
    const own = await signIn('acme');
    expect(await a.watch({ ...own, ...companies })).toMatchObject({ ok: true, value: { endsAt: expect.any(String) } });
    await a.maintain();
    expect(hooks()).toHaveLength(1);
    clock.advance(dayMs + 1);
    await Promise.all([a.maintain(), b.maintain()]);
    expect(hooks()).toHaveLength(2);
    const { address, secret } = last(hooks());
    expect(await send(a, address, secret)).toBe(200);
    expect(onChanges).toHaveBeenCalledTimes(1);
  });

  it('is named when it cannot be replaced, and tried again after an hour', async () => {
    const clock = fakeClock();
    let status = 200;
    const { a, signIn } = world({ changes: ending(clock), input: { clock }, status: () => status });
    const own = await signIn('acme');
    await a.watch({ ...own, ...companies });
    status = 400;
    clock.advance(dayMs + 1);
    expect((await a.maintain()).watchesFailed).toEqual([own]);
    expect((await a.maintain()).watchesFailed).toEqual([]);
    status = 200;
    clock.advance(3_600_001);
    expect((await a.maintain()).watchesFailed).toEqual([]);
  });
});

describe('a CRM that calls one address for all its accounts', () => {
  const both = appChanges([
    { ...updated, tenantId: 't-1' },
    { ...updated, tenantId: 't-2' },
  ]);

  it('reaches every customer that watches the account, and nobody for another account', async () => {
    const { a, onChanges, signIn, web } = world({ changes: both });
    const [acme, globex] = [await signIn('acme'), await signIn('globex')];
    await a.watch({ ...acme, ...companies });
    await a.watch({ ...globex, ...companies });
    expect(await send(a, `${publicUrl}/changes?target=crm`, 'wrong')).toBe(401);
    expect(await send(a, `${publicUrl}/changes?target=crm`, 'app')).toBe(200);
    const changes = [{ ...updated, tenantId: 't-1' }];
    expect(onChanges.mock.calls).toEqual([[{ ...acme, changes }], [{ ...globex, changes }]]);
    expect(web.sent).toEqual([]);
  });

  it('reaches a customer once after a second watch, and no longer after unwatch', async () => {
    const { a, onChanges, signIn } = world({ changes: both });
    const own = await signIn('acme');
    await a.watch({ ...own, ...companies });
    await a.watch({ ...own, ...companies });
    await send(a, `${publicUrl}/changes?target=crm`, 'app');
    expect(onChanges).toHaveBeenCalledTimes(1);
    await a.unwatch(own);
    expect(await send(a, `${publicUrl}/changes?target=crm`, 'app')).toBe(200);
    expect(onChanges).toHaveBeenCalledTimes(1);
  });

  it('refuses a request that names a watch, which would reach a customer of another account', async () => {
    const { a, onChanges, rows, signIn } = world({ changes: both });
    await a.watch({ ...(await signIn('acme')), ...companies });
    const watchId = [...rows.values()].find(({ collection }) => collection === 'watch')?.id ?? '';
    expect(await send(a, `${publicUrl}/changes?target=crm&watch=${watchId}`, 'app')).toBe(401);
    expect(onChanges).not.toHaveBeenCalled();
  });
});
