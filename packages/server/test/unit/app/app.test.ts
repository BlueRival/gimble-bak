import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { type App, type AppInput, type Caller, createApp } from '../../../src/app.js';
import type { ConnectorAuth, ConnectorSetup } from '../../../src/contract/connector.js';
import { fail } from '../../../src/contract/outcome.js';
import { UsageError } from '../../../src/contract/usage-error.js';
import { Instant, TenantId } from '../../../src/model/primitives.js';
import { fakeClock } from '../../../src/testkit/fake-clock.js';
import { memoryStorage } from '../../support/memory-storage.js';
import { mockConnector, mockFeatures, mockVersion } from '../../support/mock-connector.js';

const publicUrl = 'https://app.example.com/crm';
const [pat, eve, other]: readonly Caller[] = [
  { user: 'pat', owner: 'acme' },
  { user: 'eve', owner: 'acme' },
  { user: 'pat', owner: 'globex' },
];
const hourMs = 3_600_000;
const Shown = z.looseObject({
  kind: z.string().optional(),
  setupId: z.string().default(''),
  code: z.string().optional(),
  connectionId: z.string().default(''),
});

/** A CRM whose codes and refresh tokens each work once. */
function vendor(clock: { now: () => number }, accounts: readonly string[]) {
  const used = new Set<string>();
  const count = { codes: 0, refreshes: 0, refused: 0, revoked: 0 };
  let made = 0;
  let ended = false;
  const issue = (secret: string) => {
    if (used.has(secret) || ended) {
      count.refused += 1;
      return fail('auth_required', 'Used before.');
    }
    used.add(secret);
    made += 1;
    const accessTokenExpiresAt = Instant.parse(new Date(clock.now() + hourMs / 2).toISOString());
    const tokens = {
      accessToken: `access-${String(made)}`,
      refreshToken: `refresh-${String(made)}`,
      accessTokenExpiresAt,
    };
    return { ok: true, value: { kind: 'oauth', ...tokens, attributes: {} } } as const;
  };
  const auth: ConnectorAuth = {
    apply: () => ({}),
    authorizationUrl: ({ state }) => `https://login.example.com/?state=${state}`,
    exchange: async (_ctx, { callbackParams }) => {
      count.codes += 1;
      const credentials = issue(callbackParams['code'] ?? '');
      if (!credentials.ok) return credentials;
      const tenants = accounts.map((id) => ({ tenantId: TenantId.parse(id), name: `Account ${id}`, attributes: {} }));
      return { ok: true, value: { credentials: credentials.value, tenants } };
    },
    refresh: async (_ctx, credentials) => {
      count.refreshes += 1;
      return Promise.resolve(issue(credentials.kind === 'oauth' ? (credentials.refreshToken ?? '') : ''));
    },
    revoke: async () => {
      count.revoked += 1;
      return Promise.resolve(ended ? fail('unavailable', 'Down.') : { ok: true as const, value: undefined });
    },
  };
  return {
    auth,
    count,
    /** Makes the CRM refuse every sign-in and refresh, until it is told otherwise. */
    end: (over = true) => {
      ended = over;
    },
  };
}

interface Parts {
  readonly accounts?: readonly string[];
  readonly setup?: Partial<ConnectorSetup>;
  readonly auth?: Partial<ConnectorAuth>;
  readonly locks?: boolean;
  readonly input?: Partial<AppInput>;
}

/** What a browser does with a server. */
function browserOf(a: App) {
  const send = async (
    method: string,
    path: string,
    { body, caller = pat, origin = 'https://app.example.com' }: Sent,
  ) => {
    const headers = { origin };
    const request = new Request(publicUrl + path, { method, headers, ...(body && { body: JSON.stringify(body) }) });
    return a.handle(request, caller);
  };
  const shown = async (method: string, path: string, sent: Sent = {}) =>
    Shown.parse(await (await send(method, path, sent)).json());
  const back = async (state: string, code: string, { on = a, caller = pat }: { on?: App; caller?: Caller } = {}) => {
    const got = await on.handle(new Request(`${publicUrl}/callback?state=${state}&code=${code}`), caller);
    return new URL(got.headers.get('location') ?? '').searchParams;
  };
  const signIn = async (code: string, body: object = { target: 'crm' }) => {
    const { setupId } = await shown('POST', '/setups', { body });
    return (await back(setupId, code)).get('connection') ?? '';
  };
  return { back, send, shown, signIn };
}

/** Two servers of one application, in front of one storage and one CRM. */
function world({ accounts = ['t-1'], setup, auth: ownAuth, locks = true, input }: Parts = {}) {
  const clock = fakeClock();
  const { auth, count, end } = vendor(clock, accounts);
  const { rows, storage } = memoryStorage({ locks });
  const objects = { company: { get: async () => fail('not_found', 'No such record.') } };
  const versions = { v2: mockVersion({ features: mockFeatures('company'), objects }) };
  const connector = mockConnector({
    auth: { ...auth, ...ownAuth },
    versions,
    setup: { ...mockConnector().configure({}).setup, ...setup },
  });
  const target = async (name: string) => Promise.resolve(name === 'crm' ? { connector, options: {} } : undefined);
  const settings = { publicUrl, returnTo: 'https://app.example.com/settings?tab=crm', storage, target, clock };
  const keys = [randomBytes(32)];
  const server = (more: Partial<AppInput> = {}) => createApp({ ...settings, keys, ...input, ...more });
  const [a, b] = [server(), server()];
  return { ...browserOf(a), a, b, clock, count, end, keys, rows, server };
}

interface Sent {
  readonly body?: object;
  readonly caller?: Caller;
  readonly origin?: string;
}

/** Uses a connection, and gives the code of how that ended. */
async function use(app: App, connectionId: string, owner = 'acme') {
  const opened = await app.open({ owner, connectionId });
  if (!opened.ok) return opened.error.code;
  const got = await opened.value.companies.get('1');
  await opened.value.close();
  return got.ok ? 'ok' : got.error.code;
}
// The mock CRM has no records, so a call that reached it gives not_found with a refresh counted.
const worked = 'not_found';

describe('a sign-in', () => {
  it('gives the page a redirect, and stores nothing that can be read', async () => {
    const { shown, back, rows } = world();
    const first = await shown('POST', '/setups', { body: { target: 'crm' } });
    expect(first).toMatchObject({ kind: 'redirect' });
    expect(first).not.toHaveProperty('setup');
    expect(await shown('GET', `/setups/${first.setupId}`)).toEqual(first);
    const to = await back(first.setupId, 'c-1');
    expect([to.get('tab'), to.has('connection'), to.has('error')]).toEqual(['crm', true, false]);
    expect(JSON.stringify([...rows.values()])).not.toMatch(/access-|refresh-|Account/);
  });

  it('sends its code to the CRM once when the browser comes back to two servers at once', async () => {
    const { a, b, back, shown, count, rows } = world();
    const { setupId } = await shown('POST', '/setups', { body: { target: 'crm' } });
    await Promise.all([back(setupId, 'c-1', { on: a }), back(setupId, 'c-1', { on: b })]);
    expect(count.codes).toBe(1);
    expect([...rows.values()].map(({ collection }) => collection)).toEqual(['connection']);
  });

  it('belongs to the person who started it, and ends after half an hour', async () => {
    const { back, shown, clock, count } = world();
    const { setupId } = await shown('POST', '/setups', { body: { target: 'crm' } });
    for (const caller of [eve, other]) {
      expect((await back(setupId, 'c-1', caller ? { caller } : {})).get('error')).toBe('not_found');
      expect((await shown('GET', `/setups/${setupId}`, caller ? { caller } : {})).code).toBe('not_found');
    }
    clock.advance(hourMs / 2);
    expect((await back(setupId, 'c-1')).get('error')).toBe('not_found');
    expect(count.codes).toBe(0);
  });

  it('sends no code when the setup ends while the application looks up the target', async () => {
    const { back, clock, count, server, shown } = world();
    const { setupId } = await shown('POST', '/setups', { body: { target: 'crm' } });
    const target = async () => {
      clock.advance(hourMs);
      return Promise.resolve({ connector: mockConnector(), options: {} });
    };
    expect((await back(setupId, 'c-1', { on: server({ target }) })).get('error')).toBe('not_found');
    expect(count.codes).toBe(0);
  });

  it('lets the person choose one of several accounts after the browser came back', async () => {
    const { a, back, shown } = world({ accounts: ['t-1', 't-2'] });
    const { setupId } = await shown('POST', '/setups', { body: { target: 'crm' } });
    expect((await back(setupId, 'c-1')).get('setup')).toBe(setupId);
    expect((await shown('GET', `/setups/${setupId}`)).kind).toBe('form');
    const wrong = await shown('POST', `/setups/${setupId}`, { body: { account: 't-3' } });
    expect(wrong.code).toBe('validation_failed');
    const { kind, connectionId } = await shown('POST', `/setups/${setupId}`, { body: { account: 't-2' } });
    expect(kind).toBe('ready');
    const connections = await a.connections({ owner: 'acme' });
    expect(connections).toEqual([{ connectionId, target: 'crm', account: 'Account t-2', signInNeeded: false }]);
  });
});

describe('a sign-in with an API key', () => {
  const key = { key: 'apiKey', label: 'API key', type: 'secret', required: true } as const;
  const plan: ConnectorSetup['plan'] = ({ apiKey = '' }) => ({
    ok: true,
    value: { kind: 'api_key', apiKey, attributes: {} },
  });

  it('is one form, whose wrong answer can be given again, and which leaves an account without a name out', async () => {
    const verifyApiKey: ConnectorAuth['verifyApiKey'] = async (_ctx, { apiKey, attributes }) => {
      const tenants = [{ tenantId: TenantId.parse('t-1'), attributes }];
      if (apiKey !== 'right') return Promise.resolve(fail('auth_required', 'The CRM refused this key.'));
      return Promise.resolve({ ok: true, value: { credentials: { kind: 'api_key', apiKey, attributes }, tenants } });
    };
    const { a, shown } = world({ setup: { inputs: () => [key], plan }, auth: { verifyApiKey } });
    const { kind, setupId } = await shown('POST', '/setups', { body: { target: 'crm' } });
    expect(kind).toBe('form');
    expect((await shown('POST', `/setups/${setupId}`, { body: { apiKey: 'wrong' } })).code).toBe('auth_required');
    const { connectionId } = await shown('POST', `/setups/${setupId}`, { body: { apiKey: 'right' } });
    expect(await a.connections({ owner: 'acme' })).toEqual([{ connectionId, target: 'crm', signInNeeded: false }]);
  });

  it('is ready at once when the connector needs no answers', async () => {
    const verifyApiKey: ConnectorAuth['verifyApiKey'] = async (_ctx, { apiKey, attributes }) => {
      const tenants = [{ tenantId: TenantId.parse('t-1'), attributes }];
      return Promise.resolve({ ok: true, value: { credentials: { kind: 'api_key', apiKey, attributes }, tenants } });
    };
    const { rows, shown } = world({ setup: { plan: () => plan({ apiKey: 'fixed' }) }, auth: { verifyApiKey } });
    expect((await shown('POST', '/setups', { body: { target: 'crm' } })).kind).toBe('ready');
    expect([...rows.values()].map(({ collection }) => collection)).toEqual(['connection']);
  });

  it('reports a sign-in that the connector refuses to start', async () => {
    const refuse: ConnectorSetup['plan'] = () => fail('validation_failed', 'This address is not one of the CRM.');
    const { rows, shown } = world({ setup: { plan: refuse } });
    expect((await shown('POST', '/setups', { body: { target: 'crm' } })).code).toBe('validation_failed');
    expect(rows.size).toBe(0);
  });
});

describe('a request', () => {
  it('is refused without a person, from another site, for another customer, or to no route', async () => {
    const { a, send, shown, signIn } = world();
    const body = { target: 'crm' };
    const nobody = await a.handle(new Request(`${publicUrl}/connections`), undefined);
    const nobodyBack = await a.handle(new Request(`${publicUrl}/callback?state=x`), undefined);
    expect(nobody.status).toBe(401);
    expect(nobodyBack.headers.get('location')).toContain('error=auth_required');
    expect((await send('POST', '/setups', { body, origin: 'https://evil.example' })).status).toBe(403);
    const connectionId = await signIn('c-1');
    const others = other === undefined ? {} : { caller: other };
    expect((await send('DELETE', `/connections/${connectionId}`, others)).status).toBe(404);
    expect((await shown('POST', '/setups', { body: { connectionId }, ...others })).code).toBe('not_found');
    expect((await send('GET', '/nothing', {})).status).toBe(404);
    expect((await send('GET', '/callback', {})).headers.get('location')).toContain('error=not_found');
    expect(await (await send('GET', `/connections?after=${connectionId}`, {})).json()).toEqual({ connections: [] });
    expect((await a.handle(new Request('https://app.example.com/other/connections'), pat)).status).toBe(404);
  });

  it('is refused when its body is not what the address takes, or names no target', async () => {
    const { send, shown } = world();
    expect((await send('POST', '/setups', {})).status).toBe(422);
    expect((await shown('POST', '/setups/x', { body: [1] })).code).toBe('validation_failed');
    expect((await shown('POST', '/setups', { body: { target: 'none' } })).code).toBe('not_found');
  });

  it('is answered when the routes are at the top of a host, without a cache', async () => {
    const top = world().server({ publicUrl: 'https://app.example.com/' });
    const got = await top.handle(new Request('https://app.example.com/connections'), pat);
    expect([got.status, got.headers.get('cache-control')]).toEqual([200, 'no-store']);
    expect(await got.json()).toEqual({ connections: [] });
  });
});

describe('a stored connection', () => {
  it('is refreshed once when two servers use it with an access token that has ended', async () => {
    const { a, b, clock, count, signIn } = world();
    const id = await signIn('c-1');
    clock.advance(hourMs);
    expect(await Promise.all([use(a, id), use(b, id)])).toEqual([worked, worked]);
    expect(count).toMatchObject({ refreshes: 1, refused: 0 });
    expect(await use(a, id, 'globex')).toBe('not_found');
  });

  it('would use one refresh token twice in a storage without a lock', async () => {
    const { a, b, clock, count, signIn } = world({ locks: false });
    const id = await signIn('c-1');
    clock.advance(hourMs);
    await Promise.all([use(a, id), use(b, id)]);
    expect(count.refreshes).toBe(2);
  });

  it('keeps its id after a new sign-in', async () => {
    const { a, clock, count, signIn } = world();
    const id = await signIn('c-1');
    expect(await signIn('c-2', { connectionId: id })).toBe(id);
    clock.advance(hourMs);
    expect(await use(a, id)).toBe(worked);
    expect(count).toMatchObject({ refreshes: 1, refused: 0 });
  });

  it('works again after a new sign-in when its stored value was damaged in the meantime', async () => {
    const { a, back, rows, shown, signIn } = world();
    const connectionId = await signIn('c-1');
    const { setupId } = await shown('POST', '/setups', { body: { connectionId } });
    const key = `connection/${connectionId}`;
    const row = rows.get(key);
    if (row !== undefined) rows.set(key, { ...row, value: 'short' });
    expect((await back(setupId, 'c-2')).get('connection')).toBe(connectionId);
    expect(await use(a, connectionId)).toBe(worked);
  });

  it('opens with an old key that is still given, and neither without it nor in another row', async () => {
    const { a, keys, rows, server, signIn } = world();
    const [id, second] = [await signIn('c-1'), await signIn('c-2')];
    const rotated = server({ keys: [randomBytes(32), ...keys] });
    expect(await rotated.connections({ owner: 'acme' })).toHaveLength(2);
    expect(await use(server({ keys: [randomBytes(32)] }), id)).toBe('internal');
    const [mine, theirs] = [rows.get(`connection/${id}`), rows.get(`connection/${second}`)];
    if (mine !== undefined && theirs !== undefined) rows.set(`connection/${id}`, { ...mine, value: theirs.value });
    expect(await a.connections({ owner: 'acme' })).toHaveLength(1);
  });
});

describe('a stored value that was damaged', () => {
  it('is an error of the application, is named in the log, and is deleted by force', async () => {
    const warn = vi.fn();
    const logger = { debug: vi.fn(), info: vi.fn(), warn, error: vi.fn() };
    const { a, clock, rows, send, signIn } = world({ input: { logger } });
    const id = await signIn('c-1');
    const row = rows.get(`connection/${id}`);
    const opened = await a.open({ owner: 'acme', connectionId: id });
    if (row !== undefined) rows.set(`connection/${id}`, { ...row, value: 'short' });
    clock.advance(hourMs);
    const got = opened.ok ? await opened.value.companies.get('1') : opened;
    expect(got).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect((await send('DELETE', `/connections/${id}`, {})).status).toBe(500);
    expect(await a.connections({ owner: 'acme' })).toEqual([]);
    expect(warn).toHaveBeenCalledWith('stored_connection_unreadable', { connectionId: id });
    expect((await send('DELETE', `/connections/${id}?force=true`, {})).status).toBe(200);
    expect(rows.size).toBe(0);
  });
});

describe('disconnect', () => {
  it('ends the sign-in at the CRM and deletes the connection', async () => {
    const { a, count, send, signIn } = world();
    const id = await signIn('c-1');
    expect((await send('DELETE', `/connections/${id}`, {})).status).toBe(200);
    expect([count.revoked, await a.connections({ owner: 'acme' })]).toEqual([1, []]);
  });

  it('keeps the connection and says why when the CRM cannot be reached, unless it is forced', async () => {
    const { a, end, send, signIn } = world();
    const id = await signIn('c-1');
    end();
    expect((await send('DELETE', `/connections/${id}`, {})).status).toBe(502);
    expect(await a.connections({ owner: 'acme' })).toHaveLength(1);
    expect((await send('DELETE', `/connections/${id}?force=true`, {})).status).toBe(200);
    expect(await a.connections({ owner: 'acme' })).toEqual([]);
  });
});

describe('maintain', () => {
  const weekMs = 7 * 24 * hourMs;

  it('renews a connection nobody used for a week once, on two servers, and deletes setups that ended', async () => {
    const { a, b, clock, count, rows, shown, signIn } = world();
    await signIn('c-1');
    await shown('POST', '/setups', { body: { target: 'crm' } });
    expect(await a.maintain()).toEqual({ renewed: 0, signInNeeded: [], failed: [], watchesFailed: [] });
    clock.advance(weekMs + 1);
    await Promise.all([a.maintain(), b.maintain()]);
    expect(count).toMatchObject({ refreshes: 1, refused: 0 });
    expect([...rows.values()].map(({ collection }) => collection)).toEqual(['connection']);
    expect((await a.maintain()).renewed).toBe(0);
  });

  it('names a connection that needs a person, until that person signs in again', async () => {
    const { a, clock, end, signIn } = world();
    const connectionId = await signIn('c-1');
    clock.advance(weekMs + 1);
    end();
    expect((await a.maintain()).signInNeeded).toEqual([{ owner: 'acme', connectionId }]);
    expect(await a.connections({ owner: 'acme' })).toMatchObject([{ connectionId, signInNeeded: true }]);
    expect((await a.maintain()).signInNeeded).toEqual([]);
  });

  it('takes the mark off a connection that a later refresh brought back', async () => {
    const { a, clock, end, signIn } = world();
    await signIn('c-1');
    clock.advance(weekMs + 1);
    end();
    await a.maintain();
    end(false);
    clock.advance(24 * hourMs + 1);
    expect((await a.maintain()).renewed).toBe(1);
    expect(await a.connections({ owner: 'acme' })).toMatchObject([{ signInNeeded: false }]);
  });

  it('names a connection whose target is gone, and tries it again after a day', async () => {
    const { clock, server, signIn } = world();
    await signIn('c-1');
    const without = server({ target: async () => Promise.resolve(undefined) });
    clock.advance(weekMs + 1);
    expect((await without.maintain()).failed).toHaveLength(1);
    expect((await without.maintain()).failed).toHaveLength(0);
    clock.advance(24 * hourMs + 1);
    expect((await without.maintain()).failed).toHaveLength(1);
  });
});

describe('a target that this customer may no longer use', () => {
  it('stops its setups and connections, which can still be deleted by force', async () => {
    const { a, server, shown, signIn } = world();
    const connection = { owner: 'acme', connectionId: await signIn('c-1') };
    const { setupId } = await shown('POST', '/setups', { body: { target: 'crm' } });
    const without = server({ target: async () => Promise.resolve(undefined) });
    const back = await without.handle(new Request(`${publicUrl}/callback?state=${setupId}&code=c-2`), pat);
    expect(back.headers.get('location')).toContain('error=not_found');
    expect((await without.open(connection)).ok).toBe(false);
    expect((await without.disconnect(connection)).ok).toBe(false);
    expect(await a.connections({ owner: 'acme' })).toHaveLength(1);
    expect((await without.disconnect({ ...connection, force: true })).ok).toBe(true);
    expect(await a.connections({ owner: 'acme', after: '' })).toEqual([]);
  });
});

describe('a connection that is deleted while it is in use', () => {
  it('ends the call as unavailable, and a new sign-in for it as not found', async () => {
    const { a, back, clock, shown, signIn } = world();
    const connectionId = await signIn('c-1');
    const { setupId } = await shown('POST', '/setups', { body: { connectionId } });
    const opened = await a.open({ owner: 'acme', connectionId });
    await a.disconnect({ owner: 'acme', connectionId });
    clock.advance(hourMs / 3);
    expect((await back(setupId, 'c-2')).get('error')).toBe('not_found');
    clock.advance(hourMs);
    const got = opened.ok ? await opened.value.companies.get('1') : opened;
    expect(got).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(await a.connections({ owner: 'acme' })).toEqual([]);
  });
});

describe('createApp', () => {
  it('refuses keys and addresses that cannot work', () => {
    const { server } = world();
    expect(() => server({ keys: [] })).toThrow(UsageError);
    expect(() => server({ keys: [randomBytes(16)] })).toThrow(/32/);
    expect(() => server({ returnTo: '/settings' })).toThrow(UsageError);
  });
});
