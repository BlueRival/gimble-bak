// How business process flows become unified pipelines, written from:
// https://learn.microsoft.com/en-us/power-automate/developer/business-process-flows-code
// reference/entities/processstage (stagecategory: 0 qualify, 1 develop, 2 propose, 3 close)
// The order of the stages in a flow is not stated in the answer. They are put in the order of their categories.
// Paths without a host are under https://learn.microsoft.com/en-us/power-apps/developer/data-platform/
import { Pipeline, RemoteId } from '@gimble/server';
import type { Flow, FlowStage } from '../vendor/flow.js';

/** The pipeline of deals that are in no flow. */
export const noFlow = RemoteId.parse('default');
const openStage = RemoteId.parse('open');

/** A deal is won or lost by its state, not by a stage of its flow, so each pipeline gets a stage for each. */
export const endStage = (outcome: 'won' | 'lost', pipelineId: string) => RemoteId.parse(`${outcome}:${pipelineId}`);

interface Shown {
  readonly id: RemoteId;
  readonly name: string;
  readonly stages: readonly { readonly id: RemoteId; readonly name: string }[];
  readonly active: boolean;
  readonly isDefault: boolean;
}

function pipelineOf({ id, name, stages, active, isDefault }: Shown): Pipeline {
  const every = [
    ...stages.map((stage) => ({ ...stage, outcome: 'open' })),
    { id: endStage('won', id), name: 'Won', outcome: 'won' },
    { id: endStage('lost', id), name: 'Lost', outcome: 'lost' },
  ];
  const status = active ? 'active' : 'archived';
  return Pipeline.parse({
    id,
    name,
    isDefault,
    status,
    stages: every.map((each, order) => ({ ...each, order, status })),
  });
}

const rank = (order: number | null | undefined) => order ?? Number.MAX_SAFE_INTEGER;
const isActive = ({ statecode }: Flow) => statecode === 1;

/** The stages of a flow that a deal can be in. */
export const stagesIn = ({ workflowid }: Flow, stages: readonly FlowStage[]): readonly FlowStage[] =>
  stages
    .filter((stage) => stage._processid_value === workflowid)
    .toSorted((a, b) => rank(a.stagecategory) - rank(b.stagecategory));

/** The flow a new deal starts in: the first one in use that starts with a deal. */
const defaultOf = (flows: readonly Flow[]) =>
  flows
    .filter((flow) => isActive(flow) && flow.primaryentity === 'opportunity')
    .toSorted((a, b) => rank(a.processorder) - rank(b.processorder))[0];

/** Every flow as a pipeline, and the pipeline of deals that are in no flow. */
export function pipelinesOf(flows: readonly Flow[], stages: readonly FlowStage[]): readonly Pipeline[] {
  const first = defaultOf(flows);
  const shown = flows.map((flow): Shown => ({
    id: flow.workflowid,
    name: flow.name,
    stages: stagesIn(flow, stages).map(({ processstageid: id, stagename: name }) => ({ id, name })),
    active: isActive(flow),
    isDefault: flow === first,
  }));
  const outside: Shown = {
    id: noFlow,
    name: 'No process',
    stages: [{ id: openStage, name: 'Open' }],
    active: true,
    isDefault: first === undefined,
  };
  return [...shown, outside].map(pipelineOf);
}

/** The place of an open deal that is in no flow. */
export const outsidePlace = { pipelineId: noFlow, stageId: openStage };
