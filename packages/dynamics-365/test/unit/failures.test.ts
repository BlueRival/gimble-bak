import {
  CompanyCreate,
  CompanyUpdate,
  DealUpdate,
  FieldDefinition,
  type JsonObject,
  LeadConvert,
  RemoteId,
} from '@gimble/server';
import { type CallContext, type FieldCache, fail, type Outcome, TenantSettings } from '@gimble/server/connector';
import { describe, expect, it } from 'vitest';
import { companies } from '../../src/company.js';
import { deals } from '../../src/deal.js';
import { fields } from '../../src/fields.js';
import { convertLead } from '../../src/lead-convert.js';
import { notes } from '../../src/note.js';
import { pipelines } from '../../src/pipeline.js';
import { callContext, fakeHttp } from './http.js';

const guid = (n: number) => RemoteId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);
const [deal, pipeline, first, second, instance] = [guid(40), guid(200), guid(201), guid(202), guid(210)];
const flows = {
  value: [
    {
      workflowid: pipeline,
      uniquename: 'new_flow',
      name: 'New',
      statecode: 1,
      processorder: 1,
      primaryentity: 'opportunity',
    },
  ],
};
const stage = (processstageid: string) => ({
  processstageid,
  _processid_value: pipeline,
  stagecategory: 1,
  stagename: 'One',
});
const stages = { value: [stage(first), stage(second)] };
const key = 'businessprocessflowinstanceid';
const tables = { value: [{ LogicalName: 'new_flow', EntitySetName: 'new_flows', PrimaryIdAttribute: key }] };
const place = { [key]: instance, _bpf_opportunityid_value: deal, _activestageid_value: first, statecode: 0 };
const [row, open] = [{ opportunityid: deal, name: 'First order', statecode: 0 }, { statecode: 0 }];
const link = FieldDefinition.parse({
  objectType: 'company',
  key: 'new_partner',
  label: 'Partner',
  type: 'reference',
  referenceTo: ['contact'],
  custom: true,
  required: false,
  readOnly: false,
});
const cache: FieldCache = {
  definitions: async () => ({ ok: true, value: [link] }),
  settings: async () => ({ ok: true, value: TenantSettings.parse({}) }),
};

interface Ended {
  readonly ok: boolean;
  readonly error?: { readonly code: string };
}
const codeOf = (got: Ended | undefined) => (got?.ok === true ? 'ok' : got?.error?.code);
const move = (ctx: CallContext) =>
  deals.update(ctx, deal, { changes: DealUpdate.parse({ stageId: second }), options: {} });
const create = (more: JsonObject) => (ctx: CallContext) =>
  companies.create?.(ctx, CompanyCreate.parse({ name: 'Example Co', ...more }));
const partner = {
  customFields: { new_partner: { type: 'reference', value: { id: guid(20), objectType: 'contact' } } },
};

type Call = (ctx: CallContext) => Promise<Outcome<object | undefined>> | undefined;
/** Each call with the answers before the one that cannot be read. */
const calls: readonly (readonly [string, readonly object[], Call])[] = [
  ['a page of a list', [], (ctx) => companies.list?.(ctx, {})],
  ['a record', [], (ctx) => companies.get?.(ctx, guid(1), {})],
  ['a page of a search', [], (ctx) => companies.search?.(ctx, { field: 'domain', value: 'example.com' })],
  ['a new record', [], create({})],
  ['the currencies of a write', [], create({ annualRevenue: { amount: '1', currency: 'EUR' } })],
  ['the relationships of a write', [], create(partner)],
  ['the flows', [], (ctx) => pipelines.list?.(ctx, {})],
  ['the stages of the flows', [flows], (ctx) => pipelines.get?.(ctx, pipeline, {})],
  ['the flows of a deal', [row], (ctx) => deals.get(ctx, deal, {})],
  ['the tables of the flows of a deal', [row, flows, stages], (ctx) => deals.get(ctx, deal, {})],
  ['the place of a deal', [row, flows, stages, tables], (ctx) => deals.get(ctx, deal, {})],
  ['the flows of a move', [], move],
  ['the state of the deal to move', [flows, stages], move],
  ['the tables of a move', [flows, stages, open], move],
  ['the place to move from', [flows, stages, open, tables], move],
  ['the new place in a flow', [flows, stages, open, tables, { value: [] }], move],
  ['the path of a move', [flows, stages, open, tables, { value: [place] }], move],
  ['the fields', [], (ctx) => fields.list(ctx, 'contact')],
  ['the settings', [], (ctx) => fields.settings(ctx)],
];

describe('an answer that cannot be read', () => {
  it.each(calls)('fails the call, which sends nothing more: %s', async (_name, before, call) => {
    const { http, sent } = fakeHttp([...before, []]);
    expect(codeOf(await call(callContext(http, cache)))).toBe('response_invalid');
    expect(sent).toHaveLength(before.length + 1);
  });
});

describe('a refusal', () => {
  const refusing = (answers: readonly object[]) => {
    const { http, sent } = fakeHttp(answers);
    return { ctx: callContext({ ...http, text: async () => fail('permission_denied', 'No.') }), sent };
  };

  it('ends a delete, a step of a move, and the end of a deal', async () => {
    const end = `won:${pipeline}`;
    const known = await pipelines.get?.(callContext(fakeHttp([flows, stages]).http), pipeline, {});
    const won = known?.ok === true ? known.value.stages.find(({ outcome }) => outcome === 'won')?.id : end;
    const path = { value: [first, second].map((processstageid) => ({ processstageid })) };
    const got = [
      await companies.delete?.(refusing([]).ctx, guid(1), {}),
      await notes.delete(refusing([]).ctx, guid(1), {}),
      await move(refusing([flows, stages, open, tables, { value: [place] }, path]).ctx),
      await deals.update(refusing([flows, stages, open]).ctx, deal, {
        changes: DealUpdate.parse({ stageId: won }),
        options: {},
      }),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'permission_denied'));
  });

  it('ends a conversion before the lead is qualified, when its records cannot be set', async () => {
    const { ctx, sent } = refusing([]);
    const input = { contact: { mode: 'existing', id: guid(20) }, company: { mode: 'none' } };
    expect(codeOf(await convertLead(ctx, guid(30), LeadConvert.parse(input)))).toBe('permission_denied');
    expect(sent).toEqual([]);
  });
});

describe('the fields or settings of the account', () => {
  const refused = fail('permission_denied', 'No.');

  it.each([
    ['definitions', { ...cache, definitions: async () => refused }],
    ['settings', { ...cache, settings: async () => refused }],
  ])('fail every call on a record when the %s cannot be read, before anything is sent', async (_name, broken) => {
    const { http, sent } = fakeHttp([]);
    const ctx = callContext(http, broken);
    const edit = { changes: CompanyUpdate.parse({ name: 'x' }), options: {} };
    const got = [
      await companies.list?.(ctx, {}),
      await companies.get?.(ctx, guid(1), {}),
      await create({})(ctx),
      await companies.update?.(ctx, guid(1), edit),
    ];
    expect(got.map(codeOf)).toEqual(got.map(() => 'permission_denied'));
    expect(sent).toEqual([]);
  });
});

describe('a deal that cannot be moved', () => {
  const issue = (got: Awaited<ReturnType<typeof move>>) => (got.ok ? 'ok' : got.error.issues?.[0]?.path);

  it('has a stage that is not on its path', async () => {
    const path = { value: [{ processstageid: first }] };
    const { http } = fakeHttp([flows, stages, open, tables, { value: [place] }, path]);
    expect(issue(await move(callContext(http)))).toBe('stageId');
  });

  it('is in a flow without a table, or in a place without an id', async () => {
    const none = fakeHttp([flows, stages, open, { value: [] }]);
    expect(codeOf(await move(callContext(none.http)))).toBe('unsupported');
    const { [key]: _, ...unnamed } = place;
    const { http } = fakeHttp([flows, stages, open, tables, { value: [unnamed] }]);
    expect(codeOf(await move(callContext(http)))).toBe('response_invalid');
  });
});
