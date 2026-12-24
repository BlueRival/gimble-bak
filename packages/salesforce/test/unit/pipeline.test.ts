import { RemoteId } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { pipelines } from '../../src/pipeline.js';
import { callContext, fakeHttp } from './http.js';

const stage = { ApiName: 'Prospecting', MasterLabel: 'Prospecting', IsClosed: false, IsWon: false };
const stages = { totalSize: 1, done: true, records: [stage] };

describe('pipelines', () => {
  it('lists the one pipeline with the active stages in their order, read in one call', async () => {
    const { http, sent } = fakeHttp([stages]);
    const got = await pipelines.list?.(callContext(http), {});
    expect(sent).toHaveLength(1);
    expect(sent[0]?.query).toEqual({
      q:
        'SELECT Id, ApiName, MasterLabel, IsClosed, IsWon, DefaultProbability, SortOrder FROM OpportunityStage' +
        ' WHERE IsActive = true ORDER BY SortOrder',
    });
    expect(got).toMatchObject({ ok: true, value: { items: [{ id: 'default', stages: [{ id: 'Prospecting' }] }] } });
  });

  it('refuses when there are more stages than one call reads', async () => {
    const { http } = fakeHttp([{ ...stages, done: false, nextRecordsUrl: '/services/data/v67.0/query/01g-2000' }]);
    expect(await pipelines.list?.(callContext(http), {})).toMatchObject({ ok: false, error: { code: 'unsupported' } });
  });

  it('gives the error of a failed read of the stages', async () => {
    const { http } = fakeHttp([{}]);
    const got = await pipelines.list?.(callContext(http), {});
    expect(got).toMatchObject({ ok: false, error: { code: 'response_invalid' } });
  });

  it('reads the one pipeline by its id', async () => {
    const { http } = fakeHttp([stages]);
    const got = await pipelines.get?.(callContext(http), RemoteId.parse('default'), {});
    expect(got).toMatchObject({ ok: true, value: { id: 'default', isDefault: true } });
  });

  it('finds no other pipeline, without a call', async () => {
    const { http, sent } = fakeHttp([stages]);
    const got = await pipelines.get?.(callContext(http), RemoteId.parse('other'), {});
    expect(got).toMatchObject({ ok: false, error: { code: 'not_found' } });
    expect(sent).toHaveLength(0);
  });
});
