import { type Deal, DealCreate, DealUpdate, FieldDefinition, RemoteId } from '@gimble/server';
import { type FieldCache, fail, type Outcome, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { deals } from '../../src/deal.js';
import { dealOf, dealProperties, dealUnified } from '../../src/map/deal.js';
import { callContext, fakeHttp } from './http.js';

const define = (key: string, type: FieldDefinition['type'], custom = false) =>
  FieldDefinition.parse({
    objectType: 'deal',
    key,
    label: key,
    type,
    custom,
    required: false,
    readOnly: false,
    ...(dealUnified[key] === undefined ? {} : { unifiedField: dealUnified[key] }),
  });
const definitions = [
  define('dealname', 'text'),
  define('amount', 'money'),
  define('closedate', 'datetime'),
  define('pipeline', 'unsupported'),
  define('dealstage', 'unsupported'),
  define('hubspot_owner_id', 'user'),
  define('region', 'text', true),
];
const withCurrency = [...definitions, define('deal_currency_code', 'unsupported')];
const settings = TenantSettings.parse({ defaultCurrency: 'USD', multiCurrency: false, timeZone: 'US/Eastern' });
const view = { definitions, settings };
const many = { definitions: withCurrency, settings: { ...settings, multiCurrency: true } };
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: settings }),
};

const record = (properties: Record<string, string | null> = {}) => ({
  id: '41',
  properties: {
    dealname: 'Renewal',
    amount: '1500.00',
    closedate: '2026-03-02T03:30:00.000Z',
    pipeline: 'default',
    dealstage: 'sent',
    hubspot_owner_id: '77',
    region: 'West',
    ...properties,
  },
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});
const stage = (id: string, displayOrder: number, probability: string) => ({
  id,
  label: id,
  displayOrder,
  metadata: { probability },
  archived: false,
});
const pipelines = {
  results: [
    {
      id: 'default',
      label: 'Sales',
      displayOrder: 0,
      archived: false,
      stages: [stage('sent', 0, '0.9'), stage('won', 1, '1.0'), stage('lost', 2, '0.0')],
    },
  ],
};
const associated = (...to: readonly { readonly id: string; readonly typeId: number }[]) => ({
  results: [
    {
      from: { id: '41' },
      to: to.map(({ id, typeId }) => ({
        toObjectId: id,
        associationTypes: [{ category: 'HUBSPOT_DEFINED', typeId }],
      })),
    },
  ],
});
const outcomes = new Map([
  ['sent', 'open'],
  ['won', 'won'],
] as const);
const id = RemoteId.parse('41');
const update = (changes: object) => DealUpdate.parse(changes);
const issues = (got: ReturnType<typeof dealProperties>) => (got.ok ? got : got.error.issues?.map(({ path }) => path));

describe('dealOf', () => {
  it('maps the fields, the links and the outcome of the stage to the unified deal', () => {
    const deal = dealOf(record(), view, { companyId: '6', contactIds: ['31', '32'], outcomes });
    expect(deal).toEqual({
      id: '41',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-03T03:04:05.000Z',
      name: 'Renewal',
      amount: { amount: '1500.00', currency: 'USD' },
      closeDate: '2026-03-01',
      pipelineId: 'default',
      stageId: 'sent',
      outcome: 'open',
      ownerId: '77',
      companyId: '6',
      contactIds: ['31', '32'],
      customFields: { region: { type: 'text', value: 'West' } },
      status: 'active',
    });
  });

  it('gives the moment a closed deal was closed, and not that of an open one', () => {
    const linked = { contactIds: [], outcomes };
    expect(dealOf(record({ dealstage: 'won' }), view, linked)).toMatchObject({
      outcome: 'won',
      closedAt: '2026-03-02T03:30:00.000Z',
    });
    expect(dealOf(record(), view, linked).closedAt).toBeUndefined();
  });

  it('reads a deal with nothing filled in, and one in a stage the account no longer has as open', () => {
    const empty = { dealname: null, amount: '', closedate: null, dealstage: 'gone' };
    expect(dealOf(record(empty), view, undefined)).toMatchObject({ name: '41', outcome: 'open', contactIds: [] });
    expect(dealOf({ ...record(), properties: {} }, view, undefined)).toMatchObject({ outcome: 'open' });
  });

  it('gives the currency of the deal, and none when the account has several and the deal names none', () => {
    const amount = (properties: Record<string, string>) => dealOf(record(properties), many, undefined).amount;
    expect(amount({ deal_currency_code: 'EUR' })).toEqual({ amount: '1500.00', currency: 'EUR' });
    expect(amount({})).toEqual({ amount: '1500.00' });
  });
});

describe('dealProperties', () => {
  it('sends the fields, with the close date as noon of the day in the time zone of the account', () => {
    const changes = update({
      name: 'Renewal',
      amount: { amount: '20.50', currency: 'USD' },
      closeDate: '2026-01-15',
      pipelineId: 'default',
      stageId: 'won',
      ownerId: '77',
      customFields: { region: { type: 'text', value: 'East' } },
    });
    expect(dealProperties(changes, view)).toEqual({
      ok: true,
      value: {
        dealname: 'Renewal',
        amount: '20.50',
        closedate: '2026-01-15T17:00:00.000Z',
        pipeline: 'default',
        dealstage: 'won',
        hubspot_owner_id: '77',
        region: 'East',
      },
    });
  });

  it('sends another currency only to an account that has a field for it', () => {
    const changes = update({ amount: { amount: '5', currency: 'EUR' } });
    expect(dealProperties(changes, many)).toEqual({ ok: true, value: { amount: '5', deal_currency_code: 'EUR' } });
    expect(issues(dealProperties(changes, view))).toEqual(['amount.currency']);
  });

  it('sends an amount without a currency as it is', () => {
    expect(dealProperties(update({ amount: { amount: '5' } }), many)).toEqual({ ok: true, value: { amount: '5' } });
  });

  it('empties the amount and leaves the currency of the deal', () => {
    expect(dealProperties(update({}), many, ['amount', 'closeDate'])).toEqual({
      ok: true,
      value: { amount: '', closedate: '' },
    });
  });
});

describe('deal handlers', () => {
  const context = (http: ReturnType<typeof fakeHttp>['http']) => callContext(http, cache);

  it('reads the primary company, every contact and the outcome of a deal', async () => {
    const company = associated({ id: '5', typeId: 341 }, { id: '6', typeId: 5 });
    const { http, sent } = fakeHttp([
      record({ dealstage: 'lost' }),
      company,
      associated({ id: '31', typeId: 3 }, { id: '32', typeId: 3 }),
      pipelines,
    ]);
    const got = await deals.get?.(context(http), id, {});
    expect(got).toMatchObject({ ok: true, value: { companyId: '6', contactIds: ['31', '32'], outcome: 'lost' } });
    expect(sent.map(({ url }) => url.replace('https://api.hubapi.com/crm/', ''))).toEqual([
      'objects/2026-09/deals/41',
      'associations/2026-09/deals/companies/batch/read',
      'associations/2026-09/deals/contacts/batch/read',
      'pipelines/2026-09/0-3',
    ]);
  });

  it('creates a deal in the first open stage of the default pipeline, linked to its company and contacts', async () => {
    const { http, sent } = fakeHttp([pipelines, record()]);
    const changes = DealCreate.parse({ name: 'Renewal', companyId: '6', contactIds: ['31', '32'] });
    const got = await deals.create?.(context(http), changes);
    expect(got).toMatchObject({ ok: true, value: { companyId: '6', contactIds: ['31', '32'], outcome: 'open' } });
    const link = (to: string, associationTypeId: number) => ({
      to: { id: to },
      types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId }],
    });
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: {
        properties: { dealname: 'Renewal', pipeline: 'default', dealstage: 'sent' },
        associations: [link('6', 5), link('31', 3), link('32', 3)],
      },
    });
  });

  it('sends the pipeline with a new stage, and reads the deal, whose other fields the answer leaves out', async () => {
    const none = { results: [] };
    const changed = { ...record(), properties: { dealstage: 'won' } };
    const { http, sent } = fakeHttp([pipelines, changed, record({ dealstage: 'won' }), none, none, pipelines]);
    const got = await deals.update?.(context(http), id, { changes: update({ stageId: 'won' }), options: {} });
    expect(got).toMatchObject({ ok: true, value: { name: 'Renewal', stageId: 'won', outcome: 'won' } });
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: { properties: { pipeline: 'default', dealstage: 'won' } },
    });
  });

  it('does not read the pipelines before an update that moves nothing', async () => {
    const none = { results: [] };
    const { http, sent } = fakeHttp([record(), record(), none, none, pipelines]);
    await deals.update?.(context(http), id, { changes: update({ name: 'New' }), options: {} });
    expect(sent.map(({ method }) => method)).toEqual(['PATCH', 'GET', 'POST', 'POST', 'GET']);
  });

  it('returns the failure when the pipelines cannot be read, and creates nothing', async () => {
    const refused = fail('permission_denied', 'No.');
    const { http, sent } = fakeHttp([]);
    const denied = { ...http, json: async () => refused };
    const got: Outcome<Deal> | undefined = await deals.create?.(context(denied), DealCreate.parse({ name: 'A' }));
    expect([got, sent]).toEqual([refused, []]);
  });

  it.each(['associations/2026-09/deals/companies', 'associations/2026-09/deals/contacts', 'pipelines/'])(
    'returns the failure when the call to %s of a read is refused',
    async (part) => {
      const none = { results: [] };
      const { http } = fakeHttp([record(), none, none, pipelines]);
      const refused = fail('unavailable', 'Down.', { retryable: true });
      const json: typeof http.json = async (request, schema, classifier) =>
        request.url.includes(part) ? refused : http.json(request, schema, classifier);
      expect(await deals.get?.(context({ ...http, json }), id, {})).toEqual(refused);
    },
  );

  it('sends no write for a place the account does not have, or when the pipelines cannot be read', async () => {
    const moved = { changes: update({ stageId: 'gone' }), options: {} };
    const { http, sent } = fakeHttp([pipelines, pipelines, {}]);
    const got = [
      await deals.update?.(context(http), id, moved),
      await deals.create?.(context(http), DealCreate.parse({ name: 'A', stageId: 'gone' })),
      await deals.update?.(context(http), id, moved),
    ];
    expect(got.map((one) => one?.ok === false && one.error.code)).toEqual([
      'validation_failed',
      'validation_failed',
      'response_invalid',
    ]);
    expect(sent.map(({ method }) => method)).toEqual(['GET', 'GET', 'GET']);
  });

  it('creates a deal that links to nothing', async () => {
    const { http, sent } = fakeHttp([pipelines, record()]);
    const got = await deals.create?.(context(http), DealCreate.parse({ name: 'Renewal' }));
    expect(got).toMatchObject({ ok: true, value: { contactIds: [] } });
    expect(sent[1]?.body).not.toHaveProperty('value.associations');
  });

  it('keeps only the deals whose name is the one searched for', async () => {
    const none = { results: [] };
    const found = { results: [record(), { ...record({ dealname: 'Renewals' }), id: '42' }] };
    const { http } = fakeHttp([found, none, none, pipelines]);
    const got = await deals.search?.(context(http), { field: 'name', value: ' Renewal' });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: '41' }] } });
  });
});
