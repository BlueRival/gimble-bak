// The facts about Zoho CRM that do not depend on the options, from:
// https://www.zoho.com/crm/developer/docs/api/v8/multi-dc.html (the hosts of each data center)
// https://www.zoho.com/crm/developer/docs/api/v8/api-limits.html (concurrent calls per organization by edition, 5 on
// the lowest; at most 10 at once of queries and lead conversions)
import { ConnectorId } from '@gimble/server';
import type { ConnectorManifest } from '@gimble/server/connector';
import { allowedHosts } from './api.js';

export const manifest: ConnectorManifest = {
  id: ConnectorId.parse('zoho-crm'),
  displayName: 'Zoho CRM',
  tenancy: 'one_per_grant',
  grantTypes: ['authorization_code'],
  // The docs name no PKCE parameters.
  pkce: false,
  // The sample answer to a refresh holds no refresh token; the docs do not say that it never does.
  refreshTokenRotation: 'unknown',
  allowedHosts,
  limits: [
    // The lowest edition's limit. Hosts on a higher edition override it.
    { kind: 'concurrency', scope: 'tenant', limit: 5 },
    {
      kind: 'concurrency',
      scope: 'tenant',
      operations: [
        ...['company', 'contact', 'lead', 'deal', 'task', 'call', 'meeting'].map((object) => `${object}.list`),
        ...['company', 'contact', 'lead', 'deal'].map((object) => `${object}.search`),
        'lead.convert',
      ],
      limit: 10,
    },
  ],
};
