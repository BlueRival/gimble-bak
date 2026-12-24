import { Deal, Pipeline } from '../../src/model/deals.js';

/** An open deal without custom fields. `changes` replaces parts of it. */
export function deal(changes: object = {}): Deal {
  return Deal.parse({
    id: 'd-1',
    name: 'New roof',
    pipelineId: 'p-1',
    stageId: 's-1',
    outcome: 'open',
    contactIds: [],
    status: 'active',
    customFields: {},
    ...changes,
  });
}

/** The default pipeline, with one stage. `changes` replaces parts of it. */
export function pipeline(changes: object = {}): Pipeline {
  return Pipeline.parse({
    id: 'p-1',
    name: 'Sales',
    stages: [{ id: 's-1', name: 'New', order: 0, outcome: 'open', status: 'active' }],
    isDefault: true,
    status: 'active',
    ...changes,
  });
}
