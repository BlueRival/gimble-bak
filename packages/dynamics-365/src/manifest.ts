// The facts about Dynamics 365 Sales that do not depend on the options, from:
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (PKCE, for every app)
// https://learn.microsoft.com/en-us/entra/identity-platform/refresh-tokens (a refresh token is replaced on every use)
// api-limits (for each user: 6,000 requests in
// five minutes, and 52 at once)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { ConnectorId } from '@gimble/server';
import type { ConnectorManifest } from '@gimble/server/connector';
import { allowedHosts } from './api.js';

export const manifest: ConnectorManifest = {
  id: ConnectorId.parse('dynamics-365'),
  displayName: 'Dynamics 365 Sales',
  tenancy: 'one_per_grant',
  grantTypes: ['authorization_code'],
  pkce: true,
  refreshTokenRotation: 'every_refresh',
  allowedHosts,
  // One grant is one user. The third limit, on the time requests take to run, is not counted here: its 429 is retried.
  limits: [
    { kind: 'rate', scope: 'grant', limit: 6000, windowMs: 300_000 },
    { kind: 'concurrency', scope: 'grant', limit: 50 },
  ],
};
