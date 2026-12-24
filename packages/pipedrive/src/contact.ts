// The contact handlers: Pipedrive persons. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /persons/search: fields email, phone and name,
// exact_match "not case sensitive", limit up to 100; contact sync for birthday, job_title and postal_address)
import type { Contact, ContactCreate, ContactUpdate, Page, SearchQuery } from '@gimble/server';
import {
  type CallContext,
  fail,
  type FeatureOf,
  normalizeEmail,
  normalizeName,
  type ObjectHandler,
  type Outcome,
  phoneDigits,
} from '@gimble/server/connector';
import { classify } from './classify.js';
import { readOnly, readWrite } from './features.js';
import { contactOf, newPersonSent, personSent } from './map/contact.js';
import { nextOf, recordHandlers, request } from './records.js';
import { type FoundPerson, Person, PersonSearch } from './vendor/person.js';

/** The most hits on one page of a search. */
const maxSearch = 100;

const handlers = recordHandlers<Person, Contact, ContactUpdate>({
  objectType: 'contact',
  path: 'persons',
  schema: Person,
  read: contactOf,
  sent: personSent,
  sentNew: newPersonSent,
});

/** Whether a hit holds exactly the value asked for, by the normalizer of its field. */
const matchers = {
  email: (value: string) => (hit: FoundPerson) =>
    (hit.emails ?? []).some((email) => normalizeEmail(email) === normalizeEmail(value)),
  phone: (value: string) => (hit: FoundPerson) =>
    (hit.phones ?? []).some((phone) => phoneDigits(phone) === phoneDigits(value)),
  name: (value: string) => (hit: FoundPerson) => normalizeName(hit.name ?? '') === normalizeName(value),
} as const;

type Searched = keyof typeof matchers;

/** Finds the ids of the persons that hold exactly the value asked for. The vendor match ignores case. */
async function matching(ctx: CallContext, query: SearchQuery, field: Searched) {
  const { value, cursor, pageSize } = query;
  const sent = {
    ...request(ctx, 'contact.search', 'persons/search'),
    query: {
      term: value,
      fields: field,
      exact_match: 'true',
      limit: String(Math.min(pageSize ?? maxSearch, maxSearch)),
      ...(cursor === undefined ? {} : { cursor }),
    },
  };
  const got = await ctx.http.json(sent, PersonSearch, classify);
  if (!got.ok) return got;
  const matches = matchers[field](value);
  const items = got.value.value.data?.items ?? [];
  const ids = items.filter(({ item }) => matches(item)).map(({ item }) => String(item.id));
  return { ok: true, value: { ids, next: nextOf(got.value.value.additional_data?.next_cursor) } } as const;
}

async function search(ctx: CallContext, query: SearchQuery): Promise<Outcome<Page<Contact>>> {
  if (query.field === 'domain') return fail('unsupported', 'This CRM searches contacts by email, phone or name.');
  const matched = await matching(ctx, query, query.field);
  return matched.ok ? handlers.found(ctx, matched.value) : matched;
}

export const contacts: ObjectHandler<Contact, ContactCreate, ContactUpdate> = {
  list: handlers.list,
  get: (ctx, id, { fields }) => handlers.get(ctx, id, fields),
  create: handlers.create,
  update: (ctx, id, { changes, options }) => handlers.update(ctx, id, { changes, clear: options.clear ?? [] }),
  delete: (ctx, id) => handlers.remove(ctx, id),
  search,
};

/**
 * What contacts support. Pipedrive takes a title, birthday or address only from accounts with contact sync turned on
 * and answers 403 to the others, so they are read and not written.
 */
export const contactFeatures: FeatureOf<'contact'> = {
  modifiedSince: 'reliable',
  searchFields: ['email', 'phone', 'name'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  fields: {
    name: readOnly,
    firstName: { ...readWrite, clearable: false },
    lastName: { ...readWrite, clearable: false },
    title: readOnly,
    ownerId: { ...readWrite, clearable: false },
    companyId: readWrite,
    birthday: readOnly,
    emails: { ...readWrite, clearable: false },
    phones: { ...readWrite, clearable: false },
    addresses: readOnly,
    status: readOnly,
  },
};
