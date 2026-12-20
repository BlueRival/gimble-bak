import { FieldDefinition } from 'gimble';
import { type CallContext, type Connector, SignedIn } from 'gimble/connector';
import { describe, expect, test } from 'vitest';
import { runConnectorContract } from '../../src/contract.js';
import type { Fixtures, VersionFixtures } from '../../src/fixtures.js';
import {
  apiKeyConnector, company, getFixture as get, httpConnector, httpFixtures, setup, source,
} from '../http-connector.js';
import { companies, failed } from '../mock-connector.js';

const gone = { ok: false, code: 'not_found', retryable: false } as const;
const tierJson = {
  objectType: 'company', key: 'tier', label: 'Tier', type: 'text', custom: true, required: false, readOnly: false,
};
const tier = FieldDefinition.parse(tierJson);

const versionOf = (changes: Partial<VersionFixtures>): Fixtures => {
  const { v1 } = httpFixtures;
  return v1 === undefined ? {} : { v1: { ...v1, ...changes } };
};

/** The failing entries of checks 1 and 2, as check and message. */
async function faults(fixtures: Fixtures, connector: Connector = httpConnector()) {
  const report = await runConnectorContract({ connector, options: {}, fixtures });
  return report
    .filter((entry) => (entry.check === 'read' || entry.check === 'errors') && !entry.passed)
    .map((entry) => [entry.check, entry.passed ? '' : entry.message]);
}

describe('checks read and errors', () => {
  test('pass for a success, an error, a fields and a settings fixture that the connector meets', async () => {
    const fixtures = versionOf({
      calls: { company: { get: get([company]), gone: get([{ status: 404, body: {} }], gone) } },
      fields: { company: { source, responses: [{ status: 200, body: [tierJson] }], definitions: [tier] } },
      settings: { source, responses: [{ status: 200, body: { timeZone: 'UTC' } }], settings: { timeZone: 'UTC' } },
    });
    const report = await runConnectorContract({ connector: httpConnector(), options: {}, fixtures });
    expect(report.filter(({ check }) => check === 'read' || check === 'errors')).toEqual([
      { check: 'read', passed: true },
      { check: 'errors', passed: true },
    ]);
  });

  test('fail a success fixture whose call returns an error, with the code and message', async () => {
    expect(await faults(versionOf({ calls: { company: { get: get([{ status: 404, body: {} }]) } } }))).toEqual([
      [
        'read',
        'Version "v1", company case "get": it should succeed and returned not_found ("The CRM refused the request.").',
      ],
    ]);
  });

  test('fail an error fixture whose code or retryable differs', async () => {
    const wrong = get([{ status: 404, body: {} }], { ok: false, code: 'not_found', retryable: true });
    expect(await faults(versionOf({ calls: { company: { get: wrong } } }))).toEqual([
      [
        'errors',
        'Version "v1", company case "get": it should return not_found with retryable true and returned ' +
          'not_found ("The CRM refused the request.") with retryable false.',
      ],
    ]);
  });

  test('fail an error fixture whose call succeeds', async () => {
    const wrong = get([company], { ok: false, code: 'not_found', retryable: false });
    expect(await faults(versionOf({ calls: { company: { get: wrong } } }))).toEqual([
      ['errors', 'Version "v1", company case "get": it should return not_found and succeeded.'],
    ]);
  });

  test('send the last response again, so the retries of a rate limit end with it', async () => {
    const limited = get([{ status: 429, body: {} }], { ok: false, code: 'rate_limited', retryable: true });
    expect(await faults(versionOf({ calls: { company: { get: limited } } }))).toEqual([]);
  });

  test('name the missing file when no fixture answers a request', async () => {
    expect(await faults({ v1: { calls: { company: { get: get([company]) } }, fields: {} } })).toEqual([
      ['read', 'Version "v1", company case "get": No fixture answers the requests for v1/setup.json.'],
    ]);
    const definitions = async ({ fields }: CallContext) => {
      const read = await fields.definitions('company');
      return read.ok ? failed() : read;
    };
    const reader = httpConnector({ objects: { company: { ...companies(), get: definitions } } });
    expect((await faults(httpFixtures, reader)).map(([, text]) => text)).toEqual([
      'Version "v1", company case "get": No fixture answers the requests for v1/fields/company.json.',
    ]);
  });

  test('fail a call fixture whose input does not fit its operation', async () => {
    const [message] = (await faults(versionOf({ calls: { company: { get: { ...get([company]), input: {} } } } })))
      .map(([, text]) => text);
    expect(message).toMatch(/^Version "v1", company case "get": its input does not fit the operation: .*id/s);
  });

  test('fail a fields fixture whose definitions differ from what the connector gives', async () => {
    const fields = { company: { source, responses: [{ status: 200, body: [] }], definitions: [tier] } };
    expect(await faults(versionOf({ fields }))).toEqual([
      ['read', 'Version "v1", v1/fields/company.json: they differ from the fixture.'],
    ]);
  });

  test('read the settings through the first call fixture, and fail settings that differ or fail', async () => {
    const settings = { source, responses: [{ status: 200, body: {} }], settings: { timeZone: 'UTC' } };
    expect(await faults(versionOf({ settings }))).toEqual([
      ['read', 'Version "v1", v1/settings.json: they differ from the fixture.'],
    ]);
    const refused = { ...settings, responses: [{ status: 500, body: {} }] };
    expect(await faults(versionOf({ settings: refused }))).toEqual([
      ['read', 'Version "v1", v1/settings.json: reading them returned unavailable ("The CRM refused the request.").'],
    ]);
  });

  test('answer the requests of an API key check and of a token refresh from the setup fixture', async () => {
    const keyed = { ...setup, responses: [{ status: 200, body: {} }] };
    expect(await faults(versionOf({ setup: keyed }), apiKeyConnector())).toEqual([]);
    let refreshes = 0;
    const base = httpConnector();
    const expiring: Connector = {
      ...base,
      configure: (options) => {
        const configured = base.configure(options);
        const { exchange, refresh } = configured.auth;
        if (exchange === undefined || refresh === undefined) throw new Error('The mock signs in with OAuth.');
        return {
          ...configured,
          auth: {
            ...configured.auth,
            exchange: async (ctx, input) => {
              const signed = await exchange(ctx, input);
              if (!signed.ok) return signed;
              const credentials = { ...signed.value.credentials, accessTokenExpiresAt: '2025-01-01T00:00:00Z' };
              return { ok: true, value: SignedIn.parse({ ...signed.value, credentials }) };
            },
            refresh: (ctx, credentials) => {
              refreshes += 1;
              return refresh(ctx, credentials);
            },
          },
        };
      },
    };
    expect(await faults(httpFixtures, expiring)).toEqual([]);
    expect(refreshes).toBe(1);
  });

  test('fail settings with no call fixture to run on, or whose call never reaches its handler', async () => {
    const settings = { source, responses: [{ status: 200, body: {} }], settings: {} };
    expect(await faults(versionOf({ calls: {}, settings }))).toEqual([
      ['read', 'Version "v1", v1/settings.json: it needs a call fixture to run on.'],
    ]);
    const unsupported = httpConnector({ features: {} });
    expect((await faults(versionOf({ settings }), unsupported)).map(([, text]) => text)).toContain(
      'Version "v1", v1/settings.json: the call did not reach its handler, so nothing read them.',
    );
  });
});
