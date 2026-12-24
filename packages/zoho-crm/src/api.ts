// Where the Zoho CRM API lives, from:
// https://www.zoho.com/crm/developer/docs/api/v8/multi-dc.html (one accounts server and API domain per data center)
// https://www.zoho.com/crm/developer/docs/api/v8/access-refresh.html (www., sandbox. and developer. hosts)
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, routes/dc/*_data_center.ts (the hosts of every data center)
import type { Credentials } from '@gimble/server/connector';

/** The REST API version every call uses, and the name of the connector's one adapter. */
export const API_VERSION = 'v8';

/** Every data center, by the name its redirect gives in `location`: its accounts server and the domain of its API. */
export const dataCenters = {
  us: { accounts: 'accounts.zoho.com', api: 'zohoapis.com' },
  eu: { accounts: 'accounts.zoho.eu', api: 'zohoapis.eu' },
  in: { accounts: 'accounts.zoho.in', api: 'zohoapis.in' },
  au: { accounts: 'accounts.zoho.com.au', api: 'zohoapis.com.au' },
  jp: { accounts: 'accounts.zoho.jp', api: 'zohoapis.jp' },
  cn: { accounts: 'accounts.zoho.com.cn', api: 'zohoapis.com.cn' },
  sa: { accounts: 'accounts.zoho.sa', api: 'zohoapis.sa' },
  ca: { accounts: 'accounts.zohocloud.ca', api: 'zohoapis.ca' },
} as const;
export type DataCenter = (typeof dataCenters)[keyof typeof dataCenters];
export type DataCenterName = keyof typeof dataCenters;

const environments = ['www', 'sandbox', 'developer'] as const;

/** The API hosts of a data center, one per environment. */
export const apiHosts = ({ api }: DataCenter) => environments.map((environment) => `${environment}.${api}`);

/** Every host the connector may call: the accounts server and the API hosts of each data center. */
export const allowedHosts = Object.values(dataCenters).flatMap((center) => [center.accounts, ...apiHosts(center)]);

export const authorizeUrl = ({ accounts }: DataCenter) => `https://${accounts}/oauth/v2/auth`;
export const tokenUrl = ({ accounts }: DataCenter) => `https://${accounts}/oauth/v2/token`;
export const revokeUrl = ({ accounts }: DataCenter) => `https://${accounts}/oauth/v2/token/revoke`;

/** What sign-in asks for, from https://www.zoho.com/crm/developer/docs/api/v8/scopes.html */
export const scopes = [
  'ZohoCRM.modules.ALL',
  'ZohoCRM.users.READ',
  'ZohoCRM.org.READ',
  'ZohoCRM.settings.ALL',
  'ZohoCRM.coql.READ',
  'ZohoCRM.notifications.CREATE',
  'ZohoCRM.notifications.DELETE',
  'ZohoSearch.securesearch.READ',
].join(',');

/** The value of the authorization header that carries an access token. */
export const authorization = (accessToken: string) => `Zoho-oauthtoken ${accessToken}`;

/** The address of a REST path, such as `org`, at the API domain the sign-in gave. */
export const rest = (credentials: Credentials, path: string) =>
  `${credentials.attributes['apiDomain'] ?? ''}/crm/${API_VERSION}/${path}`;
