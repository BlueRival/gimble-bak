import { z } from 'zod';
import { AuthorizationId, ConnectorId, Instant, TenantId } from './primitives.js';

/** Values a connector keeps for itself, such as the address of the tenant. Only the connector reads them. */
export const Attributes = z.record(z.string(), z.string()).readonly();
export type Attributes = z.infer<typeof Attributes>;

export const Credentials = z.discriminatedUnion('kind', [
  z
    .strictObject({
      kind: z.literal('oauth'),
      accessToken: z.string().min(1),
      /** Absent when the vendor does not say. The token is then refreshed only after it is refused. */
      accessTokenExpiresAt: Instant.exactOptional(),
      refreshToken: z.string().min(1).exactOptional(),
      refreshTokenExpiresAt: Instant.exactOptional(),
      scopes: z.array(z.string()).readonly().exactOptional(),
      attributes: Attributes,
    })
    .readonly(),
  z.strictObject({ kind: z.literal('api_key'), apiKey: z.string().min(1), attributes: Attributes }).readonly(),
]);
export type Credentials = z.infer<typeof Credentials>;

export const TenantSummary = z
  .strictObject({ tenantId: TenantId, name: z.string().exactOptional(), attributes: Attributes })
  .readonly();
export type TenantSummary = z.infer<typeof TenantSummary>;

const limitScope = {
  scope: z.enum(['tenant', 'grant', 'app']),
  /** The operations the rule counts, such as "contact.search". Absent means every request of the connection. */
  operations: z.array(z.string().min(1)).readonly().exactOptional(),
  /** The kinds of credentials the rule counts for, such as a lower limit for API keys. Absent means every kind. */
  credentialKinds: z
    .array(z.enum(['oauth', 'api_key']))
    .readonly()
    .exactOptional(),
  limit: z.number().int().positive(),
};
export const LimitRule = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('rate'), ...limitScope, windowMs: z.number().int().positive() }).readonly(),
  z.strictObject({ kind: z.literal('concurrency'), ...limitScope }).readonly(),
  z.strictObject({ kind: z.literal('daily_quota'), ...limitScope }).readonly(),
]);
export type LimitRule = z.infer<typeof LimitRule>;

/** The remaining quota of one kind, as the CRM last reported it. */
export const QuotaReading = z
  .strictObject({
    rule: z.enum(['rate', 'daily_quota']),
    remaining: z.number().nonnegative(),
    limit: z.number().nonnegative().exactOptional(),
    resetsAt: Instant.exactOptional(),
  })
  .readonly();
export type QuotaReading = z.infer<typeof QuotaReading>;

/** What a sign-in gives: the credentials, and the accounts they reach. */
export const SignedIn = z
  .strictObject({ credentials: Credentials, tenants: z.array(TenantSummary).readonly() })
  .readonly();
export type SignedIn = z.infer<typeof SignedIn>;

/** What is inside a `SavedConnection`. */
export const ConnectionData = z
  .strictObject({
    format: z.literal(1),
    connectorId: ConnectorId,
    connectorVersion: z.string().min(1),
    tenant: TenantSummary,
    limitsOverride: z.array(LimitRule).readonly().exactOptional(),
    /** New at each sign-in. */
    authorizationId: AuthorizationId,
    /** Goes up by one at each token refresh. */
    revision: z.number().int().nonnegative(),
    credentials: Credentials,
  })
  .readonly();
export type ConnectionData = z.infer<typeof ConnectionData>;

/** What an operator can read about a saved connection. It holds no credentials. */
export const ConnectionSummary = z
  .strictObject({
    connectorId: ConnectorId,
    connectorVersion: z.string().min(1),
    tenantId: TenantId,
    tenantName: z.string().exactOptional(),
    /** The limits set for this connection, or those of the connector when none are set. */
    limits: z.array(LimitRule).readonly(),
  })
  .readonly();
export type ConnectionSummary = z.infer<typeof ConnectionSummary>;
