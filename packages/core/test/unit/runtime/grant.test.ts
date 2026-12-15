import { describe, expect, test } from 'vitest';
import { fail, type Outcome } from '../../../src/contract/outcome.js';
import type { ConnectionData, Credentials } from '../../../src/model/connection.js';
import { createGrant, type Grant } from '../../../src/runtime/grant.js';
import { openConnection, saveConnection } from '../../../src/runtime/saved.js';
import { keyConnection, oauthConnection } from '../../samples/connections.js';
import { fakeClock } from '../../support/fake-clock.js';
import { mockStore } from '../../support/mock-store.js';

type Refresh = (credentials: Credentials, signal: AbortSignal) => Promise<Outcome<Credentials>>;

/** A CRM that hands out access-1, access-2 and so on, and knows which refresh tokens it was sent. */
function mockVendor(clock = fakeClock()) {
  const sent: (string | undefined)[] = [];
  const refresh: Refresh = async (credentials) => {
    if (credentials.kind !== 'oauth') throw new Error('An API key was refreshed');
    sent.push(credentials.refreshToken);
    const number = sent.length;
    const expiresAt = new Date(clock.now() + 3_600_000).toISOString();
    const { credentials: issued } = oauthConnection({
      credentials: {
        kind: 'oauth',
        accessToken: `access-${number}`,
        accessTokenExpiresAt: expiresAt,
        refreshToken: `refresh-${number}`,
        attributes: {},
      },
    });
    return { ok: true, value: issued };
  };
  return { sent, refresh };
}

const expired = {
  credentials: {
    kind: 'oauth',
    accessToken: 'access-0',
    accessTokenExpiresAt: '2026-01-01T00:01:59Z',
    refreshToken: 'refresh-0',
    attributes: {},
  },
};

function setUp(connection: ConnectionData = oauthConnection(expired), answer?: Refresh) {
  const clock = fakeClock();
  const vendor = mockVendor(clock);
  const store = mockStore(saveConnection(connection));
  const open = (from = connection): Grant =>
    createGrant({ clock, connection: from, update: store.update, refresh: answer ?? vendor.refresh });
  return { clock, sent: vendor.sent, store, open, grant: open() };
}

const inStore = (saved: string) => {
  const opened = openConnection(saved, oauthConnection().connectorId);
  if (!opened.ok) throw new Error('The saved value is broken');
  return opened.value;
};
const issued = (accessToken: string) => ({ ok: true, value: { accessToken } });

describe('a token that is not valid for long enough', () => {
  test('two calls at once cause one refresh, and both get the new token after it is saved', async () => {
    const { grant, sent, store } = setUp();

    const answers = await Promise.all([grant.current(), grant.current()]);

    expect(answers).toMatchObject([issued('access-1'), issued('access-1')]);
    expect(sent).toEqual(['refresh-0']);
    expect(inStore(store.saved())).toMatchObject({ revision: 1, credentials: { refreshToken: 'refresh-1' } });
  });

  test('two handles with the same saved value cause one refresh', async () => {
    const { open, sent } = setUp();

    const answers = await Promise.all([open().current(), open().current()]);

    expect(answers).toMatchObject([issued('access-1'), issued('access-1')]);
    expect(sent).toHaveLength(1);
  });

  test('a token that stays valid is used without asking anyone', async () => {
    const { grant, sent, store } = setUp(oauthConnection());

    expect(await grant.current()).toMatchObject(issued('access-0'));
    expect([sent.length, store.updates()]).toEqual([0, 0]);
  });

  test('a token without an expiry time is refreshed only after it is refused', async () => {
    const { accessTokenExpiresAt: _, ...credentials } = expired.credentials;
    const connection = oauthConnection({ credentials });
    const { grant, sent } = setUp(connection);

    expect(await grant.current()).toMatchObject(issued('access-0'));
    expect(await grant.renew(connection.credentials)).toMatchObject(issued('access-1'));
    expect(sent).toHaveLength(1);
  });

  test('the old refresh token stays when the CRM sends no new one', async () => {
    const accessToken = 'access-1';
    const value = { kind: 'oauth', accessToken, attributes: {} } as const;
    const { grant, store } = setUp(undefined, async () => ({ ok: true, value }));

    await grant.current();

    expect(inStore(store.saved()).credentials).toMatchObject({ accessToken, refreshToken: 'refresh-0' });
  });

  test('a new refresh token does not take over when the old one ends', async () => {
    const credentials = { ...expired.credentials, refreshTokenExpiresAt: '2026-02-01T00:00:00Z' };
    const { grant, store } = setUp(oauthConnection({ credentials }));

    await grant.current();

    expect(inStore(store.saved()).credentials).not.toHaveProperty('refreshTokenExpiresAt');
  });

  test('a new token that lives shorter than the margin is still refreshed once', async () => {
    const credentials = { ...expired.credentials, accessTokenExpiresAt: '2026-01-01T00:01:00Z' };
    const short = oauthConnection({ credentials: { ...credentials, accessToken: 'access-1' } }).credentials;
    let asked = 0;
    const { grant, store } = setUp(oauthConnection({ credentials }), async () => {
      asked += 1;
      return { ok: true, value: short };
    });
    store.runWork(2);

    expect(await Promise.all([grant.current(), grant.current()])).toHaveLength(2);
    expect(asked).toBe(1);
  });
});

describe('a refused token', () => {
  test('calls that had the same token refused share one refresh', async () => {
    const connection = oauthConnection();
    const { grant, sent } = setUp(connection);

    const first = await grant.renew(connection.credentials);
    const late = await grant.renew(connection.credentials);

    expect([first, late]).toMatchObject([issued('access-1'), issued('access-1')]);
    expect(sent).toHaveLength(1);
  });

  test('a refused API key is never refreshed, and later calls fail at once', async () => {
    const connection = keyConnection();
    const { grant, sent, store } = setUp(connection);

    expect(await grant.current()).toMatchObject({ ok: true, value: { apiKey: 'key-1' } });
    expect(await grant.renew(connection.credentials)).toMatchObject({ error: { code: 'auth_required' } });
    expect(await grant.current()).toMatchObject({ error: { code: 'auth_required' } });
    expect([sent.length, store.updates()]).toEqual([0, 0]);
  });
});

describe('what the store holds', () => {
  test('a newer sign-in wins, and a lower revision never does', async () => {
    const { grant, store, sent } = setUp(oauthConnection({ ...expired, revision: 4 }));
    store.replace(saveConnection(oauthConnection({ revision: 3 })));
    expect(await grant.current()).toMatchObject(issued('access-1'));
    expect(inStore(store.saved()).revision).toBe(5);

    const again = oauthConnection({ authorizationId: 'authorization-number-0002' });
    store.replace(saveConnection(again));
    const renewed = await grant.renew(inStore(store.saved()).credentials);

    // access-1 was not refused, so the handle goes on with it until it has to look.
    expect(renewed).toMatchObject(issued('access-1'));
    const held = renewed.ok ? renewed.value : again.credentials;
    expect(await grant.renew(held)).toMatchObject(issued('access-0'));
    expect(sent).toHaveLength(1);
  });

  test('a version and limits that the operator changed stay', async () => {
    const { grant, store } = setUp();
    const limitsOverride = [{ kind: 'concurrency', scope: 'tenant', limit: 2 }];
    store.replace(saveConnection(oauthConnection({ ...expired, connectorVersion: 'v3', limitsOverride })));

    await grant.current();

    expect(inStore(store.saved())).toMatchObject({ connectorVersion: 'v3', limitsOverride, revision: 1 });
  });

  test.each([
    ['another account', saveConnection(oauthConnection({ tenant: { tenantId: 't-2', attributes: {} } }))],
    ['a broken value', 'broken'],
  ])('%s is refused and stays as it is', async (_, value) => {
    const { grant, store, sent } = setUp();
    store.replace(value);

    expect(await grant.current()).toMatchObject({ error: { code: 'validation_failed' } });
    expect(store.saved()).toBe(value);
    expect(sent).toHaveLength(0);
  });
});

describe('a save that goes wrong', () => {
  test('the token of a failed save is saved by the next call, without a second refresh', async () => {
    const { grant, store, sent } = setUp();
    store.failNextSave();

    expect(await grant.current()).toMatchObject({ error: { code: 'unavailable', retryable: true } });
    expect(inStore(store.saved()).revision).toBe(0);
    store.replace(saveConnection(oauthConnection({ ...expired, connectorVersion: 'v3' })));
    expect(await grant.current()).toMatchObject(issued('access-1'));

    const credentials = { accessToken: 'access-1' };
    expect(inStore(store.saved())).toMatchObject({ connectorVersion: 'v3', revision: 1, credentials });
    expect(sent).toHaveLength(1);
  });

  test('a token that waits to be saved outlives a saved value that cannot be read', async () => {
    const { grant, store } = setUp();
    const before = store.saved();
    store.failNextSave();
    await grant.current();
    store.replace('broken');
    await grant.current();
    store.replace(before);

    await grant.current();

    expect(inStore(store.saved()).revision).toBe(1);
  });

  test('a token that another process saved later wins over one that was never saved', async () => {
    const { grant, store } = setUp();
    store.failNextSave();
    await grant.current();
    const credentials = { ...oauthConnection().credentials, accessToken: 'access-of-the-other' };
    store.replace(saveConnection(oauthConnection({ revision: 1, credentials })));

    expect(await grant.current()).toMatchObject(issued('access-of-the-other'));
  });

  test('an update that runs its work twice causes one refresh', async () => {
    const { grant, store, sent } = setUp();
    store.runWork(2);

    expect(await grant.current()).toMatchObject(issued('access-1'));
    expect(inStore(store.saved()).revision).toBe(1);
    expect(sent).toHaveLength(1);
  });

  test('an update that never runs its work is a failure, not a token', async () => {
    const connection = oauthConnection(expired);
    const update = async () => 'nothing';
    const grant = createGrant({ clock: fakeClock(), connection, update, refresh: mockVendor().refresh });

    expect(await grant.current()).toMatchObject({ error: { code: 'unavailable' } });
  });
});

describe('a refresh that fails', () => {
  test('a connector that throws is a bug in Trailboss, and the saved value stays', async () => {
    const { grant, store } = setUp(undefined, () => Promise.reject(new TypeError('Boom')));
    const before = store.saved();

    expect(await grant.current()).toMatchObject({ error: { code: 'internal' }, diagnostic: { message: 'Boom' } });
    expect(store.saved()).toBe(before);
  });

  test('an invalid grant is final, and each later call is a failure of its own', async () => {
    const refusal = fail('auth_required', 'The sign-in has ended.', { reference: 'reference-1' });
    let asked = 0;
    const { grant, store } = setUp(undefined, async () => {
      asked += 1;
      return refusal;
    });
    const before = store.saved();

    expect(await grant.current()).toEqual(refusal);
    expect(await grant.current()).toEqual(fail('auth_required', 'The sign-in has ended.'));
    expect([asked, store.saved()]).toEqual([1, before]);
  });

  test('any other failure is shared by the calls that waited, and the next call tries again', async () => {
    const answers: Outcome<Credentials>[] = [
      fail('unavailable', 'The CRM is down.', { retryable: true }),
      { ok: true, value: oauthConnection().credentials },
    ];
    const { grant } = setUp(undefined, async () => answers.shift() ?? fail('internal', 'Asked too often'));

    const failed = { error: { code: 'unavailable' } };
    expect(await Promise.all([grant.current(), grant.current()])).toMatchObject([failed, failed]);
    expect(await grant.current()).toMatchObject(issued('access-0'));
  });

  test('a refresh without an answer ends after 20 seconds', async () => {
    let stopped: AbortSignal | undefined;
    const { grant, clock } = setUp(undefined, (_, signal) => {
      stopped = signal;
      return new Promise(() => undefined);
    });

    const waiting = grant.current();
    await clock.whenSleeping(20_000);
    clock.advance(20_000);

    expect(await waiting).toMatchObject({ error: { code: 'timeout', retryable: true } });
    expect(stopped?.aborted).toBe(true);
  });

  test('settled waits until the new token is saved', async () => {
    const { grant, store } = setUp();

    void grant.current();
    await grant.settled();

    expect(inStore(store.saved()).revision).toBe(1);
  });
});
