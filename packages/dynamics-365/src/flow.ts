// Where deals are in their flows, and how they move, written from:
// https://learn.microsoft.com/en-us/power-automate/developer/business-process-flows-code
// (the table of a flow; activestageid and traversedpath; one stage at a time; opportunityid in the flows of the vendor,
// bpf_opportunityid in others)
// webapi/reference/retrieveactivepath (the stages of the flow for one record; taken to be in order, which the page
// does not state)
// https://learn.microsoft.com/en-us/previous-versions/dynamicscrm-2016/developers-guide/mt607971(v=crm.8) and
// mt607618(v=crm.8) (WinOpportunity and LoseOpportunity, with an opportunityclose and a
// status)
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { RemoteId } from '@gimble/server';
import { type CallContext, fail, type Outcome } from '@gimble/server/connector';
import { z } from 'zod';
import { namespace } from './api.js';
import { classify } from './classify.js';
import type { Place } from './map/deal.js';
import { endStage, noFlow, outsidePlace } from './map/pipeline.js';
import { invalid } from './map/record.js';
import { type Flows, readFlows } from './pipeline.js';
import { quoted, request, selectAll, sending } from './query.js';
import { patch } from './records.js';
import { type Flow, FlowTable, Instance } from './vendor/flow.js';
import { Id, pageOf } from './vendor/record.js';

/** A flow with the table that holds the records in it. */
interface Tracked {
  readonly flow: Flow;
  readonly set: string;
  readonly key: string;
  /** The relationship to the opportunity. */
  readonly deal: string;
}

const vendorTables: ReadonlySet<string> = new Set(['opportunitysalesprocess', 'leadtoopportunitysalesprocess']);

async function trackedFlows(
  ctx: CallContext,
  operation: string,
  { flows }: Flows,
): Promise<Outcome<readonly Tracked[]>> {
  const names = flows.flatMap(({ uniquename: name }) => (name ? [name] : []));
  if (names.length === 0) return { ok: true, value: [] };
  const $filter = names.map((name) => `LogicalName eq ${quoted(name)}`).join(' or ');
  const query = { $select: 'LogicalName,EntitySetName,PrimaryIdAttribute', $filter };
  const got = await selectAll(ctx, { operation, set: 'EntityDefinitions', query }, FlowTable);
  if (!got.ok) return got;
  const value = got.value.flatMap(({ LogicalName: name, EntitySetName: set, PrimaryIdAttribute: key }) => {
    const flow = flows.find(({ uniquename }) => uniquename === name);
    const deal = vendorTables.has(name) ? 'opportunityid' : 'bpf_opportunityid';
    return flow === undefined ? [] : [{ flow, set, key, deal }];
  });
  return { ok: true, value };
}

/** One record in one flow. */
interface Found {
  readonly tracked: Tracked;
  readonly instance: Instance;
}

const idAt = (row: Instance, key: string) => Id.safeParse(row[key]).data;

/** The rows of every flow for these deals. */
async function instancesOf(
  ctx: CallContext,
  operation: string,
  { tracked, ids }: { readonly tracked: readonly Tracked[]; readonly ids: readonly string[] },
): Promise<Outcome<readonly Found[]>> {
  const found: Found[] = [];
  for (const each of tracked) {
    const values = ids.map((id) => `"${id}"`).join(',');
    const query = {
      $select: `_${each.deal}_value,_activestageid_value,traversedpath,statecode,modifiedon`,
      $filter: `${namespace}.In(PropertyName='${each.deal}',PropertyValues=[${values}])`,
    };
    const got = await selectAll(ctx, { operation, set: each.set, query }, Instance);
    if (!got.ok) return got;
    found.push(...got.value.map((instance) => ({ tracked: each, instance })));
  }
  return { ok: true, value: found };
}

/** The row that counts for a deal in several flows: one still running, then the one changed last. */
const latest = (found: readonly Found[]) =>
  found.toSorted(
    ({ instance: a }, { instance: b }) =>
      (a.statecode ?? 0) - (b.statecode ?? 0) || Date.parse(b.modifiedon ?? '') - Date.parse(a.modifiedon ?? ''),
  )[0];

/** The place of each deal that is in a flow, at a stage for deals. */
export async function placesOf(
  ctx: CallContext,
  operation: string,
  ids: readonly RemoteId[],
): Promise<Outcome<ReadonlyMap<string, Place>>> {
  const flows = await readFlows(ctx, operation);
  if (!flows.ok) return flows;
  const tracked = await trackedFlows(ctx, operation, flows.value);
  if (!tracked.ok) return tracked;
  const found = await instancesOf(ctx, operation, { tracked: tracked.value, ids });
  if (!found.ok) return found;
  const stages = new Set<string>(flows.value.stages.map(({ processstageid: id }) => id));
  const places = ids.flatMap((id) => {
    const own = latest(found.value.filter(({ tracked: { deal }, instance }) => instance[`_${deal}_value`] === id));
    const stageId = own?.instance._activestageid_value;
    if (own === undefined || !stageId || !stages.has(stageId)) return [];
    return [[id, { pipelineId: own.tracked.flow.workflowid, stageId: RemoteId.parse(stageId) }] as const];
  });
  return { ok: true, value: new Map(places) };
}

/** Where a write asks a deal to be. */
export interface Asked {
  readonly pipelineId?: RemoteId;
  readonly stageId?: RemoteId;
}

/** The stage to move a deal to, with the flows read to find it, or how to end it. */
export type Goal =
  | {
      readonly kind: 'stage';
      readonly pipelineId: RemoteId;
      readonly stageId: RemoteId | undefined;
      readonly flows: Flows;
    }
  | { readonly kind: 'won' | 'lost'; readonly pipelineId: RemoteId };

const strange = () => invalid('stageId', 'This CRM account has no such stage in this pipeline. Read the pipelines.');

function endOf(pipelineId: RemoteId, stageId: RemoteId | undefined): Goal | undefined {
  if (stageId === endStage('won', pipelineId)) return { kind: 'won', pipelineId };
  return stageId === endStage('lost', pipelineId) ? { kind: 'lost', pipelineId } : undefined;
}

/** The stage a write asks for, in one of the pipelines it can mean. */
function stageGoal({ pipelineId, stageId }: Asked, candidates: readonly RemoteId[], flows: Flows): Outcome<Goal> {
  if (stageId === outsidePlace.stageId && candidates.includes(noFlow)) {
    return { ok: true, value: { kind: 'stage', flows, ...outsidePlace } };
  }
  const owner = flows.stages.find(({ processstageid: id }) => id === stageId)?._processid_value;
  const pipeline = stageId === undefined ? pipelineId : candidates.find((id) => id === owner);
  return pipeline === undefined
    ? strange()
    : { ok: true, value: { kind: 'stage', flows, pipelineId: pipeline, stageId } };
}

/** What a write asks for, checked against the flows of the account. */
export async function goalOf(ctx: CallContext, operation: string, asked: Asked): Promise<Outcome<Goal>> {
  const read = await readFlows(ctx, operation);
  if (!read.ok) return read;
  const { pipelineId, stageId } = asked;
  const known = [noFlow, ...read.value.flows.map(({ workflowid }) => workflowid)];
  if (pipelineId !== undefined && !known.includes(pipelineId)) {
    return invalid('pipelineId', 'This CRM account has no such pipeline. Read the pipelines.');
  }
  const candidates = pipelineId === undefined ? known : [pipelineId];
  const end = candidates.map((id) => endOf(id, stageId)).find((each) => each !== undefined);
  return end === undefined ? stageGoal(asked, candidates, read.value) : { ok: true, value: end };
}

const States = z.looseObject({ statecode: z.number().int() });

/** What an end needs: the action, its status, and the name of the record of it. */
const ends = {
  won: { action: 'WinOpportunity', status: 3, subject: 'Won' },
  lost: { action: 'LoseOpportunity', status: 4, subject: 'Lost' },
} as const;

async function end(ctx: CallContext, operation: string, { id, kind }: { id: RemoteId; kind: 'won' | 'lost' }) {
  const { action, status: Status, subject } = ends[kind];
  const OpportunityClose = { subject, 'opportunityid@odata.bind': `/opportunities(${id})` };
  const sent = sending(request(ctx, operation, action), 'POST', { Status, OpportunityClose });
  const done = await ctx.http.text(sent, classify);
  return done.ok ? ({ ok: true, value: undefined } as const) : done;
}

const Path = pageOf(z.looseObject({ processstageid: Id }));

interface Walk {
  readonly target: string;
  readonly instanceId: string;
  readonly from: string | null | undefined;
  readonly to: RemoteId;
}

/** Moves a record through its flow one stage at a time, which is how the vendor allows it. */
async function walk(
  ctx: CallContext,
  operation: string,
  { target, instanceId, from, to }: Walk,
): Promise<Outcome<void>> {
  if (from === to) return { ok: true, value: undefined };
  const path = await ctx.http.json(
    request(ctx, operation, `RetrieveActivePath(ProcessInstanceId=${instanceId})`),
    Path,
    classify,
  );
  if (!path.ok) return path;
  const stages = path.value.value.value.map(({ processstageid: id }) => id);
  const [start, goal] = [stages.findIndex((id) => id === from), stages.indexOf(to)];
  if (start === -1 || goal === -1) return invalid('stageId', 'This stage is not on the path of this deal.');
  const step = Math.sign(goal - start);
  for (let at = start + step; at !== goal + step; at += step) {
    const body = {
      'activestageid@odata.bind': `/processstages(${stages[at] ?? ''})`,
      traversedpath: stages.slice(0, at + 1).join(','),
    };
    const moved = await patch(request(ctx, operation, `${target}(${instanceId})`), ctx, { body });
    if (!moved.ok) return moved;
  }
  return { ok: true, value: undefined };
}

/** The row of a deal in a flow, which is made at the first stage when the deal is not in the flow yet. */
async function enter(
  ctx: CallContext,
  operation: string,
  { id, flows, tracked }: Entering,
): Promise<Outcome<Instance>> {
  const found = await instancesOf(ctx, operation, { tracked: [tracked], ids: [id] });
  if (!found.ok) return found;
  const own = latest(found.value);
  if (own !== undefined) return { ok: true, value: own.instance };
  const first = flows.stages.find((stage) => stage._processid_value === tracked.flow.workflowid);
  const body = {
    [`${tracked.deal}@odata.bind`]: `/opportunities(${id})`,
    'activestageid@odata.bind': `/processstages(${first?.processstageid ?? ''})`,
  };
  const base = sending(request(ctx, operation, tracked.set), 'POST', body);
  const got = await ctx.http.json({ ...base, headers: { prefer: 'return=representation' } }, Instance, classify);
  return got.ok ? { ok: true, value: got.value.value } : got;
}

interface Entering {
  readonly id: RemoteId;
  readonly flows: Flows;
  readonly tracked: Tracked;
}

/** Moves a deal to a stage of a flow. */
async function toStage(
  ctx: CallContext,
  operation: string,
  { id, goal, flows }: Move<Place> & { readonly flows: Flows },
): Promise<Outcome<void>> {
  const every = await trackedFlows(ctx, operation, flows);
  if (!every.ok) return every;
  const tracked = every.value.find(({ flow }) => flow.workflowid === goal.pipelineId);
  if (tracked === undefined) return fail('unsupported', 'This connection cannot move a deal in this pipeline.');
  const entered = await enter(ctx, operation, { id, flows, tracked });
  if (!entered.ok) return entered;
  const instanceId = idAt(entered.value, tracked.key);
  if (instanceId === undefined) return fail('response_invalid', 'The CRM did not name the place of this deal.');
  const from = entered.value._activestageid_value;
  return walk(ctx, operation, { target: tracked.set, instanceId, from, to: goal.stageId });
}

const closedDeal = 'This CRM does not change the stage of a deal that is won or lost. Reopen it in the CRM.';

/** A deal and where it should be. */
interface Move<G> {
  readonly id: RemoteId;
  readonly goal: G;
}

type EndGoal = Extract<Goal, { readonly kind: 'won' | 'lost' }>;

/** Wins or loses an open deal. One that has ended the same way already stays as it is. */
async function bringToEnd(
  ctx: CallContext,
  operation: string,
  { id, goal: { kind }, state }: Move<EndGoal> & { readonly state: number },
): Promise<Outcome<void>> {
  if (state === (kind === 'won' ? 1 : 2)) return { ok: true, value: undefined };
  return state === 0 ? end(ctx, operation, { id, kind }) : fail('unsupported', closedDeal);
}

/** Brings a deal to where a write asks. */
export async function bring(ctx: CallContext, operation: string, { id, goal }: Move<Goal>): Promise<Outcome<void>> {
  const target = { ...request(ctx, operation, `opportunities(${id})`), query: { $select: 'statecode' } };
  const deal = await ctx.http.json(target, States, classify);
  if (!deal.ok) return deal;
  const state = deal.value.value.statecode;
  if (goal.kind !== 'stage') return bringToEnd(ctx, operation, { id, goal, state });
  if (state !== 0) return fail('unsupported', closedDeal);
  const { pipelineId, stageId, flows } = goal;
  if (pipelineId === noFlow || stageId === undefined) return { ok: true, value: undefined };
  return toStage(ctx, operation, { id, flows, goal: { pipelineId, stageId } });
}
