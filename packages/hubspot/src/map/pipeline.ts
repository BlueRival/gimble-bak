// How HubSpot's deal pipelines become unified pipelines, written from:
// https://developers.hubspot.com/docs/api-reference/latest/crm/pipelines/guide (for deals, `probability` has "a value
// between 0.0 (Closed Lost) and 1.0 (Closed Won)")
// https://developers.hubspot.com/docs/api-reference/latest/crm/objects/deals/guide ("If a pipeline isn't specified, the
// default pipeline will be used"; its samples name it `default`)
import { Pipeline, type RecordStatus, type StageOutcome } from '@gimble/server';
import type { VendorPipeline, VendorStage } from '../vendor/pipeline.js';

const defaultId = 'default';

/** The probability of a stage from 0 to 1, absent when it has none. */
function probabilityOf({ probability = '' }: VendorStage['metadata']): number | undefined {
  const value = Number(probability);
  return probability.trim() === '' || Number.isNaN(value) ? undefined : value;
}

/** What a stage means for a deal in it. A stage HubSpot says is not closed is open, whatever its probability. */
export function outcomeOf(metadata: VendorStage['metadata']): StageOutcome {
  if (metadata['isClosed'] === 'false') return 'open';
  const probability = probabilityOf(metadata);
  if (probability === 1) return 'won';
  return probability === 0 ? 'lost' : 'open';
}

const statusOf = (archived: boolean): RecordStatus => (archived ? 'archived' : 'active');
const inOrder = <T extends { readonly displayOrder: number }>(items: readonly T[]) =>
  [...items].sort((one, other) => one.displayOrder - other.displayOrder);

function stageOf({ id, label, metadata, archived }: VendorStage, order: number) {
  const probability = probabilityOf(metadata);
  return {
    id,
    name: label === '' ? id : label,
    order,
    outcome: outcomeOf(metadata),
    // Two decimals of a percentage, because 0.55 times 100 is not 55 in binary numbers.
    ...(probability === undefined ? {} : { probability: String(Math.round(probability * 10_000) / 100) }),
    status: statusOf(archived),
  };
}

/** The pipelines in order, with their stages in order. */
export function pipelinesOf(given: readonly VendorPipeline[]): readonly Pipeline[] {
  const every = inOrder(given);
  const active = every.filter(({ archived }) => !archived);
  const standard = active.find(({ id }) => id === defaultId) ?? active[0];
  return every.map(({ id, label, stages, archived }) =>
    Pipeline.parse({
      id,
      name: label === '' ? id : label,
      stages: inOrder(stages).map(stageOf),
      isDefault: id === standard?.id,
      status: statusOf(archived),
    }),
  );
}
