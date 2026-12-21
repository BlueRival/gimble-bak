// The stages Pipedrive keeps as deal statuses, written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /deals: status "open", "won", "lost"; a won or lost
// deal keeps its stage_id)

/** The outcomes Pipedrive keeps as a deal status, not as a stage. */
export type ClosedOutcome = 'won' | 'lost';

const closed = /^(won|lost):(\d+)$/;

/** The outcome and pipeline of a won or lost stage id, such as `won:1`, or nothing for a real stage. */
export function closedStageOf(stageId: string) {
  const parts = closed.exec(stageId);
  if (parts === null) return undefined;
  const outcome: ClosedOutcome = parts[1] === 'won' ? 'won' : 'lost';
  return { outcome, pipelineId: parts[2] ?? '' };
}
