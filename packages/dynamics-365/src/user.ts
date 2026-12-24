// Users can only be read. Written from:
// reference/entities/systemuser (isdisabled; applicationid is set on a user that stands for an application)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { User } from '@gimble/server';
import { fail, type FeatureOf, type ObjectHandler } from '@gimble/server/connector';
import { readOnly, unreadable } from './features.js';
import { entry, text } from './map/record.js';
import { instantOf } from './map/time.js';
import { quoted } from './query.js';
import { recordHandlers } from './records.js';
import type { Row } from './vendor/record.js';

/** The unified user. A disabled user is an archived one. */
export function userOf(record: Row): User {
  const email = text(record, 'internalemailaddress');
  return User.parse({
    id: record.id,
    ...entry('createdAt', instantOf(text(record, 'createdon'))),
    ...entry('updatedAt', instantOf(text(record, 'modifiedon'))),
    customFields: {},
    name: text(record, 'fullname') ?? email ?? record.id,
    ...entry('firstName', text(record, 'firstname')),
    ...entry('lastName', text(record, 'lastname')),
    ...entry('email', email),
    status: record['isdisabled'] === true ? 'archived' : 'active',
  });
}

const handlers = recordHandlers<User, never>({
  objectType: 'user',
  read: userOf,
  sent: () => ({ ok: true, value: {} }),
  columns: ['fullname', 'firstname', 'lastname', 'internalemailaddress', 'isdisabled'],
  active: 'isdisabled eq false',
  fields: false,
});

const people = 'applicationid eq null';

export const users: ObjectHandler<User, never, never> = {
  list: (ctx, query) => handlers.list(ctx, { ...query, condition: people }),
  get: handlers.get,
  search: async (ctx, { field, value, cursor }) => {
    if (field !== 'email') return fail('unsupported', 'This CRM searches users by email only.');
    const condition = `${people} and internalemailaddress eq ${quoted(value.trim())}`;
    return handlers.search(ctx, { condition, ...(cursor === undefined ? {} : { cursor }) });
  },
};

export const userFeatures: FeatureOf<'user'> = {
  modifiedSince: 'reliable',
  searchFields: ['email'],
  searchConsistency: 'immediate',
  customFields: false,
  optimisticConcurrency: false,
  fields: {
    name: readOnly,
    firstName: readOnly,
    lastName: readOnly,
    email: readOnly,
    status: readOnly,
    timeZone: unreadable,
  },
};
