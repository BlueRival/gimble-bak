// What a record links to, read from its associations, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/batch/get-associations
import type { ObjectType } from '@gimble/server';
import type { CallContext, HttpRequest, Outcome } from '@gimble/server/connector';
import { associationsUrl } from './api.js';
import { classify } from './classify.js';
import { AssociationBatch, type AssociationType, type Associated } from './vendor/association.js';

/** What one contact links to. */
export interface Linked {
  readonly companyId?: string;
}

/** What each record links to, by record id. A record that links to nothing has no entry. */
export type Links<L = Linked> = ReadonlyMap<string, L>;

/** The associations of records of one object to records of another. */
interface Pair {
  readonly from: string;
  readonly to: string;
  readonly operation: string;
}

/** One record to read, from the page after `after`. */
interface Input {
  readonly id: string;
  readonly after?: string;
}

/** The records each record is associated with, by record id. */
type Found = ReadonlyMap<string, readonly Associated[]>;

const request = ({ from, to, operation }: Pair, inputs: readonly Input[]): HttpRequest => ({
  method: 'POST',
  url: `${associationsUrl(from, to)}/batch/read`,
  operation,
  retrySafe: true,
  auth: 'grant',
  body: {
    kind: 'json',
    value: { inputs: inputs.map(({ id, after }) => (after === undefined ? { id } : { id, after })) },
  },
});

/**
 * The associations of each record, page by page. A batch holds at most one page of records (100 or 200), under the
 * batch limit of 1,000. A record is read again from its next page until it has no next page or `enough` says its
 * associations so far are enough.
 */
async function associations(
  ctx: CallContext,
  pair: Pair,
  { ids, enough }: { readonly ids: readonly string[]; readonly enough: (found: readonly Associated[]) => boolean },
): Promise<Outcome<Found>> {
  const found = new Map<string, readonly Associated[]>();
  let inputs: readonly Input[] = ids.map((id) => ({ id }));
  while (inputs.length > 0) {
    const got = await ctx.http.json(request(pair, inputs), AssociationBatch, classify);
    if (!got.ok) return got;
    const { results } = got.value.value;
    for (const { from, to } of results) found.set(from.id, [...(found.get(from.id) ?? []), ...to]);
    inputs = results.flatMap(({ from, paging }) => {
      const after = paging?.next?.after;
      return after === undefined || enough(found.get(from.id) ?? []) ? [] : [{ id: from.id, after }];
    });
  }
  return { ok: true, value: found };
}

/** The record in `found` HubSpot marks with the default association type `typeId`. */
const primaryOf = (found: readonly Associated[], typeId: number) =>
  found.find(({ associationTypes }) =>
    associationTypes.some((type: AssociationType) => type.category === 'HUBSPOT_DEFINED' && type.typeId === typeId),
  );

/** One kind of primary record: the objects, and the default type id of the primary association between them. */
interface Primary extends Pair {
  readonly typeId: number;
}

/** The id of the primary record of each record. A record's further pages are read only until it is found. */
async function primaries(ctx: CallContext, primary: Primary, ids: readonly string[]): Promise<Outcome<Links<string>>> {
  const { typeId } = primary;
  const got = await associations(ctx, primary, { ids, enough: (found) => primaryOf(found, typeId) !== undefined });
  if (!got.ok) return got;
  const found = [...got.value].flatMap(([id, all]) => {
    const record = primaryOf(all, typeId);
    return record === undefined ? [] : [[id, record.toObjectId] as const];
  });
  return { ok: true, value: new Map(found) };
}

/** The guide's default type id for "Contact to primary company". */
const contactToCompany: Primary = { from: 'contacts', to: 'companies', operation: 'contact.associations', typeId: 1 };

/** The primary company of each contact. */
export async function primaryCompanies(ctx: CallContext, ids: readonly string[]): Promise<Outcome<Links>> {
  const got = await primaries(ctx, contactToCompany, ids);
  if (!got.ok) return got;
  return { ok: true, value: new Map([...got.value].map(([id, companyId]) => [id, { companyId }])) };
}

/** The guide's default type id for "Lead to primary contact". */
export const leadToContact: Primary = { from: 'leads', to: 'contacts', operation: 'lead.associations', typeId: 578 };

/** The id of the primary contact of each lead. */
export const primaryContacts = (ctx: CallContext, ids: readonly string[]) => primaries(ctx, leadToContact, ids);

/** The guide's default type id for "Deal to primary company". */
export const dealToCompany: Primary = { from: 'deals', to: 'companies', operation: 'deal.associations', typeId: 5 };
/** The guide's default type id for "Deal to contact". */
export const dealToContact: Primary = { from: 'deals', to: 'contacts', operation: 'deal.associations', typeId: 3 };

/** The id of the primary company of each deal. */
export const primaryDealCompanies = (ctx: CallContext, ids: readonly string[]) => primaries(ctx, dealToCompany, ids);

/** The ids of every contact of each deal. */
export async function dealContacts(
  ctx: CallContext,
  ids: readonly string[],
): Promise<Outcome<Links<readonly string[]>>> {
  const got = await associations(ctx, dealToContact, { ids, enough: () => false });
  if (!got.ok) return got;
  return { ok: true, value: new Map([...got.value].map(([id, to]) => [id, to.map(({ toObjectId }) => toObjectId)])) };
}

/** One record a record links to. The mapping turns it into a unified `RecordRef`. */
export interface Link {
  readonly objectType: ObjectType;
  readonly id: string;
}

/** A unified object a record can link to, and the HubSpot object type id behind it. */
export interface LinkTarget {
  readonly objectType: ObjectType;
  readonly object: string;
  /** True for an object some accounts do not have. Links to it are left out when HubSpot does not let them be read. */
  readonly optional?: true;
}

/** The HubSpot object type id of the records whose links are read, and the objects they can link to. */
export interface LinkSource {
  readonly object: string;
  readonly operation: string;
  readonly targets: readonly LinkTarget[];
}

/** The associations to one target. An optional object gives none when HubSpot does not let it be read. */
async function targetLinks(
  ctx: CallContext,
  { object, operation, target }: Omit<LinkSource, 'targets'> & { readonly target: LinkTarget },
  ids: readonly string[],
): Promise<Outcome<Found>> {
  const got = await associations(ctx, { from: object, to: target.object, operation }, { ids, enough: () => false });
  const absent = target.optional === true && !got.ok && got.error.code === 'permission_denied';
  return absent ? { ok: true, value: new Map() } : got;
}

/** Every record each record is associated with, of every target object, read with one batch per object and page. */
export async function linkedRecords(
  ctx: CallContext,
  { object, operation, targets }: LinkSource,
  ids: readonly string[],
): Promise<Outcome<Links<readonly Link[]>>> {
  const links = new Map<string, readonly Link[]>();
  if (ids.length === 0) return { ok: true, value: links };
  for (const target of targets) {
    const got = await targetLinks(ctx, { object, operation, target }, ids);
    if (!got.ok) return got;
    for (const [id, found] of got.value) {
      const refs = found.map(({ toObjectId }) => ({ objectType: target.objectType, id: toObjectId }));
      links.set(id, [...(links.get(id) ?? []), ...refs]);
    }
  }
  return { ok: true, value: links };
}
