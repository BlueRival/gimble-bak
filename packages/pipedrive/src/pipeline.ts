// Pipelines and their stages can only be read. Written from:
// https://developers.pipedrive.com/docs/api/v2/openapi.yaml (GET /pipelines and GET /stages: limit up to 500, cursor;
// GET /stages without pipeline_id gives the stages of every pipeline)
import type { ListQuery, Page, Pipeline, RemoteId } from '@gimble/server';
import { type CallContext, fail, type FeatureOf, type ObjectHandler, type Outcome } from '@gimble/server/connector';
import { classify, messages } from './classify.js';
import { readOnly } from './features.js';
import { pipelinesOf } from './map/pipeline.js';
import { request } from './records.js';
import { PipelineList, StageList } from './vendor/pipeline.js';
import type { z } from 'zod';

const pipelineId = /^\d+$/;
/** The most items Pipedrive returns in one call. */
const query = { limit: '500' } as const;
const tooMany = (what: string) =>
  fail('unsupported', `This account has more than 500 ${what}, more than this connection reads.`);

interface Listed<T> {
  readonly data: readonly T[] | null;
  readonly additional_data?: { readonly next_cursor?: string | null | undefined } | null | undefined;
}

/** Every item of `path` in one call, or `unsupported` when there are more than one call returns. */
export async function readAll<T>(ctx: CallContext, path: 'pipelines' | 'stages', schema: z.ZodType<Listed<T>>) {
  const got = await ctx.http.json({ ...request(ctx, 'pipeline.list', path), query }, schema, classify);
  if (!got.ok) return got;
  const { data, additional_data: more } = got.value.value;
  return more?.next_cursor ? tooMany(path) : { ok: true as const, value: data ?? [] };
}

/**
 * Every pipeline of the account with its stages, deleted ones included: one call for the pipelines and one for the
 * stages. The default pipeline is the one with the lowest order of all, so the pipelines are read in one call, not
 * in pages.
 */
async function everyPipeline(ctx: CallContext): Promise<Outcome<readonly Pipeline[]>> {
  const listed = await readAll(ctx, 'pipelines', PipelineList);
  if (!listed.ok) return listed;
  const staged = await readAll(ctx, 'stages', StageList);
  if (!staged.ok) return staged;
  return { ok: true, value: pipelinesOf(listed.value, staged.value) };
}

/** Every pipeline comes in one page. Deleted pipelines come only when asked. */
async function list(ctx: CallContext, { includeArchived }: ListQuery): Promise<Outcome<Page<Pipeline>>> {
  const every = await everyPipeline(ctx);
  if (!every.ok) return every;
  const items = every.value.filter(({ status }) => includeArchived === true || status === 'active');
  return { ok: true, value: { items } };
}

async function get(ctx: CallContext, id: RemoteId): Promise<Outcome<Pipeline>> {
  if (pipelineId.exec(id) === null) return fail('not_found', messages[404]);
  const every = await everyPipeline(ctx);
  if (!every.ok) return every;
  const found = every.value.find((pipeline) => pipeline.id === id);
  return found ? { ok: true, value: found } : fail('not_found', messages[404]);
}

export const pipelines: ObjectHandler<Pipeline, never, never> = { list, get };

export const pipelineFeatures: FeatureOf<'pipeline'> = {
  modifiedSince: 'none',
  searchFields: [],
  customFields: false,
  optimisticConcurrency: false,
  fields: { name: readOnly, stages: readOnly, isDefault: readOnly, status: readOnly },
};
