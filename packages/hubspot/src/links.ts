// What a record links to, read from its associations, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/batch/get-associations
import type { ObjectType } from 'gimble';
import type { CallContext, HttpRequest, Outcome } from 'gimble/connector';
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

/** The guide's default type id for "Contact to primary company". */
const isPrimary = ({ category, typeId }: AssociationType) => category === 'HUBSPOT_DEFINED' && typeId === 1;
const primaryOf = (found: readonly Associated[]) =>
  found.find(({ associationTypes }) => associationTypes.some(isPrimary));

/** The primary company of each contact. A contact's further pages are read only until its primary company is found. */
export async function primaryCompanies(ctx: CallContext, ids: readonly string[]): Promise<Outcome<Links>> {
  const pair = { from: 'contacts', to: 'companies', operation: 'contact.associations' };
  const got = await associations(ctx, pair, { ids, enough: (found) => primaryOf(found) !== undefined });
  if (!got.ok) return got;
  const companies = [...got.value].flatMap(([id, found]) => {
    const company = primaryOf(found);
    return company === undefined ? [] : [[id, { companyId: company.toObjectId }] as const];
  });
  return { ok: true, value: new Map(companies) };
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
}

/** The HubSpot object type id of the records whose links are read, and the objects they can link to. */
export interface LinkSource {
  readonly object: string;
  readonly operation: string;
  readonly targets: readonly LinkTarget[];
}

/** Every record each record is associated with, of every target object, read with one batch per object and page. */
export async function linkedRecords(
  ctx: CallContext,
  { object, operation, targets }: LinkSource,
  ids: readonly string[],
): Promise<Outcome<Links<readonly Link[]>>> {
  const links = new Map<string, readonly Link[]>();
  if (ids.length === 0) return { ok: true, value: links };
  for (const { objectType, object: to } of targets) {
    const got = await associations(ctx, { from: object, to, operation }, { ids, enough: () => false });
    if (!got.ok) return got;
    for (const [id, found] of got.value) {
      const refs = found.map(({ toObjectId }) => ({ objectType, id: toObjectId }));
      links.set(id, [...(links.get(id) ?? []), ...refs]);
    }
  }
  return { ok: true, value: links };
}
