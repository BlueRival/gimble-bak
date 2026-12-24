// Field definitions and tenant settings, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users/me: default_currency, timezone_name)
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /organizationFields, /personFields, /dealFields,
// /activityFields: limit up to 500, cursor)
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /leads: leads "inherit the custom fields' structure
// from deals")
import type { FieldDefinition, Page } from '@gimble/server';
import { type FieldsContext, fail, type FieldsHandler, type Outcome, TenantSettings } from '@gimble/server/connector';
import { v1, v2 } from './api.js';
import { classify } from './classify.js';
import { callUnified } from './map/call.js';
import { companyUnified } from './map/company.js';
import { contactUnified } from './map/contact.js';
import { dealUnified } from './map/deal.js';
import { definitionOf } from './map/fields.js';
import { meetingUnified } from './map/meeting.js';
import { taskUnified } from './map/task.js';
import { nextOf } from './records.js';
import { Me } from './vendor/auth.js';
import { FieldPage } from './vendor/field.js';

/** Where the fields of each object come from, and which of them back unified fields. */
const sources = {
  company: { path: 'organizationFields', unified: companyUnified },
  contact: { path: 'personFields', unified: contactUnified },
  deal: { path: 'dealFields', unified: dealUnified },
  /** Leads have no fields of their own: they take the custom fields of deals, and none of their standard ones. */
  lead: { path: 'dealFields', unified: dealUnified, customOnly: true },
  task: { path: 'activityFields', unified: taskUnified },
  call: { path: 'activityFields', unified: callUnified },
  meeting: { path: 'activityFields', unified: meetingUnified },
} as const;

const hasSource = (objectType: string): objectType is keyof typeof sources => Object.hasOwn(sources, objectType);

/** The most fields Pipedrive returns in one page. */
const maxFields = 500;

/** One page of the field definitions of one object, read from its fields endpoint. */
async function fieldsOf(
  { http, credentials }: FieldsContext,
  objectType: keyof typeof sources,
  cursor: string | undefined,
): Promise<Outcome<Page<FieldDefinition>>> {
  const source = sources[objectType];
  const { path, unified } = source;
  const customOnly = 'customOnly' in source;
  const request = {
    method: 'GET',
    url: v2(credentials, path),
    operation: `fields.${objectType}`,
    retrySafe: true,
  } as const;
  const query = { limit: String(maxFields), ...(cursor === undefined ? {} : { cursor }) };
  const got = await http.json({ ...request, auth: 'grant', query }, FieldPage, classify);
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  const kept = (data ?? []).filter((field) => !customOnly || field.is_custom_field);
  const items = kept.map((field) => definitionOf(objectType, field, unified));
  return { ok: true, value: { items, ...nextOf(more?.next_cursor) } };
}

export const fields: FieldsHandler = {
  list: (ctx, objectType, cursor) => {
    if (hasSource(objectType)) return fieldsOf(ctx, objectType, cursor);
    if (objectType === 'user' || objectType === 'pipeline' || objectType === 'note')
      return Promise.resolve({ ok: true, value: { items: [] } });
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
