import { describe, expect, it } from 'vitest';
import { RemoteId } from '@gimble/server';
import { pipelines } from '../../src/pipeline.js';
import { callContext, fakeHttp } from './http.js';

const pipeline = (id: number, order: number, deleted = false) => ({
  id,
  name: `Pipeline ${id}`,
  order_nr: order,
  is_deleted: deleted,
  is_deal_probability_enabled: true,
  add_time: '2024-01-01T00:00:00Z',
  update_time: '2024-01-01T00:00:00Z',
});
const stage = (id: number, pipelineId: number, order: number) => ({
  id,
  order_nr: order,
  name: `Stage ${id}`,
  is_deleted: false,
  deal_probability: 50,
  pipeline_id: pipelineId,
  is_deal_rot_enabled: false,
  days_to_rotten: null,
  add_time: '2024-01-01T00:00:00Z',
  update_time: null,
});
const answer = (data: readonly object[], next: string | null = null) => ({
  success: true,
  data,
  additional_data: { next_cursor: next },
});
const account = [
  answer([pipeline(1, 2), pipeline(2, 1), pipeline(3, 0, true)]),
  answer([stage(11, 1, 5), { ...stage(10, 1, 3), deal_probability: 20 }, stage(20, 2, 1), stage(30, 3, 1)]),
];
const listed = async (bodies: readonly object[], query: object = {}) => {
  const { http, sent } = fakeHttp(bodies);
  return { sent, got: await pipelines.list?.(callContext(http), { ...query }) };
};

describe('pipelines', () => {
  it('reads every pipeline and every stage in one call each', async () => {
    const { sent } = await listed(account);
    expect(sent.map(({ url, query }) => ({ url, query }))).toEqual([
      { url: 'https://api.pipedrive.com/api/v2/pipelines', query: { limit: '500' } },
      { url: 'https://api.pipedrive.com/api/v2/stages', query: { limit: '500' } },
    ]);
  });

  it('lists the stages of a pipeline in order from 0, then won and lost', async () => {
    const { got } = await listed(account);
    const first = got?.ok ? got.value.items.find(({ id }) => id === '1') : undefined;
    expect(first?.stages).toEqual([
      { id: '10', name: 'Stage 10', order: 0, outcome: 'open', probability: '20', status: 'active' },
      { id: '11', name: 'Stage 11', order: 1, outcome: 'open', probability: '50', status: 'active' },
      { id: 'won:1', name: 'Won', order: 2, outcome: 'won', status: 'active' },
      { id: 'lost:1', name: 'Lost', order: 3, outcome: 'lost', status: 'active' },
    ]);
  });

  it('makes the live pipeline with the lowest order the default', async () => {
    const { got } = await listed(account, { includeArchived: true });
    expect(got?.ok && got.value.items.map(({ id, isDefault }) => ({ id, isDefault }))).toEqual([
      { id: '1', isDefault: false },
      { id: '2', isDefault: true },
      { id: '3', isDefault: false },
    ]);
  });

  it('leaves out deleted pipelines unless asked, and marks deleted ones and their stages archived', async () => {
    const live = await listed(account);
    expect(live.got?.ok && live.got.value.items.map(({ id }) => id)).toEqual(['1', '2']);
    const all = await listed(account, { includeArchived: true });
    const deleted = all.got?.ok ? all.got.value.items.find(({ id }) => id === '3') : undefined;
    expect(deleted?.status).toBe('archived');
    expect(deleted?.stages.map(({ status }) => status)).toEqual(['archived', 'archived', 'archived']);
  });

  it('marks a deleted stage archived, and leaves out a probability Pipedrive does not use', async () => {
    const bodies = [
      answer([{ ...pipeline(1, 0), is_deal_probability_enabled: false }]),
      answer([{ ...stage(10, 1, 1), is_deleted: true }]),
    ];
    const { got } = await listed(bodies);
    expect(got?.ok && got.value.items[0]?.stages[0]).toEqual({
      id: '10',
      name: 'Stage 10',
      order: 0,
      outcome: 'open',
      status: 'archived',
    });
  });

  it('answers unsupported when an account has more pipelines than one call returns', async () => {
    const { got, sent } = await listed([answer([pipeline(1, 0)], 'more')]);
    expect(got?.ok === false && got.error.code).toBe('unsupported');
    expect(sent).toHaveLength(1);
  });

  it('answers unsupported when an account has more stages than one call returns', async () => {
    const { got } = await listed([answer([pipeline(1, 0)]), answer([stage(10, 1, 1)], 'more')]);
    expect(got?.ok === false && got.error.code).toBe('unsupported');
  });

  it('reads one pipeline, a deleted one too', async () => {
    const { http } = fakeHttp(account);
    const got = await pipelines.get?.(callContext(http), RemoteId.parse('3'), {});
    expect(got?.ok && { id: got.value.id, status: got.value.status }).toEqual({ id: '3', status: 'archived' });
  });

  it('answers not found for a pipeline the account does not have, and for an id that is not a number', async () => {
    const { http } = fakeHttp(account);
    const missing = await pipelines.get?.(callContext(http), RemoteId.parse('9'), {});
    expect(missing?.ok === false && missing.error.code).toBe('not_found');
    const empty = fakeHttp([]);
    const odd = await pipelines.get?.(callContext(empty.http), RemoteId.parse('won'), {});
    expect(odd?.ok === false && odd.error.code).toBe('not_found');
    expect(empty.sent).toEqual([]);
  });

  it('keeps the first of two live pipelines with the same lowest order as the default', async () => {
    const { got } = await listed([answer([pipeline(1, 0), pipeline(2, 0)]), answer([])]);
    expect(got?.ok && got.value.items.map(({ isDefault }) => isDefault)).toEqual([true, false]);
  });

  it('names a pipeline and a stage without a name by their ids, and reads none from an empty answer', async () => {
    const unnamed = [answer([{ ...pipeline(1, 0), name: '' }]), answer([{ ...stage(10, 1, 1), name: null }])];
    const { got } = await listed(unnamed);
    const first = got?.ok ? got.value.items[0] : undefined;
    expect([first?.name, first?.stages[0]?.name]).toEqual(['1', '10']);
    const empty = await listed([
      { success: true, data: null },
      { success: true, data: null },
    ]);
    expect(empty.got).toEqual({ ok: true, value: { items: [] } });
  });

  it('passes on the error when the pipelines or the stages cannot be read', async () => {
    const broken = { success: true, data: 'not a list' };
    const codeOf = (got: Awaited<ReturnType<typeof listed>>['got']) => got?.ok === false && got.error.code;
    expect(codeOf((await listed([broken])).got)).toBe('response_invalid');
    expect(codeOf((await listed([account[0] ?? {}, broken])).got)).toBe('response_invalid');
  });

  it('passes on the error of a failed read to get', async () => {
    const { http } = fakeHttp([{ success: true, data: 'not a list' }]);
    const got = await pipelines.get?.(callContext(http), RemoteId.parse('1'), {});
    expect(got?.ok === false && got.error.code).toBe('response_invalid');
  });
});
