// The facts about Pipedrive that do not depend on the options, from:
// https://pipedrive.readme.io/docs/marketplace-oauth-authorization (one company per grant, the refresh token)
// https://pipedrive.readme.io/docs/core-api-concepts-rate-limiting (burst limits per token, per 2 seconds)
import { ConnectorId } from '@gimble/server';
import type { ConnectorManifest } from '@gimble/server/connector';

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
  // The lowest plan's burst limits, which count per token: 80 for an OAuth app, 20 for an API token. Hosts on a higher
  // plan override them. Search has its own, lower limit on every plan and with every kind of token.
  limits: [
    { kind: 'rate', scope: 'grant', credentialKinds: ['oauth'], limit: 80, windowMs: 2000 },
    { kind: 'rate', scope: 'grant', credentialKinds: ['api_key'], limit: 20, windowMs: 2000 },
    {
      kind: 'rate',
      scope: 'grant',
      operations: ['company.search', 'contact.search', 'lead.search', 'deal.search'],
      limit: 10,
      windowMs: 2000,
    },
  ],
};
