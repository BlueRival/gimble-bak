// Field definitions and tenant settings, written from:
// https://developer.salesforce.com/docs/atlas.en-us.object_reference.meta/object_reference/ (the Object Reference),
// page sforce_api_objects_organization.htm (TimeZoneSidKey: the default time zone of the org; it names no currency)
// The currency of an org is not read yet: CurrencyType names the corporate currency, but only in orgs with more than
// one currency, and what a query of it answers in other orgs is not stated.
import { fail, type FieldsHandler, TenantSettings } from 'gimble/connector';
import { z } from 'zod';
import { queryFirst } from './query.js';

const Organization = z.looseObject({ TimeZoneSidKey: z.string().nullish() });

export const fields: FieldsHandler = {
  list: (_ctx, objectType) => {
    if (objectType === 'user') return Promise.resolve({ ok: true, value: { items: [] } });
    return Promise.resolve(fail('unsupported', `This connection has no fields for ${objectType}.`));
  },
  settings: async (ctx) => {
    const soql = 'SELECT TimeZoneSidKey FROM Organization';
    const got = await queryFirst(ctx, { operation: 'settings', soql }, Organization);
    if (!got.ok) return got;
    const timeZone = got.value?.TimeZoneSidKey;
    return { ok: true, value: TenantSettings.parse(timeZone ? { timeZone } : {}) };
  },
};
