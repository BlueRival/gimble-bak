// How opportunities become unified deals and back, written from:
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/opportunity (statecode 0 open, 1 won, 2
// lost; estimatedvalue, which the vendor works out from the products unless
// isrevenuesystemcalculated is false; estimatedclosedate; actualclosedate; closeprobability; parentaccountid and
// parentcontactid)
import { Deal, type DealUpdate, Decimal, type JsonObject, RemoteId } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { tables } from '../tables.js';
import type { Row } from '../vendor/record.js';
import { baseOf, baseUnified, ownerSent } from './base.js';
import type { UnifiedFields } from './fields.js';
import { fieldLinkSent, type Relationship } from './links.js';
import { endStage, outsidePlace } from './pipeline.js';
import {
  amountAt,
  clearedSent,
  currencySent,
  customSent,
  entry,
  invalid,
  joinParts,
  linkedId,
  numberAt,
  type Part,
  text,
  type View,
} from './record.js';
import { dateOf } from './time.js';

const links: readonly Relationship[] = [
  { column: 'parentaccountid', table: 'account', name: 'parentaccountid' },
  { column: 'parentcontactid', table: 'contact', name: 'parentcontactid' },
];

export const opportunityUnified: UnifiedFields = {
  ...baseUnified,
  opportunityid: 'id',
  name: 'name',
  estimatedvalue: 'amount',
  closeprobability: 'probability',
  estimatedclosedate: 'closeDate',
  parentaccountid: 'companyId',
  parentcontactid: 'contactIds',
  statecode: 'outcome',
};

/** The place of an opportunity in its flow, which deal.ts adds to the row. */
export const placeColumn = 'gimble.place';
const Place = z.object({ pipelineId: RemoteId, stageId: RemoteId });
export type Place = z.infer<typeof Place>;

export const outcomeOf = (state: number | undefined) => (['open', 'won', 'lost'] as const)[state ?? 0] ?? 'open';

function placeOf(record: Row) {
  const outcome = outcomeOf(numberAt(record, 'statecode'));
  const { pipelineId, stageId } = Place.safeParse(record[placeColumn]).data ?? outsidePlace;
  return { pipelineId, stageId: outcome === 'open' ? stageId : endStage(outcome, pipelineId), outcome };
}

/** The unified deal of an opportunity. */
export function dealOf(record: Row, view: View): Deal {
  const contact = linkedId(record, 'parentcontactid');
  const place = placeOf(record);
  const closed = place.outcome === 'open' ? undefined : dateOf(text(record, 'actualclosedate'));
  return Deal.parse({
    ...baseOf(record, view),
    name: text(record, 'name') ?? record.id,
    ...entry('amount', amountAt(record, 'estimatedvalue', view)),
    ...entry('probability', Decimal.safeParse(String(numberAt(record, 'closeprobability'))).data),
    ...entry('closeDate', closed ?? dateOf(text(record, 'estimatedclosedate'))),
    ...entry('companyId', linkedId(record, 'parentaccountid')),
    ...place,
    contactIds: contact === undefined ? [] : [contact],
    status: 'active',
  });
}

function contactSent(contactIds: DealUpdate['contactIds']): Part {
  if (contactIds === undefined) return { ok: true, value: {} };
  const [first, ...rest] = contactIds;
  if (rest.length > 0) return invalid('contactIds', 'This CRM links one contact to a deal. Send at most one.');
  if (first === undefined) return { ok: true, value: { parentcontactid: null } };
  return fieldLinkSent('contactIds.0', 'parentcontactid', { table: tables.contact, id: first });
}

function amountSent(amount: DealUpdate['amount']): JsonObject {
  return amount === undefined ? {} : { estimatedvalue: Number(amount.amount), isrevenuesystemcalculated: false };
}

function probabilitySent(probability: string | undefined): Part {
  if (probability === undefined) return { ok: true, value: {} };
  const value = Number(probability);
  if (!Number.isInteger(value)) return invalid('probability', 'This CRM keeps a probability as a whole number.');
  return { ok: true, value: { closeprobability: value } };
}

/** The opportunity columns to send. The stage is not one of them: deal.ts moves the deal in its flow. */
export function dealSent(changes: DealUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const plain = { ...entry('name', changes.name), ...entry('estimatedclosedate', changes.closeDate) };
  return joinParts([
    { ok: true, value: clearedSent(opportunityUnified, clear, links) },
    { ok: true, value: { ...plain, ...amountSent(changes.amount) } },
    probabilitySent(changes.probability),
    fieldLinkSent('companyId', 'parentaccountid', { table: tables.company, id: changes.companyId }),
    contactSent(changes.contactIds),
    ownerSent(changes.ownerId),
    customSent(changes, view),
    currencySent(view, changes),
  ]);
}
