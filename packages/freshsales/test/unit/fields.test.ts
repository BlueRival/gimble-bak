import { CompanyUpdate, type FieldKey, Instant, type JsonObject, type JsonValue, LocalDate } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { companies } from '../../src/company.js';
import { fields } from '../../src/fields.js';
import { account, bodyOf, cacheOf, choices, definition, id, run } from './helpers.js';

describe('custom fields', () => {
  const custom = cacheOf(
    definition('cf_text', 'text'),
    definition('cf_count', 'number'),
    definition('cf_color', 'enum', { options: choices(['Red', 'Red']) }),
    definition('cf_tags', 'multi_enum', { options: choices(['a', 'a'], ['b', 'b']) }),
    definition('cf_day', 'date'),
    definition('cf_when', 'datetime'),
    definition('cf_person', 'reference', { referenceTo: ['contact'] }),
    definition('industry', 'enum', { custom: false, options: choices(['7', 'Banking']) }),
  );
  const held = {
    cf_text: 'x',
    cf_count: 4.5,
    cf_color: 'Red',
    cf_tags: 'a;b',
    cf_day: '2026-02-03T00:00:00Z',
    cf_when: '2026-02-03T10:00:00+02:00',
    cf_person: '20',
  };

  it('are read by their type', async () => {
    const { ctx } = run([{ sales_account: account(1, { custom_field: held, industry: 7 }) }], custom);
    const got = await companies.get(ctx, id(1), {});
    expect(got.ok && got.value.customFields).toEqual({
      cf_text: { type: 'text', value: 'x' },
      cf_count: { type: 'number', value: '4.5' },
      cf_color: { type: 'enum', value: 'Red' },
      cf_tags: { type: 'multi_enum', value: ['a', 'b'] },
      cf_day: { type: 'date', value: '2026-02-03' },
      cf_when: { type: 'datetime', value: '2026-02-03T08:00:00.000Z' },
      cf_person: { type: 'reference', value: { objectType: 'contact', id: '20' } },
      industry: { type: 'enum', value: '7' },
    });
  });

  it('are written in the form the CRM keeps them in', async () => {
    const { ctx, sent } = run([{}, { sales_account: account(1) }], custom);
    const customFields = {
      cf_count: { type: 'number', value: '4.5' },
      cf_tags: { type: 'multi_enum', value: ['a', 'b'] },
      cf_when: { type: 'datetime', value: Instant.parse('2026-02-03T08:00:00.123Z') },
      cf_person: { type: 'reference', value: { objectType: 'contact', id: id(20) } },
      cf_day: { type: 'date', value: LocalDate.parse('2026-02-03') },
      cf_text: { type: 'clear' },
    };
    await companies.update(ctx, id(1), {
      changes: CompanyUpdate.parse({ customFields }),
      options: {},
    });
    const wanted: JsonValue = {
      cf_count: 4.5,
      cf_tags: 'a;b',
      cf_when: '2026-02-03T08:00:00Z',
      cf_person: 20,
      cf_day: '2026-02-03',
      cf_text: null,
    };
    expect(bodyOf(sent[0])).toEqual({ sales_account: { custom_field: wanted } });
  });

  it('are left out of a record when others are asked for', async () => {
    const { ctx } = run([{ sales_account: account(1, { custom_field: held }) }], custom);
    const wanted: readonly FieldKey[] = [definition('cf_text', 'text').key];
    const got = await companies.get(ctx, id(1), { fields: wanted });
    expect(got.ok && Object.keys(got.value.customFields)).toEqual(['cf_text']);
  });
});

describe('field definitions', () => {
  const field = (name: string, type: string, more: JsonObject = {}): JsonObject => ({
    name,
    label: name,
    type,
    default: false,
    choices: [],
    required: false,
    ...more,
  });
  const list = async (...given: readonly JsonObject[]) => {
    const { ctx } = run([{ fields: given }]);
    const got = await fields.list(ctx, 'contact');
    return got.ok ? got.value.items : [];
  };

  it('name a custom choice by its text and a standard one by its id', async () => {
    const option = [{ id: 5, value: 'Red', position: 1 }];
    const got = await list(
      field('cf_color', 'dropdown', { choices: option }),
      field('lead_source_id', 'dropdown', { default: true, choices: option }),
    );
    expect(got.map(({ options }) => options?.[0]?.key)).toEqual(['Red', '5']);
  });

  it('let a lookup be written only when it names what it points to', async () => {
    const got = await list(
      field('cf_person', 'auto_complete', { lookup_type: 'contact' }),
      field('cf_agent', 'auto_complete', { lookup_type: 'user' }),
      field('cf_other', 'auto_complete', { lookup_type: 'cm_loan' }),
      field('cf_new', 'something_new'),
    );
    expect(got.map(({ type, readOnly }) => [type, readOnly])).toEqual([
      ['reference', false],
      ['user', false],
      ['reference', true],
      ['unsupported', true],
    ]);
  });

  it('give a deal its currencies and the stages of every pipeline as options', async () => {
    const { ctx } = run([
      { fields: [field('deal_stage_id', 'dropdown', { default: true, label: 'Deal stage' })] },
      { currencies: [{ id: 5, currency_code: 'EUR' }] },
      {
        deal_pipelines: [
          { id: 1, name: 'Sales' },
          { id: 2, name: 'Partners' },
        ],
      },
      { deal_stages: [{ id: 11, name: 'New', deal_pipeline_id: 1 }] },
      { deal_stages: [{ id: 21, name: 'New', deal_pipeline_id: 2 }] },
    ]);
    const got = await fields.list(ctx, 'deal');
    const options = got.ok ? got.value.items.map(({ key, options: each }) => [key, each?.map((one) => one.key)]) : [];
    expect(Object.fromEntries(options)).toEqual({
      currency_id: ['5'],
      deal_pipeline_id: ['1', '2'],
      deal_stage_id: ['11', '21'],
    });
  });
});
