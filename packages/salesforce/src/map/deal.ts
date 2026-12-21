// How Salesforce opportunities become unified deals and back, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_opportunity.htm (Name, StageName and CloseDate are required; Amount, Probability,
// AccountId, OwnerId, LeadSource; IsClosed and IsWon are set by the stage only; ContactId is the primary contact,
// read only, so it is never sent), and page sforce_api_objects_opportunitycontactrole.htm (ContactId, IsPrimary:
// one primary contact)
// https://developer.salesforce.com/docs/atlas.en-us.soql_sosl.meta/soql_sosl/ (the SOQL and SOSL Reference), page
// sforce_api_calls_soql_relationships_query_using.htm (a subquery reads the child records of each record; the
// relationship of a standard object is the plural of the child object's name)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/system_fields.htm
// (Id, CreatedDate, SystemModstamp)
import { Deal, type DealUpdate, Decimal, type JsonObject, LocalDate } from 'gimble';
import type { Outcome } from 'gimble/connector';
import { z } from 'zod';
import type { SObject } from '../vendor/sobject.js';
import type { UnifiedFields } from './fields.js';
import { pipelineId } from './pipeline.js';
import {
  clearedSent,
  currencyOf,
  customSent,
  entry,
  invalid,
  joinParts,
  numberAt,
  type Part,
  readCustom,
  sameCurrency,
  text,
  type View,
  writableAmount,
} from './record.js';
import { instantOf } from './time.js';

/** The unified fields that are one text field each and can be written, with the field. */
const textFields = {
  name: 'Name',
  stageId: 'StageName',
  closeDate: 'CloseDate',
  companyId: 'AccountId',
  ownerId: 'OwnerId',
  source: 'LeadSource',
} as const;

export const dealUnified: UnifiedFields = {
  Id: 'id',
  CreatedDate: 'createdAt',
  SystemModstamp: 'updatedAt',
  ...Object.fromEntries(Object.entries(textFields).map(([field, key]) => [key, field])),
  Amount: 'amount',
  Probability: 'probability',
  IsClosed: 'outcome',
  IsWon: 'outcome',
  ContactId: 'contactIds',
};

/** The subquery that reads the contact roles of each deal. */
const contactRoles = '(SELECT ContactId, IsPrimary FROM OpportunityContactRoles)';

/** The columns to read for a deal: its fields, and its contact roles. */
export const dealColumns = (columns: readonly string[]): readonly string[] => [...columns, contactRoles];

const Roles = z.looseObject({
  OpportunityContactRoles: z.looseObject({
    records: z.array(z.looseObject({ ContactId: z.string().min(1), IsPrimary: z.boolean() })),
  }),
});

/** The contacts of a deal, the primary one first. */
function contactsOf(record: SObject): readonly string[] {
  const roles = Roles.safeParse(record);
  if (!roles.success) return [];
  const rows = roles.data.OpportunityContactRoles.records;
  return [...rows.filter((row) => row.IsPrimary), ...rows.filter((row) => !row.IsPrimary)].map((row) => row.ContactId);
}

const flag = (record: SObject, key: string) => Object.entries(record).some(([name, value]) => name === key && value);

function outcomeOf(record: SObject) {
  if (!flag(record, 'IsClosed')) return 'open';
  return flag(record, 'IsWon') ? 'won' : 'lost';
}

function detailsOf(record: SObject, view: View) {
  const amount = Decimal.safeParse(String(numberAt(record, 'Amount')));
  const probability = Decimal.safeParse(String(numberAt(record, 'Probability')));
  const closeDate = LocalDate.safeParse(text(record, 'CloseDate'));
  const currency = currencyOf(record, view.settings);
  return {
    ...entry('amount', amount.success ? { amount: amount.data, ...entry('currency', currency) } : undefined),
    ...entry('probability', probability.success ? probability.data : undefined),
    ...entry('closeDate', closeDate.success ? closeDate.data : undefined),
    ...entry('companyId', text(record, 'AccountId')),
    ...entry('ownerId', text(record, 'OwnerId')),
    ...entry('source', text(record, 'LeadSource')),
  };
}

/**
 * The unified deal of an opportunity. Salesforce has one list of stages, so every deal is in the one pipeline, and
 * its stage is the stage name it holds. Opportunities have no status, so every one is active.
 */
export function dealOf(record: SObject, view: View): Deal {
  return Deal.parse({
    id: record.Id,
    ...entry('createdAt', instantOf(text(record, 'CreatedDate'))),
    ...entry('updatedAt', instantOf(text(record, 'SystemModstamp'))),
    customFields: readCustom(record, view),
    name: text(record, 'Name') ?? record.Id,
    ...detailsOf(record, view),
    pipelineId,
    stageId: text(record, 'StageName'),
    outcome: outcomeOf(record),
    contactIds: contactsOf(record),
    status: 'active',
  });
}

function detailsSent(changes: DealUpdate, view: View): Part {
  const { amount, probability } = changes;
  if (amount !== undefined && !writableAmount(amount.currency, view.settings)) return invalid('amount', sameCurrency);
  const texts = Object.entries(textFields).flatMap(([field, key]) => {
    const value = Object.entries(changes).find(([name]) => name === field)?.[1];
    return typeof value === 'string' ? [[key, value] as const] : [];
  });
  const value = {
    ...Object.fromEntries(texts),
    ...entry('Amount', amount === undefined ? undefined : Number(amount.amount)),
    ...entry('Probability', probability === undefined ? undefined : Number(probability)),
  };
  return { ok: true, value };
}

/**
 * The opportunity fields to send for a create or an update of a deal. The pipeline is not sent: there is one. The
 * fields to clear are emptied first. The contacts are not an opportunity field: their roles are written apart.
 */
export function dealSent(changes: DealUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const cleared = clear.filter((field) => field !== 'contactIds');
  return joinParts([
    { ok: true, value: clearedSent(dealUnified, cleared, view) },
    detailsSent(changes, view),
    customSent(changes.customFields, view),
  ]);
}
