import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ConnectorAuth, ConnectorManifest, ConnectorSetup } from '../../../src/contract/connector.js';
import { fail } from '../../../src/contract/outcome.js';
import type { SignedIn } from '../../../src/model/connection.js';
import { ConnectorId, TenantId } from '../../../src/model/primitives.js';
import type { Result } from '../../../src/model/result.js';
import type { InputField, SetupStep } from '../../../src/model/setup.js';
import { openConnection, saveConnection } from '../../../src/runtime/saved.js';
import { continueSetup, startSetup } from '../../../src/runtime/setup.js';
import { oauthConnection } from '../../samples/connections.js';
import { fakeClock } from '../../support/fake-clock.js';
import { mockConnector, mockVersion } from '../../support/mock-connector.js';

const returnUrl = 'https://app.example.com/return';
const { credentials } = oauthConnection();
const tenant = (id: string) => ({ tenantId: TenantId.parse(id), name: `Account ${id}`, attributes: {} });
const domain: InputField = { key: 'domain', label: 'Domain', type: 'text', required: true };
const region: InputField = {
  key: 'region',
  label: 'Region',
  type: 'choice',
  required: false,
  options: [{ value: 'eu', label: 'Europe' }],
};

interface Parts {
  readonly tenants?: readonly string[];
  readonly setup?: Partial<ConnectorSetup>;
  readonly auth?: Partial<ConnectorAuth>;
  readonly manifest?: Partial<ConnectorManifest>;
  readonly newest?: string;
}

/** An application that sets up connections to the invented vendor. */
function setUp({ tenants = ['t-1'], setup, auth, manifest = {}, newest = 'v2' }: Parts = {}) {
  const signedIn: SignedIn = { credentials, tenants: tenants.map(tenant) };
  const exchange = vi.fn<NonNullable<ConnectorAuth['exchange']>>(async () => ({ ok: true, value: signedIn }));
  const authorizationUrl = vi.fn<NonNullable<ConnectorAuth['authorizationUrl']>>(
    ({ state }) => `https://login.example.com/?state=${state}`,
  );
  const { setup: ownSetup, auth: ownAuth } = mockConnector().configure({});
  const connector = mockConnector({
    manifest,
    versions: { v2: mockVersion(), [newest]: mockVersion() },
    defaultVersion: newest,
    setup: { ...ownSetup, ...setup },
    auth: { ...ownAuth, authorizationUrl, exchange, ...auth },
  });
  const clock = fakeClock();
  const onDiagnostic = vi.fn();
  const target = { connector, options: {}, clock, hooks: { onDiagnostic } };
  return {
    clock,
    exchange,
    authorizationUrl,
    onDiagnostic,
    start: (changes: object = {}) => startSetup({ ...target, returnUrl, ...changes }),
    next: (step: Result<SetupStep>, input: Readonly<Record<string, string>>) =>
      continueSetup({ ...target, setup: pending(step).setup, input }),
  };
}

function pending(step: Result<SetupStep>) {
  if (!step.ok || step.value.kind === 'ready') throw new Error(`There is no next step: ${JSON.stringify(step)}`);
  return step.value;
}

const stateOf = (step: Result<SetupStep>) => ({ state: pending(step).setupId, code: 'code-1' });

/** What is inside the connection of the last step. */
function connectionOf(step: Result<SetupStep>) {
  if (!step.ok || step.value.kind !== 'ready') throw new Error(`The setup is not ready: ${JSON.stringify(step)}`);
  const opened = openConnection(step.value.connection, ConnectorId.parse('acme-crm'));
  return opened.ok ? opened.value : undefined;
}

describe('a setup', () => {
  it('goes from a form through a sign-in and a choice of account to one connection', async () => {
    const plan = vi.fn<ConnectorSetup['plan']>(() => ({
      ok: true,
      value: { kind: 'authorization_code', attributes: { host: 'example' } },
    }));
    const app = setUp({ tenants: ['t-1', 't-2'], setup: { inputs: () => [domain, region], plan } });
    const asked = await app.start();
    expect(asked).toMatchObject({ ok: true, value: { kind: 'form', fields: [domain, region] } });
    const sent = await app.next(asked, { domain: 'example', region: '', other: 'x' });
    expect(plan).toHaveBeenCalledWith({ domain: 'example' });
    expect(sent).toMatchObject({ value: { kind: 'redirect', url: expect.stringContaining(stateOf(sent).state) } });
    const choice = await app.next(sent, stateOf(sent));
    expect(app.exchange.mock.calls[0]?.[1].attributes).toEqual({ host: 'example' });
    const options = [
      { value: 't-1', label: 'Account t-1' },
      { value: 't-2', label: 'Account t-2' },
    ];
    expect(choice).toMatchObject({ value: { kind: 'form', fields: [{ key: 'account', type: 'choice', options }] } });
    expect(await app.next(choice, { account: 't-3' })).toMatchObject({ error: { issues: [{ path: 'account' }] } });
    const connection = connectionOf(await app.next(choice, { account: 't-2' }));
    expect(connection).toMatchObject({ connectorVersion: 'v2', tenant: tenant('t-2'), credentials, revision: 0 });
  });

  it('gives the exchange what belongs to the redirect, with PKCE', async () => {
    const app = setUp();
    const sent = await app.start();
    const params = stateOf(sent);
    expect(connectionOf(await app.next(sent, params))).toMatchObject({ tenant: { tenantId: 't-1' } });
    const { pkceVerifier = '', ...input } = app.exchange.mock.calls[0]?.[1] ?? {};
    expect(input).toEqual({ redirectUri: returnUrl, callbackParams: params, attributes: {} });
    const pkceChallenge = createHash('sha256').update(pkceVerifier).digest('base64url');
    expect(pkceVerifier).toHaveLength(43);
    expect(app.authorizationUrl).toHaveBeenCalledWith({
      redirectUri: returnUrl,
      state: params.state,
      pkceChallenge,
      attributes: {},
    });
  });

  it('leaves PKCE out when the connector does not use it', async () => {
    const app = setUp({ manifest: { pkce: false } });
    const sent = await app.start();
    await app.next(sent, stateOf(sent));
    expect(app.authorizationUrl.mock.calls[0]?.[0]).not.toHaveProperty('pkceChallenge');
    expect(app.exchange.mock.calls[0]?.[1]).not.toHaveProperty('pkceVerifier');
  });

  it('checks an API key and is ready without a redirect', async () => {
    const key: InputField = { key: 'key', label: 'API key', type: 'secret', required: true };
    const plan: ConnectorSetup['plan'] = ({ key: apiKey = '' }) => ({
      ok: true,
      value: { kind: 'api_key', apiKey, attributes: {} },
    });
    const verifyApiKey: ConnectorAuth['verifyApiKey'] = async (_ctx, { apiKey, attributes }) =>
      apiKey === 'good'
        ? { ok: true, value: { credentials: { kind: 'api_key', apiKey, attributes }, tenants: [tenant('t-1')] } }
        : fail('permission_denied', 'The key was refused.');
    const app = setUp({ setup: { inputs: () => [key], plan }, auth: { verifyApiKey } });
    const asked = await app.start();
    expect(await app.next(asked, { key: 'bad' })).toMatchObject({ error: { code: 'permission_denied' } });
    const connection = connectionOf(await app.next(asked, { key: 'good' }));
    expect(connection?.credentials).toEqual({ kind: 'api_key', apiKey: 'good', attributes: {} });
  });

  it('names the answer that is wrong and can still be used', async () => {
    const app = setUp({ setup: { inputs: () => [domain, region] } });
    const asked = await app.start();
    const wrong = await app.next(asked, { region: 'mars' });
    const issues = [{ path: 'domain' }, { path: 'region' }];
    expect(wrong).toMatchObject({ error: { code: 'validation_failed', operation: 'continueSetup', issues } });
    expect(await app.next(asked, { domain: 'example' })).toMatchObject({ value: { kind: 'redirect' } });
  });

  it('passes on what the connector says about an answer, and refuses answers that are not text', async () => {
    const issues = [{ path: 'domain', message: 'This domain does not exist.' }];
    const plan = () => fail('validation_failed', 'The domain is wrong.', { issues });
    const app = setUp({ setup: { inputs: () => [domain], plan } });
    const asked = await app.start();
    expect(await app.next(asked, { domain: 'x' })).toMatchObject({ error: { code: 'validation_failed', issues } });
    const list = await app.next(asked, JSON.parse('{ "domain": ["a", "b"] }'));
    expect(list).toMatchObject({ error: { code: 'validation_failed', issues: [{ path: 'domain' }] } });
  });

  it('refuses a browser from another setup and an expired setup without asking the CRM', async () => {
    const app = setUp();
    const sent = await app.start();
    const other = await app.start();
    expect(await app.next(sent, stateOf(other))).toMatchObject({ error: { code: 'validation_failed' } });
    expect(await app.next(sent, { code: 'code-1' })).toMatchObject({ error: { code: 'validation_failed' } });
    app.clock.advance(30 * 60_000);
    expect(await app.next(sent, stateOf(sent))).toMatchObject({ error: { code: 'not_found' } });
    expect(app.exchange).not.toHaveBeenCalled();
  });

  it('is usable until just before it expires', async () => {
    const app = setUp();
    const sent = await app.start();
    app.clock.advance(30 * 60_000 - 1);
    expect(await app.next(sent, stateOf(sent))).toMatchObject({ value: { kind: 'ready' } });
  });

  it('is denied when the user cancels or reaches no account', async () => {
    const app = setUp({ tenants: [] });
    const sent = await app.start();
    const back = { ...stateOf(sent), error: 'access_denied', error_description: 'No.' };
    expect(await app.next(sent, back)).toMatchObject({ error: { code: 'permission_denied' } });
    expect(app.exchange).not.toHaveBeenCalled();
    const said = { vendorCode: 'access_denied', vendorMessage: 'No.' };
    expect(app.onDiagnostic).toHaveBeenCalledWith(expect.objectContaining(said));
    expect(await app.next(sent, stateOf(sent))).toMatchObject({ error: { code: 'permission_denied' } });
  });

  it('refuses a return URL or a saved value that is not valid', async () => {
    const app = setUp();
    const wrongUrl = { code: 'validation_failed', operation: 'startSetup', issues: [{ path: 'returnUrl' }] };
    expect(await app.start({ returnUrl: '/return' })).toMatchObject({ error: wrongUrl });
    expect(await app.start({ connection: 'abc' })).toMatchObject({ error: { code: 'validation_failed' } });
    const cut = { ok: true, value: { ...pending(await app.start()), setup: 'abc' } };
    const broken = await app.next(JSON.parse(JSON.stringify(cut)), {});
    expect(broken).toMatchObject({ error: { code: 'validation_failed' } });
  });

  it('does not pass on a sign-in that breaks the model', async () => {
    const exchange = async () => ({ ok: true, value: JSON.parse('{ "tenants": [] }') }) as const;
    const app = setUp({ auth: { exchange } });
    const sent = await app.start();
    expect(await app.next(sent, stateOf(sent))).toMatchObject({ error: { code: 'response_invalid' } });
  });
});

describe('a setup for a connection that exists', () => {
  const limitsOverride = [{ kind: 'rate', scope: 'tenant', limit: 5, windowMs: 1000 }];
  const again = async (tenants: readonly string[], changes: object = {}) => {
    const app = setUp({ tenants, newest: 'v3' });
    const old = oauthConnection({ limitsOverride, revision: 7, ...changes });
    const sent = await app.start({ connection: saveConnection(old) });
    return { old, last: await app.next(sent, stateOf(sent)) };
  };

  it('keeps the account, the version and the limits, with a new grant', async () => {
    const { old, last } = await again(['t-2', 't-1']);
    const connection = connectionOf(last);
    expect(connection).toMatchObject({ tenant: tenant('t-1'), connectorVersion: 'v2', limitsOverride, revision: 0 });
    expect(connection?.authorizationId).not.toBe(old.authorizationId);
  });

  it('refuses another account', async () => {
    const { last } = await again(['t-2', 't-3']);
    expect(last).toMatchObject({ ok: false, error: { code: 'validation_failed' } });
  });

  it('moves to the default version when the old one is gone', async () => {
    const { last } = await again(['t-1'], { connectorVersion: 'v1' });
    expect(connectionOf(last)).toMatchObject({ connectorVersion: 'v3', limitsOverride });
  });
});
