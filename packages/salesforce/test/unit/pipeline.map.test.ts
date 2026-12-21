import { describe, expect, it } from 'vitest';
import { firstOpenStage, pipelineOf } from '../../src/map/pipeline.js';
import { OpportunityStage } from '../../src/vendor/stage.js';

const stage = (ApiName: string, rest: object = {}) =>
  OpportunityStage.parse({
    attributes: { type: 'OpportunityStage' },
    Id: '01J000000000001AAA',
    ApiName,
    MasterLabel: ApiName,
    IsClosed: false,
    IsWon: false,
    DefaultProbability: 10,
    SortOrder: 1,
    ...rest,
  });

const stages = [
  stage('Prospecting'),
  stage('Closed Won', { IsClosed: true, IsWon: true, DefaultProbability: 100, SortOrder: 9 }),
  stage('Closed Lost', { IsClosed: true, DefaultProbability: 0, SortOrder: 10, MasterLabel: null }),
];

describe('pipelineOf', () => {
  it('makes one default pipeline of the stages, in the order given, each named by its API name', () => {
    expect(pipelineOf(stages)).toEqual({
      id: 'default',
      name: 'Opportunity stages',
      isDefault: true,
      status: 'active',
      stages: [
        { id: 'Prospecting', name: 'Prospecting', order: 0, outcome: 'open', probability: '10', status: 'active' },
        { id: 'Closed Won', name: 'Closed Won', order: 1, outcome: 'won', probability: '100', status: 'active' },
        { id: 'Closed Lost', name: 'Closed Lost', order: 2, outcome: 'lost', probability: '0', status: 'active' },
      ],
    });
  });

  it('leaves out a probability the stage does not have', () => {
    const [only] = pipelineOf([stage('Qualify', { DefaultProbability: null })]).stages;
    expect(only).toEqual({ id: 'Qualify', name: 'Qualify', order: 0, outcome: 'open', status: 'active' });
  });
});

describe('firstOpenStage', () => {
  it('gives the first stage that is not closed', () => {
    expect(firstOpenStage([stages[1], stages[0]].flatMap((one) => (one ? [one] : [])))).toBe('Prospecting');
  });

  it('gives nothing when every stage is closed', () => {
    expect(firstOpenStage(stages.slice(1))).toBeUndefined();
  });
});
