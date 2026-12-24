// Field definitions and tenant settings, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/properties/get-properties
// https://developers.hubspot.com/docs/api-reference/latest/account/account-information/get-account-details
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/guide (owners have no properties)
// https://developers.hubspot.com/docs/api-reference/latest/crm/owners/get-owners (the queues among the owners)
import type { FieldDefinition, ObjectType } from '@gimble/server';
import { type FieldsContext, type FieldsHandler, type HttpRequest, type Outcome } from '@gimble/server/connector';
import { ACCOUNT_URL, OWNERS_URL, propertiesUrl } from './api.js';
import { classify } from './classify.js';
import { callUnified } from './map/call.js';
import { emailUnified } from './map/email.js';
import { meetingUnified } from './map/meeting.js';
import { companyUnified } from './map/company.js';
import { contactUnified } from './map/contact.js';
import { dealUnified } from './map/deal.js';
import { leadUnified } from './map/lead.js';
import { noteUnified } from './map/note.js';
import { definitionOf, type UnifiedProperties, settingsOf } from './map/fields.js';
import { taskUnified } from './map/task.js';
import { ownerProperty, queueDefinition, queueKey } from './map/queue.js';
import { Account } from './vendor/auth.js';
import { type Owner, OwnerPage } from './vendor/owner.js';
import { Properties } from './vendor/property.js';

type WithFields = Exclude<ObjectType, 'user' | 'pipeline'>;

/** The HubSpot object behind each unified object with fields, with the properties behind unified fields. */
const objects: Readonly<Record<WithFields, { readonly name: string; readonly unified: UnifiedProperties }>> = {
  company: { name: 'companies', unified: companyUnified },
  contact: { name: 'contacts', unified: contactUnified },
  lead: { name: 'leads', unified: leadUnified },
  deal: { name: 'deals', unified: dealUnified },
  note: { name: 'notes', unified: noteUnified },
  task: { name: 'tasks', unified: taskUnified },
  call: { name: 'calls', unified: callUnified },
  meeting: { name: 'meetings', unified: meetingUnified },
  email: { name: 'emails', unified: emailUnified },
};

const read = (operation: string, url: string): HttpRequest => ({
  method: 'GET',
  url,
  operation,
  retrySafe: true,
  auth: 'grant',
});

/** HubSpot's default page size of owners. It states no maximum. */
const ownersPage = 100;

/** Every active owner, all pages. */
async function activeOwners({ http }: FieldsContext): Promise<Outcome<readonly Owner[]>> {
  const owners: Owner[] = [];
  let after: string | undefined;
  do {
    const query = { limit: String(ownersPage), ...(after === undefined ? {} : { after }) };
    const got = await http.json({ ...read('fields.owners', OWNERS_URL), query }, OwnerPage, classify);
    if (!got.ok) return got;
    owners.push(...got.value.value.results);
    after = got.value.value.paging?.next?.after;
  } while (after !== undefined);
  return { ok: true, value: owners };
}

/** The definitions, with the queue field for an object with an owner, unless the account has a field of that name. */
async function withQueues(
  ctx: FieldsContext,
  objectType: ObjectType,
  definitions: readonly FieldDefinition[],
): Promise<Outcome<readonly FieldDefinition[]>> {
  const has = (name: string) => definitions.some(({ key }) => key === name);
  if (!has(ownerProperty) || has(queueKey)) return { ok: true, value: definitions };
  const owners = await activeOwners(ctx);
  return owners.ok ? { ok: true, value: [...definitions, queueDefinition(objectType, owners.value)] } : owners;
}

export const fields: FieldsHandler = {
  list: async (ctx, objectType) => {
    if (objectType === 'user' || objectType === 'pipeline') return { ok: true, value: { items: [] } };
    const object = objects[objectType];
    const got = await ctx.http.json(read('fields.list', propertiesUrl(object.name)), Properties, classify);
    if (!got.ok) return got;
    const definitions = got.value.value.results.map((property) => definitionOf(objectType, property, object.unified));
    // The properties answer has no paging (CollectionResponsePropertyNoPaging), so every field is one page.
    const all = await withQueues(ctx, objectType, definitions);
    return all.ok ? { ok: true, value: { items: all.value } } : all;
  },
  settings: async ({ http }) => {
    const got = await http.json(read('settings', ACCOUNT_URL), Account, classify);
    return got.ok ? { ok: true, value: settingsOf(got.value.value) } : got;
  },
};
