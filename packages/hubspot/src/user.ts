// Users are HubSpot owners, which can only be read. Written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owners
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owner
import type { ListQuery, ObjectCapabilities, Page, RemoteId, SearchQuery, User } from 'gimble';
import {
  type CallContext,
  decodeCursor,
  encodeCursor,
  fail,
  type HttpRequest,
  normalizeEmail,
  type ObjectHandler,
  type Outcome,
} from 'gimble/connector';
import { z } from 'zod';
import { OWNERS_URL } from './api.js';
import { classify, messages } from './classify.js';
import { entry } from './map/record.js';
import { userOf } from './map/user.js';
import { Owner, OwnerPage } from './vendor/owner.js';
import { readOnly, unreadable } from './features.js';

/** HubSpot's default page size of owners. It states no maximum, so the connector never asks for more. */
const maxPage = 100;

/** Where a list goes on: among the active owners or the deactivated ones, and HubSpot's paging position. */
const Position = z.strictObject({ archived: z.boolean(), after: z.string().min(1).exactOptional() });
type Position = z.infer<typeof Position>;

interface Ask extends Position {
  readonly operation: string;
  readonly limit: number;
  readonly email?: string;
}

interface Owners {
  readonly people: readonly Owner[];
  readonly after?: string;
}

/** A queue is an owner records can be assigned to, but not a person who signs in. */
const isPerson = ({ type }: Owner) => type !== 'QUEUE';
const notFound = () => fail('not_found', messages[404]);
const ownerId = /^\d+$/;

function positionOf(cursor: string | undefined): Outcome<Position> {
  return cursor === undefined ? { ok: true, value: { archived: false } } : decodeCursor(cursor, Position);
}

async function ownerPage(ctx: CallContext, ask: Ask): Promise<Outcome<Owners>> {
  const { operation, archived, after, limit, email } = ask;
  const query = { limit: String(limit), ...(archived ? { archived: 'true' } : {}), ...entry('after', after) };
  const sent: HttpRequest = {
    method: 'GET',
    url: OWNERS_URL,
    operation,
    retrySafe: true,
    auth: 'grant',
    query: { ...query, ...entry('email', email) },
  };
  const got = await ctx.http.json(sent, OwnerPage, classify);
  if (!got.ok) return got;
  const { results, paging } = got.value.value;
  return { ok: true, value: { people: results.filter(isPerson), ...entry('after', paging?.next?.after) } };
}

/** The next page: further on in the same owners, else the deactivated owners after the active ones when asked. */
function nextCursor({ archived }: Position, after: string | undefined, includeArchived: boolean): string | undefined {
  if (after !== undefined) return encodeCursor({ archived, after });
  return includeArchived && !archived ? encodeCursor({ archived: true }) : undefined;
}

async function list(ctx: CallContext, query: ListQuery): Promise<Outcome<Page<User>>> {
  const position = positionOf(query.cursor);
  if (!position.ok) return position;
  const limit = Math.min(query.pageSize ?? maxPage, maxPage);
  const got = await ownerPage(ctx, { operation: 'user.list', ...position.value, limit });
  if (!got.ok) return got;
  const next = nextCursor(position.value, got.value.after, query.includeArchived === true);
  return { ok: true, value: { items: got.value.people.map(userOf), ...entry('nextCursor', next) } };
}

async function ownerAt(ctx: CallContext, id: string, archived: boolean): Promise<Outcome<Owner>> {
  const sent: HttpRequest = {
    method: 'GET',
    url: `${OWNERS_URL}/${id}`,
    operation: 'user.get',
    retrySafe: true,
    auth: 'grant',
    ...(archived ? { query: { archived: 'true' } } : {}),
  };
  const got = await ctx.http.json(sent, Owner, classify);
  return got.ok ? { ok: true, value: got.value.value } : got;
}

/** An active owner, else a deactivated one: records keep the ids of owners who were deactivated. */
async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<User>> {
  if (ownerId.exec(id) === null) return notFound();
  const active = await ownerAt(ctx, id, false);
  const found = !active.ok && active.error.code === 'not_found' ? await ownerAt(ctx, id, true) : active;
  if (!found.ok) return found;
  return isPerson(found.value) ? { ok: true, value: userOf(found.value) } : notFound();
}

/** Active owners with the email address. HubSpot filters by it, and only the same address is kept. */
async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<User>>> {
  const position = positionOf(query.cursor);
  if (!position.ok) return position;
  const email = normalizeEmail(query.value);
  const limit = Math.min(query.pageSize ?? maxPage, maxPage);
  const { after } = position.value;
  const got = await ownerPage(ctx, {
    operation: 'user.search',
    archived: false,
    limit,
    email,
    ...entry('after', after),
  });
  if (!got.ok) return got;
  const items = got.value.people.filter((owner) => normalizeEmail(owner.email ?? '') === email).map(userOf);
  return { ok: true, value: { items, ...entry('nextCursor', nextCursor(position.value, got.value.after, false)) } };
}

export const users: ObjectHandler<User, never, never> = { list, get, search };

export const userFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'none',
  searchFields: ['email'],
  searchConsistency: 'eventual',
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
