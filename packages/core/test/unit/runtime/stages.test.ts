import { expect, test } from 'vitest';
import { Pipeline } from '../../../src/model/deals.js';
import { stageIssues } from '../../../src/runtime/stages.js';

const pipeline = (id: string, isDefault: boolean, ...stageIds: string[]) =>
  Pipeline.parse({
    id,
    name: id,
    isDefault,
    status: 'active',
    stages: stageIds.map((stageId, order) => ({
      id: stageId,
      name: stageId,
      order,
      outcome: 'open',
      status: 'active',
    })),
  });
const pipelines = [pipeline('sales', true, 's-1', 's-2'), pipeline('renewals', false, 'r-1')];
const paths = (place: Parameters<typeof stageIssues>[1], by: 'create' | 'update' = 'create') =>
  stageIssues(pipelines, place, by).map(({ path }) => path);

test('a stage has to be in the pipeline that is given', () => {
  expect(paths({ pipelineId: 'renewals', stageId: 'r-1' })).toEqual([]);
  expect(paths({ pipelineId: 'renewals', stageId: 's-1' })).toEqual(['stageId']);
  expect(paths({ pipelineId: 'renewals' })).toEqual([]);
});

test('an unknown pipeline is named once, whatever the stage is', () => {
  expect(paths({ pipelineId: 'none', stageId: 'none' })).toEqual(['pipelineId']);
});

test('without a pipeline, a new deal takes a stage of the default one', () => {
  expect(paths({ stageId: 's-2' })).toEqual([]);
  expect(paths({ stageId: 'r-1' })).toEqual(['stageId']);
  expect(paths({})).toEqual([]);
});

test('without a pipeline, an update takes any stage there is', () => {
  expect(paths({ stageId: 'r-1' }, 'update')).toEqual([]);
  expect(paths({ stageId: 'none' }, 'update')).toEqual(['stageId']);
});

test('any stage will do for a new deal when no pipeline is the default', () => {
  const none = [pipeline('sales', false, 's-1')];
  expect(stageIssues(none, { stageId: 's-1' }, 'create')).toEqual([]);
});
