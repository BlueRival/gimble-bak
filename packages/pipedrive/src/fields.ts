// Field definitions and tenant settings, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users/me: default_currency, timezone_name)
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizationFields: limit up to 500, cursor)
import type { FieldDefinition } from 'gimble';
import { type FieldsContext, fail, type FieldsHandler, type Outcome, TenantSettings } from 'gimble/connector';
import { v1, v2 } from './api.js';
import { classify } from './classify.js';
import { companyUnified } from './map/company.js';
import { definitionOf } from './map/fields.js';
import { Me } from './vendor/auth.js';
import { FieldPage } from './vendor/field.js';

/** The most fields Pipedrive returns at once. */
const maxFields = 500;

async function companyFields({ http, credentials }: FieldsContext): Promise<Outcome<readonly FieldDefinition[]>> {
  const url = v2(credentials, 'organizationFields');
  const request = { method: 'GET', url, operation: 'fields.company', retrySafe: true, auth: 'grant' } as const;
  const got = await http.json({ ...request, query: { limit: String(maxFields) } }, FieldPage, classify);
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  if (more?.next_cursor) {
    return fail(
      'unsupported',
      `This account has more than ${maxFields} company fields, which this connector cannot read yet.`,
    );
  }
  return { ok: true, value: (data ?? []).map((field) => definitionOf('company', field, companyUnified)) };
}

export const fields: FieldsHandler = {
  list: (ctx, objectType) => {
    if (objectType === 'company') return companyFields(ctx);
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
