// The facts about HubSpot that do not depend on the options, from:
// https://developers.hubspot.com/docs/developer-tooling/platform/usage-guidelines
// https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/oauth/working-with-oauth
import { ConnectorId } from '@gimble/server';
import type { ConnectorManifest } from '@gimble/server/connector';

export const manifest: ConnectorManifest = {
  id: ConnectorId.parse('hubspot'),
  displayName: 'HubSpot',
  tenancy: 'one_per_grant',
  grantTypes: ['authorization_code', 'api_key'],
  pkce: false,
  refreshTokenRotation: 'unknown',
  allowedHosts: ['api.hubapi.com', 'api.hubspot.com'],
  // The limits of a marketplace app. A service key or a private app overrides them per connection (see the README).
  limits: [
    { kind: 'rate', scope: 'tenant', limit: 110, windowMs: 10_000 },
    {
      kind: 'rate',
      scope: 'tenant',
      operations: [
        'company.search',
        'contact.search',
        'lead.search',
        'note.search',
        'task.search',
        'call.search',
        'meeting.search',
        'email.search',
      ],
      limit: 5,
      windowMs: 1000,
    },
  ],
};
