// Field definitions and tenant settings, written from:
// https://developer.salesforce.com/docs/atlas.en-us.api_rest.meta/api_rest/dome_sobject_describe.htm (GET
// sobjects/{object}/describe: every field of the object the user can see, in one answer)
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_organization.htm (TimeZoneSidKey: the default time zone of the org; it names no currency)
// The currency of an org is not read yet: CurrencyType names the corporate currency, but only in orgs with more than
// one currency, and what a query of it answers in other orgs is not stated.
import type { FieldDefinition, ObjectType, Page } from '@gimble/server';
import { type FieldsContext, type FieldsHandler, type Outcome, TenantSettings } from '@gimble/server/connector';
import { z } from 'zod';
import { rest } from './api.js';
import { classify } from './classify.js';
import { accountUnified } from './map/account.js';
import { contactUnified } from './map/contact.js';
import { dealUnified } from './map/deal.js';
import { taskUnified } from './map/task.js';
import { callUnified } from './map/call.js';
import { meetingUnified } from './map/meeting.js';
import { noteUnified } from './map/note.js';
import { emailUnified } from './map/email.js';
import { definitionOf, type UnifiedFields } from './map/fields.js';
import { leadUnified, queueDefinition } from './map/lead.js';
import { queryFirst, read } from './query.js';
import { Describe } from './vendor/describe.js';

interface Described {
  readonly name: string;
  readonly unified: UnifiedFields;
  /** Fields Gimble adds that the object does not have, such as the queue that owns a record. */
  readonly added: readonly FieldDefinition[];
}

/** The objects that keep no custom fields. */
type Plain = 'user' | 'pipeline';

/** The Salesforce object behind each other unified object, and the fields that back it. */
const described: Readonly<Record<Exclude<ObjectType, Plain>, Described>> = {
  company: { name: 'Account', unified: accountUnified, added: [] },
  contact: { name: 'Contact', unified: contactUnified, added: [] },
  lead: { name: 'Lead', unified: leadUnified, added: [queueDefinition('lead')] },
  deal: { name: 'Opportunity', unified: dealUnified, added: [] },
  task: { name: 'Task', unified: taskUnified, added: [] },
  call: { name: 'Task', unified: callUnified, added: [] },
  meeting: { name: 'Event', unified: meetingUnified, added: [] },
  note: { name: 'Note', unified: noteUnified, added: [] },
  email: { name: 'EmailMessage', unified: emailUnified, added: [] },
};

async function describe(
  ctx: FieldsContext,
  objectType: Exclude<ObjectType, Plain>,
): Promise<Outcome<Page<FieldDefinition>>> {
  const object = described[objectType];
  const url = rest(ctx.credentials, `sobjects/${object.name}/describe`);
  const got = await ctx.http.json(read(url, `fields.${objectType}`), Describe, classify);
  if (!got.ok) return got;
  const items = got.value.value.fields.map((field) => definitionOf(objectType, field, object.unified));
  return { ok: true, value: { items: [...items, ...object.added] } };
}

const Organization = z.looseObject({ TimeZoneSidKey: z.string().nullish() });

export const fields: FieldsHandler = {
  list: (ctx, objectType) => {
    if (objectType === 'user' || objectType === 'pipeline') return Promise.resolve({ ok: true, value: { items: [] } });
    return describe(ctx, objectType);
  },
  settings: async (ctx) => {
    const soql = 'SELECT TimeZoneSidKey FROM Organization';
    const got = await queryFirst(ctx, { operation: 'settings', soql }, Organization);
    if (!got.ok) return got;
    const timeZone = got.value?.TimeZoneSidKey;
    return { ok: true, value: TenantSettings.parse(timeZone ? { timeZone } : {}) };
  },
};
