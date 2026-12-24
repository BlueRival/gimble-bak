import { ConnectionData } from '../../src/model/connection.js';

const authorizationId = 'authorization-number-0001';

/** A saved connection with an OAuth grant. `changes` replaces parts of it. */
export function oauthConnection(changes: object = {}): ConnectionData {
  return ConnectionData.parse({
    format: 1,
    connectorId: 'acme-crm',
    connectorVersion: 'v2',
    tenant: { tenantId: 't-1', name: 'Example Ltd', attributes: {} },
    authorizationId,
    revision: 0,
    credentials: {
      kind: 'oauth',
      accessToken: 'access-0',
      accessTokenExpiresAt: '2026-01-01T01:00:00Z',
      refreshToken: 'refresh-0',
      attributes: {},
    },
    ...changes,
  });
}

/** A saved connection with an API key. */
export function keyConnection(changes: object = {}): ConnectionData {
  return oauthConnection({ credentials: { kind: 'api_key', apiKey: 'key-1', attributes: {} }, ...changes });
}
