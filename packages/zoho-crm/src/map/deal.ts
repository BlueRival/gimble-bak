// How Zoho CRM deals become unified deals and back, written from:
// https://github.com/zoho/zohocrm-typescript-sdk-8.0, core/com/zoho/crm/api/record/field.ts (the fields of Deals)
// https://www.zoho.com/crm/developer/docs/api/v8/insert-records.html (Stage and Pipeline are sent by name)
// Whether a deal is read with the stored or the shown name of its stage is not stated, so both are understood.
import { Deal, type DealUpdate, Decimal, type JsonObject, LocalDate } from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { pipelineSent } from '../pipeline.js';
import type { StageChoice } from '../vendor/pipeline.js';
import type { Row } from '../vendor/record.js';
import type { UnifiedFields } from './fields.js';
import { onlyPipeline, outcomeOf } from './pipeline.js';
import {
  clearedSent,
  currencyOf,
  currencySent,
  customSent,
  entry,
  invalid,
  joinParts,
  keptPart,
  numberAt,
  type Part,
  readCustom,
  text,
  type View,
} from './record.js';
import { instantOf } from './time.js';
import { linkedId } from './values.js';

export const dealUnified: UnifiedFields = {
  id: 'id',
  Created_Time: 'createdAt',
  Modified_Time: 'updatedAt',
  Deal_Name: 'name',
  Amount: 'amount',
  Probability: 'probability',
  Closing_Date: 'closeDate',
  Reason_For_Loss__s: 'lostReason',
  Account_Name: 'companyId',
  Contact_Name: 'contactIds',
  Owner: 'ownerId',
  Lead_Source: 'source',
  Pipeline: 'pipelineId',
  Stage: 'stageId',
};

const decimalAt = (record: Row, key: string) => Decimal.safeParse(String(numberAt(record, key))).data;

function amountOf(record: Row, view: View) {
  const amount = decimalAt(record, 'Amount');
  return amount === undefined ? undefined : { amount, ...entry('currency', currencyOf(record, view.settings)) };
}

/** The stored name behind a name that may be the shown one. */
function storedName(name: string | undefined, key: string, { definitions }: View): string | undefined {
  const options = definitions.find((definition) => definition.key === key)?.options ?? [];
  if (options.some((option) => option.key === name)) return name;
  return options.find(({ label }) => label === name)?.key ?? name;
}

function placeOf(record: Row, view: View, stages: readonly StageChoice[]) {
  const stageId = storedName(text(record, 'Stage'), 'Stage', view);
  const stage = stages.find(({ actual_value: key }) => key === stageId);
  return {
    pipelineId: storedName(text(record, 'Pipeline'), 'Pipeline', view) ?? onlyPipeline,
    stageId,
    outcome: outcomeOf(stage?.forecast_type),
  };
}

/** The unified deal of a deal. `stages` says how each stage ends. Deals have no status, so every one is active. */
export function dealOf(record: Row, view: View, stages: readonly StageChoice[]): Deal {
  const contact = linkedId(record['Contact_Name']);
  return Deal.parse({
    id: record.id,
    ...entry('createdAt', instantOf(text(record, 'Created_Time'))),
    ...entry('updatedAt', instantOf(text(record, 'Modified_Time'))),
    customFields: readCustom(record, view),
    name: text(record, 'Deal_Name') ?? record.id,
    ...entry('amount', amountOf(record, view)),
    ...entry('probability', decimalAt(record, 'Probability')),
    ...entry('closeDate', LocalDate.safeParse(text(record, 'Closing_Date')).data),
    ...entry('lostReason', text(record, 'Reason_For_Loss__s')),
    ...entry('companyId', linkedId(record['Account_Name'])),
    ...entry('ownerId', linkedId(record['Owner'])),
    ...entry('source', text(record, 'Lead_Source')),
    ...placeOf(record, view, stages),
    contactIds: contact === undefined ? [] : [contact],
    status: 'active',
  });
}

function contactSent(contactIds: DealUpdate['contactIds']): Part {
  if (contactIds === undefined) return { ok: true, value: {} };
  const [first, ...rest] = contactIds;
  if (rest.length > 0) return invalid('contactIds', 'This CRM links one contact to a deal. Send at most one.');
  return { ok: true, value: { Contact_Name: first === undefined ? null : { id: first } } };
}

function plainSent({ name, amount, probability, closeDate, companyId, ownerId, source }: DealUpdate): JsonObject {
  return {
    ...entry('Deal_Name', name),
    ...entry('Amount', amount === undefined ? undefined : Number(amount.amount)),
    ...entry('Probability', probability === undefined ? undefined : Number(probability)),
    ...entry('Closing_Date', closeDate),
    ...entry('Account_Name', companyId === undefined ? undefined : { id: companyId }),
    ...entry('Owner', ownerId === undefined ? undefined : { id: ownerId }),
    ...entry('Lead_Source', source),
  };
}

/** The deal fields to send for a create or an update of a deal. The fields to clear are emptied first. */
export function dealSent(changes: DealUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const { amount, lostReason } = changes;
  return joinParts([
    { ok: true, value: clearedSent(dealUnified, clear, view) },
    { ok: true, value: plainSent(changes) },
    { ok: true, value: { ...pipelineSent(changes.pipelineId), ...entry('Stage', changes.stageId) } },
    contactSent(changes.contactIds),
    keptPart('lostReason', entry('Reason_For_Loss__s', lostReason), view),
    customSent(changes.customFields, view),
    currencySent(view, [['amount', amount?.currency]], changes.customFields),
  ]);
}
