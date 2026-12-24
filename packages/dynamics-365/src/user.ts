// Users can only be read. Written from:
// reference/entities/systemuser (isdisabled; applicationid is set on a user that stands for an application)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { User } from '@gimble/server';
import type { FeatureOf, ObjectHandler } from '@gimble/server/connector';
import { readOnly, unreadable } from './features.js';
import { entry, text } from './map/record.js';
import { instantOf } from './map/time.js';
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
};

export const userFeatures: FeatureOf<'user'> = {
  modifiedSince: 'reliable',
  searchFields: [],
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
