// Field definitions and tenant settings, written from:
// https://www.zoho.com/crm/developer/docs/api/v8/field-meta.html (GET /settings/fields?module=, in one answer)
// https://www.zoho.com/crm/developer/docs/api/v8/get-org-data.html (GET /org: iso_code, the home currency; time_zone)
import type { FieldDefinition, Page } from '@gimble/core';
import { type FieldsContext, fail, type FieldsHandler, type Outcome, TenantSettings } from '@gimble/core/connector';
import { classify } from './classify.js';
import { accountUnified } from './map/company.js';
import { contactUnified } from './map/contact.js';
import { dealUnified } from './map/deal.js';
import { definitionOf } from './map/fields.js';
import { leadUnified } from './map/lead.js';
import { request } from './records.js';
import { Organizations } from './vendor/auth.js';
import { Fields } from './vendor/field.js';

/** The module behind each object, and which of its fields back unified fields. */
const sources = {
  company: { module: 'Accounts', unified: accountUnified },
  contact: { module: 'Contacts', unified: contactUnified },
  lead: { module: 'Leads', unified: leadUnified },
  deal: { module: 'Deals', unified: dealUnified },
} as const;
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
    if (objectType === 'user' || objectType === 'pipeline') return Promise.resolve({ ok: true, value: { items: [] } });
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
