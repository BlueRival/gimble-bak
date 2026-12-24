// Owners to users, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owners
import { User } from '@gimble/server';
import type { Owner } from '../vendor/owner.js';
import { entry, instant } from './record.js';

const filled = (value: string | undefined) => (value === undefined || value.trim() === '' ? undefined : value);

/** The user an owner stands for. A deactivated owner is an archived user. */
export function userOf(owner: Owner): User {
  const firstName = filled(owner.firstName);
  const lastName = filled(owner.lastName);
  const email = filled(owner.email);
  const name = [firstName, lastName].filter((part) => part !== undefined).join(' ');
  return User.parse({
    id: owner.id,
    ...entry('createdAt', instant(owner.createdAt)),
    ...entry('updatedAt', instant(owner.updatedAt)),
    customFields: {},
    name: name === '' ? (email ?? owner.id) : name,
    ...entry('firstName', firstName),
    ...entry('lastName', lastName),
    ...entry('email', email),
    status: owner.archived ? 'archived' : 'active',
  });
}
