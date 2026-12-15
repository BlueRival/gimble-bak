import {
  type ConfiguredConnector,
  type Connector,
  type ConnectorManifest,
  type ConnectorVersion,

  type ObjectHandlers,
} from 'trailboss/connector';
import { ConnectorId, type FieldCapability, type ObjectCapabilities } from 'trailboss';
import { describe, expect, it } from 'vitest';
import { checkConnector } from '../../src/connector-check.js';

const field = (): FieldCapability => ({ readable: true, writable: 'always', requiredOnCreate: false, clearable: true });

function features(changes: Partial<Omit<ObjectCapabilities, 'operations'>> = {}) {
  return {
    modifiedSince: 'reliable' as const,
    searchFields: ['name' as const],
    customFields: true,
    optimisticConcurrency: true,
    fields: {},
    deletion: 'recoverable' as const,
    ...changes,
  };
}

function mockVersion(changes: Partial<ConnectorVersion>): ConnectorVersion {
  return {
    features: {},
    objects: {},
    fields: { list: async () => ({ ok: true, value: [] }), settings: async () => ({ ok: true, value: {} }) },
    ...changes,
  };
}

interface Parts extends Partial<ConfiguredConnector> {
  readonly manifest?: Partial<ConnectorManifest>;
}

function mockConnector({ manifest, ...parts }: Parts): Connector {
  const configured: ConfiguredConnector = {
    setup: { inputs: () => [], plan: () => ({ ok: true, value: { kind: 'authorization_code', attributes: {} } }) },
    auth: { apply: () => ({}) },
    versions: { v1: mockVersion({}) },
    defaultVersion: 'v1',
    ...parts,
  };
  return {
    manifest: {
      id: ConnectorId.parse('acme-crm'),
      displayName: 'Acme CRM',
      tenancy: 'one_per_grant',
      grantTypes: ['authorization_code'],
      pkce: true,
      refreshTokenRotation: 'every_refresh',
      allowedHosts: ['api.example.com'],
      limits: [],
      ...manifest,
    },
    configure: () => configured,
  };
}

const companyFields = [
  'name', 'domain', 'website', 'industry', 'description', 'employeeCount', 'annualRevenue', 'parentCompanyId',
  'ownerId', 'emails', 'phones', 'addresses', 'status',
];
const failed = async () => ({
  ok: false as const,
  error: { code: 'internal' as const, message: 'Not used.', retryable: false },
});
const companies = (): NonNullable<ObjectHandlers['company']> => ({
  get: failed, create: failed, update: failed, delete: failed, search: failed,
});
const companyFeatures = () =>
  features({ fields: Object.fromEntries(companyFields.map((name) => [name, field()])), searchFields: ['name'] });

function version(changes: Partial<ConnectorVersion> = {}): ConnectorVersion {
  return mockVersion({ features: { company: companyFeatures() }, objects: { company: companies() }, ...changes });
}

const signIn = { authorizationUrl: () => 'https://example.com/sign-in', exchange: failed, refresh: failed };
const apply = () => ({});

function connector(changes: { versions?: Record<string, ConnectorVersion>; defaultVersion?: string } = {}) {
  return mockConnector({ auth: { ...signIn, apply }, versions: { v1: version() }, defaultVersion: 'v1', ...changes });
}

const checksOf = (faults: readonly { check: string }[]) => faults.map(({ check }) => check);

describe('checkConnector', () => {
  it('finds nothing wrong with a connector that keeps every rule', () => {
    expect(checkConnector(connector(), {})).toEqual([]);
  });

  it('reports a manifest that fails its schema, such as a host that is not a host name', () => {
    const bad = mockConnector({ manifest: { allowedHosts: ['https://api.example.com'] }, auth: { ...signIn, apply } });
    expect(checksOf(checkConnector(bad, {}))).toContain('manifest');
  });

  it('reports no versions, and a default version that is not one of them', () => {
    expect(checksOf(checkConnector(connector({ versions: {} }), {}))).toContain('versions');
    expect(checkConnector(connector({ defaultVersion: 'v9' }), {})).toEqual([
      { check: 'versions', message: 'The default version "v9" is not one of the versions.' },
    ]);
  });

  it('reports an object with handlers and no features, and one with features and no handlers', () => {
    const noFeatures = version({ features: {} });
    const noHandlers = version({ objects: {} });
    expect(checkConnector(connector({ versions: { v1: noFeatures } }), {})).toEqual([
      { check: 'features', message: 'Version "v1", company: it has handlers but no features.' },
    ]);
    expect(checksOf(checkConnector(connector({ versions: { v1: noHandlers } }), {}))).toEqual(['features']);
  });

  it('reports each unified field the features leave out and each name that is not a unified field', () => {
    const { annualRevenue: _left, ...fields } = companyFeatures().fields;
    const company = features({ ...companyFeatures(), fields: { ...fields, size: field() } });
    const wrong = version({ features: { company } });
    expect(checkConnector(connector({ versions: { v1: wrong } }), {})).toEqual([
      { check: 'fields', message: 'Version "v1", company: the features leave out the field "annualRevenue".' },
      { check: 'fields', message: 'Version "v1", company: the features name "size", which is not a unified field.' },
    ]);
  });

  it('reports a delete handler without a deletion kind, and the reverse', () => {
    const { delete: _gone, ...noDelete } = companies();
    const { deletion: _kind, ...withoutDeletion } = companyFeatures();
    const withoutKind = version({ features: { company: withoutDeletion } });
    expect(checksOf(checkConnector(connector({ versions: { v1: withoutKind } }), {}))).toEqual(['deletion']);
    expect(checksOf(checkConnector(connector({ versions: { v1: version({ objects: { company: noDelete } }) } }), {})))
      .toEqual(['deletion']);
  });

  it('reports search fields without a search handler, and the reverse', () => {
    const { search: _gone, ...noSearch } = companies();
    const noFields = version({ features: { company: { ...companyFeatures(), searchFields: [] } } });
    expect(checksOf(checkConnector(connector({ versions: { v1: noFields } }), {}))).toEqual(['search']);
    expect(checksOf(checkConnector(connector({ versions: { v1: version({ objects: { company: noSearch } }) } }), {})))
      .toEqual(['search']);
  });

  it('reports a grant type without the functions it needs', () => {
    const noRefresh = mockConnector({ auth: { authorizationUrl: signIn.authorizationUrl, exchange: failed, apply } });
    const apiKey = mockConnector({ manifest: { grantTypes: ['api_key'] }, auth: { apply } });
    expect(checkConnector(noRefresh, {})).toEqual([
      { check: 'grants', message: 'The grant type authorization_code needs auth.refresh.' },
    ]);
    expect(checkConnector(apiKey, {})).toEqual([
      { check: 'grants', message: 'The grant type api_key needs auth.verifyApiKey.' },
    ]);
  });

  it('reports optimistic concurrency on an object that cannot be updated', () => {
    const { update: _gone, ...noUpdate } = companies();
    expect(checksOf(checkConnector(connector({ versions: { v1: version({ objects: { company: noUpdate } }) } }), {})))
      .toEqual(['concurrency']);
  });

  it('checks every version, and names the version in each fault', () => {
    const broken = version({ features: {} });
    const faults = checkConnector(connector({ versions: { v1: version(), v2: broken } }), {});
    expect(faults.map(({ message }) => message)).toEqual(['Version "v2", company: it has handlers but no features.']);
  });
});
