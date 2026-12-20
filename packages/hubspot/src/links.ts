// What a record links to, read from its associations, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide
// https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/batch/get-associations
import type { CallContext, HttpRequest, Outcome } from 'gimble/connector';
import { associationsUrl } from './api.js';
import { classify } from './classify.js';
import { AssociationBatch, type AssociationType } from './vendor/association.js';

/** What one record links to. */
export interface Linked {
  readonly companyId?: string;
}

/** What each record links to, by record id. A record that links to nothing has no entry. */
export type Links = ReadonlyMap<string, Linked>;

/** One contact to read, from the page after `after`. */
interface Input {
  readonly id: string;
  readonly after?: string;
}

/** The guide's default type id for "Contact to primary company". */
const isPrimary = ({ category, typeId }: AssociationType) => category === 'HUBSPOT_DEFINED' && typeId === 1;

const request = (inputs: readonly Input[]): HttpRequest => ({
  method: 'POST',
  url: `${associationsUrl('contacts', 'companies')}/batch/read`,
  operation: 'contact.associations',
  retrySafe: true,
  auth: 'grant',
  body: {
    kind: 'json',
    value: { inputs: inputs.map(({ id, after }) => (after === undefined ? { id } : { id, after })) },
  },
});

/**
 * The primary company of each contact. A page holds at most 200 contacts, under the batch limit of 1,000. A contact
 * whose primary company is not on the first page of its associations is read again from the next page.
 */
export async function primaryCompanies(ctx: CallContext, ids: readonly string[]): Promise<Outcome<Links>> {
  const found = new Map<string, Linked>();
  let inputs: readonly Input[] = ids.map((id) => ({ id }));
  while (inputs.length > 0) {
    const got = await ctx.http.json(request(inputs), AssociationBatch, classify);
    if (!got.ok) return got;
    const { results } = got.value.value;
    for (const { from, to } of results) {
      const company = to.find(({ associationTypes }) => associationTypes.some(isPrimary));
      if (company !== undefined) found.set(from.id, { companyId: company.toObjectId });
    }
    inputs = results.flatMap(({ from, paging }) => {
      const after = paging?.next?.after;
      return after === undefined || found.has(from.id) ? [] : [{ id: from.id, after }];
    });
  }
  return { ok: true, value: found };
}
