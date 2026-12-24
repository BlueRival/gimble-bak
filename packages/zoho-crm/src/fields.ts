// Field definitions and tenant settings, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/field-meta.html (GET /settings/fields?module=, in one answer)
// https://www.zoho.com/crm/developer/docs/api/v8/get-org-data.html (GET /org: iso_code, the home currency; time_zone)
import type { FieldDefinition, ObjectType, Page } from '@gimble/server';
import { type FieldsContext, fail, type FieldsHandler, type Outcome, TenantSettings } from '@gimble/server/connector';
import { classify } from './classify.js';
import { callUnified } from './map/call.js';
import { accountUnified } from './map/company.js';
import { contactUnified } from './map/contact.js';
import { dealUnified } from './map/deal.js';
import { definitionOf } from './map/fields.js';
import { leadUnified } from './map/lead.js';
import { meetingUnified } from './map/meeting.js';
import { taskUnified } from './map/task.js';
import { request } from './records.js';
import { Organizations } from './vendor/auth.js';
import { Fields } from './vendor/field.js';

/** The module behind each object, and which of its fields back unified fields. */
const sources = {
  company: { module: 'Accounts', unified: accountUnified },
  contact: { module: 'Contacts', unified: contactUnified },
  lead: { module: 'Leads', unified: leadUnified },
  deal: { module: 'Deals', unified: dealUnified },
  task: { module: 'Tasks', unified: taskUnified },
  call: { module: 'Calls', unified: callUnified },
  meeting: { module: 'Events', unified: meetingUnified },
} as const;
/** The objects whose fields Zoho does not list. */
const fieldless: ReadonlySet<ObjectType> = new Set(['user', 'pipeline', 'note']);
const hasSource = (objectType: string): objectType is keyof typeof sources => Object.hasOwn(sources, objectType);

async function fieldsOf(ctx: FieldsContext, objectType: keyof typeof sources): Promise<Outcome<Page<FieldDefinition>>> {
  const { module, unified } = sources[objectType];
  const sent = { ...request(ctx, `fields.${objectType}`, 'settings/fields'), query: { module } };
  const got = await ctx.http.json(sent, Fields, classify);
  if (!got.ok) return got;
  return {
    ok: true,
    value: { items: got.value.value.fields.map((field) => definitionOf(objectType, field, unified)) },
  };
}

export const fields: FieldsHandler = {
  list: (ctx, objectType) => {
    if (hasSource(objectType)) return fieldsOf(ctx, objectType);
    if (fieldless.has(objectType)) return Promise.resolve({ ok: true, value: { items: [] } });
    return Promise.resolve(fail('unsupported', `This connection has no fields for ${objectType}.`));
  },
  settings: async (ctx) => {
    const got = await ctx.http.json(request(ctx, 'settings', 'org'), Organizations, classify);
    if (!got.ok) return got;
    const [{ iso_code: currency, time_zone: timeZone }] = got.value.value.org;
    const settings = { ...(currency ? { defaultCurrency: currency } : {}), ...(timeZone ? { timeZone } : {}) };
    return { ok: true, value: TenantSettings.parse(settings) };
  },
};
