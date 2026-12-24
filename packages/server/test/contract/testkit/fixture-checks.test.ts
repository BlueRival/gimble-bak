import { FieldDefinition, type Issue, type ListQuery } from '@gimble/server';
import { type CallContext, type Connector, type JsonObject, SignedIn } from '@gimble/server/connector';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { type CheckName, runConnectorContract } from '../../../src/testkit/contract.js';
import type { CallFixture, FixtureResponse, Fixtures, VersionFixtures } from '../../../src/testkit/fixtures.js';
import {
  apiKeyConnector,
  capabilities,
  classify,
  company,
  getFixture as get,
  httpConnector,
  httpFixtures,
  listCompanies,
  narrowingConnector,
  request,
  setup,
  source,
} from '../../testkit/http-connector.js';
import { companies, failed } from '../../testkit/mock-connector.js';

const Links = z.looseObject({ links: z.array(z.string()) });
const gone = { ok: false, code: 'not_found', retryable: false } as const;
const tierJson = {
  objectType: 'company',
  key: 'tier',
  label: 'Tier',
  type: 'text',
  custom: true,
  required: false,
  readOnly: false,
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
    const fixtures = versionOf({ calls: { company: { get: get([company]) } }, fields: {} });
    expect((await faults(fixtures, reader)).map(([, text]) => text)).toEqual([
      'Version "v1", company case "get": No fixture answers the requests for v1/fields/company.json.',
    ]);
  });

  test('fail a call fixture whose input does not fit its operation', async () => {
    const [message] = (await faults(versionOf({ calls: { company: { get: { ...get([company]), input: {} } } } }))).map(
      ([, text]) => text,
    );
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

  test('answer the requests of narrow from the capabilities fixture, and pass the capabilities it holds', async () => {
    expect(await faults(versionOf({ capabilities }), narrowingConnector())).toEqual([]);
  });

  test('fail a capabilities fixture whose capabilities differ, whose read fails, or that is missing', async () => {
    const file = 'Version "v1", v1/capabilities.json';
    const reliable = { ...capabilities, responses: [{ status: 200, body: { modifiedSince: 'reliable' } }] };
    expect(await faults(versionOf({ capabilities: reliable }), narrowingConnector())).toEqual([
      ['read', `${file}: they differ from the fixture.`],
    ]);
    const refused = { ...capabilities, responses: [{ status: 500, body: {} }] };
    expect(
      (await faults(versionOf({ capabilities: refused }), narrowingConnector())).map(([, text]) => text),
    ).toContain(`${file}: reading them returned unavailable ("The CRM refused the request.").`);
    expect((await faults(versionOf({}), narrowingConnector())).map(([, text]) => text)).toContain(
      'Version "v1", company case "get": No fixture answers the requests for v1/capabilities.json.',
    );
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
    expect(await faults(versionOf({ calls: { company: { get: get([company]) } } }), expiring)).toEqual([]);
    // One refresh on each connection: the call fixture's, the fields fixture's, and the ones checks hosts and client
    // open.
    expect(refreshes).toBe(4);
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

/** A company get whose errors say what the CRM answered, the fault that check vendor_leak finds. */
const telling = (say: (body: string) => Readonly<{ message: string; issues?: readonly Issue[] }>) =>
  httpConnector({
    objects: {
      company: {
        ...companies(),
        get: async ({ http }) => {
          const url = 'https://api.example.com/companies/c-1';
          const got = await http.text(
            { method: 'GET', url, operation: 'company.get', retrySafe: true, auth: 'grant' },
            ({ bodyText }) => ({ kind: 'error', error: { code: 'not_found', retryable: false, ...say(bodyText) } }),
          );
          return got.ok ? failed() : got;
        },
      },
    },
  });

/** The failing entries of `checks`, as check and message. */
async function faultsIn(checks: readonly CheckName[], fixtures: Fixtures, connector: Connector) {
  const report = await runConnectorContract({ connector, options: {}, fixtures });
  return report.flatMap((entry) =>
    checks.includes(entry.check) && !entry.passed ? [[entry.check, entry.message]] : [],
  );
}

const laterFaults = (fixtures: Fixtures, connector: Connector) =>
  faultsIn(['hosts', 'vendor_leak'], fixtures, connector);

describe('checks hosts and vendor_leak', () => {
  const gonePlace = 'Version "v1", company case "gone":';
  const missing = { status: 404, body: { error: 'RECORD_MISSING', detail: 'No company has this id.' } };
  const goneCase = (body: FixtureResponse = missing) => versionOf({ calls: { company: { gone: get([body], gone) } } });

  test('pass a connector whose requests stay on its hosts and whose errors say nothing of the CRM', async () => {
    const report = await runConnectorContract({ connector: httpConnector(), options: {}, fixtures: goneCase() });
    expect(report.filter(({ check }) => check === 'hosts' || check === 'vendor_leak')).toEqual([
      { check: 'hosts', passed: true },
      { check: 'vendor_leak', passed: true },
    ]);
  });

  test('fail hosts when a request to a host outside allowedHosts is sent', async () => {
    const open = httpConnector();
    const wide = { ...open, manifest: { ...open.manifest, allowedHosts: ['api.example.com', 'outside.invalid'] } };
    expect(await laterFaults(goneCase(), wide)).toEqual([
      [
        'hosts',
        'Version "v1", company case "gone": a request to outside.invalid was sent. ' +
          'Only the hosts in allowedHosts may be reached.',
      ],
    ]);
  });

  test('fail hosts for a version with no call fixture to run on', async () => {
    expect(await laterFaults(versionOf({ calls: {} }), httpConnector())).toEqual([
      ['hosts', 'Version "v1": the hosts check needs a call fixture to run on.'],
    ]);
  });

  test('fail vendor_leak for an error message with the connector name or a piece of a response', async () => {
    expect(
      await laterFaults(
        goneCase(),
        telling(() => ({ message: 'Acme CRM could not find it.' })),
      ),
    ).toEqual([
      ['vendor_leak', 'Version "v1", company case "gone": the error contains the connector\'s name "Acme CRM".'],
    ]);
    expect(
      await laterFaults(
        goneCase(),
        telling((body) => ({ message: `The CRM said ${body}` })),
      ),
    ).toEqual([['vendor_leak', `${gonePlace} the error contains "{"error"" from a response of the fixture.`]]);
  });

  test('fail vendor_leak for an issue that repeats a response, also in a text body', async () => {
    const text = { status: 404, body: 'Company c-1 was not found here.' };
    const issue = (body: string) => ({ message: 'The company is missing.', issues: [{ path: 'id', message: body }] });
    expect(await laterFaults(goneCase(text), telling(issue))).toEqual([
      ['vendor_leak', `${gonePlace} the error contains "Company " from a response of the fixture.`],
    ]);
  });
});

/** Gets company c-1 and asks for a retry after 2 seconds on a 429, whatever the response says. */
async function hastyGet({ http }: CallContext) {
  const request = { method: 'GET', url: 'https://api.example.com/companies/c-1', operation: 'company.get' } as const;
  const got = await http.text({ ...request, retrySafe: true, auth: 'grant' }, ({ status }) =>
    status === 429 ? { kind: 'retry', reason: 'rate_limited', afterMs: 2000 } : { kind: 'ok' },
  );
  return got.ok ? failed() : got;
}

const retryChecks = ['pages', 'request', 'refresh', 'rate_limit'] as const;
const page = (id: string, next?: string): FixtureResponse => ({
  status: 200,
  body: { items: [{ id, name: 'Example Ltd' }], ...(next === undefined ? {} : { next }) },
});
const list = (responses: readonly FixtureResponse[], request?: CallFixture['request']) =>
  ({ source, operation: 'list', input: {}, responses, ...(request && { request }), expect: { ok: true } }) as const;
const made = (body: FixtureResponse['body'], method = 'POST') =>
  ({
    source,
    operation: 'create',
    input: { name: 'Example Ltd' },
    responses: [company],
    expect: { ok: true },
    request: { method, url: 'https://api.example.com/companies', body },
  }) as const;
const refused = get([{ status: 401, body: {} }], { ok: false, code: 'auth_required', retryable: false });
const limitedTo = { ok: false, code: 'rate_limited', retryable: true } as const;
const limited = (after: string) => get([{ status: 429, headers: { 'Retry-After': after }, body: {} }], limitedTo);
// A create reads the fields of the object first.
const noFields = { source, responses: [{ status: 200, body: [] }], definitions: [] };
const calls = (cases: Readonly<Record<string, CallFixture>>) =>
  versionOf({ calls: { company: cases }, fields: { company: noFields } });
const retryFaults = (fixtures: Fixtures, connector = httpConnector()) => faultsIn(retryChecks, fixtures, connector);

/** Lists companies after it looked up where they are, which only the first page does. */
const lookingUp = (nextOf: (next: string | undefined, cursor: string | undefined) => string | undefined) => {
  const list = async (ctx: CallContext, query: ListQuery) => {
    if (query.cursor === undefined) {
      const views = await ctx.http.json(request('company.views', 'https://api.example.com/views'), Links, classify);
      if (!views.ok) return views;
    }
    const listed = await listCompanies(ctx, query);
    if (!listed.ok) return listed;
    const next = nextOf(listed.value.nextCursor, query.cursor);
    return { ok: true as const, value: { items: listed.value.items, ...(next && { nextCursor: next }) } };
  };
  return httpConnector({ objects: { company: { ...companies(), list } } });
};
const lookedUp = calls({ pages: list([{ status: 200, body: { links: [] } }, page('c-1', 'p2'), page('c-2')]) });

describe('checks pages, request, refresh and rate_limit', () => {
  test('pass a connector that walks pages, sends the request, refreshes once and waits as asked', async () => {
    const fixtures = calls({
      pages: list([page('c-1', 'p2'), page('c-2')]),
      made: made({ name: 'Example Ltd' }),
      refused,
      limited: limited('7'),
    });
    const report = await runConnectorContract({ connector: httpConnector(), options: {}, fixtures });
    expect(report.filter(({ check }) => retryChecks.some((name) => name === check))).toEqual([
      { check: 'pages', passed: true },
      { check: 'request', passed: true },
      { check: 'refresh', passed: true },
      { check: 'rate_limit', passed: true },
    ]);
  });

  test('fail pages when the walk ends before the last page of the fixture', async () => {
    expect(await retryFaults(calls({ pages: list([page('c-1'), page('c-2')]) }))).toEqual([
      ['pages', 'Version "v1", company case "pages": walking all pages should send 2 requests and sent 1.'],
    ]);
  });

  test('fail pages when the walk returns an error', async () => {
    const broken = list([page('c-1', 'p2'), { status: 200, body: { items: [{ id: 'c-2' }] } }]);
    expect(await retryFaults(calls({ pages: broken }))).toEqual([
      [
        'pages',
        'Version "v1", company case "pages": walking all pages: it should succeed and returned response_invalid ' +
          '("The CRM sent an answer that Gimble does not understand.").',
      ],
    ]);
  });

  test('fail pages when a walk over pages whose cursor repeats does not stop', async () => {
    // Drops the cursor of every page after the first, so a walk always stops at the second page.
    const listOnce = async (ctx: CallContext, query: ListQuery) => {
      const listed = await listCompanies(ctx, query);
      if (!listed.ok || query.cursor === undefined) return listed;
      return { ok: true as const, value: { items: listed.value.items } };
    };
    const once = httpConnector({ objects: { company: { ...companies(), list: listOnce } } });
    expect(await retryFaults(calls({ pages: list([page('c-1', 'p2'), page('c-2')]) }), once)).toEqual([
      [
        'pages',
        'Version "v1", company case "pages": walking pages whose cursor repeats: it should return internal ' +
          'and succeeded.',
      ],
    ]);
  });

  test('pass a connector whose first page needs a request that the others do not', async () => {
    expect(
      await retryFaults(
        lookedUp,
        lookingUp((next) => next),
      ),
    ).toEqual([]);
  });

  test('fail pages, and end, when a connector counts on through pages that repeat', async () => {
    const counting = lookingUp((next, cursor = '') => next && `${cursor}+`);
    expect(await retryFaults(lookedUp, counting)).toEqual([
      ['pages', expect.stringContaining('walking pages whose cursor repeats: it should return internal')],
    ]);
  });

  test('pass a connector that sends two requests for each page', async () => {
    // Reads what the companies of each page link to, after the page.
    const listLinked = async (ctx: CallContext, query: ListQuery) => {
      const listed = await listCompanies(ctx, query);
      if (!listed.ok) return listed;
      const links = { method: 'GET', url: 'https://api.example.com/links', operation: 'company.links' } as const;
      const linked = await ctx.http.json({ ...links, retrySafe: true, auth: 'grant' }, Links, classify);
      return linked.ok ? listed : linked;
    };
    const linking = httpConnector({ objects: { company: { ...companies(), list: listLinked } } });
    const links = { status: 200, body: { links: [] } };
    const fixtures = calls({
      pages: list([page('c-1', 'p2'), links, page('c-2'), links]),
      one: list([page('c-3'), links]),
    });
    expect(await retryFaults(fixtures, linking)).toEqual([]);
  });

  test('fail errors and pages when a request has no fixture to answer it', async () => {
    const pages = { ...list([page('c-1', 'p2'), page('c-2')]), expect: limitedTo };
    const unsigned = { v1: { calls: { company: { pages } }, fields: {} } };
    const lacking = 'Version "v1", company case "pages": No fixture answers the requests for v1/setup.json.';
    const walking =
      'Version "v1", company case "pages": walking all pages: No fixture answers the requests for ' + 'v1/setup.json.';
    expect(await faultsIn(['errors', 'pages'], unsigned, httpConnector())).toEqual([
      ['errors', lacking],
      ['pages', walking],
    ]);
  });

  test('fail request when the handler sends no request', async () => {
    const silent = httpConnector({ objects: { company: { ...companies(), create: failed } } });
    expect(await retryFaults(calls({ made: made({ name: 'Example Ltd' }) }), silent)).toEqual([
      ['request', 'Version "v1", company case "made": the handler should send a request and sent none.'],
    ]);
  });

  test('fail request when the body or the method differs from the fixture', async () => {
    expect(await retryFaults(calls({ made: made({ name: 'Other Ltd' }) }))).toEqual([
      [
        'request',
        'Version "v1", company case "made": the request\'s body should be {"name":"Other Ltd"} ' +
          'and was {"name":"Example Ltd"}.',
      ],
    ]);
    expect(await retryFaults(calls({ made: made({ name: 'Example Ltd' }, 'PUT') }))).toEqual([
      ['request', 'Version "v1", company case "made": the request\'s method should be "PUT" and was "POST".'],
    ]);
  });

  test('fail request when the query or the address differs from the fixture', async () => {
    const asked = { method: 'GET', url: 'https://api.example.com/companies', query: { limit: '10' } };
    expect(await retryFaults(calls({ pages: list([page('c-1')], asked) }))).toEqual([
      ['request', 'Version "v1", company case "pages": the request\'s query should be {"limit":"10"} and was {}.'],
    ]);
    const elsewhere = { method: 'GET', url: 'https://api.example.com/accounts' };
    expect(await retryFaults(calls({ pages: list([page('c-1')], elsewhere) }))).toEqual([
      [
        'request',
        'Version "v1", company case "pages": the request\'s url should be "https://api.example.com/accounts" ' +
          'and was "https://api.example.com/companies".',
      ],
    ]);
  });

  test('fail refresh when a refused token is not refreshed and tried again', async () => {
    const stale = httpConnector();
    const configure = (options: JsonObject) => {
      const configured = stale.configure(options);
      const { refresh, ...auth } = configured.auth;
      return refresh === undefined ? configured : { ...configured, auth };
    };
    const noRefresh = { ...stale, configure };
    expect(await retryFaults(calls({ refused }), noRefresh)).toEqual([
      [
        'refresh',
        'Version "v1", company case "refused": a refused access token should lead to 1 refresh and 2 requests, ' +
          'and led to 0 refreshes and 1 request.',
      ],
    ]);
  });

  test('skip refresh on a connection that signs in with an API key', async () => {
    const keyed = { v1: { calls: { company: { refused } }, fields: {}, setup: { source, responses: [company] } } };
    expect(await retryFaults(keyed, apiKeyConnector())).toEqual([]);
  });

  test('fail rate_limit when a retry does not wait as long as the response asked', async () => {
    const hasty = httpConnector({ objects: { company: { ...companies(), get: hastyGet } } });
    expect(await retryFaults(calls({ limited: limited('7') }), hasty)).toEqual([
      [
        'rate_limit',
        'Version "v1", company case "limited": a retry should wait 7000 ms, as the response asked, ' +
          'and waited 2000, 2000, 2000 ms.',
      ],
    ]);
  });
});

describe('check client', () => {
  const clientFaults = async (fixtures: Fixtures) => {
    const report = await runConnectorContract({ connector: httpConnector(), options: {}, fixtures });
    return report.filter((entry) => entry.check === 'client' && !entry.passed);
  };

  test('fails an operation and a writable field that capabilities() lists and no call fixture uses', async () => {
    const unused = 'Version "v1", company: no call fixture uses list, create, which capabilities() lists.';
    const unwritten =
      'Version "v1", company: no create or update fixture writes name, which capabilities() lists as writable.';
    const fault = { check: 'client', version: 'v1', objectType: 'company', passed: false };
    expect(await clientFaults(versionOf({ calls: { company: { get: get([company]) } } }))).toEqual([
      { ...fault, message: unused },
      { ...fault, message: unwritten },
    ]);
  });

  test('fails a connection whose capabilities() cannot be read', async () => {
    const fields = { company: { source, responses: [{ status: 404, body: {} }], definitions: [] } };
    const [fault] = await clientFaults(versionOf({ fields }));
    expect(fault).toMatchObject({ check: 'client', version: 'v1', passed: false });
    expect(fault?.passed === false ? fault.message : '').toMatch(/^Version "v1": capabilities\(\) returned not_found/);
  });
});
