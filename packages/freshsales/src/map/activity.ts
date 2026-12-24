// The link of a task, an appointment and a note, written from these sections of
// https://developers.freshworks.com/crm/api/:
// #tasks and #notes (targetable_type: Contact, SalesAccount or Deal; one record; read as targetable, with a type
// such as contact)
import type { RecordRef } from '@gimble/server';
import { z } from 'zod';
import { Id, type Row } from '../vendor/record.js';
import { idPart, invalid, joinParts, type Part, valueAt } from './record.js';

const vendorTypes = { contact: 'Contact', company: 'SalesAccount', deal: 'Deal' } as const;
const isLinkable = (type: string): type is keyof typeof vendorTypes => Object.hasOwn(vendorTypes, type);
const objectTypes = new Map<string, RecordRef['objectType']>([
  ['contact', 'contact'],
  ['salesaccount', 'company'],
  ['deal', 'deal'],
]);

const Target = z.looseObject({ type: z.string(), id: Id });

/** The record an activity is about. */
export function linksOf(record: Row): readonly RecordRef[] {
  const target = Target.safeParse(valueAt(record, 'targetable')).data;
  const objectType = objectTypes.get(target?.type.toLowerCase().replaceAll('_', '') ?? '');
  return target === undefined || objectType === undefined ? [] : [{ objectType, id: target.id }];
}

export function linksSent(links: readonly RecordRef[] | undefined): Part {
  if (links === undefined) return { ok: true, value: {} };
  const [first, another] = links;
  if (another !== undefined) return invalid('links.1', 'This CRM links an activity to one record. Give one link.');
  if (first === undefined) return invalid('links', 'This CRM links every activity to a record. Give one link.');
  if (!isLinkable(first.objectType)) {
    return invalid('links.0', 'An activity links to a contact, a company or a deal. Give one of those.');
  }
  const target = { targetable_type: vendorTypes[first.objectType] };
  return joinParts([{ ok: true, value: target }, idPart('links.0', 'targetable_id', first.id)]);
}
