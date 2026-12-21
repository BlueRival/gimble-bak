// The stages Pipedrive keeps as deal statuses, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /deals: status "open", "won", "lost"; a won or lost
// deal keeps its stage_id)

/** The outcomes Pipedrive keeps as a deal status, not as a stage. */
export type ClosedOutcome = 'won' | 'lost';

const outcomes: readonly ClosedOutcome[] = ['won', 'lost'];
const integer = /^\d+$/;

/** The outcome and pipeline of a won or lost stage id, such as `won:1`, or nothing for a real stage. */
export function closedStageOf(stageId: string) {
  const outcome = outcomes.find((candidate) => stageId.startsWith(`${candidate}:`));
  if (outcome === undefined) return undefined;
  const pipelineId = stageId.slice(outcome.length + 1);
  return integer.test(pipelineId) ? { outcome, pipelineId } : undefined;
}
