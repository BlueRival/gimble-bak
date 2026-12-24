// Where the API of an account is, written from these sections of https://developers.freshworks.com/crm/api/:
// #authentication (all addresses start with the bundle alias, on myfreshworks.com or freshworks.com)
// #create_appointment (how an appointment names an attendee who is a user)

/** The name of the connector's one adapter. The API has no versions, so it is named for its path. */
export const API_VERSION = 'crm-sales';

const address = /^(?:https:\/\/)?([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.(?:my)?freshworks\.com)(?:\/.*)?$/;

/** The host of an account, from its bundle alias or the address of any of its pages. */
export const bundleAliasOf = (typed: string): string | undefined => address.exec(typed.trim().toLowerCase())?.[1];

interface Grant {
  readonly attributes: Readonly<Record<string, string>>;
}

/** The address of a path, such as `contacts/1`. */
export const urlOf = ({ attributes }: Grant, path: string) =>
  `https://${attributes['bundleAlias'] ?? ''}/crm/sales/api/${path}`;

/** What the API calls a user where it names the kind of a record. */
export const USER_TYPE = 'FdMultitenant::User';
