// Users can only be read. Written from:
// https://www.zoho.com/crm/developer/docs/api/v8/get-users.html (GET /users with type, page and per_page up to 200;
// GET /users/{id})
import type { ListQuery, Page, RemoteId, User } from '@gimble/server';
import { type CallContext, fail, type FeatureOf, type ObjectHandler, type Outcome } from '@gimble/server/connector';
import { messages } from './classify.js';
import { readMaybe } from './coql.js';
import { readOnly } from './features.js';
import { userOf } from './map/user.js';
import { badPage, nextPage, pageNumber, request } from './records.js';
import { zohoId } from './vendor/record.js';
import { Users } from './vendor/user.js';

async function list(ctx: CallContext, { includeArchived, cursor = '1' }: ListQuery): Promise<Outcome<Page<User>>> {
  if (!pageNumber.test(cursor)) return badPage();
  const query = { type: includeArchived === true ? 'AllUsers' : 'ActiveUsers', page: cursor, per_page: '200' };
  const got = await readMaybe(ctx, { ...request(ctx, 'user.list', 'users'), query }, Users);
  if (!got.ok) return got;
  if (got.value === undefined) return { ok: true, value: { items: [] } };
  return { ok: true, value: { items: got.value.users.map(userOf), ...nextPage(cursor, got.value.info) } };
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<User>> {
  if (!zohoId.test(id)) return fail('not_found', messages.missing);
  const got = await readMaybe(ctx, request(ctx, 'user.get', `users/${id}`), Users);
  if (!got.ok) return got;
  const user = got.value?.users[0];
  return user === undefined ? fail('not_found', messages.missing) : { ok: true, value: userOf(user) };
}

export const users: ObjectHandler<User, never, never> = { list, get };

export const userFeatures: FeatureOf<'user'> = {
  modifiedSince: 'none',
  searchFields: [],
  searchConsistency: 'eventual',
  customFields: false,
  optimisticConcurrency: false,
  fields: {
    name: readOnly,
    firstName: readOnly,
    lastName: readOnly,
    email: readOnly,
    status: readOnly,
    timeZone: readOnly,
  },
};
