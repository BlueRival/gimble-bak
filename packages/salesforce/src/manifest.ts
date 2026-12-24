// The facts about Salesforce that do not depend on the options, from:
// https://login.salesforce.com/.well-known/openid-configuration (code_challenge_methods_supported: S256)
// https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-refresh-token-flow.md (refresh)
// https://developer.salesforce.com/docs/atlas.en-us.salesforce_app_limits_cheatsheet.meta/ (the Developer Limits and
// Allocations Quick Reference), page salesforce_app_limits_cheatsheet/salesforce_app_limits_platform_api.htm
// (the daily API request limit and the long-running request limit)
import { ConnectorId } from '@gimble/server';
import type { ConnectorManifest } from '@gimble/server/connector';

export const manifest: ConnectorManifest = {
  id: ConnectorId.parse('salesforce'),
  displayName: 'Salesforce',
  tenancy: 'one_per_grant',
  grantTypes: ['authorization_code'],
  pkce: true,
  // The docs do not say whether a refresh returns a new refresh token.
  refreshTokenRotation: 'unknown',
  allowedHosts: ['login.salesforce.com', '*.my.salesforce.com'],
  // The limits of Developer Edition, the edition of a free sandbox org. Production orgs get more by edition and
  // licenses, so hosts override them. Salesforce counts only requests that run over 20 seconds toward the concurrency
  // limit, so counting every request is a safe upper bound.
  limits: [
    { kind: 'daily_quota', scope: 'tenant', limit: 15_000 },
    { kind: 'concurrency', scope: 'tenant', limit: 5 },
  ],
};
