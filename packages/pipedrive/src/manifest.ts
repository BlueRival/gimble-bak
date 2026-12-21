// The facts about Pipedrive that do not depend on the options, from:
// https://pipedrive.readme.io/docs/marketplace-oauth-authorization (one company per grant, the refresh token)
// https://pipedrive.readme.io/docs/core-api-concepts-rate-limiting (burst limits per token, per 2 seconds)
import { ConnectorId } from 'gimble';
import type { ConnectorManifest } from 'gimble/connector';

export const manifest: ConnectorManifest = {
  id: ConnectorId.parse('pipedrive'),
  displayName: 'Pipedrive',
  tenancy: 'one_per_grant',
  grantTypes: ['authorization_code', 'api_key'],
  // The docs name no PKCE parameters.
  pkce: false,
  // A refresh returns the same refresh token, with its 60 days of validity started again.
  refreshTokenRotation: 'none',
  allowedHosts: ['oauth.pipedrive.com', 'api.pipedrive.com', '*.pipedrive.com'],
  // The lowest plan's burst limit for an OAuth app. Hosts on a higher plan, or using API tokens, override it.
  limits: [{ kind: 'rate', scope: 'tenant', limit: 80, windowMs: 2000 }],
};
