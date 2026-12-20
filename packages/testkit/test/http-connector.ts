/** A mock connector that signs in and reads companies over HTTP, for the checks that run fixtures. */
import { Company, type CompanyCreate, type ErrorCode, FieldDefinition, type ListQuery } from 'gimble';
import { Credentials, SignedIn, TenantSettings } from 'gimble/connector';
import type { CallFixture, FixtureResponse, Fixtures } from '../src/fixtures.js';
import type { CallContext, Classifier, ConnectorVersion, FieldsContext, HttpRequest } from 'gimble/connector';
import { z } from 'zod';
import { apply, companies, companyFeatures, mockConnector, mockVersion } from './mock-connector.js';

const Token = z.strictObject({ access_token: z.string(), tenant: z.string() });
const Vendor = z.strictObject({ id: z.string(), name: z.string() });

const codes: Readonly<Record<number, ErrorCode>> = { 401: 'auth_required', 404: 'not_found' };

/**
 * 2xx is a success, 401 a refused token, 404 not found, 429 a rate limit to retry after the seconds of its
 * `retry-after` header, and anything else a vendor fault.
 */
export const classify: Classifier = ({ status, headers }) => {
  if (status < 300) return { kind: 'ok' };
  const after = headers['retry-after'];
  if (status === 429) return { kind: 'retry', reason: 'rate_limited', ...(after && { afterMs: Number(after) * 1000 }) };
  const code = codes[status] ?? 'unavailable';
  return { kind: 'error', error: { code, message: 'The CRM refused the request.', retryable: false } };
};

const request = (operation: string, url: string): HttpRequest => ({
  method: 'GET', url, operation, retrySafe: true, auth: 'grant',
});

async function getCompany({ http }: CallContext, id: string) {
  const got = await http.json(request('company.get', `https://api.example.com/companies/${id}`), Vendor, classify);
  if (!got.ok) return got;
  const { id: vendorId, name } = got.value.value;
  const record = { id: vendorId, name, emails: [], phones: [], addresses: [], status: 'active', customFields: {} };
  const value = Company.parse(record);
  return { ok: true as const, value };
}

const Listed = z.strictObject({ items: z.array(Vendor), next: z.string().optional() });

const toCompany = ({ id, name }: z.infer<typeof Vendor>) =>
  Company.parse({ id, name, emails: [], phones: [], addresses: [], status: 'active', customFields: {} });

/** Lists companies; `next` in the response is the cursor of the next page, sent back as the query `after`. */
export async function listCompanies({ http }: CallContext, { cursor }: ListQuery) {
  const page = request('company.list', 'https://api.example.com/companies');
  const query = cursor === undefined ? {} : { query: { after: cursor } };
  const got = await http.json({ ...page, ...query }, Listed, classify);
  if (!got.ok) return got;
  const { items, next } = got.value.value;
  const nextCursor = next === undefined ? {} : { nextCursor: next };
  return { ok: true as const, value: { items: items.map(toCompany), ...nextCursor } };
}

/** Creates a company with a JSON body of its name. */
async function createCompany({ http }: CallContext, { name }: CompanyCreate) {
  const post = { method: 'POST' as const, retrySafe: false };
  const made = { ...request('company.create', 'https://api.example.com/companies'), ...post };
  const got = await http.json({ ...made, body: { kind: 'json', value: { name } } }, Vendor, classify);
  return got.ok ? { ok: true as const, value: toCompany(got.value.value) } : got;
}

const read = async <T>({ http }: CallContext | FieldsContext, operation: string, schema: z.ZodType<T>) => {
  const got = await http.json(request(operation, `https://api.example.com/${operation}`), schema, classify);
  return got.ok ? { ok: true as const, value: got.value.value } : got;
};

export function httpVersion(changes: Partial<ConnectorVersion> = {}): ConnectorVersion {
  return mockVersion({
    fields: {
      list: (ctx, objectType) => read(ctx, `fields/${objectType}`, z.array(FieldDefinition)),
      settings: (ctx) => read(ctx, 'settings', TenantSettings),
    },
    features: { company: companyFeatures() },
    objects: { company: { ...companies(), get: getCompany, list: listCompanies, create: createCompany } },
    ...changes,
  });
}

export function httpConnector(changes: Partial<ConnectorVersion> = {}) {
  return mockConnector({
    auth: {
      apply,
      authorizationUrl: ({ state }) => `https://login.example.com/?state=${state}`,
      exchange: async ({ http }, { callbackParams }) => {
        const token = request('token', 'https://api.example.com/token');
        const got = await http.json({ ...token, method: 'POST', auth: 'none', query: callbackParams }, Token, classify);
        if (!got.ok) return got;
        const { access_token: accessToken, tenant } = got.value.value;
        const credentials = { kind: 'oauth', accessToken, refreshToken: 'refresh-0', attributes: {} };
        const tenants = [{ tenantId: tenant, name: 'Example Ltd', attributes: {} }];
        return { ok: true, value: SignedIn.parse({ credentials, tenants }) };
      },
      refresh: async ({ http }) => {
        const token = request('token', 'https://api.example.com/token');
        const got = await http.json({ ...token, method: 'POST', auth: 'none' }, Token, classify);
        if (!got.ok) return got;
        const credentials = { kind: 'oauth', accessToken: got.value.value.access_token, attributes: {} };
        return { ok: true, value: Credentials.parse(credentials) };
      },
    },
    versions: { v1: httpVersion(changes) },
  });
}

export const source = 'https://developer.example.com/docs';
/** The sign-in that `httpConnector` makes, and what the CRM answers. */
export const setup = {
  source,
  callbackParams: { code: 'c-1' },
  responses: [{ status: 200, body: { access_token: 'a-1', tenant: 't-1' } }],
};
export const company: FixtureResponse = { status: 200, body: { id: 'c-1', name: 'Example Ltd' } };

/** A fixture that gets company c-1. */
export const getFixture = (responses: readonly FixtureResponse[], expect: CallFixture['expect'] = { ok: true }) =>
  ({ source, operation: 'get', input: { id: 'c-1' }, responses, expect }) satisfies CallFixture;

/** Fixtures that `httpConnector` meets: one version that signs in and gets a company. */
export const httpFixtures: Fixtures = { v1: { calls: { company: { get: getFixture([company]) } }, fields: {}, setup } };

/** A connector that signs in with an API key, which it checks with one request. */
export function apiKeyConnector() {
  return mockConnector({
    manifest: { grantTypes: ['api_key'] },
    setup: { inputs: () => [], plan: () => ({ ok: true, value: { kind: 'api_key', apiKey: 'k-1', attributes: {} } }) },
    auth: {
      apply,
      verifyApiKey: async ({ http }) => {
        const checked = await http.text({ ...request('me', 'https://api.example.com/me'), auth: 'none' }, classify);
        if (!checked.ok) return checked;
        const credentials = { kind: 'api_key', apiKey: 'k-1', attributes: {} };
        return { ok: true, value: SignedIn.parse({ credentials, tenants: [{ tenantId: 't-1', attributes: {} }] }) };
      },
    },
    versions: { v1: httpVersion() },
  });
}
