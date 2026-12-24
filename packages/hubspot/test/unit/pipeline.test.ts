import { RemoteId } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { outcomeOf, pipelinesOf } from '../../src/map/pipeline.js';
import { pipelines, placeOf } from '../../src/pipeline.js';
import { callContext, fakeHttp } from './http.js';

const stage = (id: string, displayOrder: number, metadata: Record<string, string>) => ({
  id,
  label: `Stage ${id}`,
  displayOrder,
  metadata,
  archived: false,
});
const sales = {
  id: 'default',
  label: 'Sales',
  displayOrder: 1,
  archived: false,
  stages: [
    stage('won', 2, { probability: '1.0', isClosed: 'true' }),
    stage('sent', 1, { probability: '0.55', isClosed: 'false' }),
    { ...stage('old', 0, { probability: '0.1' }), archived: true },
    stage('lost', 3, { probability: '0.0', isClosed: 'true' }),
  ],
};
const partners = {
  id: '7',
  label: 'Partners',
  displayOrder: 0,
  archived: false,
  stages: [stage('p1', 0, { probability: '0.2' }), stage('p2', 1, { probability: '1.0' })],
};
const answer = { results: [sales, partners] };
const id = (text: string) => RemoteId.parse(text);

describe('outcomeOf', () => {
  it.each([
    [{ probability: '1.0' }, 'won'],
    [{ probability: '0.0' }, 'lost'],
    [{ probability: '0.9' }, 'open'],
    [{ probability: '1.0', isClosed: 'false' }, 'open'],
    [{ probability: '0.0', isClosed: 'false' }, 'open'],
    [{ probability: '' }, 'open'],
    [{}, 'open'],
  ])('reads a stage with %o as %s', (metadata, outcome) => {
    expect(outcomeOf(metadata)).toBe(outcome);
  });
});

describe('pipelinesOf', () => {
  it('gives the stages in order, with their outcome and their probability from 0 to 100', () => {
    const [first] = pipelinesOf([sales]);
    expect(first?.stages.map((one) => [one.id, one.order, one.outcome, one.probability, one.status])).toEqual([
      ['old', 0, 'open', '10', 'archived'],
      ['sent', 1, 'open', '55', 'active'],
      ['won', 2, 'won', '100', 'active'],
      ['lost', 3, 'lost', '0', 'active'],
    ]);
  });

  it('names a pipeline and a stage without a label by their id, and gives no probability when there is none', () => {
    const [first] = pipelinesOf([{ ...partners, label: '', stages: [{ ...stage('p1', 0, {}), label: '' }] }]);
    expect(first).toMatchObject({ name: '7', stages: [{ name: 'p1' }] });
    expect(first?.stages[0]).not.toHaveProperty('probability');
  });

  it('takes the pipeline HubSpot calls default, else the first active one, as the default', () => {
    const defaults = (given: Parameters<typeof pipelinesOf>[0]) =>
      pipelinesOf(given)
        .filter(({ isDefault }) => isDefault)
        .map((pipeline) => pipeline.id);
    expect(defaults([partners, sales])).toEqual(['default']);
    const other = { ...sales, id: '9' };
    expect(defaults([other, { ...partners, archived: true }])).toEqual(['9']);
    expect(defaults([other, partners])).toEqual(['7']);
  });
});

describe('pipelines', () => {
  it('lists the active pipelines, and the archived ones when asked', async () => {
    const old = { ...partners, archived: true };
    const listed = async (query: object) => {
      const { http, sent } = fakeHttp([{ results: [sales, old] }]);
      const got = await pipelines.list?.(callContext(http), query);
      expect(sent.map(({ url }) => url)).toEqual(['https://api.hubapi.com/crm/pipelines/2026-09/0-3']);
      return got?.ok ? got.value.items.map((pipeline) => pipeline.id) : got;
    };
    expect(await listed({})).toEqual(['default']);
    expect(await listed({ includeArchived: true })).toEqual(['7', 'default']);
  });

  it('gives one pipeline by id, and not_found for an unknown one', async () => {
    const get = (wanted: string) => pipelines.get?.(callContext(fakeHttp([answer]).http), id(wanted), {});
    expect(await get('7')).toMatchObject({ ok: true, value: { name: 'Partners' } });
    expect(await get('8')).toMatchObject({ ok: false, error: { code: 'not_found' } });
  });
});

describe('a failure to read the pipelines', () => {
  it('is returned by list and get', async () => {
    const context = () => callContext(fakeHttp([{}]).http);
    const failed = { ok: false, error: { code: 'response_invalid' } };
    expect(await pipelines.list?.(context(), {})).toMatchObject(failed);
    expect(await pipelines.get?.(context(), id('7'), {})).toMatchObject(failed);
  });
});

describe('placeOf', () => {
  const every = pipelinesOf([sales, partners]);

  it('puts a deal in the default pipeline and its first active open stage', () => {
    expect(placeOf(every, {})).toEqual({ ok: true, value: { pipelineId: 'default', stageId: 'sent' } });
  });

  it('puts a deal whose write names a pipeline in the first open stage of that one', () => {
    expect(placeOf(every, { pipelineId: id('7') })).toEqual({ ok: true, value: { pipelineId: '7', stageId: 'p1' } });
  });

  it('finds the pipeline of a stage', () => {
    expect(placeOf(every, { stageId: id('p2') })).toEqual({ ok: true, value: { pipelineId: '7', stageId: 'p2' } });
  });

  it('asks for the stage when the pipeline has no open one', () => {
    const closed = pipelinesOf([{ ...partners, stages: [stage('p2', 1, { probability: '1.0' })] }]);
    expect(placeOf(closed, {})).toMatchObject({ ok: false, error: { issues: [{ path: 'stageId' }] } });
  });

  it('refuses a place that does not exist, naming the field', () => {
    const path = (place: Parameters<typeof placeOf>[1]) => {
      const got = placeOf(every, place);
      return got.ok ? got : got.error.issues?.map((issue) => issue.path);
    };
    expect([path({ pipelineId: id('8') }), path({ stageId: id('8') })]).toEqual([['pipelineId'], ['stageId']]);
  });
});
