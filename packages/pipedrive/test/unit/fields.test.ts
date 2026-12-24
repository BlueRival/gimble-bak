import { type HttpClient, TenantSummary } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { fields } from '../../src/fields.js';
import { authContext, fakeHttp } from './http.js';

const fieldsContext = (http: Parameters<typeof authContext>[0]) => ({
  ...authContext(http),
  tenant: TenantSummary.parse({ tenantId: '5001', attributes: {} }),
  credentials: {
    kind: 'oauth',
    accessToken: 'a',
    attributes: { apiDomain: 'https://example-co.pipedrive.com' },
  } as const,
});

describe('fields', () => {
  it('reads the settings from the current user on the company host', async () => {
    const me = { success: true, data: { id: 1, default_currency: 'EUR', timezone_name: 'Europe/Berlin' } };
    const { http, sent } = fakeHttp([me]);
    const got = await fields.settings(fieldsContext(http));
    expect(sent[0]?.url).toBe('https://example-co.pipedrive.com/api/v1/users/me');
    expect(got).toEqual({ ok: true, value: { defaultCurrency: 'EUR', timeZone: 'Europe/Berlin' } });
  });

  it('gives users, pipelines and notes no fields, and refuses objects this connector does not read yet', async () => {
    const { http, sent } = fakeHttp([]);
    for (const objectType of ['user', 'pipeline', 'note'] as const) {
      expect(await fields.list(fieldsContext(http), objectType)).toEqual({ ok: true, value: { items: [] } });
    }
    expect(sent).toEqual([]);
    const email = await fields.list(fieldsContext(http), 'email');
    expect(email).toMatchObject({ ok: false, error: { code: 'unsupported' } });
  });

  it('reads the fields of tasks, calls and meetings from the activity fields, each with its own mapping', async () => {
    const page = {
      success: true,
      data: [field('due_date', 'date', false), field('duration', 'varchar', false)],
      additional_data: { next_cursor: null },
    };
    const { http, sent } = fakeHttp([page, page]);
    const task = await fields.list(fieldsContext(http), 'task');
    const meeting = await fields.list(fieldsContext(http), 'meeting');
    expect(sent[0]).toMatchObject({
      url: 'https://example-co.pipedrive.com/api/v2/activityFields',
      operation: 'fields.task',
    });
    expect(task).toMatchObject({ ok: true, value: { items: [{ unifiedField: 'due' }, { readOnly: true }] } });
    expect(meeting).toMatchObject({
      ok: true,
      value: { items: [{ unifiedField: 'startAt' }, { unifiedField: 'endAt' }] },
    });
  });

  const field = (code: string, type: string, custom: boolean) => ({
    field_name: code,
    field_code: code,
    field_type: type,
    is_custom_field: custom,
  });

  it('gives leads the custom deal fields only, as leads take the custom fields of deals', async () => {
    const page = {
      success: true,
      data: [field('value', 'monetary', false), field('b'.repeat(40), 'varchar', true)],
      additional_data: { next_cursor: null },
    };
    const { http, sent } = fakeHttp([page]);
    const got = await fields.list(fieldsContext(http), 'lead');
    expect(sent[0]).toMatchObject({
      url: 'https://example-co.pipedrive.com/api/v2/dealFields',
      operation: 'fields.lead',
    });
    expect(got).toMatchObject({
      ok: true,
      value: { items: [{ objectType: 'lead', key: 'b'.repeat(40), custom: true }] },
    });
    expect(got.ok && got.value.items).toHaveLength(1);
  });

  it('reads the organization fields of version 2, up to 500 a page', async () => {
    const page = {
      success: true,
      data: [field('name', 'varchar', false), field('a'.repeat(40), 'double', true)],
      additional_data: { next_cursor: null },
    };
    const { http, sent } = fakeHttp([page]);
    const got = await fields.list(fieldsContext(http), 'company');
    expect(sent[0]).toMatchObject({
      url: 'https://example-co.pipedrive.com/api/v2/organizationFields',
      query: { limit: '500' },
      operation: 'fields.company',
    });
    expect(got).toMatchObject({
      ok: true,
      value: {
        items: [
          { objectType: 'company', key: 'name', unifiedField: 'name', custom: false },
          { key: 'a'.repeat(40), type: 'number', custom: true },
        ],
      },
    });
    expect(got.ok && got.value.nextCursor).toBeUndefined();
  });

  it('reads the person fields, with the standard ones that back unified fields marked', async () => {
    const data = [field('first_name', 'varchar', false), field('org_id', 'org', false), field('notes', 'text', false)];
    const { http, sent } = fakeHttp([{ success: true, data }]);
    const got = await fields.list(fieldsContext(http), 'contact');
    expect(sent[0]).toMatchObject({
      url: 'https://example-co.pipedrive.com/api/v2/personFields',
      operation: 'fields.contact',
    });
    expect(got).toMatchObject({
      ok: true,
      value: {
        items: [
          { objectType: 'contact', key: 'first_name', unifiedField: 'firstName', readOnly: false },
          { key: 'org_id', type: 'reference', referenceTo: ['company'], unifiedField: 'companyId' },
          { key: 'notes', type: 'textarea', readOnly: true },
        ],
      },
    });
  });

  it('reads the deal fields, with the value field backing the amount', async () => {
    const data = [field('value', 'monetary', false), field('stage_id', 'stage', false)];
    const { http, sent } = fakeHttp([{ success: true, data }]);
    const got = await fields.list(fieldsContext(http), 'deal');
    expect(sent[0]).toMatchObject({
      url: 'https://example-co.pipedrive.com/api/v2/dealFields',
      operation: 'fields.deal',
    });
    expect(got).toMatchObject({
      ok: true,
      value: {
        items: [
          { objectType: 'deal', key: 'value', type: 'money', unifiedField: 'amount' },
          { objectType: 'deal', key: 'stage_id', unifiedField: 'stageId' },
        ],
      },
    });
  });

  it('passes on a failed read of the fields', async () => {
    const refused = { ok: false, error: { code: 'auth_required', message: 'no', retryable: false } } as const;
    const http: HttpClient = { json: async () => refused, text: async () => refused };
    expect(await fields.list(fieldsContext(http), 'contact')).toEqual(refused);
  });

  it('hands back the cursor of the next page, and asks for the page a cursor names', async () => {
    const page = { success: true, data: [field('name', 'varchar', false)], additional_data: { next_cursor: 'more' } };
    const { http, sent } = fakeHttp([page]);
    const got = await fields.list(fieldsContext(http), 'company', 'this');
    expect(sent[0]?.query).toEqual({ limit: '500', cursor: 'this' });
    expect(got).toMatchObject({ ok: true, value: { items: [{ key: 'name' }], nextCursor: 'more' } });
  });
});
