// Pipelines and their stages can only be read. Written from these sections of
// https://developers.freshworks.com/crm/api/:
// #admin_configuration (the selectors)
// #list_all_deal_fields (choice_type 4: a stage that closes a deal)
import { type Page, Pipeline, type RemoteId } from '@gimble/server';
import { type CallContext, fail, type FeatureOf, type ObjectHandler, type Outcome } from '@gimble/server/connector';
import { readOnly } from './features.js';
import { outcomeOf } from './map/stage.js';
import { answerOf, notFound, request } from './request.js';
import { readStages, type Staged } from './stages.js';
import { type VendorField, VendorFields } from './vendor/config.js';

const closing = 4;
const labelOf = (name: string | null | undefined, id: string) => (name === '' ? id : (name ?? id));

/** Whether each stage closes a deal, by id, as far as the field of the stage says. */
function closesOf(fields: readonly VendorField[]): ReadonlyMap<string, boolean> {
  const choices = fields.find(({ name }) => name === 'deal_stage_id')?.choices ?? [];
  return new Map(
    choices.flatMap(({ id, choice_type: type }) => (typeof type === 'number' ? [[id, type === closing] as const] : [])),
  );
}

/** The unified pipeline, or undefined when a stage closes a deal and is named neither won nor lost. */
function pipelineOf({ pipeline, stages, isDefault }: Staged, closes: ReadonlyMap<string, boolean>) {
  const read = stages.map(({ id, name }, order) => {
    const outcome = outcomeOf(name ?? '', closes.get(id));
    return { id, name: labelOf(name, id), order, outcome, status: 'active' };
  });
  if (read.some(({ outcome }) => outcome === undefined)) return undefined;
  const { id, name } = pipeline;
  return Pipeline.parse({ id, name: labelOf(name, id), stages: read, isDefault, status: 'active' });
}

async function every(ctx: CallContext): Promise<Outcome<readonly Pipeline[]>> {
  const staged = await readStages(ctx, 'pipeline.list');
  if (!staged.ok) return staged;
  const fields = await answerOf(ctx, request(ctx, 'pipeline.list', 'settings/deals/fields'), VendorFields);
  if (!fields.ok) return fields;
  const closes = closesOf(fields.value.fields);
  const read = staged.value.map((each) => pipelineOf(each, closes));
  const items = read.filter((each) => each !== undefined);
  if (items.length === read.length) return { ok: true, value: items };
  const message =
    'A stage of this CRM account closes a deal and does not say whether it is won or lost. Ask an administrator to ' +
    'have the word Won or Lost in its name.';
  return fail('response_invalid', message);
}

async function list(ctx: CallContext): Promise<Outcome<Page<Pipeline>>> {
  const got = await every(ctx);
  return got.ok ? { ok: true, value: { items: got.value } } : got;
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<Pipeline>> {
  const got = await every(ctx);
  if (!got.ok) return got;
  const found = got.value.find((pipeline) => pipeline.id === id);
  return found === undefined ? notFound() : { ok: true, value: found };
}

export const pipelines = { list, get } satisfies ObjectHandler<Pipeline, never, never>;

export const pipelineFeatures: FeatureOf<'pipeline'> = {
  modifiedSince: 'none',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  fields: { name: readOnly, stages: readOnly, isDefault: readOnly, status: readOnly },
};
