/** A CRM over HTTP that keeps its companies in memory, and a connector for it, for recording a live run. */
import type { CompanyUpdate, ListQuery, SearchQuery } from '@gimble/server';
import { type CallContext, SignedIn } from '@gimble/server/connector';
import { z } from 'zod';
import { json, mockFetch } from '../../src/testkit/mock-fetch.js';
import {
  classify,
  createCompany,
  getCompany,
  httpConnector,
  httpVersion,
  listCompanies,
  readCreate,
  request,
  toCompany,
  Vendor,
} from './http-connector.js';
import { apply, mockConnector } from './mock-connector.js';

const base = 'https://api.example.com';
const Named = z.strictObject({ name: z.string() });
/** The API token `tokenVendorConnector` signs in with, and the tenant the vendor gives for it. */
export const vendorToken = 'k-secret';
// The id of the first company the vendor makes, so a scrub that misses the tenant id shows in the saved files.
export const vendorTenant = 'c-1';

interface Sent {
  readonly method: string;
  readonly url: URL;
  readonly body: string;
}

/** The vendor: companies by id, answered at `${base}/companies`, the sign-in and an empty list of custom fields. */
export function vendorFetch() {
  const companies = new Map<string, { readonly id: string; readonly name: string }>();
  let made = 0;
  const atCompanies = ({ method, url, body }: Sent): Response => {
    if (method !== 'POST') {
      const name = url.searchParams.get('name');
      return json(200, { items: [...companies.values()].filter((one) => name === null || one.name === name) });
    }
    made += 1;
    const company = { id: `c-${String(made)}`, ...Named.parse(JSON.parse(body)) };
    companies.set(company.id, company);
    return json(201, company);
  };
  const atCompany = ({ method, body }: Sent, id: string): Response => {
    const found = companies.get(id);
    if (found === undefined) return json(404, { message: 'No such record.' });
    if (method === 'DELETE') {
      companies.delete(id);
      return new Response(null, { status: 204 });
    }
    const { name = found.name } = method === 'PATCH' ? Named.partial().parse(JSON.parse(body)) : {};
    companies.set(id, { id, name });
    return json(200, { id, name });
  };
  return mockFetch((sent) => {
    const [, id] = /^\/companies\/(.+)$/.exec(sent.url.pathname) ?? [];
    if (sent.url.pathname === '/token') return json(200, { access_token: 'a-1', tenant: 't-1' });
    if (sent.url.pathname === '/me') return atMe(sent);
    if (sent.url.pathname.startsWith('/fields/')) return json(200, []);
    if (sent.url.pathname === '/companies') return atCompanies(sent);
    return id === undefined ? json(404, { message: 'No such path.' }) : atCompany(sent, id);
  });
}

const atMe = ({ url }: Sent): Response =>
  url.searchParams.get('key') === vendorToken
    ? json(200, { tenant: vendorTenant })
    : json(401, { message: 'Bad token.' });

const one = (id: string) => `${base}/companies/${id}`;

async function updateCompany({ http }: CallContext, id: string, { changes }: { readonly changes: CompanyUpdate }) {
  const value = typeof changes.name === 'string' ? { name: changes.name } : {};
  const patch = { ...request('company.update', one(id)), method: 'PATCH' as const, retrySafe: false };
  const got = await http.json({ ...patch, body: { kind: 'json', value } }, Vendor, classify);
  return got.ok ? { ok: true as const, value: toCompany(got.value.value) } : got;
}

async function deleteCompany({ http }: CallContext, id: string) {
  const got = await http.text({ ...request('company.delete', one(id)), method: 'DELETE' }, classify);
  return got.ok ? { ok: true as const, value: undefined } : got;
}

const Listed = z.strictObject({ items: z.array(Vendor) });

async function searchCompanies({ http }: CallContext, { value }: SearchQuery) {
  const query = { query: { name: value } };
  const got = await http.json({ ...request('company.search', `${base}/companies`), ...query }, Listed, classify);
  return got.ok ? { ok: true as const, value: { items: got.value.value.items.map(toCompany) } } : got;
}

/** Lists companies after reading their field definitions, as a connector that maps custom fields does. */
async function listMapped(ctx: CallContext, query: ListQuery) {
  const definitions = await ctx.fields.definitions('company');
  return definitions.ok ? listCompanies(ctx, query) : definitions;
}

/** Every operation on companies but `listDeleted`, and search by name. */
const vendorVersion = {
  features: { company: { ...readCreate, searchFields: ['name'], deletion: 'permanent' } },
  objects: {
    company: {
      get: getCompany,
      list: listMapped,
      create: createCompany,
      update: updateCompany,
      delete: deleteCompany,
      search: searchCompanies,
    },
  },
} as const;

/** `httpConnector` with `vendorVersion`. */
export const vendorConnector = () => httpConnector(vendorVersion);

const tokenInput = { key: 'token', label: 'Token', help: 'The API token.', type: 'secret', required: true } as const;
const Me = z.strictObject({ tenant: z.string() });

/** The connector of `vendorVersion` that asks for an API token in its setup form, and checks it at `/me`. */
export const tokenVendorConnector = () =>
  mockConnector({
    manifest: { grantTypes: ['api_key'] },
    setup: {
      inputs: () => [tokenInput],
      plan: (values) => ({ ok: true, value: { kind: 'api_key', apiKey: values['token'] ?? '', attributes: {} } }),
    },
    auth: {
      apply,
      verifyApiKey: async ({ http }, { apiKey }) => {
        const me = await http.json(
          { ...request('me', `${base}/me`), auth: 'none', query: { key: apiKey } },
          Me,
          classify,
        );
        if (!me.ok) return me;
        const credentials = { kind: 'api_key', apiKey, attributes: {} };
        const tenants = [{ tenantId: me.value.value.tenant, attributes: {} }];
        return { ok: true, value: SignedIn.parse({ credentials, tenants }) };
      },
    },
    versions: { v1: httpVersion(vendorVersion) },
  });
