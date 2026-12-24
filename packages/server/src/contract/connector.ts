import { z } from 'zod';
import {
  type Attributes,
  type Credentials,
  LimitRule,
  type SignedIn,
  type TenantSummary,
} from '../model/connection.js';
import type { FieldDefinition } from '../model/fields.js';
import {
  type DeletedRecord,
  FieldCapability,
  type ListQuery,
  type ObjectCapabilities,
  type ObjectType,
  type Page,
  type SearchQuery,
} from '../model/operations.js';
import type { Lead, LeadConvert, LeadConvertResult, LeadCreate, LeadUpdate } from '../model/people.js';
import { ConnectorId, CurrencyCode, type Instant, type RemoteId } from '../model/primitives.js';
import type { InputField } from '../model/setup.js';
import type { DeleteOptions, UpdateOptions } from '../model/shared.js';
import type { ChangesHandler } from './changes.js';
import type { HttpClient } from './http.js';
import type { JsonObject } from './json.js';
import type { CreateOf, RecordOf, UnifiedField, UpdateOf } from './objects.js';
import type { Outcome } from './outcome.js';
import type { Clock, Logger } from './services.js';

const hostPattern = /^(\*\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

/** What is true of a connector in every version. */
export const ConnectorManifest = z
  .strictObject({
    id: ConnectorId,
    /** A label for people, for example in a list of systems to connect. */
    displayName: z.string().min(1),
    tenancy: z.enum(['one_per_grant', 'many_per_grant']),
    /** The ways to sign in: the kinds of `SetupPlan`. */
    grantTypes: z.array(z.enum(['authorization_code', 'api_key'])).readonly(),
    /** Whether the sign-in uses PKCE. Gimble makes the verifier and the challenge (S256). */
    pkce: z.boolean(),
    refreshTokenRotation: z.enum(['every_refresh', 'periodic', 'none', 'unknown']),
    /**
     * The hosts that may receive credentials: exact names, or suffixes such as "*.example.com", which does not match
     * "example.com" itself.
     */
    allowedHosts: z.array(z.string().regex(hostPattern)).min(1).readonly(),
    limits: z.array(LimitRule).readonly(),
  })
  .readonly();
export type ConnectorManifest = z.infer<typeof ConnectorManifest>;

/** What a connector declares for one unified field: its capability, before core narrows it for the tenant. */
export const FieldFeature = FieldCapability.unwrap()
  .extend({
    /**
     * The unified field whose vendor field takes a write of this one, when that is not the vendor field that backs
     * this one on read. Core then narrows this field by the tenant's definitions of that field.
     */
    writtenThrough: z.string().exactOptional(),
  })
  .readonly();
export type FieldFeature = z.infer<typeof FieldFeature>;

type FeatureSettings = Omit<ObjectCapabilities, 'operations' | 'fields'>;

/** What one object of any type supports in one connector version. The operations follow from the handlers. */
export type ObjectFeature = FeatureSettings & {
  /** One entry for each unified field of the object, by its name. */
  readonly fields: Readonly<Record<string, FieldFeature>>;
};

/** What the objects of type `K` support: `ObjectFeature` with exactly the unified fields of that type. */
export type FeatureOf<K extends ObjectType> = FeatureSettings & {
  readonly fields: Readonly<Record<UnifiedField<K>, FieldFeature & { readonly writtenThrough?: UnifiedField<K> }>>;
};

/** What each object supports in one connector version. */
export type ObjectFeatures = { readonly [K in ObjectType]?: FeatureOf<K> };

/** Settings of the tenant that mappings need. */
export const TenantSettings = z
  .strictObject({
    defaultCurrency: CurrencyCode.exactOptional(),
    multiCurrency: z.boolean().exactOptional(),
    /** An IANA time zone name. */
    timeZone: z.string().exactOptional(),
  })
  .readonly();
export type TenantSettings = z.infer<typeof TenantSettings>;

/** What an auth function may use. `http` refuses requests with `auth: 'grant'`. */
export interface AuthContext {
  readonly http: HttpClient;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly signal: AbortSignal;
}

/** What loading field definitions may use. */
export interface FieldsContext extends AuthContext {
  readonly tenant: TenantSummary;
  /** Refreshed when needed. */
  readonly credentials: Credentials;
}

/** Field definitions and settings of the tenant, from the cache of the handle. */
export interface FieldCache {
  definitions: (objectType: ObjectType) => Promise<Outcome<readonly FieldDefinition[]>>;
  settings: () => Promise<Outcome<TenantSettings>>;
}

/** What an object handler may use. `http` adds the grant. */
export interface CallContext extends FieldsContext {
  readonly fields: FieldCache;
}

/** How to sign in, as the answers of the user decide. `attributes` is for the connector itself. */
export type SetupPlan =
  | { readonly kind: 'authorization_code'; readonly attributes: Attributes }
  | { readonly kind: 'api_key'; readonly apiKey: string; readonly attributes: Attributes };

export interface ConnectorSetup {
  /** What to ask the user before sign-in. Empty when nothing is needed. */
  inputs: () => readonly InputField[];
  /** Checks the answers. An answer that is wrong returns `validation_failed` with the input key as the path. */
  plan: (values: Readonly<Record<string, string>>) => Outcome<SetupPlan>;
}

export interface AuthorizationInput {
  readonly redirectUri: string;
  readonly state: string;
  readonly pkceChallenge?: string;
  readonly attributes: Attributes;
}

export interface ExchangeInput {
  readonly redirectUri: string;
  /** The query parameters the browser came back with. */
  readonly callbackParams: Readonly<Record<string, string>>;
  readonly pkceVerifier?: string;
  readonly attributes: Attributes;
}

export interface ConnectorAuth {
  /** Builds the address of the sign-in page. */
  authorizationUrl?: (input: AuthorizationInput) => string;
  /** Exchanges the code for credentials. */
  exchange?: (ctx: AuthContext, input: ExchangeInput) => Promise<Outcome<SignedIn>>;
  /**
   * Returns `auth_required` when the grant is no longer valid. Gimble then stops using it. Credentials without a
   * refresh token mean that the old one stays valid.
   */
  refresh?: (ctx: AuthContext, credentials: Credentials) => Promise<Outcome<Credentials>>;
  /** Checks an API key with one cheap request. */
  verifyApiKey?: (
    ctx: AuthContext,
    input: { readonly apiKey: string; readonly attributes: Attributes },
  ) => Promise<Outcome<SignedIn>>;
  /** How the credentials go on a request. */
  apply: (credentials: Credentials) => {
    readonly headers?: Readonly<Record<string, string>>;
    readonly query?: Readonly<Record<string, string>>;
  };
  /** Absent when the vendor has no way to revoke. */
  revoke?: (ctx: AuthContext, credentials: Credentials) => Promise<Outcome<void>>;
}

export type ReadOptions = Pick<ListQuery, 'fields'>;
export interface DeletedQuery {
  readonly since: Instant;
  readonly cursor?: string;
}

/**
 * The operations of one object. A method that is absent is not supported. `nextCursor` is any text that lets the
 * same method continue; Gimble wraps it before the application sees it.
 */
export interface ObjectHandler<R, C, U> {
  list?: (ctx: CallContext, query: ListQuery) => Promise<Outcome<Page<R>>>;
  get?: (ctx: CallContext, id: RemoteId, options: ReadOptions) => Promise<Outcome<R>>;
  create?: (ctx: CallContext, input: C) => Promise<Outcome<R>>;
  update?: (
    ctx: CallContext,
    id: RemoteId,
    input: { readonly changes: U; readonly options: UpdateOptions },
  ) => Promise<Outcome<R>>;
  delete?: (ctx: CallContext, id: RemoteId, options: DeleteOptions) => Promise<Outcome<void>>;
  search?: (ctx: CallContext, query: SearchQuery) => Promise<Outcome<Page<R>>>;
  listDeleted?: (ctx: CallContext, query: DeletedQuery) => Promise<Outcome<Page<DeletedRecord>>>;
}

export interface LeadHandler extends ObjectHandler<Lead, LeadCreate, LeadUpdate> {
  convert?: (ctx: CallContext, id: RemoteId, input: LeadConvert) => Promise<Outcome<LeadConvertResult>>;
}

export type ObjectHandlers = {
  readonly [K in ObjectType]?: K extends 'lead' ? LeadHandler : ObjectHandler<RecordOf<K>, CreateOf<K>, UpdateOf<K>>;
};

export interface FieldsHandler {
  /**
   * One page of the fields of one object in this tenant, standard and custom. Core asks for the next page with the
   * page's `nextCursor` until a page has none, and keeps the whole list.
   */
  list: (ctx: FieldsContext, objectType: ObjectType, cursor?: string) => Promise<Outcome<Page<FieldDefinition>>>;
  settings: (ctx: FieldsContext) => Promise<Outcome<TenantSettings>>;
}

/** The adapter for one version of the vendor's API. */
export interface ConnectorVersion {
  readonly features: ObjectFeatures;
  readonly objects: ObjectHandlers;
  readonly fields: FieldsHandler;
  /** Removes what the plan or permissions of one connection do not allow. */
  narrow?: (ctx: CallContext, features: ObjectFeatures) => Promise<Outcome<ObjectFeatures>>;
}

/** A connector together with its options. */
export interface ConfiguredConnector {
  readonly setup: ConnectorSetup;
  readonly auth: ConnectorAuth;
  readonly versions: Readonly<Record<string, ConnectorVersion>>;
  /** The version of new connections. A key of `versions`. */
  readonly defaultVersion: string;
  /** Absent when the vendor cannot tell the application about changes, or the options do not allow it. */
  readonly changes?: ChangesHandler;
}

/** The one interface between Gimble and a vendor. */
export interface Connector {
  readonly manifest: ConnectorManifest;
  /** Checks the options and builds the parts that need them. Throws `UsageError` when the options are wrong. */
  configure: (options: JsonObject) => ConfiguredConnector;
}
