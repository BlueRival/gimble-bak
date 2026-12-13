import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { ConnectorAuth } from '../../../src/contract/connector.js';
import type { HttpRequest } from '../../../src/contract/http.js';
import type { Outcome } from '../../../src/contract/outcome.js';
import { Credentials } from '../../../src/model/connection.js';
import { createEnvironment } from '../../../src/runtime/environment.js';
import { createLimiter } from '../../../src/runtime/limiter.js';
import { openConnection, saveConnection } from '../../../src/runtime/saved.js';
import { openSession } from '../../../src/runtime/session.js';
import { oauthConnection } from '../../samples/connections.js';
import { fakeClock } from '../../support/fake-clock.js';
import { mockConnector, mockVersion } from '../../support/mock-connector.js';
import { json, mockFetch } from '../../support/mock-fetch.js';
import { mockStore } from '../../support/mock-store.js';

const request = (changes: Partial<HttpRequest> = {}): HttpRequest => ({
  method: 'GET',
  url: 'https://api.example.com/deals',
  operation: 'deal.list',
  retrySafe: true,
  auth: 'grant',
  ...changes,
});
const Any = z.object({});

interface Parts {
  readonly auth?: Partial<ConnectorAuth>;
  readonly answer?: Parameters<typeof mockFetch>[0];
}

function setUp({ auth, answer = () => json(200, {}) }: Parts = {}) {
  const clock = fakeClock();
  const web = mockFetch(answer);
  const env = createEnvironment({ clock, fetch: web.fetch });
  const data = oauthConnection();
  const store = mockStore(saveConnection(data));
  const plain = mockConnector();
  const configured = { ...plain.configure({}), versions: { v1: mockVersion(), v2: mockVersion() } };
  const settings = {
    env,
    manifest: plain.manifest,
    configured: { ...configured, auth: { ...configured.auth, ...auth } },
    data,
    update: store.update,
    limiter: createLimiter({ clock }),
    ttlMs: 600_000,
  };
  const session = openSession(settings, mockVersion());
  return { clock, web, store, session };
}

const renewed = Credentials.parse({
  kind: 'oauth',
  accessToken: 'access-1',
  accessTokenExpiresAt: '2026-01-01T03:00:00Z',
  refreshToken: 'refresh-1',
  attributes: {},
});

describe('a session', () => {
  it('gives handlers the tenant, valid credentials and requests that carry them', async () => {
    const { session, web } = setUp();
    const ctx = await session.context('v2');
    if (!ctx.ok) throw new Error('no context');
    expect(ctx.value).toMatchObject({ tenant: { tenantId: 't-1' }, credentials: { accessToken: 'access-0' } });
    await ctx.value.http.json(request(), Any, () => ({ kind: 'ok' }));
    expect(web.sent[0]?.headers.get('authorization')).toBe('access-0');
  });

  it('refreshes with the functions of the connector, without the grant on the request', async () => {
    const refresh = vi.fn<NonNullable<ConnectorAuth['refresh']>>(async (ctx) => {
      const sent = await ctx.http.json(request({ operation: 'auth.refresh', auth: 'none' }), Any, () => ({
        kind: 'ok',
      }));
      return sent.ok ? { ok: true, value: renewed } : sent;
    });
    const { clock, session, web, store } = setUp({ auth: { refresh } });
    clock.advance(3_600_000);
    const ctx = await session.context('v2');
    expect(ctx).toMatchObject({ ok: true, value: { credentials: { accessToken: 'access-1' } } });
    expect(web.sent).toHaveLength(1);
    expect(web.sent[0]?.headers.has('authorization')).toBe(false);
    expect(openConnection(store.saved(), oauthConnection().connectorId)).toMatchObject({ value: { revision: 1 } });
  });

  it('gives a refresh no grant, because the grant is what it replaces', async () => {
    const refresh = vi.fn<NonNullable<ConnectorAuth['refresh']>>(async (ctx) => {
      const sent = await ctx.http.json(request({ operation: 'auth.refresh' }), Any, () => ({ kind: 'ok' }));
      return sent.ok ? { ok: true, value: renewed } : sent;
    });
    const { clock, session, web } = setUp({ auth: { refresh } });
    clock.advance(3_600_000);
    expect(await session.context('v2')).toMatchObject({ error: { code: 'internal' } });
    expect(web.sent).toHaveLength(0);
  });

  it('starts no refresh once it is closed', async () => {
    const refresh = vi.fn(async (): Promise<Outcome<Credentials>> => ({ ok: true, value: renewed }));
    const { clock, session } = setUp({ auth: { refresh } });
    clock.advance(3_600_000);
    await session.close();
    expect(await session.context('v2')).toMatchObject({ error: { code: 'aborted' } });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('remembers the last quota of each kind that the CRM told', async () => {
    const { session } = setUp();
    const ctx = await session.context('v2');
    if (!ctx.ok) throw new Error('no context');
    const tell = (rule: 'rate' | 'daily_quota', remaining: number) =>
      ctx.value.http.json(request(), Any, () => ({ kind: 'ok', quota: { rule, remaining } }));
    await tell('rate', 9);
    await tell('daily_quota', 500);
    await tell('rate', 8);
    expect(session.quotas()).toEqual([
      { rule: 'rate', remaining: 8 },
      { rule: 'daily_quota', remaining: 500 },
    ]);
  });

  it('finds only the versions the connector has', () => {
    const { session } = setUp();
    expect(session.version('v1')).toBeDefined();
    expect(session.version('v9')).toBeUndefined();
    expect(session.version('toString')).toBeUndefined();
  });

  it('ends what is in flight when it is closed, and opens nothing after', async () => {
    let arrived: () => void = () => undefined;
    const sending = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const { session, web } = setUp({
      answer: () => {
        arrived();
        return 'never';
      },
    });
    const ctx = await session.context('v2');
    if (!ctx.ok) throw new Error('no context');
    const call = ctx.value.http.json(request(), Any, () => ({ kind: 'ok' }));
    await sending;
    await session.close();
    expect(await call).toMatchObject({ error: { code: 'aborted' } });
    expect(await session.context('v2')).toMatchObject({ error: { code: 'aborted' } });
    expect(web.sent).toHaveLength(1);
  });

  it('waits for a refresh to be saved before it is closed, and its call ends', async () => {
    let finish: (outcome: Outcome<Credentials>) => void = () => undefined;
    let begin: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      begin = resolve;
    });
    const refresh = () =>
      new Promise<Outcome<Credentials>>((resolve) => {
        finish = resolve;
        begin();
      });
    const { clock, session, store } = setUp({ auth: { refresh } });
    clock.advance(3_600_000);
    const call = session.context('v2');
    await started;
    let closed = false;
    const closing = session.close().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    finish({ ok: true, value: renewed });
    await closing;
    expect(openConnection(store.saved(), oauthConnection().connectorId)).toMatchObject({ value: { revision: 1 } });
    expect(await call).toMatchObject({ error: { code: 'aborted' } });
  });
});
