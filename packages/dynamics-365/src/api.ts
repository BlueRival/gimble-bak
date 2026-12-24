// Where the Dataverse Web API lives, from:
// https://learn.microsoft.com/en-us/power-apps/developer/data-platform/webapi/compose-http-requests-handle-errors
// (https://<org>.api.<region>.dynamics.com/api/data/v9.2, and the headers every request sends)
// https://learn.microsoft.com/en-us/power-platform/admin/new-datacenter-regions (the regions: crm, crm2, crm3, ...)
// https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow (the sign-in addresses;
// `organizations` admits every work account and no personal one)
import type { Credentials } from '@gimble/server/connector';

/** The Web API version every call uses, and the name of the connector's one adapter. */
export const API_VERSION = 'v9.2';

const LOGIN_HOST = 'login.microsoftonline.com';
export const allowedHosts = [LOGIN_HOST, '*.dynamics.com'];
export const authorizeUrl = `https://${LOGIN_HOST}/organizations/oauth2/v2.0/authorize`;
export const tokenUrl = `https://${LOGIN_HOST}/organizations/oauth2/v2.0/token`;

/** The address users open their environment at, such as `https://example.crm4.dynamics.com`. */
const environment = /^https:\/\/([a-z0-9-]+)\.(crm\d*)\.dynamics\.com$/;

/** The origin of the environment in the address a user pastes, whatever page of it they copied. */
export function environmentOf(address: string): string | undefined {
  const typed = address.trim();
  const url = URL.parse(typed.includes('://') ? typed : `https://${typed}`);
  return url !== null && environment.test(url.origin) ? url.origin : undefined;
}

/** The address of the API of an environment. */
export const apiOf = (environmentUrl: string) =>
  `${environmentUrl.replace(environment, 'https://$1.api.$2.dynamics.com')}/api/data/${API_VERSION}`;

/** The address of a path of the API, such as `accounts`, in the environment of the credentials. */
export const rest = ({ attributes }: Pick<Credentials, 'attributes'>, path: string) =>
  `${apiOf(attributes['environmentUrl'] ?? '')}/${path}`;

/** The namespace of the names the API gives to types and functions. */
export const namespace = 'Microsoft.Dynamics.CRM';
const lookupNote = `${namespace}.lookuplogicalname`;
/** The preference that asks for the table each lookup points to, and the name it comes under. */
export const lookupPreference = `odata.include-annotations="${lookupNote}"`;
export const lookupTableAt = (column: string) => `${column}@${lookupNote}`;

/** The headers that go with the access token on every request. */
export const versionHeaders = {
  accept: 'application/json',
  'odata-maxversion': '4.0',
  'odata-version': '4.0',
} as const;
