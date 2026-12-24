import { DealUpdate, type JsonObject, LeadConvert, RemoteId } from '@gimble/server';
import { describe, expect, it } from 'vitest';
import { deals } from '../../src/deal.js';
import { convertLead } from '../../src/lead-convert.js';
import { pipelines } from '../../src/pipeline.js';
import { callContext, fakeHttp } from './http.js';

const guid = (n: number) => RemoteId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
const [deal, first, second, develop, propose, close, other, instance] = [
  guid(40),
  guid(200),
  guid(300),
  guid(201),
  guid(202),
  guid(203),
  guid(301),
  guid(210),
];
const flow = (workflowid: string, uniquename: string, more: JsonObject = {}) => ({
  workflowid,
  uniquename,
  name: uniquename,
  statecode: 1,
  processorder: 2,
  primaryentity: 'opportunity',
  ...more,
});
const stage = (processstageid: string, _processid_value: string, stagecategory: number) => ({
  processstageid,
  _processid_value,
  stagecategory,
  stagename: `Stage ${String(stagecategory)}`,
});
const flows = { value: [flow(first, 'opportunitysalesprocess'), flow(second, 'new_flow', { processorder: 1 })] };
const stages = {
  value: [stage(close, first, 3), stage(develop, first, 1), stage(propose, first, 2), stage(other, second, 1)],
};
const table = (LogicalName: string) => ({
  LogicalName,
  EntitySetName: `${LogicalName}es`,
  PrimaryIdAttribute: 'businessprocessflowinstanceid',
});
const tables = { value: [table('opportunitysalesprocess'), table('new_flow')] };
const none = { value: [] };
const at = (stageId: string, more: JsonObject = {}) => ({
  businessprocessflowinstanceid: instance,
  _opportunityid_value: deal,
  _activestageid_value: stageId,
  statecode: 0,
  modifiedon: '2026-02-01T00:00:00Z',
  ...more,
});
const path = { value: [develop, propose, close].map((processstageid) => ({ processstageid })) };
const open = { statecode: 0 };
const row = { opportunityid: deal, name: 'First order', statecode: 0 };
const refused = { value: 'not an answer' };

const update = async (changes: JsonObject, answers: readonly (object | null)[]) => {
  const { http, sent } = fakeHttp(answers);
  return {
    got: await deals.update(callContext(http), deal, { changes: DealUpdate.parse(changes), options: {} }),
    sent,
  };
};
const patches = (sent: Awaited<ReturnType<typeof update>>['sent']) =>
  sent.flatMap(({ method, url, body }) =>
    method === 'GET' || body?.kind !== 'json' ? [] : [[url.split('/v9.2/')[1], body.value]],
  );

describe('pipelines', () => {
  it('are the flows, with their stages in order, an end for won and lost, and one for deals in no flow', async () => {
    const got = await pipelines.list?.(callContext(fakeHttp([flows, stages]).http), {});
    const shown = got?.ok === true ? got.value.items : [];
    expect(shown.map(({ id, isDefault }) => [id, isDefault])).toEqual([
      [first, false],
      [second, true],
      ['default', false],
    ]);
    expect(shown[0]?.stages.map(({ id, outcome }) => [id, outcome])).toEqual([
      [develop, 'open'],
      [propose, 'open'],
      [close, 'open'],
      [`won:${first}`, 'won'],
      [`lost:${first}`, 'lost'],
    ]);
  });

  it('leave out a flow that never reaches a deal, and hide one that is not in use', async () => {
    const value = [flow(first, 'a', { statecode: 0 }), flow(guid(400), 'b', { primaryentity: 'lead' })];
    const answers = [{ value }, stages, { value }, stages];
    const ctx = callContext(fakeHttp(answers).http);
    const [active, every] = [await pipelines.list?.(ctx, {}), await pipelines.list?.(ctx, { includeArchived: true })];
    const ids = [active, every].map((got) => (got?.ok === true ? got.value.items.map(({ id }) => id) : []));
    expect(ids).toEqual([['default'], [first, 'default']]);
  });

  it('are found by id', async () => {
    const ctx = callContext(fakeHttp([none, none]).http);
    const [found, missing] = [
      await pipelines.get?.(ctx, RemoteId.parse('default'), {}),
      await pipelines.get?.(ctx, first, {}),
    ];
    expect([found?.ok, missing?.ok]).toEqual([true, false]);
  });
});

describe('the stage of a deal', () => {
  const read = async (...answers: readonly object[]) => {
    const { http } = fakeHttp(answers);
    const got = await deals.get(callContext(http), deal, {});
    return got.ok ? [got.value.pipelineId, got.value.stageId, got.value.outcome] : got.error.code;
  };

  it('is that of the flow still running, then of the one changed last', async () => {
    const custom = { ...at(other, { modifiedon: '2026-03-01T00:00:00Z' }), _bpf_opportunityid_value: deal };
    const rows = [{ value: [at(develop)] }, { value: [custom] }];
    expect(await read(row, flows, stages, tables, ...rows)).toEqual([second, other, 'open']);
    const finished = [{ value: [at(develop)] }, { value: [{ ...custom, statecode: 1 }] }];
    expect(await read(row, flows, stages, tables, ...finished)).toEqual([first, develop, 'open']);
  });

  it('is in the pipeline of deals in no flow when it is in none, or at a stage of a lead', async () => {
    expect(await read(row, none)).toEqual(['default', 'open', 'open']);
    const atLead = { value: [at(guid(999))] };
    expect(await read(row, flows, stages, tables, atLead, none)).toEqual(['default', 'open', 'open']);
  });

  it('is the end of its pipeline when the deal is won or lost', async () => {
    const rows = [flows, stages, tables, { value: [at(close)] }, none];
    expect(await read({ ...row, statecode: 1 }, ...rows)).toEqual([first, `won:${first}`, 'won']);
    expect(await read({ ...row, statecode: 2 }, none)).toEqual(['default', 'lost:default', 'lost']);
  });
});

describe('moving a deal', () => {
  const target = `opportunitysalesprocesses(${instance})`;

  it('goes through each stage on the way, forward and back', async () => {
    const answers = (from: string) => [flows, stages, open, tables, { value: [at(from)] }, path, null, null, row, none];
    const forward = await update({ stageId: close }, answers(develop));
    const back = await update({ stageId: develop }, answers(close));
    const step = (id: string, traversedpath: string) => [
      target,
      { 'activestageid@odata.bind': `/processstages(${id})`, traversedpath },
    ];
    expect(patches(forward.sent)).toEqual([
      step(propose, [develop, propose].join(',')),
      step(close, [develop, propose, close].join(',')),
    ]);
    expect(patches(back.sent)).toEqual([step(propose, [develop, propose].join(',')), step(develop, develop)]);
  });

  it('enters a flow the deal is not in yet at its first stage', async () => {
    const answers = [flows, stages, open, tables, none, at(other), row, none];
    const { got, sent } = await update({ pipelineId: second, stageId: other }, answers);
    expect(got.ok).toBe(true);
    expect(patches(sent)).toEqual([
      [
        'new_flowes',
        {
          'bpf_opportunityid@odata.bind': `/opportunities(${deal})`,
          'activestageid@odata.bind': `/processstages(${other})`,
        },
      ],
    ]);
  });

  it('wins and loses with the actions of the CRM, and leaves a deal that ended the same way alone', async () => {
    const won = await update({ stageId: `won:${first}` }, [flows, stages, open, null, row, none]);
    const lost = await update({ stageId: 'lost:default' }, [none, open, null, row, none]);
    const again = await update({ stageId: 'won:default' }, [none, { statecode: 1 }, row, none]);
    const closing = (subject: string) => ({ subject, 'opportunityid@odata.bind': `/opportunities(${deal})` });
    expect(patches(won.sent)).toEqual([['WinOpportunity', { Status: 3, OpportunityClose: closing('Won') }]]);
    expect(patches(lost.sent)).toEqual([['LoseOpportunity', { Status: 4, OpportunityClose: closing('Lost') }]]);
    expect([again.got.ok, patches(again.sent)]).toEqual([true, []]);
  });

  it('is refused for a deal that is closed, and for a place the account does not have', async () => {
    const closed = await update({ stageId: develop }, [flows, stages, { statecode: 1 }]);
    const lost = await update({ stageId: 'lost:default' }, [none, { statecode: 1 }]);
    const stageless = await update({ stageId: guid(999) }, [flows, stages]);
    const strange = await update({ pipelineId: guid(999) }, [flows, stages]);
    const elsewhere = await update({ pipelineId: second, stageId: develop }, [flows, stages]);
    const codes = [closed, lost, stageless, strange, elsewhere].map(({ got }) => (got.ok ? 'ok' : got.error.code));
    expect(codes).toEqual(['unsupported', 'unsupported', ...Array<string>(3).fill('validation_failed')]);
  });

  it('names the deal that was made when it could not be placed', async () => {
    const { http } = fakeHttp([flows, stages, { opportunityid: deal }, refused]);
    const got = await deals.create(callContext(http), { name: 'First order', stageId: propose });
    expect(got.ok ? undefined : got.error.partial).toEqual([{ objectType: 'deal', id: deal }]);
  });

  it('starts a new deal in the flow that was asked for, and checks the place before it makes one', async () => {
    const good = fakeHttp([flows, stages, { opportunityid: deal }, refused]);
    await deals.create(callContext(good.http), { name: 'First order', pipelineId: first });
    expect(patches(good.sent)).toEqual([['opportunities', { name: 'First order', processid: first }]]);
    const bad = fakeHttp([flows, stages]);
    await deals.create(callContext(bad.http), { name: 'First order', stageId: guid(999) });
    expect(patches(bad.sent)).toEqual([]);
  });

  it('refuses two contacts and part of a percent', async () => {
    const two = await update({ contactIds: [guid(20), guid(21)] }, []);
    const part = await update({ probability: '12.5' }, []);
    const paths = [two, part].map(({ got }) => (got.ok ? undefined : got.error.issues?.[0]?.path));
    expect(paths).toEqual(['contactIds', 'probability']);
  });

  it('takes the contact away with an empty list', async () => {
    const { sent } = await update({ contactIds: [] }, [null, row, none]);
    expect(patches(sent)).toEqual([[`opportunities(${deal})`, { parentcontactid: null }]]);
  });
});

describe('converting a lead', () => {
  const [lead, contact, company, user] = [guid(30), guid(20), guid(10), guid(1)];
  const convert = async (input: JsonObject, answers: readonly (object | null)[]) => {
    const { http, sent } = fakeHttp(answers);
    const parsed = LeadConvert.parse({ contact: { mode: 'create' }, company: { mode: 'create' }, ...input });
    return { got: await convertLead(callContext(http), lead, parsed), sent };
  };
  const made = {
    value: [
      { contactid: contact },
      { accountid: company },
      { opportunityid: deal, accountid: guid(5), contactid: guid(6) },
    ],
  };

  it('gives every record that was made to the owner', async () => {
    const answers = [made, null, null, null];
    const { got, sent } = await convert({ ownerId: user, deal: { name: 'First order' } }, answers);
    expect(got).toEqual({ ok: true, value: { contactId: contact, companyId: company, dealId: deal } });
    const owner = { 'ownerid@odata.bind': `/systemusers(${user})` };
    expect(patches(sent).slice(1)).toEqual([
      [`contacts(${contact})`, owner],
      [`accounts(${company})`, owner],
      [`opportunities(${deal})`, { name: 'First order', ...owner }],
    ]);
  });

  it('names the records that were made when a later step fails', async () => {
    const deals = { deal: { name: 'First order', pipelineId: guid(999) } };
    const { got } = await convert(deals, [made, null, flows, stages]);
    expect(got.ok ? undefined : got.error.partial).toEqual([
      { objectType: 'contact', id: contact },
      { objectType: 'company', id: company },
      { objectType: 'deal', id: deal },
    ]);
  });

  it('fails when the CRM names no contact', async () => {
    const { got } = await convert({}, [none]);
    expect(got.ok ? undefined : got.error.code).toBe('response_invalid');
  });
});
