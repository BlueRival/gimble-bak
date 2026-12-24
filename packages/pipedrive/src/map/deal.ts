// How Pipedrive deals become unified deals and back, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET, POST, PATCH /deals/{id}: the fields; status "open",
// "won", "lost"; close_time and lost_reason "can only be set" on a closed or lost deal; person_id is one person)
import {
  CurrencyCode,
  type Deal,
  type DealUpdate,
  type JsonObject,
  LocalDate,
  type Money,
  RemoteId,
} from '@gimble/server';
import type { Outcome } from '@gimble/server/connector';
import type { VendorDeal } from '../vendor/deal.js';
import type { UnifiedFields } from './fields.js';
import {
  clearedSent,
  customSent,
  decimalOf,
  entry,
  filled,
  idPart,
  invalid,
  joinParts,
  type Part,
  readCustom,
  remoteIdOf,
  type View,
} from './record.js';
import { closedStageOf } from './stage.js';
import { v2Instant } from './time.js';
import { moneySent } from './values.js';

/** The deal fields a clear empties, by field code. */
const dealCleared: UnifiedFields = {
  probability: 'probability',
  expected_close_date: 'closeDate',
  lost_reason: 'lostReason',
  org_id: 'companyId',
  person_id: 'contactIds',
};
/** Pipedrive refuses null for these. */
const emptyDeal = { expected_close_date: '', lost_reason: '' };

/** The deal fields that back unified fields, by field code. */
export const dealUnified: UnifiedFields = {
  ...dealCleared,
  id: 'id',
  title: 'name',
  value: 'amount',
  currency: 'amount',
  owner_id: 'ownerId',
  close_time: 'closedAt',
  status: 'outcome',
  origin: 'source',
  pipeline_id: 'pipelineId',
  stage_id: 'stageId',
  is_archived: 'status',
  add_time: 'createdAt',
  update_time: 'updatedAt',
};

const dateOf = (value: string | null | undefined) => LocalDate.safeParse(value?.slice(0, 10)).data;

function amountOf({ value, currency }: VendorDeal, view: View): Money | undefined {
  const amount = decimalOf(value);
  if (amount === undefined) return undefined;
  const code = CurrencyCode.safeParse(currency).data ?? view.settings.defaultCurrency;
  return { amount, ...entry('currency', code) };
}

/** The outcome, close date and close moment: the expected date while open, the actual one once closed. */
function closingOf(deal: VendorDeal) {
  if (deal.status !== 'won' && deal.status !== 'lost') {
    return { outcome: 'open', ...entry('closeDate', dateOf(deal.expected_close_date)) } as const;
  }
  return {
    outcome: deal.status,
    ...entry('closeDate', dateOf(deal.local_close_date) ?? dateOf(deal.close_time)),
    ...entry('closedAt', v2Instant(deal.close_time)),
  };
}

export function dealOf(deal: VendorDeal, view: View): Deal {
  const contact = remoteIdOf(deal.person_id);
  return {
    id: RemoteId.parse(String(deal.id)),
    ...entry('createdAt', v2Instant(deal.add_time)),
    ...entry('updatedAt', v2Instant(deal.update_time)),
    customFields: readCustom(deal, view),
    name: deal.title ?? '',
    ...entry('amount', amountOf(deal, view)),
    ...entry('probability', decimalOf(deal.probability)),
    ...entry('lostReason', filled(deal.lost_reason)),
    ...entry('companyId', remoteIdOf(deal.org_id)),
    ...entry('ownerId', remoteIdOf(deal.owner_id)),
    ...entry('source', filled(deal.origin)),
    pipelineId: RemoteId.parse(String(deal.pipeline_id)),
    stageId: RemoteId.parse(String(deal.stage_id)),
    ...closingOf(deal),
    contactIds: contact === undefined ? [] : [contact],
    status: deal.is_archived === true ? 'archived' : 'active',
  };
}

/** The stage to send: a real stage reopens the deal; a won or lost one sets the status and keeps the real stage. */
function stageSent(stageId: string | undefined, pipelineId: string | undefined): Part {
  if (stageId === undefined) return { ok: true, value: {} };
  const closed = closedStageOf(stageId);
  if (closed === undefined) {
    const stage = idPart('stageId', 'stage_id', stageId);
    return stage.ok ? { ok: true, value: { ...stage.value, status: 'open' } } : stage;
  }
  if (pipelineId !== undefined && pipelineId !== closed.pipelineId) {
    return invalid('stageId', 'The stage belongs to another pipeline than pipelineId. Send a stage of that pipeline.');
  }
  return { ok: true, value: { status: closed.outcome } };
}

function contactSent(contactIds: readonly string[] | undefined): Part {
  if (contactIds === undefined) return { ok: true, value: {} };
  const [first, ...rest] = contactIds;
  if (rest.length > 0) return invalid('contactIds', 'This CRM links one contact to a deal. Send at most one.');
  return first === undefined ? { ok: true, value: { person_id: null } } : idPart('contactIds', 'person_id', first);
}

const onlyLost = invalid('lostReason', 'This CRM keeps a lost reason only on a lost deal. Send it with a lost stage.');

/** Pipedrive keeps a reason only on a lost deal: it drops one given with another stage. */
function reasonSent({ lostReason, stageId }: DealUpdate): Part {
  if (lostReason === undefined) return { ok: true, value: {} };
  if (stageId === undefined || closedStageOf(stageId)?.outcome === 'lost')
    return { ok: true, value: { lost_reason: lostReason } };
  return onlyLost;
}

/** The fields sent as they are, and the amount and probability as numbers. */
function plainSent({ name, amount, probability, closeDate }: DealUpdate): JsonObject {
  return {
    ...entry('title', name),
    ...(amount === undefined ? {} : moneySent(amount)),
    ...entry('probability', probability === undefined ? undefined : Number(probability)),
    ...entry('expected_close_date', closeDate),
  };
}

/** The body of a create or an update of a deal. */
export function dealSent(changes: DealUpdate, _view: View, clear: readonly string[]): Outcome<JsonObject> {
  return joinParts(clearedSent(dealCleared, clear, emptyDeal), [
    { ok: true, value: plainSent(changes) },
    idPart('companyId', 'org_id', changes.companyId),
    idPart('ownerId', 'owner_id', changes.ownerId),
    idPart('pipelineId', 'pipeline_id', changes.pipelineId),
    stageSent(changes.stageId, changes.pipelineId),
    reasonSent(changes),
    contactSent(changes.contactIds),
    customSent(changes.customFields),
  ]);
}

/** The body of a create. A new deal without a stage is open, so it holds no lost reason. */
export function newDealSent(changes: DealUpdate, view: View, clear: readonly string[]): Outcome<JsonObject> {
  if (changes.lostReason !== undefined && changes.stageId === undefined) return onlyLost;
  return dealSent(changes, view, clear);
}
