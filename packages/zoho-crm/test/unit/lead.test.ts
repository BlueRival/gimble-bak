import { LeadConvert, LeadUpdate, RemoteId } from '@gimble/core';
import { type FieldCache, type Outcome, TenantSettings } from '@gimble/core/connector';
import { describe, expect, it } from 'vitest';
import { leads } from '../../src/lead.js';
import { definitionOf } from '../../src/map/fields.js';
import { leadUnified } from '../../src/map/lead.js';
import { Field } from '../../src/vendor/field.js';
import { callContext, fakeHttp } from './http.js';

const field = (api_name: string, data_type: string) =>
  definitionOf('lead', Field.parse({ api_name, data_type, field_label: api_name }), leadUnified);
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: [field('Lead_Status', 'picklist'), field('Zip_Code', 'text')] }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
};
const id = RemoteId.parse('3652397000000649013');
const lead = {
  id,
  Full_Name: 'Ada Example',
  Last_Name: 'Example',
  Company: 'Example Co',
  Lead_Status: 'Contacted',
  Zip_Code: '10115',
  Converted__s: true,
  Converted_Date_Time: '2026-02-01T10:00:00+01:00',
  Converted_Contact: { name: 'Ada Example', id: '3652397000000649020' },
  Converted_Account: null,
};
const codeOf = <T>(got: Outcome<T>) => (got.ok ? 'ok' : got.error.code);

function all() {
  const { get, list, update, convert } = leads;
  if (!get || !list || !update || !convert) throw new Error('an operation is missing');
  return { get, list, update, convert };
}
const handlers = all();
const details = {
  Contacts: { name: 'Ada Example', id: '3652397000000649020' },
  Accounts: { name: 'Example Co', id: '3652397000000649021' },
  Deals: { name: 'First order', id: '3652397000000649022' },
};
const done = { data: [{ code: 'SUCCESS', status: 'success', details }] };

describe('leads', () => {
  it('reads a converted lead with what it became', async () => {
    const { http } = fakeHttp([{ data: [lead] }]);
    const got = await handlers.get(callContext(http, cache), id, {});
    expect(got).toMatchObject({
      ok: true,
      value: {
        name: 'Ada Example',
        companyName: 'Example Co',
        leadStatus: 'Contacted',
        addresses: [{ kind: 'other', postalCode: '10115' }],
        converted: true,
        convertedAt: '2026-02-01T09:00:00.000Z',
        convertedContactId: '3652397000000649020',
      },
    });
    expect(got.ok && got.value.convertedCompanyId).toBeUndefined();
  });

  it('asks a list for the conversion fields, which not every account lists as fields', async () => {
    const { http, sent } = fakeHttp([{ data: [lead] }]);
    await handlers.list(callContext(http, cache), {});
    expect(JSON.stringify(sent[0]?.body)).toContain('Converted__s');
  });

  it('sends a new status', async () => {
    const { http, sent } = fakeHttp([{ data: [{ details: { id } }] }, { data: [lead] }]);
    const changes = LeadUpdate.parse({ leadStatus: 'Contacted' });
    await handlers.update(callContext(http, cache), id, { changes, options: {} });
    expect(sent[0]?.body).toEqual({ kind: 'json', value: { data: [{ Lead_Status: 'Contacted' }] } });
  });

  it('converts a lead into an existing contact, a new company and a deal, in one call', async () => {
    const { http, sent } = fakeHttp([done]);
    const input = LeadConvert.parse({
      contact: { mode: 'existing', id: '3652397000000649020' },
      company: { mode: 'create' },
      deal: { name: 'First order', closeDate: '2026-03-01', pipelineId: 'Standard', stageId: 'Qualification' },
      ownerId: '3652397000000186017',
    });
    const got = await handlers.convert(callContext(http, cache), id, input);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: 'POST',
      retrySafe: false,
      url: `https://www.zohoapis.eu/crm/v8/Leads/${id}/actions/convert`,
    });
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: {
        data: [
          {
            Contacts: { id: '3652397000000649020' },
            Deals: {
              Deal_Name: 'First order',
              Closing_Date: '2026-03-01',
              Pipeline: 'Standard',
              Stage: 'Qualification',
            },
            assign_to: { id: '3652397000000186017' },
          },
        ],
      },
    });
    expect(got).toEqual({
      ok: true,
      value: {
        contactId: '3652397000000649020',
        companyId: '3652397000000649021',
        dealId: '3652397000000649022',
      },
    });
  });

  it.each([
    ['a conversion without a company', { company: { mode: 'none' } }, 'unsupported'],
    ['a deal without a close date', { deal: { name: 'x', stageId: 'Qualification' } }, 'validation_failed'],
    ['a deal without a stage', { deal: { name: 'x', closeDate: '2026-03-01' } }, 'validation_failed'],
  ])('refuses %s before any request', async (_, more, expected) => {
    const { http, sent } = fakeHttp([]);
    const input = LeadConvert.parse({ contact: { mode: 'create' }, company: { mode: 'create' }, ...more });
    expect(codeOf(await handlers.convert(callContext(http, cache), id, input))).toBe(expected);
    expect(sent).toEqual([]);
  });
});
