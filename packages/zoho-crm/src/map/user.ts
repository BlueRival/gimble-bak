// Zoho CRM users to unified users, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-users.html
import { User } from '@gimble/server';
import type { ZohoUser } from '../vendor/user.js';
import { entry } from './record.js';
import { instantOf } from './time.js';

const filled = (value: string | null | undefined) => (value?.trim() ? value : undefined);

/** The unified user. A user who is not active is an archived user. */
export function userOf(user: ZohoUser): User {
  const email = filled(user.email);
  return User.parse({
    id: user.id,
    ...entry('createdAt', instantOf(user.created_time)),
    ...entry('updatedAt', instantOf(user.Modified_Time)),
    customFields: {},
    name: filled(user.full_name) ?? email ?? user.id,
    ...entry('firstName', filled(user.first_name)),
    ...entry('lastName', filled(user.last_name)),
    ...entry('email', email),
    status: user.status === 'active' ? 'active' : 'archived',
    ...entry('timeZone', filled(user.time_zone)),
  });
}
