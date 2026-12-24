// The people that contacts are, read in batches, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/batch/get-contacts
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide (batch limit 100)
import type { CallContext, HttpRequest, Outcome } from '@gimble/server/connector';
import { objectsUrl } from './api.js';
import { classify } from './classify.js';
import { type Person, personOf, personProperties } from './map/contact.js';
import { RecordBatch } from './vendor/record.js';

/** The most records one batch read takes. */
const maxBatch = 100;

const request = (ids: readonly string[]): HttpRequest => ({
  method: 'POST',
  url: `${objectsUrl('contacts')}/batch/read`,
  operation: 'contact.batch_read',
  retrySafe: true,
  auth: 'grant',
  body: {
    kind: 'json',
    value: { inputs: ids.map((id) => ({ id })), properties: [...personProperties], propertiesWithHistory: [] },
  },
});

/** The person each contact is, by contact id. A contact that could not be read has no entry. */
export async function peopleOf(
  ctx: CallContext,
  ids: readonly string[],
): Promise<Outcome<ReadonlyMap<string, Person>>> {
  const people = new Map<string, Person>();
  const unique = [...new Set(ids)];
  for (let start = 0; start < unique.length; start += maxBatch) {
    const got = await ctx.http.json(request(unique.slice(start, start + maxBatch)), RecordBatch, classify);
    if (!got.ok) return got;
    for (const { id, properties } of got.value.value.results) people.set(id, personOf(properties));
  }
  return { ok: true, value: people };
}
