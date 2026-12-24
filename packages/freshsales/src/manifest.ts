// The facts about Freshsales that do not depend on the options, from:
// https://developers.freshworks.com/crm/api/#authentication (one API key for each user)
// https://crmsupport.freshworks.com/support/solutions/articles/50000010025 (the limits by plan)
import { ConnectorId } from '@gimble/server';
import type { ConnectorManifest } from '@gimble/server/connector';

const minuteMs = 60 * 1000;

export const manifest: ConnectorManifest = {
  id: ConnectorId.parse('freshsales'),
  displayName: 'Freshsales',
  tenancy: 'one_per_grant',
  grantTypes: ['api_key'],
  pkce: false,
  refreshTokenRotation: 'none',
  allowedHosts: ['*.myfreshworks.com', '*.freshworks.com'],
  // The limits of the lowest plans. Hosts on a higher plan override them.
  limits: [
    { kind: 'rate', scope: 'tenant', limit: 400, windowMs: minuteMs },
    { kind: 'rate', scope: 'tenant', limit: 1000, windowMs: 60 * minuteMs },
  ],
};
