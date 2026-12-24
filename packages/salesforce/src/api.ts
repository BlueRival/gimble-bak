// Where the Salesforce API lives, from:
// https://login.salesforce.com/.well-known/openid-configuration (the authorize, token and revoke paths)
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_query.htm (the /services/data path)
// https://developer.salesforce.com/docs/platform/mobile-sdk/guide/oauth-revoking-tokens.md (revoke at My Domain)
import type { Credentials } from '@gimble/server/connector';

/** The REST API version every call uses, and the name of the connector's one adapter. */
export const API_VERSION = 'v67.0';
/** Where users sign in when the options name no other host. */
export const LOGIN_HOST = 'login.salesforce.com';

export const authorizeUrl = (loginHost: string) => `https://${loginHost}/services/oauth2/authorize`;
export const tokenUrl = (loginHost: string) => `https://${loginHost}/services/oauth2/token`;

/** The org's own host, from the token response. Every call after sign-in goes to it. */
export const instanceOf = (credentials: Credentials) => credentials.attributes['instanceUrl'] ?? '';

export const revokeUrl = (credentials: Credentials) => `${instanceOf(credentials)}/services/oauth2/revoke`;

/** A REST path from the root of the host, such as `/services/data/v67.0/query`, as a composite subrequest names it. */
export const restPath = (path: string) => `/services/data/${API_VERSION}/${path}`;

/** The address of a REST path, such as `query`. */
export const rest = (credentials: Credentials, path: string) => `${instanceOf(credentials)}${restPath(path)}`;

/** The address of a path the API gave back, such as a `nextRecordsUrl`, which starts at `/services/data`. */
export const given = (credentials: Credentials, path: string) => `${instanceOf(credentials)}${path}`;

/** A record id: 15 letters and digits, or 18 with the check letters, from
 * https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/field_types.htm */
export const salesforceId = /^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/;
