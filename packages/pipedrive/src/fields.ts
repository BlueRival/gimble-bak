// Field definitions and tenant settings, written from:
// https://developers.pipedrive.com/docs/api/v1/openapi.yaml (GET /users/me: default_currency, timezone_name)
import { fail, type FieldsHandler, TenantSettings } from 'gimble/connector';
import { v1 } from './api.js';
import { classify } from './classify.js';
import { Me } from './vendor/auth.js';

export const fields: FieldsHandler = {
  list: (_ctx, objectType) =>
    Promise.resolve(
      objectType === 'user'
        ? { ok: true, value: [] }
        : fail('unsupported', `This connection has no fields for ${objectType}.`),
    ),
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
