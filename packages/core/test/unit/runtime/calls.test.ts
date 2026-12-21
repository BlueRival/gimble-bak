import { describe, expect, it, vi } from 'vitest';
import { fail, type Outcome } from '../../../src/contract/outcome.js';
import type { FieldDefinition } from '../../../src/model/fields.js';
import type { Page } from '../../../src/model/operations.js';
import type { CrmError } from '../../../src/model/errors.js';
import { deal, pipeline } from '../../samples/deals.js';
import { field, features } from '../../samples/features.js';
import { definition } from '../../samples/fields.js';
import { type Deals, handlers } from '../../support/deal-handlers.js';
import { openCrm } from '../../support/open-crm.js';

const tiered = (tier: string) => deal({ customFields: { [tier]: { type: 'text', value: 'Gold' } } });
const everything = features({
  fields: { name: field({ clearable: false }), pipelineId: field(), stageId: field(), ownerId: field() },
});

async function setUp(changes: Partial<Deals> = {}) {
  const deals = handlers();
  const list = vi.fn(async () => ({ ok: true as const, value: { items: [definition()] } }));
  const settings = async () => ({ ok: true as const, value: {} });
  const pipelines = async () => ({ ok: true as const, value: { items: [pipeline()] } });
  const objects = { deal: { ...deals, ...changes }, pipeline: { list: pipelines } };
  const version = { features: { deal: everything, pipeline: features() }, fields: { list, settings } };
  return { ...(await openCrm({ objects, version, connectionId: 'c-7' })), deals, definitions: list };
}

/** The places in the input that a refused call names, each of them once. */
const paths = (result: { readonly ok: true } | { readonly ok: false; readonly error: CrmError }) =>
  result.ok ? undefined : [...new Set(result.error.issues?.map(({ path }) => path))];

describe('a call', () => {
  it('passes the input of every read to the connector and gives its answer', async () => {
    const { crm, deals } = await setUp();
    const since = '2025-12-31T00:00:00Z';
    expect(await crm.deals.list({ pageSize: 5 })).toEqual({ ok: true, value: { items: [deal()] } });
    expect(await crm.deals.get('d-1')).toEqual({ ok: true, value: deal() });
    expect(await crm.deals.search({ field: 'name', value: 'roof' })).toEqual({ ok: true, value: { items: [deal()] } });
    expect(await crm.deals.listDeleted({ since })).toMatchObject({ ok: true, value: { items: [{ id: 'd-9' }] } });
    expect(deals.list.mock.calls[0]?.[1]).toEqual({ pageSize: 5 });
    expect(deals.get.mock.calls[0]?.slice(1)).toEqual(['d-1', {}]);
    expect(deals.search.mock.calls[0]?.[1]).toEqual({ field: 'name', value: 'roof' });
    expect(deals.listDeleted.mock.calls[0]?.[1]).toEqual({ since });
  });

  it('passes the input of every write to the connector and gives its answer', async () => {
    const { crm, deals } = await setUp();
    expect(await crm.deals.create({ name: 'New roof' })).toEqual({ ok: true, value: deal() });
    const updated = await crm.deals.update('d-1', { name: 'Roof' }, { clear: ['ownerId'] });
    expect(updated).toEqual({ ok: true, value: deal() });
    expect(await crm.deals.delete('d-1', { expectedVersion: '3' })).toEqual({ ok: true, value: undefined });
    expect(deals.create.mock.calls[0]?.[1]).toEqual({ name: 'New roof' });
    expect(deals.update.mock.calls[0]?.slice(1)).toEqual([
      'd-1',
      { changes: { name: 'Roof' }, options: { clear: ['ownerId'] } },
    ]);
    expect(deals.delete.mock.calls[0]?.slice(1)).toEqual(['d-1', { expectedVersion: '3' }]);
  });

  it('refuses what the connection does not support, whatever the input is', async () => {
    const { crm, definitions } = await setUp();
    const refused = await crm.contacts.get('');
    const error = { code: 'unsupported', operation: 'contact.get', connectionId: 'c-7' };
    expect(refused).toMatchObject({ ok: false, error });
    expect(definitions).not.toHaveBeenCalled();
  });

  it('refuses input that is not valid before it looks anything up', async () => {
    const { crm, deals, definitions } = await setUp();
    const refused = [
      await crm.deals.get(''),
      await crm.deals.list({ pageSize: 0 }),
      await crm.deals.create({ name: 'a', stageId: '' }),
      await crm.deals.update('', { name: 'a' }),
      await crm.deals.update('d-1', { name: 'a' }, { expectedVersion: '' }),
      await crm.deals.delete(''),
      await crm.deals.listDeleted({ since: 'yesterday' }),
    ];
    expect(refused.map(paths)).toEqual([
      ['id'],
      ['pageSize'],
      ['stageId'],
      ['id'],
      ['expectedVersion'],
      ['id'],
      ['since'],
    ]);
    expect(definitions).not.toHaveBeenCalled();
    expect(deals.get).not.toHaveBeenCalled();
  });

  it('refuses custom fields, requested fields, pipelines and stages that the tenant does not have', async () => {
    const { crm, deals } = await setUp();
    const customFields = { color: { type: 'text', value: 'red' } } as const;
    const refused = [
      await crm.deals.create({ name: 'a', customFields }),
      await crm.deals.update('d-1', { customFields }),
      await crm.deals.list({ fields: ['tier', 'color'] }),
      await crm.deals.get('d-1', { fields: ['color'] }),
      await crm.deals.create({ name: 'a', pipelineId: 'p-9', stageId: 's-1' }),
      await crm.deals.update('d-1', { stageId: 's-9' }),
    ];
    expect(refused.map(paths)).toEqual([
      ['customFields.color'],
      ['customFields.color'],
      ['fields.1'],
      ['fields.0'],
      ['pipelineId'],
      ['stageId'],
    ]);
    for (const mock of [deals.create, deals.update, deals.list, deals.get]) expect(mock).not.toHaveBeenCalled();
  });

  it('updates only custom fields when no unified field can be updated, while the tenant has one to write', async () => {
    const createOnly = features({ fields: { name: field({ writable: 'create_only', clearable: false }) } });
    const open = async (readOnly: boolean) => {
      const deals = handlers();
      const list = async () => ({ ok: true as const, value: { items: [definition({ readOnly })] } });
      const version = {
        features: { deal: createOnly },
        fields: { list, settings: async () => ({ ok: true as const, value: {} }) },
      };
      return { ...(await openCrm({ objects: { deal: deals }, version })), deals };
    };
    const customFields = { tier: { type: 'text', value: 'Gold' } } as const;
    const writable = await open(false);
    expect(await writable.crm.deals.update('d-1', { customFields })).toEqual({ ok: true, value: deal() });
    expect(writable.deals.update.mock.calls[0]?.slice(1)).toEqual(['d-1', { changes: { customFields }, options: {} }]);
    const readOnly = await open(true);
    expect(await readOnly.crm.deals.update('d-1', { customFields })).toMatchObject({ error: { code: 'unsupported' } });
    expect(readOnly.deals.update).not.toHaveBeenCalled();
  });

  it('refuses what the plan of the tenant does not allow', async () => {
    const objects = { deal: handlers() };
    const narrow = async () => ({ ok: true as const, value: { deal: features({ searchFields: [] }) } });
    const { crm } = await openCrm({ objects, version: { features: { deal: everything }, narrow } });
    expect(await crm.deals.search({ field: 'name', value: 'a' })).toMatchObject({ error: { code: 'unsupported' } });
    expect(objects.deal.search).not.toHaveBeenCalled();
  });

  it('refuses an object that the plan of the tenant leaves out', async () => {
    const objects = { deal: handlers() };
    const narrow = async () => ({ ok: true as const, value: {} });
    const { crm } = await openCrm({ objects, version: { features: { deal: everything }, narrow } });
    expect(await crm.deals.get('d-1')).toMatchObject({ error: { code: 'unsupported' } });
    expect(objects.deal.get).not.toHaveBeenCalled();
  });

  it('refuses a list of deleted records from before the window of the connection', async () => {
    const objects = { deal: handlers() };
    const version = { features: { deal: features({ deletedWindowDays: 30 }) } };
    const { crm, clock } = await openCrm({ objects, version });
    const daysAgo = (days: number) => new Date(clock.now() - days * 86_400_000).toISOString();
    expect((await crm.deals.listDeleted({ since: daysAgo(30) })).ok).toBe(true);
    expect(await crm.deals.listDeleted({ since: daysAgo(31) })).toMatchObject({ error: { code: 'unsupported' } });
    expect(objects.deal.listDeleted).toHaveBeenCalledOnce();
  });

  it('sends nothing when it cannot be found out what the tenant has', async () => {
    const objects = { deal: handlers() };
    const narrow = async () => fail('permission_denied', 'The user may not see this.');
    const { crm } = await openCrm({ objects, version: { features: { deal: everything }, narrow } });
    expect(await crm.deals.get('d-1')).toMatchObject({ error: { code: 'permission_denied', operation: 'deal.get' } });
    expect(objects.deal.get).not.toHaveBeenCalled();
  });

  it('gives only the custom fields that were asked for', async () => {
    const record = tiered('tier');
    const { crm } = await setUp({
      get: async () => ({ ok: true, value: record }),
      list: async () => ({ ok: true, value: { items: [record] } }),
    });
    expect(await crm.deals.get('d-1')).toEqual({ ok: true, value: record });
    expect(await crm.deals.get('d-1', { fields: [] })).toEqual({ ok: true, value: deal() });
    expect(await crm.deals.list({ fields: ['tier'] })).toEqual({ ok: true, value: { items: [record] } });
    expect(await crm.deals.list({ fields: [] })).toEqual({ ok: true, value: { items: [deal()] } });
  });

  it('refuses a record from the connector that does not fit the definitions', async () => {
    const onDiagnostic = vi.fn();
    const list = async () => ({ ok: true as const, value: { items: [deal(), tiered('color')] } });
    const deals = { ...handlers(), list };
    const { crm } = await openCrm({ objects: { deal: deals }, hooks: { onDiagnostic } });
    expect(await crm.deals.list()).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(onDiagnostic).toHaveBeenCalledOnce();
    expect(JSON.stringify(onDiagnostic.mock.calls)).toContain('items.1.customFields.color');
  });

  it('does not invite the caller to repeat a write that was done', async () => {
    const gone = fail('unavailable', 'Try again later.', { retryable: true });
    const settings = async () => ({ ok: true as const, value: {} });
    const open = () => {
      const list = vi.fn(async (): Promise<Outcome<Page<FieldDefinition>>> => gone);
      list.mockResolvedValueOnce({ ok: true, value: { items: [definition()] } });
      const answer = async () => ({ ok: true as const, value: tiered('color') });
      const deals = { ...handlers(), get: answer, create: answer };
      return openCrm({ objects: { deal: deals }, version: { fields: { list, settings } } });
    };
    const reading = (await open()).crm;
    await reading.fields.list('deal');
    expect(await reading.deals.get('d-1')).toMatchObject({ error: { code: 'unavailable', retryable: true } });
    const writing = (await open()).crm;
    const written = await writing.deals.create({ name: 'a' });
    expect(written).toMatchObject({ error: { code: 'response_invalid', retryable: false } });
  });

  it('looks the definitions up again after the CRM refused a custom field', async () => {
    const issues = [{ path: 'customFields.tier', message: 'This field is gone.' }];
    const create = async () => fail('validation_failed', 'The CRM refused a field.', { issues });
    const { crm, definitions } = await setUp({ create });
    const input = { name: 'a', customFields: { tier: { type: 'text', value: 'Gold' } } } as const;
    expect(paths(await crm.deals.create(input))).toEqual(['customFields.tier']);
    await crm.deals.create(input);
    expect(definitions).toHaveBeenCalledTimes(2);
  });
});

describe('a list', () => {
  const twoPages: Deals['list'] = async (_ctx, { cursor }) =>
    cursor === undefined
      ? { ok: true, value: { items: [deal()], nextCursor: 'page 2' } }
      : { ok: true, value: { items: [deal({ id: cursor })] } };

  it('gives every record of every page', async () => {
    const list = vi.fn(twoPages);
    const { crm } = await setUp({ list });
    const ids: string[] = [];
    for await (const one of crm.deals.all({ pageSize: 1 })) ids.push(one.ok ? one.value.id : one.error.code);
    expect(ids).toEqual(['d-1', 'page 2']);
    expect(list.mock.calls.map(([, query]) => query)).toEqual([{ pageSize: 1 }, { pageSize: 1, cursor: 'page 2' }]);
  });

  it('ends with an error when the pages never end', async () => {
    const { crm } = await setUp({ list: async () => ({ ok: true, value: { items: [], nextCursor: 'same' } }) });
    const results = [];
    for await (const one of crm.deals.all()) results.push(one);
    expect(results).toMatchObject([{ ok: false, error: { code: 'internal', operation: 'deal.list' } }]);
  });

  it('refuses a cursor of another operation', async () => {
    const { crm } = await setUp({ list: twoPages });
    const first = await crm.deals.list();
    const cursor = first.ok ? (first.value.nextCursor ?? '') : '';
    expect(paths(await crm.deals.search({ field: 'name', value: 'a', cursor }))).toEqual(['cursor']);
    expect(paths(await crm.deals.listDeleted({ since: '2025-12-31T00:00:00Z', cursor }))).toEqual(['cursor']);
  });
});
