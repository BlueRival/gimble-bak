// Users can only be read. Written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users: every user in one answer; GET /users/{id})
import type { ListQuery, Page, RemoteId, User } from '@gimble/server';
import {
  type CallContext,
  fail,
  type FeatureOf,
  type HttpRequest,
  type ObjectHandler,
  type Outcome,
} from '@gimble/server/connector';
import { v1 } from './api.js';
import { classify, messages } from './classify.js';
import { readOnly } from './features.js';
import { userOf } from './map/user.js';
import { OneUser, UserList } from './vendor/user.js';

const userId = /^\d+$/;

const read = (ctx: CallContext, operation: string, path: string): HttpRequest => ({
  method: 'GET',
  url: v1(ctx.credentials, path),
  operation,
  retrySafe: true,
  auth: 'grant',
});

/** Every user comes in one answer, so a list has one page. Inactive users come only when asked. */
async function list(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<User>>> {
  const got = await ctx.http.json(read(ctx, 'user.list', 'users'), UserList, classify);
  if (!got.ok) return got;
  const people = (got.value.value.data ?? []).filter((user) => query.includeArchived === true || user.active_flag);
  return { ok: true, value: { items: people.map(userOf) } };
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<User>> {
  if (userId.exec(id) === null) return fail('not_found', messages[404]);
  const got = await ctx.http.json(read(ctx, 'user.get', `users/${id}`), OneUser, classify);
  return got.ok ? { ok: true, value: userOf(got.value.value.data) } : got;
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
    firstName: { ...readOnly, readable: false },
    lastName: { ...readOnly, readable: false },
    email: readOnly,
    status: readOnly,
    timeZone: readOnly,
  },
};
