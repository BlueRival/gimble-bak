// Opportunities as unified deals. Written from:
// https://learn.microsoft.com/en-us/dynamics365/developer/reference/entities/opportunity (name is required)
// https://learn.microsoft.com/en-us/power-automate/developer/business-process-flows-code
// (the stage is in the table of the flow; processid on a new record names the flow it starts in)
import type { Deal, DealCreate, DealUpdate, JsonObject, Page, RemoteId, SearchQuery } from '@gimble/server';
import {
  type CallContext,
  fail,
  type FeatureOf,
  normalizeName,
  type ObjectHandler,
  type Outcome,
} from '@gimble/server/connector';
import { afterMaking } from './making.js';
import { common, kept, readOnly, readWrite, required, unreadable } from './features.js';
import { type Asked, bring, type Goal, goalOf, placesOf } from './flow.js';
import { dealOf, dealSent, placeColumn } from './map/deal.js';
import { noFlow } from './map/pipeline.js';
import type { View } from './map/record.js';
import { quoted } from './query.js';
import { editOf, recordHandlers } from './records.js';
import type { Row } from './vendor/record.js';

/** Adds to each row its place in a flow. */
async function withPlaces(ctx: CallContext, rows: readonly Row[]): Promise<Outcome<readonly Row[]>> {
  const places = await placesOf(
    ctx,
    'deal.place',
    rows.map(({ id }) => id),
  );
  if (!places.ok) return places;
  return { ok: true, value: rows.map((row) => ({ ...row, [placeColumn]: places.value.get(row.id) ?? null })) };
}

/** A write of a deal, with the flow a new one starts in. */
type Write = DealUpdate & { readonly flow?: RemoteId };

function sent({ flow, ...changes }: Write, view: View, clear: readonly string[]): Outcome<JsonObject> {
  const body = dealSent(changes, view, clear);
  return body.ok && flow !== undefined ? { ok: true, value: { ...body.value, processid: flow } } : body;
}

const handlers = recordHandlers<Deal, Write>({
  objectType: 'deal',
  read: dealOf,
  sent,
  columns: ['statecode', 'actualclosedate'],
  // The ids of a page go into one address, once for each flow.
  maxPage: 200,
  complete: withPlaces,
});

/** What a write asks about the place of the deal, or nothing when it says nothing about it. */
async function asked(ctx: CallContext, operation: string, place: Asked): Promise<Outcome<Goal | undefined>> {
  if (place.pipelineId === undefined && place.stageId === undefined) return { ok: true, value: undefined };
  return goalOf(ctx, operation, place);
}

/** Brings a deal to its place, when a write names one. */
export async function placed(
  ctx: CallContext,
  operation: string,
  { id, place }: { readonly id: RemoteId; readonly place: Asked },
): Promise<Outcome<void>> {
  const goal = await asked(ctx, operation, place);
  if (!goal.ok) return goal;
  return goal.value === undefined ? { ok: true, value: undefined } : bring(ctx, operation, { id, goal: goal.value });
}

/** Makes a deal at its place, and gives its id. The place is checked first, so that a wrong one makes no deal. */
async function make(ctx: CallContext, input: DealCreate): Promise<Outcome<RemoteId>> {
  const place = await asked(ctx, 'deal.create', input);
  if (!place.ok) return place;
  const { value: goal } = place;
  const flow = goal === undefined || goal.pipelineId === noFlow ? {} : { flow: goal.pipelineId };
  const made = await handlers.insert(ctx, { ...input, ...flow });
  if (!made.ok || goal === undefined) return made;
  const moved = await bring(ctx, 'deal.create', { id: made.value, goal });
  return moved.ok ? made : afterMaking(moved, 'deal', made.value);
}

async function search(ctx: CallContext, { field, value, cursor }: SearchQuery): Promise<Outcome<Page<Deal>>> {
  if (field !== 'name') return fail('unsupported', 'This CRM searches deals by name only.');
  const name = normalizeName(value);
  const condition = `name eq ${quoted(name)}`;
  const page = await handlers.search(ctx, { condition, ...(cursor === undefined ? {} : { cursor }) });
  if (!page.ok) return page;
  return {
    ok: true,
    value: { ...page.value, items: page.value.items.filter((deal) => normalizeName(deal.name) === name) },
  };
}

export const deals = {
  list: handlers.list,
  get: handlers.get,
  create: async (ctx, input): Promise<Outcome<Deal>> => {
    const made = await make(ctx, input);
    return made.ok ? handlers.get(ctx, made.value, {}) : made;
  },
  update: async (ctx, id, edit): Promise<Outcome<Deal>> => {
    const done = await handlers.change(ctx, id, editOf(edit));
    if (!done.ok) return done;
    const moved = await placed(ctx, 'deal.update', { id, place: edit.changes });
    return moved.ok ? handlers.get(ctx, id, {}) : moved;
  },
  delete: (ctx, id, options) => handlers.remove(ctx, id, options.expectedVersion),
  search,
} satisfies ObjectHandler<Deal, DealCreate, DealUpdate>;
/** Changes a deal without reading it back. */
export const { change: changeDeal } = handlers;

export const dealFeatures: FeatureOf<'deal'> = {
  ...common,
  searchFields: ['name'],
  searchConsistency: 'immediate',
  customFields: true,
  fields: {
    name: required,
    amount: readWrite,
    probability: readWrite,
    closeDate: readWrite,
    lostReason: unreadable,
    companyId: readWrite,
    ownerId: kept,
    source: unreadable,
    pipelineId: kept,
    stageId: kept,
    outcome: readOnly,
    closedAt: unreadable,
    contactIds: readWrite,
    status: unreadable,
  },
};
