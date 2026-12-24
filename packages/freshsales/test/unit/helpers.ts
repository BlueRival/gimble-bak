import { FieldDefinition, Instant, type Issue, type JsonObject, RemoteId } from '@gimble/server';
import { type FieldCache, type HttpRequest, TenantSettings } from '@gimble/server/connector';
import { callContext, fakeHttp } from './http.js';

export const base = 'https://example.myfreshworks.com/crm/sales/api/';
export const id = (value: number) => RemoteId.parse(String(value));
export const at = (day: number) => Instant.parse(`2026-02-0${String(day)}T10:00:00Z`);
export const choices = (...given: readonly (readonly [string, string])[]) =>
  given.map(([key, label]) => ({ key, label, active: true }));
export const definition = (key: string, type: string, more: JsonObject = {}) =>
  FieldDefinition.parse({
    objectType: 'deal',
    key,
    label: key,
    type,
    custom: true,
    required: false,
    readOnly: false,
    ...more,
  });
export const cacheOf = (...definitions: readonly FieldDefinition[]): FieldCache => ({
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'USD' }) }),
});
export const dealFields = cacheOf(
  definition('currency_id', 'enum', {
    unifiedField: 'amount',
    custom: false,
    options: choices(['5', 'EUR'], ['6', 'USD']),
  }),
  definition('deal_stage_id', 'enum', {
    unifiedField: 'stageId',
    custom: false,
    options: choices(['1', 'New'], ['2', 'Won'], ['3', 'Lost'], ['4', 'Finished']),
  }),
);
export const run = (bodies: readonly (object | null)[], cache?: FieldCache) => {
  const { http, sent } = fakeHttp(bodies);
  return { ctx: callContext(http, cache), sent };
};
export interface Ended {
  readonly ok: boolean;
  readonly error?: { readonly code: string; readonly issues?: readonly Issue[] };
}
export const codeOf = (got: Ended | undefined) => (got?.ok === true ? 'ok' : got?.error?.code);
export const pathOf = (got: Ended | undefined) => got?.error?.issues?.[0]?.path;
export const bodyOf = (request: HttpRequest | undefined) =>
  request?.body?.kind === 'json' ? request.body.value : undefined;
export const paths = (sent: readonly HttpRequest[]) =>
  sent.map(({ method, url }) => `${method} ${url.replace(base, '')}`);

export const account = (n: number, more: JsonObject = {}): JsonObject => ({
  id: n,
  name: 'Example Co',
  address: null,
  custom_field: {},
  ...more,
});
