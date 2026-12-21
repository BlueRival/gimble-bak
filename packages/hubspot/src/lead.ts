// The lead handlers. A lead keeps its own name, label and custom fields; the person it is (names, job title, contact
// points) lives on its primary contact, which every lead is created with. Written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/leads/guide (create needs `hs_lead_name` and an
// association to an existing contact)
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide (578 "Lead to
// primary contact")
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import {
  type Contact,
  type ContactUpdate,
  type Lead,
  type LeadCreate,
  type LeadUpdate,
  type ObjectCapabilities,
  RemoteId,
  type SearchQuery,
  type UpdateOptions,
} from 'gimble';
import { type CallContext, fail, type LeadHandler, normalizeName, type Outcome } from 'gimble/connector';
import { leadContacts } from './contact.js';
import { readOnly, readWrite, unreadable } from './features.js';
import { leadToContact, type Links, primaryContacts } from './links.js';
import type { Person } from './map/contact.js';
import { leadName, leadOf, leadProperties } from './map/lead.js';
import { entry } from './map/record.js';
import { objectHandler, type Matcher, type ObjectSpec } from './object.js';
import { peopleOf } from './people.js';

/** The person of each lead's primary contact, by lead id. */
async function leadPeople(ctx: CallContext, ids: readonly string[]): Promise<Outcome<Links<Person>>> {
  const primary = await primaryContacts(ctx, ids);
  if (!primary.ok) return primary;
  const people = await peopleOf(ctx, [...primary.value.values()]);
  if (!people.ok) return people;
  const found = [...primary.value].flatMap(([id, contactId]) => {
    const person = people.value.get(contactId);
    return person === undefined ? [] : [[id, person] as const];
  });
  return { ok: true, value: new Map(found) };
}

/** The HubSpot filter for a search by name, and the test each record it returns must pass to be an exact match. */
function matcherOf({ value }: SearchQuery): Matcher {
  const name = normalizeName(value);
  return {
    filter: { propertyName: leadName, operator: 'EQ', value },
    matches: ({ properties }) => normalizeName(properties[leadName] ?? '') === name,
  };
}

const spec: ObjectSpec<Lead, LeadUpdate, Person> = {
  objectType: 'lead',
  path: 'leads',
  modifiedProperty: 'hs_lastmodifieddate',
  links: leadPeople,
  read: leadOf,
  properties: leadProperties,
  matcherOf,
};
const base = objectHandler<Lead, LeadCreate, LeadUpdate, Person>(spec);

/** The unified fields a lead keeps on its primary contact. */
const personFields: readonly string[] = ['firstName', 'lastName', 'title', 'emails', 'phones', 'addresses'];

/** The changes to the person of a lead, which go to its primary contact. */
function personChanges({ firstName, lastName, title, emails, phones, addresses }: LeadUpdate): ContactUpdate {
  return {
    ...(firstName === undefined ? {} : { firstName }),
    ...(lastName === undefined ? {} : { lastName }),
    ...(title === undefined ? {} : { title }),
    ...(emails === undefined ? {} : { emails }),
    ...(phones === undefined ? {} : { phones }),
    ...(addresses === undefined ? {} : { addresses }),
  };
}

const personFrom = ({ firstName, lastName, title, emails, phones, addresses }: Contact): Person => ({
  ...entry('firstName', firstName),
  ...entry('lastName', lastName),
  ...entry('title', title),
  emails,
  phones,
  addresses,
});

/**
 * Creates the contact the lead is, then the lead, named after the contact and associated to it as its primary contact.
 * When the lead cannot be made, the failure names the contact that was.
 */
async function create(ctx: CallContext, changes: LeadCreate): Promise<Outcome<Lead>> {
  const contact = await leadContacts.create(ctx, personChanges(changes));
  if (!contact.ok) return contact;
  const { id, name } = contact.value;
  const made = objectHandler<Lead, LeadCreate, LeadUpdate, Person>({
    ...spec,
    created: () => ({
      ok: true,
      value: {
        properties: { [leadName]: name },
        associations: [{ id, typeId: leadToContact.typeId }],
        linked: personFrom(contact.value),
      },
    }),
  });
  const lead = await made.create(ctx, changes);
  return lead.ok ? lead : { ...lead, error: { ...lead.error, partial: [{ objectType: 'contact', id }] } };
}

/** Writes the changes to the person of a lead to its primary contact. */
async function updatePerson(
  ctx: CallContext,
  id: RemoteId,
  { changes, clear }: { readonly changes: ContactUpdate; readonly clear: readonly string[] },
) {
  const primary = await primaryContacts(ctx, [id]);
  if (!primary.ok) return primary;
  const contactId = primary.value.get(id);
  if (contactId === undefined)
    return fail('not_found', 'No lead with a primary contact has this id. Check the id; the lead may be deleted.');
  return leadContacts.update(ctx, RemoteId.parse(contactId), { changes, options: { clear } });
}

/** Writes the person fields to the primary contact, then the rest to the lead, and reads the lead back. */
async function update(
  ctx: CallContext,
  id: RemoteId,
  { changes, options }: { readonly changes: LeadUpdate; readonly options: UpdateOptions },
): Promise<Outcome<Lead>> {
  const clear = options.clear ?? [];
  const person = personChanges(changes);
  const personClear = clear.filter((field) => personFields.includes(field));
  if (Object.keys(person).length > 0 || personClear.length > 0) {
    const done = await updatePerson(ctx, id, { changes: person, clear: personClear });
    if (!done.ok) return done;
  }
  const ownClear = clear.filter((field) => !personFields.includes(field));
  const own = Object.keys(changes).some((field) => !personFields.includes(field)) || ownClear.length > 0;
  return own ? base.update(ctx, id, { changes, options: { clear: ownClear } }) : base.get(ctx, id, {});
}

export const leads: LeadHandler = { ...base, create, update };

/** What leads support. */
export const leadFeatures: Omit<ObjectCapabilities, 'operations'> = {
  modifiedSince: 'best_effort',
  searchFields: ['name'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  fields: {
    name: readOnly,
    firstName: readWrite,
    lastName: readWrite,
    title: readWrite,
    ownerId: unreadable,
    companyName: unreadable,
    website: unreadable,
    source: unreadable,
    leadStatus: readWrite,
    emails: { ...readWrite, clearable: false },
    phones: { ...readWrite, clearable: false },
    addresses: { ...readWrite, clearable: false },
    converted: unreadable,
    convertedAt: unreadable,
    convertedContactId: unreadable,
    convertedCompanyId: unreadable,
    convertedDealId: unreadable,
    status: readOnly,
  },
};
