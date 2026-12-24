/** A mock connector that keeps every rule, and parts to break one rule at a time. */
import {
  type ConfiguredConnector,
  type Connector,
  type ConnectorManifest,
  type ConnectorVersion,
  type FieldFeature,
  type FeatureOf,
  type ObjectFeature,
  type ObjectHandlers,
} from '@gimble/server/connector';
import { ConnectorId } from '@gimble/server';

export const field = (changes: Partial<FieldFeature> = {}): FieldFeature => ({
  readable: true,
  writable: 'always',
  requiredOnCreate: false,
  clearable: true,
  ...changes,
});

/** Features that fit every object type. A mock names only the fields its test uses. */
export type MockFeature = ObjectFeature &
  FeatureOf<'user'> &
  FeatureOf<'company'> &
  FeatureOf<'contact'> &
  FeatureOf<'lead'> &
  FeatureOf<'deal'> &
  FeatureOf<'pipeline'> &
  FeatureOf<'task'> &
  FeatureOf<'call'> &
  FeatureOf<'meeting'> &
  FeatureOf<'note'> &
  FeatureOf<'email'>;

export function features(changes: Partial<ObjectFeature> = {}): MockFeature {
  const given: ObjectFeature = {
    modifiedSince: 'reliable' as const,
    searchFields: ['name' as const],
    customFields: true,
    optimisticConcurrency: true,
    fields: {},
    deletion: 'recoverable' as const,
    ...changes,
  };
  const mock: MockFeature = JSON.parse(JSON.stringify(given));
  return mock;
}

export function mockVersion(changes: Partial<ConnectorVersion>): ConnectorVersion {
  return {
    features: {},
    objects: {},
    fields: { list: async () => ({ ok: true, value: { items: [] } }), settings: async () => ({ ok: true, value: {} }) },
    ...changes,
  };
}

interface Parts extends Partial<ConfiguredConnector> {
  readonly manifest?: Partial<ConnectorManifest>;
}

export function mockConnector({ manifest, ...parts }: Parts): Connector {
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
  'name',
  'domain',
  'website',
  'industry',
  'description',
  'employeeCount',
  'annualRevenue',
  'parentCompanyId',
  'ownerId',
  'emails',
  'phones',
  'addresses',
  'status',
];
export const failed = async () => ({
  ok: false as const,
  error: { code: 'internal' as const, message: 'Not used.', retryable: false },
});
export const companies = (): NonNullable<ObjectHandlers['company']> => ({
  get: failed,
  create: failed,
  update: failed,
  delete: failed,
  search: failed,
});
export const companyFeatures = () =>
  features({ fields: Object.fromEntries(companyFields.map((name) => [name, field()])), searchFields: ['name'] });

export function version(changes: Partial<ConnectorVersion> = {}): ConnectorVersion {
  return mockVersion({ features: { company: companyFeatures() }, objects: { company: companies() }, ...changes });
}

export const signIn = { authorizationUrl: () => 'https://example.com/sign-in', exchange: failed, refresh: failed };
export const apply = () => ({});

export function connector(changes: { versions?: Record<string, ConnectorVersion>; defaultVersion?: string } = {}) {
  return mockConnector({ auth: { ...signIn, apply }, versions: { v1: version() }, defaultVersion: 'v1', ...changes });
}
