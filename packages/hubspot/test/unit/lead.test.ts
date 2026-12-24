import { FieldDefinition, LeadCreate, LeadUpdate, ListQuery, RemoteId, SearchQuery } from '@gimble/server';
import { TenantSettings, type FieldCache } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { leads } from '../../src/lead.js';
import { manifest } from '../../src/manifest.js';
import { leadOf, leadProperties } from '../../src/map/lead.js';
import { callContext, fakeHttp } from './http.js';

const definitions = [
  FieldDefinition.parse({
    objectType: 'lead',
    key: 'hs_lead_label',
    label: 'Lead label',
    type: 'enum',
    custom: false,
    required: false,
    readOnly: false,
    unifiedField: 'leadStatus',
    options: [{ key: 'WARM', label: 'Warm', active: true }],
  }),
  FieldDefinition.parse({
    objectType: 'lead',
    key: 'budget_note',
    label: 'Budget note',
    type: 'text',
    custom: true,
    required: false,
    readOnly: false,
  }),
];
const settings = TenantSettings.parse({ defaultCurrency: 'USD' });
const view = { definitions, settings };
const cache: FieldCache = {
  definitions: async (objectType) => ({ ok: true, value: objectType === 'lead' ? definitions : [] }),
  settings: async () => ({ ok: true, value: settings }),
};
const context = (http: Parameters<typeof callContext>[0]) => callContext(http, cache);

const leadRecord = (properties: Record<string, string | null>) => ({
  id: '41',
  properties,
  createdAt: '2026-01-02T03:04:05.000Z',
  updatedAt: '2026-01-03T03:04:05.000Z',
});
const contactRecord = { id: '31', properties: { firstname: 'Ada', lastname: 'Example', email: 'ada@example.com' } };
const ada = {
  firstName: 'Ada',
  lastName: 'Example',
  emails: [{ address: 'ada@example.com', kind: 'other', primary: true }],
  phones: [],
  addresses: [],
} as const;

const primaryContact = { category: 'HUBSPOT_DEFINED', typeId: 578, label: 'Primary' };
const otherContact = { category: 'HUBSPOT_DEFINED', typeId: 608, label: null };
const associated = (from: string, ...to: readonly { readonly id: string; readonly types: readonly object[] }[]) => ({
  from: { id: from },
  to: to.map(({ id, types }) => ({ toObjectId: id, associationTypes: types })),
});
const batch = (...results: readonly object[]) => ({ status: 'COMPLETE', results });

const id = RemoteId.parse('41');
const assocUrl = 'https://api.hubapi.com/crm/associations/2026-09/leads/contacts/batch/read';
const contactsUrl = 'https://api.hubapi.com/crm/objects/2026-09/contacts';
const leadsUrl = 'https://api.hubapi.com/crm/objects/2026-09/leads';

function handlers() {
  const { list, get, create, update, search } = leads;
  if (list === undefined || get === undefined || create === undefined || update === undefined || search === undefined)
    throw new Error('missing');
  return { list, get, create, update, search };
}

describe('leadOf', () => {
  it('reads the name and label of the lead, and the person fields of its primary contact', () => {
    const lead = leadOf(
      leadRecord({ hs_lead_name: 'Ada at Example', hs_lead_label: 'WARM', budget_note: 'Q3' }),
      view,
      ada,
    );
    expect(lead).toEqual({
      id: '41',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-01-03T03:04:05.000Z',
      customFields: { budget_note: { type: 'text', value: 'Q3' } },
      name: 'Ada at Example',
      leadStatus: 'WARM',
      ...ada,
      converted: false,
      status: 'active',
    });
  });

  it('falls back to the name of the contact, then to the id, when the lead has no name', () => {
    expect(leadOf(leadRecord({ hs_lead_name: ' ' }), view, ada).name).toBe('Ada Example');
    expect(leadOf(leadRecord({}), view, undefined)).toMatchObject({
      name: '41',
      emails: [],
      phones: [],
      addresses: [],
    });
  });
});

describe('leadProperties', () => {
  it('sends the label and the custom fields, and leaves the person fields to the contact', () => {
    const changes = LeadUpdate.parse({
      firstName: 'Ada',
      title: 'Engineer',
      leadStatus: 'WARM',
      customFields: { budget_note: { type: 'text', value: 'Q4' } },
    });
    expect(leadProperties(changes, view, [])).toEqual({
      ok: true,
      value: { hs_lead_label: 'WARM', budget_note: 'Q4' },
    });
  });

  it('empties the label when it is cleared', () => {
    expect(leadProperties(LeadUpdate.parse({}), view, ['leadStatus', 'firstName'])).toEqual({
      ok: true,
      value: { hs_lead_label: '' },
    });
  });
});

describe('lead handlers', () => {
  it('reads a lead with the person fields of its primary contact, not of another contact', async () => {
    const { http, sent } = fakeHttp([
      leadRecord({ hs_lead_name: 'Ada at Example' }),
      batch(associated('41', { id: '35', types: [otherContact] }, { id: '31', types: [primaryContact] })),
      batch(contactRecord),
    ]);
    const got = await handlers().get(context(http), id, {});
    expect(got).toMatchObject({ ok: true, value: { name: 'Ada at Example', ...ada } });
    expect(sent.map(({ method, url, operation }) => [method, url, operation])).toEqual([
      ['GET', `${leadsUrl}/41`, 'lead.get'],
      ['POST', assocUrl, 'lead.associations'],
      ['POST', `${contactsUrl}/batch/read`, 'contact.batch_read'],
    ]);
    expect(sent[2]?.body).toEqual({
      kind: 'json',
      value: {
        inputs: [{ id: '31' }],
        properties: expect.arrayContaining(['firstname', 'lastname', 'jobtitle', 'email', 'phone', 'address']),
        propertiesWithHistory: [],
      },
    });
  });

  it('reads the contacts of a page in batches of at most 100', async () => {
    const ids = Array.from({ length: 101 }, (_, index) => String(index + 1));
    const { http, sent } = fakeHttp([
      { results: ids.map((leadId) => leadRecord({ hs_lead_name: `Lead ${leadId}` })) },
      batch(...ids.map((leadId) => associated(leadId, { id: `c${leadId}`, types: [primaryContact] }))),
      batch(),
      batch(),
    ]);
    const got = await handlers().list(context(http), ListQuery.parse({}));
    expect(got.ok).toBe(true);
    const inputs = sent.slice(2).map(({ body }) => JSON.stringify(body).match(/"id":/g)?.length);
    expect(inputs).toEqual([100, 1]);
  });

  it.each([
    { failing: 'the associations', bodies: [leadRecord({}), { refused: true }] },
    {
      failing: 'the contacts',
      bodies: [leadRecord({}), batch(associated('41', { id: '31', types: [primaryContact] })), { refused: true }],
    },
  ])('returns the failure when $failing of a lead cannot be read', async ({ bodies }) => {
    const { http } = fakeHttp(bodies);
    expect(await handlers().get(context(http), id, {})).toMatchObject({
      ok: false,
      error: { code: 'response_invalid' },
    });
  });

  it('reads a lead without a person when its primary contact cannot be read', async () => {
    const { http } = fakeHttp([
      leadRecord({ hs_lead_name: 'Ada at Example' }),
      batch(associated('41', { id: '31', types: [primaryContact] })),
      batch(),
    ]);
    const got = await handlers().get(context(http), id, {});
    expect(got).toMatchObject({ ok: true, value: { name: 'Ada at Example', emails: [], phones: [], addresses: [] } });
  });

  it('creates the contact, then the lead named after it and associated to it as its primary contact', async () => {
    const { http, sent } = fakeHttp([
      contactRecord,
      leadRecord({ hs_lead_name: 'Ada Example', hs_lead_label: 'WARM' }),
    ]);
    const changes = LeadCreate.parse({
      firstName: 'Ada',
      lastName: 'Example',
      emails: [{ address: 'ada@example.com', kind: 'other', primary: true }],
      leadStatus: 'WARM',
    });
    const got = await handlers().create(context(http), changes);
    expect(got).toMatchObject({ ok: true, value: { id: '41', name: 'Ada Example', leadStatus: 'WARM', ...ada } });
    expect(sent.map(({ method, url, operation }) => [method, url, operation])).toEqual([
      ['POST', contactsUrl, 'contact.create'],
      ['POST', leadsUrl, 'lead.create'],
    ]);
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: { properties: { firstname: 'Ada', lastname: 'Example', email: 'ada@example.com' } },
    });
    expect(sent[1]?.body).toEqual({
      kind: 'json',
      value: {
        properties: { hs_lead_label: 'WARM', hs_lead_name: 'Ada Example' },
        associations: [
          { to: { id: '31' }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 578 }] },
        ],
      },
    });
  });

  it('names the contact it made when the create of the lead fails', async () => {
    const { http } = fakeHttp([contactRecord, { refused: true }]);
    const got = await handlers().create(context(http), LeadCreate.parse({ firstName: 'Ada' }));
    expect(got).toMatchObject({ ok: false, error: { partial: [{ objectType: 'contact', id: '31' }] } });
  });

  it('makes no lead when the create of the contact fails', async () => {
    const { http, sent } = fakeHttp([{ refused: true }]);
    const got = await handlers().create(context(http), LeadCreate.parse({ firstName: 'Ada' }));
    expect(got.ok).toBe(false);
    expect(got.ok || 'partial' in got.error).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('writes person fields to the primary contact, then reads the lead back', async () => {
    const { http, sent } = fakeHttp([
      batch(associated('41', { id: '31', types: [primaryContact] })),
      contactRecord,
      contactRecord,
      leadRecord({ hs_lead_name: 'Ada at Example' }),
      batch(associated('41', { id: '31', types: [primaryContact] })),
      batch(contactRecord),
    ]);
    const got = await handlers().update(context(http), id, {
      changes: LeadUpdate.parse({ title: 'Engineer' }),
      options: { clear: ['lastName'] },
    });
    expect(got).toMatchObject({ ok: true, value: { name: 'Ada at Example' } });
    expect(sent.map(({ method, url }) => [method, url])).toEqual([
      ['POST', assocUrl],
      ['PATCH', `${contactsUrl}/31`],
      ['GET', `${contactsUrl}/31`],
      ['GET', `${leadsUrl}/41`],
      ['POST', assocUrl],
      ['POST', `${contactsUrl}/batch/read`],
    ]);
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { properties: { lastname: '', jobtitle: 'Engineer' } } });
  });

  it('writes only the lead when no person field changes', async () => {
    const { http, sent } = fakeHttp([
      { id: '41', properties: {} },
      leadRecord({ hs_lead_label: 'WARM' }),
      batch(),
      batch(),
    ]);
    const got = await handlers().update(context(http), id, {
      changes: LeadUpdate.parse({ leadStatus: 'WARM' }),
      options: {},
    });
    expect(got).toMatchObject({ ok: true, value: { leadStatus: 'WARM' } });
    expect(sent.map(({ method }) => method)).toEqual(['PATCH', 'GET', 'POST']);
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { properties: { hs_lead_label: 'WARM' } } });
  });

  it('changes nothing when the lead has no primary contact to hold its person fields', async () => {
    const { http, sent } = fakeHttp([batch()]);
    const got = await handlers().update(context(http), id, {
      changes: LeadUpdate.parse({ firstName: 'Ada' }),
      options: {},
    });
    expect(got).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(1);
  });

  it('changes nothing when the primary contact of a lead cannot be looked up', async () => {
    const { http, sent } = fakeHttp([{ refused: true }]);
    const got = await handlers().update(context(http), id, {
      changes: LeadUpdate.parse({ title: 'Engineer' }),
      options: {},
    });
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(sent).toHaveLength(1);
  });

  it('searches by the lead name, keeping only names equal after trimming', async () => {
    const { http, sent } = fakeHttp([
      {
        total: 2,
        results: [
          leadRecord({ hs_lead_name: ' Ada Example ' }),
          { id: '42', properties: { hs_lead_name: 'ada example' } },
          { id: '43', properties: {} },
        ],
      },
      batch(),
    ]);
    const got = await handlers().search(context(http), SearchQuery.parse({ field: 'name', value: 'Ada Example' }));
    expect(got.ok && got.value.items.map((lead) => lead.id)).toEqual(['41']);
    expect(sent[0]?.body).toMatchObject({
      value: { filterGroups: [{ filters: [{ propertyName: 'hs_lead_name', operator: 'EQ', value: 'Ada Example' }] }] },
    });
  });

  it('counts a lead search against the search limit', () => {
    const rule = manifest.limits.find((limit) => limit.operations?.includes('contact.search'));
    expect(rule?.operations).toContain('lead.search');
  });
});
