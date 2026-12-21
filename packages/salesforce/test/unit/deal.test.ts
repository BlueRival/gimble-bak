import { DealCreate, DealUpdate, FieldDefinition, RemoteId } from 'gimble';
import { type FieldCache, TenantSettings } from 'gimble/connector';
import { describe, expect, it } from 'vitest';
import { deals } from '../../src/deal.js';
import { callContext, fakeHttp } from './http.js';

const define = (key: string, type: string, rest: object = {}) =>
  FieldDefinition.parse({
    objectType: 'deal',
    key,
    label: key,
    type,
    custom: false,
    required: false,
    readOnly: false,
    ...rest,
  });

const definitions = [
  define('Id', 'text', { unifiedField: 'id', readOnly: true }),
  define('Name', 'text', { unifiedField: 'name' }),
  define('Amount', 'money', { unifiedField: 'amount' }),
  define('StageName', 'text', { unifiedField: 'stageId' }),
];
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: definitions }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({ defaultCurrency: 'USD' }) }),
};
const id = RemoteId.parse('006000000000001AAA');
const record = { Id: id, Name: 'Example renewal', StageName: 'Prospecting', OpportunityContactRoles: null };
const one = (row: object) => ({ totalSize: 1, done: true, records: [row] });
const columns = 'Id, Name, Amount, StageName, (SELECT ContactId, IsPrimary FROM OpportunityContactRoles)';
const stageQuery =
  'SELECT Id, ApiName, MasterLabel, IsClosed, IsWon, DefaultProbability, SortOrder FROM OpportunityStage' +
  ' WHERE IsActive = true ORDER BY SortOrder';
const closed = { ApiName: 'Closed Won', IsClosed: true, IsWon: true };
const unstaged = DealCreate.parse({ name: 'Example renewal', closeDate: '2026-06-30' });
const open = { ApiName: 'Prospecting', IsClosed: false, IsWon: false };

describe('deals', () => {
  it('lists deals with their contact roles', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await deals.list?.(callContext(http, cache), {});
    expect(sent[0]?.query).toEqual({ q: `SELECT ${columns} FROM Opportunity ORDER BY Id` });
    expect(got).toMatchObject({ ok: true, value: { items: [{ name: 'Example renewal', contactIds: [] }] } });
  });

  it('reads one deal', async () => {
    const { http, sent } = fakeHttp([one(record)]);
    const got = await deals.get?.(callContext(http, cache), id, {});
    expect(sent[0]?.query).toEqual({ q: `SELECT ${columns} FROM Opportunity WHERE Id = '${id}'` });
    expect(got).toMatchObject({ ok: true, value: { stageId: 'Prospecting', pipelineId: 'default' } });
  });

  it('creates a deal in the stage given, without reading the stages', async () => {
    const { http, sent } = fakeHttp([{ id }, one(record)]);
    const changes = DealCreate.parse({ name: 'Example renewal', closeDate: '2026-06-30', stageId: 'Prospecting' });
    const got = await deals.create?.(callContext(http, cache), changes);
    expect(sent[0]?.body).toEqual({
      kind: 'json',
      value: { Name: 'Example renewal', CloseDate: '2026-06-30', StageName: 'Prospecting' },
    });
    expect(got).toMatchObject({ ok: true });
  });

  it('creates a deal with no stage in the first open stage', async () => {
    const { http, sent } = fakeHttp([{ totalSize: 2, done: true, records: [closed, open] }, { id }, one(record)]);
    const got = await deals.create?.(callContext(http, cache), unstaged);
    expect(sent[0]?.query).toEqual({ q: stageQuery });
    expect(sent[1]?.body).toMatchObject({ value: { StageName: 'Prospecting' } });
    expect(got).toMatchObject({ ok: true });
  });

  it('refuses a deal with no stage when no stage is open', async () => {
    const { http, sent } = fakeHttp([{ totalSize: 1, done: true, records: [closed] }]);
    const got = await deals.create?.(callContext(http, cache), unstaged);
    expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'stageId' }] } });
    expect(sent).toHaveLength(1);
  });

  it('updates a deal without a check when the amount does not change', async () => {
    const { http, sent } = fakeHttp([{}, one(record)]);
    const got = await deals.update?.(callContext(http, cache), id, {
      changes: DealUpdate.parse({ name: 'Renewal' }),
      options: {},
    });
    expect(sent[0]?.method).toBe('PATCH');
    expect(got).toMatchObject({ ok: true });
  });

  it('changes the amount of a deal with no products', async () => {
    const { http, sent } = fakeHttp([one({ Id: id, HasOpportunityLineItem: false }), {}, one(record)]);
    const changes = DealUpdate.parse({ amount: { amount: '10' } });
    const got = await deals.update?.(callContext(http, cache), id, { changes, options: {} });
    expect(sent[0]?.query).toEqual({ q: `SELECT Id, HasOpportunityLineItem FROM Opportunity WHERE Id = '${id}'` });
    expect(sent[1]?.body).toEqual({ kind: 'json', value: { Amount: 10 } });
    expect(got).toMatchObject({ ok: true });
  });

  it('refuses to change or clear the amount of a deal with products', async () => {
    const products = one({ Id: id, HasOpportunityLineItem: true });
    const { http, sent } = fakeHttp([products, products]);
    const ctx = callContext(http, cache);
    const changed = await deals.update?.(ctx, id, {
      changes: DealUpdate.parse({ amount: { amount: '10' } }),
      options: {},
    });
    const cleared = await deals.update?.(ctx, id, { changes: DealUpdate.parse({}), options: { clear: ['amount'] } });
    for (const got of [changed, cleared])
      expect(got).toMatchObject({ ok: false, error: { code: 'validation_failed', issues: [{ path: 'amount' }] } });
    expect(sent).toHaveLength(2);
  });

  it('finds no deal to change the amount of when there is none', async () => {
    const { http } = fakeHttp([{ totalSize: 0, done: true, records: [] }]);
    const got = await deals.update?.(callContext(http, cache), id, {
      changes: DealUpdate.parse({ amount: { amount: '1' } }),
      options: {},
    });
    expect(got).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });

  it('gives the error of a failed read of the stages or of the products, and finds no deal with a bad id', async () => {
    const { http, sent } = fakeHttp([{}, {}]);
    const ctx = callContext(http, cache);
    const amount = { changes: DealUpdate.parse({ amount: { amount: '1' } }), options: {} };
    expect(await deals.create?.(ctx, unstaged)).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    expect(await deals.update?.(ctx, id, amount)).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
    const bad = await deals.update?.(ctx, RemoteId.parse('x'), amount);
    expect(bad).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(2);
  });

  it('deletes a deal', async () => {
    const { http, sent } = fakeHttp([{}]);
    expect(await deals.delete?.(callContext(http, cache), id, {})).toEqual({ ok: true, value: undefined });
    expect(sent[0]?.method).toBe('DELETE');
  });
});
