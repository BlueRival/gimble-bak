// Users can only be read. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/resources_sobject_retrieve_get.htm
// (GET sobjects/User/{id}?fields=)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (SystemModstamp misses some changes, so modified-since is best effort)
import type { ListQuery, Page, RemoteId, User } from '@gimble/server';
import { type CallContext, fail, type FeatureOf, type ObjectHandler, type Outcome } from '@gimble/server/connector';
import { rest, salesforceId } from './api.js';
import { classify, messages } from './classify.js';
import { readOnly } from './features.js';
import { userOf } from './map/user.js';
import { soqlTime } from './map/time.js';
import { queryPage, read } from './query.js';
import { emailMatch, searchBy } from './search.js';
import { SalesforceUser, userColumns } from './vendor/user.js';

function soqlOf(query: ListQuery, condition?: string): string {
  const active = query.includeArchived === true ? [] : ['IsActive = true'];
  const since = query.modifiedSince === undefined ? [] : [`SystemModstamp >= ${soqlTime(query.modifiedSince)}`];
  const filters = [...active, ...since, ...(condition === undefined ? [] : [condition])];
  const where = filters.length === 0 ? '' : ` WHERE ${filters.join(' AND ')}`;
  return `SELECT ${userColumns.join(', ')} FROM User${where} ORDER BY Id`;
}

function list(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<User>>> {
  const page = { operation: 'user.list', soql: soqlOf(query), ...(query.cursor ? { cursor: query.cursor } : {}) };
  return queryPage(ctx, page, { schema: SalesforceUser, map: userOf });
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<User>> {
  if (salesforceId.exec(id) === null) return fail('not_found', messages[404]);
  const request = { ...read(rest(ctx.credentials, `sobjects/User/${id}`), 'user.get') };
  const got = await ctx.http.json({ ...request, query: { fields: userColumns.join(',') } }, SalesforceUser, classify);
  return got.ok ? { ok: true, value: userOf(got.value.value) } : got;
}

/** The active users that meet a condition. */
function selected(ctx: CallContext, { condition, cursor }: { condition: string; cursor?: string }) {
  const page = { operation: 'user.search', soql: soqlOf({}, condition), ...(cursor === undefined ? {} : { cursor }) };
  return queryPage(ctx, page, { schema: SalesforceUser, map: userOf });
}

const search = searchBy<User>(selected, { email: emailMatch(({ email }) => (email === undefined ? [] : [email])) });

export const users: ObjectHandler<User, never, never> = { list, get, search };

export const userFeatures: FeatureOf<'user'> = {
  modifiedSince: 'best_effort',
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
    timeZone: readOnly,
  },
};
