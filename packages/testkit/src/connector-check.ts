import { ObjectType } from 'gimble';
import {
  type ConfiguredConnector,
  type Connector,
  type ConnectorAuth,
  ConnectorManifest,
  type ConnectorVersion,
  type Credentials,
  type JsonObject,
  type ObjectFeature,
  unifiedFields,
} from 'gimble/connector';

/** One way in which a connector breaks the rules that every connector keeps. */
export interface Fault {
  readonly check: (typeof connectorChecks)[number];
  readonly message: string;
  /** The version and object the fault is in, when it is in one. */
  readonly version?: string;
  readonly objectType?: ObjectType;
}

/** The checks `checkConnector` makes, in the order of `connector-contract.md` section 8. */
export const connectorChecks = [
  'manifest',
  'versions',
  'features',
  'fields',
  'deletion',
  'search',
  'grants',
  'limits',
  'concurrency',
] as const;

type Handler = Readonly<Partial<Record<'update' | 'delete' | 'search', object>>>;
type GrantType = ConnectorManifest['grantTypes'][number];

const neededBy: Readonly<Record<GrantType, readonly (keyof ConnectorAuth)[]>> = {
  authorization_code: ['authorizationUrl', 'exchange', 'refresh'],
  api_key: ['verifyApiKey'],
  client_credentials: [],
  jwt_bearer: [],
};

function manifestFaults(manifest: ConnectorManifest): readonly Fault[] {
  const parsed = ConnectorManifest.safeParse(manifest);
  return parsed.success
    ? []
    : parsed.error.issues.map(({ path, message }) => ({
        check: 'manifest',
        message: `The manifest fails its schema at "${path.join('.')}": ${message}`,
      }));
}

function versionFaults({ versions, defaultVersion }: ConfiguredConnector): readonly Fault[] {
  if (Object.keys(versions).length === 0) return [{ check: 'versions', message: 'The connector has no versions.' }];
  return Object.hasOwn(versions, defaultVersion)
    ? []
    : [{ check: 'versions', message: `The default version "${defaultVersion}" is not one of the versions.` }];
}

function grantFaults(grantTypes: readonly GrantType[], auth: ConnectorAuth): readonly Fault[] {
  return grantTypes.flatMap((grantType) =>
    neededBy[grantType]
      .filter((name) => auth[name] === undefined)
      .map((name) => ({ check: 'grants' as const, message: `The grant type ${grantType} needs auth.${name}.` })),
  );
}

type CredentialKind = Credentials['kind'];

const credentialsOf: Readonly<Record<GrantType, CredentialKind>> = {
  authorization_code: 'oauth',
  api_key: 'api_key',
  client_credentials: 'oauth',
  jwt_bearer: 'oauth',
};

/** A limit rule for a kind of credentials that no grant type of the manifest gives would never count. */
function limitFaults({ grantTypes, limits }: ConnectorManifest): readonly Fault[] {
  const given = new Set(grantTypes.map((grantType) => credentialsOf[grantType]));
  return [...new Set(limits.flatMap(({ credentialKinds }) => credentialKinds ?? []))]
    .filter((kind) => !given.has(kind))
    .map((kind) => ({
      check: 'limits',
      message: `A limit rule is for ${kind} credentials, which no grant type of the manifest gives.`,
    }));
}

type Finding = Pick<Fault, 'check'> & { readonly problem: string };

function fieldFaults(objectType: ObjectType, { fields }: ObjectFeature): readonly Finding[] {
  const unified = unifiedFields(objectType);
  const missing = unified.filter((name) => !Object.hasOwn(fields, name));
  const unknown = Object.keys(fields).filter((name) => !unified.includes(name));
  const through = Object.entries(fields).flatMap(([name, { writtenThrough }]) =>
    writtenThrough === undefined || unified.includes(writtenThrough) ? [] : [[name, writtenThrough] as const],
  );
  return [
    ...missing.map((name) => `the features leave out the field "${name}".`),
    ...unknown.map((name) => `the features name "${name}", which is not a unified field.`),
    ...through.map(
      ([name, other]) => `the field "${name}" is written through "${other}", which is not a unified field.`,
    ),
  ].map((problem) => ({ check: 'fields', problem }));
}

/** A handler and the feature that goes with it are both there, or neither. */
function pairFault(check: Fault['check'], [handler, feature]: readonly [boolean, boolean], name: string): Finding[] {
  if (handler === feature) return [];
  const problem = handler ? `it has a ${name} handler but no ${check}.` : `it has ${check} but no ${name} handler.`;
  return [{ check, problem }];
}

function pairFaults(handler: Handler, features: ObjectFeature): readonly Finding[] {
  return [
    ...pairFault('deletion', [handler.delete !== undefined, features.deletion !== undefined], 'delete'),
    ...pairFault('search', [handler.search !== undefined, features.searchFields.length > 0], 'search'),
  ];
}

function concurrencyFaults(handler: Handler, features: ObjectFeature): readonly Finding[] {
  return features.optimisticConcurrency && handler.update === undefined
    ? [{ check: 'concurrency', problem: 'it has optimistic concurrency but no update handler.' }]
    : [];
}

function objectFaults(objectType: ObjectType, handler: Handler | undefined, features: ObjectFeature | undefined) {
  if (handler === undefined && features === undefined) return [];
  if (features === undefined) return [{ check: 'features', problem: 'it has handlers but no features.' } as const];
  if (handler === undefined) return [{ check: 'features', problem: 'it has features but no handlers.' } as const];
  return [
    ...fieldFaults(objectType, features),
    ...pairFaults(handler, features),
    ...concurrencyFaults(handler, features),
  ];
}

function versionObjectFaults(name: string, { objects, features }: ConnectorVersion): readonly Fault[] {
  return ObjectType.options.flatMap((objectType) =>
    objectFaults(objectType, objects[objectType], features[objectType]).map(({ check, problem }) => ({
      check,
      message: `Version "${name}", ${objectType}: ${problem}`,
      version: name,
      objectType,
    })),
  );
}

/**
 * Finds the faults in a connector's code that no connection could work around: a manifest that fails its schema,
 * versions that do not fit together, and handlers and features that disagree. An empty list means none were found.
 */
export function checkConnector(connector: Connector, options: JsonObject): readonly Fault[] {
  const configured = connector.configure(options);
  return [
    ...manifestFaults(connector.manifest),
    ...versionFaults(configured),
    ...grantFaults(connector.manifest.grantTypes, configured.auth),
    ...limitFaults(connector.manifest),
    ...Object.entries(configured.versions).flatMap(([name, version]) => versionObjectFaults(name, version)),
  ];
}
