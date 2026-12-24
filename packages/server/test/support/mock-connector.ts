import type {
  ConfiguredConnector,
  Connector,
  ConnectorManifest,
  ConnectorVersion,
  ObjectFeatures,
} from '../../src/contract/connector.js';
import { ConnectorId } from '../../src/model/primitives.js';
import { features } from '../samples/features.js';

/** One version of the API of an invented vendor. It has no objects and no fields until `changes` adds them. */
export function mockVersion(changes: Partial<ConnectorVersion> = {}): ConnectorVersion {
  return {
    features: {},
    objects: {},
    fields: {
      list: async () => ({ ok: true, value: { items: [] } }),
      settings: async () => ({ ok: true, value: {} }),
    },
    ...changes,
  };
}

/** The same features for each of the objects. */
export function mockFeatures(...objectTypes: readonly (keyof ObjectFeatures)[]): ObjectFeatures {
  return Object.fromEntries(objectTypes.map((objectType) => [objectType, features()]));
}

interface Parts extends Partial<ConfiguredConnector> {
  readonly manifest?: Partial<ConnectorManifest>;
}

/** A connector for an invented vendor. Its functions are the ones a test gives it. */
export function mockConnector({ manifest, ...parts }: Parts = {}): Connector {
  const configured: ConfiguredConnector = {
    setup: { inputs: () => [], plan: () => ({ ok: true, value: { kind: 'authorization_code', attributes: {} } }) },
    auth: {
      apply: (credentials) => ({
        headers: { authorization: credentials.kind === 'oauth' ? credentials.accessToken : credentials.apiKey },
      }),
    },
    versions: { v2: mockVersion() },
    defaultVersion: 'v2',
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
