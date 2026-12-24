// How deals become unified deals and back, written from these sections of https://developers.freshworks.com/crm/api/:
// #deals (the fields; amount and an account are mandatory; expected_close and closed_date are dates)
// #create_deal (contacts_added_list) and #update_a_deal (contacts_removed_list)
import {
  CurrencyCode,
  Deal,
  type DealUpdate,
  type FieldDefinition,
  type JsonObject,
  type JsonValue,
} from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import { type Body, Id, type Row } from '../vendor/record.js';
import type { UnifiedFields } from './fields.js';
import {
  baseOf,
  clearedSent,
  customSent,
  decimalAt,
  type Edit,
  entry,
  idPart,
  idsSent,
  invalid,
  joinParts,
  linkedId,
  linkedRows,
  type Part,
  text,
  valueAt,
  type View,
} from './record.js';
import { outcomeOf } from './stage.js';
import { dateOf } from './time.js';

export const dealUnified: UnifiedFields = {
  id: 'id',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  name: 'name',
  amount: 'amount',
  currency_id: 'amount',
  deal_pipeline_id: 'pipelineId',
  deal_stage_id: 'stageId',
  probability: 'probability',
  expected_close: 'closeDate',
  deal_reason_id: 'lostReason',
  sales_account_id: 'companyId',
  owner_id: 'ownerId',
  lead_source_id: 'source',
};

const idsIn = (value: JsonValue | undefined) => linkedRows(value)?.map(({ id }) => id);

/**
 * A deal with its account and contacts in `sales_account_id` and `contact_ids`. The docs do not show how the related
 * records come: as ids, inside the deal, or beside it, which says whose they are only when `body` has one deal.
 */
export function dealJoined(row: Row, body: Body | undefined): Row {
  const accountId =
    linkedId(row, 'sales_account_id') ??
    idsIn([valueAt(row, 'sales_account') ?? null])?.[0] ??
    idsIn(body?.['sales_accounts'])?.[0];
  return { ...row, ...entry('sales_account_id', accountId), contact_ids: contactsIn(row, body) ?? null };
}

/** The contacts of a deal, or undefined when the answer does not say. */
function contactsIn(row: Row, body: Body | undefined) {
  const own = Id.array().safeParse(valueAt(row, 'contact_ids')).data ?? idsIn(valueAt(row, 'contacts'));
  return own ?? (body && (idsIn(body['contacts']) ?? []));
}

const optionsOf = (definitions: readonly FieldDefinition[], name: string) =>
  definitions.find(({ key }) => key === name)?.options ?? [];

function amountOf(record: Row, { definitions, settings }: View) {
  const amount = decimalAt(record, 'amount');
  if (amount === undefined) return undefined;
  const id = linkedId(record, 'currency_id');
  const listed = optionsOf(definitions, 'currency_id').find(({ key }) => key === id)?.label;
  return { amount, ...entry('currency', CurrencyCode.safeParse(listed).data ?? settings.defaultCurrency) };
}

/** The stage of a deal and what it means, or undefined when the deal does not say enough. */
function stageOf(record: Row, { definitions }: View) {
  const pipelineId = linkedId(record, 'deal_pipeline_id');
  const stageId = linkedId(record, 'deal_stage_id');
  const name = optionsOf(definitions, 'deal_stage_id').find(({ key }) => key === stageId)?.label ?? '';
  const outcome = outcomeOf(name, text(record, 'closed_date') === undefined ? undefined : true);
  return pipelineId && stageId && outcome ? { pipelineId, stageId, outcome } : undefined;
}

/** The unified deal, or undefined for one without a stage, or closed in a stage that is named neither won nor lost. */
export function dealOf(record: Row, view: View): Deal | undefined {
  const stage = stageOf(record, view);
  if (stage === undefined) return undefined;
  const closed = stage.outcome === 'open' ? 'expected_close' : 'closed_date';
  return Deal.parse({
    ...baseOf(record, view),
    name: text(record, 'name') ?? record.id,
    ...entry('amount', amountOf(record, view)),
    ...stage,
    ...entry('probability', decimalAt(record, 'probability')),
    ...entry('closeDate', dateOf(text(record, closed))),
    ...entry('lostReason', linkedId(record, 'deal_reason_id')),
    ...entry('companyId', linkedId(record, 'sales_account_id')),
    contactIds: Id.array().safeParse(record['contact_ids']).data ?? [],
    ...entry('ownerId', linkedId(record, 'owner_id')),
    ...entry('source', linkedId(record, 'lead_source_id')),
    status: 'active',
  });
}

function amountSent(amount: DealUpdate['amount'], { definitions }: View): Part {
  if (amount === undefined) return { ok: true, value: {} };
  const value = { amount: Number(amount.amount) };
  const { currency } = amount;
  if (currency === undefined) return { ok: true, value };
  const found = optionsOf(definitions, 'currency_id').find(({ label }) => label === currency);
  if (found === undefined) return invalid('amount.currency', `This CRM account does not use the currency ${currency}.`);
  return { ok: true, value: { ...value, currency_id: Number(found.key) } };
}

/** The contacts to add and to remove, against those the deal has. */
function contactsSent(contactIds: readonly string[] | undefined, current: Row | undefined): Part {
  if (contactIds === undefined) return { ok: true, value: {} };
  const held = current === undefined ? [] : (Id.array().safeParse(current['contact_ids']).data ?? []);
  const wanted = new Set(contactIds);
  const known: ReadonlySet<string> = new Set(held);
  const added = idsSent(
    'contactIds',
    [...wanted].filter((id) => !known.has(id)),
  );
  if (!added.ok) return added;
  const removed = held.filter((id) => !wanted.has(id)).map(Number);
  return {
    ok: true,
    value: {
      ...(added.value.length > 0 ? { contacts_added_list: added.value } : {}),
      ...(removed.length > 0 ? { contacts_removed_list: removed } : {}),
    },
  };
}

export function dealSent(changes: DealUpdate, view: View, { clear, current }: Edit): Outcome<JsonObject> {
  const { probability } = changes;
  const plain = {
    ...entry('name', changes.name),
    ...entry('expected_close', changes.closeDate),
    ...entry('probability', probability === undefined ? undefined : Number(probability)),
  };
  return joinParts([
    clearedSent(dealUnified, clear),
    { ok: true, value: plain },
    amountSent(changes.amount, view),
    idPart('pipelineId', 'deal_pipeline_id', changes.pipelineId),
    idPart('stageId', 'deal_stage_id', changes.stageId),
    idPart('lostReason', 'deal_reason_id', changes.lostReason),
    idPart('companyId', 'sales_account_id', changes.companyId),
    idPart('ownerId', 'owner_id', changes.ownerId),
    idPart('source', 'lead_source_id', changes.source),
    contactsSent(changes.contactIds, current),
    customSent(changes.customFields),
  ]);
}
