// Field definitions and tenant settings, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users/me: default_currency, timezone_name)
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizationFields, /personFields, /dealFields:
// limit up to 500, cursor)
import type { FieldDefinition } from 'gimble';
import { type FieldsContext, fail, type FieldsHandler, type Outcome, TenantSettings } from 'gimble/connector';
import { v1, v2 } from './api.js';
import { classify } from './classify.js';
import { companyUnified } from './map/company.js';
import { contactUnified } from './map/contact.js';
import { dealUnified } from './map/deal.js';
import { definitionOf } from './map/fields.js';
import { Me } from './vendor/auth.js';
import { FieldPage } from './vendor/field.js';

/** Where the fields of each object come from, and which of them back unified fields. */
const sources = {
  company: { path: 'organizationFields', unified: companyUnified },
  contact: { path: 'personFields', unified: contactUnified },
  deal: { path: 'dealFields', unified: dealUnified },
} as const;

/** The most fields Pipedrive returns at once. */
const maxFields = 500;

/** The field definitions of one object, read from its fields endpoint in one page. */
async function fieldsOf(
  { http, credentials }: FieldsContext,
  objectType: keyof typeof sources,
): Promise<Outcome<readonly FieldDefinition[]>> {
  const { path, unified } = sources[objectType];
  const request = {
    method: 'GET',
    url: v2(credentials, path),
    operation: `fields.${objectType}`,
    retrySafe: true,
  } as const;
  const got = await http.json({ ...request, auth: 'grant', query: { limit: String(maxFields) } }, FieldPage, classify);
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  if (more?.next_cursor) {
    return fail(
      'unsupported',
      `This account has more than ${maxFields} ${objectType} fields, which this connector cannot read yet.`,
    );
  }
  return { ok: true, value: (data ?? []).map((field) => definitionOf(objectType, field, unified)) };
}

export const fields: FieldsHandler = {
  list: (ctx, objectType) => {
    if (objectType === 'company' || objectType === 'contact' || objectType === 'deal') return fieldsOf(ctx, objectType);
    if (objectType === 'user') return Promise.resolve({ ok: true, value: [] });
    return Promise.resolve(fail('unsupported', `This connection has no fields for ${objectType}.`));
  },
  /** The currency and time zone of the signed-in user. The docs name no company-wide values. */
  settings: async ({ http, credentials }) => {
    const request = {
      method: 'GET',
      url: v1(credentials, 'users/me'),
      operation: 'settings',
      retrySafe: true,
    } as const;
    const got = await http.json({ ...request, auth: 'grant' }, Me, classify);
    if (!got.ok) return got;
    const { default_currency: currency, timezone_name: timeZone } = got.value.value.data;
    const settings = { ...(currency ? { defaultCurrency: currency } : {}), ...(timeZone ? { timeZone } : {}) };
    return { ok: true, value: TenantSettings.parse(settings) };
  },
};
