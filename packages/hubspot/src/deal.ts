// The deal handlers, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/deals/guide (a create names the stage by its id,
// and links with 5 to a company and 3 to a contact)
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide (3 "Deal to
// contact", 5 "Deal to primary company")
// https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm
import type { Deal, DealCreate, DealUpdate, Pipeline, RemoteId, SearchQuery, UpdateOptions } from '@gimble/server';
import {
  type CallContext,
  type FeatureOf,
  normalizeName,
  type ObjectHandler,
  type Outcome,
} from '@gimble/server/connector';
import { readOnly, readWrite, unreadable } from './features.js';
import { dealContacts, dealToCompany, dealToContact, type Links, primaryDealCompanies } from './links.js';
import { dealName, dealOf, type DealLinks, dealProperties } from './map/deal.js';
import { entry } from './map/record.js';
import { objectHandler, type Matcher, type ObjectSpec } from './object.js';
import { everyPipeline, placeOf } from './pipeline.js';
import { primaryRelink, type Relink } from './relink.js';

const readPipelines = 'deal.pipelines';

const outcomesOf = (every: readonly Pipeline[]) =>
  new Map(every.flatMap(({ stages }) => stages.map(({ id, outcome }) => [id, outcome] as const)));

/** The primary company and the contacts of each deal, and what the stages mean. */
async function dealLinks(ctx: CallContext, ids: readonly string[]): Promise<Outcome<Links<DealLinks>>> {
  const companies = await primaryDealCompanies(ctx, ids);
  if (!companies.ok) return companies;
  const contacts = await dealContacts(ctx, ids);
  if (!contacts.ok) return contacts;
  const every = await everyPipeline(ctx, readPipelines);
  if (!every.ok) return every;
  const outcomes = outcomesOf(every.value);
  const linksOf = (id: string): DealLinks => ({
    ...entry('companyId', companies.value.get(id)),
    contactIds: contacts.value.get(id) ?? [],
    outcomes,
  });
  return { ok: true, value: new Map(ids.map((id) => [id, linksOf(id)])) };
}

/** The HubSpot filter for a search by name, and the test each record it returns must pass to be an exact match. */
function matcherOf({ value }: SearchQuery): Matcher {
  const name = normalizeName(value);
  return {
    filter: { propertyName: dealName, operator: 'EQ', value },
    matches: ({ properties }) => normalizeName(properties[dealName] ?? '') === name,
  };
}

const companyRelink = primaryRelink('companyId', dealToCompany);

function contactRelink(contactIds: DealUpdate['contactIds'], clear: readonly string[]): readonly Relink[] {
  const wanted = contactIds ?? (clear.includes('contactIds') ? [] : undefined);
  return wanted === undefined ? [] : [{ field: 'contactIds', relation: dealToContact, wanted, primary: false }];
}

const spec: ObjectSpec<Deal, DealUpdate, DealLinks> = {
  objectType: 'deal',
  path: 'deals',
  modifiedProperty: 'hs_lastmodifieddate',
  links: dealLinks,
  read: dealOf,
  properties: dealProperties,
  relinks: ({ companyId, contactIds }, clear) => ({
    ok: true,
    value: [...companyRelink(companyId, clear), ...contactRelink(contactIds, clear)],
  }),
  matcherOf,
};
const base = objectHandler<Deal, DealCreate, DealUpdate, DealLinks>(spec);

/** Creates the deal in the stage it names, or the first open one, linked to its company and contacts. */
async function create(ctx: CallContext, changes: DealCreate): Promise<Outcome<Deal>> {
  const every = await everyPipeline(ctx, readPipelines);
  if (!every.ok) return every;
  const place = placeOf(every.value, changes);
  if (!place.ok) return place;
  const { companyId, contactIds = [] } = changes;
  const associations = [
    ...(companyId === undefined ? [] : [{ id: companyId, typeId: dealToCompany.typeId }]),
    ...contactIds.map((id) => ({ id, typeId: dealToContact.typeId })),
  ];
  const linked = { ...entry('companyId', companyId), contactIds, outcomes: outcomesOf(every.value) };
  const made = objectHandler<Deal, DealCreate, DealUpdate, DealLinks>({
    ...spec,
    created: () => ({ ok: true, value: { properties: {}, associations, linked } }),
  });
  return made.create(ctx, { ...changes, ...place.value });
}

interface Edit {
  readonly changes: DealUpdate;
  readonly options: UpdateOptions;
}

/** Updates the deal. One that is moved is sent both its pipeline and its stage. */
async function update(ctx: CallContext, id: RemoteId, { changes, options }: Edit): Promise<Outcome<Deal>> {
  if (changes.pipelineId === undefined && changes.stageId === undefined)
    return base.update(ctx, id, { changes, options });
  const every = await everyPipeline(ctx, readPipelines);
  if (!every.ok) return every;
  const place = placeOf(every.value, changes);
  return place.ok ? base.update(ctx, id, { changes: { ...changes, ...place.value }, options }) : place;
}

export const deals: ObjectHandler<Deal, DealCreate, DealUpdate> = { ...base, create, update };

/** What deals support. */
export const dealFeatures: FeatureOf<'deal'> = {
  modifiedSince: 'best_effort',
  searchFields: ['name'],
  searchConsistency: 'eventual',
  customFields: true,
  optimisticConcurrency: false,
  deletion: 'recoverable',
  fields: {
    name: { ...readWrite, requiredOnCreate: true, clearable: false },
    amount: readWrite,
    probability: unreadable,
    closeDate: readWrite,
    lostReason: unreadable,
    companyId: readWrite,
    ownerId: readWrite,
    source: unreadable,
    pipelineId: { ...readWrite, clearable: false },
    stageId: { ...readWrite, clearable: false },
    outcome: readOnly,
    closedAt: readOnly,
    contactIds: readWrite,
    status: readOnly,
  },
};
