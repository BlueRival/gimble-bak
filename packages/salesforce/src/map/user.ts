// Salesforce users to unified users, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/sforce_api_objects_user.htm
// (Name is FirstName and LastName together; IsActive says whether the user can sign in)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (SystemModstamp changes when a user or an automated process changes the record)
import { User } from '@gimble/server';
import type { SalesforceUser } from '../vendor/user.js';
import { instantOf } from './time.js';

const entry = <T>(key: string, value: T | undefined) => (value === undefined ? {} : { [key]: value });
const filled = (value: string | null | undefined) =>
  value === null || value === undefined || value.trim() === '' ? undefined : value;

/** The unified user. A user who cannot sign in is an archived user. */
export function userOf(user: SalesforceUser): User {
  const email = filled(user.Email);
  return User.parse({
    id: user.Id,
    ...entry('createdAt', instantOf(user.CreatedDate)),
    ...entry('updatedAt', instantOf(user.SystemModstamp)),
    customFields: {},
    name: filled(user.Name) ?? email ?? user.Id,
    ...entry('firstName', filled(user.FirstName)),
    ...entry('lastName', filled(user.LastName)),
    ...entry('email', email),
    status: user.IsActive ? 'active' : 'archived',
    ...entry('timeZone', filled(user.TimeZoneSidKey)),
  });
}
