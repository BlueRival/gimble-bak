// What Salesforce tasks and calls share: both are Task rows. Written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_task.htm (WhoId, a contact or a lead; WhatId, a record such as an account or an
// opportunity; OwnerId, a user or a queue)
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/ (the SOQL and SOSL Reference), page
// sforce_api_calls_soql_relationships_understanding.htm (Who.Type, What.Type and Owner.Type: the object a
// polymorphic field points to)
import type { ObjectType, RecordRef } from '@gimble/server';
import { z } from 'zod';
import type { SObject } from '../vendor/sobject.js';
import { invalid, type Part, text } from './record.js';

/** The columns to read for an activity: its fields, and the kinds of its owner and of the records it links to. */
export const activityColumns = (columns: readonly string[]): readonly string[] => [
  ...columns,
  'Owner.Type',
  'Who.Type',
  'What.Type',
];

const whoTypes: Readonly<Record<string, ObjectType>> = { Contact: 'contact', Lead: 'lead' };
const whatTypes: Readonly<Record<string, ObjectType>> = { Account: 'company', Opportunity: 'deal' };

const Kinds = z.looseObject({
  Owner: z.looseObject({ Type: z.string() }).nullish(),
  Who: z.looseObject({ Type: z.string() }).nullish(),
  What: z.looseObject({ Type: z.string() }).nullish(),
});

/** The links of an activity. A link to a record that has no unified type is left out. */
export function linksOf(record: SObject): readonly { readonly objectType: ObjectType; readonly id: string }[] {
  const kinds = Kinds.safeParse(record);
  const who = kinds.success ? kinds.data.Who?.Type : undefined;
  const what = kinds.success ? kinds.data.What?.Type : undefined;
  const pairs = [
    [text(record, 'WhoId'), who === undefined ? undefined : whoTypes[who]],
    [text(record, 'WhatId'), what === undefined ? undefined : whatTypes[what]],
  ] as const;
  return pairs.flatMap(([id, objectType]) =>
    id === undefined || objectType === undefined ? [] : [{ objectType, id }],
  );
}

/** The owner of an activity when it is a user: a queue is not a user. */
export function ownerOf(record: SObject): string | undefined {
  const kinds = Kinds.safeParse(record);
  return kinds.success && kinds.data.Owner?.Type === 'User' ? text(record, 'OwnerId') : undefined;
}

const oneEach = 'This links to at most one contact or lead, and at most one company or deal.';

/** The links of a write that go in the field holding the given kinds of record. */
const linksOfKinds = (links: readonly RecordRef[], kinds: Readonly<Record<string, ObjectType>>) =>
  links.filter(({ objectType }) => Object.values(kinds).includes(objectType));

/** The id of the one link given, or null to empty the field. */
const idOf = (links: readonly { readonly id: string }[]) => links[0]?.id ?? null;

/** The links of a write, as WhoId and WhatId. */
export function linksSent(links: readonly RecordRef[] | undefined): Part {
  if (links === undefined) return { ok: true, value: {} };
  const [who, what] = [linksOfKinds(links, whoTypes), linksOfKinds(links, whatTypes)];
  const fits = who.length <= 1 && what.length <= 1 && links.length === who.length + what.length;
  if (!fits) return invalid('links', oneEach);
  return { ok: true, value: { WhoId: idOf(who), WhatId: idOf(what) } };
}
