// Where the Pipedrive API lives, from:
// https://pipedrive.readme.io/docs/marketplace-oauth-authorization (authorize and token URLs, api_domain)
// https://pipedrive.readme.io/docs/core-api-concepts-authentication (the shared host for API tokens)
// https://pipedrive.readme.io/docs/pipedrive-api-v2-migration-guide (the /api/v1 and /api/v2 path prefixes)
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (servers: https://api.pipedrive.com/v1)
import type { Credentials } from '@gimble/server/connector';

/** The name of the connector's one adapter: Pipedrive's API version 2, with version 1 where it has no endpoint. */
export const API_VERSION = 'v2';
/** The host for API tokens. An OAuth grant names its company's own host instead. */
export const API_BASE = 'https://api.pipedrive.com';
export const AUTHORIZE_URL = 'https://oauth.pipedrive.com/oauth/authorize';
export const TOKEN_URL = 'https://oauth.pipedrive.com/oauth/token';

/** The host a grant's requests go to: the company host from the token response, or the shared host. */
export const hostOf = (credentials: Credentials) => credentials.attributes['apiDomain'] ?? API_BASE;

/**
 * The address of a version 1 path, such as `users/me`. On the shared host it is under /v1: the leads are not found
 * under /api/v1 there (seen on 2026-12-23).
 */
export function v1(credentials: Credentials, path: string): string {
  const host = hostOf(credentials);
  return host === API_BASE ? `${host}/v1/${path}` : `${host}/api/v1/${path}`;
}

/** The address of a version 2 path, such as `organizations`. */
export const v2 = (credentials: Credentials, path: string) => `${hostOf(credentials)}/api/v2/${path}`;
