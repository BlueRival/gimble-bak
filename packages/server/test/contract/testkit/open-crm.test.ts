import { Credentials, SignedIn } from '@gimble/server/connector';
import { SetupStep } from '@gimble/server';
import type { ConfiguredConnector, Connector, ConnectorManifest, FieldsContext } from '@gimble/server/connector';
import { describe, expect, test } from 'vitest';
import type { SetupFixture } from '../../../src/testkit/fixtures.js';
import { answersOf, openCrm } from '../../../src/testkit/open-crm.js';
import { replayClock } from '../../../src/testkit/replay-clock.js';
import { apply, companyFeatures, mockConnector, mockVersion } from '../../testkit/mock-connector.js';

const tenants = [
  { tenantId: 't-1', attributes: {} },
  { tenantId: 't-2', attributes: {} },
];
const signedIn = (expiresAt?: string, count = 1) =>
  SignedIn.parse({
    credentials: {
      kind: 'oauth',
      accessToken: 'a-1',
      refreshToken: 'r-1',
      attributes: {},
      ...(expiresAt === undefined ? {} : { accessTokenExpiresAt: expiresAt }),
    },
    tenants: tenants.slice(0, count),
  });
const region = { key: 'region', label: 'Region', type: 'text', required: false } as const;

/** What the mock connector saw: the setup answers, the tenant it read fields for, and its refreshes. */
interface Seen {
  readonly answers: Readonly<Record<string, string>>[];
  readonly tenants: string[];
  refreshes: number;
}
const seen = (): Seen => ({ answers: [], tenants: [], refreshes: 0 });

interface Parts {
  readonly signIn?: SignedIn;
  readonly plan?: ConfiguredConnector['setup']['plan'];
  readonly manifest?: Partial<ConnectorManifest>;
}

function connectorFor(log: Seen, { signIn = signedIn(), plan, manifest = {} }: Parts) {
  const list = async ({ tenant }: FieldsContext) => {
    log.tenants.push(tenant.tenantId);
    return { ok: true as const, value: { items: [] } };
  };
  return mockConnector({
    manifest,
    setup: {
      inputs: () => [region],
      plan:
        plan ??
        ((values) => {
          log.answers.push(values);
          return { ok: true, value: { kind: 'authorization_code', attributes: {} } };
        }),
    },
    auth: {
      apply,
      authorizationUrl: () => 'https://example.com/sign-in',
      exchange: async () => ({ ok: true, value: signIn }),
      refresh: async () => {
        log.refreshes += 1;
        return { ok: true, value: Credentials.parse({ kind: 'oauth', accessToken: 'a-2', attributes: {} }) };
      },
    },
    versions: {
      v1: mockVersion({
        features: { company: companyFeatures() },
        fields: { list, settings: async () => ({ ok: true, value: {} }) },
      }),
    },
  });
}

const setup = (changes: Partial<SetupFixture> = {}): SetupFixture => ({ source: 'test', responses: [], ...changes });
const open = (connector: Connector, fixture = setup(), version = 'v1') =>
  openCrm({
    connector,
    options: {},
    version,
    setup: fixture,
    fetch: () => Promise.reject(new Error('No request is expected.')),
    clock: replayClock(() => false),
  });

describe('openCrm', () => {
  test('answers the setup form with the fixture inputs', async () => {
    const log = seen();
    expect(await open(connectorFor(log, {}), setup({ inputs: { region: 'eu' } }))).toMatchObject({ ok: true });
    expect(log.answers).toEqual([{ region: 'eu' }]);
  });

  test('chooses the first tenant when the fixture names none, and the named one otherwise', async () => {
    const log = seen();
    const parts = { signIn: signedIn(undefined, 2), manifest: { tenancy: 'many_per_grant' as const } };
    for (const account of [undefined, 't-2']) {
      const opened = await open(connectorFor(log, parts), setup(account === undefined ? {} : { account }));
      if (!opened.ok) throw new Error(opened.message);
      await opened.crm.fields.list('company');
    }
    expect(log.tenants).toEqual(['t-1', 't-2']);
  });

  test('fails a setup whose account is not one of the tenants', async () => {
    const parts = { signIn: signedIn(undefined, 2), manifest: { tenancy: 'many_per_grant' as const } };
    expect(await open(connectorFor(seen(), parts), setup({ account: 't-9' }))).toEqual({
      ok: false,
      message: 'The setup failed: Some of the input is not valid. The issues name it.',
    });
  });

  test('fails a version the connector does not have', async () => {
    expect(await open(connectorFor(seen(), {}), setup(), 'v9')).toEqual({
      ok: false,
      message:
        'Version "v9" could not be opened: The connector does not have this version. Choose one it has with change().',
    });
  });

  test('keeps the refreshed credentials of the connection', async () => {
    const log = seen();
    const signIn = signedIn('2025-01-01T00:00:00Z');
    const opened = await open(connectorFor(log, { signIn }));
    if (!opened.ok) throw new Error(opened.message);
    await opened.crm.fields.list('company');
    await opened.crm.fields.list('company');
    expect(log.refreshes).toBe(1);
  });

  test('answers an account choice that offers no tenant with an empty value', () => {
    const field = { key: 'account', label: 'Account', type: 'choice', required: true };
    const step = SetupStep.parse({ kind: 'form', setupId: 's'.repeat(22), setup: 'saved', fields: [field] });
    if (step.kind === 'ready') throw new Error('A form is expected.');
    expect(answersOf(step)).toEqual({ account: '' });
  });
});
