import { DealCreate, DealUpdate, type FieldDefinition, LeadConvert, RemoteId } from '@gimble/server';
import { type FieldCache, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { deals } from '../../src/deal.js';
import { leads } from '../../src/lead.js';
import { dealUnified } from '../../src/map/deal.js';
import { definitionOf } from '../../src/map/fields.js';
import { pipelines } from '../../src/pipeline.js';
import { Field } from '../../src/vendor/field.js';
import { callContext, fakeHttp } from './http.js';

const choice = (actual_value: string, forecast_type: string, probability: number) => ({
  actual_value,
  display_value: actual_value,
  forecast_type,
  probability,
  type: 'used',
});
const none = { actual_value: '-None-', display_value: '-None-', type: 'used' };
const stage = {
  api_name: 'Stage',
  data_type: 'picklist',
  field_label: 'Stage',
  pick_list_values: [
    none,
    { ...choice('Id. Decision Makers', 'Open', 40), display_value: 'Identify Decision Makers' },
    choice('Closed Won', 'Closed Won', 100),
    choice('Closed Lost', 'Closed Lost', 0),
  ],
};
const amount = { api_name: 'Amount', data_type: 'currency', field_label: 'Amount' };
const reason = { api_name: 'Reason_For_Loss__s', data_type: 'picklist', field_label: 'Reason For Loss' };
const definitions: readonly FieldDefinition[] = [stage, amount, reason].map((field) =>
  definitionOf('deal', Field.parse(field), dealUnified),
);
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'EUR' }) }),
};
const dealFields = { fields: [stage, amount, reason] };
const layouts = {
  layouts: [
    { id: '11', name: 'Standard', status: 'active' },
    { id: '12', name: 'Old', status: 'inactive' },
  ],
};
const inPipeline = (actual_value: string, forecast_type: string, sequence_number: number) => ({
  id: String(sequence_number),
  actual_value,
  display_value: actual_value === 'Id. Decision Makers' ? 'Identify Decision Makers' : actual_value,
  forecast_type,
  sequence_number,
});
const maps = [
  inPipeline('Closed Won', 'Closed Won', 2),
  inPipeline('Id. Decision Makers', 'Open', 1),
  inPipeline('Closed Lost', 'Closed Lost', 3),
];
const standard = { id: '21', actual_value: 'Standard (Standard)', display_value: 'Standard', default: true, maps };
const old = { id: '22', actual_value: 'Old (Old)', display_value: 'Old', default: true, maps };
const everyPipeline = [dealFields, layouts, { pipeline: [standard] }, { pipeline: [old] }];
const id = RemoteId.parse('3652397000000649013');
const deal = {
  id,
  Deal_Name: 'First order',
  Amount: 1200.5,
  Stage: 'Identify Decision Makers',
  Pipeline: 'Standard (Standard)',
  Probability: 40,
  Closing_Date: '2026-03-01',
  Account_Name: { id: '3652397000000649001', name: 'Example Co' },
  Contact_Name: { id: '3652397000000649020', name: 'Ada Example' },
};
const saved = { data: [{ details: { id } }] };

function all() {
  const { list: listPipelines, get: getPipeline } = pipelines;
  const { convert } = leads;
  if (!listPipelines || !getPipeline || !convert) {
    throw new Error('an operation is missing');
  }
  return { ...deals, listPipelines, getPipeline, convert };
}
const handlers = all();

describe('pipelines', () => {
  it('lists the pipelines of the layouts in use, with one default and the stages in order', async () => {
    const { http, sent } = fakeHttp(everyPipeline);
    const got = await handlers.listPipelines(callContext(http, cache), {});
    expect(sent.map(({ query }) => query)).toEqual([
      { module: 'Deals' },
      { module: 'Deals' },
      { layout_id: '11' },
      { layout_id: '12' },
    ]);
    expect(got).toMatchObject({
      ok: true,
      value: {
        items: [
          {
            id: 'Standard (Standard)',
            name: 'Standard',
            isDefault: true,
            stages: [
              {
                id: 'Id. Decision Makers',
                name: 'Identify Decision Makers',
                order: 0,
                outcome: 'open',
                probability: '40',
              },
              { id: 'Closed Won', order: 1, outcome: 'won', probability: '100' },
              { id: 'Closed Lost', order: 2, outcome: 'lost', probability: '0' },
            ],
          },
        ],
      },
    });
  });

  it('gives an archived pipeline when asked, and never as the default', async () => {
    const { http } = fakeHttp(everyPipeline);
    const got = await handlers.getPipeline(callContext(http, cache), RemoteId.parse('Old (Old)'), {});
    expect(got).toMatchObject({ ok: true, value: { status: 'archived', isDefault: false } });
  });

  it('gives an account without pipelines one pipeline of every stage', async () => {
    const { http } = fakeHttp([dealFields, { layouts: [layouts.layouts[0]] }, null]);
    const got = await handlers.listPipelines(callContext(http, cache), {});
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: 'default', isDefault: true, status: 'active' }] } });
    expect(got.ok && got.value.items[0]?.stages.map((each) => each.id)).toEqual([
      'Id. Decision Makers',
      'Closed Won',
      'Closed Lost',
    ]);
  });
});

describe('deals', () => {
  it('reads a deal by the stored name of its stage, with its outcome', async () => {
    const { http } = fakeHttp([dealFields, { data: [deal] }]);
    const got = await handlers.get(callContext(http, cache), id, {});
    expect(got).toMatchObject({
      ok: true,
      value: {
        name: 'First order',
        amount: { amount: '1200.5', currency: 'EUR' },
        probability: '40',
        stageId: 'Id. Decision Makers',
        pipelineId: 'Standard (Standard)',
        outcome: 'open',
        closeDate: '2026-03-01',
        companyId: '3652397000000649001',
        contactIds: ['3652397000000649020'],
      },
    });
  });

  it('puts a deal without a place in the first open stage of the default pipeline', async () => {
    const { http, sent } = fakeHttp([...everyPipeline, saved, dealFields, { data: [deal] }]);
    const input = DealCreate.parse({ name: 'First order', amount: { amount: '1200.5', currency: 'EUR' } });
    const got = await handlers.create(callContext(http, cache), input);
    expect(got.ok).toBe(true);
    expect(sent.find(({ method }) => method === 'POST')?.body).toEqual({
      kind: 'json',
      value: {
        data: [
          {
            Deal_Name: 'First order',
            Amount: 1200.5,
            Pipeline: 'Standard (Standard)',
            Stage: 'Id. Decision Makers',
          },
        ],
      },
    });
  });

  it('sends no pipeline to an account that has none', async () => {
    const { http, sent } = fakeHttp([saved, dealFields, { data: [{ ...deal, Pipeline: null }] }]);
    const input = DealCreate.parse({ name: 'First order', pipelineId: 'default', stageId: 'Closed Won' });
    const got = await handlers.create(callContext(http, cache), input);
    expect(JSON.stringify(sent[0]?.body)).not.toContain('Pipeline');
    expect(got.ok && got.value.pipelineId).toBe('default');
  });

  it('moves a deal to lost with its reason, and empties what is cleared', async () => {
    const { http, sent } = fakeHttp([saved, dealFields, { data: [{ ...deal, Stage: 'Closed Lost' }] }]);
    const changes = DealUpdate.parse({ stageId: 'Closed Lost', lostReason: 'Price' });
    const got = await handlers.update(callContext(http, cache), id, { changes, options: { clear: ['amount'] } });
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: { data: [{ Amount: null, Stage: 'Closed Lost', Reason_For_Loss__s: 'Price' }] },
    });
    expect(got.ok && got.value.outcome).toBe('lost');
  });

  it('refuses a second contact', async () => {
    const { http, sent } = fakeHttp([]);
    const changes = DealUpdate.parse({ contactIds: ['3652397000000649020', '3652397000000649021'] });
    const got = await handlers.update(callContext(http, cache), id, { changes, options: {} });
    expect(got.ok ? 'ok' : got.error.code).toBe('validation_failed');
    expect(sent).toEqual([]);
  });
});

describe('the deal of a converted lead', () => {
  it('goes to the first open stage when no stage is given', async () => {
    const details = { Contacts: { id: '3652397000000649020' }, Deals: { id } };
    const { http, sent } = fakeHttp([...everyPipeline, { data: [{ details }] }]);
    const input = LeadConvert.parse({
      contact: { mode: 'create' },
      company: { mode: 'create' },
      deal: { name: 'First order', closeDate: '2026-03-01' },
    });
    const got = await handlers.convert(callContext(http, cache), id, input);
    expect(got.ok && got.value.dealId).toBe(id);
    expect(sent.at(-1)?.body).toMatchObject({
      value: { data: [{ Deals: { Pipeline: 'Standard (Standard)', Stage: 'Id. Decision Makers' } }] },
    });
  });
});

describe('the search of deals by name', () => {
  const found = (id: string, Deal_Name: string) => ({ id, Deal_Name, Stage: 'Closed Won' });
  const search = async (query: { field: 'name' | 'email'; value: string; cursor?: string }, answers: object[]) => {
    const { http, sent } = fakeHttp(answers);
    return { got: await deals.search?.(callContext(http, cache), query), sent };
  };

  it('keeps only the exact name, and reads how the deal ended', async () => {
    const page = { data: [found('1', 'First order'), found('2', 'FIRST ORDER')], info: { more_records: false } };
    const { got, sent } = await search({ field: 'name', value: ' First order ' }, [dealFields, page]);
    expect(sent.at(-1)?.operation).toBe('deal.search');
    expect(JSON.stringify(sent.at(-1)?.body)).toContain("Deal_Name = 'First order'");
    expect(got?.ok === true && got.value.items.map(({ id, outcome }) => [id, outcome])).toEqual([['1', 'won']]);
  });

  it('gives a failure of either request', async () => {
    const query = { field: 'name', value: 'First order' } as const;
    const codes = [await search(query, [{ fields: 1 }]), await search(query, [dealFields, { data: 1 }])].map(
      ({ got }) => got?.ok === false && got.error.code,
    );
    expect(codes).toEqual(['response_invalid', 'response_invalid']);
  });

  it('asks nothing for a name with no part safe to send, or for another field', async () => {
    const unsafe = await search({ field: 'name', value: "%'" }, []);
    const other = await search({ field: 'email', value: 'a@example.test' }, []);
    expect([unsafe.got, unsafe.sent, other.sent]).toEqual([{ ok: true, value: { items: [] } }, [], []]);
    expect(other.got).toMatchObject({ ok: false, error: { code: 'unsupported' } });
  });
});
